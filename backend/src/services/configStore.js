'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  env,
  isValidApiKeyValue,
  parseFallbackModels,
  updateEnvInMemory,
} = require('../config/env');

const AI_LOCKED_CODE = 'AI_MODE_DISABLED';
const AI_LOCKED_MESSAGE =
  'AI features are locked in Without AI mode. Switch to With AI mode in Settings to unlock.';

const ALLOWED_ENV_KEYS = new Set([
  'AI_MODE',
  'GEMINI_API_KEY',
  'GEMINI_MODEL',
  'GEMINI_FALLBACK_MODELS',
  'DB_HOST',
  'DB_PORT',
  'DB_NAME',
  'DB_USER',
  'DB_PASSWORD',
  'PYTHON_HOST',
  'PYTHON_PORT',
  'MAX_FILE_SIZE_MB',
]);

function makeConfigError(message, statusCode = 400, code = 'INVALID_CONFIG') {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function sanitizeEnvValue(value, { key = 'value', maxLength = 512, trim = true } = {}) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    throw makeConfigError(`Environment value for ${key} must be a primitive string or number.`);
  }
  const raw = String(value);
  if (/[\r\n\0]/.test(raw)) {
    throw makeConfigError(
      `Invalid control characters (CR, LF, or NULL) rejected in ${key}.`,
      400,
      'ENV_INJECTION_REJECTED'
    );
  }
  const result = trim ? raw.trim() : raw;
  if (result.length > maxLength) {
    throw makeConfigError(`Environment value for ${key} exceeds maximum length of ${maxLength}.`);
  }
  return result;
}

function formatEnvValue(val) {
  const str = String(val ?? '');
  if (str === '') return '';
  if (/[\s#"'=$]/.test(str)) {
    const escaped = str.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    return `"${escaped}"`;
  }
  return str;
}

function maskSecret(secret) {
  const clean = String(secret || '').trim();
  if (!clean) return null;
  if (clean.length <= 4) return '••••';
  if (clean.length <= 10) {
    return `${clean.slice(0, 2)}••••${clean.slice(-2)}`;
  }
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

function serializeEnvUpdate(existingContent, updates = {}) {
  const normalizedUpdates = {};
  for (const [key, rawValue] of Object.entries(updates)) {
    if (!ALLOWED_ENV_KEYS.has(key)) {
      throw makeConfigError(
        `Updating environment key "${key}" is not allowed.`,
        400,
        'ENV_KEY_NOT_ALLOWED'
      );
    }
    const isPassword = key === 'DB_PASSWORD';
    normalizedUpdates[key] = sanitizeEnvValue(rawValue, {
      key,
      maxLength: key === 'GEMINI_FALLBACK_MODELS' ? 1000 : 512,
      trim: !isPassword,
    });
  }

  const keysToWrite = Object.keys(normalizedUpdates);
  if (keysToWrite.length === 0) return existingContent || '';

  const eol = existingContent && existingContent.includes('\r\n') ? '\r\n' : '\n';
  const lines = existingContent ? existingContent.split(/\r?\n/) : [];
  // Remove single trailing empty element to avoid accumulating blank lines
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }

  const written = new Set();
  const outputLines = [];
  const keyRegex = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/;

  for (const line of lines) {
    const match = line.match(keyRegex);
    if (match && Object.prototype.hasOwnProperty.call(normalizedUpdates, match[1])) {
      const k = match[1];
      if (!written.has(k)) {
        outputLines.push(`${k}=${formatEnvValue(normalizedUpdates[k])}`);
        written.add(k);
      }
      // Drop duplicate entries for updated keys
      continue;
    }
    outputLines.push(line);
  }

  const missingKeys = keysToWrite.filter((k) => !written.has(k));
  if (missingKeys.length > 0) {
    if (outputLines.length > 0 && outputLines[outputLines.length - 1].trim() !== '') {
      outputLines.push('');
    }
    for (const k of missingKeys) {
      outputLines.push(`${k}=${formatEnvValue(normalizedUpdates[k])}`);
    }
  }

  return `${outputLines.join(eol)}${eol}`;
}

function writeEnvUpdates(updates, envPath = env.ENV_PATH) {
  const dir = path.dirname(envPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const existing = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
  const nextContent = serializeEnvUpdate(existing, updates);
  const tmpPath = path.join(dir, `.env.tmp.${process.pid}.${crypto.randomUUID()}`);
  try {
    fs.writeFileSync(tmpPath, nextContent, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, envPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
  return nextContent;
}

function getAiMode() {
  return env.AI_MODE === 'with_ai' ? 'with_ai' : 'without_ai';
}

function isAiLocked() {
  return getAiMode() === 'without_ai';
}

async function setAiMode(mode, { persistEnv = true, persistDb = true, envPath = env.ENV_PATH } = {}) {
  const cleanMode = String(mode || '').trim().toLowerCase();
  if (cleanMode !== 'with_ai' && cleanMode !== 'without_ai') {
    throw makeConfigError('ai_mode must be "with_ai" or "without_ai".');
  }

  if (persistEnv) {
    writeEnvUpdates({ AI_MODE: cleanMode }, envPath);
  }
  updateEnvInMemory({ AI_MODE: cleanMode });

  let dbSynced = false;
  if (persistDb) {
    try {
      // Lazy require to avoid circular dependency with pool.js
      const { query } = require('../db/pool');
      await query(
        `INSERT INTO kingsiq.app_settings (key, value, updated_at)
         VALUES ('ai_mode', $1::jsonb, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [JSON.stringify({ mode: cleanMode })]
      );
      dbSynced = true;
    } catch {
      dbSynced = false;
    }
  }

  return { ai_mode: cleanMode, db_synced: dbSynced };
}

function getMaskedCredentials() {
  const keyValid = isValidApiKeyValue(env.GEMINI_API_KEY);
  return {
    ai_mode: getAiMode(),
    gemini_api_key_configured: keyValid,
    gemini_api_key_masked: keyValid ? maskSecret(env.GEMINI_API_KEY) : null,
    gemini_model: env.GEMINI_MODEL,
    gemini_fallback_models: Array.isArray(env.GEMINI_FALLBACK_MODELS)
      ? [...env.GEMINI_FALLBACK_MODELS]
      : [],
    db_host: env.DB_HOST,
    db_port: env.DB_PORT,
    db_name: env.DB_NAME,
    db_user: env.DB_USER,
    db_password_configured: Boolean(env.DB_PASSWORD && String(env.DB_PASSWORD).length > 0),
    python_host: env.PYTHON_HOST,
    python_port: env.PYTHON_PORT,
    max_file_size_mb: env.MAX_FILE_SIZE_MB,
    env_file_exists: fs.existsSync(env.ENV_PATH),
  };
}

async function applyRuntimeCredentials(payload = {}, { envPath = env.ENV_PATH } = {}) {
  const envUpdates = {};
  let geminiChanged = false;
  let dbChanged = false;
  let aiModeChanged = false;

  if (payload.ai_mode !== undefined) {
    const cleanMode = sanitizeEnvValue(payload.ai_mode, { key: 'ai_mode' }).toLowerCase();
    if (cleanMode !== 'with_ai' && cleanMode !== 'without_ai') {
      throw makeConfigError('ai_mode must be "with_ai" or "without_ai".');
    }
    envUpdates.AI_MODE = cleanMode;
    aiModeChanged = true;
  }

  if (payload.clear_gemini_api_key === true) {
    envUpdates.GEMINI_API_KEY = '';
    geminiChanged = true;
  } else if (typeof payload.gemini_api_key === 'string') {
    const cleanKey = sanitizeEnvValue(payload.gemini_api_key, { key: 'gemini_api_key', maxLength: 512 });
    if (cleanKey.length > 0) {
      envUpdates.GEMINI_API_KEY = cleanKey;
      geminiChanged = true;
    }
  }

  if (payload.gemini_model !== undefined) {
    const cleanModel = sanitizeEnvValue(payload.gemini_model, { key: 'gemini_model', maxLength: 120 }).replace(
      /^models\//,
      ''
    );
    if (!cleanModel) {
      throw makeConfigError('gemini_model cannot be empty.');
    }
    envUpdates.GEMINI_MODEL = cleanModel;
    geminiChanged = true;
  }

  if (payload.gemini_fallback_models !== undefined) {
    const rawList = Array.isArray(payload.gemini_fallback_models)
      ? payload.gemini_fallback_models
      : String(payload.gemini_fallback_models || '').split(',');
    const sanitized = rawList
      .map((item) => sanitizeEnvValue(item, { key: 'gemini_fallback_models', maxLength: 120 }))
      .filter(Boolean);
    envUpdates.GEMINI_FALLBACK_MODELS = parseFallbackModels(sanitized).join(',');
    geminiChanged = true;
  }

  if (payload.db_host !== undefined) {
    const v = sanitizeEnvValue(payload.db_host, { key: 'db_host', maxLength: 255 });
    if (!v) throw makeConfigError('db_host cannot be empty.');
    if (v !== env.DB_HOST) dbChanged = true;
    envUpdates.DB_HOST = v;
  }
  if (payload.db_port !== undefined) {
    const n = Number.parseInt(sanitizeEnvValue(payload.db_port, { key: 'db_port', maxLength: 10 }), 10);
    if (!Number.isFinite(n) || n < 1 || n > 65535) {
      throw makeConfigError('db_port must be an integer between 1 and 65535.');
    }
    if (n !== env.DB_PORT) dbChanged = true;
    envUpdates.DB_PORT = String(n);
  }
  if (payload.db_name !== undefined) {
    const v = sanitizeEnvValue(payload.db_name, { key: 'db_name', maxLength: 128 });
    if (!v) throw makeConfigError('db_name cannot be empty.');
    if (v !== env.DB_NAME) dbChanged = true;
    envUpdates.DB_NAME = v;
  }
  if (payload.db_user !== undefined) {
    const v = sanitizeEnvValue(payload.db_user, { key: 'db_user', maxLength: 128 });
    if (!v) throw makeConfigError('db_user cannot be empty.');
    if (v !== env.DB_USER) dbChanged = true;
    envUpdates.DB_USER = v;
  }
  if (payload.db_password !== undefined && payload.db_password !== null) {
    const v = sanitizeEnvValue(payload.db_password, { key: 'db_password', maxLength: 512, trim: false });
    if (v.length > 0) {
      if (v !== env.DB_PASSWORD) dbChanged = true;
      envUpdates.DB_PASSWORD = v;
    }
  }

  if (payload.python_host !== undefined) {
    const v = sanitizeEnvValue(payload.python_host, { key: 'python_host', maxLength: 255 });
    if (!v) throw makeConfigError('python_host cannot be empty.');
    envUpdates.PYTHON_HOST = v;
  }
  if (payload.python_port !== undefined) {
    const n = Number.parseInt(sanitizeEnvValue(payload.python_port, { key: 'python_port', maxLength: 10 }), 10);
    if (!Number.isFinite(n) || n < 1 || n > 65535) {
      throw makeConfigError('python_port must be an integer between 1 and 65535.');
    }
    envUpdates.PYTHON_PORT = String(n);
  }

  if (payload.max_file_size_mb !== undefined) {
    const n = Number.parseInt(
      sanitizeEnvValue(payload.max_file_size_mb, { key: 'max_file_size_mb', maxLength: 10 }),
      10
    );
    if (!Number.isFinite(n) || n < 1 || n > 1024) {
      throw makeConfigError('max_file_size_mb must be an integer between 1 and 1024.');
    }
    envUpdates.MAX_FILE_SIZE_MB = String(n);
  }

  if (Object.keys(envUpdates).length > 0) {
    writeEnvUpdates(envUpdates, envPath);
    updateEnvInMemory(envUpdates);
  }

  if (geminiChanged) {
    const { resetClient } = require('./geminiClient');
    resetClient();
  }

  let dbReconnected = false;
  if (dbChanged) {
    const { reconfigurePool } = require('../db/pool');
    const reconn = await reconfigurePool();
    dbReconnected = Boolean(reconn.reconnected);
  }

  if (aiModeChanged) {
    try {
      const { query } = require('../db/pool');
      await query(
        `INSERT INTO kingsiq.app_settings (key, value, updated_at)
         VALUES ('ai_mode', $1::jsonb, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [JSON.stringify({ mode: getAiMode() })]
      );
    } catch {
      // Best-effort sync — DB may be offline while configuring credentials
    }
  }

  return {
    updated_keys: Object.keys(envUpdates),
    db_changed: dbChanged,
    db_reconnected: dbReconnected,
    gemini_changed: geminiChanged,
    ai_mode_changed: aiModeChanged,
    credentials: getMaskedCredentials(),
  };
}

function isLoopbackIp(ip) {
  const normalized = String(ip || '').trim();
  return (
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '::ffff:127.0.0.1'
  );
}

function requireLocalRequest(req, res, next) {
  // Inspect the raw socket address so spoofed X-Forwarded-For headers cannot bypass loopback restriction
  const socketIp = req.socket?.remoteAddress || req.connection?.remoteAddress || '';
  if (!isLoopbackIp(socketIp)) {
    return res.status(403).json({
      error: 'This endpoint is restricted to local loopback requests only.',
      code: 'LOCAL_ONLY',
    });
  }
  return next();
}

function requireAiMode(_req, res, next) {
  if (isAiLocked()) {
    return res.status(403).json({
      error: AI_LOCKED_MESSAGE,
      code: AI_LOCKED_CODE,
    });
  }
  return next();
}

module.exports = {
  ALLOWED_ENV_KEYS,
  AI_LOCKED_CODE,
  AI_LOCKED_MESSAGE,
  sanitizeEnvValue,
  maskSecret,
  serializeEnvUpdate,
  writeEnvUpdates,
  getAiMode,
  isAiLocked,
  setAiMode,
  getMaskedCredentials,
  applyRuntimeCredentials,
  isLoopbackIp,
  requireLocalRequest,
  requireAiMode,
};
