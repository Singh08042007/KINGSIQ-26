'use strict';

const { env } = require('../config/env');

class PythonEngineError extends Error {
  constructor(message, { statusCode = 502, code = 'PYTHON_ENGINE_ERROR', details = null } = {}) {
    super(message);
    this.name = 'PythonEngineError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function buildInternalHeaders(base = {}) {
  const headers = { ...base };
  if (env.INTERNAL_API_SECRET) {
    headers['X-Internal-Secret'] = env.INTERNAL_API_SECRET;
  }
  return headers;
}

async function requestPython(endpoint, { method = 'GET', body = undefined, timeoutMs = 30000 } = {}) {
  const url = `${env.PYTHON_URL}${endpoint}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const options = {
    method,
    headers: buildInternalHeaders({
      Accept: 'application/json',
    }),
    signal: controller.signal,
  };

  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  try {
    const response = await fetch(url, options);
    const contentType = response.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');
    const payload = isJson ? await response.json() : await response.text();

    if (!response.ok) {
      const detailMessage =
        (payload && typeof payload === 'object' && (payload.detail || payload.error || payload.message)) ||
        (typeof payload === 'string' && payload.trim()) ||
        `Python engine returned HTTP ${response.status}`;
      const clientStatus = response.status >= 400 && response.status < 500 ? response.status : 502;
      throw new PythonEngineError(String(detailMessage), {
        statusCode: clientStatus,
        code: 'PYTHON_ENGINE_HTTP_ERROR',
        details: typeof payload === 'object' ? payload : null,
      });
    }

    return payload;
  } catch (err) {
    if (err instanceof PythonEngineError) {
      throw err;
    }
    if (err && err.name === 'AbortError') {
      throw new PythonEngineError(`Python analysis engine timed out after ${Math.round(timeoutMs / 1000)}s.`, {
        statusCode: 504,
        code: 'PYTHON_ENGINE_TIMEOUT',
      });
    }
    throw new PythonEngineError(
      `Python analysis engine is unreachable at ${env.PYTHON_URL}. Ensure the Python service is running.`,
      {
        statusCode: 503,
        code: 'PYTHON_ENGINE_UNAVAILABLE',
        details: { cause: err?.cause?.code || err?.code || err?.message },
      }
    );
  } finally {
    clearTimeout(timer);
  }
}

async function checkHealth() {
  try {
    const data = await requestPython('/health', { method: 'GET', timeoutMs: 4000 });
    return {
      ok: data?.status === 'ok',
      url: env.PYTHON_URL,
      versions: data?.versions || null,
    };
  } catch (err) {
    return {
      ok: false,
      url: env.PYTHON_URL,
      versions: null,
      error: err.message,
    };
  }
}

async function inspectWorkbook(filePath) {
  return requestPython('/workbook/inspect', {
    method: 'POST',
    body: { file_path: filePath },
    timeoutMs: 60000,
  });
}

async function previewWorkbook({ filePath, sheetName, headerRow = null, limit = 100 }) {
  const body = {
    file_path: filePath,
    sheet_name: sheetName,
    limit,
  };
  if (headerRow !== null && headerRow !== undefined) {
    body.header_row = headerRow;
  }
  return requestPython('/workbook/preview', {
    method: 'POST',
    body,
    timeoutMs: 60000,
  });
}

async function runAnalysis({ sessionId, filePath, sheetName, headerRow = null, asyncMode = undefined }) {
  const body = {
    session_id: sessionId,
    file_path: filePath,
    sheet_name: sheetName,
  };
  if (headerRow !== null && headerRow !== undefined) {
    body.header_row = headerRow;
  }
  if (asyncMode !== undefined) {
    body.async_mode = Boolean(asyncMode);
  }
  return requestPython('/analysis/run', {
    method: 'POST',
    body,
    timeoutMs: 180000,
  });
}

async function getJobStatus(jobId) {
  return requestPython(`/analysis/jobs/${encodeURIComponent(jobId)}`, {
    method: 'GET',
    timeoutMs: 15000,
  });
}

async function deleteSessionCache(sessionId) {
  try {
    return await requestPython(`/sessions/${encodeURIComponent(sessionId)}/cache`, {
      method: 'DELETE',
      timeoutMs: 10000,
    });
  } catch (err) {
    // Non-fatal if Python cache is already gone or engine is offline
    return { deleted: false, warning: err.message };
  }
}

async function queryChart(payload) {
  return requestPython('/charts/query', {
    method: 'POST',
    body: payload,
    timeoutMs: 45000,
  });
}

async function queryDataSlice({ sessionId, question, columns = undefined }) {
  const body = {
    session_id: sessionId,
    question,
  };
  if (Array.isArray(columns) && columns.length > 0) {
    body.columns = columns;
  }
  return requestPython('/data/query-slice', {
    method: 'POST',
    body,
    timeoutMs: 30000,
  });
}

async function requestPythonBinary(endpoint, { method = 'GET', body = undefined, timeoutMs = 60000 } = {}) {
  const url = `${env.PYTHON_URL}${endpoint}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const options = {
    method,
    headers: buildInternalHeaders({}),
    signal: controller.signal,
  };

  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  try {
    const response = await fetch(url, options);
    if (!response.ok) {
      const contentType = response.headers.get('content-type') || '';
      const payload = contentType.includes('application/json')
        ? await response.json().catch(() => null)
        : await response.text().catch(() => '');
      const detailMessage =
        (payload && typeof payload === 'object' && (payload.detail || payload.error || payload.message)) ||
        (typeof payload === 'string' && payload.trim()) ||
        `Python engine returned HTTP ${response.status}`;
      const clientStatus = response.status >= 400 && response.status < 500 ? response.status : 502;
      throw new PythonEngineError(String(detailMessage), {
        statusCode: clientStatus,
        code: 'PYTHON_ENGINE_HTTP_ERROR',
      });
    }

    const arrayBuffer = await response.arrayBuffer();
    const contentType = response.headers.get('content-type') || 'application/octet-stream';
    const contentDisposition = response.headers.get('content-disposition') || '';
    const fnMatch = contentDisposition.match(/filename="?([^";]+)"?/i);
    return {
      buffer: Buffer.from(arrayBuffer),
      contentType,
      filename: fnMatch ? fnMatch[1] : null,
    };
  } catch (err) {
    if (err instanceof PythonEngineError) {
      throw err;
    }
    if (err && err.name === 'AbortError') {
      throw new PythonEngineError(`Python analysis engine timed out after ${Math.round(timeoutMs / 1000)}s.`, {
        statusCode: 504,
        code: 'PYTHON_ENGINE_TIMEOUT',
      });
    }
    throw new PythonEngineError(
      `Python analysis engine is unreachable at ${env.PYTHON_URL}. Ensure the Python service is running.`,
      {
        statusCode: 503,
        code: 'PYTHON_ENGINE_UNAVAILABLE',
        details: { cause: err?.cause?.code || err?.code || err?.message },
      }
    );
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Cricket Engine Endpoints ----------

async function parseSquadExcel({ filePath, sheetName = null, columnMapping = null }) {
  const body = { file_path: filePath };
  if (sheetName) body.sheet_name = sheetName;
  if (columnMapping && typeof columnMapping === 'object') body.column_mapping = columnMapping;
  return requestPython('/cricket/excel/parse-squad', {
    method: 'POST',
    body,
    timeoutMs: 60000,
  });
}

async function parseStatsExcel({
  filePath,
  sheetName = null,
  columnMapping = null,
  season = 'Overall',
  formatType = 'T20',
  mode = null,
}) {
  const body = {
    file_path: filePath,
    season: season || 'Overall',
    format_type: formatType || 'T20',
  };
  if (sheetName) body.sheet_name = sheetName;
  if (columnMapping && typeof columnMapping === 'object') body.column_mapping = columnMapping;
  if (mode) body.mode = mode;
  return requestPython('/cricket/excel/parse-stats', {
    method: 'POST',
    body,
    timeoutMs: 60000,
  });
}

async function parseHistoricalMatchesExcel({ filePath, sheetName = null }) {
  const body = { file_path: filePath };
  if (sheetName) body.sheet_name = sheetName;
  return requestPython('/cricket/excel/parse-historical-matches', {
    method: 'POST',
    body,
    timeoutMs: 60000,
  });
}

async function parseTeamWorkbook({ filePath, sheetName = null, season = 'Overall', formatType = 'T20' }) {
  const body = {
    file_path: filePath,
    season: season || 'Overall',
    format: formatType || 'T20',
  };
  if (sheetName) body.sheet_name = sheetName;
  return requestPython('/cricket/excel/parse-team-workbook', {
    method: 'POST',
    body,
    timeoutMs: 60000,
  });
}

async function getCricketTemplate(templateType) {
  return requestPythonBinary(`/cricket/templates/${encodeURIComponent(templateType)}`, {
    method: 'GET',
    timeoutMs: 30000,
  });
}

async function evaluatePlayer({ player, statsRecords = [], matchLogs = [] }) {
  return requestPython('/cricket/player/evaluate', {
    method: 'POST',
    body: {
      player,
      stats_records: statsRecords,
      match_logs: matchLogs,
    },
    timeoutMs: 30000,
  });
}

async function evaluatePlayersBatch(players) {
  return requestPython('/cricket/players/evaluate-batch', {
    method: 'POST',
    body: { players },
    timeoutMs: 45000,
  });
}

async function evaluateSquadIntelligence(payload) {
  return requestPython('/cricket/squad/intelligence', {
    method: 'POST',
    body: payload,
    timeoutMs: 45000,
  });
}

async function compareTeams(payload) {
  return requestPython('/cricket/team/compare', {
    method: 'POST',
    body: payload,
    timeoutMs: 45000,
  });
}

async function predictPreMatch(payload) {
  return requestPython('/cricket/predict/pre-match', {
    method: 'POST',
    body: payload,
    timeoutMs: 60000,
  });
}

async function predictLiveMatch(payload) {
  return requestPython('/cricket/predict/live', {
    method: 'POST',
    body: payload,
    timeoutMs: 30000,
  });
}

async function computeMatchAnalytics(payload) {
  return requestPython('/cricket/match/analytics', {
    method: 'POST',
    body: payload,
    timeoutMs: 45000,
  });
}

async function exportCricketReport(format, { title, report_type, summary = '', payload = {} }) {
  const safeFormat = String(format || 'pdf').toLowerCase();
  return requestPythonBinary(`/cricket/export/${encodeURIComponent(safeFormat)}`, {
    method: 'POST',
    body: {
      report_title: title,
      report_type,
      summary,
      payload,
    },
    timeoutMs: 60000,
  });
}

module.exports = {
  PythonEngineError,
  checkHealth,
  inspectWorkbook,
  previewWorkbook,
  runAnalysis,
  getJobStatus,
  deleteSessionCache,
  queryChart,
  queryDataSlice,
  parseSquadExcel,
  parseStatsExcel,
  parseHistoricalMatchesExcel,
  parseTeamWorkbook,
  getCricketTemplate,
  evaluatePlayer,
  evaluatePlayersBatch,
  evaluateSquadIntelligence,
  compareTeams,
  predictPreMatch,
  predictLiveMatch,
  computeMatchAnalytics,
  exportCricketReport,
};
