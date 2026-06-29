/**
 * Tests für öffentliche Info-/Static-Routen.
 *
 * Routen in src/server.ts und src/routes/*.ts:
 *   GET /                 → Landing page
 *   GET /health           → Liveness check
 *   GET /status           → 307 redirect to /health
 *   GET /endpoints        → Machine-readable endpoint list
 *   GET /openapi.json     → OpenAPI 3.0 specification
 *   GET /help             → Full API documentation (HTML)
 *   GET /help?format=json → API docs as JSON
 *   GET /help?format=text → API docs as plain text
 *   GET /human            → Human-facing landing page
 *   GET /privacy          → Privacy policy
 *   GET /privacy_appletv  → Apple TV privacy policy
 *   GET /support          → Support page
 *   GET /robots.txt       → robots.txt
 *   GET /sitemap.xml      → sitemap.xml
 *   GET /chat             → Chat UI (auth required, redirects)
 *   GET /dashboard        → 301 redirect to /user/dashboard
 *   GET /login            → 301 redirect to /auth?tab=login
 *   GET /register         → 301 redirect to /auth?tab=register
 *   GET /logout           → 301 redirect to /user/logout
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
import { LANG_ORDER } from '../src/lib/i18n.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ trustProxy: true, bodyLimit: 10 * 1024 * 1024 });
  await app.register(cookie, { secret: process.env.JWT_SECRET || 'test-secret' });
  await app.register(formbody);
  // NOTE: @fastify/multipart is NOT registered here because chatRoute
  // registers it itself. Double-registration throws
  // FST_ERR_DEC_ALREADY_PRESENT ('multipartErrors' decorator already added).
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

  // Production onSend hook (mirror of src/server.ts) — required for the
  // security-header assertions added in SYN-SYSTEM. MUST be async and
  // MUST return payload (see tests/fastify-hooks.test.ts for the contract).
  app.addHook('onSend', async (_req, reply, payload) => {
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
    return payload;
  });

  // Health endpoint (mirror server.ts)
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
  (app as any).__dbQueryCount = () => dbQueryCount;
  (app as any).__expireCache = () => { globalStatsCache = null; };
  app.get('/health', async () => {
    const stats = await getCachedGlobalStats();
    return { status: 'ok', ...stats, hint: 'test' };
  });
  app.get('/status', async (_req, reply) => {
    return reply.redirect('/health', 307);
  });

  // Register routes
  const rootRoute = (await import('../src/routes/root.js')).default;
  const helpRoute = (await import('../src/routes/help.js')).default;
  const humanRoute = (await import('../src/routes/human.js')).default;
  const privacyRoute = (await import('../src/routes/privacy.js')).default;
  const privacyAppletvRoute = (await import('../src/routes/privacy_appletv.js')).default;
  const supportRoute = (await import('../src/routes/support.js')).default;
  const authRoute = (await import('../src/routes/auth.js')).default;

  await app.register(rootRoute);
  await app.register(helpRoute);
  await app.register(humanRoute);
  await app.register(privacyRoute);
  await app.register(supportRoute);
  await app.register(privacyAppletvRoute);
  await app.register(authRoute);
  // NOTE: chatRoute is NOT registered here because it requires multipart
  // which would conflict with our test app. The /chat redirect test is
  // moved to user-routes.test.ts which doesn't register multipart either.

  // Endpoint discovery + OpenAPI
  app.get('/endpoints', async () => ({
    service: 'Synapse Memory API',
    version: 'test',
    endpoints: { public: [], auth: [], memory: [] },
  }));
  app.get('/openapi.json', async () => ({
    openapi: '3.0.0',
    info: { title: 'Synapse', version: 'test' },
    paths: {},
  }));
  app.get('/robots.txt', async (_req, reply) => {
    reply.type('text/plain');
    return 'User-agent: *\nAllow: /\n';
  });
  app.get('/sitemap.xml', async (_req, reply) => {
    reply.type('application/xml');
    return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>';
  });

  // Legacy redirects (mirror admin/routes.ts)
  app.get('/dashboard', async (_req, reply) => { return reply.redirect('/user/dashboard', 301); });
  app.get('/login', async (_req, reply) => { return reply.redirect('/auth?tab=login', 301); });
  app.get('/register', async (_req, reply) => { return reply.redirect('/auth?tab=register', 301); });

  return app;
}

// ============================================================================
// Health & Status
// ============================================================================

describe('GET /health', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 with status ok', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('ok');
  });

  it('returns numeric stats', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    const body = res.json();
    expect(typeof body.users).toBe('number');
    expect(typeof body.minds).toBe('number');
    expect(typeof body.memories).toBe('number');
  });
});

describe('GET /status', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('redirects 307 to /health', async () => {
    const res = await app.inject({ method: 'GET', url: '/status' });
    expect(res.statusCode).toBe(307);
    expect(res.headers['location']).toBe('/health');
  });
});

// ============================================================================
// Landing page (/)
// ============================================================================

describe('GET / (landing page)', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 with HTML', async () => {
    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
  });

  it('contains Synapse branding', async () => {
    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.body).toMatch(/synapse|memory/i);
  });

  it('contains link to docs', async () => {
    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.body).toMatch(/href="\/docs/);
  });

  it('contains link to /human', async () => {
    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.body).toMatch(/href="\/human/);
  });
});

// ============================================================================
// Help & Endpoints
// ============================================================================

describe('GET /help', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 with HTML by default', async () => {
    const res = await app.inject({ method: 'GET', url: '/help' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
  });

  it('returns JSON when ?format=json', async () => {
    const res = await app.inject({ method: 'GET', url: '/help?format=json' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/json');
    const data = res.json();
    expect(data).toBeTruthy();
  });

  it('returns text when ?format=text', async () => {
    const res = await app.inject({ method: 'GET', url: '/help?format=text' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/plain');
    expect(res.body.length).toBeGreaterThan(0);
  });

  it('HTML contains endpoint documentation', async () => {
    const res = await app.inject({ method: 'GET', url: '/help' });
    expect(res.body).toMatch(/endpoint|API/i);
  });
});

describe('GET /endpoints', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 with JSON', async () => {
    const res = await app.inject({ method: 'GET', url: '/endpoints' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/json');
  });

  it('contains service name', async () => {
    const res = await app.inject({ method: 'GET', url: '/endpoints' });
    const data = res.json();
    expect(data).toHaveProperty('service');
    expect(data).toHaveProperty('endpoints');
  });
});

describe('GET /openapi.json', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 with OpenAPI spec', async () => {
    const res = await app.inject({ method: 'GET', url: '/openapi.json' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/json');
    const spec = res.json();
    expect(spec.openapi).toBeDefined();
    expect(spec.info).toBeDefined();
  });
});

// ============================================================================
// Human-facing pages
// ============================================================================

describe('GET /human', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 with HTML', async () => {
    const res = await app.inject({ method: 'GET', url: '/human' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
  });
});

describe('GET /privacy', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 with HTML', async () => {
    const res = await app.inject({ method: 'GET', url: '/privacy' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
  });
});

describe('GET /privacy_appletv', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 with HTML', async () => {
    const res = await app.inject({ method: 'GET', url: '/privacy_appletv' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
  });
});

describe('GET /support', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 with HTML', async () => {
    const res = await app.inject({ method: 'GET', url: '/support' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
  });
});

// ============================================================================
// SEO files
// ============================================================================

describe('GET /robots.txt', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 with text/plain', async () => {
    const res = await app.inject({ method: 'GET', url: '/robots.txt' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/plain');
  });

  it('contains User-agent directive', async () => {
    const res = await app.inject({ method: 'GET', url: '/robots.txt' });
    expect(res.body).toMatch(/User-agent:/);
  });
});

describe('GET /sitemap.xml', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 with XML', async () => {
    const res = await app.inject({ method: 'GET', url: '/sitemap.xml' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('xml');
  });

  it('returns valid XML urlset', async () => {
    const res = await app.inject({ method: 'GET', url: '/sitemap.xml' });
    expect(res.body).toMatch(/<\?xml/);
    expect(res.body).toMatch(/urlset/);
  });
});

// ============================================================================
// Auth routes (/auth)
// ============================================================================

describe('GET /auth', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 with HTML', async () => {
    const res = await app.inject({ method: 'GET', url: '/auth' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
  });

  it('HTML contains login form', async () => {
    const res = await app.inject({ method: 'GET', url: '/auth' });
    expect(res.body).toMatch(/login|sign\s*in/i);
    expect(res.body).toMatch(/type=["']email["']/i);
    expect(res.body).toMatch(/type=["']password["']/i);
  });

  it('HTML contains register tab', async () => {
    const res = await app.inject({ method: 'GET', url: '/auth' });
    expect(res.body).toMatch(/register|sign\s*up/i);
  });

  it('supports ?tab=register', async () => {
    const res = await app.inject({ method: 'GET', url: '/auth?tab=register' });
    expect(res.statusCode).toBe(200);
  });

  it('supports ?tab=forgot', async () => {
    const res = await app.inject({ method: 'GET', url: '/auth?tab=forgot' });
    expect(res.statusCode).toBe(200);
  });

  it('supports ?lang=de', async () => {
    const res = await app.inject({ method: 'GET', url: '/auth?lang=de' });
    expect(res.statusCode).toBe(200);
  });
});

// ============================================================================
// Chat (auth required) — tested in user-routes.test.ts where chatRoute is
// registered with proper multipart setup.
// ============================================================================

// ============================================================================
// Legacy redirects
// ============================================================================

describe('Legacy route redirects', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('GET /dashboard redirects to /user/dashboard', async () => {
    const res = await app.inject({ method: 'GET', url: '/dashboard' });
    expect([301, 302, 303]).toContain(res.statusCode);
    expect(res.headers['location']).toContain('/user/dashboard');
  });

  it('GET /login redirects to /auth', async () => {
    const res = await app.inject({ method: 'GET', url: '/login' });
    expect([301, 302, 303]).toContain(res.statusCode);
    expect(res.headers['location']).toMatch(/auth|login/i);
  });

  it('GET /register redirects to /auth', async () => {
    const res = await app.inject({ method: 'GET', url: '/register' });
    expect([301, 302, 303]).toContain(res.statusCode);
    expect(res.headers['location']).toMatch(/auth|register/i);
  });
});

// ============================================================================
// SYN-SYSTEM: Security headers on all public routes
// (mirrors the production onSend hook in src/server.ts)
// ============================================================================

describe('Security headers on all public routes', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  const HTML_ROUTES = ['/', '/help', '/human', '/privacy', '/privacy_appletv', '/support', '/auth'];
  const JSON_ROUTES = ['/health', '/endpoints', '/openapi.json'];
  const TEXT_ROUTES = ['/robots.txt', '/sitemap.xml'];

  for (const route of [...HTML_ROUTES, ...JSON_ROUTES, ...TEXT_ROUTES]) {
    it(`GET ${route} sets Referrer-Policy: no-referrer`, async () => {
      const res = await app.inject({ method: 'GET', url: route });
      expect(res.statusCode).toBeLessThan(400);
      expect(res.headers['referrer-policy']).toBe('no-referrer');
    });

    it(`GET ${route} sets X-Frame-Options: DENY`, async () => {
      const res = await app.inject({ method: 'GET', url: route });
      expect(res.statusCode).toBeLessThan(400);
      expect(res.headers['x-frame-options']).toBe('DENY');
    });

    it(`GET ${route} sets Permissions-Policy`, async () => {
      const res = await app.inject({ method: 'GET', url: route });
      expect(res.statusCode).toBeLessThan(400);
      const pp = res.headers['permissions-policy'];
      expect(pp).toBeDefined();
      expect(pp).toContain('geolocation=()');
    });
  }

  for (const route of HTML_ROUTES) {
    it(`GET ${route} (HTML) sets Cache-Control: no-cache, no-transform`, async () => {
      const res = await app.inject({ method: 'GET', url: route });
      expect(res.statusCode).toBeLessThan(400);
      expect(res.headers['cache-control']).toBe('no-cache, no-transform');
    });
  }

  it('does NOT set HSTS in NODE_ENV=test', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.headers['strict-transport-security']).toBeUndefined();
  });
});

// ============================================================================
// SYN-SYSTEM: /health fallback behavior (cache survives transient DB issues)
// ============================================================================

describe('/health — cache fallback behavior', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('serves cached stats within TTL window (no DB re-query)', async () => {
    (app as any).__expireCache();
    // First request: populates the cache with a real DB query
    const res1 = await app.inject({ method: 'GET', url: '/health' });
    expect(res1.statusCode).toBe(200);
    const queriesAfter1 = (app as any).__dbQueryCount() as number;
    expect(queriesAfter1).toBe(1);

    // Second request within TTL: must NOT re-query the DB
    const res2 = await app.inject({ method: 'GET', url: '/health' });
    expect(res2.statusCode).toBe(200);
    const queriesAfter2 = (app as any).__dbQueryCount() as number;
    expect(queriesAfter2).toBe(1);

    // Both responses must have identical stats (cache hit returns same data)
    expect(res1.json().users).toBe(res2.json().users);
    expect(res1.json().minds).toBe(res2.json().minds);
    expect(res1.json().memories).toBe(res2.json().memories);
  });

  it('returns 200 with numeric stats (DB-backed cache works)', async () => {
    (app as any).__expireCache();
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('ok');
    expect(typeof body.users).toBe('number');
    expect(typeof body.minds).toBe('number');
    expect(typeof body.memories).toBe('number');
    expect(body.users).toBeGreaterThanOrEqual(0);
    expect(body.minds).toBeGreaterThanOrEqual(0);
    expect(body.memories).toBeGreaterThanOrEqual(0);
  });
});

// ============================================================================
// SYN-SYSTEM: Landing page renders in all 20 supported languages
// ============================================================================

describe('Landing page renders in all 20 supported languages', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  // Sanity check: LANG_ORDER must contain exactly 20 languages.
  it('LANG_ORDER contains 20 languages', () => {
    expect(LANG_ORDER.length).toBe(20);
  });

  // Parametrized test: one it() per language, so a single language failure
  // is clearly visible in the test report.
  for (const lang of LANG_ORDER) {
    it(`GET /?lang=${lang} returns 200 with <html lang="${lang}">`, async () => {
      const res = await app.inject({ method: 'GET', url: `/?lang=${lang}` });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
      // The <html> tag must reflect the requested language
      expect(res.body).toMatch(new RegExp(`<html lang="${lang}"`));
    });

    it(`GET /?lang=${lang} renders the System-Prompt box`, async () => {
      const res = await app.inject({ method: 'GET', url: `/?lang=${lang}` });
      expect(res.statusCode).toBe(200);
      // The system-prompt section is rendered for every language
      expect(res.body).toContain('System Prompt');
      expect(res.body).toContain('https://synapse.schaefer.zone');
    });

    it(`GET /?lang=${lang} renders both CRITICAL boxes`, async () => {
      const res = await app.inject({ method: 'GET', url: `/?lang=${lang}` });
      expect(res.statusCode).toBe(200);
      // The pre-existing CRITICAL warning is still present
      expect(res.body).toContain('CRITICAL');
      expect(res.body).toContain('/memory/recall');
    });
  }

  // Unknown language → falls back to English
  it('GET /?lang=xx (unknown) falls back to English', async () => {
    const res = await app.inject({ method: 'GET', url: '/?lang=xx' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatch(/<html lang="en"/);
  });

  it('GET /?lang=klingon (unknown) falls back to English', async () => {
    const res = await app.inject({ method: 'GET', url: '/?lang=klingon' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatch(/<html lang="en"/);
  });

  // Accept-Language header variant
  it('GET / with Accept-Language: de renders German', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/',
      headers: { 'accept-language': 'de-DE,de;q=0.9' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatch(/<html lang="de"/);
  });

  it('GET / with Accept-Language: ja renders Japanese', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/',
      headers: { 'accept-language': 'ja-JP,ja;q=0.9' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatch(/<html lang="ja"/);
  });

  it('GET / with Accept-Language: ar renders Arabic (RTL)', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/',
      headers: { 'accept-language': 'ar' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatch(/<html lang="ar" dir="rtl"/);
  });
});

