#!/usr/bin/env node
/**
 * =====================================================================
 * Synapse Memory API — SQLite → PostgreSQL Migration Script
 * =====================================================================
 *
 * Reads the JSON recovery dump produced by the SQLite-era Synapse and
 * imports every row into PostgreSQL. Designed to be run ONCE on a fresh,
 * empty PostgreSQL database, but is fully idempotent so it is safe to
 * re-run (INSERT ... ON CONFLICT DO NOTHING).
 *
 * ---------------------------------------------------------------------
 * What it does, in order
 * ---------------------------------------------------------------------
 *  1.  Connect to PostgreSQL via DATABASE_URL.
 *  2.  Apply schema-postgres.sql (CREATE TABLE IF NOT EXISTS …).
 *  3.  Read the recovery_dump.json.
 *  4.  Import `users` (5 rows) as-is.
 *  5.  Recreate the `minds` table from known data:
 *        • Mind Key 00952e0e-…047004 belongs to michael@schaefer.zone
 *        • Name: "super-z"
 *        • Generate a fresh UUID for the new mind.
 *      If a mind with that mind_key already exists (re-run), reuse it.
 *  6.  Build a mind_id remap: every distinct mind_id present in the dump
 *      is mapped onto the new (single) mind id. This consolidates the
 *      orphaned mind_ids whose metadata was lost when the SQLite
 *      `minds` table corrupted.
 *  7.  Import every other table in dependency order, applying per-column
 *      transforms:
 *        • memories.tags          TEXT(JSON string) → JSONB
 *        • chat_files.file_data   {type:"Buffer",data:[…]} → BYTEA
 *        • memory_embeddings.embedding  same → BYTEA
 *        • *_mind_id              remapped via the map above
 *  8.  Rebuild memories.search_vector with to_tsvector('english', …).
 *  9.  Reset every BIGSERIAL sequence to MAX(id) so future INSERTs do
 *      not collide with imported IDs.
 * 10.  Verify row counts against the dump and print a summary.
 *
 * ---------------------------------------------------------------------
 * Usage
 * ---------------------------------------------------------------------
 *   # Development (TypeScript, via tsx):
 *   DATABASE_URL=postgresql://synapse:PASS@localhost:5432/synapse \
 *     npx tsx scripts/migrate-to-postgres.ts
 *
 *   # Production (compiled JS, after `npm run build`):
 *   DATABASE_URL=postgresql://synapse:PASS@postgres:5432/synapse \
 *     node dist/scripts/migrate-to-postgres.js
 *
 * ---------------------------------------------------------------------
 * Environment variables
 * ---------------------------------------------------------------------
 *   DATABASE_URL   (required) PostgreSQL connection string.
 *   DUMP_PATH      (optional) Path to recovery_dump.json.
 *                  Default: /app/data/recovery_dump.json, then
 *                  /mnt/storage/docker-volumes/memory-api/recovery_dump.json
 *   SCHEMA_PATH    (optional) Path to schema-postgres.sql.
 *                  Default: looked up next to this script / in /app.
 *   SKIP_SCHEMA    (optional) "1" = do not run schema.sql (assume the
 *                  schema already exists). Useful for re-running.
 *   DRY_RUN        (optional) "1" = parse the dump, build all INSERTs,
 *                  but execute inside a ROLLBACK-only transaction so
 *                  nothing is written. Good for validation.
 *
 * ---------------------------------------------------------------------
 * Idempotency
 * ---------------------------------------------------------------------
 * Every INSERT uses ON CONFLICT … DO NOTHING, so re-running after a
 * partial failure will not duplicate rows. Sequences are reset to
 * MAX(id) each run. The minds row is looked up by mind_key before
 * insert, so the same mind_id is reused on every run.
 *
 * =====================================================================
 */

import { Pool, type PoolClient } from 'pg';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));

// =====================================================================
// Configuration
// =====================================================================

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error('[FATAL] DATABASE_URL environment variable is not set.');
  console.error('        Example: postgresql://synapse:password@postgres:5432/synapse');
  process.exit(1);
}
// `process.exit` returns `never`, so DATABASE_URL is narrowed to `string`
// for the rest of this module. The cast below is belt-and-braces for the
// (rare) TS versions where narrowing across async closures doesn't stick.
const DB_URL: string = DATABASE_URL;

// `--check-empty` is a non-mutating probe used by the Docker entrypoint
// before deciding whether to run the full migration. Exits 0 if the
// database is empty (no users, or the table does not exist yet), 1 if
// it already contains data, 2 on connection error.
const CHECK_EMPTY = process.argv.includes('--check-empty');

const DUMP_CANDIDATES = [
  process.env.DUMP_PATH,
  '/app/data/recovery_dump.json',
  '/mnt/storage/docker-volumes/memory-api/recovery_dump.json',
  join(__dirname, '../data/recovery_dump.json'),
  join(__dirname, '../../data/recovery_dump.json'),
].filter(Boolean) as string[];

const SCHEMA_CANDIDATES = [
  process.env.SCHEMA_PATH,
  join(__dirname, '../src/db/schema-postgres.sql'),   // dev: scripts/ -> ../src/db/
  join(__dirname, '../db/schema-postgres.sql'),        // compiled: dist/scripts/ -> ../db/
  '/app/src/db/schema-postgres.sql',
  '/app/dist/db/schema-postgres.sql',
].filter(Boolean) as string[];

const SKIP_SCHEMA = process.env.SKIP_SCHEMA === '1';
const DRY_RUN = process.env.DRY_RUN === '1';

const BATCH_SIZE = 100;

// Known mind to recreate (the SQLite `minds` table was corrupt).
const KNOWN_MIND_KEY = '00952e0e-8dc9-4b8b-975a-4698133027df8033334238534b41be59679e9f547004';
const KNOWN_MIND_USER_EMAIL = 'michael@schaefer.zone';
const KNOWN_MIND_NAME = 'super-z';

// =====================================================================
// Helpers
// =====================================================================

function findFile(label: string, candidates: string[]): string {
  for (const p of candidates) {
    if (p && existsSync(p)) {
      console.log(`[info] ${label} resolved to: ${p}`);
      return p;
    }
  }
  throw new Error(`${label} not found. Tried:\n  ${candidates.join('\n  ')}`);
}

interface TableConfig {
  /** Table name in PostgreSQL. */
  name: string;
  /**
   * Conflict target for ON CONFLICT. If omitted, uses the bare
   * `ON CONFLICT DO NOTHING` form, which handles ANY unique constraint
   * (PK + all UNIQUE indexes) on the table. This is what we want for
   * tables like `memories` that have both a PK on `id` and a UNIQUE on
   * `(mind_id, key)` — after the mind_id remap, rows that previously
   * belonged to different minds may now collide on `(mind_id, key)`,
   * and the bare form silently keeps the first.
   */
  conflict?: string;
  /** Tables whose mind_id column must be remapped to the new mind id. */
  remapMindId?: boolean;
  /** Columns whose value is a JSON-encoded string and should be stored as JSONB. */
  jsonbColumns?: string[];
  /** Columns whose value is {type:"Buffer",data:[…]} and should be stored as BYTEA. */
  byteaColumns?: string[];
  /** Sequence name to reset to MAX(id) after import (BIGSERIAL tables). */
  sequence?: string;
  /** Skip importing this table from the dump (e.g. `minds` is handled specially). */
  skip?: boolean;
  /**
   * Optional async pre-filter. Used to drop rows whose foreign-key target
   * was not inserted (e.g. memory_embeddings pointing at a memory that was
   * skipped due to a (mind_id, key) collision).
   */
  filterRows?: (client: PoolClient, rows: Record<string, unknown>[]) => Promise<Record<string, unknown>[]>;
}

const TABLES: TableConfig[] = [
  { name: 'users',              conflict: '(id)' },
  { name: 'minds',              conflict: '(id)', skip: true }, // recreated manually
  // memories has BOTH PK(id) and UNIQUE(mind_id, key). After remapping
  // multiple source minds onto one, rows can collide on (mind_id, key).
  // Bare ON CONFLICT DO NOTHING (no target) handles both constraints.
  { name: 'memories',           remapMindId: true, jsonbColumns: ['tags'] },
  // Embeddings reference memories(id) via FK. Some memories may have been
  // skipped above (key collision), so we must drop orphaned embeddings
  // BEFORE insert — FK violations are not "conflicts" and cannot be
  // silenced by ON CONFLICT DO NOTHING.
  {
    name: 'memory_embeddings',
    conflict: '(memory_id)',
    byteaColumns: ['embedding'],
    filterRows: async (client, rows) => {
      const r = await client.query('SELECT id FROM memories');
      const validIds = new Set(r.rows.map(row => row.id));
      const kept = rows.filter(row => validIds.has(row.memory_id));
      const dropped = rows.length - kept.length;
      if (dropped > 0) {
        console.log(`[filter] memory_embeddings: dropping ${dropped} orphaned row(s) whose memory was skipped.`);
      }
      return kept;
    },
  },
  { name: 'chat_messages',      conflict: '(id)', sequence: 'chat_messages_id_seq' },
  { name: 'chat_files',         conflict: '(id)', sequence: 'chat_files_id_seq', byteaColumns: ['file_data'] },
  { name: 'push_subscriptions', conflict: '(id)', sequence: 'push_subscriptions_id_seq' },
  { name: 'password_resets',    conflict: '(id)', sequence: 'password_resets_id_seq' },
  { name: 'agent_scripts',      conflict: '(id)', sequence: 'agent_scripts_id_seq' },
  { name: 'audit_log',          conflict: '(id)', sequence: 'audit_log_id_seq', remapMindId: true },
  { name: 'agent_tasks',        conflict: '(id)', remapMindId: true },
  { name: 'cron_jobs',          conflict: '(id)', remapMindId: true },
  // variables has a composite PK (mind_id, key) — bare ON CONFLICT
  // DO NOTHING handles it correctly.
  { name: 'variables',          remapMindId: true },
  { name: 'webhooks',           conflict: '(id)', remapMindId: true },
  { name: 'mind_shares',        conflict: '(id)', remapMindId: true },
];

/** Convert a dump value to the form PostgreSQL expects, per-column. */
function transformValue(
  column: string,
  value: unknown,
  cfg: TableConfig,
  mindIdMap: Map<string, string>,
): unknown {
  // mind_id remap
  if (cfg.remapMindId && column === 'mind_id' && typeof value === 'string') {
    return mindIdMap.get(value) ?? value;
  }

  // JSONB columns: SQLite stored them as TEXT containing a JSON string.
  // We return the JSON *string* (validated) and let the INSERT builder
  // append a `::jsonb` cast. (Passing a parsed JS array would make pg
  // serialize it as a PostgreSQL array literal `{a,b}`, which is NOT
  // valid JSON and would be rejected by the jsonb column.)
  if (cfg.jsonbColumns?.includes(column)) {
    if (value === null || value === undefined) return null;
    if (typeof value === 'string') {
      if (value.trim() === '') return '[]';
      try {
        JSON.parse(value); // validate — throws on bad JSON
        return value;       // return the original string, cast in SQL
      } catch {
        // Not valid JSON — wrap as a single-element array string
        console.warn(`[warn] ${cfg.name}.${column}: could not parse as JSON, wrapping: ${value.slice(0, 80)}`);
        return JSON.stringify([value]);
      }
    }
    // Already a parsed array/object — re-stringify
    return JSON.stringify(value);
  }

  // BYTEA columns: SQLite stored them as BLOB, JSON-serialized as {type:"Buffer",data:[…]}.
  if (cfg.byteaColumns?.includes(column)) {
    if (value === null || value === undefined) return null;
    if (typeof value === 'string') {
      // Some dumps may store base64 — try to detect. The known dump uses the
      // {type:"Buffer",data:[…]} shape, so this branch is a defensive fallback.
      return Buffer.from(value, 'base64');
    }
    if (Array.isArray(value)) {
      return Buffer.from(value);
    }
    if (typeof value === 'object' && value !== null && Array.isArray((value as any).data)) {
      return Buffer.from((value as any).data as number[]);
    }
    if (Buffer.isBuffer(value)) return value;
    throw new Error(`Unsupported BYTEA value shape for ${cfg.name}.${column}: ${typeof value}`);
  }

  return value;
}

/** Build & execute a batched multi-row INSERT … ON CONFLICT DO NOTHING. */
async function insertRows(
  client: PoolClient,
  cfg: TableConfig,
  rows: Record<string, unknown>[],
  mindIdMap: Map<string, string>,
): Promise<{ inserted: number; skipped: number }> {
  if (rows.length === 0) return { inserted: 0, skipped: 0 };

  // Collect the UNION of columns across all rows. JSON objects in a
  // well-formed dump share the same key set, but defensive unioning
  // protects against rows that were added at different schema versions
  // (e.g. cron_jobs.last_error was added by a runtime migration).
  const columnSet = new Set<string>();
  for (const row of rows) {
    for (const k of Object.keys(row)) columnSet.add(k);
  }
  const columns = [...columnSet];

  let inserted = 0;
  let skipped = 0;

  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const batch = rows.slice(i, i + BATCH_SIZE);
    const placeholders: string[] = [];
    const values: unknown[] = [];
    let placeholderIdx = 1;

    for (const row of batch) {
      const rowPh: string[] = [];
      for (const col of columns) {
        const v = transformValue(col, row[col], cfg, mindIdMap);
        values.push(v);
        // JSONB columns need an explicit cast because pg would otherwise
        // send a JS string as `unknown` and the column type is jsonb.
        // BYTEA columns accept Buffer natively (no cast needed).
        const cast = cfg.jsonbColumns?.includes(col) ? '::jsonb' : '';
        rowPh.push(`$${placeholderIdx++}${cast}`);
      }
      placeholders.push(`(${rowPh.join(', ')})`);
    }

    const conflictClause = cfg.conflict ? `ON CONFLICT ${cfg.conflict} DO NOTHING` : 'ON CONFLICT DO NOTHING';
    const sql =
      `INSERT INTO ${cfg.name} (${columns.join(', ')})\n` +
      `VALUES ${placeholders.join(', ')}\n` +
      conflictClause;

    const result = await client.query(sql, values);
    // result.rowCount = number of rows actually inserted (conflicts don't count)
    const got = result.rowCount ?? 0;
    inserted += got;
    skipped += batch.length - got;
  }

  return { inserted, skipped };
}

/** Reset a BIGSERIAL sequence to MAX(id) so future inserts don't collide. */
async function resetSequence(client: PoolClient, table: string, sequence: string): Promise<void> {
  const maxResult = await client.query(`SELECT MAX(id) AS max_id FROM ${table}`);
  const maxId = maxResult.rows[0]?.max_id;
  if (maxId === null || maxId === undefined) {
    // Table is empty — reset sequence to 1
    await client.query(`SELECT setval('${sequence}', 1, false)`);
    console.log(`[seq]  ${sequence} reset to 1 (table empty)`);
  } else {
    await client.query(`SELECT setval('${sequence}', $1, true)`, [maxId]);
    console.log(`[seq]  ${sequence} set to ${maxId} (max id in ${table})`);
  }
}

// =====================================================================
// Main
// =====================================================================

async function main(): Promise<void> {
  console.log('==========================================================');
  console.log(' Synapse SQLite → PostgreSQL migration');
  if (CHECK_EMPTY) {
    console.log(' Mode: --check-empty (probe only, no writes)');
  } else {
    console.log(` Mode: ${DRY_RUN ? 'DRY-RUN (will rollback)' : 'LIVE (committing)'}`);
  }
  console.log('==========================================================');

  // --- Connect to PostgreSQL -----------------------------------------
  console.log(`[info] Connecting to PostgreSQL…`);
  const pool = new Pool({
    connectionString: DB_URL,
    // PostgreSQL on the swarm overlay network can be slow to accept the
    // first connection during cold start. Be generous.
    connectionTimeoutMillis: 30_000,
    max: 4,
  });

  // Quick connectivity probe — fail fast with a helpful message.
  let probe;
  try {
    probe = await pool.query('SELECT version() AS v');
    console.log(`[info] Connected. ${probe.rows[0].v.split(',').slice(0, 2).join(',')}`);
  } catch (err) {
    console.error('[FATAL] Could not connect to PostgreSQL:', (err as Error).message);
    console.error('        DATABASE_URL =', DB_URL.replace(/:[^:@]+@/, ':***@'));
    await pool.end();
    process.exit(2);
  }

  // --check-empty mode: probe the users table and exit without writing.
  if (CHECK_EMPTY) {
    let empty: boolean;
    try {
      const r = await pool.query('SELECT COUNT(*)::int AS c FROM users');
      empty = (r.rows[0]?.c ?? 0) === 0;
    } catch (err) {
      // Table doesn't exist yet → treat as empty.
      const msg = (err as Error).message || '';
      if (msg.includes('does not exist') || msg.includes('relation') || msg.includes('schema')) {
        empty = true;
      } else {
        console.error('[check-empty] unexpected error:', msg);
        await pool.end();
        process.exit(2);
      }
    }
    await pool.end();
    console.log(`[check-empty] users table ${empty ? 'is empty' : 'has data'} — exit ${empty ? 0 : 1}`);
    process.exit(empty ? 0 : 1);
  }

  // --- Read the dump -------------------------------------------------
  const dumpPath = findFile('Recovery dump', DUMP_CANDIDATES);
  console.log(`[info] Reading dump (${(readFileSync(dumpPath).length / 1024 / 1024).toFixed(2)} MB)…`);
  const dumpRaw = readFileSync(dumpPath, 'utf-8');
  const dump = JSON.parse(dumpRaw) as Record<string, Record<string, unknown>[]>;
  console.log(`[info] Dump parsed. Tables present: ${Object.keys(dump).join(', ')}`);

  const client = await pool.connect();
  try {
    // --- Apply schema ------------------------------------------------
    if (SKIP_SCHEMA) {
      console.log('[info] SKIP_SCHEMA=1 — skipping schema.sql application.');
    } else {
      const schemaPath = findFile('Schema SQL', SCHEMA_CANDIDATES);
      const schemaSql = readFileSync(schemaPath, 'utf-8');
      console.log(`[info] Applying schema (${(schemaSql.length / 1024).toFixed(1)} KB)…`);
      // Optional extension — used by future fuzzy-search features. Failure
      // is non-fatal because the migration does not depend on it.
      try {
        await client.query('CREATE EXTENSION IF NOT EXISTS pg_trgm');
      } catch (extErr) {
        console.warn(`[warn] Could not create pg_trgm extension (non-fatal): ${(extErr as Error).message}`);
      }
      // Send the whole DDL as a simple-query (no params). node-postgres
      // supports multi-statement simple queries, and PostgreSQL parses
      // $$ … $$ function bodies correctly server-side.
      await client.query(schemaSql);
      console.log('[info] Schema applied.');
    }

    await client.query('BEGIN');

    // --- Import users ------------------------------------------------
    const usersRows = dump.users ?? [];
    if (usersRows.length > 0) {
      const r = await insertRows(client, TABLES.find(t => t.name === 'users')!, usersRows, new Map());
      console.log(`[import] users:           inserted=${r.inserted}, skipped=${r.skipped}`);
    }

    // --- Recreate the minds table -----------------------------------
    // The SQLite minds table was corrupt and could not be dumped. We
    // recreate ONE mind from known data and map every mind_id in the
    // dump onto it.
    const userEmailRow = (await client.query(
      'SELECT id FROM users WHERE email = $1',
      [KNOWN_MIND_USER_EMAIL],
    )).rows[0];
    if (!userEmailRow) {
      throw new Error(
        `User "${KNOWN_MIND_USER_EMAIL}" not found in users table. ` +
        'Import users before recreating the mind.',
      );
    }
    const mindUserId: string = userEmailRow.id;

    // Look up an existing mind by mind_key (idempotent re-run).
    const existingMind = (await client.query(
      'SELECT id FROM minds WHERE mind_key = $1',
      [KNOWN_MIND_KEY],
    )).rows[0];

    let newMindId: string;
    if (existingMind) {
      newMindId = existingMind.id;
      console.log(`[minds] Reusing existing mind id=${newMindId} (mind_key already present).`);
    } else {
      newMindId = randomUUID();
      const now = Math.floor(Date.now() / 1000);
      await client.query(
        `INSERT INTO minds (id, user_id, name, description, mind_key, created_at, last_access)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (id) DO NOTHING`,
        [
          newMindId,
          mindUserId,
          KNOWN_MIND_NAME,
          'Recreated from recovery_dump.json (SQLite minds table was corrupt)',
          KNOWN_MIND_KEY,
          now,
          now,
        ],
      );
      console.log(`[minds] Created new mind id=${newMindId} name="${KNOWN_MIND_NAME}" user=${mindUserId}`);
    }

    // --- Build the mind_id remap ------------------------------------
    // Collect every distinct mind_id present anywhere in the dump and
    // map them all onto the new (single) mind.
    const mindIdMap = new Map<string, string>();
    const scanTables = ['memories', 'agent_tasks', 'audit_log', 'cron_jobs', 'variables',
                        'memory_embeddings', 'webhooks', 'mind_shares'];
    for (const tbl of scanTables) {
      for (const row of dump[tbl] ?? []) {
        const mid = (row as any).mind_id;
        if (typeof mid === 'string' && !mindIdMap.has(mid)) {
          mindIdMap.set(mid, newMindId);
        }
      }
    }
    console.log(`[minds] Remapping ${mindIdMap.size} distinct mind_id(s) onto ${newMindId}:`);
    for (const [oldId, newId] of mindIdMap) {
      console.log(`          ${oldId} → ${newId}`);
    }

    // --- Import remaining tables ------------------------------------
    const summary: { table: string; dumped: number; inserted: number; skipped: number }[] = [];

    for (const cfg of TABLES) {
      if (cfg.skip) {
        summary.push({ table: cfg.name, dumped: -1, inserted: -1, skipped: -1 });
        continue;
      }
      let rows = dump[cfg.name] ?? [];
      const dumpedCount = rows.length;
      if (cfg.filterRows) {
        rows = await cfg.filterRows(client, rows);
      }
      const r = await insertRows(client, cfg, rows, mindIdMap);
      console.log(
        `[import] ${cfg.name.padEnd(20)} inserted=${String(r.inserted).padStart(5)}  ` +
        `skipped=${String(r.skipped).padStart(5)}  (dumped=${dumpedCount}` +
        `${rows.length !== dumpedCount ? `, filtered=${dumpedCount - rows.length}` : ''})`,
      );
      summary.push({ table: cfg.name, dumped: dumpedCount, inserted: r.inserted, skipped: r.skipped });

      // Reset sequence for BIGSERIAL tables
      if (cfg.sequence) {
        await resetSequence(client, cfg.name, cfg.sequence);
      }
    }

    // --- Rebuild FTS search vectors ---------------------------------
    console.log('[info] Rebuilding memories.search_vector via to_tsvector(english, …)');
    const ftsResult = await client.query(
      `UPDATE memories
          SET search_vector = to_tsvector('english',
               COALESCE(content, '') || ' ' || COALESCE(tags::text, ''))`,
    );
    console.log(`[info] search_vector rebuilt on ${ftsResult.rowCount} memory rows.`);

    // --- Verify counts ----------------------------------------------
    console.log('----------------------------------------------------------');
    console.log(' Verification — row counts in PostgreSQL vs. dump');
    console.log('----------------------------------------------------------');
    let mismatches = 0;
    for (const cfg of TABLES) {
      if (cfg.skip) continue;
      const dumped = dump[cfg.name]?.length ?? 0;
      const { rows: countRows } = await client.query(`SELECT COUNT(*)::int AS c FROM ${cfg.name}`);
      const dbCount = countRows[0].c;
      const ok = dbCount === dumped;
      if (!ok) mismatches++;
      console.log(
        `  ${cfg.name.padEnd(20)} dump=${String(dumped).padStart(5)}  db=${String(dbCount).padStart(5)}  ` +
        `${ok ? 'OK' : '*** MISMATCH ***'}`,
      );
    }

    // --- Commit or rollback -----------------------------------------
    if (DRY_RUN) {
      console.log('[info] DRY_RUN=1 — rolling back transaction.');
      await client.query('ROLLBACK');
    } else {
      console.log('[info] Committing transaction.');
      await client.query('COMMIT');
    }

    // --- Final summary ----------------------------------------------
    console.log('==========================================================');
    console.log(' Migration summary');
    console.log('==========================================================');
    console.log(` Mode:              ${DRY_RUN ? 'DRY-RUN (rolled back)' : 'LIVE (committed)'}`);
    console.log(` New mind id:       ${newMindId}`);
    console.log(` Mind remapped:     ${mindIdMap.size} source mind_id(s) → ${newMindId}`);
    console.log(` FTS rows rebuilt:  ${ftsResult.rowCount}`);
    console.log(` Count mismatches:  ${mismatches}`);
    console.log('');
    console.log(' Per-table imports:');
    for (const s of summary) {
      if (s.dumped === -1) {
        console.log(`   ${s.table.padEnd(20)} (skipped — handled specially)`);
      } else {
        console.log(
          `   ${s.table.padEnd(20)} dumped=${String(s.dumped).padStart(5)}  ` +
          `inserted=${String(s.inserted).padStart(5)}  skipped=${String(s.skipped).padStart(5)}`,
        );
      }
    }
    console.log('==========================================================');
    if (mismatches > 0) {
      console.error(`[WARN] ${mismatches} table(s) have a row-count mismatch. Investigate before going live.`);
      if (!DRY_RUN) process.exitCode = 1;
    } else {
      console.log('[OK] Migration completed successfully.');
    }
  } catch (err) {
    console.error('[ERROR] Migration failed:', (err as Error).message);
    console.error((err as Error).stack);
    try {
      await client.query('ROLLBACK');
    } catch { /* ignore — may not be in a transaction */ }
    process.exitCode = 3;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(err => {
  console.error('[FATAL] Uncaught error:', err);
  process.exit(99);
});
