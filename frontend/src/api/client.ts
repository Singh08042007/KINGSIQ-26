import type {
  AiAskResponse,
  AiExplainChartResponse,
  AiMessage,
  AiSummaryResponse,
  AutomatedInsight,
  ChartConfigForReport,
  ChartQueryRequest,
  ChartQueryResponse,
  CreateSessionResponse,
  HealthResponse,
  SavedReport,
  SessionRecord,
  SessionsListResponse,
  SessionStatusResponse,
  UploadWorkbookResponse,
  WorkbookPreviewResponse,
} from '../types/api';

const API_BASE = '/api';

export class ApiError extends Error {
  status: number;
  details?: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (init?.body && !(init.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        ...headers,
        ...(init?.headers as Record<string, string> | undefined),
      },
    });
  } catch (err) {
    throw new ApiError(
      err instanceof Error ? `Network error: ${err.message}` : 'Unable to reach KINGSIQ API server',
      0,
    );
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const message =
      (typeof data === 'object' && data && ('error' in data || 'message' in data)
        ? String((data as { error?: unknown; message?: unknown }).error ?? (data as { message?: unknown }).message)
        : null) || `Request failed with status ${res.status}`;
    throw new ApiError(message, res.status, data);
  }

  return data as T;
}

export const api = {
  getHealth: () => request<HealthResponse>('/health'),

  uploadWorkbook: (file: File, onProgress?: (pct: number) => void) =>
    new Promise<UploadWorkbookResponse>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const formData = new FormData();
      formData.append('file', file);

      xhr.open('POST', `${API_BASE}/workbooks/upload`);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onProgress) {
          onProgress(Math.round((e.loaded / e.total) * 100));
        }
      };

      xhr.onload = () => {
        let parsed: unknown = null;
        try {
          parsed = JSON.parse(xhr.responseText);
        } catch {
          parsed = xhr.responseText;
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parsed as UploadWorkbookResponse);
        } else {
          const msg =
            parsed && typeof parsed === 'object' && 'error' in parsed
              ? String((parsed as { error: unknown }).error)
              : parsed && typeof parsed === 'object' && 'message' in parsed
                ? String((parsed as { message: unknown }).message)
                : `Upload failed (${xhr.status})`;
          reject(new ApiError(msg, xhr.status, parsed));
        }
      };

      xhr.onerror = () => {
        reject(new ApiError('Network error during file upload. Ensure the backend server is running.', 0));
      };

      xhr.send(formData);
    }),

  previewWorkbook: (
    workbookId: string,
    payload: { sheet_name: string; header_row?: number | null; limit?: number },
  ) =>
    request<WorkbookPreviewResponse>(`/workbooks/${encodeURIComponent(workbookId)}/preview`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createSession: (payload: { workbook_id: string; sheet_name: string; header_row?: number | null }) =>
    request<CreateSessionResponse>('/sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listSessions: () => request<SessionsListResponse>('/sessions'),

  getSession: (sessionId: string) =>
    request<SessionRecord>(`/sessions/${encodeURIComponent(sessionId)}`),

  getSessionStatus: (sessionId: string) =>
    request<SessionStatusResponse>(`/sessions/${encodeURIComponent(sessionId)}/status`),

  deleteSession: (sessionId: string) =>
    request<{ deleted?: boolean }>(`/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    }),

  queryChart: (sessionId: string, payload: ChartQueryRequest) => {
    const backendPayload = {
      ...payload,
      filters: payload.filters?.map((f) => ({
        column: f.column,
        op: f.operator,
        value: f.value,
      })),
    };
    return request<ChartQueryResponse>(`/sessions/${encodeURIComponent(sessionId)}/charts/query`, {
      method: 'POST',
      body: JSON.stringify(backendPayload),
    });
  },

  getAiSummary: (sessionId: string, force = false) =>
    request<AiSummaryResponse>(`/sessions/${encodeURIComponent(sessionId)}/ai/summary`, {
      method: 'POST',
      body: JSON.stringify({ force }),
    }),

  explainChart: (
    sessionId: string,
    payload: { chart_config: ChartQueryRequest & { title?: string }; chart_data_sample: unknown },
  ) =>
    request<AiExplainChartResponse>(`/sessions/${encodeURIComponent(sessionId)}/ai/explain-chart`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  askAi: (sessionId: string, question: string) =>
    request<AiAskResponse>(`/sessions/${encodeURIComponent(sessionId)}/ai/ask`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    }),

  getAiHistory: (sessionId: string) =>
    request<{ messages: AiMessage[] }>(`/sessions/${encodeURIComponent(sessionId)}/ai/history`),

  createReport: (
    sessionId: string,
    payload: {
      title: string;
      executive_summary?: string;
      selected_charts: ChartConfigForReport[];
      included_insights: AutomatedInsight[];
    },
  ) =>
    request<SavedReport | { report: SavedReport }>(`/sessions/${encodeURIComponent(sessionId)}/reports`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listSessionReports: (sessionId: string) =>
    request<{ reports: SavedReport[] } | SavedReport[]>(
      `/sessions/${encodeURIComponent(sessionId)}/reports`,
    ),

  listAllReports: () => request<{ reports: SavedReport[] } | SavedReport[]>('/reports'),

  getReportExportUrl: (reportId: string, format: 'json' | 'md' | 'html' | 'csv') =>
    `${API_BASE}/reports/${encodeURIComponent(reportId)}/export?format=${format}`,
};
