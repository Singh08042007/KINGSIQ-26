'use strict';

const express = require('express');
const { z } = require('zod');
const { v4: uuidv4 } = require('uuid');
const { query } = require('../../db/pool');
const { predictPreMatch } = require('../../services/pythonClient');
const { generateDeepPreMatchAnalysis } = require('../../services/cricketGeminiService');
const { isAiLocked } = require('../../services/configStore');
const {
  uuidSchema,
  getPrimaryTeam,
  resolveSquadPlayerIds,
  loadPlayersWithStats,
  flattenPlayerForPython,
  loadHistoricalMatchesForModel,
  computeH2HRecord,
  toNumOrNull,
} = require('../../services/cricketHelpers');

const router = express.Router();

const preMatchSchema = z.object({
  match_id: z.string().uuid().nullable().optional(),
  pbks_squad_id: z.string().uuid().nullable().optional(),
  pbks_player_ids: z.array(z.string().uuid()).optional(),
  opponent_team_id: z.string().uuid('opponent_team_id is required.'),
  opponent_squad_id: z.string().uuid().nullable().optional(),
  opponent_player_ids: z.array(z.string().uuid()).optional(),
  venue: z.string().trim().max(200).nullable().optional(),
  pitch_type: z.string().trim().max(60).optional().default('Balanced'),
  weather: z.string().trim().max(80).optional().default('Clear'),
  dew_factor: z.boolean().optional().default(false),
  format: z.enum(['T20', 'ODI']).optional().default('T20'),
  toss_winner_team_id: z.string().uuid().nullable().optional(),
  toss_winner: z.string().trim().max(20).nullable().optional(),
  toss_decision: z.string().trim().max(20).nullable().optional(),
  batting_first_team_id: z.string().uuid().nullable().optional(),
  include_ai: z.boolean().optional().default(true),
});

// POST /api/cricket/predictions/pre-match
router.post('/predictions/pre-match', async (req, res, next) => {
  try {
    const parsed = preMatchSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid pre-match prediction payload.', details: parsed.error.issues });
    }
    const d = parsed.data;
    const pbksTeam = await getPrimaryTeam();
    if (!pbksTeam) return res.status(404).json({ error: 'Primary team PBKS not found.' });

    const oppRes = await query(`SELECT * FROM kingsiq.teams WHERE id = $1`, [d.opponent_team_id]);
    if (oppRes.rows.length === 0) {
      return res.status(404).json({ error: 'Opponent team not found.' });
    }
    const opponentTeam = oppRes.rows[0];

    const [pbksResolved, oppResolved, historicalMatches, h2h] = await Promise.all([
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
      loadHistoricalMatchesForModel(),
      computeH2HRecord(pbksTeam.id, opponentTeam.id),
    ]);

    const [pbksBundle, oppBundle] = await Promise.all([
      loadPlayersWithStats(pbksResolved.playerIds),
      loadPlayersWithStats(oppResolved.playerIds),
    ]);

    // HARD GUARDRAIL: Never generate static/fake probabilities without BOTH teams' uploaded squads!
    if (pbksBundle.length === 0) {
      return res.status(422).json({
        error: 'No PBKS squad players found. Upload the PBKS Excel file first before running prediction.',
        code: 'MISSING_PBKS_SQUAD',
        pbks_team: { id: pbksTeam.id, code: pbksTeam.code, name: pbksTeam.name, player_count: 0 },
      });
    }
    if (oppBundle.length === 0) {
      return res.status(422).json({
        error: `No squad or player statistics uploaded for ${opponentTeam.name} (${opponentTeam.code}). Upload the opponent team's Excel file here to run deep statistical and AI analysis.`,
        code: 'MISSING_OPPONENT_SQUAD',
        opponent_team: { id: opponentTeam.id, code: opponentTeam.code, name: opponentTeam.name, player_count: 0 },
      });
    }

    let tossWinnerCode = d.toss_winner || null;
    if (!tossWinnerCode && d.toss_winner_team_id) {
      if (d.toss_winner_team_id === pbksTeam.id) tossWinnerCode = pbksTeam.code;
      else if (d.toss_winner_team_id === opponentTeam.id) tossWinnerCode = opponentTeam.code;
    }

    let battingFirstCode = null;
    if (d.batting_first_team_id) {
      battingFirstCode = d.batting_first_team_id === pbksTeam.id ? pbksTeam.code : opponentTeam.code;
    }

    const matchContext = {
      venue: d.venue || pbksTeam.home_venue || null,
      pitch_type: d.pitch_type || 'Balanced',
      weather: d.weather || 'Clear',
      dew_factor: Boolean(d.dew_factor),
      format: d.format || 'T20',
      toss_winner: tossWinnerCode,
      toss_decision: d.toss_decision || null,
      batting_first: battingFirstCode,
      h2h_records: h2h,
    };

    const prediction = await predictPreMatch({
      pbks_xi: pbksBundle.map(flattenPlayerForPython),
      opponent_xi: oppBundle.map(flattenPlayerForPython),
      venue: matchContext.venue || '',
      pitch_type: matchContext.pitch_type,
      weather: matchContext.weather,
      dew_factor: matchContext.dew_factor,
      toss_winner: matchContext.toss_winner,
      toss_decision: matchContext.toss_decision,
      historical_matches: historicalMatches,
      h2h_records: Array.isArray(h2h.all_matches)
        ? h2h.all_matches
        : Array.isArray(h2h.recent_matches)
          ? h2h.recent_matches
          : [],
    });

    if (prediction && prediction.can_predict === false) {
      return res.status(422).json({
        error: prediction.blocking_reason || 'Both teams require uploaded squad files before prediction.',
        code: prediction.analysis_readiness || 'MISSING_SQUAD',
        prediction,
      });
    }

    const pbksStatsCount = pbksBundle.filter((x) => (x.stats_records || []).length > 0).length;
    const oppStatsCount = oppBundle.filter((x) => (x.stats_records || []).length > 0).length;

    let aiAnalysis = null;
    let aiMeta = null;
    if (isAiLocked()) {
      aiAnalysis = null;
      aiMeta = {
        available: false,
        fallback: false,
        locked: true,
        mode: 'without_ai',
        error: 'AI narrative locked in Without AI mode.',
      };
    } else if (d.include_ai !== false) {
      const aiResult = await generateDeepPreMatchAnalysis({
        pbksTeam,
        opponentTeam,
        pbksPlayers: pbksBundle,
        opponentPlayers: oppBundle,
        comparison: prediction.comparison || null,
        prediction,
        matchContext,
      });
      aiAnalysis = aiResult.analysis || null;
      aiMeta = {
        available: aiResult.available,
        fallback: aiResult.fallback,
        model: aiResult.model,
        error: aiResult.error || null,
      };
    }

    const enrichedPrediction = {
      ...prediction,
      pbks_players_analyzed: pbksBundle.length,
      opponent_players_analyzed: oppBundle.length,
      pbks_stats_count: pbksStatsCount,
      opponent_stats_count: oppStatsCount,
      ai_analysis: aiAnalysis,
      ai_meta: aiMeta,
    };

    const predId = uuidv4();
    const inputsSnapshot = {
      pbks_team_code: pbksTeam.code,
      opponent_team_code: opponentTeam.code,
      pbks_player_ids: pbksResolved.playerIds,
      opponent_player_ids: oppResolved.playerIds,
      pbks_stats_count: pbksStatsCount,
      opponent_stats_count: oppStatsCount,
      match_context: matchContext,
      historical_matches_count: historicalMatches.length,
    };

    const ins = await query(
      `INSERT INTO kingsiq.match_predictions
         (id, match_id, prediction_type, pbks_team_id, opponent_team_id,
          model_version, is_preliminary, confidence_score, data_coverage_pct,
          pbks_win_prob, opponent_win_prob, inputs_snapshot, output_payload)
       VALUES
         ($1, $2, 'pre_match', $3, $4,
          $5, $6, $7, $8,
          $9, $10, $11::jsonb, $12::jsonb)
       RETURNING *`,
      [
        predId,
        d.match_id || null,
        pbksTeam.id,
        opponentTeam.id,
        enrichedPrediction.model_version || 'kingsiq-prematch-v1.0',
        enrichedPrediction.is_preliminary !== undefined ? Boolean(enrichedPrediction.is_preliminary) : true,
        toNumOrNull(enrichedPrediction.confidence_score),
        toNumOrNull(enrichedPrediction.data_coverage_pct),
        toNumOrNull(enrichedPrediction.pbks_win_prob) ?? 50,
        toNumOrNull(enrichedPrediction.opponent_win_prob) ?? 50,
        JSON.stringify(inputsSnapshot),
        JSON.stringify(enrichedPrediction),
      ]
    );

    return res.status(200).json({
      prediction_id: predId,
      prediction_record: {
        ...ins.rows[0],
        confidence_score: toNumOrNull(ins.rows[0].confidence_score),
        data_coverage_pct: toNumOrNull(ins.rows[0].data_coverage_pct),
        pbks_win_prob: toNumOrNull(ins.rows[0].pbks_win_prob),
        opponent_win_prob: toNumOrNull(ins.rows[0].opponent_win_prob),
      },
      prediction: enrichedPrediction,
      historical_matches_used: historicalMatches.length,
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/cricket/predictions
router.get('/predictions', async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(Number.parseInt(String(req.query.limit || '30'), 10) || 30, 1), 100);
    const params = [limit];
    let where = '';
    if (req.query.match_id) {
      params.push(req.query.match_id);
      where = `WHERE mp.match_id = $2`;
    }

    const result = await query(
      `SELECT mp.*, ot.code AS opponent_code, ot.name AS opponent_name,
              pt.code AS pbks_code, m.name AS match_name
       FROM kingsiq.match_predictions mp
       LEFT JOIN kingsiq.teams pt ON pt.id = mp.pbks_team_id
       LEFT JOIN kingsiq.teams ot ON ot.id = mp.opponent_team_id
       LEFT JOIN kingsiq.matches m ON m.id = mp.match_id
       ${where}
       ORDER BY mp.created_at DESC
       LIMIT $1`,
      params
    );

    return res.status(200).json({
      predictions: result.rows.map((r) => ({
        ...r,
        confidence_score: toNumOrNull(r.confidence_score),
        data_coverage_pct: toNumOrNull(r.data_coverage_pct),
        pbks_win_prob: toNumOrNull(r.pbks_win_prob),
        opponent_win_prob: toNumOrNull(r.opponent_win_prob),
      })),
    });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/cricket/predictions/:id
router.delete('/predictions/:id', async (req, res, next) => {
  try {
    const idParsed = uuidSchema.safeParse(req.params.id);
    if (!idParsed.success) return res.status(400).json({ error: idParsed.error.issues[0].message });
    const del = await query(`DELETE FROM kingsiq.match_predictions WHERE id = $1 RETURNING id`, [idParsed.data]);
    if (del.rows.length === 0) return res.status(404).json({ error: 'Prediction not found.' });
    return res.status(200).json({ deleted: true, prediction_id: idParsed.data });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
