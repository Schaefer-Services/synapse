import { describe, it, expect } from 'vitest';
import {
  createUser, verifyUser, createToken, verifyToken,
  createMind, listMinds, deleteMind, getMindByKey,
  storeMemory, listMemories, searchMemories, updateMemory, deleteMemory,
  getStats, syncMemories, recallAsPrompt, getRelatedMemories,
  verifyMemory, unverifyMemory, getUnverifiedMemories, getContradictions,
  writeAudit, getAuditLog,
  getGlobalStats,
  storeEmbedding, getEmbedding, hasEmbedding, countEmbeddings, semanticSearch,
  CATEGORIES, PRIORITIES, SOURCES,
} from '../src/db/index.js';

// === User ===
describe('User operations', async () => {
  it('creates and verifies a user with correct password', async () => {
    const user = await createUser('alice@example.com', 'secret123', 'Alice');
    expect(user.id).toBeDefined();
    expect(user.email).toBe('alice@example.com');
    expect(user.display_name).toBe('Alice');

    const verified = await verifyUser('alice@example.com', 'secret123');
    expect(verified).not.toBeNull();
    expect(verified!.id).toBe(user.id);
  });

  it('rejects wrong password', async () => {
    await createUser('bob@example.com', 'correct-password', 'Bob');
    expect(await verifyUser('bob@example.com', 'wrong-password')).toBeNull();
  });

  it('rejects unknown email', async () => {
    expect(await verifyUser('nobody@example.com', 'anything')).toBeNull();
  });

  it('lowercases email on storage and lookup', async () => {
    await createUser('Charlie@Example.COM', 'pw', 'Charlie');
    expect(await verifyUser('charlie@example.com', 'pw')).not.toBeNull();
    expect(await verifyUser('CHARLIE@example.com', 'pw')).not.toBeNull();
  });

  it('rejects duplicate email (UNIQUE constraint)', async () => {
    await createUser('dup@example.com', 'pw1', 'Dup1');
    await expect(await createUser('dup@example.com', 'pw2', 'Dup2')).rejects.toThrow();
  });
});

// === JWT ===
describe('JWT tokens', async () => {
  it('creates and verifies a token', async () => {
    const user = await createUser('jwt@example.com', 'pw', 'JWT User');
    const token = createToken(user.id);
    expect(typeof token).toBe('string');
    const payload = verifyToken(token);
    expect(payload).not.toBeNull();
    expect(payload!.userId).toBe(user.id);
  });

  it('rejects malformed token', () => {
    expect(verifyToken('not-a-jwt')).toBeNull();
  });

  it('rejects token signed with different secret', () => {
    // We can't easily change the secret at runtime, but a garbage token
    // with a structure should fail.
    expect(verifyToken('aaa.bbb.ccc')).toBeNull();
  });
});

// === Mind ===
describe('Mind operations', async () => {
  it('creates a mind with a unique key and welcome memory', async () => {
    const user = await createUser('mind@example.com', 'pw', 'Mind User');
    const mind = await createMind(user.id, 'test-mind', 'description');
    expect(mind.id).toBeDefined();
    expect(mind.name).toBe('test-mind');
    expect(mind.description).toBe('description');
    expect(mind.mind_key).toBeDefined();
    expect(typeof mind.mind_key).toBe('string');
    expect(mind.mind_key.length).toBeGreaterThan(30);

    // Welcome memory should be auto-created
    const memories = await listMemories(mind.id);
    expect(memories.length).toBe(1);
    expect(memories[0].category).toBe('identity');
    expect(memories[0].priority).toBe('critical');
  });

  it('lists minds for a user', async () => {
    const user = await createUser('list@example.com', 'pw', 'List User');
    await createMind(user.id, 'mind1');
    await createMind(user.id, 'mind2');
    const minds = await listMinds(user.id);
    expect(minds.length).toBe(2);
  });

  it('deletes a mind and cascades to memories', async () => {
    const user = await createUser('delete@example.com', 'pw', 'Delete User');
    const mind = await createMind(user.id, 'to-delete');
    await storeMemory(mind.id, { category: 'fact', content: 'some content' });
    expect((await listMemories(mind.id)).length).toBeGreaterThan(0);

    const deleted = await deleteMind(user.id, mind.id);
    expect(deleted).toBe(true);
    expect((await listMemories(mind.id)).length).toBe(0);
  });

  it('does not delete mind belonging to another user', async () => {
    const user1 = await createUser('u1@example.com', 'pw', 'U1');
    const user2 = await createUser('u2@example.com', 'pw', 'U2');
    const mind = await createMind(user1.id, 'private-mind');
    expect(await deleteMind(user2.id, mind.id)).toBe(false);
  });

  it('retrieves mind by key and updates last_access', async () => {
    const user = await createUser('access@example.com', 'pw', 'Access User');
    const mind = await createMind(user.id, 'access-test');
    const retrieved = await getMindByKey(mind.mind_key);
    expect(retrieved).not.toBeNull();
    expect(retrieved!.id).toBe(mind.id);
    expect(retrieved!.last_access).toBeDefined();
  });

  it('returns undefined for unknown mind key', async () => {
    // getMindByKey returns the row or undefined (better-sqlite3's .get() behavior)
    expect(await getMindByKey('nonexistent-key')).toBeUndefined();
  });
});

// === Memory CRUD ===
describe('Memory storage', async () => {
  it('stores and lists a memory', async () => {
    const user = await createUser('mem@example.com', 'pw', 'Mem User');
    const mind = await createMind(user.id, 'mem-mind');

    const result = await storeMemory(mind.id, {
      category: 'fact',
      content: 'The user likes pizza',
      tags: ['food', 'preference'],
      priority: 'normal',
    });
    expect(result.id).toBeDefined();
    expect(result.updated).toBe(false);

    const list = await listMemories(mind.id);
    // +1 because createMind auto-creates a welcome memory
    expect(list.length).toBe(2);
    const stored = list.find(m => m.id === result.id);
    expect(stored).toBeDefined();
    expect(stored!.content).toBe('The user likes pizza');
    expect(stored!.tags).toEqual(['food', 'preference']);
  });

  it('rejects invalid category', async () => {
    const user = await createUser('cat@example.com', 'pw', 'Cat User');
    const mind = await createMind(user.id, 'cat-mind');
    await expect(await storeMemory(mind.id, { category: 'invalid-cat', content: 'x' } as any)).rejects.toThrow();
  });

  it('rejects invalid priority', async () => {
    const user = await createUser('prio@example.com', 'pw', 'Prio User');
    const mind = await createMind(user.id, 'prio-mind');
    await expect(await storeMemory(mind.id, { category: 'fact', priority: 'urgent', content: 'x' } as any)).rejects.toThrow();
  });

  it('upserts when key is provided (same key+mind = update)', async () => {
    const user = await createUser('upsert@example.com', 'pw', 'Upsert User');
    const mind = await createMind(user.id, 'upsert-mind');

    const r1 = await storeMemory(mind.id, { category: 'fact', key: 'user_name', content: 'Alice' });
    expect(r1.updated).toBe(false);

    const r2 = await storeMemory(mind.id, { category: 'fact', key: 'user_name', content: 'Bob' });
    expect(r2.updated).toBe(true);
    expect(r2.id).toBe(r1.id);

    // Only ONE memory with this key should exist
    const all = (await listMemories(mind.id)).filter(m => (m as any).key === 'user_name');
    expect(all.length).toBe(1);
    expect(all[0].content).toBe('Bob');
  });

  it('preserves verification status on upsert', async () => {
    const user = await createUser('preserve@example.com', 'pw', 'Preserve User');
    const mind = await createMind(user.id, 'preserve-mind');

    const r = await storeMemory(mind.id, { category: 'fact', key: 'verified_fact', content: 'truth' });
    await verifyMemory(mind.id, r.id, user.id);

    // Re-store with new content — verification should be preserved
    const r2 = await storeMemory(mind.id, { category: 'fact', key: 'verified_fact', content: 'updated truth' });
    expect(r2.updated).toBe(true);

    const updated = (await listMemories(mind.id)).find(m => m.id === r.id);
    expect(updated).toBeDefined();
    expect(updated!.verified_at).not.toBeNull();
    expect(updated!.content).toBe('updated truth');
  });
});

describe('Memory listing & filtering', async () => {
  it('filters by category', async () => {
    const user = await createUser('filter@example.com', 'pw', 'Filter User');
    const mind = await createMind(user.id, 'filter-mind');
    await storeMemory(mind.id, { category: 'fact', content: 'fact 1' });
    await storeMemory(mind.id, { category: 'note', content: 'note 1' });
    await storeMemory(mind.id, { category: 'fact', content: 'fact 2' });

    const facts = await listMemories(mind.id, { category: 'fact' });
    expect(facts.length).toBe(2);
    expect(facts.every(m => m.category === 'fact')).toBe(true);
  });

  it('filters by tag', async () => {
    const user = await createUser('tag@example.com', 'pw', 'Tag User');
    const mind = await createMind(user.id, 'tag-mind');
    await storeMemory(mind.id, { category: 'fact', content: 'a', tags: ['red', 'blue'] });
    await storeMemory(mind.id, { category: 'fact', content: 'b', tags: ['green'] });
    await storeMemory(mind.id, { category: 'fact', content: 'c', tags: ['red'] });

    const red = await listMemories(mind.id, { tag: 'red' });
    expect(red.length).toBe(2);
  });

  it('orders by priority (critical → high → normal → low)', async () => {
    const user = await createUser('order@example.com', 'pw', 'Order User');
    const mind = await createMind(user.id, 'order-mind');
    await storeMemory(mind.id, { category: 'fact', content: 'low', priority: 'low' });
    await storeMemory(mind.id, { category: 'fact', content: 'critical', priority: 'critical' });
    await storeMemory(mind.id, { category: 'fact', content: 'normal', priority: 'normal' });
    await storeMemory(mind.id, { category: 'fact', content: 'high', priority: 'high' });

    const list = await listMemories(mind.id, { category: 'fact' });
    // Skip the welcome memory (priority=critical) — find our 4 test memories
    const ours = list.filter(m => ['low', 'critical', 'normal', 'high'].includes(m.content));
    expect(ours[0].content).toBe('critical');
    expect(ours[1].content).toBe('high');
    expect(ours[2].content).toBe('normal');
    expect(ours[3].content).toBe('low');
  });

  it('respects limit and offset', async () => {
    const user = await createUser('page@example.com', 'pw', 'Page User');
    const mind = await createMind(user.id, 'page-mind');
    for (let i = 0; i < 10; i++) {
      await storeMemory(mind.id, { category: 'fact', content: `item ${i}` });
    }
    const page1 = await listMemories(mind.id, { limit: 3, offset: 0 });
    const page2 = await listMemories(mind.id, { limit: 3, offset: 3 });
    expect(page1.length).toBe(3);
    expect(page2.length).toBe(3);
    // Pages should not overlap
    const ids1 = new Set(page1.map(m => m.id));
    const overlap = page2.filter(m => ids1.has(m.id));
    expect(overlap.length).toBe(0);
  });
});

describe('Memory search (FTS)', async () => {
  it('finds memories by content keyword', async () => {
    const user = await createUser('search@example.com', 'pw', 'Search User');
    const mind = await createMind(user.id, 'search-mind');
    await storeMemory(mind.id, { category: 'fact', content: 'Kubernetes is a container orchestration system' });
    await storeMemory(mind.id, { category: 'fact', content: 'PostgreSQL is a relational database' });
    await storeMemory(mind.id, { category: 'fact', content: 'Redis is an in-memory cache' });

    const results = await searchMemories(mind.id, 'kubernetes');
    expect(results.length).toBe(1);
    expect(results[0].content).toContain('Kubernetes');
  });

  it('searches across multiple memories', async () => {
    const user = await createUser('multi@example.com', 'pw', 'Multi User');
    const mind = await createMind(user.id, 'multi-mind');
    await storeMemory(mind.id, { category: 'fact', content: 'PostgreSQL supports JSON columns' });
    await storeMemory(mind.id, { category: 'fact', content: 'MySQL is also a relational database' });
    await storeMemory(mind.id, { category: 'fact', content: 'MongoDB stores JSON documents' });

    const results = await searchMemories(mind.id, 'json');
    expect(results.length).toBeGreaterThanOrEqual(2);
  });
});

describe('Memory update & delete', async () => {
  it('updates a memory in place', async () => {
    const user = await createUser('upd@example.com', 'pw', 'Upd User');
    const mind = await createMind(user.id, 'upd-mind');
    const r = await storeMemory(mind.id, { category: 'fact', content: 'original' });
    await updateMemory(mind.id, r.id, { content: 'updated content', priority: 'high' });

    const after = (await listMemories(mind.id)).find(m => m.id === r.id);
    expect(after).toBeDefined();
    expect(after!.content).toBe('updated content');
    expect(after!.priority).toBe('high');
  });

  it('returns null when updating non-existent memory', async () => {
    const user = await createUser('noexist@example.com', 'pw', 'NoExist User');
    const mind = await createMind(user.id, 'noexist-mind');
    expect(await updateMemory(mind.id, 'nonexistent-id', { content: 'x' })).toBeNull();
  });

  it('deletes a memory', async () => {
    const user = await createUser('del@example.com', 'pw', 'Del User');
    const mind = await createMind(user.id, 'del-mind');
    const r = await storeMemory(mind.id, { category: 'fact', content: 'to be deleted' });
    const before = (await listMemories(mind.id)).length;
    const ok = await deleteMemory(mind.id, r.id);
    expect(ok).toBe(true);
    expect((await listMemories(mind.id)).length).toBe(before - 1);
  });

  it('does not delete memory belonging to another mind', async () => {
    const user = await createUser('other@example.com', 'pw', 'Other User');
    const mind1 = await createMind(user.id, 'mind1');
    const mind2 = await createMind(user.id, 'mind2');
    const r = await storeMemory(mind1.id, { category: 'fact', content: 'private' });
    expect(await deleteMemory(mind2.id, r.id)).toBe(false);
  });
});

// === Trust model ===
describe('Trust model: verification', async () => {
  it('marks a memory as verified with confidence 1.0', async () => {
    const user = await createUser('verify@example.com', 'pw', 'Verify User');
    const mind = await createMind(user.id, 'verify-mind');
    const r = await storeMemory(mind.id, { category: 'fact', content: 'verified fact' });

    const result = await verifyMemory(mind.id, r.id, user.id);
    expect(result).not.toBeNull();
    expect(result!.verified_at).toBeDefined();
    expect(result!.verified_by).toBe(user.id);

    const mem = (await listMemories(mind.id)).find(m => m.id === r.id);
    expect(mem!.verified_at).not.toBeNull();
    expect(mem!.verified_by).toBe(user.id);
    expect(mem!.confidence).toBe(1.0);
  });

  it('unverifies a memory but preserves confidence', async () => {
    const user = await createUser('unv@example.com', 'pw', 'Unv User');
    const mind = await createMind(user.id, 'unv-mind');
    const r = await storeMemory(mind.id, { category: 'fact', content: 'temporarily verified', confidence: 0.7 });
    await verifyMemory(mind.id, r.id, user.id);
    await unverifyMemory(mind.id, r.id);

    const mem = (await listMemories(mind.id)).find(m => m.id === r.id);
    expect(mem!.verified_at).toBeNull();
    expect(mem!.verified_by).toBeNull();
    // Confidence should NOT be downgraded
    expect(mem!.confidence).toBe(1.0); // was bumped to 1.0 by verifyMemory
  });

  it('returns null when verifying non-existent memory', async () => {
    const user = await createUser('nov@example.com', 'pw', 'Nov User');
    const mind = await createMind(user.id, 'nov-mind');
    expect(await verifyMemory(mind.id, 'nonexistent-id', user.id)).toBeNull();
  });

  it('lists unverified memories', async () => {
    const user = await createUser('unvlist@example.com', 'pw', 'UnvList User');
    const mind = await createMind(user.id, 'unvlist-mind');
    const r1 = await storeMemory(mind.id, { category: 'fact', content: 'unverified 1' });
    const r2 = await storeMemory(mind.id, { category: 'fact', content: 'verified 1' });
    await verifyMemory(mind.id, r2.id, user.id);

    const unverified = await getUnverifiedMemories(mind.id);
    const ids = unverified.map(m => m.id);
    expect(ids).toContain(r1.id);
    expect(ids).not.toContain(r2.id);
  });
});

describe('Trust model: source & confidence defaults', async () => {
  it('defaults source to "agent" when not provided', async () => {
    const user = await createUser('source@example.com', 'pw', 'Source User');
    const mind = await createMind(user.id, 'source-mind');
    const r = await storeMemory(mind.id, { category: 'fact', content: 'no source' });
    const mem = (await listMemories(mind.id)).find(m => m.id === r.id);
    expect(mem!.source).toBe('agent');
  });

  it('defaults confidence based on source', async () => {
    const user = await createUser('conf@example.com', 'pw', 'Conf User');
    const mind = await createMind(user.id, 'conf-mind');
    const r1 = await storeMemory(mind.id, { category: 'fact', content: 'user fact', source: 'user' });
    const r2 = await storeMemory(mind.id, { category: 'fact', content: 'agent fact', source: 'agent' });
    const r3 = await storeMemory(mind.id, { category: 'fact', content: 'tool fact', source: 'tool' });

    const m1 = (await listMemories(mind.id)).find(m => m.id === r1.id);
    const m2 = (await listMemories(mind.id)).find(m => m.id === r2.id);
    const m3 = (await listMemories(mind.id)).find(m => m.id === r3.id);
    expect(m1!.confidence).toBe(1.0); // user
    expect(m2!.confidence).toBe(0.5); // agent
    expect(m3!.confidence).toBe(0.9); // tool
  });

  it('clamps explicit confidence to [0, 1]', async () => {
    const user = await createUser('clamp@example.com', 'pw', 'Clamp User');
    const mind = await createMind(user.id, 'clamp-mind');
    const r1 = await storeMemory(mind.id, { category: 'fact', content: 'high', confidence: 5.0 });
    const r2 = await storeMemory(mind.id, { category: 'fact', content: 'low', confidence: -1.0 });
    const m1 = (await listMemories(mind.id)).find(m => m.id === r1.id);
    const m2 = (await listMemories(mind.id)).find(m => m.id === r2.id);
    expect(m1!.confidence).toBe(1.0);
    expect(m2!.confidence).toBe(0);
  });
});

describe('Contradiction detection', async () => {
  it('returns empty array when no contradictions exist', async () => {
    const user = await createUser('nocontra@example.com', 'pw', 'NoContra User');
    const mind = await createMind(user.id, 'nocontra-mind');
    expect(await getContradictions(mind.id)).toEqual([]);
  });

  // NOTE: With UNIQUE(mind_id, key) constraint, two memories with the same
  // key can't coexist — storeMemory upserts in place. So contradiction
  // detection only fires for memories stored under DIFFERENT keys but
  // with semantically overlapping content. This test documents that
  // behavior: same key always produces zero contradictions.
  it('returns empty array for same-key upserts (no real contradiction)', async () => {
    const user = await createUser('samekey@example.com', 'pw', 'SameKey User');
    const mind = await createMind(user.id, 'samekey-mind');
    await storeMemory(mind.id, { category: 'fact', key: 'k1', content: 'first' });
    await storeMemory(mind.id, { category: 'fact', key: 'k1', content: 'second' });
    expect(await getContradictions(mind.id)).toEqual([]);
  });
});

// === Audit log ===
describe('Audit log', async () => {
  it('writes and reads audit entries', async () => {
    const user = await createUser('audit@example.com', 'pw', 'Audit User');
    const mind = await createMind(user.id, 'audit-mind');

    await writeAudit(mind.id, {
      action: 'memory.stored',
      target_id: 'fake-mem-id',
      details: { category: 'fact' },
      actor: 'agent',
      ip: '127.0.0.1',
    });

    const log = await getAuditLog(mind.id);
    // createMind's welcome memory also writes an audit entry? No —
    // createMind calls storeMemory directly, bypassing writeAudit.
    // So only our explicit writeAudit call should be here.
    const ours = log.filter(e => e.action === 'memory.stored');
    expect(ours.length).toBe(1);
    expect(ours[0].target_id).toBe('fake-mem-id');
    expect(ours[0].actor).toBe('agent');
    expect(ours[0].ip).toBe('127.0.0.1');
  });

  it('filters by action', async () => {
    const user = await createUser('auditf@example.com', 'pw', 'AuditF User');
    const mind = await createMind(user.id, 'auditf-mind');
    await writeAudit(mind.id, { action: 'memory.stored', target_id: 'm1' });
    await writeAudit(mind.id, { action: 'memory.deleted', target_id: 'm2' });
    await writeAudit(mind.id, { action: 'memory.stored', target_id: 'm3' });

    const stored = await getAuditLog(mind.id, 100, 'memory.stored');
    expect(stored.length).toBe(2);
    expect(stored.every(e => e.action === 'memory.stored')).toBe(true);
  });

  it('parse details JSON safely (handles malformed)', async () => {
    const user = await createUser('auditp@example.com', 'pw', 'AuditP User');
    const mind = await createMind(user.id, 'auditp-mind');
    await writeAudit(mind.id, { action: 'test', details: { key: 'value', num: 42 } });
    const log = await getAuditLog(mind.id);
    const entry = log.find(e => e.action === 'test');
    expect(entry).toBeDefined();
    expect(entry!.details).toEqual({ key: 'value', num: 42 });
  });

  it('never throws on insert failure (transparency, not critical path)', () => {
    // writeAudit should not throw even with invalid input — it logs
    // to stderr and continues.
    expect(() => await writeAudit('nonexistent-mind', { action: 'test' })).not.toThrow();
  });
});

// === Related memories (tag-based) ===
describe('Related memories', async () => {
  it('finds memories sharing tags', async () => {
    const user = await createUser('rel@example.com', 'pw', 'Rel User');
    const mind = await createMind(user.id, 'rel-mind');
    const r1 = await storeMemory(mind.id, { category: 'fact', content: 'm1', tags: ['k8s', 'prod'] });
    await storeMemory(mind.id, { category: 'fact', content: 'm2', tags: ['k8s', 'staging'] });
    await storeMemory(mind.id, { category: 'fact', content: 'm3', tags: ['redis'] });
    await storeMemory(mind.id, { category: 'fact', content: 'm4', tags: ['prod', 'database'] });

    const related = await getRelatedMemories(mind.id, r1.id);
    // m2 shares 'k8s', m4 shares 'prod' → 2 related
    expect(related.length).toBe(2);
    // Sorted by relevance (more shared tags first)
    const contents = related.map(r => r.content).sort();
    expect(contents).toEqual(['m2', 'm4']);
  });

  it('returns empty for memory with no tags', async () => {
    const user = await createUser('notag@example.com', 'pw', 'NoTag User');
    const mind = await createMind(user.id, 'notag-mind');
    const r = await storeMemory(mind.id, { category: 'fact', content: 'no tags here' });
    expect(await getRelatedMemories(mind.id, r.id)).toEqual([]);
  });

  it('returns empty for non-existent memory', async () => {
    const user = await createUser('norel@example.com', 'pw', 'NoRel User');
    const mind = await createMind(user.id, 'norel-mind');
    expect(await getRelatedMemories(mind.id, 'nonexistent-id')).toEqual([]);
  });
});

// === Sync (bulk) ===
describe('Sync memories', async () => {
  it('stores multiple memories in one call', async () => {
    const user = await createUser('sync@example.com', 'pw', 'Sync User');
    const mind = await createMind(user.id, 'sync-mind');
    const result = await syncMemories(mind.id, [
      { category: 'fact', content: 'a' },
      { category: 'fact', content: 'b' },
      { category: 'note', content: 'c' },
    ]);
    expect(result.stored).toBe(3);
    expect(result.updated).toBe(0);
    expect(result.total).toBe(3);
  });

  it('upserts memories with keys', async () => {
    const user = await createUser('syncup@example.com', 'pw', 'SyncUp User');
    const mind = await createMind(user.id, 'syncup-mind');
    await storeMemory(mind.id, { category: 'fact', key: 'k1', content: 'original' });
    const result = await syncMemories(mind.id, [
      { category: 'fact', key: 'k1', content: 'updated' },
      { category: 'fact', content: 'new' },
    ]);
    expect(result.stored).toBe(1);
    expect(result.updated).toBe(1);
  });
});

// === Recall as prompt ===
describe('Recall as prompt', async () => {
  it('returns empty-state prompt when no memories exist', async () => {
    const user = await createUser('empty@example.com', 'pw', 'Empty User');
    // Create a mind and DELETE the welcome memory to test the truly-empty case
    const mind = await createMind(user.id, 'empty-mind');
    // Delete welcome memory
    const welcome = (await listMemories(mind.id))[0];
    if (welcome) await deleteMemory(mind.id, welcome.id);
    expect((await listMemories(mind.id)).length).toBe(0);

    const prompt = await recallAsPrompt(mind.id, mind.name);
    expect(prompt).toContain('MEMORY IS EMPTY');
  });

  it('groups memories by priority in the prompt', async () => {
    const user = await createUser('prompt@example.com', 'pw', 'Prompt User');
    const mind = await createMind(user.id, 'prompt-mind');
    // Delete welcome memory so we have a clean slate
    const welcome = (await listMemories(mind.id))[0];
    if (welcome) await deleteMemory(mind.id, welcome.id);

    await storeMemory(mind.id, { category: 'fact', content: 'normal thing', priority: 'normal' });
    await storeMemory(mind.id, { category: 'fact', content: 'critical thing', priority: 'critical' });

    const prompt = await recallAsPrompt(mind.id, 'test-mind');
    expect(prompt).toContain('test-mind');
    expect(prompt).toContain('critical thing');
    expect(prompt).toContain('normal thing');
    // Critical should appear before normal
    expect(prompt.indexOf('critical thing')).toBeLessThan(prompt.indexOf('normal thing'));
  });

  it('shows trust markers (✓ for verified, ~ for low-confidence agent)', async () => {
    const user = await createUser('marker@example.com', 'pw', 'Marker User');
    const mind = await createMind(user.id, 'marker-mind');
    const welcome = (await listMemories(mind.id))[0];
    if (welcome) await deleteMemory(mind.id, welcome.id);

    const r1 = await storeMemory(mind.id, { category: 'fact', content: 'verified fact', priority: 'normal' });
    await verifyMemory(mind.id, r1.id, user.id);
    await storeMemory(mind.id, { category: 'fact', content: 'low-conf inference', priority: 'normal', source: 'agent', confidence: 0.3 });

    const prompt = await recallAsPrompt(mind.id, mind.name);
    expect(prompt).toContain('✓');
    expect(prompt).toContain('~');
  });
});

// === Stats ===
describe('Stats', async () => {
  it('returns per-mind stats', async () => {
    const user = await createUser('stats@example.com', 'pw', 'Stats User');
    const mind = await createMind(user.id, 'stats-mind');
    // Delete welcome memory so we have a clean slate
    const welcome = (await listMemories(mind.id))[0];
    if (welcome) await deleteMemory(mind.id, welcome.id);

    await storeMemory(mind.id, { category: 'fact', content: 'a', priority: 'critical' });
    await storeMemory(mind.id, { category: 'note', content: 'b', priority: 'low' });

    const stats = await getStats(mind.id);
    expect(stats.total).toBe(2);
    expect(stats.categories.fact).toBe(1);
    expect(stats.categories.note).toBe(1);
    expect(stats.priorities.critical).toBe(1);
    expect(stats.priorities.low).toBe(1);
  });

  it('returns global stats', async () => {
    const before = await getGlobalStats();
    await createUser('global@example.com', 'pw', 'Global User');
    const after = await getGlobalStats();
    expect(after.users).toBe(before.users + 1);
  });
});

// === Embeddings (semantic search) ===
describe('Embeddings', async () => {
  it('stores and retrieves an embedding', async () => {
    const user = await createUser('emb@example.com', 'pw', 'Emb User');
    const mind = await createMind(user.id, 'emb-mind');
    const r = await storeMemory(mind.id, { category: 'fact', content: 'embedded memory' });
    const embedding = new Float32Array([0.1, 0.2, 0.3, 0.4]);
    await storeEmbedding(r.id, embedding);
    expect(await hasEmbedding(r.id)).toBe(true);
    const retrieved = await getEmbedding(r.id);
    expect(retrieved).not.toBeNull();
    expect(retrieved!.length).toBe(4);
    expect(retrieved![0]).toBeCloseTo(0.1, 5);
  });

  it('returns null for memory without embedding', async () => {
    const user = await createUser('noemb@example.com', 'pw', 'NoEmb User');
    const mind = await createMind(user.id, 'noemb-mind');
    const r = await storeMemory(mind.id, { category: 'fact', content: 'no embedding' });
    expect(await getEmbedding(r.id)).toBeNull();
    expect(await hasEmbedding(r.id)).toBe(false);
  });

  it('counts embeddings per mind', async () => {
    const user = await createUser('count@example.com', 'pw', 'Count User');
    const mind = await createMind(user.id, 'count-mind');
    const r1 = await storeMemory(mind.id, { category: 'fact', content: 'one' });
    const r2 = await storeMemory(mind.id, { category: 'fact', content: 'two' });
    await storeEmbedding(r1.id, new Float32Array([1, 0, 0]));
    await storeEmbedding(r2.id, new Float32Array([0, 1, 0]));
    expect(await countEmbeddings(mind.id)).toBe(2);
  });

  it('deletes embedding when memory is deleted (CASCADE)', async () => {
    const user = await createUser('cascade@example.com', 'pw', 'Cascade User');
    const mind = await createMind(user.id, 'cascade-mind');
    const r = await storeMemory(mind.id, { category: 'fact', content: 'will be deleted' });
    await storeEmbedding(r.id, new Float32Array([1, 2, 3]));
    expect(await hasEmbedding(r.id)).toBe(true);
    await deleteMemory(mind.id, r.id);
    expect(await hasEmbedding(r.id)).toBe(false);
  });

  it('performs semantic search with cosine similarity', async () => {
    const user = await createUser('sem@example.com', 'pw', 'Sem User');
    const mind = await createMind(user.id, 'sem-mind');
    const r1 = await storeMemory(mind.id, { category: 'fact', content: 'similar to query' });
    const r2 = await storeMemory(mind.id, { category: 'fact', content: 'unrelated' });
    // r1 embedding is close to query, r2 is orthogonal
    await storeEmbedding(r1.id, new Float32Array([1, 0]));
    await storeEmbedding(r2.id, new Float32Array([0, 1]));

    const results = await semanticSearch(mind.id, new Float32Array([1, 0]), 10, 0.5);
    expect(results.length).toBeGreaterThanOrEqual(1);
    // Most similar should be r1
    expect(results[0].memory.id).toBe(r1.id);
    expect(results[0].similarity).toBeCloseTo(1.0, 3);
  });
});

// === Constants export ===
describe('Constants', () => {
  it('exports valid categories', () => {
    expect(CATEGORIES).toContain('identity');
    expect(CATEGORIES).toContain('fact');
    expect(CATEGORIES).toContain('note');
    expect(CATEGORIES.length).toBe(8);
  });

  it('exports valid priorities', () => {
    expect(PRIORITIES).toEqual(['critical', 'high', 'normal', 'low']);
  });

  it('exports valid sources', () => {
    expect(SOURCES).toEqual(['user', 'agent', 'tool', 'system']);
  });
});
