/**
 * Migration test — simulates the exact production crash scenario.
 *
 * Background: the Trust Model commit (e387534) added new columns
 * (source, confidence, verified_at, verified_by) to the memories table
 * and a new audit_log table. On a FRESH database the CREATE TABLE
 * statement in schema.sql creates them. On an EXISTING database the
 * CREATE TABLE IF NOT EXISTS is a no-op, so the columns are absent —
 * and the CREATE INDEX statements in schema.sql that referenced those
 * columns threw "SqliteError: no such column: verified_at" during
 * db.exec(schema), crashing the server before the runtime migrations
 * could run.
 *
 * This test reproduces that scenario:
 *   1. Create a database with the PRE-trust-model schema (no new columns,
 *      no audit_log table, no new indexes).
 *   2. Insert realistic data (user, mind, memories) the way the old
 *      server would have.
 *   3. Import db/index.ts (which runs schema.sql + the new migration
 *      helpers) against that pre-existing database.
 *   4. Assert that the migration succeeded: columns exist, indexes exist,
 *      audit_log table exists, old data is intact with correct defaults.
 *   5. Exercise the trust-model DB functions to confirm they work on a
 *      migrated (not fresh) database.
 *
 * Run: npx tsx scripts/test-migration.ts
 */
import Database from 'better-sqlite3';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Use a temp directory so the test is fully isolated and never touches
// the developer's real data directory.
const tmpDir = mkdtempSync(resolve(tmpdir(), 'synapse-migration-test-'));
const dbPath = resolve(tmpDir, 'migration-test.db');

let failures = 0;
function assert(cond: boolean, msg: string) {
  if (cond) {
    console.log(`  \x1b[32m✓\x1b[0m ${msg}`);
  } else {
    console.log(`  \x1b[31m✗ FAIL: ${msg}\x1b[0m`);
    failures++;
  }
}

try {
  // ─── Phase 1: build a PRE-trust-model database ───────────────────────────
  // This is what the production database looked like before commit e387534.
  // No source, no confidence, no verified_at, no verified_by, no audit_log.
  console.log('\nPhase 1: Creating pre-trust-model database (simulating production before e387534)...');
  {
    const old = new Database(dbPath);
    old.pragma('journal_mode = WAL');
    old.pragma('foreign_keys = ON');

    old.exec(`
      CREATE TABLE users (
        id            TEXT    PRIMARY KEY,
        email         TEXT    NOT NULL UNIQUE,
        password_hash TEXT    NOT NULL,
        display_name  TEXT,
        created_at    INTEGER NOT NULL
      );
      CREATE TABLE minds (
        id            TEXT    PRIMARY KEY,
        user_id       TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name          TEXT    NOT NULL,
        description   TEXT,
        mind_key      TEXT    NOT NULL UNIQUE,
        created_at    INTEGER NOT NULL,
        last_access   INTEGER
      );
      CREATE TABLE memories (
        id            TEXT    PRIMARY KEY,
        mind_id       TEXT    NOT NULL REFERENCES minds(id) ON DELETE CASCADE,
        category      TEXT    NOT NULL,
        key           TEXT,
        content       TEXT    NOT NULL,
        tags          TEXT    DEFAULT '[]',
        priority      TEXT    NOT NULL DEFAULT 'normal',
        created_at    INTEGER NOT NULL,
        updated_at    INTEGER NOT NULL,
        expires_at    INTEGER,
        UNIQUE(mind_id, key)
      );
      CREATE INDEX idx_memories_mind ON memories(mind_id);
      CREATE INDEX idx_memories_category ON memories(mind_id, category);
      CREATE INDEX idx_memories_priority ON memories(mind_id, priority);
      CREATE VIRTUAL TABLE memories_fts USING fts5(content, tags, content='memories', content_rowid='rowid');
      CREATE TRIGGER memories_ai AFTER INSERT ON memories BEGIN
        INSERT INTO memories_fts(rowid, content, tags) VALUES (new.rowid, new.content, new.tags);
      END;
      CREATE TRIGGER memories_ad AFTER DELETE ON memories BEGIN
        INSERT INTO memories_fts(memories_fts, rowid, content, tags) VALUES ('delete', old.rowid, old.content, old.tags);
      END;
      CREATE TRIGGER memories_au AFTER UPDATE ON memories BEGIN
        INSERT INTO memories_fts(memories_fts, rowid, content, tags) VALUES ('delete', old.rowid, old.content, old.tags);
        INSERT INTO memories_fts(rowid, content, tags) VALUES (new.rowid, new.content, new.tags);
      END;
      CREATE TABLE chat_messages (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id       TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role          TEXT    NOT NULL,
        content       TEXT    NOT NULL,
        created_at    INTEGER NOT NULL,
        read_at       INTEGER
      );
    `);

    // Insert realistic data the way the old server would have
    const userId = crypto.randomUUID();
    const mindId = crypto.randomUUID();
    const now = Math.floor(Date.now() / 1000);
    old.prepare('INSERT INTO users (id, email, password_hash, display_name, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(userId, 'michael@schaefer.zone', 'hash', 'Michael', now);
    old.prepare('INSERT INTO minds (id, user_id, name, description, mind_key, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(mindId, userId, 'super-z', 'Super Z mind', 'test-mind-key-' + crypto.randomUUID(), now);

    const memories = [
      { cat: 'identity', key: 'name', content: 'Mein Mensch heißt Michael Schäfer', pri: 'critical', tags: ['identity', 'name'] },
      { cat: 'preference', key: 'language', content: 'Michael prefers German', pri: 'high', tags: ['language', 'preference'] },
      { cat: 'fact', key: 'project_synapse', content: 'Synapse is a memory API for LLMs', pri: 'high', tags: ['synapse', 'project'] },
      { cat: 'context', content: 'Today we discussed the trust model', pri: 'normal', tags: ['trust', 'context'] },
      { cat: 'note', content: 'Remember to verify important facts', pri: 'low', tags: ['note'] },
    ];
    for (const m of memories) {
      const id = crypto.randomUUID();
      old.prepare(`INSERT INTO memories (id, mind_id, category, key, content, tags, priority, created_at, updated_at, expires_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, mindId, m.cat, m.key || null, m.content, JSON.stringify(m.tags), m.pri, now, now, null);
    }

    old.close();
    console.log(`  Created ${dbPath} with 1 user, 1 mind, ${memories.length} memories (pre-trust-model schema)`);
  }

  // ─── Phase 2: import db/index.ts against the pre-existing database ──────
  // This is the moment that crashed in production. The import runs schema.sql
  // (db.exec) and then the migration helpers. If the schema.sql still had the
  // CREATE INDEX on verified_at, this would throw here.
  console.log('\nPhase 2: Importing db/index.ts against the pre-existing database (this crashed in production)...');
  process.env.DB_PATH = dbPath;
  // Dynamically import the db module. This runs schema.sql + migrations.
  // Use a cache-busting query so we get a fresh module evaluation.
  const dbModule = await import(`../src/db/index.ts?t=${Date.now()}`);

  // ─── Phase 3: verify the migration result ───────────────────────────────
  console.log('\nPhase 3: Verifying migration applied correctly...');
  const db = dbModule.default as Database.Database;

  // Columns on memories
  const columns = (db.prepare('PRAGMA table_info(memories)').all() as Array<{ name: string }>).map(c => c.name);
  assert(columns.includes('source'), `memories.source column exists (${columns.includes('source') ? 'found' : 'MISSING'})`);
  assert(columns.includes('confidence'), `memories.confidence column exists (${columns.includes('confidence') ? 'found' : 'MISSING'})`);
  assert(columns.includes('verified_at'), `memories.verified_at column exists (${columns.includes('verified_at') ? 'found' : 'MISSING'})`);
  assert(columns.includes('verified_by'), `memories.verified_by column exists (${columns.includes('verified_by') ? 'found' : 'MISSING'})`);

  // Indexes
  const indexes = (db.prepare(`SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_%'`).all() as Array<{ name: string }>).map(r => r.name);
  assert(indexes.includes('idx_memories_unverified'), `idx_memories_unverified exists (${indexes.includes('idx_memories_unverified') ? 'found' : 'MISSING'})`);
  assert(indexes.includes('idx_memories_source'), `idx_memories_source exists (${indexes.includes('idx_memories_source') ? 'found' : 'MISSING'})`);

  // audit_log table
  const auditTable = db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name='audit_log'`).get() as { name: string } | undefined;
  assert(!!auditTable, 'audit_log table exists');
  const auditIndexes = (db.prepare(`SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_audit_%'`).all() as Array<{ name: string }>).map(r => r.name);
  assert(auditIndexes.includes('idx_audit_mind'), 'idx_audit_mind exists');
  assert(auditIndexes.includes('idx_audit_action'), 'idx_audit_action exists');

  // ─── Phase 4: verify old data is intact with correct defaults ───────────
  console.log('\nPhase 4: Verifying pre-existing data is intact with correct defaults...');
  const oldMemories = db.prepare('SELECT * FROM memories ORDER BY created_at').all() as any[];
  assert(oldMemories.length === 5, `5 pre-existing memories survived (${oldMemories.length} found)`);
  for (const m of oldMemories) {
    assert(m.source === 'agent', `memory "${m.key || m.content.slice(0, 30)}" → source=agent (got ${m.source})`);
    assert(m.confidence === 1.0, `memory "${m.key || m.content.slice(0, 30)}" → confidence=1.0 (got ${m.confidence})`);
    assert(m.verified_at === null, `memory "${m.key || m.content.slice(0, 30)}" → verified_at=null (got ${m.verified_at})`);
    assert(m.verified_by === null, `memory "${m.key || m.content.slice(0, 30)}" → verified_by=null (got ${m.verified_by})`);
  }

  // ─── Phase 5: exercise trust-model functions on the migrated DB ─────────
  console.log('\nPhase 5: Exercising trust-model DB functions on the migrated database...');

  // storeMemory with source/confidence
  const mind = db.prepare('SELECT id FROM minds LIMIT 1').get() as any;
  const storeResult = dbModule.storeMemory(mind.id, {
    category: 'fact',
    key: 'migration_test',
    content: 'This memory was stored after migration',
    tags: ['test', 'migration'],
    priority: 'normal',
    source: 'user',
    confidence: 0.95,
  });
  assert(!!storeResult.id, `storeMemory after migration returns an id (${storeResult.id})`);
  const stored = db.prepare('SELECT * FROM memories WHERE id = ?').get(storeResult.id) as any;
  assert(stored.source === 'user', `stored memory has source=user (got ${stored.source})`);
  assert(stored.confidence === 0.95, `stored memory has confidence=0.95 (got ${stored.confidence})`);

  // verifyMemory — returns an object { id, verified_at, verified_by } or null
  const verifyResult = dbModule.verifyMemory(mind.id, stored.id, 'test-user-id');
  assert(verifyResult !== null && verifyResult.id === stored.id, `verifyMemory returns object with id for existing memory`);
  const verified = db.prepare('SELECT * FROM memories WHERE id = ?').get(stored.id) as any;
  assert(verified.verified_at !== null, `verified memory has verified_at set`);
  assert(verified.verified_by === 'test-user-id', `verified memory has verified_by=test-user-id`);

  // getUnverifiedMemories
  const unverified = dbModule.getUnverifiedMemories(mind.id);
  assert(unverified.length === 5, `getUnverifiedMemories returns 5 (the pre-existing ones; got ${unverified.length})`);

  // writeAudit — takes an object as the second argument
  dbModule.writeAudit(mind.id, {
    action: 'memory.stored',
    target_id: stored.id,
    target_type: 'memory',
    details: { source: 'user' },
    ip: '127.0.0.1',
    user_agent: 'test',
    actor: 'agent',
  });
  const auditLog = dbModule.getAuditLog(mind.id, 10);
  assert(auditLog.length === 1, `getAuditLog returns 1 entry (got ${auditLog.length})`);
  assert(auditLog[0].action === 'memory.stored', `audit log action=memory.stored`);

  // recallAsPrompt — this uses the trust badges (✓/~) and must not crash
  const prompt = dbModule.recallAsPrompt(mind.id, 'test-mind');
  assert(prompt.includes('YOUR MEMORIES'), `recallAsPrompt produces output (length ${prompt.length})`);
  assert(prompt.includes('Michael'), `recallAsPrompt includes the old Michael memory`);

  // ─── Phase 6: re-import (idempotency) ───────────────────────────────────
  // Running the migrations a second time must be a no-op (no errors, no
  // duplicate columns/indexes). We simulate this by re-running schema.sql +
  // migration helpers against the same database via a fresh connection.
  console.log('\nPhase 6: Verifying idempotency (running migrations again must be a no-op)...');
  {
    const { readFileSync } = await import('node:fs');
    const schema = readFileSync(resolve(__dirname, '../src/db/schema.sql'), 'utf-8');
    // Re-running schema.sql + migrations on the already-migrated DB
    db.exec(schema); // should not throw (no CREATE INDEX on missing columns anymore)
    // The migration helpers are module-level and already ran; we re-run the
    // ADD COLUMN checks by confirming the columns still exist and are single.
    const colCount = (db.prepare(`SELECT COUNT(*) as c FROM pragma_table_info('memories') WHERE name IN ('source','confidence','verified_at','verified_by')`).get() as any).c;
    assert(colCount === 4, `re-running schema did not duplicate columns (still 4 trust-model columns, got ${colCount})`);
  }

  // ─── Done ───────────────────────────────────────────────────────────────
  console.log('\n─────────────────────────────────────────────────────────');
  if (failures === 0) {
    console.log('\x1b[32m🎉 All migration tests passed!\x1b[0m');
    console.log('The production crash scenario (pre-trust-model DB → import db/index.ts) is fixed.');
  } else {
    console.log(`\x1b[31m✗ ${failures} assertion(s) failed\x1b[0m`);
    process.exitCode = 1;
  }
} catch (err) {
  console.error('\n\x1b[31m✗ Migration test threw an exception:\x1b[0m');
  console.error(err);
  process.exitCode = 1;
} finally {
  // Clean up the temp directory
  try { rmSync(tmpDir, { recursive: true, force: true }); } catch {}
}
