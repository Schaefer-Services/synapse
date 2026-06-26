import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { Pool } from 'pg';

// PostgreSQL test database setup.
// Each test file forks (pool: 'forks' in vitest.config.ts), so we use a
// shared test database. The schema is loaded by db/index.ts on import.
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

// Clean the test database before each test file runs, so tests start fresh.
// We truncate all tables except those that need seed data. This is faster
// than dropping and recreating the schema.
const cleanupPool = new Pool({
  host: process.env.PGHOST,
  port: parseInt(process.env.PGPORT),
  user: process.env.PGUSER,
  database: process.env.PGDATABASE,
  password: process.env.PGPASSWORD,
});

async function cleanDatabase() {
  try {
    const client = await cleanupPool.connect();
    try {
      // Disable FK checks during truncate for speed, then re-enable.
      await client.query('SET session_replication_role = replica');
      const { rows: tables } = await client.query(`
        SELECT tablename FROM pg_tables
        WHERE schemaname = 'public' AND tablename != 'pg_stat_statements'
      `);
      for (const { tablename } of tables) {
        await client.query(`TRUNCATE TABLE "${tablename}" RESTART IDENTITY CASCADE`);
      }
      await client.query('SET session_replication_role = DEFAULT');
    } finally {
      client.release();
    }
  } catch (e) {
    // Database may not exist yet — db/index.ts will create the schema.
    // Tests that need a clean DB will fail loudly if this is wrong.
    console.error('[test-setup] Failed to clean test database:', e);
  }
}

// Clean before the test file's suite runs. Vitest calls setupFiles once per
// fork, and with pool:'forks' each test file gets its own fork.
await cleanDatabase();

process.on('exit', () => {
  cleanupPool.end();
});
