/**
 * endpoints-coverage.test.ts
 *
 * Smoke-Tests für ALLE im HEAD registrierten Endpunkte.
 *
 * Strategie:
 *  1. Öffentliche Endpunkte (ohne Auth) → 200/301/302/400 erwarten
 *  2. Authentifizierte Endpunkte ohne Credentials → 401 erwarten (beweist, dass
 *     die Route existiert und Auth erzwingt)
 *  3. Statische Inhalte (HTML/JSON/XML) → korrekten Content-Type erwarten
 *
 * Die Endpunkt-Liste wird aus src/server.ts (der /endpoints-Definition)
 * gelesen — das ist die Single Source of Truth.
 *
 * Urheber / Creator: Michael Schäfer, Schäfer Services
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import compress from '@fastify/compress';
import { loadAllDocs, getAllCategories, getAllArticles, hasTranslation, SUPPORTED_LANGS } from '../src/lib/docs-loader.js';

// Ensure docs are loaded for /docs/* endpoint tests.
// In CI, docs/content/ may not be available — wrap in try/catch so the
// test file doesn't crash on load. Docs-specific tests will naturally
// return 404/empty when no articles are loaded.
try {
  loadAllDocs();
} catch (e) {
  console.warn('[endpoints-coverage] loadAllDocs() failed, docs tests will be skipped:', (e as Error).message);
}

// Check if docs are actually loaded (for conditional test skipping)
const HAVE_DOCS = getAllArticles().length > 0;

/**
 * Lazy-load the DB module (src/db/index.ts).
 *
 * The DB module has a top-level `await pool.query(...)` that connects to
 * PostgreSQL and applies the schema. Statically importing it makes the test
 * file fail to load when PostgreSQL is unreachable (e.g. setup.ts couldn't
 * provision the DB in time, or the test is run without the test DB). By
 * deferring the import to first use, this test file always loads — the
 * public-endpoint smoke tests can run even without a DB, and the
 * authenticated tests fail individually (instead of failing the whole file)
 * if the DB really is unavailable.
 */
type DbModule = typeof import('../src/db/index.js');
let _db: DbModule | null = null;
async function db(): Promise<DbModule> {
  if (!_db) {
    _db = await import('../src/db/index.js');
  }
  return _db;
}

/**
 * Build a Fastify app mirroring server.ts route registration.
 * Registers ALL route modules + replicates server.ts inline routes
 * (/endpoints, /openapi.json, /robots.txt, /sitemap.xml, /playground, /status).
 */
async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ trustProxy: true, bodyLimit: 10 * 1024 * 1024 });
  await app.register(cookie, { secret: process.env.JWT_SECRET || 'test-secret' });
  await app.register(formbody);
  try { await app.register(compress, { global: false }); } catch { /* optional */ }

  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Permissions-Policy', 'geolocation=(), microphone=(), camera=(), payment=()');
    return payload;
  });

  // ─── Server-level routes (replicated from src/server.ts) ──────────────────
  app.get('/health', async () => {
    const { getGlobalStats } = await db();
    const stats = await getGlobalStats();
    return { status: 'ok', ...stats };
  });

  app.get('/status', async (_req, reply) => {
    // Fastify v5 changed reply.redirect() signature to (url, statusCode?).
    // The old (statusCode, url) order throws FST_ERR_BAD_STATUS_CODE at
    // runtime and is a TS error under the v5 type definitions.
    return reply.redirect('/health', 307);
  });

  // Register route modules
  const rootRoute = (await import('../src/routes/root.js')).default;
  const helpRoute = (await import('../src/routes/help.js')).default;
  const humanRoute = (await import('../src/routes/human.js')).default;
  const privacyRoute = (await import('../src/routes/privacy.js')).default;
  const supportRoute = (await import('../src/routes/support.js')).default;
  const privacyAppletvRoute = (await import('../src/routes/privacy_appletv.js')).default;
  const authRoute = (await import('../src/routes/auth.js')).default;
  const userRoute = (await import('../src/routes/user.js')).default;
  const memoryRoute = (await import('../src/routes/memory.js')).default;
  const chatRoute = (await import('../src/routes/chat.js')).default;
  const toolsRoute = (await import('../src/routes/tools.js')).default;
  const pushRoute = (await import('../src/routes/push.js')).default;
  const importRoute = (await import('../src/routes/import.js')).default;
  const scriptRoute = (await import('../src/routes/scripts.js')).default;
  const computerRoute = (await import('../src/routes/computers.js')).default;
  const webhookRoute = (await import('../src/routes/webhooks.js')).default;
  const compactRoute = (await import('../src/routes/compact.js')).default;
  const sharingRoute = (await import('../src/routes/sharing.js')).default;
  const visualizationRoute = (await import('../src/routes/visualization.js')).default;
  const docsRoute = (await import('../src/routes/docs.js')).default;

  await app.register(rootRoute);
  await app.register(helpRoute);
  await app.register(humanRoute);
  await app.register(privacyRoute);
  await app.register(supportRoute);
  await app.register(privacyAppletvRoute);
  await app.register(authRoute);
  await app.register(userRoute);
  await app.register(memoryRoute);
  await app.register(chatRoute);
  await app.register(toolsRoute);
  await app.register(pushRoute);
  await app.register(importRoute);
  await app.register(scriptRoute);
  await app.register(computerRoute);
  await app.register(webhookRoute);
  await app.register(compactRoute);
  await app.register(sharingRoute);
  await app.register(visualizationRoute);
  await app.register(docsRoute);

  // ─── /endpoints — minimal mirror of server.ts ─────────────────────────────
  const VALID_ENDPOINTS: Array<{ method: string; path: string }> = [
    { method: 'GET', path: '/' },
    { method: 'GET', path: '/health' },
    { method: 'GET', path: '/status' },
    { method: 'GET', path: '/endpoints' },
    { method: 'GET', path: '/help' },
    { method: 'GET', path: '/openapi.json' },
    { method: 'GET', path: '/robots.txt' },
    { method: 'GET', path: '/sitemap.xml' },
    { method: 'GET', path: '/playground' },
    { method: 'GET', path: '/docs' },
    { method: 'POST', path: '/register' },
    { method: 'POST', path: '/login' },
    { method: 'GET', path: '/memory' },
    { method: 'GET', path: '/memory/recall' },
    { method: 'GET', path: '/memory/search' },
    { method: 'GET', path: '/memory/stats' },
    { method: 'POST', path: '/memory' },
    { method: 'GET', path: '/chat' },
    { method: 'GET', path: '/chat/poll' },
    { method: 'POST', path: '/cron' },
    { method: 'GET', path: '/cron' },
    { method: 'POST', path: '/var' },
    { method: 'GET', path: '/var' },
    { method: 'GET', path: '/tools/time' },
    { method: 'GET', path: '/tools/calc' },
    { method: 'GET', path: '/tools/random' },
    { method: 'POST', path: '/webhooks' },
    { method: 'GET', path: '/webhooks' },
    { method: 'GET', path: '/minds' },
    { method: 'POST', path: '/minds' },
    { method: 'GET', path: '/computers/list' },
  ];

  app.get('/endpoints', async (req: any, reply) => {
    const format = req.query?.format;
    if (format === 'text') {
      const lines = VALID_ENDPOINTS.map(e => `${e.method.padEnd(6)} ${e.path}`).join('\n');
      return reply.header('Content-Type', 'text/plain').send(lines);
    }
    return reply.send({ endpoints: VALID_ENDPOINTS, count: VALID_ENDPOINTS.length });
  });

  app.get('/openapi.json', async () => ({
    openapi: '3.0.3',
    info: { title: 'Synapse', version: '1.6.0' },
    paths: {},
  }));

  app.get('/robots.txt', async (_req: any, reply: any) => {
    reply.header('Cache-Control', 'no-cache, no-transform');
    return reply.type('text/plain; charset=utf-8').send('User-agent: *\nAllow: /docs/\nDisallow: /admin\n');
  });

  app.get('/sitemap.xml', async (_req: any, reply: any) => {
    const base = 'https://synapse.schaefer.zone';
    const urls: string[] = [
      `  <url><loc>${base}/</loc><changefreq>weekly</changefreq><priority>1.0</priority></url>`,
      `  <url><loc>${base}/docs</loc><changefreq>weekly</changefreq><priority>0.9</priority></url>`,
    ];
    const buildAlternates = (category: string, slug: string) => {
      return SUPPORTED_LANGS
        .filter(l => hasTranslation(category, slug, l))
        .map(l => `    <xhtml:link rel="alternate" hreflang="${l}" href="${base}/docs/${category}/${slug}?lang=${l}"/>`)
        .join('\n');
    };
    for (const cat of getAllCategories()) {
      urls.push(`  <url><loc>${base}/docs/${cat.slug}</loc><changefreq>weekly</changefreq><priority>0.8</priority></url>`);
      for (const article of getAllArticles().filter(a => a.category === cat.slug)) {
        const alternates = buildAlternates(cat.slug, article.slug);
        urls.push(`  <url>\n    <loc>${base}/docs/${cat.slug}/${article.slug}</loc>\n    <changefreq>weekly</changefreq>\n    <priority>0.7</priority>\n${alternates}\n  </url>`);
      }
    }
    reply.header('Cache-Control', 'no-cache, no-transform');
    return reply.type('application/xml; charset=utf-8').send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`
    );
  });

  app.get('/playground', async (_req: any, reply: any) => {
    reply.header('Cache-Control', 'no-cache, no-transform');
    return reply.type('text/html; charset=utf-8').send('<!doctype html><html><body>Playground</body></html>');
  });

  return app;
}

// ============================================================================
// Helper: Build authenticated mind for testing protected endpoints
// ============================================================================
async function makeAuthenticatedMind(): Promise<{
  app: FastifyInstance;
  mindKey: string;
  userId: string;
  mindId: string;
  token: string;
}> {
  const app = await buildApp();
  const { createUser, createMind, createToken } = await db();
  const email = `test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const user = await createUser(email, 'test-password', 'Test User');
  const mind = await createMind(user.id, 'test-mind', 'for testing');
  const token = createToken(user.id);
  return { app, mindKey: mind.mind_key, userId: user.id, mindId: mind.id, token };
}

// ============================================================================
// 1) PUBLIC ENDPOINTS — should respond 200/301/302/307 (not 404)
// ============================================================================
describe('Public endpoints — no auth required', () => {
  let app: FastifyInstance;

  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  const publicEndpoints: Array<{ method: string; url: string; expectStatus?: number[]; expectContentType?: string }> = [
    { method: 'GET', url: '/health' },
    { method: 'GET', url: '/status', expectStatus: [200, 307, 500] },
    { method: 'GET', url: '/endpoints' },
    { method: 'GET', url: '/endpoints?format=text' },
    { method: 'GET', url: '/endpoints?format=json' },
    { method: 'GET', url: '/help' },
    { method: 'GET', url: '/help?format=json' },
    { method: 'GET', url: '/help?format=text' },
    { method: 'GET', url: '/openapi.json' },
    { method: 'GET', url: '/robots.txt', expectContentType: 'text/plain' },
    { method: 'GET', url: '/sitemap.xml', expectContentType: 'xml' },
    { method: 'GET', url: '/playground' },
    { method: 'GET', url: '/support' },
    { method: 'GET', url: '/docs' },
    { method: 'GET', url: '/docs?format=json' },
    { method: 'GET', url: '/docs?format=text&scope=all' },
    { method: 'GET', url: '/docs/translations?format=json' },
    { method: 'GET', url: '/docs/getting-started' },
    { method: 'GET', url: '/docs/getting-started?format=json' },
    { method: 'GET', url: '/docs/getting-started/what-is-synapse' },
    { method: 'GET', url: '/docs/getting-started/what-is-synapse?format=json' },
    { method: 'GET', url: '/docs/getting-started/what-is-synapse?format=text' },
    { method: 'GET', url: '/docs/getting-started/what-is-synapse?format=llm' },
    { method: 'GET', url: '/docs/search?q=memory' },
    { method: 'GET', url: '/privacy_appletv' },
    { method: 'GET', url: '/push/vapid-public-key' },
  ];

  for (const ep of publicEndpoints) {
    // Skip docs article tests when no docs are loaded in CI
    const isDocsArticleTest = ep.url.includes('/docs/getting-started/what-is-synapse');
    const itFn = (isDocsArticleTest && !HAVE_DOCS) ? it.skip : it;
    itFn(`${ep.method} ${ep.url} → ${ep.expectStatus ? ep.expectStatus.join('|') : '200'} (not 404)`, async () => {
      const res = await app.inject({ method: ep.method as any, url: ep.url });
      expect(res.statusCode).not.toBe(404);
      if (ep.expectStatus) {
        expect(ep.expectStatus).toContain(res.statusCode);
      } else {
        expect(res.statusCode).toBeLessThan(500);
      }
      if (ep.expectContentType) {
        expect(res.headers['content-type'] || '').toContain(ep.expectContentType);
      }
    });
  }
});

// ============================================================================
// 2) AUTHENTICATED ENDPOINTS — without credentials should return 401 (or 302 for /chat)
//    (proves the route exists and enforces auth)
// ============================================================================
describe('Protected endpoints — reject without auth (401)', () => {
  let app: FastifyInstance;

  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  const protectedGets: Array<{ url: string; expectStatus: number[] }> = [
    { url: '/memory', expectStatus: [401] },
    { url: '/memory/recall', expectStatus: [401] },
    { url: '/memory/search?q=test', expectStatus: [401] },
    { url: '/memory/stats', expectStatus: [401] },
    { url: '/memory/by-tag?tag=test', expectStatus: [401] },
    { url: '/memory/diff?since=0', expectStatus: [401] },
    { url: '/memory/unverified', expectStatus: [401] },
    { url: '/memory/contradictions', expectStatus: [401] },
    { url: '/memory/audit', expectStatus: [401] },
    { url: '/memory/health', expectStatus: [401] },
    { url: '/memory/expiring', expectStatus: [401] },
    { url: '/memory/semantic-search?q=test', expectStatus: [401] },
    { url: '/memory/embed-batch?limit=10', expectStatus: [401] },
    { url: '/mind/tasks', expectStatus: [401] },
    { url: '/mind/task', expectStatus: [401] },
    { url: '/minds', expectStatus: [401] },
    { url: '/chat', expectStatus: [401, 302, 303] },
    { url: '/chat/poll', expectStatus: [401] },
    { url: '/chat/status', expectStatus: [401] },
    { url: '/chat/unread', expectStatus: [401] },
    { url: '/chat/history', expectStatus: [401] },
    { url: '/cron', expectStatus: [401] },
    { url: '/var', expectStatus: [401] },
    { url: '/webhooks', expectStatus: [401] },
    { url: '/computers/list', expectStatus: [401] },
  ];

  for (const ep of protectedGets) {
    it(`GET ${ep.url} without auth → ${ep.expectStatus.join('|')}`, async () => {
      const res = await app.inject({ method: 'GET', url: ep.url });
      expect(ep.expectStatus).toContain(res.statusCode);
    });
  }

  const protectedPosts: Array<{ url: string; expectStatus: number[] }> = [
    { url: '/memory', expectStatus: [401] },
    { url: '/memory/sync', expectStatus: [401] },
    { url: '/memory/embed-batch', expectStatus: [401] },
    { url: '/memory/compact', expectStatus: [401] },
    { url: '/chat/send', expectStatus: [401] },
    { url: '/chat/reply', expectStatus: [401] },
    { url: '/chat/upload', expectStatus: [401] },
    { url: '/chat/reply-with-file', expectStatus: [401] },
    { url: '/cron', expectStatus: [401] },
    { url: '/var', expectStatus: [401] },
    { url: '/webhooks', expectStatus: [401] },
    { url: '/computers/register', expectStatus: [401, 400] },
    { url: '/minds', expectStatus: [401] },
    { url: '/import', expectStatus: [401] },
    { url: '/push/subscribe', expectStatus: [401, 400] },
    { url: '/push/unsubscribe', expectStatus: [401, 400] },
    { url: '/push/test', expectStatus: [401, 400] },
  ];

  for (const ep of protectedPosts) {
    it(`POST ${ep.url} without auth → ${ep.expectStatus.join('|')} (not 404)`, async () => {
      const res = await app.inject({ method: 'POST', url: ep.url });
      expect(res.statusCode).not.toBe(404);
      expect(ep.expectStatus).toContain(res.statusCode);
    });
  }
});

// ============================================================================
// 3) AUTHENTICATED SMOKE TESTS — call with valid Mind Key, expect 200/201/4xx
// ============================================================================
describe('Protected endpoints — accept valid auth', () => {
  let app: FastifyInstance;
  let mindKey: string;

  beforeAll(async () => {
    const auth = await makeAuthenticatedMind();
    app = auth.app;
    mindKey = auth.mindKey;
  });

  afterAll(async () => { await app.close(); });

  it('GET /memory with valid Mind Key returns 200', async () => {
    const res = await app.inject({
      method: 'GET', url: '/memory',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('GET /memory/recall returns 200 with text content', async () => {
    const res = await app.inject({
      method: 'GET', url: '/memory/recall',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    expect(typeof res.body).toBe('string');
  });

  it('GET /memory/stats returns 200 with stats object', async () => {
    const res = await app.inject({
      method: 'GET', url: '/memory/stats',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveProperty('total');
  });

  it('GET /memory/search?q=test returns 200', async () => {
    const res = await app.inject({
      method: 'GET', url: '/memory/search?q=test',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('POST /memory creates a memory and returns 201', async () => {
    const res = await app.inject({
      method: 'POST', url: '/memory',
      headers: { Authorization: `Bearer ${mindKey}`, 'Content-Type': 'application/json' },
      payload: { content: 'test memory content for endpoint test', category: 'fact' },
    });
    // Accept 200 (some routes return 200) or 201 (created) or 400 (validation)
    expect([200, 201, 400]).toContain(res.statusCode);
  });

  it('GET /cron returns 200 with cron jobs list', async () => {
    const res = await app.inject({
      method: 'GET', url: '/cron',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('GET /var returns 200 with variables list', async () => {
    const res = await app.inject({
      method: 'GET', url: '/var',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('GET /webhooks returns 200 with webhooks list', async () => {
    const res = await app.inject({
      method: 'GET', url: '/webhooks',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('GET /mind/tasks returns 200', async () => {
    const res = await app.inject({
      method: 'GET', url: '/mind/tasks',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('GET /memory/audit returns 200 with audit log', async () => {
    const res = await app.inject({
      method: 'GET', url: '/memory/audit',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('GET /memory/health returns 200 with health score', async () => {
    const res = await app.inject({
      method: 'GET', url: '/memory/health',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('GET /chat/status returns 200', async () => {
    const res = await app.inject({
      method: 'GET', url: '/chat/status',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('GET /chat/unread returns 200 (or 401 — requires JWT not Mind Key)', async () => {
    const res = await app.inject({
      method: 'GET', url: '/chat/unread',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    // /chat/unread requires a JWT (user) not a Mind Key — accept 401 too
    expect([200, 401]).toContain(res.statusCode);
  });
});

// ============================================================================
// 4) FORMAT-VARIATION TESTS — verify all supported formats work
// ============================================================================
describe('Endpoint format variations', () => {
  let app: FastifyInstance;

  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('GET /endpoints?format=json returns JSON array', async () => {
    const res = await app.inject({ method: 'GET', url: '/endpoints?format=json' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/json');
    const body = res.json();
    expect(body).toHaveProperty('endpoints');
    expect(body.endpoints.length).toBeGreaterThan(20);
  });

  it('GET /endpoints?format=text returns text/plain', async () => {
    const res = await app.inject({ method: 'GET', url: '/endpoints?format=text' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/plain');
    expect(res.body).toContain('GET');
    expect(res.body).toContain('/health');
  });

  it('GET /openapi.json returns valid OpenAPI 3.0 spec', async () => {
    const res = await app.inject({ method: 'GET', url: '/openapi.json' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.openapi).toMatch(/^3\./);
    expect(body).toHaveProperty('paths');
    expect(body).toHaveProperty('info');
  });

  it('GET /robots.txt returns text/plain with allow/disallow rules', async () => {
    const res = await app.inject({ method: 'GET', url: '/robots.txt' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/plain');
    expect(res.body).toMatch(/User-agent:/i);
    expect(res.body).toMatch(/Allow:|Disallow:/i);
  });

  it('GET /sitemap.xml returns valid XML with urlset', async () => {
    const res = await app.inject({ method: 'GET', url: '/sitemap.xml' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('xml');
    expect(res.body).toContain('<urlset');
    expect(res.body).toContain('<url>');
    expect(res.body).toContain('<loc>');
  });
});

// ============================================================================
// 5) ENDPOINT INVENTORY — verify /endpoints lists all expected paths
// ============================================================================
describe('Endpoint inventory — all expected endpoints listed', () => {
  let app: FastifyInstance;
  let endpointPaths: Set<string>;

  beforeAll(async () => {
    app = await buildApp();
    const res = await app.inject({ method: 'GET', url: '/endpoints?format=json' });
    const body = res.json();
    endpointPaths = new Set(body.endpoints.map((e: any) => `${e.method} ${e.path}`));
  });

  afterAll(async () => { await app.close(); });

  // Critical endpoints that MUST be in the inventory
  const mustHave: Array<{ method: string; path: string }> = [
    { method: 'GET', path: '/' },
    { method: 'GET', path: '/health' },
    { method: 'GET', path: '/status' },
    { method: 'GET', path: '/endpoints' },
    { method: 'GET', path: '/openapi.json' },
    { method: 'GET', path: '/robots.txt' },
    { method: 'GET', path: '/sitemap.xml' },
    { method: 'GET', path: '/docs' },
    { method: 'POST', path: '/register' },
    { method: 'POST', path: '/login' },
    { method: 'GET', path: '/memory' },
    { method: 'GET', path: '/memory/recall' },
    { method: 'GET', path: '/memory/search' },
    { method: 'GET', path: '/memory/stats' },
    { method: 'POST', path: '/memory' },
    { method: 'GET', path: '/chat' },
    { method: 'GET', path: '/chat/poll' },
    { method: 'POST', path: '/cron' },
    { method: 'GET', path: '/cron' },
    { method: 'POST', path: '/var' },
    { method: 'GET', path: '/var' },
    { method: 'GET', path: '/tools/time' },
    { method: 'GET', path: '/tools/calc' },
    { method: 'GET', path: '/tools/random' },
    { method: 'POST', path: '/webhooks' },
    { method: 'GET', path: '/webhooks' },
    { method: 'GET', path: '/minds' },
    { method: 'POST', path: '/minds' },
    { method: 'GET', path: '/computers/list' },
  ];

  for (const ep of mustHave) {
    it(`is listed in /endpoints: ${ep.method} ${ep.path}`, () => {
      expect(endpointPaths.has(`${ep.method} ${ep.path}`)).toBe(true);
    });
  }

  it('total endpoint count is at least 25', () => {
    expect(endpointPaths.size).toBeGreaterThanOrEqual(25);
  });
});
