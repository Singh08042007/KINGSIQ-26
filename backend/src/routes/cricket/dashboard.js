'use strict';

const express = require('express');
const { query } = require('../../db/pool');
const { evaluatePlayersBatch } = require('../../services/pythonClient');
const { syncExistingPbksWorkbook } = require('../../services/cricketBootstrap');
const {
  getPrimaryTeam,
  loadTeamPlayersWithStats,
  serializeTeam,
  toNumOrNull,
} = require('../../services/cricketHelpers');

const router = express.Router();

// GET /api/cricket/dashboard
router.get('/dashboard', async (_req, res, next) => {
  try {
    const pbks = await getPrimaryTeam();
    if (!pbks) {
      return res.status(200).json({
        primary_team: null,
        squad_counts: { total: 0, by_role: {}, by_availability: {}, overseas: 0, stats_coverage_pct: 0, players_with_stats: 0 },
        top_players: [],
        active_match: null,
        latest_prediction: null,
        saved_squads_count: 0,
        saved_reports_count: 0,
        recent_imports: [],
        historical_matches_count: 0,
        captain: null,
        vice_captain: null,
      });
    }

    // Auto-sync PBKS workbook if 0 players exist and KINGSIQ_Players.xlsx is available
    const cntCheck = await query(`SELECT COUNT(*)::int AS cnt FROM kingsiq.players WHERE team_id = $1`, [pbks.id]);
    if (Number(cntCheck.rows[0]?.cnt || 0) === 0) {
      try {
        await syncExistingPbksWorkbook();
      } catch (_) {
        // Non-fatal if Python engine isn't reachable yet
      }
    }

    const [
      bundle,
      squadsCntRes,
      reportsCntRes,
      importsRes,
      activeMatchRes,
      histCntRes,
      latestPredRes,
      teamsRes,
    ] = await Promise.all([
      loadTeamPlayersWithStats(pbks.id),
      query(`SELECT COUNT(*)::int AS cnt FROM kingsiq.squad_combinations WHERE team_id = $1`, [pbks.id]),
      query(`SELECT COUNT(*)::int AS cnt FROM kingsiq.cricket_reports`),
      query(
        `SELECT di.*, t.code AS team_code
         FROM kingsiq.data_imports di
         LEFT JOIN kingsiq.teams t ON t.id = di.team_id
         ORDER BY di.imported_at DESC
         LIMIT 6`
      ),
      query(
        `SELECT m.*,
                pt.code AS pbks_code, pt.name AS pbks_name, pt.primary_color AS pbks_color,
                ot.code AS opponent_code, ot.name AS opponent_name, ot.primary_color AS opponent_color
         FROM kingsiq.matches m
         LEFT JOIN kingsiq.teams pt ON pt.id = m.pbks_team_id
         LEFT JOIN kingsiq.teams ot ON ot.id = m.opponent_team_id
         WHERE m.is_historical = FALSE
         ORDER BY CASE m.status WHEN 'live' THEN 0 WHEN 'scheduled' THEN 1 ELSE 2 END,
                  m.updated_at DESC
         LIMIT 1`
      ),
      query(`SELECT COUNT(*)::int AS cnt FROM kingsiq.matches WHERE is_historical = TRUE OR status = 'completed'`),
      query(
        `SELECT mp.*, ot.code AS opponent_code, ot.name AS opponent_name
         FROM kingsiq.match_predictions mp
         LEFT JOIN kingsiq.teams ot ON ot.id = mp.opponent_team_id
         ORDER BY mp.created_at DESC
         LIMIT 1`
      ),
      query(`SELECT COUNT(*)::int AS cnt FROM kingsiq.teams`),
    ]);

    const byRole = { Batter: 0, 'Wicket-Keeper': 0, 'All-Rounder': 0, Bowler: 0 };
    const byAvailability = { Available: 0, Injured: 0, Doubtful: 0, Unavailable: 0 };
    let overseas = 0;
    let withStats = 0;
    let captain = null;
    let viceCaptain = null;
    const withStatsBundle = [];

    for (const item of bundle) {
      const p = item.player;
      byRole[p.role] = (byRole[p.role] || 0) + 1;
      byAvailability[p.availability_status] = (byAvailability[p.availability_status] || 0) + 1;
      if (p.is_overseas) overseas += 1;
      if (p.is_captain) captain = p.full_name;
      if (p.is_vice_captain) viceCaptain = p.full_name;
      if (p.has_stats) {
        withStats += 1;
        withStatsBundle.push(item);
      }
    }

    const total = bundle.length;
    const statsCoveragePct = total > 0 ? Math.round((withStats / total) * 1000) / 10 : 0;

    // Evaluate ONLY players that have real recorded stats/logs
    let topPlayers = [];
    if (withStatsBundle.length > 0) {
      try {
        const evalResp = await evaluatePlayersBatch(withStatsBundle);
        const evaluations = Array.isArray(evalResp?.evaluations) ? evalResp.evaluations : [];
        topPlayers = evaluations
          .filter((e) => e && e.rating !== null && e.rating !== undefined && e.data_status !== 'unavailable')
          .sort((a, b) => Number(b.rating) - Number(a.rating))
          .slice(0, 6);
      } catch (_) {
        topPlayers = [];
      }
    }

    let activeMatch = null;
    if (activeMatchRes.rows.length > 0) {
      const m = activeMatchRes.rows[0];
      const [innRes, probRes] = await Promise.all([
        query(
          `SELECT i.*,
                  bt.code AS batting_team_code, bt.name AS batting_team_name,
                  bwt.code AS bowling_team_code, bwt.name AS bowling_team_name
           FROM kingsiq.match_innings i
           LEFT JOIN kingsiq.teams bt ON bt.id = i.batting_team_id
           LEFT JOIN kingsiq.teams bwt ON bwt.id = i.bowling_team_id
           WHERE i.match_id = $1
           ORDER BY i.innings_number ASC`,
          [m.id]
        ),
        query(
          `SELECT * FROM kingsiq.prediction_history WHERE match_id = $1 ORDER BY created_at DESC LIMIT 1`,
          [m.id]
        ),
      ]);
      const latestProb = probRes.rows[0] || null;
      activeMatch = {
        ...m,
        innings: innRes.rows.map((i) => ({
          ...i,
          total_runs: Number(i.total_runs || 0),
          wickets: Number(i.wickets || 0),
          overs: Number(i.overs || 0),
          balls: Number(i.balls || 0),
          target: i.target !== null ? Number(i.target) : null,
        })),
        latest_probability: latestProb
          ? {
              pbks_win_prob: toNumOrNull(latestProb.pbks_win_prob),
              opponent_win_prob: toNumOrNull(latestProb.opponent_win_prob),
              delta_pbks_prob: toNumOrNull(latestProb.delta_pbks_prob),
              momentum: latestProb.momentum,
              over_label: latestProb.over_label,
              phase: latestProb.phase,
            }
          : null,
      };
    }

    const latestPredRow = latestPredRes.rows[0] || null;
    const latestPrediction = latestPredRow
      ? {
          id: latestPredRow.id,
          match_id: latestPredRow.match_id,
          prediction_type: latestPredRow.prediction_type,
          opponent_code: latestPredRow.opponent_code,
          opponent_name: latestPredRow.opponent_name,
          model_version: latestPredRow.model_version,
          is_preliminary: Boolean(latestPredRow.is_preliminary),
          confidence_score: toNumOrNull(latestPredRow.confidence_score),
          data_coverage_pct: toNumOrNull(latestPredRow.data_coverage_pct),
          pbks_win_prob: toNumOrNull(latestPredRow.pbks_win_prob),
          opponent_win_prob: toNumOrNull(latestPredRow.opponent_win_prob),
          created_at: latestPredRow.created_at,
        }
      : null;

    return res.status(200).json({
      primary_team: serializeTeam(pbks),
      teams_count: Number(teamsRes.rows[0]?.cnt || 0),
      captain,
      vice_captain: viceCaptain,
      squad_counts: {
        total,
        by_role: byRole,
        by_availability: byAvailability,
        overseas,
        players_with_stats: withStats,
        stats_coverage_pct: statsCoveragePct,
      },
      top_players: topPlayers,
      active_match: activeMatch,
      latest_prediction: latestPrediction,
      saved_squads_count: Number(squadsCntRes.rows[0]?.cnt || 0),
      saved_reports_count: Number(reportsCntRes.rows[0]?.cnt || 0),
      historical_matches_count: Number(histCntRes.rows[0]?.cnt || 0),
      recent_imports: importsRes.rows,
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/cricket/search?q=
router.get('/search', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 1) {
      return res.status(200).json({ players: [], teams: [], matches: [], squads: [] });
    }
    const like = `%${q}%`;

    const [playersRes, teamsRes, matchesRes, squadsRes] = await Promise.all([
      query(
        `SELECT p.id, p.full_name, p.role, p.designation, p.is_captain, p.team_id,
                t.code AS team_code, t.name AS team_name
         FROM kingsiq.players p
         JOIN kingsiq.teams t ON t.id = p.team_id
         WHERE p.full_name ILIKE $1 OR p.role ILIKE $1 OR COALESCE(p.designation, '') ILIKE $1
         ORDER BY t.is_primary DESC, p.is_captain DESC, p.full_name ASC
         LIMIT 10`,
        [like]
      ),
      query(
        `SELECT id, code, name, short_name, primary_color, is_primary
         FROM kingsiq.teams
         WHERE name ILIKE $1 OR code ILIKE $1 OR COALESCE(short_name, '') ILIKE $1
         ORDER BY is_primary DESC, name ASC
         LIMIT 8`,
        [like]
      ),
      query(
        `SELECT m.id, m.name, m.venue, m.status, m.match_date, ot.code AS opponent_code
         FROM kingsiq.matches m
         LEFT JOIN kingsiq.teams ot ON ot.id = m.opponent_team_id
         WHERE m.name ILIKE $1 OR COALESCE(m.venue, '') ILIKE $1 OR COALESCE(ot.code, '') ILIKE $1
         ORDER BY m.updated_at DESC
         LIMIT 8`,
        [like]
      ),
      query(
        `SELECT sc.id, sc.name, sc.description, sc.balance_score, t.code AS team_code
         FROM kingsiq.squad_combinations sc
         JOIN kingsiq.teams t ON t.id = sc.team_id
         WHERE sc.name ILIKE $1 OR COALESCE(sc.description, '') ILIKE $1
         ORDER BY sc.updated_at DESC
         LIMIT 6`,
        [like]
      ),
    ]);

    return res.status(200).json({
      query: q,
      players: playersRes.rows,
      teams: teamsRes.rows,
      matches: matchesRes.rows,
      squads: squadsRes.rows.map((s) => ({
        ...s,
        balance_score: toNumOrNull(s.balance_score),
      })),
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
