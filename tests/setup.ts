import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';

// PostgreSQL test database setup.
//
// Connection defaults: localhost PostgreSQL with a "synapse_test" database.
// Override via env vars (PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE)
// if your test PostgreSQL is elsewhere (e.g. Docker: PGHOST=postgres).
process.env.PGHOST = process.env.PGHOST || 'localhost';
process.env.PGPORT = process.env.PGPORT || '5432';
process.env.PGUSER = process.env.PGUSER || 'synapse';
process.env.PGDATABASE = process.env.PGDATABASE || 'synapse_test';
process.env.PGPASSWORD = process.env.PGPASSWORD || 'synapse';
process.env.JWT_SECRET = 'test-secret-for-vitest-32chars-min';
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'error';

// Disable SMTP and Web Push so they don't try network calls during tests.
process.env.SMTP_HOST = '';
process.env.VAPID_PUBLIC_KEY = '';
process.env.VAPID_PRIVATE_KEY = '';
process.env.VAPID_SUBJECT = '';

const __dirname = dirname(fileURLToPath(import.meta.url));
const schemaSql = readFileSync(
  join(__dirname, '..', 'src', 'db', 'schema-postgres.sql'),
  'utf-8'
);

const cleanupPool = new Pool({
  host: process.env.PGHOST,
  port: parseInt(process.env.PGPORT),
  user: process.env.PGUSER,
  database: process.env.PGDATABASE,
  password: process.env.PGPASSWORD,
});

// Apply the schema (idempotent — CREATE TABLE IF NOT EXISTS, CREATE INDEX IF
// NOT EXISTS, CREATE OR REPLACE FUNCTION) so the tables exist before we
// truncate them. This is necessary because setupFiles run BEFORE the test
// file's imports, so src/db/index.ts hasn't applied the schema yet when
// cleanDatabase() runs. Without this, the TRUNCATE silently fails (caught by
// the try/catch below) and leftover data from previous test runs causes
// spurious UNIQUE constraint violations.
//
// We use a session-level advisory lock to serialize concurrent schema applies
// (matches the pattern in src/db/index.ts). This prevents deadlocks when
// multiple test forks boot simultaneously.
const SCHEMA_ADVISORY_LOCK_KEY = 987654321;

async function ensureSchemaAndClean() {
  const client = await cleanupPool.connect();
  try {
    // Serialize schema application across forks.
    await client.query('SELECT pg_advisory_lock($1)', [SCHEMA_ADVISORY_LOCK_KEY]);
    try {
      await client.query(schemaSql);
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [SCHEMA_ADVISORY_LOCK_KEY]);
    }

    // Now truncate all tables for a fresh test run.
    await client.query('SET session_replication_role = replica');
    const { rows: tables } = await client.query(`
      SELECT tablename FROM pg_tables
      WHERE schemaname = 'public' AND tablename != 'pg_stat_statements'
    `);
    for (const { tablename } of tables) {
      await client.query(`TRUNCATE TABLE "${tablename}" RESTART IDENTITY CASCADE`);
    }
    await client.query('SET session_replication_role = DEFAULT');
  } catch (e) {
    // If the database itself doesn't exist, the tests will fail loudly with a
    // connection error — that's the correct signal. We log here for debugging.
    console.error('[test-setup] Failed to apply schema or clean test database:', e);
  } finally {
    client.release();
  }
}

// Apply schema + clean before each test file's suite runs.
await ensureSchemaAndClean();

process.on('exit', () => {
  cleanupPool.end();
});
