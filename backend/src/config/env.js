'use strict';

const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');

const ROOT_DIR = path.resolve(__dirname, '../../..');
const ENV_PATH = path.join(ROOT_DIR, '.env');

if (fs.existsSync(ENV_PATH)) {
  dotenv.config({ path: ENV_PATH });
}

const PLACEHOLDER_KEYS = new Set([
  'YOUR_GEMINI_API_KEY',
  'REPLACE_WITH_GEMINI_API_KEY',
  'CHANGE_ME',
]);

function isValidApiKeyValue(key) {
  const trimmed = String(key || '').trim();
  if (!trimmed || trimmed.length <= 8) return false;
  if (PLACEHOLDER_KEYS.has(trimmed.toUpperCase())) return false;
  if (/^your[_-]/i.test(trimmed)) return false;
  return true;
}

function normalizeAiMode(value, apiKey = '') {
  const raw = String(value || '').trim().toLowerCase();
  if (raw === 'with_ai' || raw === 'without_ai') {
    return raw;
  }
  return isValidApiKeyValue(apiKey) ? 'with_ai' : 'without_ai';
}

function parseFallbackModels(value) {
  const source = Array.isArray(value)
    ? value
    : String(value ?? '').split(',');
  const seen = new Set();
  const out = [];
  for (const item of source) {
    const clean = String(item || '').trim().replace(/^models\//, '');
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

function toInt(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function resolveFromRoot(relOrAbs, fallbackRel) {
  const raw = (relOrAbs && String(relOrAbs).trim()) || fallbackRel;
  return path.isAbsolute(raw) ? path.normalize(raw) : path.resolve(ROOT_DIR, raw);
}

const allowedExtensions = String(process.env.ALLOWED_FILE_EXTENSIONS || 'xlsx,xls')
  .split(',')
  .map((ext) => ext.trim().toLowerCase().replace(/^\./, ''))
  .filter(Boolean);

const initialGeminiKey = (process.env.GEMINI_API_KEY || '').trim();
const defaultFallbacks = 'gemini-3.1-flash-lite,gemini-3-flash-preview,gemini-flash-lite-latest';

const env = {
  ROOT_DIR,
  ENV_PATH,
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: toInt(process.env.PORT, 5000),
  FRONTEND_URL: (process.env.FRONTEND_URL || 'http://localhost:5173').trim(),

  AI_MODE: normalizeAiMode(process.env.AI_MODE, initialGeminiKey),
  INTERNAL_API_SECRET: (process.env.INTERNAL_API_SECRET || '').trim(),

  DB_HOST: (process.env.DB_HOST || 'localhost').trim(),
  DB_PORT: toInt(process.env.DB_PORT, 5432),
  DB_NAME: (process.env.DB_NAME || 'KINGSIQ-26').trim(),
  DB_USER: (process.env.DB_USER || 'postgres').trim(),
  DB_PASSWORD: process.env.DB_PASSWORD ?? '',
  DB_SCHEMA: 'kingsiq',

  GEMINI_API_KEY: initialGeminiKey,
  GEMINI_MODEL: (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim(),
  GEMINI_FALLBACK_MODELS: parseFallbackModels(process.env.GEMINI_FALLBACK_MODELS || defaultFallbacks),
  GEMINI_TIMEOUT_MS: toInt(process.env.GEMINI_TIMEOUT_MS, 20000),

  PYTHON_HOST: (process.env.PYTHON_HOST || '127.0.0.1').trim(),
  PYTHON_PORT: toInt(process.env.PYTHON_PORT, 8000),
  get PYTHON_URL() {
    return `http://${this.PYTHON_HOST}:${this.PYTHON_PORT}`;
  },

  MAX_FILE_SIZE_MB: toInt(process.env.MAX_FILE_SIZE_MB, 100),
  get MAX_FILE_SIZE_BYTES() {
    return this.MAX_FILE_SIZE_MB * 1024 * 1024;
  },
  ALLOWED_FILE_EXTENSIONS: allowedExtensions.length ? allowedExtensions : ['xlsx', 'xls'],

  UPLOAD_DIR: resolveFromRoot(process.env.UPLOAD_DIR, './uploads'),
  TEMP_DIR: resolveFromRoot(process.env.TEMP_DIR, './temp'),
};

function updateEnvInMemory(updates = {}) {
  for (const [key, rawVal] of Object.entries(updates)) {
    if (key === 'AI_MODE') {
      const mode = normalizeAiMode(rawVal, env.GEMINI_API_KEY);
      env.AI_MODE = mode;
      process.env.AI_MODE = mode;
    } else if (key === 'GEMINI_API_KEY') {
      const v = String(rawVal ?? '').trim();
      env.GEMINI_API_KEY = v;
      process.env.GEMINI_API_KEY = v;
    } else if (key === 'GEMINI_MODEL') {
      const v = String(rawVal ?? '').trim().replace(/^models\//, '');
      if (v) {
        env.GEMINI_MODEL = v;
        process.env.GEMINI_MODEL = v;
      }
    } else if (key === 'GEMINI_FALLBACK_MODELS') {
      const arr = parseFallbackModels(rawVal);
      env.GEMINI_FALLBACK_MODELS = arr;
      process.env.GEMINI_FALLBACK_MODELS = arr.join(',');
    } else if (key === 'DB_HOST') {
      const v = String(rawVal ?? '').trim();
      if (v) {
        env.DB_HOST = v;
        process.env.DB_HOST = v;
      }
    } else if (key === 'DB_PORT') {
      const n = toInt(rawVal, env.DB_PORT);
      env.DB_PORT = n;
      process.env.DB_PORT = String(n);
    } else if (key === 'DB_NAME') {
      const v = String(rawVal ?? '').trim();
      if (v) {
        env.DB_NAME = v;
        process.env.DB_NAME = v;
      }
    } else if (key === 'DB_USER') {
      const v = String(rawVal ?? '').trim();
      if (v) {
        env.DB_USER = v;
        process.env.DB_USER = v;
      }
    } else if (key === 'DB_PASSWORD') {
      const v = String(rawVal ?? '');
      env.DB_PASSWORD = v;
      process.env.DB_PASSWORD = v;
    } else if (key === 'PYTHON_HOST') {
      const v = String(rawVal ?? '').trim();
      if (v) {
        env.PYTHON_HOST = v;
        process.env.PYTHON_HOST = v;
      }
    } else if (key === 'PYTHON_PORT') {
      const n = toInt(rawVal, env.PYTHON_PORT);
      env.PYTHON_PORT = n;
      process.env.PYTHON_PORT = String(n);
    } else if (key === 'MAX_FILE_SIZE_MB') {
      const n = toInt(rawVal, env.MAX_FILE_SIZE_MB);
      env.MAX_FILE_SIZE_MB = n;
      process.env.MAX_FILE_SIZE_MB = String(n);
    }
  }
}

function ensureStorageDirs() {
  for (const dir of [env.UPLOAD_DIR, env.TEMP_DIR, path.join(env.TEMP_DIR, 'cache')]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

module.exports = {
  env,
  ensureStorageDirs,
  isValidApiKeyValue,
  normalizeAiMode,
  parseFallbackModels,
  updateEnvInMemory,
};
