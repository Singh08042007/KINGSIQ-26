'use strict';

const express = require('express');
const { checkDatabaseHealth } = require('../db/pool');
const { checkHealth: checkPythonHealth } = require('../services/pythonClient');
const { getGeminiStatus } = require('../services/geminiService');

const router = express.Router();

router.get('/health', async (_req, res) => {
  const [database, python_engine] = await Promise.all([
    checkDatabaseHealth(),
    checkPythonHealth(),
  ]);
  const gemini = getGeminiStatus();

  const overallHealthy = database.ok && python_engine.ok;
  const status = overallHealthy ? 'ok' : database.ok || python_engine.ok ? 'degraded' : 'error';

  res.status(200).json({
    status,
    timestamp: new Date().toISOString(),
    services: {
      database,
      python_engine,
      gemini,
    },
  });
});

module.exports = router;
