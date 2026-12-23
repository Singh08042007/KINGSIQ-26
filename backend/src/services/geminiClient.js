'use strict';

const { GoogleGenAI } = require('@google/genai');
const { env, isValidApiKeyValue } = require('../config/env');
const { AI_LOCKED_CODE, AI_LOCKED_MESSAGE } = require('./configStore');

let cachedClient = null;
let cachedApiKey = null;

function redactSecrets(text, extraSecret = '') {
  let out = String(text || '');
  for (const secret of [env.GEMINI_API_KEY, env.DB_PASSWORD, env.INTERNAL_API_SECRET, extraSecret]) {
    const clean = String(secret || '').trim();
    if (clean && clean.length >= 6) {
      out = out.split(clean).join('[REDACTED]');
    }
  }
  out = out.replace(/AIza[0-9A-Za-z_-]{16,}/g, '[REDACTED_KEY]');
  return out;
}

function isConfigured() {
  return isValidApiKeyValue(env.GEMINI_API_KEY);
}

function resetClient() {
  cachedClient = null;
  cachedApiKey = null;
}

function getClient() {
  if (!isConfigured()) return null;
  if (!cachedClient || cachedApiKey !== env.GEMINI_API_KEY) {
    cachedClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
    cachedApiKey = env.GEMINI_API_KEY;
  }
  return cachedClient;
}

function getModelChain(primaryModel = env.GEMINI_MODEL) {
  const fallbacks = Array.isArray(env.GEMINI_FALLBACK_MODELS)
    ? env.GEMINI_FALLBACK_MODELS
    : String(env.GEMINI_FALLBACK_MODELS || '')
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean);
  const seen = new Set();
  const chain = [];
  for (const model of [primaryModel, ...fallbacks]) {
    const id = String(model || '').trim().replace(/^models\//, '');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    chain.push(id);
  }
  return chain;
}

function withTimeout(promise, ms) {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`Gemini request timed out after ${ms}ms`);
      err.status = 504;
      err.code = 'TIMEOUT';
      reject(err);
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function isAuthError(err) {
  const status = err?.status || err?.statusCode;
  const msg = String(err?.message || '');
  return status === 401 || status === 403 || /api key not valid|unauthorized|forbidden|permission_denied/i.test(msg);
}

function isTransientDemandError(err) {
  const status = err?.status || err?.statusCode;
  const msg = String(err?.message || '');
  if (status === 429 || status === 404) return false;
  return status === 503 || /503|unavailable|overloaded|high demand/i.test(msg);
}

function isRetryableError(err) {
  if (isAuthError(err)) return false;
  const status = err?.status || err?.statusCode;
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || '');
  if ([503, 429, 500, 502, 504, 404].includes(status)) return true;
  if (code === 'TIMEOUT') return true;
  return /503|unavailable|overloaded|high demand|resource_exhausted|quota|rate limit|not found|timeout|fetch failed|econnreset|enotfound/i.test(msg);
}

function classifyGeminiError(err, fallbackNote = 'Displaying verified KINGSIQ analytical fallback instead.') {
  const msg = redactSecrets(err?.message || '');
  const status = err?.status || err?.statusCode;
  if (status === 429 || /429|quota|rate limit|resource_exhausted/i.test(msg)) {
    return `Gemini API rate limit reached (429). ${fallbackNote}`;
  }
  if (status === 503 || /503|unavailable|overloaded|high demand/i.test(msg)) {
    return `Gemini AI is temporarily unavailable (503). ${fallbackNote}`;
  }
  if (isAuthError(err)) {
    return 'Gemini API authentication failed. Check GEMINI_API_KEY configuration.';
  }
  if (status === 404 || /not found/i.test(msg)) {
    return `Configured Gemini model "${env.GEMINI_MODEL}" is unavailable.`;
  }
  if (err?.code === 'TIMEOUT' || status === 504 || /timed out/i.test(msg)) {
    return `Gemini AI request timed out. ${fallbackNote}`;
  }
  return `Gemini AI could not be reached. ${fallbackNote}`;
}

function extractText(response) {
  if (typeof response?.text === 'string') {
    return response.text.trim();
  }
  return response?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim() || '';
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateContentWithFailover({
  contents,
  config = {},
  label = 'Gemini',
  generateFn = null,
  primaryRetryDelayMs = 600,
  timeoutMs = env.GEMINI_TIMEOUT_MS || 20000,
}) {
  // Hard double-guard: zero outbound calls when AI mode is locked
  if (env.AI_MODE === 'without_ai') {
    return {
      ok: false,
      locked: true,
      code: AI_LOCKED_CODE,
      error: AI_LOCKED_MESSAGE,
      rawError: null,
      attemptedModels: [],
    };
  }

  const invoker =
    typeof generateFn === 'function'
      ? generateFn
      : (() => {
          const client = getClient();
          if (!client) return null;
          return (model, body, cfg) => client.models.generateContent({ model, contents: body, config: cfg });
        })();

  if (!invoker) {
    return {
      ok: false,
      error: 'GEMINI_API_KEY is not configured. Showing verified KINGSIQ analytical fallback.',
      rawError: null,
      attemptedModels: [],
    };
  }

  const chain = getModelChain();
  const attemptedModels = [];
  let lastErr = null;

  for (let i = 0; i < chain.length; i += 1) {
    const model = chain[i];
    const maxAttempts = i === 0 ? 2 : 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      attemptedModels.push(model);
      try {
        const response = await withTimeout(invoker(model, contents, config), timeoutMs);
        const text = extractText(response);
        if (!text) {
          lastErr = new Error(`Model ${model} returned an empty response.`);
          break;
        }
        if (i > 0 || attempt > 1) {
          console.info(`[${label}] Succeeded on ${model} (attempt ${attempt}, failover=${i > 0})`);
        }
        return {
          ok: true,
          model,
          text,
          response,
          failoverUsed: i > 0,
          attemptedModels,
        };
      } catch (err) {
        lastErr = err;
        const statusLabel = err?.status || err?.code || 'ERR';
        console.warn(
          `[${label}] ${model} (attempt ${attempt}) failed:`,
          statusLabel,
          redactSecrets(err?.message || '').slice(0, 140)
        );

        if (isAuthError(err)) {
          return {
            ok: false,
            error: classifyGeminiError(err),
            rawError: err,
            attemptedModels,
          };
        }

        if (i === 0 && attempt === 1 && isTransientDemandError(err)) {
          await sleep(primaryRetryDelayMs);
          continue;
        }

        if (!isRetryableError(err)) {
          return {
            ok: false,
            error: classifyGeminiError(err),
            rawError: err,
            attemptedModels,
          };
        }

        break;
      }
    }
  }

  return {
    ok: false,
    error: classifyGeminiError(lastErr),
    rawError: lastErr,
    attemptedModels,
  };
}

function isSuitableFlashModel(modelName) {
  const name = String(modelName || '').toLowerCase();
  if (!name.includes('flash')) return false;
  if (/(tts|image|audio|embedding|imagen|veo|robotics|computer-use|live|aqa)/.test(name)) {
    return false;
  }
  return true;
}

async function testGeminiCredentials({ apiKey, model } = {}) {
  const effectiveKey =
    typeof apiKey === 'string' && apiKey.trim().length > 0 ? apiKey.trim() : env.GEMINI_API_KEY;

  if (!isValidApiKeyValue(effectiveKey)) {
    return {
      ok: false,
      model_tested: null,
      latency_ms: 0,
      available_flash_models: [],
      error: 'No valid Gemini API key configured.',
    };
  }

  const startedAt = Date.now();
  const tempClient = new GoogleGenAI({ apiKey: effectiveKey });
  let availableFlashModels = [];

  try {
    const pager = await withTimeout(tempClient.models.list(), 10000);
    const seen = new Set();
    const collected = [];
    if (pager && typeof pager[Symbol.asyncIterator] === 'function') {
      for await (const m of pager) {
        const cleanName = String(m?.name || '').trim().replace(/^models\//, '');
        if (!cleanName || seen.has(cleanName)) continue;
        if (!isSuitableFlashModel(cleanName)) continue;
        seen.add(cleanName);
        collected.push(cleanName);
        if (collected.length >= 25) break;
      }
    } else if (Array.isArray(pager?.models)) {
      for (const m of pager.models) {
        const cleanName = String(m?.name || '').trim().replace(/^models\//, '');
        if (!cleanName || seen.has(cleanName)) continue;
        if (!isSuitableFlashModel(cleanName)) continue;
        seen.add(cleanName);
        collected.push(cleanName);
        if (collected.length >= 25) break;
      }
    }
    availableFlashModels = collected;
  } catch (err) {
    if (isAuthError(err)) {
      return {
        ok: false,
        model_tested: null,
        latency_ms: Date.now() - startedAt,
        available_flash_models: [],
        error: 'Gemini API authentication failed. Check the API key.',
      };
    }
    console.warn('[GeminiTest] models.list() failed:', err?.status || err?.code || 'ERR', redactSecrets(err?.message || '', effectiveKey).slice(0, 120));
  }

  const requestedModel = typeof model === 'string' && model.trim() ? model.trim().replace(/^models\//, '') : '';
  const candidates = [];
  const seenProbe = new Set();
  for (const m of [requestedModel, env.GEMINI_MODEL, ...availableFlashModels.slice(0, 3)]) {
    const clean = String(m || '').trim().replace(/^models\//, '');
    if (!clean || seenProbe.has(clean)) continue;
    seenProbe.add(clean);
    candidates.push(clean);
  }

  let lastErr = null;
  let lastModel = candidates[0] || env.GEMINI_MODEL;

  for (const probeModel of candidates) {
    lastModel = probeModel;
    const probeStart = Date.now();
    try {
      const response = await withTimeout(
        tempClient.models.generateContent({
          model: probeModel,
          contents: 'Reply with a single word: OK',
          config: { maxOutputTokens: 8, temperature: 0 },
        }),
        12000
      );
      const text = extractText(response);
      if (text) {
        return {
          ok: true,
          model_tested: probeModel,
          latency_ms: Date.now() - probeStart,
          available_flash_models: availableFlashModels,
        };
      }
      lastErr = new Error(`Model ${probeModel} returned empty response.`);
    } catch (err) {
      lastErr = err;
      if (isAuthError(err)) {
        return {
          ok: false,
          model_tested: probeModel,
          latency_ms: Date.now() - probeStart,
          available_flash_models: availableFlashModels,
          error: 'Gemini API authentication failed. Check the API key.',
        };
      }
      // If the user explicitly tested a specific model and it's not found, stop instead of silently passing a different model
      if (requestedModel && probeModel === requestedModel) {
        return {
          ok: false,
          model_tested: probeModel,
          latency_ms: Date.now() - probeStart,
          available_flash_models: availableFlashModels,
          error: redactSecrets(classifyGeminiError(err, 'Try selecting another model from the available list.'), effectiveKey),
        };
      }
    }
  }

  return {
    ok: false,
    model_tested: lastModel,
    latency_ms: Date.now() - startedAt,
    available_flash_models: availableFlashModels,
    error: redactSecrets(classifyGeminiError(lastErr, 'Verify the API key and model selection.'), effectiveKey),
  };
}

module.exports = {
  isConfigured,
  resetClient,
  getClient,
  getModelChain,
  isRetryableError,
  classifyGeminiError,
  redactSecrets,
  generateContentWithFailover,
  testGeminiCredentials,
};
