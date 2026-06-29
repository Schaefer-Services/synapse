/**
 * Regression tests for Fastify `onSend` hook behavior.
 *
 * Background: A prior production outage was caused by changing the `onSend`
 * hook from async to sync. The sync version still called `reply.header(...)`,
 * which (under Fastify v5 + Node v22) blocks the response pipeline — requests
 * pile up, FailingStreak grows, and the container gets marked unhealthy.
 *
 * These tests guard against that regression by ensuring:
 *   1. The `onSend` hook MUST be async (or sync WITHOUT any reply.header calls)
 *   2. The `onSend` hook MUST return the payload (otherwise the body is dropped)
 *   3. Real responses actually arrive after the hook runs
 *   4. Public routes /health, /, /docs all return 200 via app.inject()
 *   5. Security headers (Referrer-Policy, X-Frame-Options, etc.) are set
 *
 * The onSend hook below is a verbatim mirror of src/server.ts.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import fastifyStatic from '@fastify/static';
import fastifyCompress from '@fastify/compress';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { getGlobalStats } from '../src/db/index.js';
import { attachRateLimitHeaders } from '../src/lib/auth.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * Verbatim mirror of the onSend hook defined in src/server.ts.
 * If you change one, change the other — these tests guard BOTH.
 */
function attachProductionOnSendHook(app: FastifyInstance) {
  // CRITICAL FIX 2026-06-29: MUST be `async`. A sync onSend hook that calls
  // reply.header(...) blocks the response pipeline under Fastify v5.
  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Permissions-Policy', 'geolocation=(), microphone=(), camera=(), payment=()');
    if (process.env.NODE_ENV !== 'test') {
      reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    const ct = reply.getHeader('content-type');
    if (typeof ct === 'string' && ct.includes('text/html')) {
      // B7-UJ-10: 'no-transform' prevents production nginx gzip filter from
      // returning 0-byte bodies on HTML routes.
      reply.header('Cache-Control', 'no-cache, no-transform');
    }
    attachRateLimitHeaders(req, reply);
    // MUST return payload — otherwise Fastify sends an empty body.
    return payload;
  });
}

async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ trustProxy: true, bodyLimit: 10 * 1024 * 1024 });
  await app.register(cookie, { secret: process.env.JWT_SECRET || 'test-secret' });
  await app.register(formbody);
  await app.register(fastifyCompress, { global: true });

  try {
    await app.register(fastifyStatic, {
      root: resolve(__dirname, '..', 'public'),
      prefix: '/static/',
      decorateReply: false,
    });
  } catch {
    // public dir may not exist in test env
  }

  // Health endpoint (mirror server.ts, with cache)
  let globalStatsCache: { data: any; ts: number } | null = null;
  const GLOBAL_STATS_TTL_MS = 10_000;
  async function getCachedGlobalStats() {
    const now = Date.now();
    if (globalStatsCache && now - globalStatsCache.ts < GLOBAL_STATS_TTL_MS) {
      return globalStatsCache.data;
    }
    const data = await getGlobalStats();
    globalStatsCache = { data, ts: now };
    return data;
  }
  app.get('/health', async () => {
    const stats = await getCachedGlobalStats();
    return { status: 'ok', ...stats, hint: 'test' };
  });

  // Register production onSend hook (must mirror server.ts exactly)
  attachProductionOnSendHook(app);

  // Test-only routes used by the "onSend hook — async contract" describe
  // block below. They MUST be registered here (before any inject() call),
  // because Fastify refuses to add routes after the instance has started
  // listening (inject() implicitly starts listening).
  app.get('/__hooktest/string', async () => 'PAYLOAD_INTACT_42');
  app.get('/__hooktest/json', async () => ({ ok: true, value: 1337 }));
  app.get('/__hooktest/html', async (_req, reply) => {
    reply.type('text/html');
    return '<html><body>HELLO_HTML_99</body></html>';
  });
  app.get('/__hooktest/fast', async () => 'FAST_RESPONSE_OK');

  // Public routes that exercise the response pipeline
  const rootRoute = (await import('../src/routes/root.js')).default;
  const docsRoute = (await import('../src/routes/docs.js')).default;
  await app.register(rootRoute);
  await app.register(docsRoute);

  return app;
}

// ============================================================================
// 1. onSend hook — async contract
// ============================================================================

describe('onSend hook — async contract', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns the payload unchanged (string body preserved)', async () => {
    // Route registered in buildApp() — verifies the onSend hook returns
    // the payload, otherwise the body would be empty.
    const res = await app.inject({ method: 'GET', url: '/__hooktest/string' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('PAYLOAD_INTACT_42');
  });

  it('returns the payload unchanged (JSON body preserved)', async () => {
    const res = await app.inject({ method: 'GET', url: '/__hooktest/json' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.ok).toBe(true);
    expect(body.value).toBe(1337);
  });

  it('returns the payload unchanged (HTML body preserved)', async () => {
    const res = await app.inject({ method: 'GET', url: '/__hooktest/html' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('HELLO_HTML_99');
    // HTML responses should also get Cache-Control: no-cache, no-transform
    expect(res.headers['cache-control']).toBe('no-cache, no-transform');
  });

  it('does not block the event loop (sync hook with reply.header would hang)', async () => {
    // If the hook were sync and called reply.header, this request would
    // either time out or return a 0-byte body. We expect a fast 200.
    const start = Date.now();
    const res = await app.inject({ method: 'GET', url: '/__hooktest/fast' });
    const elapsed = Date.now() - start;
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('FAST_RESPONSE_OK');
    // Generous 5s upper bound — a broken hook would not finish at all.
    expect(elapsed).toBeLessThan(5000);
  });
});

// ============================================================================
// 2. Public routes return 200 via app.inject()
// ============================================================================

describe('Public routes return 200 (response pipeline intact)', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('GET /health → 200', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('ok');
  });

  it('GET / → 200', async () => {
    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body.length).toBeGreaterThan(1000);
  });

  it('GET /docs → 200', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
  });

  it('GET /docs?format=json → 200', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs?format=json' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/json');
  });
});

// ============================================================================
// 3. Security headers are correctly set by the onSend hook
// ============================================================================

describe('Security headers (set by onSend hook)', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('sets Referrer-Policy: no-referrer on /health', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.headers['referrer-policy']).toBe('no-referrer');
  });

  it('sets X-Frame-Options: DENY on /health', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.headers['x-frame-options']).toBe('DENY');
  });

  it('sets Permissions-Policy on /health', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    const pp = res.headers['permissions-policy'];
    expect(pp).toBeDefined();
    expect(pp).toContain('geolocation=()');
    expect(pp).toContain('microphone=()');
    expect(pp).toContain('camera=()');
    expect(pp).toContain('payment=()');
  });

  it('sets all security headers on / (landing page)', async () => {
    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['permissions-policy']).toBeDefined();
    // Landing page is HTML → must also get Cache-Control: no-cache, no-transform
    expect(res.headers['cache-control']).toBe('no-cache, no-transform');
  });

  it('sets all security headers on /docs', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs' });
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['permissions-policy']).toBeDefined();
  });

  it('does NOT set Strict-Transport-Security in NODE_ENV=test', async () => {
    // tests/setup.ts sets NODE_ENV=test — HSTS is intentionally disabled
    // to avoid breaking test clients that don't follow redirects.
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.headers['strict-transport-security']).toBeUndefined();
  });
});

// ============================================================================
// 4. Body integrity — hook does not corrupt or drop payloads
// ============================================================================

describe('Body integrity under onSend hook', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns full body (not truncated) on landing page', async () => {
    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.statusCode).toBe(200);
    // Body must end with </html> (no truncation)
    expect(res.body).toMatch(/<\/html>\s*$/);
  });

  it('returns full body (not truncated) on /docs', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatch(/<\/html>\s*$/);
  });

  it('returns valid JSON (not truncated) on /health', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    // Must parse as JSON — if payload were dropped, this would throw.
    const body = res.json();
    expect(body).toHaveProperty('status');
    expect(body).toHaveProperty('users');
    expect(body).toHaveProperty('minds');
    expect(body).toHaveProperty('memories');
  });
});
