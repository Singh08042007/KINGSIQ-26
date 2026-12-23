'use strict';

/**
 * Read-only inspection script for PostgreSQL database KINGSIQ-26.
 * Lists existing schemas and tables without modifying anything.
 */
const { query, closePool } = require('./pool');
const { env } = require('../config/env');

async function inspectDatabase() {
  console.log(`Inspecting PostgreSQL database: "${env.DB_NAME}" at ${env.DB_HOST}:${env.DB_PORT} (read-only)...`);

  const schemasRes = await query(
    `SELECT schema_name
     FROM information_schema.schemata
     WHERE schema_name NOT LIKE 'pg_%'
       AND schema_name <> 'information_schema'
     ORDER BY schema_name`
  );

  const tablesRes = await query(
    `SELECT table_schema, table_name, table_type
     FROM information_schema.tables
     WHERE table_schema NOT LIKE 'pg_%'
       AND table_schema <> 'information_schema'
     ORDER BY table_schema, table_name`
  );

  const schemas = schemasRes.rows.map((r) => r.schema_name);
  console.log('Existing user schemas:', schemas.length ? schemas.join(', ') : '(none)');

  if (tablesRes.rows.length === 0) {
    console.log('Existing user tables: (none)');
  } else {
    console.log('Existing user tables:');
    for (const row of tablesRes.rows) {
      console.log(`  - ${row.table_schema}.${row.table_name} (${row.table_type})`);
    }
  }

  return { schemas, tables: tablesRes.rows };
}

if (require.main === module) {
  inspectDatabase()
    .then(async () => {
      await closePool();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('Database inspection failed:', err.code || '', err.message);
      try {
        await closePool();
      } catch (_) {
        // ignore close error
      }
      process.exit(1);
    });
}

module.exports = { inspectDatabase };
