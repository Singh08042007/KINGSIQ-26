'use strict';

/**
 * Idempotent migration script that ONLY creates the isolated `kingsiq` schema
 * and its 4 metadata tables. Never drops, resets, or alters any existing database
 * or non-kingsiq schema/tables. Never stores Excel binaries in Postgres.
 */
const { pool, closePool } = require('./pool');
const { runCricketMigrations } = require('./migrate_cricket');

const MIGRATION_STATEMENTS = [
  `CREATE SCHEMA IF NOT EXISTS kingsiq`,

  `CREATE TABLE IF NOT EXISTS kingsiq.workbooks (
    id UUID PRIMARY KEY,
    original_filename TEXT NOT NULL,
    stored_path TEXT NOT NULL,
    file_size_bytes BIGINT NOT NULL,
    sheet_count INT NOT NULL DEFAULT 0,
    sheets_meta JSONB NOT NULL DEFAULT '[]'::jsonb,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE TABLE IF NOT EXISTS kingsiq.analysis_sessions (
    id UUID PRIMARY KEY,
    workbook_id UUID NOT NULL REFERENCES kingsiq.workbooks(id) ON DELETE RESTRICT,
    sheet_name TEXT NOT NULL,
    header_row INT,
    status TEXT NOT NULL DEFAULT 'pending',
    progress INT NOT NULL DEFAULT 0,
    stage TEXT NOT NULL DEFAULT 'initialized',
    job_id TEXT,
    row_count INT,
    column_count INT,
    quality_score NUMERIC,
    analysis_payload JSONB,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ
  )`,

  `CREATE INDEX IF NOT EXISTS idx_kingsiq_sessions_workbook_id
     ON kingsiq.analysis_sessions(workbook_id)`,
  `CREATE INDEX IF NOT EXISTS idx_kingsiq_sessions_created_at
     ON kingsiq.analysis_sessions(created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_kingsiq_sessions_status
     ON kingsiq.analysis_sessions(status)`,

  `CREATE TABLE IF NOT EXISTS kingsiq.ai_conversations (
    id UUID PRIMARY KEY,
    session_id UUID NOT NULL REFERENCES kingsiq.analysis_sessions(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    prompt_type TEXT NOT NULL DEFAULT 'qa',
    content TEXT NOT NULL,
    model_used TEXT,
    grounded_facts JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE INDEX IF NOT EXISTS idx_kingsiq_ai_conversations_session_id
     ON kingsiq.ai_conversations(session_id, created_at ASC)`,

  `CREATE TABLE IF NOT EXISTS kingsiq.saved_reports (
    id UUID PRIMARY KEY,
    session_id UUID NOT NULL REFERENCES kingsiq.analysis_sessions(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    executive_summary TEXT NOT NULL DEFAULT '',
    selected_charts JSONB NOT NULL DEFAULT '[]'::jsonb,
    included_insights JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE INDEX IF NOT EXISTS idx_kingsiq_saved_reports_session_id
     ON kingsiq.saved_reports(session_id, created_at DESC)`,
];

async function runMigrations() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const stmt of MIGRATION_STATEMENTS) {
      await client.query(stmt);
    }
    await runCricketMigrations(client);
    await client.query('COMMIT');
    console.log('KINGSIQ isolated schema migration complete (schema: kingsiq).');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  runMigrations()
    .then(async () => {
      await closePool();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('Migration failed:', err.code || '', err.message);
      try {
        await closePool();
      } catch (_) {
        // ignore
      }
      process.exit(1);
    });
}

module.exports = { runMigrations };
