'use strict';

const express = require('express');
const { z } = require('zod');
const { v4: uuidv4 } = require('uuid');
const { query } = require('../../db/pool');
const { exportCricketReport } = require('../../services/pythonClient');
const { uuidSchema, getPrimaryTeam, loadTeamPlayersWithStats, toNumOrNull } = require('../../services/cricketHelpers');

const router = express.Router();

const REPORT_TYPES = [
  'player_performance',
  'squad_analysis',
  'opponent_comparison',
  'match_prediction',
  'match_summary',
  'win_probability',
];

const createReportSchema = z.object({
  report_type: z.enum(REPORT_TYPES),
  title: z.string().trim().min(2).max(200),
  entity_id: z.string().uuid().nullable().optional(),
  summary: z.string().max(20000).optional().default(''),
  payload: z.record(z.any()).optional().default({}),
});

// GET /api/cricket/reports
router.get('/reports', async (_req, res, next) => {
  try {
    const result = await query(`SELECT * FROM kingsiq.cricket_reports ORDER BY created_at DESC LIMIT 100`);
    return res.status(200).json({ reports: result.rows });
  } catch (err) {
    return next(err);
  }
});

// GET /api/cricket/reports/:id
router.get('/reports/:id', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) return res.status(400).json({ error: idParsed.error.issues[0].message });
    const result = await query(`SELECT * FROM kingsiq.cricket_reports WHERE id = $1`, [idParsed.data]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Cricket report not found.' });
    return res.status(200).json({ report: result.rows[0] });
  } catch (err) {
    return next(err);
  }
});

// POST /api/cricket/reports
router.post('/reports', async (req, res, next) => {
  try {
    const parsed = createReportSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid cricket report payload.', details: parsed.error.issues });
    }
    const d = parsed.data;
    let payload = d.payload && typeof d.payload === 'object' ? d.payload : {};

    // Auto-hydrate empty report payloads with genuine DB snapshots (never invented stats)
    if (Object.keys(payload).length === 0) {
      try {
        if (d.report_type === 'squad_analysis' || d.report_type === 'player_performance') {
          const pbks = await getPrimaryTeam();
          if (pbks) {
            const bundle = await loadTeamPlayersWithStats(pbks.id);
            if (d.report_type === 'player_performance' && d.entity_id) {
              const found = bundle.find((b) => b.player.id === d.entity_id);
              if (found) {
                payload = {
                  player: found.player,
                  stats_records: found.stats_records,
                  match_logs_count: found.match_logs.length,
                };
              }
            } else {
              const byRole = { Batter: 0, 'Wicket-Keeper': 0, 'All-Rounder': 0, Bowler: 0 };
              for (const b of bundle) byRole[b.player.role] = (byRole[b.player.role] || 0) + 1;
              payload = {
                team: { code: pbks.code, name: pbks.name },
                total_players: bundle.length,
                players_with_stats: bundle.filter((b) => b.player.has_stats).length,
                role_breakdown: byRole,
                players: bundle.map((b) => ({
                  full_name: b.player.full_name,
                  role: b.player.role,
                  designation: b.player.designation,
                  availability_status: b.player.availability_status,
                  has_stats: b.player.has_stats,
                })),
              };
            }
          }
        } else if (d.report_type === 'match_prediction' || d.report_type === 'win_probability') {
          const predRes = d.entity_id
            ? await query(
                `SELECT * FROM kingsiq.match_predictions WHERE match_id = $1 OR id = $1 ORDER BY created_at DESC LIMIT 1`,
                [d.entity_id]
              )
            : await query(`SELECT * FROM kingsiq.match_predictions ORDER BY created_at DESC LIMIT 1`);
          if (predRes.rows.length > 0) {
            const pr = predRes.rows[0];
            payload = {
              prediction_type: pr.prediction_type,
              model_version: pr.model_version,
              is_preliminary: Boolean(pr.is_preliminary),
              pbks_win_prob: toNumOrNull(pr.pbks_win_prob),
              opponent_win_prob: toNumOrNull(pr.opponent_win_prob),
              confidence_score: toNumOrNull(pr.confidence_score),
              data_coverage_pct: toNumOrNull(pr.data_coverage_pct),
              ...(pr.output_payload && typeof pr.output_payload === 'object' ? pr.output_payload : {}),
            };
          }
        } else if (d.report_type === 'match_summary' || d.report_type === 'opponent_comparison') {
          const mRes = d.entity_id
            ? await query(
                `SELECT m.*, pt.code AS pbks_code, ot.code AS opponent_code, ot.name AS opponent_name
                 FROM kingsiq.matches m
                 LEFT JOIN kingsiq.teams pt ON pt.id = m.pbks_team_id
                 LEFT JOIN kingsiq.teams ot ON ot.id = m.opponent_team_id
                 WHERE m.id = $1`,
                [d.entity_id]
              )
            : await query(
                `SELECT m.*, pt.code AS pbks_code, ot.code AS opponent_code, ot.name AS opponent_name
                 FROM kingsiq.matches m
                 LEFT JOIN kingsiq.teams pt ON pt.id = m.pbks_team_id
                 LEFT JOIN kingsiq.teams ot ON ot.id = m.opponent_team_id
                 WHERE m.is_historical = FALSE
                 ORDER BY m.updated_at DESC LIMIT 1`
              );
          if (mRes.rows.length > 0) {
            const m = mRes.rows[0];
            const [innRes, probRes] = await Promise.all([
              query(`SELECT * FROM kingsiq.match_innings WHERE match_id = $1 ORDER BY innings_number ASC`, [m.id]),
              query(`SELECT over_label, phase, total_runs, wickets, pbks_win_prob, opponent_win_prob, momentum FROM kingsiq.prediction_history WHERE match_id = $1 ORDER BY created_at ASC`, [m.id]),
            ]);
            payload = {
              match: {
                name: m.name,
                venue: m.venue,
                pitch_type: m.pitch_type,
                format: m.format,
                status: m.status,
                pbks_code: m.pbks_code,
                opponent_code: m.opponent_code,
              },
              innings: innRes.rows.map((i) => ({
                innings_number: i.innings_number,
                total_runs: Number(i.total_runs || 0),
                wickets: Number(i.wickets || 0),
                overs: `${i.overs}.${i.balls}`,
                target: i.target !== null ? Number(i.target) : null,
              })),
              probability_history: probRes.rows.map((p) => ({
                ...p,
                pbks_win_prob: toNumOrNull(p.pbks_win_prob),
                opponent_win_prob: toNumOrNull(p.opponent_win_prob),
              })),
            };
          }
        }
      } catch (_) {
        // Leave payload as empty object if hydration lookup fails
      }
    }

    const id = uuidv4();
    const ins = await query(
      `INSERT INTO kingsiq.cricket_reports (id, report_type, title, entity_id, summary, payload)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       RETURNING *`,
      [id, d.report_type, d.title, d.entity_id || null, d.summary || '', JSON.stringify(payload)]
    );
    return res.status(201).json({ report: ins.rows[0] });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/cricket/reports/:id
router.delete('/reports/:id', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) return res.status(400).json({ error: idParsed.error.issues[0].message });
    const del = await query(`DELETE FROM kingsiq.cricket_reports WHERE id = $1 RETURNING id`, [idParsed.data]);
    if (del.rows.length === 0) return res.status(404).json({ error: 'Cricket report not found.' });
    return res.status(200).json({ deleted: true, report_id: idParsed.data });
  } catch (err) {
    return next(err);
  }
});

// GET /api/cricket/reports/:id/export?format=pdf|xlsx|csv
router.get('/reports/:id/export', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) return res.status(400).json({ error: idParsed.error.issues[0].message });

    const format = String(req.query.format || 'pdf').toLowerCase();
    if (!['pdf', 'xlsx', 'csv'].includes(format)) {
      return res.status(400).json({ error: 'Unsupported export format. Allowed: pdf, xlsx, csv.' });
    }

    const rRes = await query(`SELECT * FROM kingsiq.cricket_reports WHERE id = $1`, [idParsed.data]);
    if (rRes.rows.length === 0) return res.status(404).json({ error: 'Cricket report not found.' });
    const report = rRes.rows[0];

    const exported = await exportCricketReport(format, {
      title: report.title,
      report_type: report.report_type,
      summary: report.summary || '',
      payload: report.payload || {},
    });

    const slug = String(report.title || 'kingsiq_report')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 60) || 'kingsiq_report';
    const filename = (exported.filename || `${slug}.${format}`).replace(/"/g, '');

    res.setHeader('Content-Type', exported.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(exported.buffer);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
