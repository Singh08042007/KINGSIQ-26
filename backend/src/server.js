'use strict';

const { env, ensureStorageDirs } = require('./config/env');
const { createApp } = require('./app');
const { query, closePool } = require('./db/pool');
const { runMigrations } = require('./db/migrate');
const { cleanupOrphanedUploads } = require('./services/fileValidator');
const { syncExistingPbksWorkbook } = require('./services/cricketBootstrap');

const CLEANUP_INTERVAL_MS = 60 * 60 * 1000; // Hourly orphan check

async function runOrphanCleanup() {
  try {
    const res = await query(`SELECT stored_path FROM kingsiq.workbooks`);
    const referenced = new Set(res.rows.map((r) => r.stored_path));
    const { removed } = await cleanupOrphanedUploads(referenced);
    if (removed > 0) {
      console.log(`[Cleanup] Removed ${removed} orphaned upload file(s).`);
    }
  } catch (err) {
    console.warn('[Cleanup] Skipped orphan cleanup:', err.message);
  }
}

async function start() {
  ensureStorageDirs();

  try {
    await runMigrations();
  } catch (err) {
    console.error('[Startup] Database migration warning:', err.code || '', err.message);
  }

  // Opportunistically auto-sync PBKS squad from KINGSIQ_Players.xlsx if PBKS has 0 players
  syncExistingPbksWorkbook()
    .then((res) => {
      if (res?.synced) {
        console.log(`[Bootstrap] Synced ${res.rows_inserted} PBKS player(s) from ${res.source_file}.`);
      }
    })
    .catch((err) => {
      console.warn('[Bootstrap] Deferred PBKS workbook sync (will retry on first request):', err.message);
    });

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    console.log(`KINGSIQ Backend listening on http://localhost:${env.PORT}`);
    console.log(`  - Database: ${env.DB_NAME} (schema: ${env.DB_SCHEMA})`);
    console.log(`  - Python Engine: ${env.PYTHON_URL}`);
    console.log(`  - Gemini Model: ${env.GEMINI_MODEL}`);
    console.log(`  - Max Upload: ${env.MAX_FILE_SIZE_MB} MB`);
  });

  const cleanupTimer = setInterval(runOrphanCleanup, CLEANUP_INTERVAL_MS);
  if (cleanupTimer.unref) cleanupTimer.unref();

  const shutdown = async (signal) => {
    console.log(`\nReceived ${signal}, shutting down gracefully...`);
    clearInterval(cleanupTimer);
    server.close(async () => {
      try {
        await closePool();
      } catch (_) {
        // ignore
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((err) => {
  console.error('[Fatal]', err.message);
  process.exit(1);
});
