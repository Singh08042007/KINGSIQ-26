export type PlayerRole = 'Batter' | 'Wicket-Keeper' | 'All-Rounder' | 'Bowler';
export type AvailabilityStatus = 'Available' | 'Injured' | 'Unavailable' | 'Doubtful';
export type BowlingType = 'Pace' | 'Spin' | 'Medium' | 'None' | null;
export type AiMode = 'with_ai' | 'without_ai';

export interface CricketTeam {
  id: string;
  code: string;
  name: string;
  short_name?: string;
  primary_color?: string;
  secondary_color?: string;
  is_primary?: boolean;
  logo_url?: string | null;
  home_venue?: string;
  player_count?: number;
  players_with_stats?: number;
  stat_coverage_pct?: number;
  created_at?: string;
}

export interface PlayerStatsRecord {
  id?: string;
  player_id?: string;
  season: string;
  format: string;
  source?: string;
  updated_at?: string;
  matches?: number | null;
  innings_batted?: number | null;
  runs?: number | null;
  balls_faced?: number | null;
  highest_score?: number | null;
  not_outs?: number | null;
  fifties?: number | null;
  hundreds?: number | null;
  fours?: number | null;
  sixes?: number | null;
  dot_balls_faced?: number | null;
  batting_avg?: number | null;
  strike_rate?: number | null;
  pp_runs?: number | null;
  pp_balls?: number | null;
  pp_sr?: number | null;
  mid_runs?: number | null;
  mid_balls?: number | null;
  mid_sr?: number | null;
  death_runs?: number | null;
  death_balls?: number | null;
  death_sr?: number | null;
  vs_pace_avg?: number | null;
  vs_pace_sr?: number | null;
  vs_spin_avg?: number | null;
  vs_spin_sr?: number | null;
  innings_bowled?: number | null;
  overs_bowled?: number | null;
  runs_conceded?: number | null;
  wickets?: number | null;
  bowling_avg?: number | null;
  economy_rate?: number | null;
  bowling_sr?: number | null;
  best_bowling?: string | null;
  dot_balls_bowled?: number | null;
  maidens?: number | null;
  wides?: number | null;
  no_balls?: number | null;
  pp_econ?: number | null;
  pp_wickets?: number | null;
  mid_econ?: number | null;
  mid_wickets?: number | null;
  death_econ?: number | null;
  death_wickets?: number | null;
  vs_lhb_econ?: number | null;
  vs_rhb_econ?: number | null;
  catches?: number | null;
  stumpings?: number | null;
  run_outs?: number | null;
  extra_metrics?: Record<string, unknown>;
}

export interface PlayerMatchLog {
  id: string;
  player_id: string;
  match_date?: string | null;
  opponent_code?: string | null;
  venue?: string | null;
  season?: string | null;
  format?: string;
  runs?: number | null;
  balls_faced?: number | null;
  fours?: number | null;
  sixes?: number | null;
  dismissed?: boolean;
  overs_bowled?: number | null;
  runs_conceded?: number | null;
  wickets?: number | null;
  dot_balls_bowled?: number | null;
  catches?: number;
  stumpings?: number;
  source?: string;
  created_at?: string;
}

export interface RatingFactor {
  factor: string;
  weight_pct: number;
  score: number | null;
  raw_value?: number | string | null;
  explanation?: string;
}

export interface RadarPoint {
  axis: string;
  label?: string;
  score: number;
  fullMark?: number;
}

export interface PhaseHeatmapCell {
  phase: string;
  metric: string;
  value: number | null;
  score?: number | null;
  label?: string;
}

export interface PlayerEvaluation {
  data_status: 'available' | 'partial' | 'unavailable';
  rating: number | null;
  rating_label?: string;
  data_coverage_pct: number;
  rating_factors?: RatingFactor[];
  batting_metrics?: Record<string, number | string | null>;
  bowling_metrics?: Record<string, number | string | null>;
  fielding_metrics?: Record<string, number | string | null>;
  all_rounder_metrics?: Record<string, number | string | null>;
  phase_splits?: Record<string, Record<string, number | null>>;
  radar?: RadarPoint[];
  phase_heatmap?: PhaseHeatmapCell[];
  form_trend?: Array<{
    match_date?: string;
    opponent?: string;
    runs?: number | null;
    balls?: number | null;
    strike_rate?: number | null;
    wickets?: number | null;
    economy?: number | null;
    impact_score?: number | null;
  }>;
  provenance?:
    | string
    | {
        source?: string;
        season?: string;
        format?: string;
        updated_at?: string;
      };
  notes?: string[];
}

export interface CricketPlayer {
  id: string;
  team_id: string;
  team_code?: string;
  team_name?: string;
  full_name: string;
  normalized_name?: string;
  role: PlayerRole;
  designation?: string | null;
  is_captain?: boolean;
  is_vice_captain?: boolean;
  nationality?: string | null;
  is_overseas?: boolean;
  batting_style?: string | null;
  bowling_style?: string | null;
  bowling_type?: BowlingType;
  availability_status: AvailabilityStatus;
  availability_notes?: string | null;
  photo_url?: string | null;
  source_file?: string | null;
  has_stats?: boolean;
  stats_count?: number;
  logs_count?: number;
  stats?: PlayerStatsRecord[];
  match_logs?: PlayerMatchLog[];
  evaluation?: PlayerEvaluation | null;
  created_at?: string;
  updated_at?: string;
}

export interface SquadIntelligence {
  balance_score: number | null;
  data_coverage_pct?: number;
  selected_count?: number;
  is_valid?: boolean;
  checks?: Array<{
    id?: string;
    label: string;
    passed: boolean;
    severity?: 'ok' | 'warning' | 'error';
    detail?: string;
  }>;
  role_counts?: Record<string, number>;
  bowling_breakdown?: {
    pace?: number;
    spin?: number;
    medium?: number;
    all_rounders?: number;
  };
  strength_meters?: Array<{
    key?: string;
    label: string;
    score: number | null;
    detail?: string;
  }>;
  explainable_factors?: Array<{
    factor: string;
    impact?: number;
    score?: number | null;
    detail?: string;
  }>;
  warnings?: string[];
  strengths?: string[];
}

export interface SquadCombination {
  id: string;
  team_id: string;
  name: string;
  description?: string | null;
  captain_id?: string | null;
  vice_captain_id?: string | null;
  player_ids: string[];
  impact_player_ids: string[];
  balance_score?: number | null;
  intelligence_snapshot?: SquadIntelligence | null;
  created_at?: string;
  updated_at?: string;
}

export interface TeamComparisonReport {
  pbks_team?: { code?: string; name?: string; player_count?: number };
  opponent_team?: { code?: string; name?: string; player_count?: number };
  axes: Array<{
    axis: string;
    pbks: number | null;
    opponent: number | null;
    advantage?: 'PBKS' | 'Opponent' | 'Even';
    diff?: number | null;
  }>;
  overall_edge?: string;
  pbks_overall_score?: number | null;
  opponent_overall_score?: number | null;
  data_coverage?: {
    pbks_pct?: number;
    opponent_pct?: number;
  };
  batting_depth?: { pbks?: unknown; opponent?: unknown };
  bowling_depth?: { pbks?: unknown; opponent?: unknown };
  pace_vs_spin?: {
    pbks_pace?: number;
    pbks_spin?: number;
    opponent_pace?: number;
    opponent_spin?: number;
  };
  key_matchups?: Array<{
    title?: string;
    pbks_player?: string;
    opponent_player?: string;
    edge?: string;
    detail?: string;
  }>;
  tactical_weaknesses?: string[];
  pbks_strengths?: string[];
  opponent_strengths?: string[];
  h2h_records?: {
    total_matches: number;
    pbks_wins: number;
    opponent_wins: number;
    no_result?: number;
    status?: string;
    matches?: Array<{
      id?: string;
      name?: string;
      date?: string;
      venue?: string;
      result?: string;
    }>;
  };
  pbks_intelligence?: SquadIntelligence | null;
  opponent_intelligence?: SquadIntelligence | null;
}

export interface MatchInnings {
  id?: string;
  match_id?: string;
  innings_number: number;
  batting_team_id?: string;
  bowling_team_id?: string;
  batting_team_code?: string;
  batting_team_name?: string;
  bowling_team_code?: string;
  bowling_team_name?: string;
  total_runs: number;
  wickets: number;
  overs: number;
  balls: number;
  target?: number | null;
  extras?: number;
  fours?: number;
  sixes?: number;
  dot_balls?: number;
  is_completed?: boolean;
  updated_at?: string;
}

export interface ScoreUpdateRecord {
  id: string;
  match_id?: string;
  innings_number: number;
  sequence_no: number;
  update_mode: 'ball' | 'manual' | string;
  total_runs: number;
  wickets: number;
  overs: number;
  balls: number;
  runs_delta?: number;
  wickets_delta?: number;
  is_boundary_four?: boolean;
  is_boundary_six?: boolean;
  is_dot?: boolean;
  extra_type?: string | null;
  extra_runs?: number;
  striker_name?: string | null;
  striker_runs?: number | null;
  striker_balls?: number | null;
  non_striker_name?: string | null;
  non_striker_runs?: number | null;
  non_striker_balls?: number | null;
  bowler_name?: string | null;
  bowler_overs?: number | null;
  bowler_runs?: number | null;
  bowler_wickets?: number | null;
  commentary?: string | null;
  is_reverted?: boolean;
  created_at?: string;
}

export interface PredictionHistoryPoint {
  id?: string;
  match_id?: string;
  score_update_id?: string | null;
  innings_number?: number;
  over_label?: string;
  overs?: string;
  phase?: string;
  total_runs?: number;
  wickets?: number;
  pbks_win_prob: number;
  opponent_win_prob: number;
  delta_pbks_prob?: number;
  momentum?: string;
  key_factors?: Array<{ factor: string; impact?: string | number; detail?: string }>;
  model_version?: string;
  created_at?: string;
}

export interface DeepAnalysisMeta {
  available: boolean;
  fallback: boolean;
  locked?: boolean;
  model?: string;
  error?: string | null;
  mode?: 'pre_match' | 'live' | string;
  generated_at?: string;
}

export interface DeepPreMatchAiAnalysis {
  executive_verdict?: string;
  win_probability_rationale?: string;
  batting_battle?: string;
  bowling_battle?: string;
  phase_breakdown?: {
    powerplay?: string;
    middle_overs?: string;
    death_overs?: string;
  };
  pitch_and_toss_impact?: string;
  key_player_matchups?: Array<{
    pbks_player: string;
    opponent_player: string;
    phase?: string;
    edge?: string;
    analysis: string;
  }>;
  pbks_winning_blueprint?: string[];
  opponent_threats?: string[];
  pbks_risks?: string[];
  recommended_xi_notes?: string[];
  data_coverage_note?: string;
}

export interface DeepLiveMatchAiAnalysis {
  live_verdict?: string;
  probability_shift_analysis?: string;
  next_over_strategy?: string;
  current_battle_breakdown?: string;
  turning_points?: string[];
  pbks_winning_path?: string[];
  danger_signals?: string[];
  data_coverage_note?: string;
}

export interface MasterTeamPreviewResponse {
  filename: string;
  sheets_analyzed: string[];
  sheet_names: string[];
  team_info?: Record<string, string | null> | null;
  total_players: number;
  players_with_stats: number;
  total_historical_matches: number;
  stat_columns_detected: string[];
  extra_columns_detected: string[];
  role_summary: Record<string, number>;
  players: Array<Record<string, unknown>>;
  stats_records: Array<Record<string, unknown>>;
  match_logs: Array<Record<string, unknown>>;
  historical_matches: Array<Record<string, unknown>>;
  warnings?: string[];
}

export interface TeamFileUploadResult {
  team: CricketTeam;
  team_info?: Record<string, string | null> | null;
  filename: string;
  sheets_analyzed: string[];
  players_imported: number;
  players_updated: number;
  stats_imported: number;
  logs_imported: number;
  logs_skipped_duplicates?: number;
  historical_matches_imported?: number;
  historical_skipped_duplicates?: number;
  match_xi_synced?: boolean;
  stat_columns_detected: string[];
  extra_columns_detected: string[];
  role_summary: Record<string, number>;
  players_preview: Array<{
    full_name: string;
    role: string;
    is_captain?: boolean;
    bowling_type?: string | null;
  }>;
  warnings?: string[];
}

export interface SquadReadiness {
  pbks_count: number;
  pbks_total_squad?: number;
  pbks_with_stats: number;
  opponent_count: number;
  opponent_total_squad?: number;
  opponent_with_stats: number;
}

export interface MatchPredictionOutput {
  id?: string;
  match_id?: string | null;
  prediction_type?: 'pre_match' | 'live' | string;
  can_predict?: boolean;
  analysis_readiness?: string;
  blocking_reason?: string | null;
  pbks_win_prob: number;
  opponent_win_prob: number;
  win_prob_ci_low?: number | null;
  win_prob_ci_high?: number | null;
  phase_advantage?: Record<
    string,
    { pbks?: number | null; opponent?: number | null; edge?: string }
  >;
  model_version: string;
  is_preliminary: boolean;
  confidence_score?: number | null;
  data_coverage_pct?: number | null;
  pbks_players_analyzed?: number;
  opponent_players_analyzed?: number;
  pbks_stats_count?: number;
  opponent_stats_count?: number;
  venue?: string;
  pitch_type?: string;
  opponent_code?: string;
  opponent_name?: string;
  factor_contributions?: Array<{
    factor: string;
    impact_pbks_pct: number;
    explanation?: string;
  }>;
  batting_advantage?: string | { leader?: string; score_diff?: number; summary?: string };
  bowling_advantage?: string | { leader?: string; score_diff?: number; summary?: string };
  key_matchups?: Array<{
    title?: string;
    pbks_player?: string;
    opponent_player?: string;
    edge?: string;
    advantage?: string;
    detail?: string;
  }>;
  major_strengths?: string[];
  potential_weaknesses?: string[];
  important_factors?: string[];
  comparison?: TeamComparisonReport | null;
  ai_analysis?: DeepPreMatchAiAnalysis | null;
  ai_meta?: DeepAnalysisMeta | null;
  validation_metrics?: Record<string, number | string | null> | null;
  inputs_snapshot?: Record<string, unknown>;
  output_payload?: Record<string, unknown>;
  created_at?: string;
}

export interface LivePredictionResult {
  pbks_win_prob: number;
  opponent_win_prob: number;
  delta_pbks_prob?: number;
  momentum?: string;
  match_phase?: string;
  current_run_rate?: number | null;
  required_run_rate?: number | null;
  projected_score?: number | null;
  runs_needed?: number | null;
  balls_remaining?: number | null;
  wickets_in_hand?: number | null;
  batting_resources_pct?: number | null;
  key_factors?: Array<{ factor: string; impact?: string | number; detail?: string }>;
  model_version?: string;
}

export interface CricketMatch {
  id: string;
  name: string;
  pbks_team_id?: string;
  pbks_code?: string;
  pbks_name?: string;
  opponent_team_id?: string;
  opponent_code?: string;
  opponent_name?: string;
  pbks_squad_id?: string | null;
  opponent_squad_id?: string | null;
  venue?: string;
  pitch_type?: string;
  weather?: string;
  dew_factor?: boolean;
  match_date?: string;
  format?: 'T20' | 'ODI' | string;
  overs_limit?: number;
  toss_winner_team_id?: string | null;
  toss_decision?: string | null;
  batting_first_team_id?: string | null;
  status: 'scheduled' | 'live' | 'completed' | string;
  current_innings?: number;
  winner_team_id?: string | null;
  result_summary?: string | null;
  is_historical?: boolean;
  innings?: MatchInnings[];
  score_updates?: ScoreUpdateRecord[];
  playing_xis?: Array<{
    player_id: string;
    team_id: string;
    full_name?: string;
    role?: PlayerRole;
    batting_order?: number;
    is_captain?: boolean;
    is_vice_captain?: boolean;
    is_impact_sub?: boolean;
  }>;
  latest_prediction?: LivePredictionResult | MatchPredictionOutput | null;
  latest_probability?: LivePredictionResult | PredictionHistoryPoint | null;
  prediction_history?: PredictionHistoryPoint[];
  probability_history?: PredictionHistoryPoint[];
  squad_readiness?: SquadReadiness | null;
  deep_analysis?: DeepLiveMatchAiAnalysis | DeepPreMatchAiAnalysis | null;
  deep_ai_meta?: DeepAnalysisMeta | null;
  created_at?: string;
  updated_at?: string;
}

export interface MatchAnalyticsData {
  run_progression?: Array<{
    innings?: number;
    batting_team_code?: string;
    over_label?: string;
    overs?: string;
    over?: number;
    runs?: number;
    pbks_runs?: number | null;
    opponent_runs?: number | null;
    wickets?: number;
  }>;
  worm_comparison?: Array<{
    innings?: number;
    batting_team_code?: string;
    over_label?: string;
    overs?: string;
    over?: number;
    runs?: number;
    pbks_runs?: number | null;
    opponent_runs?: number | null;
    wickets?: number;
  }>;
  over_by_over?: Array<{
    innings?: number;
    batting_team_code?: string;
    over_label?: string;
    over: number;
    runs: number;
    wickets: number;
    economy?: number;
    cumulative_runs?: number;
  }>;
  innings_over_coverage?: Array<{
    innings: number;
    batting_team_code?: string;
    tracked_overs: number;
    summary_only: boolean;
    summary_only_updates: number;
    total_runs: number;
    total_wickets: number;
    overs_display: string;
  }>;
  rr_vs_rrr?: Array<{
    innings?: number;
    batting_team_code?: string;
    over_label?: string;
    overs?: string;
    crr: number | null;
    rrr: number | null;
  }>;
  partnerships?: Array<{
    wicket_number?: number;
    label: string;
    runs: number;
    balls?: number;
  }>;
  boundary_dot_summary?: {
    fours?: number;
    sixes?: number;
    dots?: number;
    singles_or_rotation?: number;
    rotation_runs_balls?: number;
    extras?: number;
    boundary_pct?: number;
  };
  boundary_dot_by_innings?: Record<
    string,
    {
      fours?: number;
      sixes?: number;
      dots?: number;
      singles_or_rotation?: number;
      rotation_runs_balls?: number;
      extras?: number;
      boundary_pct?: number;
    }
  >;
  wicket_distribution?: Array<{
    phase: string;
    wickets: number;
  }>;
  wicket_distribution_by_innings?: Record<
    string,
    Array<{
      phase: string;
      wickets: number;
    }>
  >;
  bowling_by_over?: Array<{
    innings?: number;
    batting_team_code?: string;
    over_label?: string;
    over: number;
    bowler?: string;
    runs: number;
    wickets: number;
    economy: number;
  }>;
  win_prob_timeline?: PredictionHistoryPoint[];
  critical_events?: Array<{
    over_label?: string;
    type?: string;
    description: string;
    delta_prob?: number;
  }>;
  tactical_intelligence?: {
    recommended_next_bowler?: string | null;
    batter_under_pressure?: string | null;
    ahead_of_rrr?: boolean | null;
    most_expensive_overs?: Array<{ over: number; over_label?: string; runs: number; bowler?: string }>;
    runs_needed_summary?: string | null;
    top_match_impact_player?:
      | string
      | { name?: string; role?: string; summary?: string }
      | null;
    observations?: string[];
  };
}

export interface CricketReport {
  id: string;
  report_type:
    | 'player_performance'
    | 'squad_analysis'
    | 'opponent_comparison'
    | 'match_prediction'
    | 'match_summary'
    | 'win_probability'
    | string;
  title: string;
  entity_id?: string | null;
  summary?: string | null;
  payload?: Record<string, unknown>;
  created_at?: string;
}

export interface DataImportRecord {
  id: string;
  import_type: string;
  team_id?: string | null;
  team_code?: string | null;
  original_filename: string;
  sheet_name?: string | null;
  rows_processed: number;
  rows_inserted: number;
  rows_updated: number;
  warnings?: string[];
  imported_at: string;
}

export interface ExcelPreviewResponse {
  temp_file_path?: string;
  file_token?: string;
  original_filename?: string;
  sheet_name: string;
  sheets?: string[];
  detected_mapping?: Record<string, string | null>;
  available_columns?: string[];
  total_rows: number;
  mode?: 'aggregate' | 'match_logs' | string;
  players?: Array<Record<string, unknown>>;
  records?: Array<Record<string, unknown>>;
  rows?: Array<Record<string, unknown>>;
  duplicates?: Array<unknown>;
  warnings?: string[];
}

export interface CricketSettings {
  theme_default?: 'dark' | 'light';
  logo_url?: string | null;
  logo_filename?: string | null;
  custom_logo_filename?: string | null;
  primary_team_name?: string;
  primary_team_code?: string;
  primary_team_short_name?: string;
  default_venue?: string;
  default_format?: 'T20' | 'ODI';
  is_default_team?: boolean;
  restore_default_team?: boolean;
  ai_mode?: AiMode;
  [key: string]: unknown;
}

export interface CredentialsStatus {
  ai_mode?: AiMode;
  gemini_api_key_configured?: boolean;
  gemini_api_key_masked?: string | null;
  gemini_model?: string;
  gemini_fallback_models?: string[] | string;
  db_host?: string;
  db_port?: number;
  db_name?: string;
  db_user?: string;
  db_password_configured?: boolean;
  python_host?: string;
  python_port?: number;
  max_file_size_mb?: number;
  env_file_exists?: boolean;
}

export interface CredentialsUpdatePayload {
  ai_mode?: AiMode;
  gemini_api_key?: string;
  clear_gemini_api_key?: boolean;
  gemini_model?: string;
  gemini_fallback_models?: string;
  db_host?: string;
  db_port?: number | string;
  db_name?: string;
  db_user?: string;
  db_password?: string;
  python_host?: string;
  python_port?: number | string;
  max_file_size_mb?: number | string;
}

export interface GeminiTestResult {
  ok: boolean;
  model_tested?: string;
  latency_ms?: number;
  available_flash_models?: string[];
  error?: string;
}

export interface DbTestResult {
  ok: boolean;
  database?: string;
  schema_exists?: boolean;
  server_version?: string | null;
  error?: string;
}

export interface CricketDashboardData {
  primary_team?: CricketTeam | null;
  squad_summary?: {
    total_players: number;
    available_players: number;
    injured_players: number;
    doubtful_players: number;
    unavailable_players: number;
    players_with_stats: number;
    stat_coverage_pct: number;
    role_counts: Record<string, number>;
  };
  saved_squads_count?: number;
  top_players?: CricketPlayer[];
  active_match?: CricketMatch | null;
  latest_match?: CricketMatch | null;
  recent_matches?: CricketMatch[];
  recent_imports?: DataImportRecord[];
  latest_prediction?: MatchPredictionOutput | null;
  win_prob_trend?: PredictionHistoryPoint[];
}

export interface GlobalSearchResult {
  players?: Array<{ id: string; full_name: string; role: string; team_code?: string }>;
  teams?: Array<{ id: string; code: string; name: string }>;
  matches?: Array<{ id: string; name: string; status: string; venue?: string }>;
  squads?: Array<{ id: string; name: string; balance_score?: number | null }>;
}

export interface CricketAiMessage {
  id?: string;
  role: 'user' | 'assistant';
  content: string;
  model?: string;
  fallback?: boolean;
  grounded_facts?: Record<string, unknown> | Array<unknown> | null;
  created_at?: string;
}

export interface DbTableCount {
  table_name: string;
  category: 'cricket' | 'bi';
  row_count: number;
}

export interface DbSummaryResponse {
  connection: {
    host: string;
    port: number;
    database: string;
    user: string;
    schema: string;
    pg_version: string | null;
    data_directory: string | null;
    pgadmin_path: string;
    upload_dir: string;
    temp_dir: string;
    disk_files_count: number;
  };
  table_count: number;
  total_rows: number;
  user_data_rows: number;
  tables: DbTableCount[];
  truncate_sql: string;
}

export interface ResetSystemResponse {
  reset: boolean;
  mode: 'full' | 'keep_pbks';
  files_removed: number;
  teams_reseeded: number;
  message: string;
}
