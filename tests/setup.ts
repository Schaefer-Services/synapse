// Test setup for PostgreSQL-backed tests.
//
// Each vitest process connects to a shared `synapse_test` database. Setup
// creates the database if missing (connecting to the maintenance `postgres`
// DB first), applies the schema, and truncates all tables.
//
// SAFETY: refuses to run if PGDATABASE=synapse (production database).

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';

process.env.PGHOST = process.env.PGHOST || 'localhost';
process.env.PGPORT = process.env.PGPORT || '5432';
process.env.PGUSER = process.env.PGUSER || 'synapse';
process.env.PGDATABASE = process.env.PGDATABASE || 'synapse_test';
process.env.PGPASSWORD = process.env.PGPASSWORD || 'synapse';
process.env.JWT_SECRET = 'test-secret-for-vitest-32chars-min';
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'error';
process.env.SMTP_HOST = '';
process.env.VAPID_PUBLIC_KEY = '';
process.env.VAPID_PRIVATE_KEY = '';
process.env.VAPID_SUBJECT = '';

if (process.env.PGDATABASE === 'synapse') {
  throw new Error(
    '[tests/setup.ts] FATAL: PGDATABASE=synapse is the production database. ' +
    'Tests must use a separate database (PGDATABASE=synapse_test). ' +
    'Aborting to prevent data loss.'
  );
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const schemaSql = readFileSync(
  join(__dirname, '..', 'src', 'db', 'schema-postgres.sql'),
  'utf-8'
);

// Connect to the maintenance DB (`postgres`) to create synapse_test if missing.
const adminPool = new Pool({
  host: process.env.PGHOST,
  port: parseInt(process.env.PGPORT),
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  database: 'postgres',
  max: 2,
});

async function waitForPg(maxAttempts = 60, delayMs = 1000) {
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const client = await adminPool.connect();
      client.release();
      return;
    } catch (e) {
      if (i === maxAttempts - 1) throw new Error('PostgreSQL not reachable: ' + (e as Error).message);
      await new Promise(r => setTimeout(r, delayMs));
    }
  }
}

await waitForPg();

try {
  await adminPool.query('CREATE DATABASE synapse_test');
  console.log('[tests/setup.ts] Created database synapse_test');
} catch (e: any) {
  if (e.code !== '42P04') {
    console.error('[tests/setup.ts] Failed to create synapse_test:', e.message);
  }
}
await adminPool.end();

// Now connect to synapse_test and apply schema + truncate.
const testPool = new Pool({
  host: process.env.PGHOST,
  port: parseInt(process.env.PGPORT),
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,
  database: process.env.PGDATABASE,
  max: 5,
});

// Serialize setup across forks with a session-level advisory lock.
const LOCK_KEY = 0x53544e5453545354n;
const client = await testPool.connect();
try {
  await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY.toString()]);

  // Apply schema. Split into individual statements because pg's extended-query
  // protocol stops at the first error in a multi-statement string.
  const statements = splitSqlStatements(schemaSql);
  for (const stmt of statements) {
    if (!stmt) continue;
    try {
      await client.query(stmt);
    } catch (e: any) {
      // CREATE TABLE IF NOT EXISTS is idempotent; CREATE INDEX IF NOT EXISTS
      // is too. Other "already exists" errors are also fine.
      if (e.code === '42P07' || e.code === '42710' || e.code === '42701') continue;
      console.error('[tests/setup.ts] Schema statement failed:', stmt.slice(0, 200), '\n  Error:', e.message);
      throw e;
    }
  }

  // Truncate all tables CASCADE so each test file starts clean.
  const tables = [
    'memory_embeddings',
    'audit_log',
    'agent_tasks',
    'chat_messages',
    'chat_files',
    'memories',
    'computers',
    'computer_commands',
    'computer_install_codes',
    'agent_scripts',
    'cron_jobs',
    'variables',
    'mind_shares',
    'password_resets',
    'push_subscriptions',
    'webhooks',
    'minds',
    'users',
  ];
  await client.query(`TRUNCATE ${tables.join(', ')} RESTART IDENTITY CASCADE`);
} finally {
  await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY.toString()]);
  client.release();
}

await testPool.end();

process.on('exit', () => {
  // Already ended above; this is a no-op safety net.
});

function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let buf = '';
  let i = 0;
  const n = sql.length;

  while (i < n) {
    const c = sql[i];

    // Line comment: -- ... \n  → SKIP entirely (don't add to buffer)
    if (c === '-' && sql[i + 1] === '-') {
      const end = sql.indexOf('\n', i);
      i = end === -1 ? n : end + 1;
      continue;
    }

    // Block comment: /* ... */  → SKIP entirely (don't add to buffer)
    if (c === '/' && sql[i + 1] === '*') {
      const end = sql.indexOf('*/', i + 2);
      i = end === -1 ? n : end + 2;
      continue;
    }

    if (c === "'") {
      buf += c;
      i++;
      while (i < n) {
        const cc = sql[i];
        buf += cc;
        i++;
        if (cc === '\\' && i < n) {
          buf += sql[i];
          i++;
          continue;
        }
        if (cc === "'") {
          if (sql[i] === "'") {
            buf += sql[i];
            i++;
            continue;
          }
          break;
        }
      }
      continue;
    }

    if (c === '"') {
      buf += c;
      i++;
      while (i < n) {
        const cc = sql[i];
        buf += cc;
        i++;
        if (cc === '"') {
          if (sql[i] === '"') {
            buf += sql[i];
            i++;
            continue;
          }
          break;
        }
      }
      continue;
    }

    if (c === '$') {
      const m = /^\$([a-zA-Z0-9_]*)\$/.exec(sql.slice(i));
      if (m) {
        const tag = m[0];
        const closeIdx = sql.indexOf(tag, i + tag.length);
        if (closeIdx === -1) {
          buf += sql.slice(i);
          i = n;
          continue;
        }
        buf += sql.slice(i, closeIdx + tag.length);
        i = closeIdx + tag.length;
        continue;
      }
    }

    if (c === ';') {
      const trimmed = buf.trim();
      if (trimmed) statements.push(trimmed + ';');
      buf = '';
      i++;
      continue;
    }

    buf += c;
    i++;
  }

  if (buf.trim()) {
    statements.push(buf.trim());
  }

  return statements;
}
