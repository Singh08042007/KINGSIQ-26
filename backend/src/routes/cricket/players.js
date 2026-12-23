'use strict';

const express = require('express');
const { z } = require('zod');
const { v4: uuidv4 } = require('uuid');
const { pool, query } = require('../../db/pool');
const { evaluatePlayer, evaluatePlayersBatch } = require('../../services/pythonClient');
const { syncExistingPbksWorkbook } = require('../../services/cricketBootstrap');
const {
  uuidSchema,
  VALID_ROLES,
  VALID_BOWLING_TYPES,
  VALID_AVAILABILITY,
  normalizePlayerName,
  normalizeRole,
  normalizeBowlingType,
  isOverseasFromNationality,
  getPrimaryTeam,
  loadPlayersWithStats,
  upsertPlayerStats,
  serializePlayer,
  serializeMatchLog,
  buildUnavailableEval,
  toIntOrNull,
  toNumOrNull,
} = require('../../services/cricketHelpers');

const router = express.Router();

const createPlayerSchema = z.object({
  team_id: z.string().uuid().optional(),
  full_name: z.string().trim().min(2).max(120),
  role: z.enum(VALID_ROLES).or(z.string().min(1)),
  designation: z.string().trim().max(80).nullable().optional(),
  is_captain: z.boolean().optional().default(false),
  is_vice_captain: z.boolean().optional().default(false),
  nationality: z.string().trim().max(80).nullable().optional(),
  is_overseas: z.boolean().optional(),
  batting_style: z.string().trim().max(80).nullable().optional(),
  bowling_style: z.string().trim().max(80).nullable().optional(),
  bowling_type: z.enum(VALID_BOWLING_TYPES).nullable().optional(),
  availability_status: z.enum(VALID_AVAILABILITY).optional().default('Available'),
  availability_notes: z.string().trim().max(500).nullable().optional(),
  photo_url: z.string().trim().max(500).nullable().optional(),
});

const updatePlayerSchema = z.object({
  full_name: z.string().trim().min(2).max(120).optional(),
  role: z.enum(VALID_ROLES).or(z.string().min(1)).optional(),
  designation: z.string().trim().max(80).nullable().optional(),
  is_captain: z.boolean().optional(),
  is_vice_captain: z.boolean().optional(),
  nationality: z.string().trim().max(80).nullable().optional(),
  is_overseas: z.boolean().optional(),
  batting_style: z.string().trim().max(80).nullable().optional(),
  bowling_style: z.string().trim().max(80).nullable().optional(),
  bowling_type: z.enum(VALID_BOWLING_TYPES).nullable().optional(),
  availability_status: z.enum(VALID_AVAILABILITY).optional(),
  availability_notes: z.string().trim().max(500).nullable().optional(),
  photo_url: z.string().trim().max(500).nullable().optional(),
});

const matchLogSchema = z.object({
  match_date: z.string().trim().nullable().optional(),
  opponent_code: z.string().trim().max(20).nullable().optional(),
  venue: z.string().trim().max(200).nullable().optional(),
  season: z.string().trim().max(40).nullable().optional(),
  format: z.string().trim().max(20).optional().default('T20'),
  runs: z.number().min(0).nullable().optional(),
  balls_faced: z.number().min(0).nullable().optional(),
  fours: z.number().min(0).nullable().optional(),
  sixes: z.number().min(0).nullable().optional(),
  dismissed: z.boolean().optional().default(true),
  overs_bowled: z.number().min(0).nullable().optional(),
  runs_conceded: z.number().min(0).nullable().optional(),
  wickets: z.number().min(0).max(10).nullable().optional(),
  dot_balls_bowled: z.number().min(0).nullable().optional(),
  catches: z.number().min(0).optional().default(0),
  stumpings: z.number().min(0).optional().default(0),
  source: z.string().trim().max(60).optional().default('Manual'),
});

const comparePlayersSchema = z.object({
  player_ids: z.array(z.string().uuid()).min(2).max(6),
});

// GET /api/cricket/players?team_id=&role=&availability=&search=&include_eval=true
router.get('/players', async (req, res, next) => {
  try {
    let teamId = req.query.team_id ? String(req.query.team_id).trim() : null;
    if (teamId && !uuidSchema.safeParse(teamId).success) {
      return res.status(400).json({ error: 'Invalid team_id format.' });
    }

    const pbks = await getPrimaryTeam();
    if (!teamId && pbks && req.query.all_teams !== 'true') {
      teamId = pbks.id;
    }

    // Auto-sync PBKS workbook if PBKS has 0 players and workbook exists on disk
    if (pbks && teamId === pbks.id) {
      const cntCheck = await query(`SELECT COUNT(*)::int AS cnt FROM kingsiq.players WHERE team_id = $1`, [pbks.id]);
      if (Number(cntCheck.rows[0]?.cnt || 0) === 0) {
        try {
          await syncExistingPbksWorkbook();
        } catch (_) {
          // Non-fatal if Python engine isn't reachable yet
        }
      }
    }

    const conditions = [];
    const params = [];

    if (teamId) {
      params.push(teamId);
      conditions.push(`p.team_id = $${params.length}`);
    }
    if (req.query.role) {
      params.push(String(req.query.role).trim());
      conditions.push(`p.role = $${params.length}`);
    }
    if (req.query.availability) {
      params.push(String(req.query.availability).trim());
      conditions.push(`p.availability_status = $${params.length}`);
    }
    if (req.query.search) {
      params.push(`%${String(req.query.search).trim()}%`);
      conditions.push(`(p.full_name ILIKE $${params.length} OR COALESCE(p.designation, '') ILIKE $${params.length})`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const idsRes = await query(
      `SELECT p.id
       FROM kingsiq.players p
       ORDER BY p.is_captain DESC, p.is_vice_captain DESC, p.role ASC, p.full_name ASC`
        .replace('ORDER BY', `${where} ORDER BY`),
      params
    );

    const includeEval = String(req.query.include_eval || 'false').toLowerCase() === 'true';
    const bundle = await loadPlayersWithStats(idsRes.rows.map((r) => r.id));

    let evalMap = new Map();
    if (includeEval && bundle.length > 0) {
      try {
        const evalResp = await evaluatePlayersBatch(bundle);
        const evaluations = Array.isArray(evalResp?.evaluations) ? evalResp.evaluations : [];
        for (const ev of evaluations) {
          if (ev?.player_id) evalMap.set(ev.player_id, ev);
        }
      } catch (_) {
        // Leave evalMap empty; players with no stats still get unavailable eval
      }
    }

    const players = bundle.map((item) => {
      const p = item.player;
      const evaluation = includeEval
        ? evalMap.get(p.id) || buildUnavailableEval(p)
        : undefined;
      return {
        ...p,
        latest_stats: item.stats_records[0] || null,
        ...(includeEval ? { evaluation } : {}),
      };
    });

    return res.status(200).json({ players, count: players.length });
  } catch (err) {
    return next(err);
  }
});

// POST /api/cricket/players/compare (must come before /:id)
router.post('/players/compare', async (req, res, next) => {
  try {
    const parsed = comparePlayersSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Select between 2 and 6 valid player IDs.', details: parsed.error.issues });
    }

    const bundle = await loadPlayersWithStats(parsed.data.player_ids);
    if (bundle.length < 2) {
      return res.status(404).json({ error: 'At least 2 matching players are required for comparison.' });
    }

    const evalResp = await evaluatePlayersBatch(bundle);
    const evalMap = new Map((evalResp?.evaluations || []).map((e) => [e.player_id, e]));

    const comparison = bundle.map((item) => ({
      player: item.player,
      stats_records: item.stats_records,
      match_logs_count: item.match_logs.length,
      evaluation: evalMap.get(item.player.id) || buildUnavailableEval(item.player),
    }));

    return res.status(200).json({ players: comparison });
  } catch (err) {
    return next(err);
  }
});

// GET /api/cricket/players/:id
router.get('/players/:id', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: idParsed.error.issues[0].message });
    }

    const bundle = await loadPlayersWithStats([idParsed.data]);
    if (bundle.length === 0) {
      return res.status(404).json({ error: 'Player not found.' });
    }
    const item = bundle[0];

    let evaluation;
    try {
      evaluation = await evaluatePlayer({
        player: item.player,
        statsRecords: item.stats_records,
        matchLogs: item.match_logs,
      });
    } catch (_) {
      evaluation = buildUnavailableEval(item.player);
    }

    return res.status(200).json({
      player: item.player,
      stats_records: item.stats_records,
      match_logs: item.match_logs,
      evaluation,
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/cricket/players
router.post('/players', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const parsed = createPlayerSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid player payload.', details: parsed.error.issues });
    }

    const d = parsed.data;
    let teamId = d.team_id || null;
    if (!teamId) {
      const pbks = await getPrimaryTeam(client);
      if (!pbks) return res.status(400).json({ error: 'team_id is required.' });
      teamId = pbks.id;
    }

    const role = VALID_ROLES.includes(d.role) ? d.role : normalizeRole(d.role);
    const normName = normalizePlayerName(d.full_name);
    const isOverseas = isOverseasFromNationality(d.nationality, d.is_overseas);
    const bowlingType = d.bowling_type ?? normalizeBowlingType(d.bowling_style);

    await client.query('BEGIN');

    if (d.is_captain) {
      await client.query(`UPDATE kingsiq.players SET is_captain = FALSE WHERE team_id = $1`, [teamId]);
    }
    if (d.is_vice_captain) {
      await client.query(`UPDATE kingsiq.players SET is_vice_captain = FALSE WHERE team_id = $1`, [teamId]);
    }

    const id = uuidv4();
    const ins = await client.query(
      `INSERT INTO kingsiq.players
         (id, team_id, full_name, normalized_name, role, designation,
          is_captain, is_vice_captain, nationality, is_overseas,
          batting_style, bowling_style, bowling_type,
          availability_status, availability_notes, photo_url, source_file)
       VALUES
         ($1, $2, $3, $4, $5, $6,
          $7, $8, $9, $10,
          $11, $12, $13,
          $14, $15, $16, 'Manual')
       RETURNING *`,
      [
        id,
        teamId,
        d.full_name,
        normName,
        role,
        d.designation || null,
        Boolean(d.is_captain),
        Boolean(d.is_vice_captain),
        d.nationality || null,
        isOverseas,
        d.batting_style || null,
        d.bowling_style || null,
        bowlingType,
        d.availability_status || 'Available',
        d.availability_notes || null,
        d.photo_url || null,
      ]
    );

    await client.query('COMMIT');
    return res.status(201).json({ player: serializePlayer({ ...ins.rows[0], has_stats: false, stats_count: 0, logs_count: 0 }) });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A player with this name already exists on the selected team.' });
    }
    return next(err);
  } finally {
    client.release();
  }
});

// PUT /api/cricket/players/:id — NEVER wipes player_stats
router.put('/players/:id', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: idParsed.error.issues[0].message });
    }
    const parsed = updatePlayerSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid player update payload.', details: parsed.error.issues });
    }

    const d = parsed.data;
    await client.query('BEGIN');

    const curRes = await client.query(`SELECT * FROM kingsiq.players WHERE id = $1`, [idParsed.data]);
    if (curRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Player not found.' });
    }
    const cur = curRes.rows[0];

    if (d.is_captain === true) {
      await client.query(`UPDATE kingsiq.players SET is_captain = FALSE WHERE team_id = $1 AND id != $2`, [
        cur.team_id,
        cur.id,
      ]);
    }
    if (d.is_vice_captain === true) {
      await client.query(`UPDATE kingsiq.players SET is_vice_captain = FALSE WHERE team_id = $1 AND id != $2`, [
        cur.team_id,
        cur.id,
      ]);
    }

    const fullName = d.full_name ?? cur.full_name;
    const normName = normalizePlayerName(fullName);
    const role = d.role !== undefined ? (VALID_ROLES.includes(d.role) ? d.role : normalizeRole(d.role)) : cur.role;
    const designation = d.designation !== undefined ? d.designation : cur.designation;
    const isCaptain = d.is_captain !== undefined ? d.is_captain : cur.is_captain;
    const isViceCaptain = d.is_vice_captain !== undefined ? d.is_vice_captain : cur.is_vice_captain;
    const nationality = d.nationality !== undefined ? d.nationality : cur.nationality;
    const isOverseas =
      d.is_overseas !== undefined
        ? d.is_overseas
        : d.nationality !== undefined
          ? isOverseasFromNationality(d.nationality)
          : cur.is_overseas;
    const battingStyle = d.batting_style !== undefined ? d.batting_style : cur.batting_style;
    const bowlingStyle = d.bowling_style !== undefined ? d.bowling_style : cur.bowling_style;
    const bowlingType =
      d.bowling_type !== undefined
        ? d.bowling_type
        : d.bowling_style !== undefined
          ? normalizeBowlingType(d.bowling_style)
          : cur.bowling_type;
    const availabilityStatus = d.availability_status !== undefined ? d.availability_status : cur.availability_status;
    const availabilityNotes = d.availability_notes !== undefined ? d.availability_notes : cur.availability_notes;
    const photoUrl = d.photo_url !== undefined ? d.photo_url : cur.photo_url;

    const upd = await client.query(
      `UPDATE kingsiq.players
       SET full_name = $2,
           normalized_name = $3,
           role = $4,
           designation = $5,
           is_captain = $6,
           is_vice_captain = $7,
           nationality = $8,
           is_overseas = $9,
           batting_style = $10,
           bowling_style = $11,
           bowling_type = $12,
           availability_status = $13,
           availability_notes = $14,
           photo_url = $15,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        cur.id,
        fullName,
        normName,
        role,
        designation,
        Boolean(isCaptain),
        Boolean(isViceCaptain),
        nationality,
        Boolean(isOverseas),
        battingStyle,
        bowlingStyle,
        bowlingType,
        availabilityStatus,
        availabilityNotes,
        photoUrl,
      ]
    );

    await client.query('COMMIT');
    return res.status(200).json({ player: serializePlayer(upd.rows[0]) });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Another player with this name already exists on this team.' });
    }
    return next(err);
  } finally {
    client.release();
  }
});

// DELETE /api/cricket/players/:id
router.delete('/players/:id', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: idParsed.error.issues[0].message });
    }

    const del = await query(`DELETE FROM kingsiq.players WHERE id = $1 RETURNING id`, [idParsed.data]);
    if (del.rows.length === 0) {
      return res.status(404).json({ error: 'Player not found.' });
    }
    return res.status(200).json({ deleted: true, player_id: idParsed.data });
  } catch (err) {
    return next(err);
  }
});

// PUT /api/cricket/players/:id/stats
router.put('/players/:id/stats', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: idParsed.error.issues[0].message });
    }

    const existsRes = await client.query(`SELECT id FROM kingsiq.players WHERE id = $1`, [idParsed.data]);
    if (existsRes.rows.length === 0) {
      return res.status(404).json({ error: 'Player not found.' });
    }

    await client.query('BEGIN');
    const saved = await upsertPlayerStats(client, idParsed.data, req.body || {}, {
      season: req.body?.season || 'Overall',
      format: req.body?.format || 'T20',
      source: req.body?.source || 'Manual',
    });
    await client.query('COMMIT');

    const bundle = await loadPlayersWithStats([idParsed.data]);
    let evaluation = null;
    if (bundle.length > 0) {
      try {
        evaluation = await evaluatePlayer({
          player: bundle[0].player,
          statsRecords: bundle[0].stats_records,
          matchLogs: bundle[0].match_logs,
        });
      } catch (_) {
        evaluation = null;
      }
    }

    return res.status(200).json({ stats: saved, evaluation });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

// POST /api/cricket/players/:id/logs
router.post('/players/:id/logs', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: idParsed.error.issues[0].message });
    }
    const parsed = matchLogSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid match log payload.', details: parsed.error.issues });
    }

    const existsRes = await query(`SELECT id FROM kingsiq.players WHERE id = $1`, [idParsed.data]);
    if (existsRes.rows.length === 0) {
      return res.status(404).json({ error: 'Player not found.' });
    }

    const d = parsed.data;
    const logId = uuidv4();
    const ins = await query(
      `INSERT INTO kingsiq.player_match_logs
         (id, player_id, match_date, opponent_code, venue, season, format,
          runs, balls_faced, fours, sixes, dismissed,
          overs_bowled, runs_conceded, wickets, dot_balls_bowled,
          catches, stumpings, source)
       VALUES
         ($1, $2, $3, $4, $5, $6, $7,
          $8, $9, $10, $11, $12,
          $13, $14, $15, $16,
          $17, $18, $19)
       RETURNING *`,
      [
        logId,
        idParsed.data,
        d.match_date || null,
        d.opponent_code || null,
        d.venue || null,
        d.season || null,
        d.format || 'T20',
        toIntOrNull(d.runs),
        toIntOrNull(d.balls_faced),
        toIntOrNull(d.fours),
        toIntOrNull(d.sixes),
        Boolean(d.dismissed),
        toNumOrNull(d.overs_bowled),
        toIntOrNull(d.runs_conceded),
        toIntOrNull(d.wickets),
        toIntOrNull(d.dot_balls_bowled),
        toIntOrNull(d.catches) ?? 0,
        toIntOrNull(d.stumpings) ?? 0,
        d.source || 'Manual',
      ]
    );

    return res.status(201).json({ log: serializeMatchLog(ins.rows[0]) });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/cricket/players/:id/logs/:logId
router.delete('/players/:id/logs/:logId', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    const logParsed = uuidSchema.safeParse(req.params.logId);
    if (!idParsed.success || !logParsed.success) {
      return res.status(400).json({ error: 'Invalid player or log UUID.' });
    }

    const del = await query(
      `DELETE FROM kingsiq.player_match_logs WHERE id = $1 AND player_id = $2 RETURNING id`,
      [logParsed.data, idParsed.data]
    );
    if (del.rows.length === 0) {
      return res.status(404).json({ error: 'Match log not found.' });
    }

    return res.status(200).json({ deleted: true, log_id: logParsed.data });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
