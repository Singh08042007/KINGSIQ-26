'use strict';

const { Pool, Client } = require('pg');
const { env } = require('../config/env');

function createPoolInstance(cfg = {}) {
  const instance = new Pool({
    host: cfg.host ?? env.DB_HOST,
    port: Number(cfg.port ?? env.DB_PORT),
    database: cfg.database ?? env.DB_NAME,
    user: cfg.user ?? env.DB_USER,
    password: cfg.password ?? env.DB_PASSWORD,
    max: 15,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
  });

  instance.on('error', (err) => {
    // Log error code/message only — never log credentials or connection strings
    console.error('[DB Pool Error]', err.code || 'UNKNOWN', err.message);
  });

  return instance;
}

let currentPool = createPoolInstance();

// Live proxy so every caller (even those that destructured `const { pool } = require('./pool')`)
// seamlessly targets the active pool after reconfigurePool().
const pool = new Proxy(
  {},
  {
    get(_target, prop) {
      const value = currentPool[prop];
      return typeof value === 'function' ? value.bind(currentPool) : value;
    },
  }
);

async function query(text, params = []) {
  return currentPool.query(text, params);
}

async function checkDatabaseHealth(targetPool = currentPool) {
  try {
    const res = await targetPool.query(
      `SELECT current_database() AS db_name,
              EXISTS (
                SELECT 1 FROM information_schema.schemata WHERE schema_name = $1
              ) AS schema_exists`,
      [env.DB_SCHEMA]
    );
    const row = res.rows[0] || {};
    return {
      ok: Boolean(row.db_name && row.schema_exists),
      database: row.db_name || env.DB_NAME,
      schema: env.DB_SCHEMA,
      schema_exists: Boolean(row.schema_exists),
    };
  } catch (err) {
    return {
      ok: false,
      database: env.DB_NAME,
      schema: env.DB_SCHEMA,
      error: err.code ? `Database error (${err.code})` : 'Database connection failed.',
    };
  }
}

async function reconfigurePool(newConfig = {}) {
  const oldPool = currentPool;
  const nextPool = createPoolInstance({
    host: newConfig.db_host ?? newConfig.host ?? env.DB_HOST,
    port: newConfig.db_port ?? newConfig.port ?? env.DB_PORT,
    database: newConfig.db_name ?? newConfig.database ?? env.DB_NAME,
    user: newConfig.db_user ?? newConfig.user ?? env.DB_USER,
    password: newConfig.db_password ?? newConfig.password ?? env.DB_PASSWORD,
  });

  currentPool = nextPool;
  // Drain old pool gracefully in the background without dropping active queries
  oldPool.end().catch(() => {});

  const health = await checkDatabaseHealth(nextPool);
  return {
    reconnected: Boolean(health.ok),
    health,
  };
}

async function testDatabaseConnection(cfg = {}) {
  const host = String(cfg.db_host ?? cfg.host ?? env.DB_HOST).trim();
  const port = Number(cfg.db_port ?? cfg.port ?? env.DB_PORT);
  const database = String(cfg.db_name ?? cfg.database ?? env.DB_NAME).trim();
  const user = String(cfg.db_user ?? cfg.user ?? env.DB_USER).trim();
  const rawPassword = cfg.db_password ?? cfg.password;
  const password =
    rawPassword !== undefined && rawPassword !== null && String(rawPassword).length > 0
      ? String(rawPassword)
      : env.DB_PASSWORD;

  const client = new Client({
    host,
    port,
    database,
    user,
    password,
    connectionTimeoutMillis: 4000,
    query_timeout: 4000,
    statement_timeout: 4000,
  });

  try {
    await client.connect();
    const res = await client.query(
      `SELECT current_database() AS database,
              version() AS server_version,
              EXISTS(SELECT 1 FROM information_schema.schemata WHERE schema_name = $1) AS schema_exists`,
      [env.DB_SCHEMA]
    );
    const row = res.rows[0] || {};
    return {
      ok: true,
      database: row.database || database,
      schema_exists: Boolean(row.schema_exists),
      server_version: row.server_version || null,
    };
  } catch (err) {
    const safeMsg = err?.code
      ? `Database connection failed (${err.code}).`
      : 'Database connection failed. Check host, port, user, password, and database name.';
    return {
      ok: false,
      database,
      schema_exists: false,
      server_version: null,
      error: safeMsg,
    };
  } finally {
    await client.end().catch(() => {});
  }
}

async function closePool() {
  await currentPool.end();
}

module.exports = {
  pool,
  query,
  checkDatabaseHealth,
  reconfigurePool,
  testDatabaseConnection,
  closePool,
};
