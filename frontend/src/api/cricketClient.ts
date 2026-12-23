import { ApiError } from './client';
import {
  normalizeDashboard,
  normalizeMatch,
  normalizePlayerEvaluation,
  normalizeSquadIntelligence,
  normalizeTeamComparison,
} from '../utils/cricketAdapters';
import type {
  CredentialsStatus,
  CredentialsUpdatePayload,
  CricketAiMessage,
  CricketDashboardData,
  CricketMatch,
  CricketPlayer,
  CricketReport,
  CricketSettings,
  CricketTeam,
  DataImportRecord,
  DbSummaryResponse,
  DbTestResult,
  DeepAnalysisMeta,
  DeepLiveMatchAiAnalysis,
  DeepPreMatchAiAnalysis,
  ExcelPreviewResponse,
  GeminiTestResult,
  GlobalSearchResult,
  LivePredictionResult,
  MasterTeamPreviewResponse,
  MatchAnalyticsData,
  MatchPredictionOutput,
  PlayerMatchLog,
  PlayerStatsRecord,
  PredictionHistoryPoint,
  ResetSystemResponse,
  SquadCombination,
  SquadIntelligence,
  SquadReadiness,
  TeamComparisonReport,
  TeamFileUploadResult,
} from '../types/cricket';

const BASE = '/api/cricket';

async function cricketRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (init?.body && !(init.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: {
        ...headers,
        ...(init?.headers as Record<string, string> | undefined),
      },
    });
  } catch (err) {
    throw new ApiError(
      err instanceof Error ? `Network error: ${err.message}` : 'Unable to reach KINGSIQ API',
      0,
    );
  }

  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const message =
      (typeof data === 'object' && data && ('error' in data || 'message' in data)
        ? String(
            (data as { error?: unknown; message?: unknown }).error ??
              (data as { message?: unknown }).message,
          )
        : null) || `Request failed (${res.status})`;
    throw new ApiError(message, res.status, data);
  }
  return data as T;
}

export const cricketApi = {
  // Dashboard & Global Search
  getDashboard: () =>
    cricketRequest<CricketDashboardData>('/dashboard').then((d) => normalizeDashboard(d)),
  search: (q: string) =>
    cricketRequest<GlobalSearchResult>(`/search?q=${encodeURIComponent(q)}`),

  // Teams
  listTeams: () =>
    cricketRequest<{ teams: CricketTeam[] } | CricketTeam[]>('/teams').then((r) =>
      Array.isArray(r) ? r : r.teams || [],
    ),
  getTeam: (id: string) =>
    cricketRequest<{ team: CricketTeam } | CricketTeam>(`/teams/${encodeURIComponent(id)}`).then(
      (r) => ('team' in r ? r.team : r),
    ),
  createTeam: (payload: Partial<CricketTeam>) =>
    cricketRequest<{ team?: CricketTeam } & CricketTeam>('/teams', {
      method: 'POST',
      body: JSON.stringify(payload),
    }).then((r) => (r.team ? r.team : r)),
  updateTeam: (id: string, payload: Partial<CricketTeam>) =>
    cricketRequest<{ team?: CricketTeam } & CricketTeam>(`/teams/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }).then((r) => (r.team ? r.team : r)),

  // Players
  listPlayers: (params?: {
    team_id?: string;
    role?: string;
    availability?: string;
    search?: string;
    include_eval?: boolean;
  }) => {
    const qs = new URLSearchParams();
    if (params?.team_id) qs.set('team_id', params.team_id);
    if (params?.role && params.role !== 'All') qs.set('role', params.role);
    if (params?.availability && params.availability !== 'All')
      qs.set('availability', params.availability);
    if (params?.search) qs.set('search', params.search);
    if (params?.include_eval !== undefined) qs.set('include_eval', String(params.include_eval));
    const q = qs.toString();
    return cricketRequest<{ players: CricketPlayer[] } | CricketPlayer[]>(
      `/players${q ? `?${q}` : ''}`,
    ).then((r) => {
      const list = Array.isArray(r) ? r : r.players || [];
      return list.map((p) => ({
        ...p,
        evaluation: p.evaluation ? normalizePlayerEvaluation(p.evaluation) : null,
      }));
    });
  },

  getPlayer: (id: string) =>
    cricketRequest<
      {
        player?: CricketPlayer;
        stats_records?: PlayerStatsRecord[];
        match_logs?: PlayerMatchLog[];
        evaluation?: CricketPlayer['evaluation'];
      } & CricketPlayer
    >(`/players/${encodeURIComponent(id)}`).then((r) => {
      const base = r.player ? { ...r.player } : r;
      const rawEval = r.evaluation ?? base.evaluation ?? null;
      return {
        ...base,
        stats: r.stats_records ?? base.stats ?? [],
        match_logs: r.match_logs ?? base.match_logs ?? [],
        evaluation: rawEval ? normalizePlayerEvaluation(rawEval) : null,
      };
    }),

  createPlayer: (payload: Partial<CricketPlayer>) =>
    cricketRequest<{ player?: CricketPlayer } & CricketPlayer>('/players', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updatePlayer: (id: string, payload: Partial<CricketPlayer>) =>
    cricketRequest<{ player?: CricketPlayer } & CricketPlayer>(
      `/players/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    ),

  deletePlayer: (id: string) =>
    cricketRequest<{ deleted?: boolean }>(`/players/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  upsertPlayerStats: (id: string, payload: Partial<PlayerStatsRecord>) =>
    cricketRequest<{ stats: PlayerStatsRecord }>(`/players/${encodeURIComponent(id)}/stats`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  addPlayerLog: (id: string, payload: Partial<PlayerMatchLog>) =>
    cricketRequest<{ log: PlayerMatchLog }>(`/players/${encodeURIComponent(id)}/logs`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deletePlayerLog: (id: string, logId: string) =>
    cricketRequest<{ deleted?: boolean }>(
      `/players/${encodeURIComponent(id)}/logs/${encodeURIComponent(logId)}`,
      { method: 'DELETE' },
    ),

  comparePlayers: (playerIds: string[]) =>
    cricketRequest<{
      players: Array<
        CricketPlayer & {
          player?: CricketPlayer;
          stats_records?: PlayerStatsRecord[];
          evaluation?: unknown;
        }
      >;
      comparison?: Record<string, unknown>;
    }>('/players/compare', { method: 'POST', body: JSON.stringify({ player_ids: playerIds }) }).then(
      (r) => ({
        ...r,
        players: (r.players || []).map((item) => {
          const base = item.player ? item.player : item;
          return {
            ...base,
            stats: item.stats_records ?? base.stats ?? [],
            evaluation: item.evaluation
              ? normalizePlayerEvaluation(item.evaluation)
              : base.evaluation
                ? normalizePlayerEvaluation(base.evaluation)
                : null,
          };
        }),
      }),
    ),

  // Excel Imports & Templates
  previewSquadImport: (
    file: File,
    opts?: { sheet_name?: string; column_mapping?: Record<string, string>; team_id?: string },
  ) => {
    const fd = new FormData();
    fd.append('file', file);
    if (opts?.sheet_name) fd.append('sheet_name', opts.sheet_name);
    if (opts?.team_id) fd.append('team_id', opts.team_id);
    if (opts?.column_mapping) fd.append('column_mapping', JSON.stringify(opts.column_mapping));
    return cricketRequest<ExcelPreviewResponse>('/imports/squad/preview', {
      method: 'POST',
      body: fd,
    });
  },

  commitSquadImport: (payload: {
    file?: File;
    file_token?: string;
    temp_file_path?: string;
    original_filename?: string;
    team_id: string;
    sheet_name?: string;
    column_mapping?: Record<string, string>;
    players?: Array<Record<string, unknown>>;
  }) => {
    if (payload.file) {
      const fd = new FormData();
      fd.append('file', payload.file);
      fd.append('team_id', payload.team_id);
      if (payload.sheet_name) fd.append('sheet_name', payload.sheet_name);
      if (payload.column_mapping)
        fd.append('column_mapping', JSON.stringify(payload.column_mapping));
      return cricketRequest<{
        rows_processed: number;
        rows_inserted: number;
        rows_updated: number;
        warnings?: string[];
      }>('/imports/squad/commit', { method: 'POST', body: fd });
    }
    return cricketRequest<{
      rows_processed: number;
      rows_inserted: number;
      rows_updated: number;
      warnings?: string[];
    }>('/imports/squad/commit', { method: 'POST', body: JSON.stringify(payload) });
  },

  previewStatsImport: (
    file: File,
    opts?: {
      sheet_name?: string;
      season?: string;
      format?: string;
      mode?: string;
      column_mapping?: Record<string, string>;
    },
  ) => {
    const fd = new FormData();
    fd.append('file', file);
    if (opts?.sheet_name) fd.append('sheet_name', opts.sheet_name);
    if (opts?.season) fd.append('season', opts.season);
    if (opts?.format) fd.append('format', opts.format);
    if (opts?.mode) fd.append('mode', opts.mode);
    if (opts?.column_mapping) fd.append('column_mapping', JSON.stringify(opts.column_mapping));
    return cricketRequest<ExcelPreviewResponse>('/imports/stats/preview', {
      method: 'POST',
      body: fd,
    });
  },

  commitStatsImport: (payload: {
    file?: File;
    file_token?: string;
    temp_file_path?: string;
    original_filename?: string;
    team_id?: string;
    sheet_name?: string;
    season?: string;
    format?: string;
    source?: string;
    mode?: string;
    create_missing?: boolean;
    column_mapping?: Record<string, string>;
  }) => {
    if (payload.file) {
      const fd = new FormData();
      fd.append('file', payload.file);
      if (payload.team_id) fd.append('team_id', payload.team_id);
      if (payload.sheet_name) fd.append('sheet_name', payload.sheet_name);
      if (payload.season) fd.append('season', payload.season);
      if (payload.format) fd.append('format', payload.format);
      if (payload.source) fd.append('source', payload.source);
      if (payload.mode) fd.append('mode', payload.mode);
      if (payload.create_missing !== undefined)
        fd.append('create_missing', String(payload.create_missing));
      if (payload.column_mapping)
        fd.append('column_mapping', JSON.stringify(payload.column_mapping));
      return cricketRequest<{
        rows_processed: number;
        rows_inserted: number;
        rows_updated: number;
        unmatched?: string[];
        warnings?: string[];
      }>('/imports/stats/commit', { method: 'POST', body: fd });
    }
    return cricketRequest<{
      rows_processed: number;
      rows_inserted: number;
      rows_updated: number;
      unmatched?: string[];
      warnings?: string[];
    }>('/imports/stats/commit', { method: 'POST', body: JSON.stringify(payload) });
  },

  importHistoricalMatches: (file: File, sheetName?: string) => {
    const fd = new FormData();
    fd.append('file', file);
    if (sheetName) fd.append('sheet_name', sheetName);
    return cricketRequest<{
      rows_processed: number;
      rows_inserted: number;
      warnings?: string[];
    }>('/imports/historical-matches', { method: 'POST', body: fd });
  },

  previewMasterTeamImport: (
    file: File,
    opts?: { sheet_name?: string; season?: string; format?: string },
  ) => {
    const fd = new FormData();
    fd.append('file', file);
    if (opts?.sheet_name) fd.append('sheet_name', opts.sheet_name);
    if (opts?.season) fd.append('season', opts.season);
    if (opts?.format) fd.append('format', opts.format);
    return cricketRequest<MasterTeamPreviewResponse>('/imports/master-team/preview', {
      method: 'POST',
      body: fd,
    });
  },

  uploadTeamFile: (payload: {
    file: File;
    team_id?: string;
    team_name?: string;
    team_code?: string;
    match_id?: string;
    sheet_name?: string;
    season?: string;
    format?: string;
  }) => {
    const fd = new FormData();
    fd.append('file', payload.file);
    if (payload.team_id) fd.append('team_id', payload.team_id);
    if (payload.team_name) fd.append('team_name', payload.team_name);
    if (payload.team_code) fd.append('team_code', payload.team_code);
    if (payload.match_id) fd.append('match_id', payload.match_id);
    if (payload.sheet_name) fd.append('sheet_name', payload.sheet_name);
    if (payload.season) fd.append('season', payload.season);
    if (payload.format) fd.append('format', payload.format);
    return cricketRequest<TeamFileUploadResult>('/imports/team-file', {
      method: 'POST',
      body: fd,
    });
  },

  syncExistingWorkbook: () =>
    cricketRequest<{ synced?: boolean; rows_inserted?: number; rows_updated?: number }>(
      '/imports/sync-existing-workbook',
      { method: 'POST' },
    ),

  getImportHistory: () =>
    cricketRequest<{ imports: DataImportRecord[] } | DataImportRecord[]>('/imports/history').then(
      (r) => (Array.isArray(r) ? r : r.imports || []),
    ),

  getTemplateUrl: (
    type: 'master_team' | 'squad' | 'player_stats' | 'match_logs' | 'historical_matches',
  ) => `${BASE}/templates/${type}`,

  // Squad Builder
  evaluateSquad: (payload: {
    team_id?: string;
    player_ids: string[];
    impact_player_ids?: string[];
    captain_id?: string | null;
    vice_captain_id?: string | null;
  }) =>
    cricketRequest<SquadIntelligence>('/squads/evaluate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }).then((r) => normalizeSquadIntelligence(r)),

  listSquads: (teamId?: string) => {
    const qs = teamId ? `?team_id=${encodeURIComponent(teamId)}` : '';
    return cricketRequest<{ squads: SquadCombination[] } | SquadCombination[]>(
      `/squads${qs}`,
    ).then((r) => (Array.isArray(r) ? r : r.squads || []));
  },

  createSquad: (payload: Partial<SquadCombination>) =>
    cricketRequest<{ squad?: SquadCombination } & SquadCombination>('/squads', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateSquad: (id: string, payload: Partial<SquadCombination>) =>
    cricketRequest<{ squad?: SquadCombination } & SquadCombination>(
      `/squads/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
    ),

  deleteSquad: (id: string) =>
    cricketRequest<{ deleted?: boolean }>(`/squads/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Opponent Comparison
  compareTeams: (payload: {
    pbks_player_ids?: string[];
    pbks_squad_id?: string;
    opponent_team_id: string;
    opponent_player_ids?: string[];
    opponent_squad_id?: string;
  }) =>
    cricketRequest<TeamComparisonReport>('/compare', {
      method: 'POST',
      body: JSON.stringify(payload),
    }).then((r) => normalizeTeamComparison(r)),

  // Match Predictions
  runPreMatchPrediction: (payload: {
    match_id?: string;
    pbks_squad_id?: string;
    pbks_player_ids?: string[];
    opponent_team_id: string;
    opponent_squad_id?: string;
    opponent_player_ids?: string[];
    venue?: string;
    pitch_type?: string;
    weather?: string;
    dew_factor?: boolean;
    toss_winner_team_id?: string | null;
    toss_decision?: string | null;
    format?: string;
    include_ai?: boolean;
  }) =>
    cricketRequest<{ prediction?: MatchPredictionOutput } & MatchPredictionOutput>(
      '/predictions/pre-match',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ).then((r) => (r.prediction ? r.prediction : r)),

  deletePrediction: (id: string) =>
    cricketRequest<{ deleted?: boolean }>(`/predictions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  listPredictions: () =>
    cricketRequest<{ predictions: MatchPredictionOutput[] } | MatchPredictionOutput[]>(
      '/predictions',
    ).then((r) => (Array.isArray(r) ? r : r.predictions || [])),

  // Live Match Centre
  listMatches: () =>
    cricketRequest<{ matches: CricketMatch[] } | CricketMatch[]>('/matches').then((r) =>
      Array.isArray(r) ? r : r.matches || [],
    ),

  getMatch: (id: string) =>
    cricketRequest<Record<string, unknown>>(`/matches/${encodeURIComponent(id)}`).then((r) =>
      normalizeMatch(r),
    ),

  createMatch: (payload: Record<string, unknown>) =>
    cricketRequest<{ match?: CricketMatch } & CricketMatch>('/matches', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateMatch: (id: string, payload: Record<string, unknown>) =>
    cricketRequest<{ match?: CricketMatch } & CricketMatch>(
      `/matches/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
    ),

  deleteMatch: (id: string) =>
    cricketRequest<{ deleted?: boolean }>(`/matches/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  startMatch: (id: string) =>
    cricketRequest<CricketMatch>(`/matches/${encodeURIComponent(id)}/start`, { method: 'POST' }),

  submitScoreUpdate: (id: string, payload: Record<string, unknown>) =>
    cricketRequest<Record<string, unknown>>(
      `/matches/${encodeURIComponent(id)}/score-update`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ).then((r) => normalizeMatch(r)),

  editScoreUpdate: (id: string, updateId: string, payload: Record<string, unknown>) =>
    cricketRequest<Record<string, unknown>>(
      `/matches/${encodeURIComponent(id)}/score-updates/${encodeURIComponent(updateId)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
    ).then((r) => normalizeMatch(r)),

  undoScoreUpdate: (id: string) =>
    cricketRequest<Record<string, unknown>>(
      `/matches/${encodeURIComponent(id)}/undo`,
      { method: 'POST' },
    ).then((r) => normalizeMatch(r)),

  resetInnings: (id: string, inningsNumber: number) =>
    cricketRequest<Record<string, unknown>>(
      `/matches/${encodeURIComponent(id)}/reset-innings`,
      {
        method: 'POST',
        body: JSON.stringify({ innings_number: inningsNumber, confirm: true }),
      },
    ).then((r) => normalizeMatch(r)),

  switchInnings: (id: string, payload?: { innings_number?: 1 | 2; target?: number }) =>
    cricketRequest<Record<string, unknown>>(
      `/matches/${encodeURIComponent(id)}/switch-innings`,
      { method: 'POST', body: JSON.stringify(payload || {}) },
    ).then((r) => normalizeMatch(r)),

  completeMatch: (id: string, payload?: { winner_team_id?: string | null; result_summary?: string }) =>
    cricketRequest<Record<string, unknown>>(`/matches/${encodeURIComponent(id)}/complete`, {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }).then((r) => normalizeMatch(r)),

  getMatchAnalytics: (id: string) =>
    cricketRequest<{ analytics?: MatchAnalyticsData } & MatchAnalyticsData>(
      `/matches/${encodeURIComponent(id)}/analytics`,
    ).then((r) => (r.analytics ? r.analytics : r)),

  getProbabilityHistory: (id: string) =>
    cricketRequest<{ history: PredictionHistoryPoint[] } | PredictionHistoryPoint[]>(
      `/matches/${encodeURIComponent(id)}/probability-history`,
    ).then((r) => (Array.isArray(r) ? r : r.history || [])),

  syncMatchSquads: (id: string) =>
    cricketRequest<Record<string, unknown>>(
      `/matches/${encodeURIComponent(id)}/sync-squads`,
      { method: 'POST' },
    ).then((r) => normalizeMatch(r)),

  runMatchDeepAnalysis: (id: string) =>
    cricketRequest<{
      match_id: string;
      deep_analysis: DeepLiveMatchAiAnalysis | DeepPreMatchAiAnalysis;
      ai_meta: DeepAnalysisMeta;
      comparison?: TeamComparisonReport | null;
      analytics?: MatchAnalyticsData | null;
      live_prediction?: LivePredictionResult | null;
      pre_match_prediction?: MatchPredictionOutput | null;
      squad_readiness?: SquadReadiness | null;
    }>(`/matches/${encodeURIComponent(id)}/deep-analysis`, {
      method: 'POST',
    }),

  // Gemini AI Cricket Analyst
  askCricketAi: (payload: { question: string; match_id?: string | null; player_id?: string | null }) =>
    cricketRequest<{
      available?: boolean;
      model?: string;
      answer: string;
      fallback?: boolean;
      error?: string;
      grounded_facts?: Record<string, unknown> | Array<unknown> | null;
    }>('/ai/ask', { method: 'POST', body: JSON.stringify(payload) }),

  explainMatchAi: (matchId: string) =>
    cricketRequest<{ answer?: string; explanation?: string; model?: string; fallback?: boolean }>(
      '/ai/explain-match',
      { method: 'POST', body: JSON.stringify({ match_id: matchId }) },
    ).then((r) => ({ ...r, answer: r.answer ?? r.explanation ?? '' })),

  getCricketAiHistory: () =>
    cricketRequest<{ messages: CricketAiMessage[] } | CricketAiMessage[]>('/ai/history').then(
      (r) => (Array.isArray(r) ? r : r.messages || []),
    ),

  // Reports & Binary Exports
  listReports: () =>
    cricketRequest<{ reports: CricketReport[] } | CricketReport[]>('/reports').then((r) =>
      Array.isArray(r) ? r : r.reports || [],
    ),

  createReport: (payload: {
    report_type: string;
    title: string;
    entity_id?: string | null;
    summary?: string;
    payload?: Record<string, unknown>;
  }) =>
    cricketRequest<{ report?: CricketReport } & CricketReport>('/reports', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteReport: (id: string) =>
    cricketRequest<{ deleted?: boolean }>(`/reports/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getReportExportUrl: (id: string, format: 'pdf' | 'xlsx' | 'csv') =>
    `${BASE}/reports/${encodeURIComponent(id)}/export?format=${format}`,

  // Settings
  getSettings: () =>
    cricketRequest<{ settings?: CricketSettings } & CricketSettings>('/settings').then((r) =>
      r.settings ? r.settings : r,
    ),
  updateSettings: (payload: Partial<CricketSettings>) =>
    cricketRequest<{ settings?: CricketSettings } & CricketSettings>('/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }).then((r) => (r.settings ? r.settings : r)),
  uploadLogo: (file: File) => {
    const fd = new FormData();
    fd.append('logo', file);
    return cricketRequest<{ logo_url: string }>('/settings/logo', {
      method: 'POST',
      body: fd,
    });
  },
  deleteLogo: () =>
    cricketRequest<{ deleted?: boolean }>('/settings/logo', {
      method: 'DELETE',
    }),
  getDbSummary: () => cricketRequest<DbSummaryResponse>('/settings/db-summary'),
  resetSystem: (payload: {
    confirm_text: 'RESET';
    clear_files?: boolean;
    keep_pbks_squad?: boolean;
  }) =>
    cricketRequest<ResetSystemResponse>('/settings/reset-system', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Dynamic Credentials & Environment
  getCredentials: () =>
    cricketRequest<{ credentials?: CredentialsStatus } & CredentialsStatus>(
      '/settings/credentials',
    ).then((r) => (r.credentials ? r.credentials : r)),
  updateCredentials: (payload: CredentialsUpdatePayload) =>
    cricketRequest<{
      ok?: boolean;
      updated?: boolean;
      message?: string;
      credentials?: CredentialsStatus;
    } & CredentialsStatus>('/settings/credentials', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  testGeminiCredentials: (payload?: {
    gemini_api_key?: string;
    gemini_model?: string;
  }) =>
    cricketRequest<GeminiTestResult>('/settings/credentials/test-gemini', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),
  testDbCredentials: (payload?: {
    db_host?: string;
    db_port?: number | string;
    db_name?: string;
    db_user?: string;
    db_password?: string;
  }) =>
    cricketRequest<DbTestResult>('/settings/credentials/test-db', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),
};
