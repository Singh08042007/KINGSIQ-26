'use strict';

const express = require('express');
const { z } = require('zod');
const { v4: uuidv4 } = require('uuid');
const { pool, query } = require('../../db/pool');
const { predictPreMatch, predictLiveMatch, computeMatchAnalytics, compareTeams } = require('../../services/pythonClient');
const { generateDeepLiveMatchAnalysis, generateDeepPreMatchAnalysis } = require('../../services/cricketGeminiService');
const { requireAiMode } = require('../../services/configStore');
const {
  uuidSchema,
  getPrimaryTeam,
  loadPlayersWithStats,
  loadTeamPlayersWithStats,
  loadHistoricalMatchesForModel,
  computeH2HRecord,
  resolveSquadPlayerIds,
  flattenPlayerForPython,
  toNumOrNull,
  toIntOrNull,
} = require('../../services/cricketHelpers');

const router = express.Router();

const createMatchSchema = z.object({
  name: z.string().trim().min(2).max(160),
  opponent_team_id: z.string().uuid('opponent_team_id is required.'),
  pbks_squad_id: z.string().uuid().nullable().optional(),
  opponent_squad_id: z.string().uuid().nullable().optional(),
  pbks_player_ids: z.array(z.string().uuid()).optional(),
  opponent_player_ids: z.array(z.string().uuid()).optional(),
  venue: z.string().trim().max(200).nullable().optional(),
  pitch_type: z.string().trim().max(60).optional().default('Balanced'),
  weather: z.string().trim().max(80).optional().default('Clear'),
  dew_factor: z.boolean().optional().default(false),
  match_date: z.string().trim().nullable().optional(),
  format: z.enum(['T20', 'ODI']).optional().default('T20'),
  overs_limit: z.number().int().min(1).max(50).optional(),
  toss_winner_team_id: z.string().uuid().nullable().optional(),
  toss_decision: z.enum(['bat', 'bowl', 'Bat', 'Bowl']).nullable().optional(),
  batting_first_team_id: z.string().uuid().nullable().optional(),
});

const scoreUpdateSchema = z.object({
  innings_number: z.number().int().min(1).max(2).optional(),
  update_mode: z.enum(['manual', 'ball_by_ball']).optional().default('manual'),
  total_runs: z.number().int().min(0).max(999),
  wickets: z.number().int().min(0).max(10),
  overs: z.number().int().min(0).max(50),
  balls: z.number().int().min(0).max(5),
  target: z.number().int().min(1).max(1000).nullable().optional(),
  runs_delta: z.number().int().min(0).max(36).optional(),
  wickets_delta: z.number().int().min(0).max(4).optional(),
  is_boundary_four: z.boolean().optional().default(false),
  is_boundary_six: z.boolean().optional().default(false),
  is_dot: z.boolean().optional().default(false),
  extra_type: z.string().trim().max(20).nullable().optional(),
  extra_runs: z.number().int().min(0).max(10).optional().default(0),
  striker_name: z.string().trim().max(100).nullable().optional(),
  striker_runs: z.number().int().min(0).nullable().optional(),
  striker_balls: z.number().int().min(0).nullable().optional(),
  non_striker_name: z.string().trim().max(100).nullable().optional(),
  non_striker_runs: z.number().int().min(0).nullable().optional(),
  non_striker_balls: z.number().int().min(0).nullable().optional(),
  bowler_name: z.string().trim().max(100).nullable().optional(),
  bowler_overs: z.number().min(0).max(15).nullable().optional(),
  bowler_runs: z.number().int().min(0).nullable().optional(),
  bowler_wickets: z.number().int().min(0).max(10).nullable().optional(),
  commentary: z.string().trim().max(500).nullable().optional(),
});

const resetInningsSchema = z.object({
  innings_number: z.number().int().min(1).max(2).optional(),
  confirm: z.boolean(),
});

const completeMatchSchema = z.object({
  winner_team_id: z.string().uuid().nullable().optional(),
  result_summary: z.string().trim().max(300).nullable().optional(),
});

function formatOverLabel(overs, balls) {
  return `${Number(overs || 0)}.${Number(balls || 0)}`;
}

function parseOverLabelToBalls(label) {
  if (!label) return 0;
  const parts = String(label).trim().split('.');
  const ov = Number.parseInt(parts[0], 10);
  const b = parts.length > 1 ? Number.parseInt(parts[1], 10) : 0;
  if (!Number.isFinite(ov) || ov < 0) return 0;
  const validBalls = Number.isFinite(b) && b >= 0 && b < 6 ? b : 0;
  return ov * 6 + validBalls;
}

async function syncLivePredictionHead(client, matchId) {
  const mRes = await client.query(
    `SELECT id, pbks_team_id, opponent_team_id FROM kingsiq.matches WHERE id = $1`,
    [matchId]
  );
  if (mRes.rows.length === 0) return;
  const m = mRes.rows[0];

  await client.query(
    `DELETE FROM kingsiq.match_predictions WHERE match_id = $1 AND prediction_type = 'live'`,
    [matchId]
  );

  const headRes = await client.query(
    `SELECT * FROM kingsiq.prediction_history
     WHERE match_id = $1 AND score_update_id IS NOT NULL
     ORDER BY created_at DESC
     LIMIT 1`,
    [matchId]
  );
  if (headRes.rows.length === 0) return;
  const head = headRes.rows[0];
  const outputPayload = {
    pbks_win_prob: toNumOrNull(head.pbks_win_prob) ?? 50,
    opponent_win_prob: toNumOrNull(head.opponent_win_prob) ?? 50,
    delta_pbks_prob: toNumOrNull(head.delta_pbks_prob) ?? 0,
    momentum: head.momentum || 'Balanced',
    match_phase: head.phase || 'In Play',
    over_label: head.over_label || '0.0',
    key_factors: Array.isArray(head.key_factors) ? head.key_factors : [],
    model_version: head.model_version || 'kingsiq-live-dls-v1.0',
  };
  await client.query(
    `INSERT INTO kingsiq.match_predictions
       (id, match_id, prediction_type, pbks_team_id, opponent_team_id,
        model_version, is_preliminary, confidence_score, data_coverage_pct,
        pbks_win_prob, opponent_win_prob, inputs_snapshot, output_payload)
     VALUES ($1, $2, 'live', $3, $4, $5, FALSE, NULL, NULL, $6, $7, $8::jsonb, $9::jsonb)`,
    [
      uuidv4(),
      m.id,
      m.pbks_team_id,
      m.opponent_team_id,
      outputPayload.model_version,
      outputPayload.pbks_win_prob,
      outputPayload.opponent_win_prob,
      JSON.stringify({
        innings_number: head.innings_number,
        over_label: head.over_label,
        total_runs: head.total_runs,
        wickets: head.wickets,
      }),
      JSON.stringify(outputPayload),
    ]
  );
}

async function fetchFullMatch(matchId, client = null) {
  const exec = client ? client.query.bind(client) : query;
  const mRes = await exec(
    `SELECT m.*,
            pt.code AS pbks_code, pt.name AS pbks_name, pt.primary_color AS pbks_color,
            ot.code AS opponent_code, ot.name AS opponent_name, ot.primary_color AS opponent_color,
            wt.code AS winner_code, wt.name AS winner_name
     FROM kingsiq.matches m
     LEFT JOIN kingsiq.teams pt ON pt.id = m.pbks_team_id
     LEFT JOIN kingsiq.teams ot ON ot.id = m.opponent_team_id
     LEFT JOIN kingsiq.teams wt ON wt.id = m.winner_team_id
     WHERE m.id = $1`,
    [matchId]
  );
  if (mRes.rows.length === 0) return null;
  const match = mRes.rows[0];

  const [inningsRes, updatesRes, xiRes, probHistRes, latestPredRes, teamCountsRes, deepPredRes] = await Promise.all([
    exec(
      `SELECT i.*,
              bt.code AS batting_team_code, bt.name AS batting_team_name,
              bwt.code AS bowling_team_code, bwt.name AS bowling_team_name
       FROM kingsiq.match_innings i
       LEFT JOIN kingsiq.teams bt ON bt.id = i.batting_team_id
       LEFT JOIN kingsiq.teams bwt ON bwt.id = i.bowling_team_id
       WHERE i.match_id = $1
       ORDER BY i.innings_number ASC`,
      [matchId]
    ),
    exec(
      `SELECT * FROM kingsiq.score_updates
       WHERE match_id = $1 AND is_reverted = FALSE
       ORDER BY innings_number ASC, sequence_no ASC`,
      [matchId]
    ),
    exec(
      `SELECT xi.*, p.full_name, p.role, p.bowling_type, p.designation,
              t.code AS team_code,
              EXISTS (SELECT 1 FROM kingsiq.player_stats ps WHERE ps.player_id = p.id) AS has_stats
       FROM kingsiq.match_playing_xis xi
       JOIN kingsiq.players p ON p.id = xi.player_id
       JOIN kingsiq.teams t ON t.id = xi.team_id
       WHERE xi.match_id = $1
       ORDER BY xi.team_id, COALESCE(xi.batting_order, 99) ASC`,
      [matchId]
    ),
    exec(
      `SELECT * FROM kingsiq.prediction_history
       WHERE match_id = $1
       ORDER BY created_at ASC`,
      [matchId]
    ),
    exec(
      `SELECT * FROM kingsiq.match_predictions
       WHERE match_id = $1 AND prediction_type IN ('live', 'pre_match')
       ORDER BY created_at DESC
       LIMIT 1`,
      [matchId]
    ),
    exec(
      `SELECT p.team_id,
              COUNT(DISTINCT p.id)::int AS player_count,
              COUNT(DISTINCT ps.player_id)::int AS with_stats
       FROM kingsiq.players p
       LEFT JOIN kingsiq.player_stats ps ON ps.player_id = p.id
       WHERE p.team_id = ANY($1::uuid[])
       GROUP BY p.team_id`,
      [[match.pbks_team_id, match.opponent_team_id].filter(Boolean)]
    ),
    exec(
      `SELECT output_payload, model_version, created_at
       FROM kingsiq.match_predictions
       WHERE match_id = $1 AND prediction_type = 'deep_analysis'
       ORDER BY created_at DESC
       LIMIT 1`,
      [matchId]
    ),
  ]);

  const pbksXi = xiRes.rows.filter((x) => x.team_id === match.pbks_team_id);
  const opponentXi = xiRes.rows.filter((x) => x.team_id === match.opponent_team_id);
  const countMap = new Map(teamCountsRes.rows.map((r) => [r.team_id, r]));
  const pbksTeamCnt = countMap.get(match.pbks_team_id) || { player_count: 0, with_stats: 0 };
  const oppTeamCnt = countMap.get(match.opponent_team_id) || { player_count: 0, with_stats: 0 };

  const squadReadiness = {
    pbks_count: pbksXi.length > 0 ? pbksXi.length : Number(pbksTeamCnt.player_count || 0),
    pbks_total_squad: Number(pbksTeamCnt.player_count || 0),
    pbks_with_stats: pbksXi.length > 0
      ? pbksXi.filter((x) => x.has_stats).length
      : Number(pbksTeamCnt.with_stats || 0),
    opponent_count: opponentXi.length > 0 ? opponentXi.length : Number(oppTeamCnt.player_count || 0),
    opponent_total_squad: Number(oppTeamCnt.player_count || 0),
    opponent_with_stats: opponentXi.length > 0
      ? opponentXi.filter((x) => x.has_stats).length
      : Number(oppTeamCnt.with_stats || 0),
  };

  const probHistory = probHistRes.rows.map((p) => ({
    ...p,
    pbks_win_prob: toNumOrNull(p.pbks_win_prob),
    opponent_win_prob: toNumOrNull(p.opponent_win_prob),
    delta_pbks_prob: toNumOrNull(p.delta_pbks_prob),
  }));

  const latestPred = latestPredRes.rows[0]
    ? {
        ...latestPredRes.rows[0],
        pbks_win_prob: toNumOrNull(latestPredRes.rows[0].pbks_win_prob),
        opponent_win_prob: toNumOrNull(latestPredRes.rows[0].opponent_win_prob),
        confidence_score: toNumOrNull(latestPredRes.rows[0].confidence_score),
        data_coverage_pct: toNumOrNull(latestPredRes.rows[0].data_coverage_pct),
      }
    : null;

  const deepPayload = deepPredRes.rows[0]?.output_payload || null;

  return {
    match,
    innings: inningsRes.rows,
    score_updates: updatesRes.rows,
    pbks_xi: pbksXi,
    opponent_xi: opponentXi,
    probability_history: probHistory,
    latest_prediction: latestPred,
    squad_readiness: squadReadiness,
    deep_analysis: deepPayload?.deep_analysis || null,
    deep_ai_meta: deepPayload?.ai_meta || null,
  };
}

async function getPreMatchBaselineProb(match, client) {
  const preRes = await client.query(
    `SELECT pbks_win_prob FROM kingsiq.match_predictions
     WHERE match_id = $1 AND prediction_type = 'pre_match'
     ORDER BY created_at DESC LIMIT 1`,
    [match.id]
  );
  if (preRes.rows.length > 0) {
    return toNumOrNull(preRes.rows[0].pbks_win_prob) ?? 50;
  }
  return 50;
}

async function loadMatchXiBundles(match, client) {
  const xiRes = await client.query(
    `SELECT team_id, player_id FROM kingsiq.match_playing_xis WHERE match_id = $1`,
    [match.id]
  );
  const pbksIds = xiRes.rows.filter((r) => r.team_id === match.pbks_team_id).map((r) => r.player_id);
  const oppIds = xiRes.rows.filter((r) => r.team_id === match.opponent_team_id).map((r) => r.player_id);
  const pbksBundle = await loadPlayersWithStats(pbksIds, client);
  const oppBundle = await loadPlayersWithStats(oppIds, client);
  return { pbksBundle, oppBundle };
}

async function recomputeInningsTotals(client, matchId, inningsNumber, explicitTarget = null) {
  const upsRes = await client.query(
    `SELECT * FROM kingsiq.score_updates
     WHERE match_id = $1 AND innings_number = $2 AND is_reverted = FALSE
     ORDER BY sequence_no ASC`,
    [matchId, inningsNumber]
  );
  const updates = upsRes.rows;

  let extras = 0;
  let fours = 0;
  let sixes = 0;
  let dotBalls = 0;
  for (const u of updates) {
    extras += Number(u.extra_runs || 0);
    if (u.is_boundary_four) fours += 1;
    if (u.is_boundary_six) sixes += 1;
    if (u.is_dot) dotBalls += 1;
  }

  const last = updates.length > 0 ? updates[updates.length - 1] : null;
  const totalRuns = last ? Number(last.total_runs) : 0;
  const wickets = last ? Number(last.wickets) : 0;
  const overs = last ? Number(last.overs) : 0;
  const balls = last ? Number(last.balls) : 0;

  let targetClause = '';
  const params = [matchId, inningsNumber, totalRuns, wickets, overs, balls, extras, fours, sixes, dotBalls];
  if (explicitTarget !== null && explicitTarget !== undefined) {
    params.push(explicitTarget);
    targetClause = `, target = $${params.length}`;
  }

  const upd = await client.query(
    `UPDATE kingsiq.match_innings
     SET total_runs = $3,
         wickets = $4,
         overs = $5,
         balls = $6,
         extras = $7,
         fours = $8,
         sixes = $9,
         dot_balls = $10
         ${targetClause},
         updated_at = NOW()
     WHERE match_id = $1 AND innings_number = $2
     RETURNING *`,
    params
  );

  return upd.rows[0] || null;
}

// GET /api/cricket/matches
router.get('/matches', async (req, res, next) => {
  try {
    const includeHistorical = String(req.query.include_historical || 'false').toLowerCase() === 'true';
    const where = includeHistorical ? '' : `WHERE m.is_historical = FALSE`;
    const result = await query(
      `SELECT m.*,
              pt.code AS pbks_code, pt.name AS pbks_name, pt.primary_color AS pbks_color,
              ot.code AS opponent_code, ot.name AS opponent_name, ot.primary_color AS opponent_color,
              wt.code AS winner_code
       FROM kingsiq.matches m
       LEFT JOIN kingsiq.teams pt ON pt.id = m.pbks_team_id
       LEFT JOIN kingsiq.teams ot ON ot.id = m.opponent_team_id
       LEFT JOIN kingsiq.teams wt ON wt.id = m.winner_team_id
       ${where}
       ORDER BY CASE m.status WHEN 'live' THEN 0 WHEN 'scheduled' THEN 1 ELSE 2 END,
                m.updated_at DESC`
    );

    const matchIds = result.rows.map((r) => r.id);
    const innMap = new Map();
    const probMap = new Map();

    if (matchIds.length > 0) {
      const [innRes, probRes] = await Promise.all([
        query(
          `SELECT i.*,
                  bt.code AS batting_team_code, bt.name AS batting_team_name,
                  bwt.code AS bowling_team_code, bwt.name AS bowling_team_name
           FROM kingsiq.match_innings i
           LEFT JOIN kingsiq.teams bt ON bt.id = i.batting_team_id
           LEFT JOIN kingsiq.teams bwt ON bwt.id = i.bowling_team_id
           WHERE i.match_id = ANY($1::uuid[])
           ORDER BY i.innings_number ASC`,
          [matchIds]
        ),
        query(
          `SELECT DISTINCT ON (match_id) *
           FROM kingsiq.prediction_history
           WHERE match_id = ANY($1::uuid[])
           ORDER BY match_id, created_at DESC`,
          [matchIds]
        ),
      ]);
      for (const inn of innRes.rows) {
        if (!innMap.has(inn.match_id)) innMap.set(inn.match_id, []);
        innMap.get(inn.match_id).push(inn);
      }
      for (const p of probRes.rows) {
        probMap.set(p.match_id, {
          pbks_win_prob: toNumOrNull(p.pbks_win_prob),
          opponent_win_prob: toNumOrNull(p.opponent_win_prob),
          delta_pbks_prob: toNumOrNull(p.delta_pbks_prob),
          momentum: p.momentum,
          over_label: p.over_label,
          phase: p.phase,
        });
      }
    }

    const matches = result.rows.map((m) => ({
      ...m,
      innings: innMap.get(m.id) || [],
      latest_probability: probMap.get(m.id) || null,
    }));

    return res.status(200).json({ matches });
  } catch (err) {
    return next(err);
  }
});

// POST /api/cricket/matches
router.post('/matches', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const parsed = createMatchSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid match creation payload.', details: parsed.error.issues });
    }
    const d = parsed.data;
    const pbksTeam = await getPrimaryTeam(client);
    if (!pbksTeam) return res.status(404).json({ error: 'Primary team PBKS not found.' });

    const oppRes = await client.query(`SELECT * FROM kingsiq.teams WHERE id = $1`, [d.opponent_team_id]);
    if (oppRes.rows.length === 0) return res.status(404).json({ error: 'Opponent team not found.' });
    const opponentTeam = oppRes.rows[0];

    const oversLimit = d.overs_limit || (d.format === 'ODI' ? 50 : 20);
    let battingFirstId = d.batting_first_team_id || null;
    if (!battingFirstId && d.toss_winner_team_id && d.toss_decision) {
      const dec = d.toss_decision.toLowerCase();
      if (dec === 'bat') battingFirstId = d.toss_winner_team_id;
      else battingFirstId = d.toss_winner_team_id === pbksTeam.id ? opponentTeam.id : pbksTeam.id;
    }
    if (!battingFirstId) battingFirstId = pbksTeam.id;
    const bowlingFirstId = battingFirstId === pbksTeam.id ? opponentTeam.id : pbksTeam.id;

    const [pbksResolved, oppResolved] = await Promise.all([
      resolveSquadPlayerIds({
        squadId: d.pbks_squad_id,
        playerIds: d.pbks_player_ids,
        fallbackTeamId: pbksTeam.id,
      }),
      resolveSquadPlayerIds({
        squadId: d.opponent_squad_id,
        playerIds: d.opponent_player_ids,
        fallbackTeamId: opponentTeam.id,
      }),
    ]);

    const matchId = uuidv4();
    await client.query('BEGIN');

    await client.query(
      `INSERT INTO kingsiq.matches
         (id, name, pbks_team_id, opponent_team_id, pbks_squad_id, opponent_squad_id,
          venue, pitch_type, weather, dew_factor, match_date, format, overs_limit,
          toss_winner_team_id, toss_decision, batting_first_team_id, status, current_innings)
       VALUES
         ($1, $2, $3, $4, $5, $6,
          $7, $8, $9, $10, COALESCE($11::timestamptz, NOW()), $12, $13,
          $14, $15, $16, 'scheduled', 1)`,
      [
        matchId,
        d.name,
        pbksTeam.id,
        opponentTeam.id,
        d.pbks_squad_id || null,
        d.opponent_squad_id || null,
        d.venue || pbksTeam.home_venue || null,
        d.pitch_type || 'Balanced',
        d.weather || 'Clear',
        Boolean(d.dew_factor),
        d.match_date || null,
        d.format || 'T20',
        oversLimit,
        d.toss_winner_team_id || null,
        d.toss_decision || null,
        battingFirstId,
      ]
    );

    // Insert Playing XIs
    for (let i = 0; i < pbksResolved.playerIds.length; i += 1) {
      const pid = pbksResolved.playerIds[i];
      await client.query(
        `INSERT INTO kingsiq.match_playing_xis (id, match_id, team_id, player_id, batting_order, is_captain, is_vice_captain)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (match_id, team_id, player_id) DO NOTHING`,
        [
          uuidv4(),
          matchId,
          pbksTeam.id,
          pid,
          i + 1,
          pbksResolved.captainId === pid,
          pbksResolved.viceCaptainId === pid,
        ]
      );
    }
    for (let i = 0; i < oppResolved.playerIds.length; i += 1) {
      const pid = oppResolved.playerIds[i];
      await client.query(
        `INSERT INTO kingsiq.match_playing_xis (id, match_id, team_id, player_id, batting_order, is_captain, is_vice_captain)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (match_id, team_id, player_id) DO NOTHING`,
        [
          uuidv4(),
          matchId,
          opponentTeam.id,
          pid,
          i + 1,
          oppResolved.captainId === pid,
          oppResolved.viceCaptainId === pid,
        ]
      );
    }

    // Initialize Innings 1 and Innings 2
    await client.query(
      `INSERT INTO kingsiq.match_innings (id, match_id, innings_number, batting_team_id, bowling_team_id)
       VALUES ($1, $2, 1, $3, $4), ($5, $2, 2, $4, $3)`,
      [uuidv4(), matchId, battingFirstId, bowlingFirstId, uuidv4()]
    );

    await client.query('COMMIT');

    // Compute initial pre-match prediction ONLY if BOTH teams have uploaded players!
    try {
      const [pbksBundle, oppBundle, historicalMatches] = await Promise.all([
        loadPlayersWithStats(pbksResolved.playerIds),
        loadPlayersWithStats(oppResolved.playerIds),
        loadHistoricalMatchesForModel(),
      ]);
      if (pbksBundle.length > 0 && oppBundle.length > 0) {
        const tossWinnerCode =
          d.toss_winner_team_id === pbksTeam.id
            ? pbksTeam.code
            : d.toss_winner_team_id === opponentTeam.id
              ? opponentTeam.code
              : null;
        const prePred = await predictPreMatch({
          pbks_xi: pbksBundle.map(flattenPlayerForPython),
          opponent_xi: oppBundle.map(flattenPlayerForPython),
          venue: d.venue || pbksTeam.home_venue || '',
          pitch_type: d.pitch_type || 'Balanced',
          weather: d.weather || 'Clear',
          dew_factor: Boolean(d.dew_factor),
          toss_winner: tossWinnerCode,
          toss_decision: d.toss_decision || null,
          historical_matches: historicalMatches,
          h2h_records: [],
        });

        if (prePred && prePred.can_predict !== false && prePred.pbks_win_prob !== null) {
          await query(
            `INSERT INTO kingsiq.match_predictions
               (id, match_id, prediction_type, pbks_team_id, opponent_team_id,
                model_version, is_preliminary, confidence_score, data_coverage_pct,
                pbks_win_prob, opponent_win_prob, inputs_snapshot, output_payload)
             VALUES ($1, $2, 'pre_match', $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb)`,
            [
              uuidv4(),
              matchId,
              pbksTeam.id,
              opponentTeam.id,
              prePred.model_version || 'kingsiq-prematch-v1.0',
              Boolean(prePred.is_preliminary ?? true),
              toNumOrNull(prePred.confidence_score),
              toNumOrNull(prePred.data_coverage_pct),
              toNumOrNull(prePred.pbks_win_prob) ?? 50,
              toNumOrNull(prePred.opponent_win_prob) ?? 50,
              JSON.stringify({ venue: d.venue, pitch_type: d.pitch_type, format: d.format }),
              JSON.stringify(prePred),
            ]
          );

          await query(
            `INSERT INTO kingsiq.prediction_history
               (id, match_id, innings_number, over_label, phase, total_runs, wickets,
                pbks_win_prob, opponent_win_prob, delta_pbks_prob, momentum, key_factors, model_version)
             VALUES ($1, $2, 1, '0.0', 'Pre-Match', 0, 0, $3, $4, 0, 'Balanced', $5::jsonb, $6)`,
            [
              uuidv4(),
              matchId,
              toNumOrNull(prePred.pbks_win_prob) ?? 50,
              toNumOrNull(prePred.opponent_win_prob) ?? 50,
              JSON.stringify(prePred.factor_contributions || []),
              prePred.model_version || 'kingsiq-prematch-v1.0',
            ]
          );
        }
      }
    } catch (_) {
      // Non-fatal; match is created and pre-match prediction can be run after both files are uploaded
    }

    const full = await fetchFullMatch(matchId);
    return res.status(201).json(full);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    return next(err);
  } finally {
    client.release();
  }
});

// GET /api/cricket/matches/:id
router.get('/matches/:id', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) return res.status(400).json({ error: idParsed.error.issues[0].message });
    const full = await fetchFullMatch(idParsed.data);
    if (!full) return res.status(404).json({ error: 'Match not found.' });
    return res.status(200).json(full);
  } catch (err) {
    return next(err);
  }
});

// PUT /api/cricket/matches/:id
router.put('/matches/:id', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) return res.status(400).json({ error: idParsed.error.issues[0].message });

    const { name, venue, pitch_type, weather, dew_factor, toss_winner_team_id, toss_decision } = req.body || {};
    const upd = await query(
      `UPDATE kingsiq.matches
       SET name = COALESCE($2, name),
           venue = COALESCE($3, venue),
           pitch_type = COALESCE($4, pitch_type),
           weather = COALESCE($5, weather),
           dew_factor = COALESCE($6, dew_factor),
           toss_winner_team_id = COALESCE($7, toss_winner_team_id),
           toss_decision = COALESCE($8, toss_decision),
           updated_at = NOW()
       WHERE id = $1
       RETURNING id`,
      [
        idParsed.data,
        name ?? null,
        venue ?? null,
        pitch_type ?? null,
        weather ?? null,
        dew_factor !== undefined ? Boolean(dew_factor) : null,
        toss_winner_team_id ?? null,
        toss_decision ?? null,
      ]
    );
    if (upd.rows.length === 0) return res.status(404).json({ error: 'Match not found.' });
    const full = await fetchFullMatch(idParsed.data);
    return res.status(200).json(full);
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/cricket/matches/:id
router.delete('/matches/:id', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) return res.status(400).json({ error: idParsed.error.issues[0].message });
    const del = await query(`DELETE FROM kingsiq.matches WHERE id = $1 RETURNING id`, [idParsed.data]);
    if (del.rows.length === 0) return res.status(404).json({ error: 'Match not found.' });
    return res.status(200).json({ deleted: true, match_id: idParsed.data });
  } catch (err) {
    return next(err);
  }
});

// POST /api/cricket/matches/:id/start
router.post('/matches/:id/start', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) return res.status(400).json({ error: idParsed.error.issues[0].message });
    const upd = await query(
      `UPDATE kingsiq.matches SET status = 'live', updated_at = NOW() WHERE id = $1 RETURNING id`,
      [idParsed.data]
    );
    if (upd.rows.length === 0) return res.status(404).json({ error: 'Match not found.' });
    const full = await fetchFullMatch(idParsed.data);
    return res.status(200).json(full);
  } catch (err) {
    return next(err);
  }
});

// POST /api/cricket/matches/:id/score-update
router.post('/matches/:id/score-update', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) return res.status(400).json({ error: idParsed.error.issues[0].message });
    const parsed = scoreUpdateSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid score update payload.', details: parsed.error.issues });
    }
    const d = parsed.data;

    await client.query('BEGIN');

    const mRes = await client.query(
      `SELECT m.*, pt.code AS pbks_code, ot.code AS opponent_code
       FROM kingsiq.matches m
       LEFT JOIN kingsiq.teams pt ON pt.id = m.pbks_team_id
       LEFT JOIN kingsiq.teams ot ON ot.id = m.opponent_team_id
       WHERE m.id = $1`,
      [idParsed.data]
    );
    if (mRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Match not found.' });
    }
    const match = mRes.rows[0];
    const inningsNumber = d.innings_number || match.current_innings || 1;
    const oversLimit = Number(match.overs_limit || 20);

    if (d.overs > oversLimit || (d.overs === oversLimit && d.balls > 0)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: `Overs cannot exceed match limit (${oversLimit}.0).` });
    }

    const innRes = await client.query(
      `SELECT * FROM kingsiq.match_innings WHERE match_id = $1 AND innings_number = $2`,
      [match.id, inningsNumber]
    );
    if (innRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: `Innings ${inningsNumber} is not initialized for this match.` });
    }
    const currentInnings = innRes.rows[0];

    const seqRes = await client.query(
      `SELECT COALESCE(MAX(sequence_no), 0)::int AS max_seq
       FROM kingsiq.score_updates
       WHERE match_id = $1 AND innings_number = $2 AND is_reverted = FALSE`,
      [match.id, inningsNumber]
    );
    const nextSeq = Number(seqRes.rows[0]?.max_seq || 0) + 1;

    const runsDelta = d.runs_delta !== undefined ? d.runs_delta : Math.max(0, d.total_runs - Number(currentInnings.total_runs || 0));
    const wicketsDelta = d.wickets_delta !== undefined ? d.wickets_delta : Math.max(0, d.wickets - Number(currentInnings.wickets || 0));

    const updateId = uuidv4();
    await client.query(
      `INSERT INTO kingsiq.score_updates
         (id, match_id, innings_number, sequence_no, update_mode,
          total_runs, wickets, overs, balls, runs_delta, wickets_delta,
          is_boundary_four, is_boundary_six, is_dot, extra_type, extra_runs,
          striker_name, striker_runs, striker_balls,
          non_striker_name, non_striker_runs, non_striker_balls,
          bowler_name, bowler_overs, bowler_runs, bowler_wickets, commentary)
       VALUES
         ($1, $2, $3, $4, $5,
          $6, $7, $8, $9, $10, $11,
          $12, $13, $14, $15, $16,
          $17, $18, $19,
          $20, $21, $22,
          $23, $24, $25, $26, $27)`,
      [
        updateId,
        match.id,
        inningsNumber,
        nextSeq,
        d.update_mode || 'manual',
        d.total_runs,
        d.wickets,
        d.overs,
        d.balls,
        runsDelta,
        wicketsDelta,
        Boolean(d.is_boundary_four),
        Boolean(d.is_boundary_six),
        Boolean(d.is_dot),
        d.extra_type || null,
        d.extra_runs || 0,
        d.striker_name || null,
        toIntOrNull(d.striker_runs),
        toIntOrNull(d.striker_balls),
        d.non_striker_name || null,
        toIntOrNull(d.non_striker_runs),
        toIntOrNull(d.non_striker_balls),
        d.bowler_name || null,
        toNumOrNull(d.bowler_overs),
        toIntOrNull(d.bowler_runs),
        toIntOrNull(d.bowler_wickets),
        d.commentary || null,
      ]
    );

    const updatedInnings = await recomputeInningsTotals(client, match.id, inningsNumber, d.target ?? null);

    // Keep Innings 2 target synced whenever Innings 1 total changes and a target was already set
    if (inningsNumber === 1) {
      await client.query(
        `UPDATE kingsiq.match_innings
         SET target = $2, updated_at = NOW()
         WHERE match_id = $1 AND innings_number = 2 AND target IS NOT NULL`,
        [match.id, Number(updatedInnings.total_runs || 0) + 1]
      );
    }

    // Promote match status to live if scheduled
    await client.query(
      `UPDATE kingsiq.matches
       SET status = CASE WHEN status = 'scheduled' THEN 'live' ELSE status END,
           current_innings = $2,
           updated_at = NOW()
       WHERE id = $1`,
      [match.id, inningsNumber]
    );

    // Fetch prior probability & pre-match baseline sequentially on transaction client
    const prevProbRes = await client.query(
      `SELECT pbks_win_prob FROM kingsiq.prediction_history WHERE match_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [match.id]
    );
    const preMatchProb = await getPreMatchBaselineProb(match, client);
    const xiBundles = await loadMatchXiBundles(match, client);
    const previousPbksProb = prevProbRes.rows.length > 0 ? toNumOrNull(prevProbRes.rows[0].pbks_win_prob) : preMatchProb;

    const battingTeamIsPbks = updatedInnings.batting_team_id === match.pbks_team_id;
    const totalRunsNow = Number(updatedInnings.total_runs || 0);
    const oversNow = Number(updatedInnings.overs || 0);
    const ballsNow = Number(updatedInnings.balls || 0);
    const matchState = {
      innings_number: inningsNumber,
      batting_team_is_pbks: battingTeamIsPbks,
      is_pbks_batting: battingTeamIsPbks,
      batting_team: battingTeamIsPbks ? match.pbks_code : match.opponent_code,
      batting_team_code: battingTeamIsPbks ? match.pbks_code : match.opponent_code,
      bowling_team_code: battingTeamIsPbks ? match.opponent_code : match.pbks_code,
      runs: totalRunsNow,
      total_runs: totalRunsNow,
      wickets: Number(updatedInnings.wickets || 0),
      overs: oversNow,
      balls: ballsNow,
      balls_completed: oversNow * 6 + ballsNow,
      overs_limit: oversLimit,
      target: updatedInnings.target !== null ? Number(updatedInnings.target) : null,
      venue: match.venue || null,
      pitch_type: match.pitch_type || 'Balanced',
      dew_factor: Boolean(match.dew_factor),
      format: match.format || 'T20',
    };

    const livePrediction = await predictLiveMatch({
      pre_match_pbks_prob: preMatchProb,
      previous_pbks_prob: previousPbksProb,
      match_state: matchState,
      pbks_xi: xiBundles.pbksBundle.map(flattenPlayerForPython),
      opponent_xi: xiBundles.oppBundle.map(flattenPlayerForPython),
    });

    const overLabel = formatOverLabel(d.overs, d.balls);
    const pbksProb = toNumOrNull(livePrediction.pbks_win_prob) ?? 50;
    const oppProb = toNumOrNull(livePrediction.opponent_win_prob) ?? Math.round((100 - pbksProb) * 10) / 10;
    const deltaProb =
      toNumOrNull(livePrediction.delta_pbks_prob) ??
      Math.round((pbksProb - (previousPbksProb ?? pbksProb)) * 10) / 10;

    await client.query(
      `INSERT INTO kingsiq.prediction_history
         (id, match_id, score_update_id, innings_number, over_label, phase,
          total_runs, wickets, pbks_win_prob, opponent_win_prob, delta_pbks_prob,
          momentum, key_factors, model_version)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14)`,
      [
        uuidv4(),
        match.id,
        updateId,
        inningsNumber,
        overLabel,
        livePrediction.match_phase || 'In Play',
        d.total_runs,
        d.wickets,
        pbksProb,
        oppProb,
        deltaProb,
        livePrediction.momentum || 'Balanced',
        JSON.stringify(livePrediction.key_factors || []),
        livePrediction.model_version || 'kingsiq-live-dls-v1.0',
      ]
    );

    await client.query(
      `INSERT INTO kingsiq.match_predictions
         (id, match_id, prediction_type, pbks_team_id, opponent_team_id,
          model_version, is_preliminary, confidence_score, data_coverage_pct,
          pbks_win_prob, opponent_win_prob, inputs_snapshot, output_payload)
       VALUES ($1, $2, 'live', $3, $4, $5, FALSE, NULL, NULL, $6, $7, $8::jsonb, $9::jsonb)`,
      [
        uuidv4(),
        match.id,
        match.pbks_team_id,
        match.opponent_team_id,
        livePrediction.model_version || 'kingsiq-live-dls-v1.0',
        pbksProb,
        oppProb,
        JSON.stringify(matchState),
        JSON.stringify(livePrediction),
      ]
    );

    await client.query('COMMIT');

    const full = await fetchFullMatch(match.id);
    return res.status(201).json({
      score_update_id: updateId,
      live_prediction: livePrediction,
      ...full,
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    return next(err);
  } finally {
    client.release();
  }
});

// PUT /api/cricket/matches/:id/score-updates/:updateId — edit update & recompute cleanly
router.put('/matches/:id/score-updates/:updateId', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    const updParsed = uuidSchema.safeParse(req.params.updateId);
    if (!idParsed.success || !updParsed.success) {
      return res.status(400).json({ error: 'Invalid match or score update UUID.' });
    }
    const parsed = scoreUpdateSchema.partial().safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid score update payload.', details: parsed.error.issues });
    }
    const d = parsed.data;

    await client.query('BEGIN');

    const curRes = await client.query(
      `SELECT * FROM kingsiq.score_updates WHERE id = $1 AND match_id = $2 AND is_reverted = FALSE`,
      [updParsed.data, idParsed.data]
    );
    if (curRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Score update not found.' });
    }
    const cur = curRes.rows[0];

    await client.query(
      `UPDATE kingsiq.score_updates
       SET total_runs = COALESCE($2, total_runs),
           wickets = COALESCE($3, wickets),
           overs = COALESCE($4, overs),
           balls = COALESCE($5, balls),
           is_boundary_four = COALESCE($6, is_boundary_four),
           is_boundary_six = COALESCE($7, is_boundary_six),
           is_dot = COALESCE($8, is_dot),
           extra_type = CASE WHEN $9::boolean THEN $10 ELSE extra_type END,
           extra_runs = COALESCE($11, extra_runs),
           striker_name = CASE WHEN $12::boolean THEN $13 ELSE striker_name END,
           bowler_name = CASE WHEN $14::boolean THEN $15 ELSE bowler_name END,
           commentary = CASE WHEN $16::boolean THEN $17 ELSE commentary END
       WHERE id = $1`,
      [
        cur.id,
        d.total_runs ?? null,
        d.wickets ?? null,
        d.overs ?? null,
        d.balls ?? null,
        d.is_boundary_four !== undefined ? Boolean(d.is_boundary_four) : null,
        d.is_boundary_six !== undefined ? Boolean(d.is_boundary_six) : null,
        d.is_dot !== undefined ? Boolean(d.is_dot) : null,
        d.extra_type !== undefined,
        d.extra_type ?? null,
        d.extra_runs ?? null,
        d.striker_name !== undefined,
        d.striker_name ?? null,
        d.bowler_name !== undefined,
        d.bowler_name ?? null,
        d.commentary !== undefined,
        d.commentary ?? null,
      ]
    );

    const updatedInnings = await recomputeInningsTotals(client, idParsed.data, cur.innings_number, d.target ?? null);

    // Keep Innings 2 target synced whenever Innings 1 total changes and a target was already set
    if (cur.innings_number === 1) {
      await client.query(
        `UPDATE kingsiq.match_innings
         SET target = $2, updated_at = NOW()
         WHERE match_id = $1 AND innings_number = 2 AND target IS NOT NULL`,
        [idParsed.data, Number(updatedInnings.total_runs || 0) + 1]
      );
    }

    // Recalculate probability timeline cleanly for this innings
    const mRes = await client.query(
      `SELECT m.*, pt.code AS pbks_code, ot.code AS opponent_code
       FROM kingsiq.matches m
       LEFT JOIN kingsiq.teams pt ON pt.id = m.pbks_team_id
       LEFT JOIN kingsiq.teams ot ON ot.id = m.opponent_team_id
       WHERE m.id = $1`,
      [idParsed.data]
    );
    const match = mRes.rows[0];
    const preMatchProb = await getPreMatchBaselineProb(match, client);
    const xiBundles = await loadMatchXiBundles(match, client);

    // Remove prediction_history points linked to this innings' updates and rebuild in sequence
    await client.query(
      `DELETE FROM kingsiq.prediction_history
       WHERE match_id = $1 AND innings_number = $2 AND score_update_id IS NOT NULL`,
      [match.id, cur.innings_number]
    );

    const innUpdatesRes = await client.query(
      `SELECT * FROM kingsiq.score_updates
       WHERE match_id = $1 AND innings_number = $2 AND is_reverted = FALSE
       ORDER BY sequence_no ASC`,
      [match.id, cur.innings_number]
    );

    // Recompute runs_delta & wickets_delta sequentially across the innings
    let prevRuns = 0;
    let prevWkts = 0;
    for (const u of innUpdatesRes.rows) {
      const rNow = Number(u.total_runs || 0);
      const wNow = Number(u.wickets || 0);
      const newRunsDelta = Math.max(0, rNow - prevRuns);
      const newWktsDelta = Math.max(0, wNow - prevWkts);
      if (newRunsDelta !== Number(u.runs_delta) || newWktsDelta !== Number(u.wickets_delta)) {
        await client.query(
          `UPDATE kingsiq.score_updates SET runs_delta = $2, wickets_delta = $3 WHERE id = $1`,
          [u.id, newRunsDelta, newWktsDelta]
        );
        u.runs_delta = newRunsDelta;
        u.wickets_delta = newWktsDelta;
      }
      prevRuns = rNow;
      prevWkts = wNow;
    }

    let prevProb = preMatchProb;
    const battingTeamIsPbks = updatedInnings.batting_team_id === match.pbks_team_id;
    let lastLivePred = null;
    let lastLiveState = null;

    for (const u of innUpdatesRes.rows) {
      const uOvers = Number(u.overs);
      const uBalls = Number(u.balls);
      const state = {
        innings_number: cur.innings_number,
        batting_team_is_pbks: battingTeamIsPbks,
        is_pbks_batting: battingTeamIsPbks,
        batting_team: battingTeamIsPbks ? match.pbks_code : match.opponent_code,
        batting_team_code: battingTeamIsPbks ? match.pbks_code : match.opponent_code,
        bowling_team_code: battingTeamIsPbks ? match.opponent_code : match.pbks_code,
        runs: Number(u.total_runs),
        total_runs: Number(u.total_runs),
        wickets: Number(u.wickets),
        overs: uOvers,
        balls: uBalls,
        balls_completed: uOvers * 6 + uBalls,
        overs_limit: Number(match.overs_limit || 20),
        target: updatedInnings.target !== null ? Number(updatedInnings.target) : null,
        venue: match.venue || null,
        pitch_type: match.pitch_type || 'Balanced',
        dew_factor: Boolean(match.dew_factor),
        format: match.format || 'T20',
      };
      const lp = await predictLiveMatch({
        pre_match_pbks_prob: preMatchProb,
        previous_pbks_prob: prevProb,
        match_state: state,
        pbks_xi: xiBundles.pbksBundle.map(flattenPlayerForPython),
        opponent_xi: xiBundles.oppBundle.map(flattenPlayerForPython),
      });
      const pbksP = toNumOrNull(lp.pbks_win_prob) ?? 50;
      const oppP = toNumOrNull(lp.opponent_win_prob) ?? Math.round((100 - pbksP) * 10) / 10;
      const deltaP = toNumOrNull(lp.delta_pbks_prob) ?? Math.round((pbksP - prevProb) * 10) / 10;
      await client.query(
        `INSERT INTO kingsiq.prediction_history
           (id, match_id, score_update_id, innings_number, over_label, phase,
            total_runs, wickets, pbks_win_prob, opponent_win_prob, delta_pbks_prob,
            momentum, key_factors, model_version)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14)`,
        [
          uuidv4(),
          match.id,
          u.id,
          cur.innings_number,
          formatOverLabel(u.overs, u.balls),
          lp.match_phase || 'In Play',
          Number(u.total_runs),
          Number(u.wickets),
          pbksP,
          oppP,
          deltaP,
          lp.momentum || 'Balanced',
          JSON.stringify(lp.key_factors || []),
          lp.model_version || 'kingsiq-live-dls-v1.0',
        ]
      );
      prevProb = pbksP;
      lastLivePred = lp;
      lastLiveState = state;
    }

    // Keep match_predictions ('live') synchronized with rebuilt state
    await client.query(
      `DELETE FROM kingsiq.match_predictions WHERE match_id = $1 AND prediction_type = 'live'`,
      [match.id]
    );
    if (lastLivePred && lastLiveState) {
      const pbksP = toNumOrNull(lastLivePred.pbks_win_prob) ?? 50;
      const oppP = toNumOrNull(lastLivePred.opponent_win_prob) ?? Math.round((100 - pbksP) * 10) / 10;
      await client.query(
        `INSERT INTO kingsiq.match_predictions
           (id, match_id, prediction_type, pbks_team_id, opponent_team_id,
            model_version, is_preliminary, confidence_score, data_coverage_pct,
            pbks_win_prob, opponent_win_prob, inputs_snapshot, output_payload)
         VALUES ($1, $2, 'live', $3, $4, $5, FALSE, NULL, NULL, $6, $7, $8::jsonb, $9::jsonb)`,
        [
          uuidv4(),
          match.id,
          match.pbks_team_id,
          match.opponent_team_id,
          lastLivePred.model_version || 'kingsiq-live-dls-v1.0',
          pbksP,
          oppP,
          JSON.stringify(lastLiveState),
          JSON.stringify(lastLivePred),
        ]
      );
    } else {
      await syncLivePredictionHead(client, match.id);
    }

    await client.query('COMMIT');
    const full = await fetchFullMatch(match.id);
    return res.status(200).json({ live_prediction: lastLivePred, ...full });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    return next(err);
  } finally {
    client.release();
  }
});

// POST /api/cricket/matches/:id/undo
router.post('/matches/:id/undo', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) return res.status(400).json({ error: idParsed.error.issues[0].message });

    await client.query('BEGIN');

    const lastRes = await client.query(
      `SELECT * FROM kingsiq.score_updates
       WHERE match_id = $1 AND is_reverted = FALSE
       ORDER BY innings_number DESC, sequence_no DESC
       LIMIT 1`,
      [idParsed.data]
    );
    if (lastRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'No score updates available to undo.' });
    }
    const last = lastRes.rows[0];

    await client.query(`UPDATE kingsiq.score_updates SET is_reverted = TRUE WHERE id = $1`, [last.id]);
    await client.query(`DELETE FROM kingsiq.prediction_history WHERE score_update_id = $1`, [last.id]);
    await recomputeInningsTotals(client, idParsed.data, last.innings_number);
    await syncLivePredictionHead(client, idParsed.data);

    await client.query(`UPDATE kingsiq.matches SET updated_at = NOW() WHERE id = $1`, [idParsed.data]);
    await client.query('COMMIT');

    const full = await fetchFullMatch(idParsed.data);
    return res.status(200).json({ reverted_update_id: last.id, ...full });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    return next(err);
  } finally {
    client.release();
  }
});

// POST /api/cricket/matches/:id/reset-innings
router.post('/matches/:id/reset-innings', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) return res.status(400).json({ error: idParsed.error.issues[0].message });
    const parsed = resetInningsSchema.safeParse(req.body || {});
    if (!parsed.success || parsed.data.confirm !== true) {
      return res.status(400).json({ error: 'Explicit confirmation ({ confirm: true }) is required to reset an innings.' });
    }

    await client.query('BEGIN');
    const mRes = await client.query(`SELECT current_innings FROM kingsiq.matches WHERE id = $1`, [idParsed.data]);
    if (mRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Match not found.' });
    }
    const inningsNumber = parsed.data.innings_number || mRes.rows[0].current_innings || 1;

    await client.query(
      `UPDATE kingsiq.score_updates SET is_reverted = TRUE WHERE match_id = $1 AND innings_number = $2`,
      [idParsed.data, inningsNumber]
    );
    await client.query(
      `DELETE FROM kingsiq.prediction_history
       WHERE match_id = $1 AND innings_number = $2 AND score_update_id IS NOT NULL`,
      [idParsed.data, inningsNumber]
    );
    await syncLivePredictionHead(client, idParsed.data);
    await client.query(
      `UPDATE kingsiq.match_innings
       SET total_runs = 0, wickets = 0, overs = 0, balls = 0,
           extras = 0, fours = 0, sixes = 0, dot_balls = 0, is_completed = FALSE,
           updated_at = NOW()
       WHERE match_id = $1 AND innings_number = $2`,
      [idParsed.data, inningsNumber]
    );

    await client.query('COMMIT');
    const full = await fetchFullMatch(idParsed.data);
    return res.status(200).json({ reset_innings: inningsNumber, ...full });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    return next(err);
  } finally {
    client.release();
  }
});

// POST /api/cricket/matches/:id/switch-innings
router.post('/matches/:id/switch-innings', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) return res.status(400).json({ error: idParsed.error.issues[0].message });

    await client.query('BEGIN');
    const matchRes = await client.query(
      `SELECT id, current_innings, status FROM kingsiq.matches WHERE id = $1`,
      [idParsed.data]
    );
    if (matchRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Match not found.' });
    }
    const matchRow = matchRes.rows[0];

    const innsRes = await client.query(
      `SELECT * FROM kingsiq.match_innings WHERE match_id = $1 ORDER BY innings_number ASC`,
      [idParsed.data]
    );
    const inn1 = innsRes.rows.find((i) => Number(i.innings_number) === 1);
    if (!inn1) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Match innings not found.' });
    }

    let targetInnings;
    if (req.body?.innings_number !== undefined && req.body?.innings_number !== null) {
      const requested = Number(req.body.innings_number);
      if (requested !== 1 && requested !== 2) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'innings_number must be 1 or 2.' });
      }
      targetInnings = requested;
    } else {
      targetInnings = Number(matchRow.current_innings || 1) === 1 ? 2 : 1;
    }

    let target = null;
    if (targetInnings === 2) {
      const bodyTarget = Number(req.body?.target);
      target = bodyTarget > 0 ? bodyTarget : Number(inn1.total_runs || 0) + 1;

      await client.query(
        `UPDATE kingsiq.match_innings SET is_completed = TRUE, updated_at = NOW() WHERE match_id = $1 AND innings_number = 1`,
        [idParsed.data]
      );
      await client.query(
        `UPDATE kingsiq.match_innings SET target = $2, updated_at = NOW() WHERE match_id = $1 AND innings_number = 2`,
        [idParsed.data, target]
      );
      await client.query(
        `UPDATE kingsiq.matches
         SET current_innings = 2,
             status = CASE WHEN status = 'scheduled' THEN 'live' ELSE status END,
             updated_at = NOW()
         WHERE id = $1`,
        [idParsed.data]
      );
    } else {
      await client.query(
        `UPDATE kingsiq.match_innings SET is_completed = FALSE, updated_at = NOW() WHERE match_id = $1 AND innings_number = 1`,
        [idParsed.data]
      );
      await client.query(
        `UPDATE kingsiq.matches
         SET current_innings = 1,
             status = CASE WHEN status = 'scheduled' THEN 'live' ELSE status END,
             updated_at = NOW()
         WHERE id = $1`,
        [idParsed.data]
      );
    }

    await client.query('COMMIT');
    const full = await fetchFullMatch(idParsed.data);
    return res.status(200).json({
      current_innings: targetInnings,
      target: targetInnings === 2 ? target : null,
      ...full,
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    return next(err);
  } finally {
    client.release();
  }
});

// POST /api/cricket/matches/:id/complete
router.post('/matches/:id/complete', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) return res.status(400).json({ error: idParsed.error.issues[0].message });
    const parsed = completeMatchSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid completion payload.' });
    }

    const upd = await query(
      `UPDATE kingsiq.matches
       SET status = 'completed',
           winner_team_id = COALESCE($2, winner_team_id),
           result_summary = COALESCE($3, result_summary),
           updated_at = NOW()
       WHERE id = $1
       RETURNING id`,
      [idParsed.data, parsed.data.winner_team_id ?? null, parsed.data.result_summary ?? null]
    );
    if (upd.rows.length === 0) return res.status(404).json({ error: 'Match not found.' });

    const full = await fetchFullMatch(idParsed.data);
    return res.status(200).json(full);
  } catch (err) {
    return next(err);
  }
});

// GET /api/cricket/matches/:id/probability-history
router.get('/matches/:id/probability-history', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) return res.status(400).json({ error: idParsed.error.issues[0].message });

    const histRes = await query(
      `SELECT * FROM kingsiq.prediction_history WHERE match_id = $1 ORDER BY created_at ASC`,
      [idParsed.data]
    );
    return res.status(200).json({
      history: histRes.rows.map((p) => ({
        ...p,
        pbks_win_prob: toNumOrNull(p.pbks_win_prob),
        opponent_win_prob: toNumOrNull(p.opponent_win_prob),
        delta_pbks_prob: toNumOrNull(p.delta_pbks_prob),
      })),
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/cricket/matches/:id/analytics
router.get('/matches/:id/analytics', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) return res.status(400).json({ error: idParsed.error.issues[0].message });

    const full = await fetchFullMatch(idParsed.data);
    if (!full) return res.status(404).json({ error: 'Match not found.' });

    const { pbksBundle, oppBundle } = await loadMatchXiBundles(full.match, { query });

    const analytics = await computeMatchAnalytics({
      match_meta: {
        id: full.match.id,
        name: full.match.name,
        pbks_team_id: full.match.pbks_team_id,
        pbks_code: full.match.pbks_code,
        opponent_team_id: full.match.opponent_team_id,
        opponent_code: full.match.opponent_code,
        venue: full.match.venue,
        pitch_type: full.match.pitch_type,
        format: full.match.format,
        overs_limit: Number(full.match.overs_limit || 20),
        status: full.match.status,
      },
      innings_list: full.innings.map((i) => ({
        ...i,
        batting_team_is_pbks: i.batting_team_id === full.match.pbks_team_id,
        is_pbks_batting: i.batting_team_id === full.match.pbks_team_id,
        batting_team: i.batting_team_id === full.match.pbks_team_id ? full.match.pbks_code : full.match.opponent_code,
        batting_team_code: i.batting_team_id === full.match.pbks_team_id ? full.match.pbks_code : full.match.opponent_code,
        bowling_team_code: i.bowling_team_id === full.match.pbks_team_id ? full.match.pbks_code : full.match.opponent_code,
      })),
      score_updates: full.score_updates.map((u) => {
        const oversNum = Number(u.overs || 0);
        const ballsNum = Number(u.balls || 0);
        return {
          ...u,
          total_runs: Number(u.total_runs || 0),
          total_wickets: Number(u.wickets || 0),
          balls_completed: oversNum * 6 + ballsNum,
          overs_display: formatOverLabel(oversNum, ballsNum),
          is_four: Boolean(u.is_boundary_four),
          is_six: Boolean(u.is_boundary_six),
          extras: Number(u.extra_runs || 0),
          note: u.commentary || null,
        };
      }),
      probability_history: full.probability_history.map((p) => ({
        ...p,
        overs_display: p.over_label || '0.0',
        balls_completed: parseOverLabelToBalls(p.over_label),
      })),
      pbks_xi: pbksBundle.map(flattenPlayerForPython),
      opponent_xi: oppBundle.map(flattenPlayerForPython),
    });

    return res.status(200).json({ match_id: full.match.id, analytics });
  } catch (err) {
    return next(err);
  }
});

// POST /api/cricket/matches/:id/sync-squads
// Refreshes Playing XIs from latest uploaded PBKS & opponent team squads and refreshes win probability.
router.post('/matches/:id/sync-squads', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) return res.status(400).json({ error: idParsed.error.issues[0].message });

    await client.query('BEGIN');
    const mRes = await client.query(
      `SELECT m.*, pt.code AS pbks_code, ot.code AS opponent_code
       FROM kingsiq.matches m
       LEFT JOIN kingsiq.teams pt ON pt.id = m.pbks_team_id
       LEFT JOIN kingsiq.teams ot ON ot.id = m.opponent_team_id
       WHERE m.id = $1`,
      [idParsed.data]
    );
    if (mRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Match not found.' });
    }
    const match = mRes.rows[0];

    for (const teamId of [match.pbks_team_id, match.opponent_team_id].filter(Boolean)) {
      const top11 = await client.query(
        `SELECT p.id, p.is_captain, p.is_vice_captain
         FROM kingsiq.players p
         WHERE p.team_id = $1 AND p.availability_status != 'Unavailable'
         ORDER BY p.is_captain DESC, p.is_vice_captain DESC,
                  (EXISTS (SELECT 1 FROM kingsiq.player_stats ps WHERE ps.player_id = p.id)) DESC,
                  p.role ASC, p.full_name ASC
         LIMIT 11`,
        [teamId]
      );
      await client.query(`DELETE FROM kingsiq.match_playing_xis WHERE match_id = $1 AND team_id = $2`, [match.id, teamId]);
      for (let i = 0; i < top11.rows.length; i += 1) {
        const row = top11.rows[i];
        await client.query(
          `INSERT INTO kingsiq.match_playing_xis (id, match_id, team_id, player_id, batting_order, is_captain, is_vice_captain)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (match_id, team_id, player_id) DO NOTHING`,
          [uuidv4(), match.id, teamId, row.id, i + 1, Boolean(row.is_captain), Boolean(row.is_vice_captain)]
        );
      }
    }

    await client.query('COMMIT');

    // Recompute pre-match baseline if both squads now have players
    const { pbksBundle, oppBundle } = await loadMatchXiBundles(match, { query });
    if (pbksBundle.length > 0 && oppBundle.length > 0) {
      const historicalMatches = await loadHistoricalMatchesForModel();
      const tossWinnerCode =
        match.toss_winner_team_id === match.pbks_team_id
          ? match.pbks_code
          : match.toss_winner_team_id === match.opponent_team_id
            ? match.opponent_code
            : null;
      const prePred = await predictPreMatch({
        pbks_xi: pbksBundle.map(flattenPlayerForPython),
        opponent_xi: oppBundle.map(flattenPlayerForPython),
        venue: match.venue || '',
        pitch_type: match.pitch_type || 'Balanced',
        weather: match.weather || 'Clear',
        dew_factor: Boolean(match.dew_factor),
        toss_winner: tossWinnerCode,
        toss_decision: match.toss_decision || null,
        historical_matches: historicalMatches,
        h2h_records: [],
      });
      if (prePred && prePred.can_predict !== false && prePred.pbks_win_prob !== null) {
        await query(`DELETE FROM kingsiq.match_predictions WHERE match_id = $1 AND prediction_type = 'pre_match'`, [match.id]);
        await query(
          `INSERT INTO kingsiq.match_predictions
             (id, match_id, prediction_type, pbks_team_id, opponent_team_id,
              model_version, is_preliminary, confidence_score, data_coverage_pct,
              pbks_win_prob, opponent_win_prob, inputs_snapshot, output_payload)
           VALUES ($1, $2, 'pre_match', $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb)`,
          [
            uuidv4(),
            match.id,
            match.pbks_team_id,
            match.opponent_team_id,
            prePred.model_version || 'kingsiq-stat-v1.0',
            Boolean(prePred.is_preliminary ?? true),
            toNumOrNull(prePred.confidence_score),
            toNumOrNull(prePred.data_coverage_pct),
            toNumOrNull(prePred.pbks_win_prob) ?? 50,
            toNumOrNull(prePred.opponent_win_prob) ?? 50,
            JSON.stringify({ venue: match.venue, pitch_type: match.pitch_type, synced: true }),
            JSON.stringify(prePred),
          ]
        );
      }
    }

    const full = await fetchFullMatch(idParsed.data);
    return res.status(200).json(full);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    return next(err);
  } finally {
    client.release();
  }
});

// POST /api/cricket/matches/:id/deep-analysis
// Combines BOTH teams' uploaded Excel squads/stats, live score updates, Python analytics,
// and Gemini AI deep tactical breakdown — persists report in match_predictions.
router.post('/matches/:id/deep-analysis', requireAiMode, async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) return res.status(400).json({ error: idParsed.error.issues[0].message });

    const full = await fetchFullMatch(idParsed.data);
    if (!full) return res.status(404).json({ error: 'Match not found.' });
    const match = full.match;

    let { pbksBundle, oppBundle } = await loadMatchXiBundles(match, { query });
    if (pbksBundle.length === 0 && match.pbks_team_id) {
      pbksBundle = await loadTeamPlayersWithStats(match.pbks_team_id);
    }
    if (oppBundle.length === 0 && match.opponent_team_id) {
      oppBundle = await loadTeamPlayersWithStats(match.opponent_team_id);
    }

    if (pbksBundle.length === 0 || oppBundle.length === 0) {
      return res.status(422).json({
        error: oppBundle.length === 0
          ? `Upload ${match.opponent_name || match.opponent_code || 'the opponent team'}'s Excel file first so Match Centre can run deep statistical & AI analysis.`
          : 'Upload the PBKS Excel squad file first before running deep analysis.',
        code: oppBundle.length === 0 ? 'MISSING_OPPONENT_SQUAD' : 'MISSING_PBKS_SQUAD',
        squad_readiness: full.squad_readiness,
      });
    }

    const activeInnings =
      full.innings.find((i) => i.innings_number === (match.current_innings || 1)) ||
      full.innings[full.innings.length - 1] ||
      null;

    const [historicalMatches, h2h, teamMetaRes] = await Promise.all([
      loadHistoricalMatchesForModel(),
      computeH2HRecord(match.pbks_team_id, match.opponent_team_id),
      query(`SELECT * FROM kingsiq.teams WHERE id = ANY($1::uuid[])`, [[match.pbks_team_id, match.opponent_team_id]]),
    ]);
    const pbksTeam = teamMetaRes.rows.find((t) => t.id === match.pbks_team_id) || { code: match.pbks_code || 'PBKS', name: match.pbks_name || 'Punjab Kings' };
    const opponentTeam = teamMetaRes.rows.find((t) => t.id === match.opponent_team_id) || { code: match.opponent_code || 'OPP', name: match.opponent_name || 'Opponent' };

    const pbksFlat = pbksBundle.slice(0, 15).map(flattenPlayerForPython);
    const oppFlat = oppBundle.slice(0, 15).map(flattenPlayerForPython);

    const [comparison, analytics] = await Promise.all([
      compareTeams({
        pbks_xi: pbksFlat,
        opponent_xi: oppFlat,
        h2h_records: Array.isArray(h2h.all_matches) ? h2h.all_matches : [],
      }),
      computeMatchAnalytics({
        match_meta: {
          id: match.id,
          name: match.name,
          pbks_team_id: match.pbks_team_id,
          pbks_code: pbksTeam.code,
          opponent_team_id: match.opponent_team_id,
          opponent_code: opponentTeam.code,
          venue: match.venue,
          pitch_type: match.pitch_type,
          format: match.format,
          overs_limit: Number(match.overs_limit || 20),
          status: match.status,
        },
        innings_list: full.innings.map((i) => ({
          ...i,
          batting_team_is_pbks: i.batting_team_id === match.pbks_team_id,
          is_pbks_batting: i.batting_team_id === match.pbks_team_id,
          batting_team: i.batting_team_id === match.pbks_team_id ? pbksTeam.code : opponentTeam.code,
          batting_team_code: i.batting_team_id === match.pbks_team_id ? pbksTeam.code : opponentTeam.code,
          bowling_team_code: i.bowling_team_id === match.pbks_team_id ? pbksTeam.code : opponentTeam.code,
        })),
        score_updates: full.score_updates.map((u) => {
          const oversNum = Number(u.overs || 0);
          const ballsNum = Number(u.balls || 0);
          return {
            ...u,
            total_runs: Number(u.total_runs || 0),
            total_wickets: Number(u.wickets || 0),
            balls_completed: oversNum * 6 + ballsNum,
            overs_display: formatOverLabel(oversNum, ballsNum),
            is_four: Boolean(u.is_boundary_four),
            is_six: Boolean(u.is_boundary_six),
            extras: Number(u.extra_runs || 0),
            note: u.commentary || null,
          };
        }),
        probability_history: full.probability_history.map((p) => ({
          ...p,
          overs_display: p.over_label || '0.0',
          balls_completed: parseOverLabelToBalls(p.over_label),
        })),
        pbks_xi: pbksFlat,
        opponent_xi: oppFlat,
      }),
    ]);

    // Compute fresh pre-match or live probability grounded in BOTH uploaded teams
    const tossWinnerCode =
      match.toss_winner_team_id === match.pbks_team_id
        ? pbksTeam.code
        : match.toss_winner_team_id === match.opponent_team_id
          ? opponentTeam.code
          : null;
    const prePred = await predictPreMatch({
      pbks_xi: pbksFlat,
      opponent_xi: oppFlat,
      venue: match.venue || '',
      pitch_type: match.pitch_type || 'Balanced',
      weather: match.weather || 'Clear',
      dew_factor: Boolean(match.dew_factor),
      toss_winner: tossWinnerCode,
      toss_decision: match.toss_decision || null,
      historical_matches: historicalMatches,
      h2h_records: Array.isArray(h2h.all_matches) ? h2h.all_matches : [],
    });

    let effectivePred = full.latest_prediction?.output_payload || prePred;
    if (full.score_updates.length > 0 && activeInnings) {
      const battingIsPbks = activeInnings.batting_team_id === match.pbks_team_id;
      effectivePred = await predictLiveMatch({
        pre_match_pbks_prob: toNumOrNull(prePred.pbks_win_prob) ?? 50,
        previous_pbks_prob: toNumOrNull(full.latest_prediction?.pbks_win_prob) ?? toNumOrNull(prePred.pbks_win_prob) ?? 50,
        match_state: {
          innings_number: activeInnings.innings_number,
          batting_team_is_pbks: battingIsPbks,
          is_pbks_batting: battingIsPbks,
          batting_team: battingIsPbks ? pbksTeam.code : opponentTeam.code,
          batting_team_code: battingIsPbks ? pbksTeam.code : opponentTeam.code,
          bowling_team_code: battingIsPbks ? opponentTeam.code : pbksTeam.code,
          runs: Number(activeInnings.total_runs || 0),
          total_runs: Number(activeInnings.total_runs || 0),
          wickets: Number(activeInnings.wickets || 0),
          overs: Number(activeInnings.overs || 0),
          balls: Number(activeInnings.balls || 0),
          balls_completed: Number(activeInnings.overs || 0) * 6 + Number(activeInnings.balls || 0),
          overs_limit: Number(match.overs_limit || 20),
          target: activeInnings.target !== null ? Number(activeInnings.target) : null,
          venue: match.venue || null,
          pitch_type: match.pitch_type || 'Balanced',
          dew_factor: Boolean(match.dew_factor),
          format: match.format || 'T20',
        },
        pbks_xi: pbksFlat,
        opponent_xi: oppFlat,
      });
    } else {
      effectivePred = prePred;
    }

    const aiRes = full.score_updates.length > 0
      ? await generateDeepLiveMatchAnalysis({
          match,
          innings: full.innings,
          activeInnings,
          scoreUpdates: full.score_updates,
          analytics,
          livePrediction: effectivePred,
          pbksTeam,
          opponentTeam,
          pbksPlayers: pbksBundle,
          opponentPlayers: oppBundle,
          comparison,
        })
      : await generateDeepPreMatchAnalysis({
          pbksTeam,
          opponentTeam,
          pbksPlayers: pbksBundle,
          opponentPlayers: oppBundle,
          comparison,
          prediction: prePred,
          matchContext: {
            venue: match.venue,
            pitch_type: match.pitch_type,
            weather: match.weather,
            dew_factor: Boolean(match.dew_factor),
            toss_winner: tossWinnerCode,
            toss_decision: match.toss_decision,
            format: match.format,
          },
        });

    const deepAnalysis = aiRes.analysis;
    const aiMeta = {
      available: aiRes.available,
      fallback: aiRes.fallback,
      model: aiRes.model,
      error: aiRes.error || null,
      mode: full.score_updates.length > 0 ? 'live' : 'pre_match',
      generated_at: new Date().toISOString(),
    };

    // Persist deep analysis snapshot inside kingsiq.match_predictions so reloads keep it
    try {
      await query(`DELETE FROM kingsiq.match_predictions WHERE match_id = $1 AND prediction_type = 'deep_analysis'`, [match.id]);
      await query(
        `INSERT INTO kingsiq.match_predictions
           (id, match_id, prediction_type, pbks_team_id, opponent_team_id,
            model_version, is_preliminary, confidence_score, data_coverage_pct,
            pbks_win_prob, opponent_win_prob, inputs_snapshot, output_payload)
         VALUES ($1, $2, 'deep_analysis', $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb)`,
        [
          uuidv4(),
          match.id,
          match.pbks_team_id,
          match.opponent_team_id,
          `${effectivePred.model_version || 'kingsiq'}+${aiMeta.model || 'ai'}`,
          Boolean(prePred.is_preliminary ?? true),
          toNumOrNull(prePred.confidence_score),
          toNumOrNull(prePred.data_coverage_pct),
          toNumOrNull(effectivePred.pbks_win_prob) ?? 50,
          toNumOrNull(effectivePred.opponent_win_prob) ?? 50,
          JSON.stringify({
            pbks_count: pbksBundle.length,
            opponent_count: oppBundle.length,
            score_updates_count: full.score_updates.length,
            mode: aiMeta.mode,
          }),
          JSON.stringify({
            deep_analysis: deepAnalysis,
            ai_meta: aiMeta,
            live_prediction: effectivePred,
            comparison,
          }),
        ]
      );
    } catch (insertErr) {
      if (insertErr && insertErr.code === '23503') {
        return res.status(404).json({ error: 'Match was deleted while deep analysis was running.' });
      }
      throw insertErr;
    }

    return res.status(200).json({
      match_id: match.id,
      deep_analysis: deepAnalysis,
      ai_meta: aiMeta,
      comparison,
      analytics,
      live_prediction: effectivePred,
      pre_match_prediction: prePred,
      squad_readiness: full.squad_readiness,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
