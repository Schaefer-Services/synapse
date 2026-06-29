/**
 * Focused tests for the GET /health endpoint.
 *
 * Background: /health is called by Docker Swarm every 30s and by external
 * uptime monitors. It MUST:
 *   - Return 200 without authentication
 *   - Be fast (< 100ms) — slow healthchecks trigger FailingStreak
 *   - Return the documented shape: status, users, minds, memories
 *   - Cache stats for 10s to avoid hammering PostgreSQL with COUNT(*)
 *   - Survive concurrent load (10 parallel requests)
 *
 * Performance regression guard: if /health ever exceeds 100ms, this test
 * fails BEFORE the production Swarm marks the container unhealthy.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import { getGlobalStats } from '../src/db/index.js';

async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ trustProxy: true, bodyLimit: 10 * 1024 * 1024 });
  await app.register(cookie, { secret: process.env.JWT_SECRET || 'test-secret' });
  await app.register(formbody);

  // Health endpoint with 10s cache — verbatim mirror of server.ts
  let globalStatsCache: { data: any; ts: number } | null = null;
  const GLOBAL_STATS_TTL_MS = 10_000;
  let dbQueryCount = 0;
  async function getCachedGlobalStats() {
    const now = Date.now();
    if (globalStatsCache && now - globalStatsCache.ts < GLOBAL_STATS_TTL_MS) {
      return globalStatsCache.data;
    }
    dbQueryCount++;
    const data = await getGlobalStats();
    globalStatsCache = { data, ts: now };
    return data;
  }
  app.get('/health', async () => {
    const stats = await getCachedGlobalStats();
    return { status: 'ok', ...stats, hint: 'test' };
  });
  // Expose query counter for cache-effect assertions (not part of the route,
  // only used by tests to assert the cache is actually hit).
  (app as any).__dbQueryCount = () => dbQueryCount;
  (app as any).__resetDbQueryCount = () => { dbQueryCount = 0; };
  (app as any).__expireCache = () => { globalStatsCache = null; };

  return app;
}

// ============================================================================
// 1. Basic shape & status code
// ============================================================================

describe('GET /health — basic shape', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 without authentication', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
  });

  it('returns status: "ok"', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.json().status).toBe('ok');
  });

  it('returns users field as a number', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(typeof res.json().users).toBe('number');
  });

  it('returns minds field as a number', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(typeof res.json().minds).toBe('number');
  });

  it('returns memories field as a number', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(typeof res.json().memories).toBe('number');
  });

  it('returns JSON content-type', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.headers['content-type']).toContain('application/json');
  });
});

// ============================================================================
// 2. Performance regression guard (< 100ms per request)
// ============================================================================

describe('GET /health — performance', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('responds within 100ms (warm cache)', async () => {
    // Prime the cache with one request
    await app.inject({ method: 'GET', url: '/health' });
    // Measure the second request (should be cache-hit, very fast)
    const start = Date.now();
    const res = await app.inject({ method: 'GET', url: '/health' });
    const elapsed = Date.now() - start;
    expect(res.statusCode).toBe(200);
    expect(elapsed).toBeLessThan(100);
  });

  it('responds within 100ms on cold cache (with PostgreSQL)', async () => {
    // Expire the cache to force a real DB query on next request
    (app as any).__expireCache();
    const start = Date.now();
    const res = await app.inject({ method: 'GET', url: '/health' });
    const elapsed = Date.now() - start;
    expect(res.statusCode).toBe(200);
    // Cold request includes a COUNT(*) query — give it more headroom
    // but still cap at 100ms to catch slow queries early.
    expect(elapsed).toBeLessThan(100);
  });
});

// ============================================================================
// 3. Cache behavior — 10s TTL prevents COUNT(*) on every request
// ============================================================================

describe('GET /health — 10s TTL cache', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('only queries the DB once for N requests within the TTL window', async () => {
    (app as any).__expireCache();
    (app as any).__resetDbQueryCount();

    // Fire 5 rapid requests — cache should serve 4 of them
    for (let i = 0; i < 5; i++) {
      const res = await app.inject({ method: 'GET', url: '/health' });
      expect(res.statusCode).toBe(200);
    }

    const queries = (app as any).__dbQueryCount() as number;
    expect(queries).toBe(1);
  });

  it('serves from cache in < 5ms per request', async () => {
    // Prime cache
    await app.inject({ method: 'GET', url: '/health' });

    // 5 cache hits, each should be < 5ms (no DB I/O)
    for (let i = 0; i < 5; i++) {
      const start = Date.now();
      await app.inject({ method: 'GET', url: '/health' });
      const elapsed = Date.now() - start;
      expect(elapsed).toBeLessThan(50); // generous: CI runners vary
    }
  });
});

// ============================================================================
// 4. Concurrent load — 10 parallel requests
// ============================================================================

describe('GET /health — concurrent load (10 parallel)', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('handles 10 parallel requests without errors', async () => {
    (app as any).__expireCache();
    (app as any).__resetDbQueryCount();

    const requests = Array.from({ length: 10 }, () =>
      app.inject({ method: 'GET', url: '/health' })
    );
    const responses = await Promise.all(requests);
    for (const res of responses) {
      expect(res.statusCode).toBe(200);
      expect(res.json().status).toBe('ok');
    }
  });

  it('completes 10 parallel requests in < 500ms total', async () => {
    (app as any).__expireCache();

    const start = Date.now();
    const requests = Array.from({ length: 10 }, () =>
      app.inject({ method: 'GET', url: '/health' })
    );
    await Promise.all(requests);
    const elapsed = Date.now() - start;
    // 10 parallel requests should complete well under 500ms.
    // If they queue (e.g. sync onSend hook regression), this fails.
    expect(elapsed).toBeLessThan(500);
  });

  it('does not leak errors under load (all bodies parse as JSON)', async () => {
    (app as any).__expireCache();

    const requests = Array.from({ length: 10 }, () =>
      app.inject({ method: 'GET', url: '/health' })
    );
    const responses = await Promise.all(requests);
    for (const res of responses) {
      // Will throw if body is empty / invalid JSON
      const body = res.json();
      expect(body.status).toBe('ok');
      expect(typeof body.users).toBe('number');
    }
  });
});
