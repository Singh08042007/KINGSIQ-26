'use strict';

const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { pool, query } = require('../db/pool');
const { parseSquadExcel } = require('./pythonClient');
const {
  getPrimaryTeam,
  normalizePlayerName,
  normalizeRole,
  normalizeBowlingType,
  normalizeAvailability,
  nonEmptyString,
  isOverseasFromNationality,
} = require('./cricketHelpers');

let syncPromise = null;

/**
 * Safely upserts parsed squad rows into kingsiq.players for a team inside a transaction.
 * NEVER deletes players and NEVER modifies or erases kingsiq.player_stats.
 */
async function commitSquadRows({
  teamId,
  rows,
  sourceFile,
  sheetName = null,
  importType = 'squad',
  detectedMapping = null,
}) {
  const client = await pool.connect();
  let inserted = 0;
  let updated = 0;
  const warnings = [];
  const processedPlayers = [];

  try {
    await client.query('BEGIN');

    // Detect if any imported row explicitly marks a captain / vice-captain
    const hasCaptainInImport = rows.some((r) => Boolean(r.is_captain));
    const hasViceCaptainInImport = rows.some((r) => Boolean(r.is_vice_captain));

    if (hasCaptainInImport) {
      await client.query(`UPDATE kingsiq.players SET is_captain = FALSE, updated_at = NOW() WHERE team_id = $1`, [
        teamId,
      ]);
    }
    if (hasViceCaptainInImport) {
      await client.query(
        `UPDATE kingsiq.players SET is_vice_captain = FALSE, updated_at = NOW() WHERE team_id = $1`,
        [teamId]
      );
    }

    const seenInFile = new Set();
    for (const raw of rows) {
      const fullName = nonEmptyString(raw.full_name || raw.player_name || raw.name);
      if (!fullName) {
        warnings.push('Skipped row with empty player name.');
        continue;
      }

      const normName = normalizePlayerName(fullName);
      if (!normName) {
        warnings.push(`Skipped row with invalid name "${fullName}".`);
        continue;
      }
      if (seenInFile.has(normName)) {
        warnings.push(`Duplicate player skipped in import: "${fullName}".`);
        continue;
      }
      seenInFile.add(normName);

      const role = normalizeRole(raw.role);
      const designation = nonEmptyString(raw.designation);
      const isCaptain = Boolean(raw.is_captain || (designation && /\bcaptain\b/i.test(designation) && !/vice/i.test(designation)));
      const isViceCaptain = Boolean(raw.is_vice_captain || (designation && /vice[- ]?captain/i.test(designation)));
      const nationality = nonEmptyString(raw.nationality);
      const hasOverseasColumn = detectedMapping
        ? Boolean(detectedMapping.is_overseas || detectedMapping.nationality)
        : raw.is_overseas !== undefined || Boolean(nationality);
      const isOverseas = nationality
        ? isOverseasFromNationality(nationality, raw.is_overseas)
        : hasOverseasColumn && raw.is_overseas !== undefined
          ? Boolean(raw.is_overseas)
          : null;
      const battingStyle = nonEmptyString(raw.batting_style);
      const bowlingStyle = nonEmptyString(raw.bowling_style);
      const bowlingType = normalizeBowlingType(raw.bowling_type || bowlingStyle);
      const hasAvailabilityColumn = detectedMapping
        ? Boolean(detectedMapping.availability_status || detectedMapping.availability)
        : raw.availability_status !== undefined && raw.availability_status !== null && String(raw.availability_status).trim() !== '';
      const availabilityStatus = hasAvailabilityColumn && raw.availability_status
        ? normalizeAvailability(raw.availability_status)
        : null;
      const availabilityNotes = nonEmptyString(raw.availability_notes);

      const existingRes = await client.query(
        `SELECT id FROM kingsiq.players WHERE team_id = $1 AND normalized_name = $2`,
        [teamId, normName]
      );

      if (existingRes.rows.length === 0) {
        const newId = uuidv4();
        const insRes = await client.query(
          `INSERT INTO kingsiq.players
             (id, team_id, full_name, normalized_name, role, designation,
              is_captain, is_vice_captain, nationality, is_overseas,
              batting_style, bowling_style, bowling_type,
              availability_status, availability_notes, source_file, updated_at)
           VALUES
             ($1, $2, $3, $4, $5, $6,
              $7, $8, $9, $10,
              $11, $12, $13,
              $14, $15, $16, NOW())
           RETURNING *`,
          [
            newId,
            teamId,
            fullName,
            normName,
            role,
            designation,
            isCaptain,
            isViceCaptain,
            nationality,
            Boolean(isOverseas),
            battingStyle,
            bowlingStyle,
            bowlingType,
            availabilityStatus || 'Available',
            availabilityNotes,
            sourceFile || null,
          ]
        );
        inserted += 1;
        processedPlayers.push(insRes.rows[0]);
      } else {
        const existingId = existingRes.rows[0].id;
        // Update ONLY provided non-empty fields; NEVER touch player_stats or match_logs
        const updRes = await client.query(
          `UPDATE kingsiq.players
           SET full_name = COALESCE($2, full_name),
               role = COALESCE($3, role),
               designation = COALESCE($4, designation),
               is_captain = CASE WHEN $5::boolean IS TRUE THEN TRUE ELSE is_captain END,
               is_vice_captain = CASE WHEN $6::boolean IS TRUE THEN TRUE ELSE is_vice_captain END,
               nationality = COALESCE($7, nationality),
               is_overseas = COALESCE($8, is_overseas),
               batting_style = COALESCE($9, batting_style),
               bowling_style = COALESCE($10, bowling_style),
               bowling_type = COALESCE($11, bowling_type),
               availability_status = COALESCE($12, availability_status),
               availability_notes = COALESCE($13, availability_notes),
               source_file = COALESCE($14, source_file),
               updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [
            existingId,
            fullName,
            raw.role ? role : null,
            designation,
            isCaptain,
            isViceCaptain,
            nationality,
            isOverseas,
            battingStyle,
            bowlingStyle,
            bowlingType,
            availabilityStatus,
            availabilityNotes,
            sourceFile || null,
          ]
        );
        updated += 1;
        processedPlayers.push(updRes.rows[0]);
      }
    }

    const importId = uuidv4();
    await client.query(
      `INSERT INTO kingsiq.data_imports
         (id, import_type, team_id, original_filename, sheet_name,
          rows_processed, rows_inserted, rows_updated, warnings)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
      [
        importId,
        importType,
        teamId,
        sourceFile || 'squad_import.xlsx',
        sheetName,
        seenInFile.size,
        inserted,
        updated,
        JSON.stringify(warnings),
      ]
    );

    await client.query('COMMIT');
    return {
      import_id: importId,
      rows_processed: seenInFile.size,
      rows_inserted: inserted,
      rows_updated: updated,
      warnings,
      players: processedPlayers,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function doSyncExistingPbksWorkbook({ force = false } = {}) {
  const pbks = await getPrimaryTeam();
  if (!pbks) {
    return { synced: false, reason: 'Primary team PBKS not found in kingsiq.teams.' };
  }

  if (!force) {
    const cntRes = await query(`SELECT COUNT(*)::int AS cnt FROM kingsiq.players WHERE team_id = $1`, [pbks.id]);
    if (Number(cntRes.rows[0]?.cnt || 0) > 0) {
      return { synced: false, reason: 'PBKS squad already populated.', player_count: Number(cntRes.rows[0].cnt) };
    }
  }

  const wbRes = await query(
    `SELECT id, original_filename, stored_path
     FROM kingsiq.workbooks
     WHERE original_filename ILIKE '%KINGSIQ_Players%' OR original_filename ILIKE '%players%'
     ORDER BY uploaded_at DESC`
  );

  const candidate = wbRes.rows.find((row) => row.stored_path && fs.existsSync(row.stored_path));
  if (!candidate) {
    return { synced: false, reason: 'No existing KINGSIQ_Players.xlsx workbook found on disk.' };
  }

  const parsed = await parseSquadExcel({ filePath: candidate.stored_path });
  const players = Array.isArray(parsed?.players) ? parsed.players : [];
  if (players.length === 0) {
    return { synced: false, reason: 'Workbook parsed 0 players.' };
  }

  const committed = await commitSquadRows({
    teamId: pbks.id,
    rows: players,
    sourceFile: candidate.original_filename,
    sheetName: parsed.sheet_name || null,
    importType: 'squad_auto_sync',
    detectedMapping: parsed.detected_mapping || null,
  });

  return {
    synced: true,
    workbook_id: candidate.id,
    source_file: candidate.original_filename,
    sheet_name: parsed.sheet_name || null,
    ...committed,
    warnings: [...(Array.isArray(parsed.warnings) ? parsed.warnings : []), ...committed.warnings],
  };
}

async function syncExistingPbksWorkbook(options = {}) {
  if (options.force) {
    return doSyncExistingPbksWorkbook(options);
  }
  if (!syncPromise) {
    syncPromise = doSyncExistingPbksWorkbook(options).finally(() => {
      syncPromise = null;
    });
  }
  return syncPromise;
}

module.exports = {
  commitSquadRows,
  syncExistingPbksWorkbook,
};
