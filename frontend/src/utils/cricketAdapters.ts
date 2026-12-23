import type {
  CricketDashboardData,
  CricketMatch,
  CricketPlayer,
  PhaseHeatmapCell,
  PlayerEvaluation,
  RadarPoint,
  SquadIntelligence,
  TeamComparisonReport,
} from '../types/cricket';

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
}

function asNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Normalizes player phase heatmap from either long `PhaseHeatmapCell[]`
 * or Python engine wide rows `[{ phase, bat_sr, bat_score, bowl_econ, bowl_score }]`.
 */
function normalizePhaseHeatmap(raw: unknown): PhaseHeatmapCell[] {
  if (!Array.isArray(raw)) return [];
  const cells: PhaseHeatmapCell[] = [];
  for (const item of raw) {
    const row = asRecord(item);
    const phase = String(row.phase || 'Phase');
    if (row.metric !== undefined) {
      cells.push({
        phase,
        metric: String(row.metric),
        value: asNum(row.value),
        score: asNum(row.score),
        label: typeof row.label === 'string' ? row.label : undefined,
      });
      continue;
    }
    if (row.bat_sr !== undefined && row.bat_sr !== null) {
      cells.push({
        phase,
        metric: 'Batting SR',
        value: asNum(row.bat_sr),
        score: asNum(row.bat_score),
        label: `${phase} Batting SR: ${row.bat_sr}`,
      });
    }
    if (row.bowl_econ !== undefined && row.bowl_econ !== null) {
      cells.push({
        phase,
        metric: 'Bowling Econ',
        value: asNum(row.bowl_econ),
        score: asNum(row.bowl_score),
        label: `${phase} Bowling Econ: ${row.bowl_econ}`,
      });
    }
  }
  return cells;
}

/**
 * Normalizes player evaluation payloads from either the Python engine
 * (`radar_metrics`, `form_series`, `derived_metrics`, `data_status: "recorded"`)
 * or wrapped backend shapes into a single consistent frontend model.
 */
export function normalizePlayerEvaluation(raw: unknown): PlayerEvaluation | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = asRecord(raw);

  const rawStatus = String(r.data_status || 'unavailable').toLowerCase();
  const data_status: PlayerEvaluation['data_status'] =
    rawStatus === 'unavailable'
      ? 'unavailable'
      : rawStatus === 'partial'
        ? 'partial'
        : 'available';

  const rawRadar = (
    Array.isArray(r.radar)
      ? r.radar
      : Array.isArray(r.radar_metrics)
        ? r.radar_metrics
        : []
  ) as Array<Record<string, unknown>>;
  const radar: RadarPoint[] = rawRadar.map((pt) => ({
    axis: String(pt.axis || pt.metric || pt.label || ''),
    label: String(pt.label || pt.axis || pt.metric || ''),
    score: asNum(pt.score ?? pt.value) ?? 0,
    fullMark: asNum(pt.fullMark) ?? 100,
  }));

  const rawForm = (
    Array.isArray(r.form_trend)
      ? r.form_trend
      : Array.isArray(r.form_series)
        ? r.form_series
        : []
  ) as Array<Record<string, unknown>>;
  const form_trend = rawForm.map((f) => ({
    match_date: typeof f.match_date === 'string' ? f.match_date : undefined,
    opponent:
      typeof f.opponent === 'string'
        ? f.opponent
        : typeof f.opponent_code === 'string'
          ? f.opponent_code
          : undefined,
    runs: asNum(f.runs),
    balls: asNum(f.balls ?? f.balls_faced),
    strike_rate: asNum(f.strike_rate ?? f.sr),
    wickets: asNum(f.wickets),
    economy: asNum(f.economy ?? f.economy_rate),
    impact_score: asNum(f.impact_score ?? f.impact),
  }));

  const rawFactors = (Array.isArray(r.rating_factors) ? r.rating_factors : []) as Array<
    Record<string, unknown>
  >;
  const rating_factors = rawFactors.map((f) => ({
    factor: String(f.factor || f.name || ''),
    weight_pct: asNum(f.weight_pct ?? f.weight) ?? 0,
    score: asNum(f.score),
    raw_value: (f.raw_value ?? f.value ?? null) as string | number | null,
    explanation:
      typeof f.explanation === 'string'
        ? f.explanation
        : typeof f.detail === 'string'
          ? f.detail
          : undefined,
  }));

  const derived = asRecord(r.derived_metrics);
  const recorded = asRecord(r.recorded_stats);
  const batting_metrics = {
    ...asRecord(r.batting_metrics),
    batting_avg: asNum(
      asRecord(r.batting_metrics).batting_avg ?? derived.batting_avg ?? recorded.batting_avg,
    ),
    strike_rate: asNum(
      asRecord(r.batting_metrics).strike_rate ?? derived.strike_rate ?? recorded.strike_rate,
    ),
    batting_efficiency: asNum(
      asRecord(r.batting_metrics).batting_efficiency ??
        r.batting_score ??
        derived.batting_efficiency,
    ),
  };
  const bowling_metrics = {
    ...asRecord(r.bowling_metrics),
    economy_rate: asNum(
      asRecord(r.bowling_metrics).economy_rate ?? derived.economy_rate ?? recorded.economy_rate,
    ),
    bowling_effectiveness: asNum(
      asRecord(r.bowling_metrics).bowling_effectiveness ??
        r.bowling_score ??
        derived.bowling_effectiveness,
    ),
  };
  const all_rounder_metrics = {
    ...asRecord(r.all_rounder_metrics),
    batting_contribution: asNum(
      asRecord(r.all_rounder_metrics).batting_contribution ??
        r.batting_score ??
        derived.batting_efficiency,
    ),
    bowling_contribution: asNum(
      asRecord(r.all_rounder_metrics).bowling_contribution ??
        r.bowling_score ??
        derived.bowling_effectiveness,
    ),
  };

  return {
    ...(raw as PlayerEvaluation),
    data_status,
    rating: asNum(r.rating),
    rating_label:
      typeof r.rating_label === 'string'
        ? r.rating_label
        : typeof r.status_label === 'string'
          ? r.status_label
          : undefined,
    data_coverage_pct: asNum(r.data_coverage_pct) ?? 0,
    rating_factors,
    batting_metrics,
    bowling_metrics,
    all_rounder_metrics,
    radar,
    phase_heatmap: normalizePhaseHeatmap(r.phase_heatmap),
    form_trend,
  };
}

/**
 * Normalizes squad intelligence payload from Python `/cricket/squad/intelligence`.
 */
export function normalizeSquadIntelligence(raw: unknown): SquadIntelligence {
  const outer = asRecord(raw);
  const r = outer.intelligence ? asRecord(outer.intelligence) : outer;

  const rawChecks = (
    Array.isArray(r.checks)
      ? r.checks
      : Array.isArray(r.validation_checks)
        ? r.validation_checks
        : []
  ) as Array<Record<string, unknown>>;
  const checks = rawChecks.map((c) => ({
    id: typeof c.id === 'string' ? c.id : undefined,
    label: String(c.label || c.name || c.check || ''),
    passed: Boolean(c.passed ?? c.ok ?? c.valid),
    severity: (c.severity === 'error' || c.severity === 'warning' || c.severity === 'ok'
      ? c.severity
      : c.passed
        ? 'ok'
        : 'warning') as 'ok' | 'warning' | 'error',
    detail:
      typeof c.detail === 'string'
        ? c.detail
        : typeof c.message === 'string'
          ? c.message
          : undefined,
  }));

  let strength_meters = Array.isArray(r.strength_meters)
    ? (r.strength_meters as SquadIntelligence['strength_meters'])
    : undefined;
  if (!strength_meters || strength_meters.length === 0) {
    const candidates = [
      { key: 'batting_strength', label: 'Batting Strength', score: asNum(r.batting_strength) },
      { key: 'bowling_strength', label: 'Bowling Strength', score: asNum(r.bowling_strength) },
      { key: 'all_rounder_depth', label: 'All-Rounder Depth', score: asNum(r.all_rounder_depth) },
      { key: 'powerplay_batting', label: 'Powerplay Batting', score: asNum(r.powerplay_batting) },
      { key: 'middle_batting', label: 'Middle Overs Batting', score: asNum(r.middle_batting) },
      { key: 'death_bowling', label: 'Death Bowling', score: asNum(r.death_bowling) },
      { key: 'recent_form_score', label: 'Recent Form', score: asNum(r.recent_form_score) },
    ].filter((m) => m.score !== null);
    if (candidates.length > 0) {
      strength_meters = candidates;
    }
  }

  return {
    ...(r as unknown as SquadIntelligence),
    balance_score: asNum(r.balance_score),
    data_coverage_pct: asNum(r.data_coverage_pct) ?? undefined,
    selected_count: asNum(r.selected_count ?? r.player_count) ?? undefined,
    is_valid:
      typeof r.is_valid === 'boolean'
        ? r.is_valid
        : typeof r.is_valid_xi === 'boolean'
          ? r.is_valid_xi
          : undefined,
    checks,
    strength_meters,
    warnings: Array.isArray(r.warnings) ? r.warnings.map(String) : undefined,
  };
}

/**
 * Normalizes team comparison payload from `/api/cricket/compare`.
 * Unwraps `{ pbks_team, opponent_team, h2h, comparison: { ... } }`.
 */
export function normalizeTeamComparison(raw: unknown): TeamComparisonReport {
  const outer = asRecord(raw);
  const comp = outer.comparison ? asRecord(outer.comparison) : outer;

  const pbksIntel = asRecord(comp.pbks_intelligence);
  const oppIntel = asRecord(comp.opponent_intelligence);
  const rawH2h = asRecord(outer.h2h ?? comp.head_to_head ?? comp.h2h_records);
  const totalMatches = asNum(rawH2h.total_matches ?? rawH2h.recorded_matches ?? rawH2h.total) ?? 0;

  return {
    ...(comp as unknown as TeamComparisonReport),
    pbks_team: (outer.pbks_team ?? comp.pbks_team) as TeamComparisonReport['pbks_team'],
    opponent_team: (outer.opponent_team ?? comp.opponent_team) as TeamComparisonReport['opponent_team'],
    pbks_overall_score: asNum(comp.pbks_overall_score ?? pbksIntel.balance_score),
    opponent_overall_score: asNum(comp.opponent_overall_score ?? oppIntel.balance_score),
    data_coverage: {
      pbks_pct:
        asNum(asRecord(comp.data_coverage).pbks_pct ?? pbksIntel.data_coverage_pct) ?? 0,
      opponent_pct:
        asNum(asRecord(comp.data_coverage).opponent_pct ?? oppIntel.data_coverage_pct) ?? 0,
    },
    axes: Array.isArray(comp.axes)
      ? (comp.axes as Array<Record<string, unknown>>).map((a) => ({
          axis: String(a.label || a.axis || a.dimension || ''),
          pbks: asNum(a.pbks ?? a.pbks_score),
          opponent: asNum(a.opponent ?? a.opponent_score),
          diff: asNum(a.diff ?? a.delta),
          advantage: (a.advantage === 'PBKS' || a.advantage === 'Opponent' || a.advantage === 'Even'
            ? a.advantage
            : undefined) as 'PBKS' | 'Opponent' | 'Even' | undefined,
        }))
      : [],
    key_matchups: Array.isArray(comp.key_matchups)
      ? (comp.key_matchups as Array<Record<string, unknown>>).map((m) => ({
          title: typeof m.title === 'string' ? m.title : undefined,
          pbks_player: typeof m.pbks_player === 'string' ? m.pbks_player : undefined,
          opponent_player: typeof m.opponent_player === 'string' ? m.opponent_player : undefined,
          edge:
            typeof m.edge === 'string'
              ? m.edge
              : typeof m.advantage === 'string'
                ? m.advantage
                : undefined,
          detail:
            typeof m.detail === 'string'
              ? m.detail
              : typeof m.summary === 'string'
                ? m.summary
                : undefined,
        }))
      : [],
    h2h_records: {
      total_matches: totalMatches,
      pbks_wins: asNum(rawH2h.pbks_wins) ?? 0,
      opponent_wins: asNum(rawH2h.opponent_wins) ?? 0,
      no_result: asNum(rawH2h.no_result) ?? 0,
      status: typeof rawH2h.status === 'string' ? rawH2h.status : undefined,
      matches: Array.isArray(rawH2h.matches ?? rawH2h.recent_matches)
        ? ((rawH2h.matches ?? rawH2h.recent_matches) as Array<Record<string, unknown>>).map((m) => ({
            id: typeof m.id === 'string' ? m.id : undefined,
            name: typeof m.name === 'string' ? m.name : undefined,
            date: typeof m.date === 'string' ? m.date : typeof m.match_date === 'string' ? m.match_date : undefined,
            venue: typeof m.venue === 'string' ? m.venue : undefined,
            result: typeof m.result === 'string' ? m.result : typeof m.result_summary === 'string' ? m.result_summary : undefined,
          }))
        : [],
    },
    tactical_weaknesses: Array.isArray(comp.tactical_weaknesses)
      ? comp.tactical_weaknesses.map((w) =>
          typeof w === 'string'
            ? w
            : String(asRecord(w).detail || asRecord(w).title || asRecord(w).summary || JSON.stringify(w)),
        )
      : [],
  };
}

/**
 * Normalizes a match record, flattening `latest_prediction.output_payload`
 * and aliasing `probability_history` -> `prediction_history`.
 */
export function normalizeMatch(raw: unknown): CricketMatch {
  const outer = asRecord(raw);
  const base = outer.match ? asRecord(outer.match) : outer;

  const latestRaw = asRecord(base.latest_prediction ?? outer.latest_prediction ?? base.latest_probability);
  const outputPayload = asRecord(latestRaw.output_payload);
  const hasLatest = Object.keys(latestRaw).length > 0;
  const flattenedLatest = hasLatest
    ? {
        ...outputPayload,
        ...latestRaw,
        pbks_win_prob: asNum(latestRaw.pbks_win_prob ?? outputPayload.pbks_win_prob) ?? 50,
        opponent_win_prob: asNum(latestRaw.opponent_win_prob ?? outputPayload.opponent_win_prob) ?? 50,
      }
    : null;

  const probHistory = (
    Array.isArray(outer.probability_history)
      ? outer.probability_history
      : Array.isArray(base.probability_history)
        ? base.probability_history
        : Array.isArray(outer.prediction_history)
          ? outer.prediction_history
          : Array.isArray(base.prediction_history)
            ? base.prediction_history
            : []
  ) as CricketMatch['prediction_history'];

  const rawInnings = (
    Array.isArray(outer.innings)
      ? outer.innings
      : Array.isArray(base.innings)
        ? base.innings
        : []
  ) as Array<Record<string, unknown>>;

  const pbksTeamId = base.pbks_team_id ? String(base.pbks_team_id) : '';
  const pbksCode = String(base.pbks_code || 'PBKS');
  const pbksName = String(base.pbks_name || 'Punjab Kings');
  const oppCode = String(base.opponent_code || 'OPP');
  const oppName = String(base.opponent_name || 'Opponent');

  const enrichedInnings = rawInnings.map((inn) => {
    const batId = inn.batting_team_id ? String(inn.batting_team_id) : '';
    const bowlId = inn.bowling_team_id ? String(inn.bowling_team_id) : '';
    const batIsPbks = batId && pbksTeamId ? batId === pbksTeamId : undefined;
    const bowlIsPbks = bowlId && pbksTeamId ? bowlId === pbksTeamId : undefined;
    return {
      ...inn,
      batting_team_code:
        (typeof inn.batting_team_code === 'string' && inn.batting_team_code) ||
        (batIsPbks === true ? pbksCode : batIsPbks === false ? oppCode : undefined),
      batting_team_name:
        (typeof inn.batting_team_name === 'string' && inn.batting_team_name) ||
        (batIsPbks === true ? pbksName : batIsPbks === false ? oppName : undefined),
      bowling_team_code:
        (typeof inn.bowling_team_code === 'string' && inn.bowling_team_code) ||
        (bowlIsPbks === true ? pbksCode : bowlIsPbks === false ? oppCode : undefined),
      bowling_team_name:
        (typeof inn.bowling_team_name === 'string' && inn.bowling_team_name) ||
        (bowlIsPbks === true ? pbksName : bowlIsPbks === false ? oppName : undefined),
    };
  }) as CricketMatch['innings'];

  return {
    ...(base as unknown as CricketMatch),
    innings: enrichedInnings,
    score_updates: Array.isArray(outer.score_updates)
      ? (outer.score_updates as CricketMatch['score_updates'])
      : (base.score_updates as CricketMatch['score_updates']),
    playing_xis: Array.isArray(outer.playing_xis)
      ? (outer.playing_xis as CricketMatch['playing_xis'])
      : (base.playing_xis as CricketMatch['playing_xis']),
    latest_prediction: flattenedLatest as CricketMatch['latest_prediction'],
    prediction_history: probHistory,
    probability_history: probHistory,
    squad_readiness: (outer.squad_readiness ?? base.squad_readiness ?? null) as CricketMatch['squad_readiness'],
    deep_analysis: (outer.deep_analysis ?? base.deep_analysis ?? null) as CricketMatch['deep_analysis'],
    deep_ai_meta: (outer.deep_ai_meta ?? base.deep_ai_meta ?? null) as CricketMatch['deep_ai_meta'],
  };
}

/**
 * Normalizes dashboard payload from `GET /api/cricket/dashboard`.
 * Maps backend `squad_counts` -> `squad_summary` and flat `top_players` -> nested `evaluation`.
 */
export function normalizeDashboard(raw: unknown): CricketDashboardData {
  const r = asRecord(raw);
  const sc = asRecord(r.squad_counts);
  const byAvail = asRecord(sc.by_availability);
  const ss = asRecord(r.squad_summary);

  const squad_summary: CricketDashboardData['squad_summary'] =
    Object.keys(ss).length > 0
      ? (ss as unknown as CricketDashboardData['squad_summary'])
      : Object.keys(sc).length > 0
        ? {
            total_players: asNum(sc.total) ?? 0,
            available_players: asNum(byAvail.Available ?? byAvail.available) ?? 0,
            injured_players: asNum(byAvail.Injured ?? byAvail.injured) ?? 0,
            doubtful_players: asNum(byAvail.Doubtful ?? byAvail.doubtful) ?? 0,
            unavailable_players: asNum(byAvail.Unavailable ?? byAvail.unavailable) ?? 0,
            players_with_stats: asNum(sc.players_with_stats) ?? 0,
            stat_coverage_pct: asNum(sc.stats_coverage_pct) ?? 0,
            role_counts: asRecord(sc.by_role) as Record<string, number>,
          }
        : undefined;

  const rawTop = Array.isArray(r.top_players) ? (r.top_players as Array<Record<string, unknown>>) : [];
  const top_players: CricketPlayer[] = rawTop.map((item) => {
    if (item.evaluation) {
      return {
        ...(item as unknown as CricketPlayer),
        evaluation: normalizePlayerEvaluation(item.evaluation),
      };
    }
    return {
      id: String(item.id || item.player_id || ''),
      team_id: String(item.team_id || ''),
      full_name: String(item.full_name || item.name || 'Player'),
      role: (item.role as CricketPlayer['role']) || 'Batter',
      availability_status: (item.availability_status as CricketPlayer['availability_status']) || 'Available',
      is_captain: Boolean(item.is_captain),
      evaluation: normalizePlayerEvaluation(item),
    };
  });

  const activeMatch = r.active_match ? normalizeMatch(r.active_match) : null;
  const latestMatch = r.latest_match ? normalizeMatch(r.latest_match) : null;

  return {
    ...(r as unknown as CricketDashboardData),
    squad_summary,
    top_players,
    active_match: activeMatch,
    latest_match: latestMatch,
  };
}
