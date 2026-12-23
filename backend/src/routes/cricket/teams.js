'use strict';

const express = require('express');
const { z } = require('zod');
const { v4: uuidv4 } = require('uuid');
const { query } = require('../../db/pool');
const { uuidSchema, serializeTeam, serializePlayer } = require('../../services/cricketHelpers');

const router = express.Router();

const createTeamSchema = z.object({
  code: z.string().trim().min(2).max(12).transform((s) => s.toUpperCase()),
  name: z.string().trim().min(2).max(120),
  short_name: z.string().trim().max(60).optional(),
  primary_color: z.string().trim().max(20).optional(),
  secondary_color: z.string().trim().max(20).optional(),
  home_venue: z.string().trim().max(200).optional(),
});

const updateTeamSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  short_name: z.string().trim().max(60).optional(),
  primary_color: z.string().trim().max(20).optional(),
  secondary_color: z.string().trim().max(20).optional(),
  home_venue: z.string().trim().max(200).nullable().optional(),
});

// GET /api/cricket/teams
router.get('/teams', async (_req, res, next) => {
  try {
    const result = await query(
      `SELECT t.*,
              COUNT(DISTINCT p.id)::int AS player_count,
              COUNT(DISTINCT CASE WHEN EXISTS (
                SELECT 1 FROM kingsiq.player_stats ps WHERE ps.player_id = p.id
              ) OR EXISTS (
                SELECT 1 FROM kingsiq.player_match_logs pml WHERE pml.player_id = p.id
              ) THEN p.id END)::int AS players_with_stats
       FROM kingsiq.teams t
       LEFT JOIN kingsiq.players p ON p.team_id = t.id
       GROUP BY t.id
       ORDER BY t.is_primary DESC, t.name ASC`
    );

    const teams = result.rows.map((r) => {
      const playerCount = Number(r.player_count || 0);
      const withStats = Number(r.players_with_stats || 0);
      const coverage = playerCount > 0 ? Math.round((withStats / playerCount) * 1000) / 10 : 0;
      return serializeTeam({ ...r, player_count: playerCount, players_with_stats: withStats, stat_coverage_pct: coverage });
    });

    return res.status(200).json({ teams });
  } catch (err) {
    return next(err);
  }
});

// POST /api/cricket/teams
router.post('/teams', async (req, res, next) => {
  try {
    const parsed = createTeamSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid team payload.', details: parsed.error.issues });
    }
    const { code, name, short_name, primary_color, secondary_color, home_venue } = parsed.data;
    const id = uuidv4();
    const ins = await query(
      `INSERT INTO kingsiq.teams (id, code, name, short_name, primary_color, secondary_color, is_primary, home_venue)
       VALUES ($1, $2, $3, $4, $5, $6, FALSE, $7)
       RETURNING *`,
      [id, code, name, short_name || name, primary_color || '#475569', secondary_color || '#CBD5E1', home_venue || null]
    );
    return res.status(201).json({ team: serializeTeam({ ...ins.rows[0], player_count: 0, players_with_stats: 0, stat_coverage_pct: 0 }) });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A team with that code already exists.' });
    }
    return next(err);
  }
});

// GET /api/cricket/teams/:id
router.get('/teams/:id', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: idParsed.error.issues[0].message });
    }

    const tRes = await query(`SELECT * FROM kingsiq.teams WHERE id = $1`, [idParsed.data]);
    if (tRes.rows.length === 0) {
      return res.status(404).json({ error: 'Team not found.' });
    }

    const pRes = await query(
      `SELECT p.*,
              (EXISTS (SELECT 1 FROM kingsiq.player_stats ps WHERE ps.player_id = p.id)
               OR EXISTS (SELECT 1 FROM kingsiq.player_match_logs pml WHERE pml.player_id = p.id)) AS has_stats
       FROM kingsiq.players p
       WHERE p.team_id = $1
       ORDER BY p.is_captain DESC, p.is_vice_captain DESC, p.role ASC, p.full_name ASC`,
      [idParsed.data]
    );

    const players = pRes.rows.map(serializePlayer);
    const withStats = players.filter((p) => p.has_stats).length;
    const coverage = players.length > 0 ? Math.round((withStats / players.length) * 1000) / 10 : 0;

    return res.status(200).json({
      team: serializeTeam({
        ...tRes.rows[0],
        player_count: players.length,
        players_with_stats: withStats,
        stat_coverage_pct: coverage,
      }),
      players,
    });
  } catch (err) {
    return next(err);
  }
});

// PUT /api/cricket/teams/:id
router.put('/teams/:id', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: idParsed.error.issues[0].message });
    }
    const parsed = updateTeamSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid team update payload.', details: parsed.error.issues });
    }
    const { name, short_name, primary_color, secondary_color, home_venue } = parsed.data;
    const upd = await query(
      `UPDATE kingsiq.teams
       SET name = COALESCE($2, name),
           short_name = COALESCE($3, short_name),
           primary_color = COALESCE($4, primary_color),
           secondary_color = COALESCE($5, secondary_color),
           home_venue = CASE WHEN $6::boolean THEN $7 ELSE home_venue END
       WHERE id = $1
       RETURNING *`,
      [
        idParsed.data,
        name ?? null,
        short_name ?? null,
        primary_color ?? null,
        secondary_color ?? null,
        home_venue !== undefined,
        home_venue ?? null,
      ]
    );
    if (upd.rows.length === 0) {
      return res.status(404).json({ error: 'Team not found.' });
    }
    return res.status(200).json({ team: serializeTeam(upd.rows[0]) });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
