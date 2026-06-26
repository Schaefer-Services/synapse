/**
 * Cycle F — Iteration 3: Memory API endpoint coverage
 *
 * Tests the memory CRUD endpoints that weren't covered by routes.test.ts.
 *
 * Auth model (critical for correct testing):
 * - requireMind: agent-facing, uses ?key=<mind_key> or Bearer <mind_key>
 * - requireUser: human-facing, uses Bearer <jwt_token> or session cookie
 * - requireMindOrUser: accepts either
 *
 * Endpoint → auth method mapping (from src/routes/memory.ts):
 *   GET  /memory               → requireMind
 *   GET  /memory/recall        → requireMind
 *   GET  /memory/search        → requireMind
 *   GET  /memory/stats         → requireMind
 *   GET  /memory/:id/related   → requireMind
 *   GET  /memory/unverified    → requireMind
 *   GET  /memory/contradictions→ requireMind
 *   GET  /memory/audit         → requireMindOrUser
 *   POST /memory/:id/verify    → requireUser
 *   POST /memory/:id/unverify  → requireUser
 *   POST /memory               → requireMind
 *   POST /memory/sync          → requireMind
 *   PUT  /memory/:id           → requireMind
 *   DELETE /memory/:id         → requireMind
 *   GET  /memory/by-tag        → requireMind
 *   GET  /memory/diff          → requireMind
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import {
  createUser, createMind, createToken, storeMemory,
} from '../src/db/index.js';

async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ trustProxy: true, bodyLimit: 10 * 1024 * 1024 });
  await app.register(cookie, { secret: process.env.JWT_SECRET || 'test-secret' });
  await app.register(formbody);
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    return payload;
  });
  const userRoute = (await import('../src/routes/user.js')).default;
  const memoryRoute = (await import('../src/routes/memory.js')).default;
  await app.register(userRoute);
  await app.register(memoryRoute);
  return app;
}

// Helper: register a user + create a mind, return { app, token, mindKey, userId, mind }
async function setupUserAndMind(suffix: string) {
  const app = await buildApp();
  const email = `memapi-${suffix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.com`;
  const res = await app.inject({
    method: 'POST',
    url: '/register',
    headers: { 'content-type': 'application/json' },
    payload: { email, password: 'password123' },
  });
  expect(res.statusCode).toBe(200);
  const token = res.json().token;
  const userId = res.json().user.id;
  const mind = await createMind(userId, `test-mind-${suffix}`);
  return { app, token, mindKey: mind.mind_key, userId, mind };
}

// === verify/unverify (requireUser — JWT auth) ===
describe('Memory API: verify/unverify (requireUser)', async () => {
  let app: FastifyInstance;
  let token: string;
  let memoryId: string;

  beforeAll(async () => {
    const ctx = await setupUserAndMind('verify');
    app = ctx.app;
    token = ctx.token;
    const stored = await storeMemory(ctx.mind.id, { category: 'fact', content: 'unverified fact' });
    memoryId = stored.id;
  });

  afterAll(async () => { await app.close(); });

  it('POST /memory/:id/verify marks memory as verified', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/memory/${memoryId}/verify`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('verified');
  });

  it('POST /memory/:id/unverify removes verification', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/memory/${memoryId}/unverify`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('unverified');
  });

  it('POST /memory/:id/verify returns 404 for non-existent memory', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/memory/00000000-0000-0000-0000-000000000000/verify',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(404);
  });

  it('POST /memory/:id/verify returns 401 without auth', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/memory/${memoryId}/verify`,
    });
    expect(res.statusCode).toBe(401);
  });
});

// === update (PUT) — requireMind ===
describe('Memory API: update (PUT, requireMind)', async () => {
  let app: FastifyInstance;
  let mindKey: string;
  let memoryId: string;

  beforeAll(async () => {
    const ctx = await setupUserAndMind('put');
    app = ctx.app;
    mindKey = ctx.mindKey;
    const stored = await storeMemory(ctx.mind.id, { category: 'fact', content: 'original content' });
    memoryId = stored.id;
  });

  afterAll(async () => { await app.close(); });

  it('PUT /memory/:id updates content (with mind key)', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: `/memory/${memoryId}?key=${mindKey}`,
      headers: { 'content-type': 'application/json' },
      payload: { content: 'updated content', category: 'fact' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('updated');
  });

  it('PUT /memory/:id returns 404 for non-existent memory', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: `/memory/00000000-0000-0000-0000-000000000000?key=${mindKey}`,
      headers: { 'content-type': 'application/json' },
      payload: { content: 'x', category: 'fact' },
    });
    expect(res.statusCode).toBe(404);
  });

  it('PUT /memory/:id returns 401 without mind key', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: `/memory/${memoryId}`,
      headers: { 'content-type': 'application/json' },
      payload: { content: 'x', category: 'fact' },
    });
    expect(res.statusCode).toBe(401);
  });
});

// === delete (DELETE) — requireMind ===
describe('Memory API: delete (DELETE, requireMind)', async () => {
  let app: FastifyInstance;
  let mindKey: string;
  let mindId: string;

  beforeAll(async () => {
    const ctx = await setupUserAndMind('del');
    app = ctx.app;
    mindKey = ctx.mindKey;
    mindId = ctx.mind.id;
  });

  afterAll(async () => { await app.close(); });

  it('DELETE /memory/:id removes a memory', async () => {
    const stored = await storeMemory(mindId, { category: 'fact', content: 'to be deleted' });
    const res = await app.inject({
      method: 'DELETE',
      url: `/memory/${stored.id}?key=${mindKey}`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('deleted');
  });

  it('DELETE /memory/:id returns 404 for non-existent memory', async () => {
    const res = await app.inject({
      method: 'DELETE',
      url: `/memory/00000000-0000-0000-0000-000000000000?key=${mindKey}`,
    });
    expect(res.statusCode).toBe(404);
  });

  it('DELETE /memory/:id returns 401 without mind key', async () => {
    const res = await app.inject({
      method: 'DELETE',
      url: '/memory/00000000-0000-0000-0000-000000000000',
    });
    expect(res.statusCode).toBe(401);
  });
});

// === unverified, contradictions, related (requireMind) ===
describe('Memory API: unverified, contradictions, related (requireMind)', async () => {
  let app: FastifyInstance;
  let mindKey: string;
  let memoryId: string;

  beforeAll(async () => {
    const ctx = await setupUserAndMind('list');
    app = ctx.app;
    mindKey = ctx.mindKey;
    const stored = await storeMemory(ctx.mind.id, {
      category: 'fact', content: 'a fact', tags: ['test', 'fact'],
    });
    memoryId = stored.id;
  });

  afterAll(async () => { await app.close(); });

  it('GET /memory/unverified returns unverified memories', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/memory/unverified?key=${mindKey}`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.memories).toBeDefined();
    expect(Array.isArray(body.memories)).toBe(true);
    expect(body.memories.length).toBeGreaterThan(0);
  });

  it('GET /memory/contradictions returns array', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/memory/contradictions?key=${mindKey}`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.contradictions).toBeDefined();
    expect(Array.isArray(body.contradictions)).toBe(true);
  });

  it('GET /memory/:id/related returns related memories by tag', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/memory/${memoryId}/related?key=${mindKey}`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.memories).toBeDefined();
    expect(Array.isArray(body.memories)).toBe(true);
  });

  it('GET /memory/unverified returns 401 without mind key', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory/unverified',
    });
    expect(res.statusCode).toBe(401);
  });
});

// === by-tag and diff (requireMind) ===
describe('Memory API: by-tag and diff (requireMind)', async () => {
  let app: FastifyInstance;
  let mindKey: string;

  beforeAll(async () => {
    const ctx = await setupUserAndMind('tag');
    app = ctx.app;
    mindKey = ctx.mindKey;
    await storeMemory(ctx.mind.id, {
      category: 'fact', content: 'tagged memory', tags: ['important', 'work'],
    });
  });

  afterAll(async () => { await app.close(); });

  it('GET /memory/by-tag?tag=important returns memories with that tag', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/memory/by-tag?tag=important&key=${mindKey}`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toBeDefined();
    // Response may be array or { memories: [...] } — check both
    const arr = Array.isArray(body) ? body : body.memories;
    expect(arr.length).toBeGreaterThan(0);
  });

  it('GET /memory/by-tag returns empty for non-existent tag', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/memory/by-tag?tag=nonexistent-tag-zzz&key=${mindKey}`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    const arr = Array.isArray(body) ? body : body.memories;
    expect(arr).toEqual([]);
  });

  it('GET /memory/diff?since=0 returns all memories since epoch', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/memory/diff?since=0&key=${mindKey}`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.memories).toBeDefined();
    expect(Array.isArray(body.memories)).toBe(true);
  });

  it('GET /memory/diff returns 401 without valid key', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory/diff?since=0&key=invalid-key',
    });
    expect(res.statusCode).toBe(401);
  });
});

// === audit log (requireMindOrUser) ===
describe('Memory API: audit log (requireMindOrUser)', async () => {
  let app: FastifyInstance;
  let token: string;
  let mindKey: string;
  let mindId: string;

  beforeAll(async () => {
    const ctx = await setupUserAndMind('audit');
    app = ctx.app;
    token = ctx.token;
    mindKey = ctx.mindKey;
    mindId = ctx.mind.id;
  });

  afterAll(async () => { await app.close(); });

  it('GET /memory/audit returns audit log with JWT auth (needs mind_id)', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/memory/audit?mind_id=${mindId}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.audit_log).toBeDefined();
    expect(Array.isArray(body.audit_log)).toBe(true);
  });

  it('GET /memory/audit returns audit log with mind key', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/memory/audit?key=${mindKey}`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.audit_log).toBeDefined();
    expect(Array.isArray(body.audit_log)).toBe(true);
  });

  it('GET /memory/audit returns 401 without any auth', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory/audit',
    });
    expect(res.statusCode).toBe(401);
  });
});

// === sync (requireMind) ===
describe('Memory API: sync (requireMind)', async () => {
  let app: FastifyInstance;
  let mindKey: string;

  beforeAll(async () => {
    const ctx = await setupUserAndMind('sync');
    app = ctx.app;
    mindKey = ctx.mindKey;
  });

  afterAll(async () => { await app.close(); });

  it('POST /memory/sync upserts multiple memories', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/memory/sync?key=${mindKey}`,
      headers: { 'content-type': 'application/json' },
      payload: {
        memories: [
          { category: 'fact', content: 'synced fact 1', key: 'sync-1' },
          { category: 'note', content: 'synced note 1', key: 'sync-2' },
        ],
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('synced');
    expect(body.total).toBeGreaterThanOrEqual(2);
  });

  it('POST /memory/sync with empty array returns 0 total', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/memory/sync?key=${mindKey}`,
      headers: { 'content-type': 'application/json' },
      payload: { memories: [] },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().total).toBe(0);
  });

  it('POST /memory/sync returns 401 without mind key', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/memory/sync',
      headers: { 'content-type': 'application/json' },
      payload: { memories: [] },
    });
    expect(res.statusCode).toBe(401);
  });
});

// === Cross-user authorization ===
describe('Memory API: cross-user authorization', async () => {
  let app: FastifyInstance;
  let token1: string;
  let token2: string;
  let mindKey1: string;
  let user1MemoryId: string;

  beforeAll(async () => {
    app = await buildApp();
    // User 1
    const email1 = `memapi-cross1-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.com`;
    const res1 = await app.inject({
      method: 'POST', url: '/register',
      headers: { 'content-type': 'application/json' },
      payload: { email: email1, password: 'password123' },
    });
    token1 = res1.json().token;
    const user1Id = res1.json().user.id;
    const mind1 = await createMind(user1Id, 'user1-mind');
    mindKey1 = mind1.mind_key;
    const stored = await storeMemory(mind1.id, { category: 'fact', content: 'user1 private memory' });
    user1MemoryId = stored.id;

    // User 2
    const email2 = `memapi-cross2-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.com`;
    const res2 = await app.inject({
      method: 'POST', url: '/register',
      headers: { 'content-type': 'application/json' },
      payload: { email: email2, password: 'password123' },
    });
    token2 = res2.json().token;
  });

  afterAll(async () => { await app.close(); });

  it('user2 cannot verify user1\'s memory (404, not in their minds)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/memory/${user1MemoryId}/verify`,
      headers: { authorization: `Bearer ${token2}` },
    });
    expect(res.statusCode).toBe(404);
  });

  it('user2 cannot unverify user1\'s memory (404)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/memory/${user1MemoryId}/unverify`,
      headers: { authorization: `Bearer ${token2}` },
    });
    expect(res.statusCode).toBe(404);
  });

  it('wrong mind key cannot update user1\'s memory (requires correct key)', async () => {
    // User 2 creates their own mind, gets their own key
    const user2Id = JSON.parse(
      (await app.inject({
        method: 'POST', url: '/register',
        headers: { 'content-type': 'application/json' },
        payload: { email: `cross2b-${Date.now()}@example.com`, password: 'password123' },
      })).body
    ).user.id;
    const mind2 = await createMind(user2Id, 'user2-mind');
    // Try to update user1's memory with user2's mind key → should fail
    const res = await app.inject({
      method: 'PUT',
      url: `/memory/${user1MemoryId}?key=${mind2.mind_key}`,
      headers: { 'content-type': 'application/json' },
      payload: { content: 'hijacked', category: 'fact' },
    });
    // The memory doesn't exist in mind2, so 404
    expect(res.statusCode).toBe(404);
  });
});
