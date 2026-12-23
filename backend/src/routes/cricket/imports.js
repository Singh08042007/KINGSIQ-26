'use strict';

const express = require('express');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { pool, query } = require('../../db/pool');
const {
  createUploadMiddleware,
  validateUploadedExcel,
  safeUnlink,
} = require('../../services/fileValidator');
const {
  parseSquadExcel,
  parseStatsExcel,
  parseHistoricalMatchesExcel,
  parseTeamWorkbook,
  getCricketTemplate,
} = require('../../services/pythonClient');
const { commitSquadRows, syncExistingPbksWorkbook } = require('../../services/cricketBootstrap');
const {
  uuidSchema,
  getPrimaryTeam,
  normalizePlayerName,
  normalizeRole,
  upsertPlayerStats,
  nonEmptyString,
  toIntOrNull,
  toNumOrNull,
} = require('../../services/cricketHelpers');

const router = express.Router();
const uploadSingle = createUploadMiddleware();

function runUpload(req, res) {
  return new Promise((resolve, reject) => {
    uploadSingle(req, res, (err) => {
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          err.statusCode = 413;
          err.message = 'File exceeds maximum allowed upload size.';
        }
        return reject(err);
      }
      resolve();
    });
  });
}

function parseJsonField(val, fallback = null) {
  if (!val) return fallback;
  if (typeof val === 'object') return val;
  try {
    return JSON.parse(String(val));
  } catch (_) {
    return fallback;
  }
}

async function resolveExcelSource(req) {
  if (req.file) {
    const validation = validateUploadedExcel(req.file);
    if (!validation.ok) {
      const err = new Error(validation.error);
      err.statusCode = validation.status;
      throw err;
    }
    return {
      filePath: validation.storedPath,
      originalFilename: validation.sanitizedName,
      isTemp: true,
    };
  }

  const workbookId = req.body?.workbook_id;
  if (workbookId && uuidSchema.safeParse(workbookId).success) {
    const wbRes = await query(`SELECT original_filename, stored_path FROM kingsiq.workbooks WHERE id = $1`, [
      workbookId,
    ]);
    if (wbRes.rows.length > 0 && wbRes.rows[0].stored_path && fs.existsSync(wbRes.rows[0].stored_path)) {
      return {
        filePath: wbRes.rows[0].stored_path,
        originalFilename: wbRes.rows[0].original_filename,
        isTemp: false,
      };
    }
  }

  const err = new Error('No Excel file uploaded. Provide multipart field "file" or valid workbook_id.');
  err.statusCode = 400;
  throw err;
}

// POST /api/cricket/imports/squad/preview
router.post('/imports/squad/preview', async (req, res, next) => {
  let source = null;
  try {
    await runUpload(req, res);
    source = await resolveExcelSource(req);
    const sheetName = nonEmptyString(req.body?.sheet_name);
    const columnMapping = parseJsonField(req.body?.column_mapping, null);

    const parsed = await parseSquadExcel({
      filePath: source.filePath,
      sheetName,
      columnMapping,
    });

    return res.status(200).json({
      filename: source.originalFilename,
      ...parsed,
    });
  } catch (err) {
    return next(err);
  } finally {
    if (source?.isTemp) safeUnlink(source.filePath);
  }
});

// POST /api/cricket/imports/squad/commit
router.post('/imports/squad/commit', async (req, res, next) => {
  let source = null;
  try {
    await runUpload(req, res);
    let teamId = nonEmptyString(req.body?.team_id);
    if (!teamId) {
      const pbks = await getPrimaryTeam();
      if (!pbks) return res.status(400).json({ error: 'team_id is required.' });
      teamId = pbks.id;
    } else if (!uuidSchema.safeParse(teamId).success) {
      return res.status(400).json({ error: 'Invalid team_id UUID.' });
    }

    const sheetName = nonEmptyString(req.body?.sheet_name);
    const columnMapping = parseJsonField(req.body?.column_mapping, null);
    const directRows = parseJsonField(req.body?.players, null);

    let rows = [];
    let originalFilename = nonEmptyString(req.body?.original_filename) || 'squad_import.xlsx';
    let parsedSheet = sheetName;
    let parserWarnings = [];
    let detectedMapping = null;

    if (Array.isArray(directRows) && directRows.length > 0 && !req.file) {
      rows = directRows;
    } else {
      source = await resolveExcelSource(req);
      originalFilename = source.originalFilename;
      const parsed = await parseSquadExcel({
        filePath: source.filePath,
        sheetName,
        columnMapping,
      });
      rows = Array.isArray(parsed?.players) ? parsed.players : [];
      parsedSheet = parsed?.sheet_name || sheetName;
      parserWarnings = Array.isArray(parsed?.warnings) ? parsed.warnings : [];
      detectedMapping = parsed?.detected_mapping || null;
    }

    const result = await commitSquadRows({
      teamId,
      rows,
      sourceFile: originalFilename,
      sheetName: parsedSheet,
      importType: 'squad',
      detectedMapping,
    });

    return res.status(200).json({
      team_id: teamId,
      filename: originalFilename,
      sheet_name: parsedSheet,
      ...result,
      warnings: [...parserWarnings, ...result.warnings],
    });
  } catch (err) {
    return next(err);
  } finally {
    if (source?.isTemp) safeUnlink(source.filePath);
  }
});

// POST /api/cricket/imports/stats/preview
router.post('/imports/stats/preview', async (req, res, next) => {
  let source = null;
  try {
    await runUpload(req, res);
    source = await resolveExcelSource(req);
    const sheetName = nonEmptyString(req.body?.sheet_name);
    const columnMapping = parseJsonField(req.body?.column_mapping, null);
    const season = nonEmptyString(req.body?.season) || 'Overall';
    const formatType = nonEmptyString(req.body?.format) || nonEmptyString(req.body?.format_type) || 'T20';
    const mode = nonEmptyString(req.body?.mode);

    const parsed = await parseStatsExcel({
      filePath: source.filePath,
      sheetName,
      columnMapping,
      season,
      formatType,
      mode,
    });

    return res.status(200).json({
      filename: source.originalFilename,
      ...parsed,
    });
  } catch (err) {
    return next(err);
  } finally {
    if (source?.isTemp) safeUnlink(source.filePath);
  }
});

// POST /api/cricket/imports/stats/commit
router.post('/imports/stats/commit', async (req, res, next) => {
  let source = null;
  const client = await pool.connect();
  try {
    await runUpload(req, res);
    let teamId = nonEmptyString(req.body?.team_id);
    if (!teamId) {
      const pbks = await getPrimaryTeam(client);
      if (!pbks) return res.status(400).json({ error: 'team_id is required.' });
      teamId = pbks.id;
    } else if (!uuidSchema.safeParse(teamId).success) {
      return res.status(400).json({ error: 'Invalid team_id UUID.' });
    }

    const sheetName = nonEmptyString(req.body?.sheet_name);
    const columnMapping = parseJsonField(req.body?.column_mapping, null);
    const season = nonEmptyString(req.body?.season) || 'Overall';
    const formatType = nonEmptyString(req.body?.format) || nonEmptyString(req.body?.format_type) || 'T20';
    const requestedMode = nonEmptyString(req.body?.mode);
    const createMissing = String(req.body?.create_missing || 'false').toLowerCase() === 'true';

    source = await resolveExcelSource(req);
    const parsed = await parseStatsExcel({
      filePath: source.filePath,
      sheetName,
      columnMapping,
      season,
      formatType,
      mode: requestedMode,
    });

    const mode = parsed?.mode || requestedMode || 'aggregate';
    const rows = Array.isArray(parsed?.records)
      ? parsed.records
      : Array.isArray(parsed?.rows)
        ? parsed.rows
        : [];
    const parserWarnings = Array.isArray(parsed?.warnings) ? parsed.warnings : [];

    await client.query('BEGIN');

    // Cache team players by normalized name
    const existingRes = await client.query(`SELECT id, full_name, normalized_name FROM kingsiq.players WHERE team_id = $1`, [
      teamId,
    ]);
    const playerMap = new Map(existingRes.rows.map((r) => [r.normalized_name, r.id]));

    let inserted = 0;
    let updated = 0;
    const unmatched = [];
    const warnings = [...parserWarnings];

    for (const row of rows) {
      const rawName = nonEmptyString(row.full_name || row.player_name || row.name);
      if (!rawName) continue;
      const normName = normalizePlayerName(rawName);
      let playerId = playerMap.get(normName);

      if (!playerId) {
        if (createMissing) {
          const newId = uuidv4();
          await client.query(
            `INSERT INTO kingsiq.players
               (id, team_id, full_name, normalized_name, role, availability_status, source_file)
             VALUES ($1, $2, $3, $4, $5, 'Available', $6)`,
            [newId, teamId, rawName, normName, normalizeRole(row.role), source.originalFilename]
          );
          playerMap.set(normName, newId);
          playerId = newId;
        } else {
          unmatched.push(rawName);
          continue;
        }
      }

      if (mode === 'match_logs') {
        await client.query(
          `INSERT INTO kingsiq.player_match_logs
             (id, player_id, match_date, opponent_code, venue, season, format,
              runs, balls_faced, fours, sixes, dismissed,
              overs_bowled, runs_conceded, wickets, dot_balls_bowled,
              catches, stumpings, source)
           VALUES
             ($1, $2, $3, $4, $5, $6, $7,
              $8, $9, $10, $11, $12,
              $13, $14, $15, $16,
              $17, $18, $19)`,
          [
            uuidv4(),
            playerId,
            row.match_date || null,
            nonEmptyString(row.opponent_code || row.opponent),
            nonEmptyString(row.venue),
            nonEmptyString(row.season) || season,
            nonEmptyString(row.format) || formatType,
            toIntOrNull(row.runs),
            toIntOrNull(row.balls_faced),
            toIntOrNull(row.fours),
            toIntOrNull(row.sixes),
            row.dismissed !== undefined ? Boolean(row.dismissed) : true,
            toNumOrNull(row.overs_bowled),
            toIntOrNull(row.runs_conceded),
            toIntOrNull(row.wickets),
            toIntOrNull(row.dot_balls_bowled),
            toIntOrNull(row.catches) ?? 0,
            toIntOrNull(row.stumpings) ?? 0,
            source.originalFilename,
          ]
        );
        inserted += 1;
      } else {
        const hadStat = await client.query(
          `SELECT id FROM kingsiq.player_stats WHERE player_id = $1 AND season = $2 AND format = $3`,
          [playerId, nonEmptyString(row.season) || season, nonEmptyString(row.format) || formatType]
        );
        await upsertPlayerStats(client, playerId, row, {
          season: nonEmptyString(row.season) || season,
          format: nonEmptyString(row.format) || formatType,
          source: source.originalFilename,
        });
        if (hadStat.rows.length > 0) updated += 1;
        else inserted += 1;
      }
    }

    if (unmatched.length > 0) {
      warnings.push(`Unmatched player names (${unmatched.length}): ${unmatched.slice(0, 15).join(', ')}`);
    }

    const importId = uuidv4();
    await client.query(
      `INSERT INTO kingsiq.data_imports
         (id, import_type, team_id, original_filename, sheet_name,
          rows_processed, rows_inserted, rows_updated, warnings)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
      [
        importId,
        mode === 'match_logs' ? 'match_logs' : 'player_stats',
        teamId,
        source.originalFilename,
        parsed?.sheet_name || sheetName,
        rows.length,
        inserted,
        updated,
        JSON.stringify(warnings),
      ]
    );

    await client.query('COMMIT');
    return res.status(200).json({
      import_id: importId,
      mode,
      team_id: teamId,
      season,
      format: formatType,
      filename: source.originalFilename,
      rows_processed: rows.length,
      rows_inserted: inserted,
      rows_updated: updated,
      unmatched_players: unmatched,
      warnings,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
    if (source?.isTemp) safeUnlink(source.filePath);
  }
});

// POST /api/cricket/imports/historical-matches
router.post('/imports/historical-matches', async (req, res, next) => {
  let source = null;
  const client = await pool.connect();
  try {
    await runUpload(req, res);
    source = await resolveExcelSource(req);
    const sheetName = nonEmptyString(req.body?.sheet_name);

    const parsed = await parseHistoricalMatchesExcel({
      filePath: source.filePath,
      sheetName,
    });

    const matches = Array.isArray(parsed?.matches) ? parsed.matches : [];
    const warnings = Array.isArray(parsed?.warnings) ? [...parsed.warnings] : [];

    await client.query('BEGIN');

    const teamsRes = await client.query(`SELECT id, code, name FROM kingsiq.teams`);
    const teamByCode = new Map();
    const teamByName = new Map();
    for (const t of teamsRes.rows) {
      teamByCode.set(t.code.toUpperCase(), t.id);
      teamByName.set(t.name.toLowerCase(), t.id);
    }

    const resolveTeamId = (raw) => {
      if (!raw) return null;
      const s = String(raw).trim();
      return teamByCode.get(s.toUpperCase()) || teamByName.get(s.toLowerCase()) || null;
    };

    let inserted = 0;
    for (const m of matches) {
      const teamAId = resolveTeamId(m.team_a);
      const teamBId = resolveTeamId(m.team_b);
      if (!teamAId || !teamBId) {
        warnings.push(`Skipped match with unrecognized teams: ${m.team_a} vs ${m.team_b}`);
        continue;
      }
      const winnerId = resolveTeamId(m.winner);
      const tossWinnerId = resolveTeamId(m.toss_winner);
      const matchId = uuidv4();
      const matchName = `${m.team_a} vs ${m.team_b}${m.match_date ? ` (${m.match_date})` : ''}`;

      await client.query(
        `INSERT INTO kingsiq.matches
           (id, name, pbks_team_id, opponent_team_id, venue, pitch_type,
            dew_factor, match_date, format, overs_limit, toss_winner_team_id,
            toss_decision, status, winner_team_id, result_summary, is_historical)
         VALUES
           ($1, $2, $3, $4, $5, $6,
            $7, COALESCE($8::timestamptz, NOW()), $9, $10, $11,
            $12, 'completed', $13, $14, TRUE)`,
        [
          matchId,
          matchName,
          teamAId,
          teamBId,
          nonEmptyString(m.venue),
          nonEmptyString(m.pitch_type) || 'Balanced',
          Boolean(m.dew_factor),
          m.match_date || null,
          nonEmptyString(m.format) || 'T20',
          toIntOrNull(m.overs_limit) || 20,
          tossWinnerId,
          nonEmptyString(m.toss_decision),
          winnerId,
          winnerId ? `Winner: ${m.winner}` : null,
        ]
      );
      inserted += 1;
    }

    const importId = uuidv4();
    await client.query(
      `INSERT INTO kingsiq.data_imports
         (id, import_type, team_id, original_filename, sheet_name,
          rows_processed, rows_inserted, rows_updated, warnings)
       VALUES ($1, 'historical_matches', NULL, $2, $3, $4, $5, 0, $6::jsonb)`,
      [
        importId,
        source.originalFilename,
        parsed?.sheet_name || sheetName,
        matches.length,
        inserted,
        JSON.stringify(warnings),
      ]
    );

    await client.query('COMMIT');
    return res.status(200).json({
      import_id: importId,
      filename: source.originalFilename,
      rows_processed: matches.length,
      rows_inserted: inserted,
      warnings,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
    if (source?.isTemp) safeUnlink(source.filePath);
  }
});

// POST /api/cricket/imports/master-team/preview
router.post('/imports/master-team/preview', async (req, res, next) => {
  let source = null;
  try {
    await runUpload(req, res);
    source = await resolveExcelSource(req);
    const sheetName = nonEmptyString(req.body?.sheet_name);
    const season = nonEmptyString(req.body?.season) || 'Overall';
    const formatType = nonEmptyString(req.body?.format) || nonEmptyString(req.body?.format_type) || 'T20';

    const parsed = await parseTeamWorkbook({
      filePath: source.filePath,
      sheetName,
      season,
      formatType,
    });

    return res.status(200).json({
      filename: source.originalFilename,
      ...parsed,
    });
  } catch (err) {
    return next(err);
  } finally {
    if (source?.isTemp) safeUnlink(source.filePath);
  }
});

// POST /api/cricket/imports/team-file
// Unified inline uploader for Match Predictions, Match Centre, Squad Management & Opponent Analysis:
// accepts ANY team Excel workbook (master 5-sheet workbook, squad only, stats only, combined squad+stats,
// match logs, and/or historical matches + extra numeric columns).
router.post('/imports/team-file', async (req, res, next) => {
  let source = null;
  const client = await pool.connect();
  try {
    await runUpload(req, res);
    source = await resolveExcelSource(req);

    const requestedTeamId = nonEmptyString(req.body?.team_id);
    const requestedTeamName = nonEmptyString(req.body?.team_name);
    const requestedTeamCode = nonEmptyString(req.body?.team_code);
    const matchId = nonEmptyString(req.body?.match_id);
    const sheetName = nonEmptyString(req.body?.sheet_name);
    const season = nonEmptyString(req.body?.season) || 'Overall';
    const formatType = nonEmptyString(req.body?.format) || nonEmptyString(req.body?.format_type) || 'T20';

    // Parse workbook FIRST so TeamInfo metadata can auto-identify or create the team when omitted
    const parsed = await parseTeamWorkbook({
      filePath: source.filePath,
      sheetName,
      season,
      formatType,
    });

    const teamInfo = parsed?.team_info && typeof parsed.team_info === 'object' ? parsed.team_info : null;
    const playersList = Array.isArray(parsed?.players) ? parsed.players : [];
    const statsList = Array.isArray(parsed?.stats_records) ? parsed.stats_records : [];
    const logsList = Array.isArray(parsed?.match_logs) ? parsed.match_logs : [];
    const historicalList = Array.isArray(parsed?.historical_matches) ? parsed.historical_matches : [];

    if (
      playersList.length === 0 &&
      statsList.length === 0 &&
      logsList.length === 0 &&
      historicalList.length === 0
    ) {
      return res.status(400).json({
        error: 'No player names, statistics, match logs, or historical matches could be detected in this Excel file.',
        warnings: parsed?.warnings || [],
      });
    }

    const effectiveTeamName = requestedTeamName || nonEmptyString(teamInfo?.team_name);
    const effectiveTeamCode = requestedTeamCode || nonEmptyString(teamInfo?.team_code);

    // Resolve or create target team
    let team = null;
    if (requestedTeamId && requestedTeamId !== '__auto__') {
      if (!uuidSchema.safeParse(requestedTeamId).success) {
        return res.status(400).json({ error: 'Invalid team_id UUID.' });
      }
      const tRes = await client.query(`SELECT * FROM kingsiq.teams WHERE id = $1`, [requestedTeamId]);
      if (tRes.rows.length === 0) return res.status(404).json({ error: 'Target team not found.' });
      team = tRes.rows[0];
    } else if (effectiveTeamCode || effectiveTeamName) {
      const code = (effectiveTeamCode || effectiveTeamName.replace(/[^A-Za-z0-9]/g, '').slice(0, 5) || 'OPP')
        .toUpperCase()
        .slice(0, 10);
      const existingByCode = await client.query(`SELECT * FROM kingsiq.teams WHERE UPPER(code) = $1 LIMIT 1`, [code]);
      if (existingByCode.rows.length > 0) {
        team = existingByCode.rows[0];
      } else if (effectiveTeamName) {
        const existingByName = await client.query(
          `SELECT * FROM kingsiq.teams WHERE LOWER(name) = LOWER($1) OR LOWER(short_name) = LOWER($1) LIMIT 1`,
          [effectiveTeamName]
        );
        if (existingByName.rows.length > 0) {
          team = existingByName.rows[0];
        }
      }
      if (!team) {
        const newName = effectiveTeamName || code;
        const newShort = nonEmptyString(teamInfo?.short_name) || newName.slice(0, 24);
        const insTeam = await client.query(
          `INSERT INTO kingsiq.teams (id, code, name, short_name, primary_color, secondary_color, is_primary, home_venue)
           VALUES ($1, $2, $3, $4, $5, $6, FALSE, $7)
           RETURNING *`,
          [uuidv4(), code, newName, newShort, '#3B82F6', '#CBD5E1', nonEmptyString(teamInfo?.home_venue)]
        );
        team = insTeam.rows[0];
      }
    } else {
      return res.status(400).json({
        error: 'Provide team_id, or fill the TeamInfo sheet (Team Name / Team Code) inside the Master Excel workbook.',
      });
    }

    // Update home_venue from TeamInfo if present and team currently lacks one (or TeamInfo matches)
    if (teamInfo?.home_venue && (!team.home_venue || !requestedTeamId || requestedTeamId === '__auto__')) {
      const updTeam = await client.query(
        `UPDATE kingsiq.teams SET home_venue = COALESCE($2, home_venue) WHERE id = $1 RETURNING *`,
        [team.id, nonEmptyString(teamInfo.home_venue)]
      );
      if (updTeam.rows.length > 0) team = updTeam.rows[0];
    }

    const effectiveSeason = season === 'Overall' && teamInfo?.season ? nonEmptyString(teamInfo.season) || season : season;
    const effectiveFormat = formatType === 'T20' && teamInfo?.format ? nonEmptyString(teamInfo.format) || formatType : formatType;

    // 1. Non-destructive squad upsert (NEVER wipes existing player_stats!)
    const squadCommit = playersList.length > 0
      ? await commitSquadRows({
          teamId: team.id,
          rows: playersList,
          sourceFile: source.originalFilename,
          sheetName: (parsed?.sheets_analyzed || []).join(', ') || sheetName || 'Sheet1',
          importType: 'team_workbook',
          detectedMapping: null,
        })
      : { rows_inserted: 0, rows_updated: 0, warnings: [] };

    // 2. Upsert stats, deduplicated match logs & deduplicated historical matches inside one transaction
    let statsImported = 0;
    let logsImported = 0;
    let logsSkippedDuplicates = 0;
    let historicalMatchesImported = 0;
    let historicalSkippedDuplicates = 0;
    const warnings = [...(parsed?.warnings || []), ...(squadCommit.warnings || [])];

    await client.query('BEGIN');
    const teamPlayersRes = await client.query(
      `SELECT id, full_name, normalized_name, role, is_captain, is_vice_captain FROM kingsiq.players WHERE team_id = $1`,
      [team.id]
    );
    const playerIdByNorm = new Map(teamPlayersRes.rows.map((r) => [r.normalized_name, r.id]));

    for (const st of statsList) {
      const nn = st.normalized_name || normalizePlayerName(st.full_name || '');
      let pid = playerIdByNorm.get(nn);
      if (!pid && st.full_name) {
        pid = uuidv4();
        const insP = await client.query(
          `INSERT INTO kingsiq.players (id, team_id, full_name, normalized_name, role, source_file)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (team_id, normalized_name) DO UPDATE SET updated_at = NOW()
           RETURNING id`,
          [pid, team.id, st.full_name, nn, normalizeRole(st.role || 'Batter'), source.originalFilename]
        );
        pid = insP.rows[0].id;
        playerIdByNorm.set(nn, pid);
      }
      if (!pid) continue;
      await upsertPlayerStats(
        client,
        pid,
        {
          ...st,
          season: st.season || effectiveSeason,
          format: st.format || effectiveFormat,
          source: `Excel:${source.originalFilename}`,
        },
        { season: effectiveSeason, format: effectiveFormat, source: `Excel:${source.originalFilename}` }
      );
      statsImported += 1;
    }

    for (const lg of logsList) {
      const nn = lg.normalized_name || normalizePlayerName(lg.full_name || '');
      const pid = playerIdByNorm.get(nn);
      if (!pid) continue;
      const oppCode = lg.opponent_code || null;
      const runsVal = toIntOrNull(lg.runs);
      const wktsVal = toIntOrNull(lg.wickets);
      const dupCheck = await client.query(
        `SELECT 1 FROM kingsiq.player_match_logs
         WHERE player_id = $1
           AND match_date IS NOT DISTINCT FROM $2::date
           AND COALESCE(opponent_code, '') = COALESCE($3, '')
           AND COALESCE(runs, -1) = COALESCE($4, -1)
           AND COALESCE(wickets, -1) = COALESCE($5, -1)
         LIMIT 1`,
        [pid, lg.match_date || null, oppCode, runsVal, wktsVal]
      );
      if (dupCheck.rows.length > 0) {
        logsSkippedDuplicates += 1;
        continue;
      }
      await client.query(
        `INSERT INTO kingsiq.player_match_logs
           (id, player_id, match_date, opponent_code, venue, season, format,
            runs, balls_faced, fours, sixes, dismissed,
            overs_bowled, runs_conceded, wickets, dot_balls_bowled, catches, stumpings, source)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
        [
          uuidv4(),
          pid,
          lg.match_date || null,
          oppCode,
          lg.venue || null,
          lg.season || effectiveSeason,
          lg.format || effectiveFormat,
          runsVal,
          toIntOrNull(lg.balls_faced),
          toIntOrNull(lg.fours),
          toIntOrNull(lg.sixes),
          lg.dismissed !== undefined && lg.dismissed !== null ? Boolean(lg.dismissed) : true,
          toNumOrNull(lg.overs_bowled),
          toIntOrNull(lg.runs_conceded),
          wktsVal,
          toIntOrNull(lg.dot_balls_bowled),
          toIntOrNull(lg.catches) ?? 0,
          toIntOrNull(lg.stumpings) ?? 0,
          `Excel:${source.originalFilename}`,
        ]
      );
      logsImported += 1;
    }

    // 2b. Persist HistoricalMatches sheet (deduplicated)
    if (historicalList.length > 0) {
      const allTeamsRes = await client.query(`SELECT id, code, name, short_name FROM kingsiq.teams`);
      const teamByCode = new Map();
      const teamByName = new Map();
      for (const t of allTeamsRes.rows) {
        teamByCode.set(String(t.code || '').toUpperCase(), t.id);
        teamByName.set(String(t.name || '').toLowerCase(), t.id);
        if (t.short_name) teamByName.set(String(t.short_name).toLowerCase(), t.id);
      }
      const aliasCodes = {
        kxip: 'PBKS',
        'kings xi punjab': 'PBKS',
        'punjab kings': 'PBKS',
        'royal challengers bangalore': 'RCB',
        'royal challengers bengaluru': 'RCB',
        'delhi daredevils': 'DC',
        'delhi capitals': 'DC',
        'mumbai indians': 'MI',
        'chennai super kings': 'CSK',
        'kolkata knight riders': 'KKR',
        'sunrisers hyderabad': 'SRH',
        'rajasthan royals': 'RR',
        'gujarat titans': 'GT',
        'lucknow super giants': 'LSG',
      };
      const resolveTeamId = (raw) => {
        if (!raw) return null;
        const s = String(raw).trim();
        const upper = s.toUpperCase();
        const lower = s.toLowerCase();
        if (teamByCode.has(upper)) return teamByCode.get(upper);
        if (teamByName.has(lower)) return teamByName.get(lower);
        const aliased = aliasCodes[lower];
        if (aliased && teamByCode.has(aliased)) return teamByCode.get(aliased);
        return null;
      };

      for (const m of historicalList) {
        const teamAId = resolveTeamId(m.team_a);
        const teamBId = resolveTeamId(m.team_b);
        if (!teamAId || !teamBId) {
          warnings.push(`Historical match skipped (unrecognized team): ${m.team_a} vs ${m.team_b}`);
          continue;
        }
        const winnerId = resolveTeamId(m.winner);
        const tossWinnerId = resolveTeamId(m.toss_winner);

        if (m.match_date) {
          const dupMatch = await client.query(
            `SELECT 1 FROM kingsiq.matches
             WHERE is_historical = TRUE
               AND match_date::date = $1::date
               AND (
                 (pbks_team_id = $2 AND opponent_team_id = $3)
                 OR (pbks_team_id = $3 AND opponent_team_id = $2)
               )
             LIMIT 1`,
            [m.match_date, teamAId, teamBId]
          );
          if (dupMatch.rows.length > 0) {
            historicalSkippedDuplicates += 1;
            continue;
          }
        }

        const summaryParts = [];
        if (m.winner) summaryParts.push(`Winner: ${m.winner}`);
        if (m.team_a_score !== null && m.team_a_score !== undefined) summaryParts.push(`${m.team_a}: ${m.team_a_score}`);
        if (m.team_b_score !== null && m.team_b_score !== undefined) summaryParts.push(`${m.team_b}: ${m.team_b_score}`);
        if (m.margin) summaryParts.push(m.margin);
        const resultSummary = summaryParts.length > 0 ? summaryParts.join(' · ') : null;
        const matchName = `${m.team_a} vs ${m.team_b}${m.match_date ? ` (${m.match_date})` : ''}`;

        await client.query(
          `INSERT INTO kingsiq.matches
             (id, name, pbks_team_id, opponent_team_id, venue, pitch_type,
              dew_factor, match_date, format, overs_limit, toss_winner_team_id,
              toss_decision, status, winner_team_id, result_summary, is_historical)
           VALUES
             ($1, $2, $3, $4, $5, $6,
              FALSE, COALESCE($7::timestamptz, NOW()), $8, 20, $9,
              $10, 'completed', $11, $12, TRUE)`,
          [
            uuidv4(),
            matchName,
            teamAId,
            teamBId,
            nonEmptyString(m.venue),
            nonEmptyString(m.pitch_type) || 'Balanced',
            m.match_date || null,
            nonEmptyString(m.format) || effectiveFormat,
            tossWinnerId,
            nonEmptyString(m.toss_decision),
            winnerId,
            resultSummary,
          ]
        );
        historicalMatchesImported += 1;
      }
    }

    // Record summary row in data_imports when stats/logs/historical were added without a squad commit
    if (playersList.length === 0 && (statsImported > 0 || logsImported > 0 || historicalMatchesImported > 0)) {
      await client.query(
        `INSERT INTO kingsiq.data_imports
           (id, import_type, team_id, original_filename, sheet_name,
            rows_processed, rows_inserted, rows_updated, warnings)
         VALUES ($1, 'team_workbook', $2, $3, $4, $5, $6, 0, $7::jsonb)`,
        [
          uuidv4(),
          team.id,
          source.originalFilename,
          (parsed?.sheets_analyzed || []).join(', ') || sheetName || 'Master',
          statsList.length + logsList.length + historicalList.length,
          statsImported + logsImported + historicalMatchesImported,
          JSON.stringify(warnings.slice(0, 30)),
        ]
      );
    }

    // 3. If match_id supplied (upload directly from Match Centre), sync Playing XI for that team
    let matchXiSynced = false;
    if (matchId && uuidSchema.safeParse(matchId).success) {
      const mCheck = await client.query(`SELECT id, pbks_team_id, opponent_team_id FROM kingsiq.matches WHERE id = $1`, [matchId]);
      if (mCheck.rows.length > 0 && (mCheck.rows[0].pbks_team_id === team.id || mCheck.rows[0].opponent_team_id === team.id)) {
        const top11 = await client.query(
          `SELECT p.id, p.is_captain, p.is_vice_captain
           FROM kingsiq.players p
           WHERE p.team_id = $1 AND p.availability_status != 'Unavailable'
           ORDER BY p.is_captain DESC, p.is_vice_captain DESC,
                    (EXISTS (SELECT 1 FROM kingsiq.player_stats ps WHERE ps.player_id = p.id)) DESC,
                    p.role ASC, p.full_name ASC
           LIMIT 11`,
          [team.id]
        );
        await client.query(`DELETE FROM kingsiq.match_playing_xis WHERE match_id = $1 AND team_id = $2`, [matchId, team.id]);
        for (let i = 0; i < top11.rows.length; i += 1) {
          const row = top11.rows[i];
          await client.query(
            `INSERT INTO kingsiq.match_playing_xis (id, match_id, team_id, player_id, batting_order, is_captain, is_vice_captain)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (match_id, team_id, player_id) DO NOTHING`,
            [uuidv4(), matchId, team.id, row.id, i + 1, Boolean(row.is_captain), Boolean(row.is_vice_captain)]
          );
        }
        matchXiSynced = true;
      }
    }

    // Updated team coverage counts
    const countsRes = await client.query(
      `SELECT COUNT(DISTINCT p.id)::int AS player_count,
              COUNT(DISTINCT ps.player_id)::int AS players_with_stats
       FROM kingsiq.players p
       LEFT JOIN kingsiq.player_stats ps ON ps.player_id = p.id
       WHERE p.team_id = $1`,
      [team.id]
    );
    const totalCount = Number(countsRes.rows[0]?.player_count || 0);
    const withStatsCount = Number(countsRes.rows[0]?.players_with_stats || 0);
    const statCoveragePct = totalCount > 0 ? Math.round((withStatsCount / totalCount) * 1000) / 10 : 0;

    await client.query('COMMIT');

    return res.status(200).json({
      team: {
        ...team,
        player_count: totalCount,
        players_with_stats: withStatsCount,
        stat_coverage_pct: statCoveragePct,
      },
      team_info: teamInfo,
      filename: source.originalFilename,
      sheets_analyzed: parsed?.sheets_analyzed || [],
      players_imported: squadCommit.rows_inserted || 0,
      players_updated: squadCommit.rows_updated || 0,
      stats_imported: statsImported,
      logs_imported: logsImported,
      logs_skipped_duplicates: logsSkippedDuplicates,
      historical_matches_imported: historicalMatchesImported,
      historical_skipped_duplicates: historicalSkippedDuplicates,
      match_xi_synced: matchXiSynced,
      stat_columns_detected: parsed?.stat_columns_detected || [],
      extra_columns_detected: parsed?.extra_columns_detected || [],
      role_summary: parsed?.role_summary || {},
      players_preview: playersList.slice(0, 12).map((p) => ({
        full_name: p.full_name,
        role: p.role,
        is_captain: Boolean(p.is_captain),
        bowling_type: p.bowling_type || null,
      })),
      warnings: warnings.slice(0, 30),
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    return next(err);
  } finally {
    client.release();
    if (source?.isTemp) safeUnlink(source.filePath);
  }
});

// POST /api/cricket/imports/sync-existing-workbook
router.post('/imports/sync-existing-workbook', async (req, res, next) => {
  try {
    const force = Boolean(req.body?.force);
    const result = await syncExistingPbksWorkbook({ force });
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
});

// GET /api/cricket/imports/history
router.get('/imports/history', async (_req, res, next) => {
  try {
    const result = await query(
      `SELECT di.*, t.code AS team_code, t.name AS team_name
       FROM kingsiq.data_imports di
       LEFT JOIN kingsiq.teams t ON t.id = di.team_id
       ORDER BY di.imported_at DESC
       LIMIT 50`
    );
    return res.status(200).json({ imports: result.rows });
  } catch (err) {
    return next(err);
  }
});

// GET /api/cricket/templates/:type
router.get('/templates/:type', async (req, res, next) => {
  try {
    const templateType = String(req.params.type || '').trim().toLowerCase();
    const allowed = ['master_team', 'squad', 'player_stats', 'match_logs', 'historical_matches'];
    if (!allowed.includes(templateType)) {
      return res.status(400).json({
        error: `Unsupported template type. Allowed: ${allowed.join(', ')}.`,
      });
    }

    const file = await getCricketTemplate(templateType);
    const safeFilename = (file.filename || `kingsiq_${templateType}_template.xlsx`).replace(/"/g, '');
    res.setHeader(
      'Content-Type',
      file.contentType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    return res.status(200).send(file.buffer);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
