'use strict';

const express = require('express');
const { z } = require('zod');
const { v4: uuidv4 } = require('uuid');
const { query } = require('../../db/pool');
const { evaluatePlayersBatch } = require('../../services/pythonClient');
const { askCricketAnalyst, explainCricketMatch } = require('../../services/cricketGeminiService');
const { requireAiMode } = require('../../services/configStore');
const {
  uuidSchema,
  getPrimaryTeam,
  loadTeamPlayersWithStats,
  toNumOrNull,
} = require('../../services/cricketHelpers');

const router = express.Router();

const askSchema = z.object({
  question: z.string().trim().min(2, 'Question must be at least 2 characters.').max(2000),
  match_id: z.string().uuid().nullable().optional(),
  opponent_team_id: z.string().uuid().nullable().optional(),
});

const explainMatchSchema = z.object({
  match_id: z.string().uuid('match_id must be a valid UUID.'),
});

async function appendAiHistory(entry) {
  const curRes = await query(`SELECT value FROM kingsiq.app_settings WHERE key = 'cricket_ai_history'`);
  const existing = Array.isArray(curRes.rows[0]?.value?.messages) ? curRes.rows[0].value.messages : [];
  const next = [...existing, entry].slice(-60);
  await query(
    `INSERT INTO kingsiq.app_settings (key, value, updated_at)
     VALUES ('cricket_ai_history', $1::jsonb, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [JSON.stringify({ messages: next })]
  );
}

async function buildMatchContext(matchId) {
  const mRes = await query(
    `SELECT m.*, pt.code AS pbks_code, pt.name AS pbks_name, ot.code AS opponent_code, ot.name AS opponent_name
     FROM kingsiq.matches m
     LEFT JOIN kingsiq.teams pt ON pt.id = m.pbks_team_id
     LEFT JOIN kingsiq.teams ot ON ot.id = m.opponent_team_id
     WHERE m.id = $1`,
    [matchId]
  );
  if (mRes.rows.length === 0) return null;
  const m = mRes.rows[0];
  const [innRes, probRes, xiRes] = await Promise.all([
    query(`SELECT * FROM kingsiq.match_innings WHERE match_id = $1 ORDER BY innings_number ASC`, [matchId]),
    query(`SELECT * FROM kingsiq.prediction_history WHERE match_id = $1 ORDER BY created_at DESC LIMIT 1`, [matchId]),
    query(
      `SELECT xi.team_id, p.full_name, p.role
       FROM kingsiq.match_playing_xis xi
       JOIN kingsiq.players p ON p.id = xi.player_id
       WHERE xi.match_id = $1`,
      [matchId]
    ),
  ]);
  const curInn = innRes.rows.find((i) => i.innings_number === m.current_innings) || innRes.rows[0] || null;
  const lp = probRes.rows[0] || null;

  return {
    id: m.id,
    name: m.name,
    status: m.status,
    venue: m.venue,
    pitch_type: m.pitch_type,
    dew_factor: Boolean(m.dew_factor),
    format: m.format,
    primary_team_code: m.pbks_code || 'PBKS',
    primary_team_name: m.pbks_name || 'Punjab Kings',
    opponent_code: m.opponent_code,
    opponent_name: m.opponent_name,
    current_innings: m.current_innings,
    current_score: curInn
      ? `${curInn.total_runs}/${curInn.wickets} (${curInn.overs}.${curInn.balls} ov)${curInn.target ? ` chasing ${curInn.target}` : ''}`
      : null,
    pbks_win_prob: lp ? toNumOrNull(lp.pbks_win_prob) : null,
    opponent_win_prob: lp ? toNumOrNull(lp.opponent_win_prob) : null,
    delta_pbks_prob: lp ? toNumOrNull(lp.delta_pbks_prob) : null,
    momentum: lp?.momentum || null,
    phase: lp?.phase || null,
    key_factors: lp?.key_factors || [],
    pbks_xi: xiRes.rows.filter((x) => x.team_id === m.pbks_team_id).map((x) => `${x.full_name} (${x.role})`),
    opponent_xi: xiRes.rows.filter((x) => x.team_id === m.opponent_team_id).map((x) => `${x.full_name} (${x.role})`),
  };
}

async function buildGeneralCricketContext({ matchId = null } = {}) {
  const pbks = await getPrimaryTeam();
  let pbksSquadSummary = null;
  let topRatedPlayers = [];

  if (pbks) {
    const bundle = await loadTeamPlayersWithStats(pbks.id);
    const byRole = { Batter: 0, 'Wicket-Keeper': 0, 'All-Rounder': 0, Bowler: 0 };
    let captain = null;
    const withStats = [];
    for (const item of bundle) {
      byRole[item.player.role] = (byRole[item.player.role] || 0) + 1;
      if (item.player.is_captain) captain = item.player.full_name;
      if (item.player.has_stats) withStats.push(item);
    }
    pbksSquadSummary = {
      total_players: bundle.length,
      players_with_stats: withStats.length,
      stats_coverage_pct: bundle.length > 0 ? Math.round((withStats.length / bundle.length) * 1000) / 10 : 0,
      by_role: byRole,
      captain,
      roster_names: bundle.map((b) => `${b.player.full_name} (${b.player.role}${b.player.is_captain ? ', C' : ''}${b.player.has_stats ? '' : ', stats unavailable'})`),
    };

    if (withStats.length > 0) {
      try {
        const evalResp = await evaluatePlayersBatch(withStats);
        topRatedPlayers = (evalResp?.evaluations || [])
          .filter((e) => e && e.rating !== null && e.data_status !== 'unavailable')
          .sort((a, b) => Number(b.rating) - Number(a.rating))
          .slice(0, 8)
          .map((e) => ({
            full_name: e.full_name,
            role: e.role,
            rating: e.rating,
            data_coverage_pct: e.data_coverage_pct,
          }));
      } catch (_) {
        topRatedPlayers = [];
      }
    }
  }

  let activeMatch = null;
  if (matchId) {
    activeMatch = await buildMatchContext(matchId);
  } else {
    const liveRes = await query(
      `SELECT id FROM kingsiq.matches WHERE is_historical = FALSE ORDER BY CASE status WHEN 'live' THEN 0 ELSE 1 END, updated_at DESC LIMIT 1`
    );
    if (liveRes.rows.length > 0) {
      activeMatch = await buildMatchContext(liveRes.rows[0].id);
    }
  }

  const predRes = await query(
    `SELECT model_version, is_preliminary, confidence_score, data_coverage_pct, pbks_win_prob, opponent_win_prob, created_at
     FROM kingsiq.match_predictions
     ORDER BY created_at DESC LIMIT 1`
  );
  const lp = predRes.rows[0]
    ? {
        model_version: predRes.rows[0].model_version,
        is_preliminary: Boolean(predRes.rows[0].is_preliminary),
        confidence_score: toNumOrNull(predRes.rows[0].confidence_score),
        data_coverage_pct: toNumOrNull(predRes.rows[0].data_coverage_pct),
        pbks_win_prob: toNumOrNull(predRes.rows[0].pbks_win_prob),
        opponent_win_prob: toNumOrNull(predRes.rows[0].opponent_win_prob),
      }
    : null;

  return {
    primary_team: pbks ? { name: pbks.name, code: pbks.code } : { name: 'Punjab Kings', code: 'PBKS' },
    pbks_squad_summary: pbksSquadSummary,
    top_rated_players: topRatedPlayers,
    active_match: activeMatch,
    latest_prediction: lp,
  };
}

// POST /api/cricket/ai/ask
router.post('/ai/ask', requireAiMode, async (req, res, next) => {
  try {
    const parsed = askSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid question payload.' });
    }
    const { question, match_id = null } = parsed.data;
    const context = await buildGeneralCricketContext({ matchId: match_id });
    const aiRes = await askCricketAnalyst({ question, context });

    const now = new Date().toISOString();
    const userMsg = {
      id: uuidv4(),
      role: 'user',
      prompt_type: 'qa',
      match_id,
      content: question,
      model_used: null,
      grounded_facts: null,
      created_at: now,
    };
    const assistantMsg = {
      id: uuidv4(),
      role: 'assistant',
      prompt_type: 'qa',
      match_id,
      content: aiRes.answer,
      model_used: aiRes.model,
      grounded_facts: aiRes.grounded_facts,
      fallback: Boolean(aiRes.fallback),
      created_at: now,
    };

    await appendAiHistory(userMsg);
    await appendAiHistory(assistantMsg);

    return res.status(200).json({
      available: aiRes.available,
      fallback: Boolean(aiRes.fallback),
      model: aiRes.model,
      answer: aiRes.answer,
      grounded_facts: aiRes.grounded_facts,
      message_id: assistantMsg.id,
      ...(aiRes.error ? { error: aiRes.error } : {}),
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/cricket/ai/explain-match
router.post('/ai/explain-match', requireAiMode, async (req, res, next) => {
  try {
    const parsed = explainMatchSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid match_id.' });
    }
    const matchContext = await buildMatchContext(parsed.data.match_id);
    if (!matchContext) {
      return res.status(404).json({ error: 'Match not found.' });
    }
    const aiRes = await explainCricketMatch({ matchContext });
    return res.status(200).json(aiRes);
  } catch (err) {
    return next(err);
  }
});

// GET /api/cricket/ai/history
router.get('/ai/history', async (req, res, next) => {
  try {
    const matchFilter = req.query.match_id && uuidSchema.safeParse(req.query.match_id).success
      ? req.query.match_id
      : null;
    const curRes = await query(`SELECT value FROM kingsiq.app_settings WHERE key = 'cricket_ai_history'`);
    let messages = Array.isArray(curRes.rows[0]?.value?.messages) ? curRes.rows[0].value.messages : [];
    if (matchFilter) {
      messages = messages.filter((m) => m.match_id === matchFilter);
    }
    return res.status(200).json({ messages });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
