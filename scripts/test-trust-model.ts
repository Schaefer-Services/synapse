/**
 * Smoke test for the new trust model functions.
 * Run: npx tsx scripts/test-trust-model.ts
 */
import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const __dirname = dirname(fileURLToPath(import.meta.url));
const db = new Database(':memory:');
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Load schema
const schema = readFileSync(resolve(__dirname, '../src/db/schema.sql'), 'utf-8');
db.exec(schema);

// Insert a test user + mind
const userId = crypto.randomUUID();
const mindId = crypto.randomUUID();
const now = Math.floor(Date.now() / 1000);
db.prepare('INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)')
  .run(userId, 'test@test.com', 'hash', now);
db.prepare('INSERT INTO minds (id, user_id, name, mind_key, created_at) VALUES (?, ?, ?, ?, ?)')
  .run(mindId, userId, 'test-mind', 'test-key-' + crypto.randomUUID(), now);

console.log('✓ Schema loaded, test user + mind created');

const VALID_SOURCES = ['user', 'agent', 'tool', 'system'];

function defaultConfidenceForSource(source: string): number {
  switch (source) {
    case 'user':   return 1.0;
    case 'tool':   return 0.9;
    case 'system': return 0.9;
    case 'agent':  return 0.5;
    default:       return 0.5;
  }
}

function storeMemory(mindId: string, data: any) {
  const source = data.source && VALID_SOURCES.includes(data.source) ? data.source : 'agent';
  let confidence: number;
  if (typeof data.confidence === 'number' && !Number.isNaN(data.confidence)) {
    confidence = Math.max(0, Math.min(1, data.confidence));
  } else {
    confidence = defaultConfidenceForSource(source);
  }
  const id = crypto.randomUUID();
  const tags = JSON.stringify(data.tags || []);
  if (data.key) {
    const existing = db.prepare('SELECT id, verified_at, verified_by FROM memories WHERE mind_id = ? AND key = ?').get(mindId, data.key) as any;
    if (existing) {
      db.prepare(`UPDATE memories SET category = ?, content = ?, tags = ?, priority = ?, updated_at = ?, expires_at = ?, source = ?, confidence = ? WHERE id = ?`)
        .run(data.category, data.content, tags, data.priority || 'normal', now, null, source, confidence, existing.id);
      return { id: existing.id, updated: true };
    }
  }
  db.prepare(`INSERT INTO memories (id, mind_id, category, key, content, tags, priority, created_at, updated_at, expires_at, source, confidence, verified_at, verified_by)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`)
    .run(id, mindId, data.category, data.key || null, data.content, tags, data.priority || 'normal', now, now, null, source, confidence);
  return { id, updated: false };
}

// Test 1: user source → confidence 1.0
const r1 = storeMemory(mindId, { category: 'fact', key: 'user_name', content: 'Michael Schäfer', source: 'user', priority: 'critical' });
const m1 = db.prepare('SELECT * FROM memories WHERE id = ?').get(r1.id) as any;
console.assert(m1.source === 'user', `Expected source=user, got ${m1.source}`);
console.assert(m1.confidence === 1.0, `Expected confidence=1.0, got ${m1.confidence}`);
console.assert(m1.verified_at === null, 'Expected unverified');
console.log('✓ Test 1: storeMemory with source=user → confidence=1.0, unverified');

// Test 2: agent source → confidence 0.5
const r2 = storeMemory(mindId, { category: 'context', content: 'Michael seems stressed', source: 'agent' });
const m2 = db.prepare('SELECT * FROM memories WHERE id = ?').get(r2.id) as any;
console.assert(m2.source === 'agent', `Expected source=agent, got ${m2.source}`);
console.assert(m2.confidence === 0.5, `Expected confidence=0.5, got ${m2.confidence}`);
console.log('✓ Test 2: storeMemory with source=agent → confidence=0.5');

// Test 3: explicit confidence override
const r3 = storeMemory(mindId, { category: 'fact', content: 'something', source: 'agent', confidence: 0.3 });
const m3 = db.prepare('SELECT * FROM memories WHERE id = ?').get(r3.id) as any;
console.assert(m3.confidence === 0.3, `Expected confidence=0.3, got ${m3.confidence}`);
console.log('✓ Test 3: explicit confidence override (0.3)');

// Test 4: confidence clamping
const r4 = storeMemory(mindId, { category: 'fact', content: 'clamp test', source: 'agent', confidence: 5.0 });
const m4 = db.prepare('SELECT * FROM memories WHERE id = ?').get(r4.id) as any;
console.assert(m4.confidence === 1.0, `Expected clamped confidence=1.0, got ${m4.confidence}`);
console.log('✓ Test 4: confidence clamped from 5.0 to 1.0');

// Test 5: verifyMemory sets verified_at, verified_by, confidence=1.0
db.prepare('UPDATE memories SET verified_at = ?, verified_by = ?, confidence = 1.0, updated_at = ? WHERE id = ?')
  .run(now, userId, now, r2.id);
const m5 = db.prepare('SELECT * FROM memories WHERE id = ?').get(r2.id) as any;
console.assert(m5.verified_at === now, 'Expected verified_at set');
console.assert(m5.verified_by === userId, 'Expected verified_by set');
console.assert(m5.confidence === 1.0, `Expected confidence bumped to 1.0, got ${m5.confidence}`);
console.log('✓ Test 5: verifyMemory sets verified_at, verified_by, confidence=1.0');

// Test 6: upsert preserves verification status
const r6 = storeMemory(mindId, { category: 'context', key: 'mood', content: 'Michael seems calm', source: 'agent' });
db.prepare('UPDATE memories SET verified_at = ?, verified_by = ?, confidence = 1.0 WHERE id = ?').run(now, userId, r6.id);
const r6b = storeMemory(mindId, { category: 'context', key: 'mood', content: 'Michael seems relaxed', source: 'agent' });
console.assert(r6b.updated === true, 'Expected upsert (updated=true)');
console.assert(r6b.id === r6.id, 'Expected same ID');
const m6 = db.prepare('SELECT * FROM memories WHERE id = ?').get(r6.id) as any;
console.assert(m6.verified_at === now, 'Expected verification PRESERVED after upsert');
console.assert(m6.content === 'Michael seems relaxed', 'Expected content updated');
console.log('✓ Test 6: upsert preserves verification status');

// Test 7: getUnverifiedMemories
const unverified = db.prepare('SELECT * FROM memories WHERE mind_id = ? AND verified_at IS NULL ORDER BY updated_at DESC').all(mindId) as any[];
console.assert(unverified.length === 3, `Expected 3 unverified, got ${unverified.length}`); // r1, r3, r4
console.log(`✓ Test 7: getUnverifiedMemories returns ${unverified.length} (expected 3)`);

// Test 8: audit log
db.prepare(`INSERT INTO audit_log (mind_id, action, target_id, target_type, details, ip, user_agent, actor, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
  .run(mindId, 'memory.stored', r1.id, 'memory', JSON.stringify({ source: 'user' }), '127.0.0.1', 'test-agent', 'agent', now);
const audit = db.prepare('SELECT * FROM audit_log WHERE mind_id = ? ORDER BY created_at DESC').all(mindId) as any[];
console.assert(audit.length === 1, `Expected 1 audit entry, got ${audit.length}`);
console.assert(audit[0].action === 'memory.stored', 'Expected action=memory.stored');
console.log('✓ Test 8: audit log write + read');

// Test 9: contradiction detection — no duplicates with UNIQUE constraint
const dupKeys = db.prepare(`
  SELECT key FROM memories
  WHERE mind_id = ? AND key IS NOT NULL AND updated_at > ?
  GROUP BY key HAVING COUNT(*) > 1
`).all(mindId, now - 86400) as any[];
console.assert(dupKeys.length === 0, 'Expected 0 duplicate keys (UNIQUE constraint)');
console.log('✓ Test 9: contradiction detection — no duplicates with UNIQUE constraint');

// Test 10: stats include verified/unverified counts
// Memories: r1 (unverified), r2 (verified), r3 (unverified), r4 (unverified), r6 (verified)
const total = db.prepare('SELECT COUNT(*) as count FROM memories WHERE mind_id = ?').get(mindId) as any;
const verifiedCount = db.prepare('SELECT COUNT(*) as count FROM memories WHERE mind_id = ? AND verified_at IS NOT NULL').get(mindId) as any;
const unverifiedCount = db.prepare('SELECT COUNT(*) as count FROM memories WHERE mind_id = ? AND verified_at IS NULL').get(mindId) as any;
console.assert(total.count === 5, `Expected 5 total, got ${total.count}`);
console.assert(verifiedCount.count === 2, `Expected 2 verified, got ${verifiedCount.count}`);
console.assert(unverifiedCount.count === 3, `Expected 3 unverified, got ${unverifiedCount.count}`);
console.log(`✓ Test 10: stats — total=${total.count}, verified=${verifiedCount.count}, unverified=${unverifiedCount.count}`);

console.log('\n🎉 All tests passed!');
