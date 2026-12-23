'use strict';

const { env } = require('../config/env');
const { generateContentWithFailover } = require('./geminiClient');

function buildCricketSystemPrompt(teamName = 'Punjab Kings', teamCode = 'PBKS') {
  return `You are KINGSIQ Cricket Analyst, the official tactical intelligence assistant for ${teamName} (${teamCode}).
Strict Integrity Rules (NON-NEGOTIABLE):
1. Ground EVERY player rating, statistic, strike rate, economy, H2H record, score, run rate, and win probability STRICTLY in the provided JSON context.
2. NEVER invent, guess, or fabricate player statistics, past IPL seasons, or head-to-head records that are not inside the provided JSON.
3. If a player has data_status="unavailable" or missing stats, explicitly state that their statistical data has not been imported yet.
4. Distinguish clearly between recorded statistics, calculated metrics, and model probability estimates (and note when predictions are preliminary).
5. Answer crisply with tactical cricket clarity using concise Markdown bullet points. No emojis or fluff.`;
}

function classifyError(err) {
  const msg = String(err?.message || '');
  const status = err?.status || err?.statusCode;
  if (status === 429 || /429|quota|rate limit|resource_exhausted/i.test(msg)) {
    return 'Gemini API rate limit reached (429). Displaying verified Python cricket summary instead.';
  }
  if (status === 503 || /503|unavailable|overloaded/i.test(msg)) {
    return 'Gemini AI is temporarily unavailable (503). Displaying verified Python cricket summary instead.';
  }
  if (status === 401 || status === 403 || /api key|unauthorized|forbidden/i.test(msg)) {
    return 'Gemini API authentication failed. Check GEMINI_API_KEY configuration.';
  }
  if (status === 404 || /not found/i.test(msg)) {
    return `Configured Gemini model "${env.GEMINI_MODEL}" is unavailable.`;
  }
  return 'Gemini AI could not be reached. Displaying verified KINGSIQ cricket intelligence summary instead.';
}

async function callGemini(prompt, { temperature = 0.2, teamName = 'Punjab Kings', teamCode = 'PBKS' } = {}) {
  const res = await generateContentWithFailover({
    contents: prompt,
    config: {
      systemInstruction: buildCricketSystemPrompt(teamName, teamCode),
      temperature,
    },
    label: 'CricketGemini',
  });
  if (!res.ok) {
    return { ok: false, error: res.error };
  }
  return { ok: true, model: res.model, text: res.text, failoverUsed: res.failoverUsed };
}

function buildDeterministicCricketAnswer(question, context = {}) {
  const primaryCode = context.primary_team?.code || context.active_match?.primary_team_code || 'PBKS';
  const lines = [
    `### KINGSIQ Cricket Intelligence (Deterministic Fallback)`,
    ``,
    `Question: *"${question}"*`,
  ];

  const squad = context.pbks_squad_summary;
  if (squad) {
    lines.push(
      ``,
      `#### ${primaryCode} Squad Snapshot`,
      `- Total players: **${squad.total_players}** (${squad.stats_coverage_pct ?? 0}% with recorded stats)`,
      `- Role split: Batters **${squad.by_role?.Batter ?? 0}**, Wicket-Keepers **${squad.by_role?.['Wicket-Keeper'] ?? 0}**, All-Rounders **${squad.by_role?.['All-Rounder'] ?? 0}**, Bowlers **${squad.by_role?.Bowler ?? 0}**`
    );
    if (squad.captain) {
      lines.push(`- Captain: **${squad.captain}**`);
    }
  }

  if (Array.isArray(context.top_rated_players) && context.top_rated_players.length > 0) {
    lines.push(``, `#### Top Evaluated Players (Recorded Stats Only)`);
    for (const p of context.top_rated_players.slice(0, 5)) {
      lines.push(`- **${p.full_name}** (${p.role}): Rating **${p.rating}/100** (coverage ${p.data_coverage_pct}%)`);
    }
  } else {
    lines.push(
      ``,
      `- **Note on Player Stats**: No player statistical records are currently available to rank form or compute individual ratings. Import player statistics Excel files to unlock data-backed player rankings.`
    );
  }

  if (context.active_match) {
    const m = context.active_match;
    const matchPrimaryCode = m.primary_team_code || primaryCode;
    lines.push(
      ``,
      `#### Active Match Context: ${m.name}`,
      `- Status: **${m.status}** | Venue: **${m.venue || 'TBD'}** (${m.pitch_type || 'Balanced'})`
    );
    if (m.current_score) {
      lines.push(`- Current score: **${m.current_score}**`);
    }
    if (m.pbks_win_prob !== null && m.pbks_win_prob !== undefined) {
      lines.push(
        `- Win probability: ${matchPrimaryCode} **${m.pbks_win_prob}%** vs ${m.opponent_code || 'Opponent'} **${m.opponent_win_prob}%**${m.momentum ? ` (${m.momentum})` : ''}`
      );
    }
    if (Array.isArray(m.key_factors) && m.key_factors.length > 0) {
      lines.push(`- Key factors: ${m.key_factors.slice(0, 3).map((f) => `${f.factor}${f.detail ? ` (${f.detail})` : ''}`).join('; ')}`);
    }
  }

  if (context.latest_prediction) {
    const lp = context.latest_prediction;
    lines.push(
      ``,
      `#### Latest Win Probability Prediction`,
      `- ${primaryCode} **${lp.pbks_win_prob}%** vs Opponent **${lp.opponent_win_prob}%** (Model: \`${lp.model_version}\`${lp.is_preliminary ? ', preliminary estimate' : ''}, Coverage: ${lp.data_coverage_pct ?? 0}%)`
    );
  }

  return lines.join('\n');
}

async function askCricketAnalyst({ question, context = {} }) {
  const teamName = context.primary_team?.name || 'Punjab Kings';
  const teamCode = context.primary_team?.code || 'PBKS';
  const prompt = [
    `User Question: ${question}`,
    ``,
    `Verified KINGSIQ PostgreSQL & Python Cricket Context (use ONLY these facts):`,
    JSON.stringify(context, null, 2),
    ``,
    `Provide a sharp, concise cricket analytics response strictly grounded in the JSON above.`,
  ].join('\n');

  const res = await callGemini(prompt, { temperature: 0.2, teamName, teamCode });
  if (!res.ok) {
    return {
      available: false,
      fallback: true,
      model: env.GEMINI_MODEL,
      answer: buildDeterministicCricketAnswer(question, context),
      grounded_facts: context,
      error: res.error,
    };
  }
  return {
    available: true,
    fallback: false,
    model: res.model,
    answer: res.text,
    grounded_facts: context,
  };
}

async function explainCricketMatch({ matchContext = {} }) {
  const teamName = matchContext.primary_team_name || 'Punjab Kings';
  const teamCode = matchContext.primary_team_code || 'PBKS';
  const prompt = [
    `Explain the current state, momentum, win probability drivers, and tactical next moves for this match.`,
    `Structure cleanly with: **Match State**, **Why the Probability Stands Here**, **Key Risks**, and **Tactical Recommendations**.`,
    ``,
    `Verified Match Context JSON:`,
    JSON.stringify(matchContext, null, 2),
  ].join('\n');

  const res = await callGemini(prompt, { temperature: 0.25, teamName, teamCode });
  if (!res.ok) {
    return {
      available: false,
      fallback: true,
      model: env.GEMINI_MODEL,
      explanation: buildDeterministicCricketAnswer('Explain the current match situation and win probability.', {
        primary_team: { name: teamName, code: teamCode },
        active_match: matchContext,
      }),
      grounded_facts: matchContext,
      error: res.error,
    };
  }
  return {
    available: true,
    fallback: false,
    model: res.model,
    explanation: res.text,
    grounded_facts: matchContext,
  };
}

async function callGeminiJson(prompt, { temperature = 0.25, teamName = 'Punjab Kings', teamCode = 'PBKS' } = {}) {
  const res = await generateContentWithFailover({
    contents: prompt,
    config: {
      systemInstruction: `${buildCricketSystemPrompt(teamName, teamCode)}\nRespond ONLY with valid JSON matching the requested schema. Do not wrap in prose.`,
      temperature,
      responseMimeType: 'application/json',
    },
    label: 'CricketGemini:JSON',
  });
  if (!res.ok) {
    return { ok: false, error: res.error };
  }
  try {
    const cleaned = res.text
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned);
    return { ok: true, model: res.model, data: parsed, failoverUsed: res.failoverUsed };
  } catch (err) {
    console.warn('[CricketGemini:JSON] Malformed JSON from', res.model, String(err?.message || '').slice(0, 120));
    return { ok: false, error: 'Gemini returned malformed JSON. Showing verified KINGSIQ analytical fallback.' };
  }
}

function summarizePlayerBundleForAi(bundle = []) {
  return bundle.slice(0, 15).map((item) => {
    const p = item.player || item;
    const latestStat = Array.isArray(item.stats_records) && item.stats_records.length > 0 ? item.stats_records[0] : null;
    const compactStat = latestStat
      ? Object.fromEntries(
          Object.entries({
            season: latestStat.season,
            format: latestStat.format,
            matches: latestStat.matches,
            runs: latestStat.runs,
            balls_faced: latestStat.balls_faced,
            batting_avg: latestStat.batting_avg,
            strike_rate: latestStat.strike_rate,
            fours: latestStat.fours,
            sixes: latestStat.sixes,
            pp_sr: latestStat.pp_sr,
            mid_sr: latestStat.mid_sr,
            death_sr: latestStat.death_sr,
            overs_bowled: latestStat.overs_bowled,
            runs_conceded: latestStat.runs_conceded,
            wickets: latestStat.wickets,
            economy_rate: latestStat.economy_rate,
            bowling_avg: latestStat.bowling_avg,
            pp_econ: latestStat.pp_econ,
            death_econ: latestStat.death_econ,
            catches: latestStat.catches,
            stumpings: latestStat.stumpings,
            extra_metrics: latestStat.extra_metrics && Object.keys(latestStat.extra_metrics).length > 0 ? latestStat.extra_metrics : undefined,
          }).filter(([, v]) => v !== null && v !== undefined && v !== '')
        )
      : null;

    return {
      name: p.full_name,
      role: p.role,
      captain: Boolean(p.is_captain),
      availability: p.availability_status || 'Available',
      bowling_type: p.bowling_type || null,
      batting_style: p.batting_style || null,
      bowling_style: p.bowling_style || null,
      has_stats: Boolean(compactStat),
      stats: compactStat,
      match_logs_count: Array.isArray(item.match_logs) ? item.match_logs.length : 0,
    };
  });
}

function buildDeterministicPreMatchAnalysis({ pbksTeam, opponentTeam, pbksPlayers, opponentPlayers, comparison, prediction, matchContext }) {
  const pb = Number(prediction?.pbks_win_prob ?? 50);
  const op = Number(prediction?.opponent_win_prob ?? 50);
  const pbCode = pbksTeam?.code || 'PBKS';
  const opCode = opponentTeam?.code || 'OPP';
  const leader = pb > op + 2 ? pbCode : op > pb + 2 ? opCode : 'Both teams evenly matched';

  const axes = Array.isArray(comparison?.axes) ? comparison.axes : [];
  const batAxis = axes.find((a) => a.axis === 'batting_depth');
  const bowlAxis = axes.find((a) => a.axis === 'bowling_depth');
  const ppAxis = axes.find((a) => a.axis === 'powerplay_performance');
  const deathAxis = axes.find((a) => a.axis === 'death_over_performance');

  const pbksCount = pbksPlayers.length;
  const oppCount = opponentPlayers.length;
  const pbksStats = pbksPlayers.filter((x) => (x.stats_records || []).length > 0).length;
  const oppStats = opponentPlayers.filter((x) => (x.stats_records || []).length > 0).length;

  const matchups = (prediction?.key_matchups || comparison?.key_matchups || []).map((m) => ({
    pbks_player: m.pbks_player || 'PBKS Core',
    opponent_player: m.opponent_player || 'Opponent Core',
    phase: m.category || 'Key Phase',
    edge: m.advantage || 'Even',
    analysis: m.detail || m.title || 'Derived from recorded player evaluation metrics.',
  }));

  return {
    executive_verdict: `${leader} holds the quantitative edge (${pbCode} ${pb.toFixed(1)}% vs ${opCode} ${op.toFixed(1)}%) across ${pbksCount} ${pbCode} and ${oppCount} ${opCode} uploaded players.`,
    win_probability_rationale: (prediction?.important_factors || []).join(' ') || `Calculated by ${prediction?.model_version || 'kingsiq-stat-v1.0'} from squad balance, pitch synergy, and toss conditions.`,
    batting_battle:
      batAxis && batAxis.pbks !== null && batAxis.opponent !== null
        ? `${pbCode} batting strength ${batAxis.pbks} vs ${opCode} ${batAxis.opponent} (edge: ${batAxis.edge}).`
        : `Batting comparison is structural-only because recorded batting stats are incomplete (${pbCode} ${pbksStats}/${pbksCount}, ${opCode} ${oppStats}/${oppCount} with stats).`,
    bowling_battle:
      bowlAxis && bowlAxis.pbks !== null && bowlAxis.opponent !== null
        ? `${pbCode} bowling strength ${bowlAxis.pbks} vs ${opCode} ${bowlAxis.opponent} (edge: ${bowlAxis.edge}).`
        : `Bowling comparison is structural-only pending uploaded bowling figures for both squads.`,
    phase_breakdown: {
      powerplay:
        ppAxis && ppAxis.pbks !== null && ppAxis.opponent !== null
          ? `Powerplay index: ${pbCode} ${ppAxis.pbks} vs ${opCode} ${ppAxis.opponent}.`
          : 'Powerplay phase splits (PP SR / PP Econ) not yet uploaded for both squads.',
      middle_overs: 'Control middle overs through spin/pace matchups tailored to the uploaded squad bowling mix.',
      death_overs:
        deathAxis && deathAxis.pbks !== null && deathAxis.opponent !== null
          ? `Death-overs index: ${pbCode} ${deathAxis.pbks} vs ${opCode} ${deathAxis.opponent}.`
          : 'Death-over splits (Death SR / Death Econ) not yet uploaded for both squads.',
    },
    pitch_and_toss_impact: `Venue: ${matchContext?.venue || 'Unspecified'} | Pitch: ${matchContext?.pitch_type || 'Balanced'} | Toss: ${matchContext?.toss_winner || 'Not set'} (${matchContext?.toss_decision || 'N/A'}) | Dew: ${matchContext?.dew_factor ? 'Yes' : 'No'}.`,
    key_player_matchups: matchups,
    pbks_winning_blueprint: prediction?.major_strengths?.length ? prediction.major_strengths.slice(0, 4) : ['Upload detailed phase & bowling-type stats for both teams to sharpen tactical recommendations.'],
    opponent_threats: opponentPlayers.slice(0, 3).map((x) => `${(x.player || x).full_name} (${(x.player || x).role})`),
    pbks_risks: prediction?.potential_weaknesses?.length ? prediction.potential_weaknesses.slice(0, 4) : ['Limited statistical coverage reduces prediction precision.'],
    recommended_xi_notes: [
      `${pbCode} squad analyzed: ${pbksCount} player(s) (${pbksStats} with stats).`,
      `${opCode} squad analyzed: ${oppCount} player(s) (${oppStats} with stats).`,
    ],
    data_coverage_note: `Model data coverage: ${prediction?.data_coverage_pct ?? 0}% (${prediction?.is_preliminary ? 'Preliminary estimate' : 'Calibrated'}). Deterministic Python summary shown because Gemini was unavailable.`,
  };
}

async function generateDeepPreMatchAnalysis({
  pbksTeam,
  opponentTeam,
  pbksPlayers,
  opponentPlayers,
  comparison,
  prediction,
  matchContext,
}) {
  const dossier = {
    match_context: matchContext,
    teams: {
      pbks: { code: pbksTeam?.code || 'PBKS', name: pbksTeam?.name || 'Punjab Kings', players: summarizePlayerBundleForAi(pbksPlayers) },
      opponent: { code: opponentTeam?.code || 'OPP', name: opponentTeam?.name || 'Opponent', players: summarizePlayerBundleForAi(opponentPlayers) },
    },
    quantitative_prediction: {
      model_version: prediction?.model_version,
      pbks_win_prob: prediction?.pbks_win_prob,
      opponent_win_prob: prediction?.opponent_win_prob,
      is_preliminary: prediction?.is_preliminary,
      confidence_score: prediction?.confidence_score,
      data_coverage_pct: prediction?.data_coverage_pct,
      batting_advantage: prediction?.batting_advantage,
      bowling_advantage: prediction?.bowling_advantage,
      factor_contributions: prediction?.factor_contributions,
    },
    team_comparison_axes: (comparison?.axes || []).map((a) => ({
      axis: a.label,
      pbks: a.pbks,
      opponent: a.opponent,
      edge: a.edge,
      note: a.note,
    })),
    head_to_head: comparison?.head_to_head || null,
    python_key_matchups: comparison?.key_matchups || [],
  };

  const primaryCode = pbksTeam?.code || 'PBKS';
  const primaryName = pbksTeam?.name || 'Punjab Kings';
  const prompt = [
    `Perform a DEEP pre-match tactical intelligence report for ${primaryName} (${primaryCode}) vs ${opponentTeam?.name || 'Opponent'} (${opponentTeam?.code || 'OPP'}).`,
    `Analyze the ACTUAL uploaded players, roles, batting/bowling styles, stats (including extra_metrics if present), 10-axis comparison, pitch/venue/dew/toss conditions, and the Python win probability.`,
    `Cite specific player names and exact uploaded numbers wherever stats exist. NEVER invent numbers for players with has_stats=false.`,
    `Return ONLY valid JSON with these exact keys:`,
    `{`,
    `  "executive_verdict": "2 crisp sentences summarizing who holds the edge and why",`,
    `  "win_probability_rationale": "Explain clearly why the Python probability stands at these exact percentages",`,
    `  "batting_battle": "Deep comparison of both teams' batting units citing actual players & stats",`,
    `  "bowling_battle": "Deep comparison of both teams' bowling units citing pace/spin/economy/wickets",`,
    `  "phase_breakdown": { "powerplay": "...", "middle_overs": "...", "death_overs": "..." },`,
    `  "pitch_and_toss_impact": "How the venue, pitch type, dew, and toss shape the match",`,
    `  "key_player_matchups": [{ "pbks_player": "name", "opponent_player": "name", "phase": "Powerplay|Middle|Death", "edge": "${primaryCode}|Opponent|Even", "analysis": "concrete tactical insight" }],`,
    `  "pbks_winning_blueprint": ["3-5 concrete actionable tactical steps for ${primaryCode}"],`,
    `  "opponent_threats": ["2-4 biggest threats from the uploaded opponent squad"],`,
    `  "pbks_risks": ["2-4 vulnerabilities or tactical risks for ${primaryCode}"],`,
    `  "recommended_xi_notes": ["2-3 notes on selection, balance, or missing role/stat data"],`,
    `  "data_coverage_note": "Honest assessment of statistical coverage and whether this is preliminary or stat-backed"`,
    `}`,
    ``,
    `Verified Match Dossier JSON:`,
    JSON.stringify(dossier),
  ].join('\n');

  const res = await callGeminiJson(prompt, { temperature: 0.25, teamName: primaryName, teamCode: primaryCode });
  if (!res.ok) {
    return {
      available: false,
      fallback: true,
      model: env.GEMINI_MODEL,
      error: res.error,
      analysis: buildDeterministicPreMatchAnalysis({
        pbksTeam,
        opponentTeam,
        pbksPlayers,
        opponentPlayers,
        comparison,
        prediction,
        matchContext,
      }),
    };
  }
  return {
    available: true,
    fallback: false,
    model: res.model,
    error: null,
    analysis: res.data,
  };
}

function buildDeterministicLiveAnalysis({ match, activeInnings, analytics, livePrediction, pbksTeam, opponentTeam, pbksPlayers, opponentPlayers }) {
  const pb = Number(livePrediction?.pbks_win_prob ?? 50);
  const op = Number(livePrediction?.opponent_win_prob ?? 50);
  const tac = analytics?.tactical_intelligence || {};
  const scoreStr = activeInnings ? `${activeInnings.total_runs}/${activeInnings.wickets} (${activeInnings.overs}.${activeInnings.balls} ov)` : '0/0 (0.0 ov)';

  return {
    live_verdict: `${pbTeamCode(pbksTeam)} ${pb.toFixed(1)}% vs ${opponentTeam?.code || 'OPP'} ${op.toFixed(1)}% at ${scoreStr} — ${livePrediction?.momentum || 'Balanced'}.`,
    probability_shift_analysis: (livePrediction?.key_factors || []).map((f) => `${f.factor}: ${f.detail || f.impact}`).join(' ') || 'Live probability recalculated from DLS-inspired remaining resources and squad strengths.',
    next_over_strategy: tac.recommended_next_bowler
      ? `Consider ${tac.recommended_next_bowler} for the upcoming over based on current match phase and uploaded bowling profiles.`
      : 'Rotate pace/spin options based on phase; upload bowling economy splits for sharper next-over calls.',
    current_battle_breakdown: tac.batter_under_pressure
      ? `Pressure signal on ${tac.batter_under_pressure}. CRR: ${livePrediction?.current_run_rate ?? '—'}, RRR: ${livePrediction?.required_run_rate ?? '—'}.`
      : `CRR: ${livePrediction?.current_run_rate ?? '—'} | RRR: ${livePrediction?.required_run_rate ?? '—'} | Projected: ${livePrediction?.projected_score ?? '—'}.`,
    turning_points: (analytics?.critical_events || []).slice(0, 4).map((e) => e.description || e.label || `${e.type} at ${e.over_label || ''}`),
    pbks_winning_path: tac.observations?.length ? tac.observations.slice(0, 4) : ['Maintain disciplined dot-ball pressure and protect wickets in hand for death overs.'],
    danger_signals: tac.most_expensive_overs?.length
      ? tac.most_expensive_overs.slice(0, 3).map((o) => `Expensive over: ${o.over_label || `Over ${o.over}`} (${o.runs} runs)`)
      : ['Monitor run-rate drift and wicket clusters closely.'],
    data_coverage_note: `Analyzed ${pbksPlayers.length} ${pbTeamCode(pbksTeam)} and ${opponentPlayers.length} ${opponentTeam?.code || 'OPP'} player(s). Deterministic fallback used because Gemini was unavailable.`,
  };
}

function pbTeamCode(t) {
  return t?.code || 'PBKS';
}

async function generateDeepLiveMatchAnalysis({
  match,
  innings,
  activeInnings,
  scoreUpdates,
  analytics,
  livePrediction,
  pbksTeam,
  opponentTeam,
  pbksPlayers,
  opponentPlayers,
  comparison,
}) {
  const dossier = {
    match: {
      name: match?.name,
      venue: match?.venue,
      pitch_type: match?.pitch_type,
      weather: match?.weather,
      dew_factor: Boolean(match?.dew_factor),
      format: match?.format || 'T20',
      overs_limit: Number(match?.overs_limit || 20),
      status: match?.status,
    },
    current_innings: activeInnings
      ? {
          innings_number: activeInnings.innings_number,
          batting_team: activeInnings.batting_team_id === match.pbks_team_id ? pbTeamCode(pbksTeam) : opponentTeam?.code || 'OPP',
          total_runs: activeInnings.total_runs,
          wickets: activeInnings.wickets,
          overs: `${activeInnings.overs}.${activeInnings.balls}`,
          target: activeInnings.target,
        }
      : null,
    all_innings: (innings || []).map((i) => ({
      innings_number: i.innings_number,
      score: `${i.total_runs}/${i.wickets} (${i.overs}.${i.balls})`,
      target: i.target,
      is_completed: i.is_completed,
    })),
    live_prediction: livePrediction,
    recent_deliveries: (scoreUpdates || []).slice(-12).map((u) => ({
      inn: u.innings_number,
      over: `${u.overs}.${u.balls}`,
      score: `${u.total_runs}/${u.wickets}`,
      runs_delta: u.runs_delta,
      wickets_delta: u.wickets_delta,
      striker: u.striker_name,
      bowler: u.bowler_name,
      note: u.commentary,
    })),
    tactical_signals: analytics?.tactical_intelligence || null,
    over_by_over_summary: (analytics?.over_by_over || []).slice(-10),
    critical_events: (analytics?.critical_events || []).slice(-8),
    squads: {
      pbks: summarizePlayerBundleForAi(pbksPlayers),
      opponent: summarizePlayerBundleForAi(opponentPlayers),
    },
    team_comparison_axes: (comparison?.axes || []).map((a) => ({
      axis: a.label,
      pbks: a.pbks,
      opponent: a.opponent,
      edge: a.edge,
    })),
  };

  const primaryCode = pbTeamCode(pbksTeam);
  const primaryName = pbksTeam?.name || 'Punjab Kings';
  const prompt = [
    `Perform a DEEP live tactical match analysis for ${match?.name || `${primaryCode} Match`} (${primaryCode} vs ${opponentTeam?.code || 'OPP'}).`,
    `Combine the live scoreboard, recent deliveries, momentum swings, over-by-over scoring, and BOTH teams' uploaded Excel player stats.`,
    `Cite exact player names, scores, run rates, probabilities, and stats ONLY from the JSON. Never invent numbers.`,
    `Return ONLY valid JSON with these exact keys:`,
    `{`,
    `  "live_verdict": "Sharp 2-sentence live read of the match and win probability",`,
    `  "probability_shift_analysis": "Explain why ${primaryCode}/Opponent win probability stands here and what shifted momentum",`,
    `  "next_over_strategy": "Specific bowling/batting tactical call for the next 1-2 overs citing real players",`,
    `  "current_battle_breakdown": "Key batter vs bowler/phase battle right now",`,
    `  "turning_points": ["Key overs, wickets, or boundary surges recorded so far"],`,
    `  "pbks_winning_path": ["2-4 concrete steps ${primaryCode} must execute right now to win"],`,
    `  "danger_signals": ["2-4 risks or opponent threats to watch"],`,
    `  "data_coverage_note": "Honest note on squad/stat coverage for both teams"`,
    `}`,
    ``,
    `Verified Live Match Dossier JSON:`,
    JSON.stringify(dossier),
  ].join('\n');

  const res = await callGeminiJson(prompt, { temperature: 0.25, teamName: primaryName, teamCode: primaryCode });
  if (!res.ok) {
    return {
      available: false,
      fallback: true,
      model: env.GEMINI_MODEL,
      error: res.error,
      analysis: buildDeterministicLiveAnalysis({
        match,
        activeInnings,
        analytics,
        livePrediction,
        pbksTeam,
        opponentTeam,
        pbksPlayers,
        opponentPlayers,
      }),
    };
  }
  return {
    available: true,
    fallback: false,
    model: res.model,
    error: null,
    analysis: res.data,
  };
}

module.exports = {
  askCricketAnalyst,
  explainCricketMatch,
  generateDeepPreMatchAnalysis,
  generateDeepLiveMatchAnalysis,
  buildDeterministicCricketAnswer,
};
