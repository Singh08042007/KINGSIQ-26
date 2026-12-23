'use strict';

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { env } = require('./config/env');
const healthRoutes = require('./routes/health');
const workbookRoutes = require('./routes/workbooks');
const sessionRoutes = require('./routes/sessions');
const reportRoutes = require('./routes/reports');
const cricketRoutes = require('./routes/cricket');
const { PythonEngineError } = require('./services/pythonClient');

function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      referrerPolicy: { policy: 'no-referrer' },
      frameguard: { action: 'deny' },
    })
  );

  const allowedOrigins = new Set([
    env.FRONTEND_URL,
    'http://localhost:5173',
    'http://127.0.0.1:5173',
  ]);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.has(origin)) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} not allowed by CORS`));
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: false, limit: '5mb' }));

  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: Number(process.env.API_RATE_LIMIT_MAX) || 5000,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.path === '/health',
    message: { error: 'Too many API requests. Please try again shortly.' },
  });

  const aiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: Number(process.env.AI_RATE_LIMIT_MAX) || 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'AI request rate limit exceeded. Please wait a moment.' },
  });

  const adminLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: Number(process.env.ADMIN_RATE_LIMIT_MAX) || 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many configuration or reset requests. Please wait a moment.' },
  });

  app.use('/api', apiLimiter);
  app.use('/api/sessions/:id/ai', aiLimiter);
  app.use('/api/cricket/ai', aiLimiter);
  app.use('/api/cricket/matches/:id/deep-analysis', aiLimiter);
  app.use('/api/cricket/settings/credentials', adminLimiter);
  app.use('/api/cricket/settings/reset-system', adminLimiter);

  app.use('/api', healthRoutes);
  app.use('/api/workbooks', workbookRoutes);
  app.use('/api/sessions', sessionRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api/cricket', cricketRoutes);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Centralized error handler — never leak stack traces or secrets
  app.use((err, _req, res, _next) => {
    if (err instanceof PythonEngineError) {
      return res.status(err.statusCode || 502).json({
        error: err.message,
        code: err.code,
      });
    }

    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Malformed JSON request body.' });
    }

    if (err?.message && /CORS/.test(err.message)) {
      return res.status(403).json({ error: err.message });
    }

    const status = err?.statusCode || err?.status || 500;
    const isServerError = status >= 500;
    if (isServerError) {
      console.error('[API Error]', err?.code || 'ERR', err?.message || 'Unexpected error');
    }

    return res.status(status).json({
      error: isServerError ? 'Internal server error.' : err?.message || 'Request failed.',
    });
  });

  return app;
}

module.exports = { createApp };
