'use strict';

const express = require('express');
const { z } = require('zod');
const { v4: uuidv4 } = require('uuid');
const { query } = require('../../db/pool');
const { evaluateSquadIntelligence } = require('../../services/pythonClient');
const {
  uuidSchema,
  getPrimaryTeam,
  loadPlayersWithStats,
  flattenPlayerForPython,
  toNumOrNull,
} = require('../../services/cricketHelpers');

const router = express.Router();

const evaluateSchema = z.object({
  team_id: z.string().uuid().optional(),
  team_name: z.string().max(120).optional(),
  player_ids: z.array(z.string().uuid()).min(1).max(15),
  impact_player_ids: z.array(z.string().uuid()).max(5).optional().default([]),
  captain_id: z.string().uuid().nullable().optional(),
  vice_captain_id: z.string().uuid().nullable().optional(),
});

const saveSquadSchema = z.object({
  team_id: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  captain_id: z.string().uuid().nullable().optional(),
  vice_captain_id: z.string().uuid().nullable().optional(),
  player_ids: z.array(z.string().uuid()).min(1).max(15),
  impact_player_ids: z.array(z.string().uuid()).max(5).optional().default([]),
});

function serializeSquad(row) {
  return {
    id: row.id,
    team_id: row.team_id,
    team_code: row.team_code || undefined,
    team_name: row.team_name || undefined,
    name: row.name,
    description: row.description || null,
    captain_id: row.captain_id || null,
    vice_captain_id: row.vice_captain_id || null,
    player_ids: Array.isArray(row.player_ids) ? row.player_ids : [],
    impact_player_ids: Array.isArray(row.impact_player_ids) ? row.impact_player_ids : [],
    balance_score: toNumOrNull(row.balance_score),
    intelligence_snapshot: row.intelligence_snapshot || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function runSquadEval({ playerIds, impactPlayerIds, captainId, viceCaptainId, teamName }) {
  const [xiBundle, impactBundle] = await Promise.all([
    loadPlayersWithStats(playerIds),
    loadPlayersWithStats(impactPlayerIds),
  ]);
  const intelligence = await evaluateSquadIntelligence({
    players: xiBundle.map(flattenPlayerForPython),
    impact_players: impactBundle.map(flattenPlayerForPython),
    captain_id: captainId || null,
    vice_captain_id: viceCaptainId || null,
  });
  return { intelligence, xiBundle, impactBundle };
}

// POST /api/cricket/squads/evaluate
router.post('/squads/evaluate', async (req, res, next) => {
  try {
    const parsed = evaluateSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid squad evaluation payload.', details: parsed.error.issues });
    }
    const d = parsed.data;
    const { intelligence } = await runSquadEval({
      playerIds: d.player_ids,
      impactPlayerIds: d.impact_player_ids,
      captainId: d.captain_id,
      viceCaptainId: d.vice_captain_id,
      teamName: d.team_name,
    });
    return res.status(200).json({ intelligence });
  } catch (err) {
    return next(err);
  }
});

// GET /api/cricket/squads?team_id=
router.get('/squads', async (req, res, next) => {
  try {
    const params = [];
    let where = '';
    if (req.query.team_id) {
      if (!uuidSchema.safeParse(req.query.team_id).success) {
        return res.status(400).json({ error: 'Invalid team_id UUID.' });
      }
      params.push(req.query.team_id);
      where = `WHERE sc.team_id = $1`;
    }
    const result = await query(
      `SELECT sc.*, t.code AS team_code, t.name AS team_name
       FROM kingsiq.squad_combinations sc
       JOIN kingsiq.teams t ON t.id = sc.team_id
       ${where}
       ORDER BY sc.updated_at DESC`,
      params
    );
    return res.status(200).json({ squads: result.rows.map(serializeSquad) });
  } catch (err) {
    return next(err);
  }
});

// GET /api/cricket/squads/:id
router.get('/squads/:id', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: idParsed.error.issues[0].message });
    }
    const result = await query(
      `SELECT sc.*, t.code AS team_code, t.name AS team_name
       FROM kingsiq.squad_combinations sc
       JOIN kingsiq.teams t ON t.id = sc.team_id
       WHERE sc.id = $1`,
      [idParsed.data]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Squad combination not found.' });
    }
    const squad = serializeSquad(result.rows[0]);
    const [playersBundle, impactBundle] = await Promise.all([
      loadPlayersWithStats(squad.player_ids),
      loadPlayersWithStats(squad.impact_player_ids),
    ]);
    return res.status(200).json({
      squad,
      players: playersBundle.map((b) => b.player),
      impact_players: impactBundle.map((b) => b.player),
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/cricket/squads
router.post('/squads', async (req, res, next) => {
  try {
    const parsed = saveSquadSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid squad payload.', details: parsed.error.issues });
    }
    const d = parsed.data;
    let teamId = d.team_id || null;
    let teamName = 'Punjab Kings';
    if (!teamId) {
      const pbks = await getPrimaryTeam();
      if (!pbks) return res.status(400).json({ error: 'team_id is required.' });
      teamId = pbks.id;
      teamName = pbks.name;
    } else {
      const tRes = await query(`SELECT name FROM kingsiq.teams WHERE id = $1`, [teamId]);
      if (tRes.rows.length === 0) return res.status(404).json({ error: 'Team not found.' });
      teamName = tRes.rows[0].name;
    }

    let intelligence = null;
    let balanceScore = null;
    try {
      const evalRes = await runSquadEval({
        playerIds: d.player_ids,
        impactPlayerIds: d.impact_player_ids,
        captainId: d.captain_id,
        viceCaptainId: d.vice_captain_id,
        teamName,
      });
      intelligence = evalRes.intelligence;
      balanceScore = toNumOrNull(intelligence?.balance_score);
    } catch (_) {
      // Allow saving squad even if Python engine is offline
    }

    const id = uuidv4();
    const ins = await query(
      `INSERT INTO kingsiq.squad_combinations
         (id, team_id, name, description, captain_id, vice_captain_id,
          player_ids, impact_player_ids, balance_score, intelligence_snapshot)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10::jsonb)
       RETURNING *`,
      [
        id,
        teamId,
        d.name,
        d.description || null,
        d.captain_id || null,
        d.vice_captain_id || null,
        JSON.stringify(d.player_ids),
        JSON.stringify(d.impact_player_ids || []),
        balanceScore,
        intelligence ? JSON.stringify(intelligence) : null,
      ]
    );

    return res.status(201).json({ squad: serializeSquad(ins.rows[0]) });
  } catch (err) {
    return next(err);
  }
});

// PUT /api/cricket/squads/:id
router.put('/squads/:id', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: idParsed.error.issues[0].message });
    }
    const parsed = saveSquadSchema.partial().safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid squad update payload.', details: parsed.error.issues });
    }

    const curRes = await query(
      `SELECT sc.*, t.name AS team_name
       FROM kingsiq.squad_combinations sc
       JOIN kingsiq.teams t ON t.id = sc.team_id
       WHERE sc.id = $1`,
      [idParsed.data]
    );
    if (curRes.rows.length === 0) {
      return res.status(404).json({ error: 'Squad combination not found.' });
    }
    const cur = curRes.rows[0];
    const d = parsed.data;

    const playerIds = d.player_ids || cur.player_ids || [];
    const impactPlayerIds = d.impact_player_ids || cur.impact_player_ids || [];
    const captainId = d.captain_id !== undefined ? d.captain_id : cur.captain_id;
    const viceCaptainId = d.vice_captain_id !== undefined ? d.vice_captain_id : cur.vice_captain_id;

    let intelligence = cur.intelligence_snapshot;
    let balanceScore = toNumOrNull(cur.balance_score);
    try {
      const evalRes = await runSquadEval({
        playerIds,
        impactPlayerIds,
        captainId,
        viceCaptainId,
        teamName: cur.team_name,
      });
      intelligence = evalRes.intelligence;
      balanceScore = toNumOrNull(intelligence?.balance_score);
    } catch (_) {
      // Keep prior snapshot if engine unavailable
    }

    const upd = await query(
      `UPDATE kingsiq.squad_combinations
       SET name = $2,
           description = $3,
           captain_id = $4,
           vice_captain_id = $5,
           player_ids = $6::jsonb,
           impact_player_ids = $7::jsonb,
           balance_score = $8,
           intelligence_snapshot = $9::jsonb,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        idParsed.data,
        d.name ?? cur.name,
        d.description !== undefined ? d.description : cur.description,
        captainId || null,
        viceCaptainId || null,
        JSON.stringify(playerIds),
        JSON.stringify(impactPlayerIds),
        balanceScore,
        intelligence ? JSON.stringify(intelligence) : null,
      ]
    );

    return res.status(200).json({ squad: serializeSquad(upd.rows[0]) });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/cricket/squads/:id
router.delete('/squads/:id', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: idParsed.error.issues[0].message });
    }
    const del = await query(`DELETE FROM kingsiq.squad_combinations WHERE id = $1 RETURNING id`, [idParsed.data]);
    if (del.rows.length === 0) {
      return res.status(404).json({ error: 'Squad combination not found.' });
    }
    return res.status(200).json({ deleted: true, squad_id: idParsed.data });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
