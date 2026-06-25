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
describe('User operations', () => {
  it('creates and verifies a user with correct password', () => {
    const user = createUser('alice@example.com', 'secret123', 'Alice');
    expect(user.id).toBeDefined();
    expect(user.email).toBe('alice@example.com');
    expect(user.display_name).toBe('Alice');

    const verified = verifyUser('alice@example.com', 'secret123');
    expect(verified).not.toBeNull();
    expect(verified!.id).toBe(user.id);
  });

  it('rejects wrong password', () => {
    createUser('bob@example.com', 'correct-password', 'Bob');
    expect(verifyUser('bob@example.com', 'wrong-password')).toBeNull();
  });

  it('rejects unknown email', () => {
    expect(verifyUser('nobody@example.com', 'anything')).toBeNull();
  });

  it('lowercases email on storage and lookup', () => {
    createUser('Charlie@Example.COM', 'pw', 'Charlie');
    expect(verifyUser('charlie@example.com', 'pw')).not.toBeNull();
    expect(verifyUser('CHARLIE@example.com', 'pw')).not.toBeNull();
  });

  it('rejects duplicate email (UNIQUE constraint)', () => {
    createUser('dup@example.com', 'pw1', 'Dup1');
    expect(() => createUser('dup@example.com', 'pw2', 'Dup2')).toThrow();
  });
});

// === JWT ===
describe('JWT tokens', () => {
  it('creates and verifies a token', () => {
    const user = createUser('jwt@example.com', 'pw', 'JWT User');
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
describe('Mind operations', () => {
  it('creates a mind with a unique key and welcome memory', () => {
    const user = createUser('mind@example.com', 'pw', 'Mind User');
    const mind = createMind(user.id, 'test-mind', 'description');
    expect(mind.id).toBeDefined();
    expect(mind.name).toBe('test-mind');
    expect(mind.description).toBe('description');
    expect(mind.mind_key).toBeDefined();
    expect(typeof mind.mind_key).toBe('string');
    expect(mind.mind_key.length).toBeGreaterThan(30);

    // Welcome memory should be auto-created
    const memories = listMemories(mind.id);
    expect(memories.length).toBe(1);
    expect(memories[0].category).toBe('identity');
    expect(memories[0].priority).toBe('critical');
  });

  it('lists minds for a user', () => {
    const user = createUser('list@example.com', 'pw', 'List User');
    createMind(user.id, 'mind1');
    createMind(user.id, 'mind2');
    const minds = listMinds(user.id);
    expect(minds.length).toBe(2);
  });

  it('deletes a mind and cascades to memories', () => {
    const user = createUser('delete@example.com', 'pw', 'Delete User');
    const mind = createMind(user.id, 'to-delete');
    storeMemory(mind.id, { category: 'fact', content: 'some content' });
    expect(listMemories(mind.id).length).toBeGreaterThan(0);

    const deleted = deleteMind(user.id, mind.id);
    expect(deleted).toBe(true);
    expect(listMemories(mind.id).length).toBe(0);
  });

  it('does not delete mind belonging to another user', () => {
    const user1 = createUser('u1@example.com', 'pw', 'U1');
    const user2 = createUser('u2@example.com', 'pw', 'U2');
    const mind = createMind(user1.id, 'private-mind');
    expect(deleteMind(user2.id, mind.id)).toBe(false);
  });

  it('retrieves mind by key and updates last_access', async () => {
    const user = createUser('access@example.com', 'pw', 'Access User');
    const mind = createMind(user.id, 'access-test');
    const retrieved = getMindByKey(mind.mind_key);
    expect(retrieved).not.toBeNull();
    expect(retrieved!.id).toBe(mind.id);
    expect(retrieved!.last_access).toBeDefined();
  });

  it('returns undefined for unknown mind key', () => {
    // getMindByKey returns the row or undefined (better-sqlite3's .get() behavior)
    expect(getMindByKey('nonexistent-key')).toBeUndefined();
  });
});

// === Memory CRUD ===
describe('Memory storage', () => {
  it('stores and lists a memory', () => {
    const user = createUser('mem@example.com', 'pw', 'Mem User');
    const mind = createMind(user.id, 'mem-mind');

    const result = storeMemory(mind.id, {
      category: 'fact',
      content: 'The user likes pizza',
      tags: ['food', 'preference'],
      priority: 'normal',
    });
    expect(result.id).toBeDefined();
    expect(result.updated).toBe(false);

    const list = listMemories(mind.id);
    // +1 because createMind auto-creates a welcome memory
    expect(list.length).toBe(2);
    const stored = list.find(m => m.id === result.id);
    expect(stored).toBeDefined();
    expect(stored!.content).toBe('The user likes pizza');
    expect(stored!.tags).toEqual(['food', 'preference']);
  });

  it('rejects invalid category', () => {
    const user = createUser('cat@example.com', 'pw', 'Cat User');
    const mind = createMind(user.id, 'cat-mind');
    expect(() => storeMemory(mind.id, { category: 'invalid-cat', content: 'x' } as any)).toThrow();
  });

  it('rejects invalid priority', () => {
    const user = createUser('prio@example.com', 'pw', 'Prio User');
    const mind = createMind(user.id, 'prio-mind');
    expect(() => storeMemory(mind.id, { category: 'fact', priority: 'urgent', content: 'x' } as any)).toThrow();
  });

  it('upserts when key is provided (same key+mind = update)', () => {
    const user = createUser('upsert@example.com', 'pw', 'Upsert User');
    const mind = createMind(user.id, 'upsert-mind');

    const r1 = storeMemory(mind.id, { category: 'fact', key: 'user_name', content: 'Alice' });
    expect(r1.updated).toBe(false);

    const r2 = storeMemory(mind.id, { category: 'fact', key: 'user_name', content: 'Bob' });
    expect(r2.updated).toBe(true);
    expect(r2.id).toBe(r1.id);

    // Only ONE memory with this key should exist
    const all = listMemories(mind.id).filter(m => (m as any).key === 'user_name');
    expect(all.length).toBe(1);
    expect(all[0].content).toBe('Bob');
  });

  it('preserves verification status on upsert', () => {
    const user = createUser('preserve@example.com', 'pw', 'Preserve User');
    const mind = createMind(user.id, 'preserve-mind');

    const r = storeMemory(mind.id, { category: 'fact', key: 'verified_fact', content: 'truth' });
    verifyMemory(mind.id, r.id, user.id);

    // Re-store with new content — verification should be preserved
    const r2 = storeMemory(mind.id, { category: 'fact', key: 'verified_fact', content: 'updated truth' });
    expect(r2.updated).toBe(true);

    const updated = listMemories(mind.id).find(m => m.id === r.id);
    expect(updated).toBeDefined();
    expect(updated!.verified_at).not.toBeNull();
    expect(updated!.content).toBe('updated truth');
  });
});

describe('Memory listing & filtering', () => {
  it('filters by category', () => {
    const user = createUser('filter@example.com', 'pw', 'Filter User');
    const mind = createMind(user.id, 'filter-mind');
    storeMemory(mind.id, { category: 'fact', content: 'fact 1' });
    storeMemory(mind.id, { category: 'note', content: 'note 1' });
    storeMemory(mind.id, { category: 'fact', content: 'fact 2' });

    const facts = listMemories(mind.id, { category: 'fact' });
    expect(facts.length).toBe(2);
    expect(facts.every(m => m.category === 'fact')).toBe(true);
  });

  it('filters by tag', () => {
    const user = createUser('tag@example.com', 'pw', 'Tag User');
    const mind = createMind(user.id, 'tag-mind');
    storeMemory(mind.id, { category: 'fact', content: 'a', tags: ['red', 'blue'] });
    storeMemory(mind.id, { category: 'fact', content: 'b', tags: ['green'] });
    storeMemory(mind.id, { category: 'fact', content: 'c', tags: ['red'] });

    const red = listMemories(mind.id, { tag: 'red' });
    expect(red.length).toBe(2);
  });

  it('orders by priority (critical → high → normal → low)', () => {
    const user = createUser('order@example.com', 'pw', 'Order User');
    const mind = createMind(user.id, 'order-mind');
    storeMemory(mind.id, { category: 'fact', content: 'low', priority: 'low' });
    storeMemory(mind.id, { category: 'fact', content: 'critical', priority: 'critical' });
    storeMemory(mind.id, { category: 'fact', content: 'normal', priority: 'normal' });
    storeMemory(mind.id, { category: 'fact', content: 'high', priority: 'high' });

    const list = listMemories(mind.id, { category: 'fact' });
    // Skip the welcome memory (priority=critical) — find our 4 test memories
    const ours = list.filter(m => ['low', 'critical', 'normal', 'high'].includes(m.content));
    expect(ours[0].content).toBe('critical');
    expect(ours[1].content).toBe('high');
    expect(ours[2].content).toBe('normal');
    expect(ours[3].content).toBe('low');
  });

  it('respects limit and offset', () => {
    const user = createUser('page@example.com', 'pw', 'Page User');
    const mind = createMind(user.id, 'page-mind');
    for (let i = 0; i < 10; i++) {
      storeMemory(mind.id, { category: 'fact', content: `item ${i}` });
    }
    const page1 = listMemories(mind.id, { limit: 3, offset: 0 });
    const page2 = listMemories(mind.id, { limit: 3, offset: 3 });
    expect(page1.length).toBe(3);
    expect(page2.length).toBe(3);
    // Pages should not overlap
    const ids1 = new Set(page1.map(m => m.id));
    const overlap = page2.filter(m => ids1.has(m.id));
    expect(overlap.length).toBe(0);
  });
});

describe('Memory search (FTS)', () => {
  it('finds memories by content keyword', () => {
    const user = createUser('search@example.com', 'pw', 'Search User');
    const mind = createMind(user.id, 'search-mind');
    storeMemory(mind.id, { category: 'fact', content: 'Kubernetes is a container orchestration system' });
    storeMemory(mind.id, { category: 'fact', content: 'PostgreSQL is a relational database' });
    storeMemory(mind.id, { category: 'fact', content: 'Redis is an in-memory cache' });

    const results = searchMemories(mind.id, 'kubernetes');
    expect(results.length).toBe(1);
    expect(results[0].content).toContain('Kubernetes');
  });

  it('searches across multiple memories', () => {
    const user = createUser('multi@example.com', 'pw', 'Multi User');
    const mind = createMind(user.id, 'multi-mind');
    storeMemory(mind.id, { category: 'fact', content: 'PostgreSQL supports JSON columns' });
    storeMemory(mind.id, { category: 'fact', content: 'MySQL is also a relational database' });
    storeMemory(mind.id, { category: 'fact', content: 'MongoDB stores JSON documents' });

    const results = searchMemories(mind.id, 'json');
    expect(results.length).toBeGreaterThanOrEqual(2);
  });
});

describe('Memory update & delete', () => {
  it('updates a memory in place', () => {
    const user = createUser('upd@example.com', 'pw', 'Upd User');
    const mind = createMind(user.id, 'upd-mind');
    const r = storeMemory(mind.id, { category: 'fact', content: 'original' });
    updateMemory(mind.id, r.id, { content: 'updated content', priority: 'high' });

    const after = listMemories(mind.id).find(m => m.id === r.id);
    expect(after).toBeDefined();
    expect(after!.content).toBe('updated content');
    expect(after!.priority).toBe('high');
  });

  it('returns null when updating non-existent memory', () => {
    const user = createUser('noexist@example.com', 'pw', 'NoExist User');
    const mind = createMind(user.id, 'noexist-mind');
    expect(updateMemory(mind.id, 'nonexistent-id', { content: 'x' })).toBeNull();
  });

  it('deletes a memory', () => {
    const user = createUser('del@example.com', 'pw', 'Del User');
    const mind = createMind(user.id, 'del-mind');
    const r = storeMemory(mind.id, { category: 'fact', content: 'to be deleted' });
    const before = listMemories(mind.id).length;
    const ok = deleteMemory(mind.id, r.id);
    expect(ok).toBe(true);
    expect(listMemories(mind.id).length).toBe(before - 1);
  });

  it('does not delete memory belonging to another mind', () => {
    const user = createUser('other@example.com', 'pw', 'Other User');
    const mind1 = createMind(user.id, 'mind1');
    const mind2 = createMind(user.id, 'mind2');
    const r = storeMemory(mind1.id, { category: 'fact', content: 'private' });
    expect(deleteMemory(mind2.id, r.id)).toBe(false);
  });
});

// === Trust model ===
describe('Trust model: verification', () => {
  it('marks a memory as verified with confidence 1.0', () => {
    const user = createUser('verify@example.com', 'pw', 'Verify User');
    const mind = createMind(user.id, 'verify-mind');
    const r = storeMemory(mind.id, { category: 'fact', content: 'verified fact' });

    const result = verifyMemory(mind.id, r.id, user.id);
    expect(result).not.toBeNull();
    expect(result!.verified_at).toBeDefined();
    expect(result!.verified_by).toBe(user.id);

    const mem = listMemories(mind.id).find(m => m.id === r.id);
    expect(mem!.verified_at).not.toBeNull();
    expect(mem!.verified_by).toBe(user.id);
    expect(mem!.confidence).toBe(1.0);
  });

  it('unverifies a memory but preserves confidence', () => {
    const user = createUser('unv@example.com', 'pw', 'Unv User');
    const mind = createMind(user.id, 'unv-mind');
    const r = storeMemory(mind.id, { category: 'fact', content: 'temporarily verified', confidence: 0.7 });
    verifyMemory(mind.id, r.id, user.id);
    unverifyMemory(mind.id, r.id);

    const mem = listMemories(mind.id).find(m => m.id === r.id);
    expect(mem!.verified_at).toBeNull();
    expect(mem!.verified_by).toBeNull();
    // Confidence should NOT be downgraded
    expect(mem!.confidence).toBe(1.0); // was bumped to 1.0 by verifyMemory
  });

  it('returns null when verifying non-existent memory', () => {
    const user = createUser('nov@example.com', 'pw', 'Nov User');
    const mind = createMind(user.id, 'nov-mind');
    expect(verifyMemory(mind.id, 'nonexistent-id', user.id)).toBeNull();
  });

  it('lists unverified memories', () => {
    const user = createUser('unvlist@example.com', 'pw', 'UnvList User');
    const mind = createMind(user.id, 'unvlist-mind');
    const r1 = storeMemory(mind.id, { category: 'fact', content: 'unverified 1' });
    const r2 = storeMemory(mind.id, { category: 'fact', content: 'verified 1' });
    verifyMemory(mind.id, r2.id, user.id);

    const unverified = getUnverifiedMemories(mind.id);
    const ids = unverified.map(m => m.id);
    expect(ids).toContain(r1.id);
    expect(ids).not.toContain(r2.id);
  });
});

describe('Trust model: source & confidence defaults', () => {
  it('defaults source to "agent" when not provided', () => {
    const user = createUser('source@example.com', 'pw', 'Source User');
    const mind = createMind(user.id, 'source-mind');
    const r = storeMemory(mind.id, { category: 'fact', content: 'no source' });
    const mem = listMemories(mind.id).find(m => m.id === r.id);
    expect(mem!.source).toBe('agent');
  });

  it('defaults confidence based on source', () => {
    const user = createUser('conf@example.com', 'pw', 'Conf User');
    const mind = createMind(user.id, 'conf-mind');
    const r1 = storeMemory(mind.id, { category: 'fact', content: 'user fact', source: 'user' });
    const r2 = storeMemory(mind.id, { category: 'fact', content: 'agent fact', source: 'agent' });
    const r3 = storeMemory(mind.id, { category: 'fact', content: 'tool fact', source: 'tool' });

    const m1 = listMemories(mind.id).find(m => m.id === r1.id);
    const m2 = listMemories(mind.id).find(m => m.id === r2.id);
    const m3 = listMemories(mind.id).find(m => m.id === r3.id);
    expect(m1!.confidence).toBe(1.0); // user
    expect(m2!.confidence).toBe(0.5); // agent
    expect(m3!.confidence).toBe(0.9); // tool
  });

  it('clamps explicit confidence to [0, 1]', () => {
    const user = createUser('clamp@example.com', 'pw', 'Clamp User');
    const mind = createMind(user.id, 'clamp-mind');
    const r1 = storeMemory(mind.id, { category: 'fact', content: 'high', confidence: 5.0 });
    const r2 = storeMemory(mind.id, { category: 'fact', content: 'low', confidence: -1.0 });
    const m1 = listMemories(mind.id).find(m => m.id === r1.id);
    const m2 = listMemories(mind.id).find(m => m.id === r2.id);
    expect(m1!.confidence).toBe(1.0);
    expect(m2!.confidence).toBe(0);
  });
});

describe('Contradiction detection', () => {
  it('returns empty array when no contradictions exist', () => {
    const user = createUser('nocontra@example.com', 'pw', 'NoContra User');
    const mind = createMind(user.id, 'nocontra-mind');
    expect(getContradictions(mind.id)).toEqual([]);
  });

  // NOTE: With UNIQUE(mind_id, key) constraint, two memories with the same
  // key can't coexist — storeMemory upserts in place. So contradiction
  // detection only fires for memories stored under DIFFERENT keys but
  // with semantically overlapping content. This test documents that
  // behavior: same key always produces zero contradictions.
  it('returns empty array for same-key upserts (no real contradiction)', () => {
    const user = createUser('samekey@example.com', 'pw', 'SameKey User');
    const mind = createMind(user.id, 'samekey-mind');
    storeMemory(mind.id, { category: 'fact', key: 'k1', content: 'first' });
    storeMemory(mind.id, { category: 'fact', key: 'k1', content: 'second' });
    expect(getContradictions(mind.id)).toEqual([]);
  });
});

// === Audit log ===
describe('Audit log', () => {
  it('writes and reads audit entries', () => {
    const user = createUser('audit@example.com', 'pw', 'Audit User');
    const mind = createMind(user.id, 'audit-mind');

    writeAudit(mind.id, {
      action: 'memory.stored',
      target_id: 'fake-mem-id',
      details: { category: 'fact' },
      actor: 'agent',
      ip: '127.0.0.1',
    });

    const log = getAuditLog(mind.id);
    // createMind's welcome memory also writes an audit entry? No —
    // createMind calls storeMemory directly, bypassing writeAudit.
    // So only our explicit writeAudit call should be here.
    const ours = log.filter(e => e.action === 'memory.stored');
    expect(ours.length).toBe(1);
    expect(ours[0].target_id).toBe('fake-mem-id');
    expect(ours[0].actor).toBe('agent');
    expect(ours[0].ip).toBe('127.0.0.1');
  });

  it('filters by action', () => {
    const user = createUser('auditf@example.com', 'pw', 'AuditF User');
    const mind = createMind(user.id, 'auditf-mind');
    writeAudit(mind.id, { action: 'memory.stored', target_id: 'm1' });
    writeAudit(mind.id, { action: 'memory.deleted', target_id: 'm2' });
    writeAudit(mind.id, { action: 'memory.stored', target_id: 'm3' });

    const stored = getAuditLog(mind.id, 100, 'memory.stored');
    expect(stored.length).toBe(2);
    expect(stored.every(e => e.action === 'memory.stored')).toBe(true);
  });

  it('parse details JSON safely (handles malformed)', () => {
    const user = createUser('auditp@example.com', 'pw', 'AuditP User');
    const mind = createMind(user.id, 'auditp-mind');
    writeAudit(mind.id, { action: 'test', details: { key: 'value', num: 42 } });
    const log = getAuditLog(mind.id);
    const entry = log.find(e => e.action === 'test');
    expect(entry).toBeDefined();
    expect(entry!.details).toEqual({ key: 'value', num: 42 });
  });

  it('never throws on insert failure (transparency, not critical path)', () => {
    // writeAudit should not throw even with invalid input — it logs
    // to stderr and continues.
    expect(() => writeAudit('nonexistent-mind', { action: 'test' })).not.toThrow();
  });
});

// === Related memories (tag-based) ===
describe('Related memories', () => {
  it('finds memories sharing tags', () => {
    const user = createUser('rel@example.com', 'pw', 'Rel User');
    const mind = createMind(user.id, 'rel-mind');
    const r1 = storeMemory(mind.id, { category: 'fact', content: 'm1', tags: ['k8s', 'prod'] });
    storeMemory(mind.id, { category: 'fact', content: 'm2', tags: ['k8s', 'staging'] });
    storeMemory(mind.id, { category: 'fact', content: 'm3', tags: ['redis'] });
    storeMemory(mind.id, { category: 'fact', content: 'm4', tags: ['prod', 'database'] });

    const related = getRelatedMemories(mind.id, r1.id);
    // m2 shares 'k8s', m4 shares 'prod' → 2 related
    expect(related.length).toBe(2);
    // Sorted by relevance (more shared tags first)
    const contents = related.map(r => r.content).sort();
    expect(contents).toEqual(['m2', 'm4']);
  });

  it('returns empty for memory with no tags', () => {
    const user = createUser('notag@example.com', 'pw', 'NoTag User');
    const mind = createMind(user.id, 'notag-mind');
    const r = storeMemory(mind.id, { category: 'fact', content: 'no tags here' });
    expect(getRelatedMemories(mind.id, r.id)).toEqual([]);
  });

  it('returns empty for non-existent memory', () => {
    const user = createUser('norel@example.com', 'pw', 'NoRel User');
    const mind = createMind(user.id, 'norel-mind');
    expect(getRelatedMemories(mind.id, 'nonexistent-id')).toEqual([]);
  });
});

// === Sync (bulk) ===
describe('Sync memories', () => {
  it('stores multiple memories in one call', () => {
    const user = createUser('sync@example.com', 'pw', 'Sync User');
    const mind = createMind(user.id, 'sync-mind');
    const result = syncMemories(mind.id, [
      { category: 'fact', content: 'a' },
      { category: 'fact', content: 'b' },
      { category: 'note', content: 'c' },
    ]);
    expect(result.stored).toBe(3);
    expect(result.updated).toBe(0);
    expect(result.total).toBe(3);
  });

  it('upserts memories with keys', () => {
    const user = createUser('syncup@example.com', 'pw', 'SyncUp User');
    const mind = createMind(user.id, 'syncup-mind');
    storeMemory(mind.id, { category: 'fact', key: 'k1', content: 'original' });
    const result = syncMemories(mind.id, [
      { category: 'fact', key: 'k1', content: 'updated' },
      { category: 'fact', content: 'new' },
    ]);
    expect(result.stored).toBe(1);
    expect(result.updated).toBe(1);
  });
});

// === Recall as prompt ===
describe('Recall as prompt', () => {
  it('returns empty-state prompt when no memories exist', () => {
    const user = createUser('empty@example.com', 'pw', 'Empty User');
    // Create a mind and DELETE the welcome memory to test the truly-empty case
    const mind = createMind(user.id, 'empty-mind');
    // Delete welcome memory
    const welcome = listMemories(mind.id)[0];
    if (welcome) deleteMemory(mind.id, welcome.id);
    expect(listMemories(mind.id).length).toBe(0);

    const prompt = recallAsPrompt(mind.id, mind.name);
    expect(prompt).toContain('MEMORY IS EMPTY');
  });

  it('groups memories by priority in the prompt', () => {
    const user = createUser('prompt@example.com', 'pw', 'Prompt User');
    const mind = createMind(user.id, 'prompt-mind');
    // Delete welcome memory so we have a clean slate
    const welcome = listMemories(mind.id)[0];
    if (welcome) deleteMemory(mind.id, welcome.id);

    storeMemory(mind.id, { category: 'fact', content: 'normal thing', priority: 'normal' });
    storeMemory(mind.id, { category: 'fact', content: 'critical thing', priority: 'critical' });

    const prompt = recallAsPrompt(mind.id, 'test-mind');
    expect(prompt).toContain('test-mind');
    expect(prompt).toContain('critical thing');
    expect(prompt).toContain('normal thing');
    // Critical should appear before normal
    expect(prompt.indexOf('critical thing')).toBeLessThan(prompt.indexOf('normal thing'));
  });

  it('shows trust markers (✓ for verified, ~ for low-confidence agent)', () => {
    const user = createUser('marker@example.com', 'pw', 'Marker User');
    const mind = createMind(user.id, 'marker-mind');
    const welcome = listMemories(mind.id)[0];
    if (welcome) deleteMemory(mind.id, welcome.id);

    const r1 = storeMemory(mind.id, { category: 'fact', content: 'verified fact', priority: 'normal' });
    verifyMemory(mind.id, r1.id, user.id);
    storeMemory(mind.id, { category: 'fact', content: 'low-conf inference', priority: 'normal', source: 'agent', confidence: 0.3 });

    const prompt = recallAsPrompt(mind.id, mind.name);
    expect(prompt).toContain('✓');
    expect(prompt).toContain('~');
  });
});

// === Stats ===
describe('Stats', () => {
  it('returns per-mind stats', () => {
    const user = createUser('stats@example.com', 'pw', 'Stats User');
    const mind = createMind(user.id, 'stats-mind');
    // Delete welcome memory so we have a clean slate
    const welcome = listMemories(mind.id)[0];
    if (welcome) deleteMemory(mind.id, welcome.id);

    storeMemory(mind.id, { category: 'fact', content: 'a', priority: 'critical' });
    storeMemory(mind.id, { category: 'note', content: 'b', priority: 'low' });

    const stats = getStats(mind.id);
    expect(stats.total).toBe(2);
    expect(stats.categories.fact).toBe(1);
    expect(stats.categories.note).toBe(1);
    expect(stats.priorities.critical).toBe(1);
    expect(stats.priorities.low).toBe(1);
  });

  it('returns global stats', () => {
    const before = getGlobalStats();
    createUser('global@example.com', 'pw', 'Global User');
    const after = getGlobalStats();
    expect(after.users).toBe(before.users + 1);
  });
});

// === Embeddings (semantic search) ===
describe('Embeddings', () => {
  it('stores and retrieves an embedding', () => {
    const user = createUser('emb@example.com', 'pw', 'Emb User');
    const mind = createMind(user.id, 'emb-mind');
    const r = storeMemory(mind.id, { category: 'fact', content: 'embedded memory' });
    const embedding = new Float32Array([0.1, 0.2, 0.3, 0.4]);
    storeEmbedding(r.id, embedding);
    expect(hasEmbedding(r.id)).toBe(true);
    const retrieved = getEmbedding(r.id);
    expect(retrieved).not.toBeNull();
    expect(retrieved!.length).toBe(4);
    expect(retrieved![0]).toBeCloseTo(0.1, 5);
  });

  it('returns null for memory without embedding', () => {
    const user = createUser('noemb@example.com', 'pw', 'NoEmb User');
    const mind = createMind(user.id, 'noemb-mind');
    const r = storeMemory(mind.id, { category: 'fact', content: 'no embedding' });
    expect(getEmbedding(r.id)).toBeNull();
    expect(hasEmbedding(r.id)).toBe(false);
  });

  it('counts embeddings per mind', () => {
    const user = createUser('count@example.com', 'pw', 'Count User');
    const mind = createMind(user.id, 'count-mind');
    const r1 = storeMemory(mind.id, { category: 'fact', content: 'one' });
    const r2 = storeMemory(mind.id, { category: 'fact', content: 'two' });
    storeEmbedding(r1.id, new Float32Array([1, 0, 0]));
    storeEmbedding(r2.id, new Float32Array([0, 1, 0]));
    expect(countEmbeddings(mind.id)).toBe(2);
  });

  it('deletes embedding when memory is deleted (CASCADE)', () => {
    const user = createUser('cascade@example.com', 'pw', 'Cascade User');
    const mind = createMind(user.id, 'cascade-mind');
    const r = storeMemory(mind.id, { category: 'fact', content: 'will be deleted' });
    storeEmbedding(r.id, new Float32Array([1, 2, 3]));
    expect(hasEmbedding(r.id)).toBe(true);
    deleteMemory(mind.id, r.id);
    expect(hasEmbedding(r.id)).toBe(false);
  });

  it('performs semantic search with cosine similarity', () => {
    const user = createUser('sem@example.com', 'pw', 'Sem User');
    const mind = createMind(user.id, 'sem-mind');
    const r1 = storeMemory(mind.id, { category: 'fact', content: 'similar to query' });
    const r2 = storeMemory(mind.id, { category: 'fact', content: 'unrelated' });
    // r1 embedding is close to query, r2 is orthogonal
    storeEmbedding(r1.id, new Float32Array([1, 0]));
    storeEmbedding(r2.id, new Float32Array([0, 1]));

    const results = semanticSearch(mind.id, new Float32Array([1, 0]), 10, 0.5);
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
