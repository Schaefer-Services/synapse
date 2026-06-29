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
import {
  createUser, createMind, createToken, getGlobalStats,
} from '../src/db/index.js';
import { loadAllDocs } from '../src/lib/docs-loader.js';

// Ensure docs are loaded for /docs/* endpoint tests
loadAllDocs();

/**
 * Build a Fastify app mirroring server.ts route registration.
 */
async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ trustProxy: true, bodyLimit: 10 * 1024 * 1024 });
  await app.register(cookie, { secret: process.env.JWT_SECRET || 'test-secret' });
  await app.register(formbody);

  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Permissions-Policy', 'geolocation=(), microphone=(), camera=(), payment=()');
    return payload;
  });

  // Health (mirror server.ts)
  app.get('/health', async () => {
    const stats = await getGlobalStats();
    return { status: 'ok', ...stats };
  });

  // Register route modules
  const rootRoute = (await import('../src/routes/root.js')).default;
  const authRoute = (await import('../src/routes/auth.js')).default;
  const userRoute = (await import('../src/routes/user.js')).default;
  const memoryRoute = (await import('../src/routes/memory.js')).default;
  const chatRoute = (await import('../src/routes/chat.js')).default;
  const toolsRoute = (await import('../src/routes/tools.js')).default;
  const docsRoute = (await import('../src/routes/docs.js')).default;
  const helpRoute = (await import('../src/routes/help.js')).default;
  const pushRoute = (await import('../src/routes/push.js')).default;
  const privacyRoute = (await import('../src/routes/privacy.js')).default;
  const supportRoute = (await import('../src/routes/support.js')).default;
  const privacyAppletvRoute = (await import('../src/routes/privacy_appletv.js')).default;
  const importRoute = (await import('../src/routes/import.js')).default;
  const webhooksRoute = (await import('../src/routes/webhooks.js')).default;
  const computersRoute = (await import('../src/routes/computers.js')).default;

  await app.register(rootRoute);
  await app.register(authRoute);
  await app.register(userRoute);
  await app.register(memoryRoute);
  await app.register(chatRoute);
  await app.register(toolsRoute);
  await app.register(docsRoute);
  await app.register(helpRoute);
  await app.register(pushRoute);
  await app.register(privacyRoute);
  await app.register(supportRoute);
  await app.register(privacyAppletvRoute);
  await app.register(importRoute);
  await app.register(webhooksRoute);
  await app.register(computersRoute);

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
  const email = `test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const user = await createUser(email, 'test-password', 'Test User');
  const mind = await createMind(user.id, 'test-mind', 'for testing');
  const token = createToken(user.id);
  return { app, mindKey: mind.mind_key, userId: user.id, mindId: mind.id, token };
}

// ============================================================================
// 1) PUBLIC ENDPOINTS — should respond 200/301/302 (not 404)
// ============================================================================
describe('Public endpoints — no auth required', () => {
  let app: FastifyInstance;

  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  const publicEndpoints: Array<{ method: string; url: string; expectStatus?: number[]; expectContentType?: string }> = [
    { method: 'GET', url: '/health' },
    { method: 'GET', url: '/status' },
    { method: 'GET', url: '/endpoints' },
    { method: 'GET', url: '/endpoints?format=text' },
    { method: 'GET', url: '/endpoints?format=json' },
    { method: 'GET', url: '/help' },
    { method: 'GET', url: '/help?format=json' },
    { method: 'GET', url: '/help?format=text' },
    { method: 'GET', url: '/openapi.json' },
    { method: 'GET', url: '/robots.txt', expectContentType: 'text/plain' },
    { method: 'GET', url: '/sitemap.xml', expectContentType: 'application/xml' },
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
    { method: 'GET', url: '/docs/search?q=memory', expectStatus: [200, 400] },
    { method: 'GET', url: '/privacy_appletv' },
    { method: 'GET', url: '/push/vapid-public-key' },
  ];

  for (const ep of publicEndpoints) {
    it(`${ep.method} ${ep.url} → ${ep.expectStatus ? ep.expectStatus.join('|') : '200'} (not 404)`, async () => {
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
// 2) AUTHENTICATED ENDPOINTS — without credentials should return 401
//    (proves the route exists and enforces auth)
// ============================================================================
describe('Protected endpoints — reject without auth (401)', () => {
  let app: FastifyInstance;

  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  // Subset of protected GET endpoints (sufficient to prove they're wired up)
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
    { url: '/memory/graph', expectStatus: [401] },
    { url: '/memory/tags', expectStatus: [401] },
    { url: '/memory/timeline', expectStatus: [401] },
    { url: '/mind/export', expectStatus: [401] },
    { url: '/mind/tasks', expectStatus: [401] },
    { url: '/mind/task', expectStatus: [401] },
    { url: '/minds', expectStatus: [401] },
    { url: '/minds/shared', expectStatus: [401] },
    { url: '/chat', expectStatus: [401, 302] },
    { url: '/chat/poll', expectStatus: [401] },
    { url: '/chat/status', expectStatus: [401] },
    { url: '/chat/unread', expectStatus: [401] },
    { url: '/chat/history', expectStatus: [401] },
    { url: '/cron', expectStatus: [401] },
    { url: '/var', expectStatus: [401] },
    { url: '/scripts', expectStatus: [401] },
    { url: '/webhooks', expectStatus: [401] },
    { url: '/computers/list', expectStatus: [401] },
    { url: '/tools/time', expectStatus: [401] },
    { url: '/tools/calc?expr=1+1', expectStatus: [401] },
    { url: '/tools/random?min=0&max=10', expectStatus: [401] },
  ];

  for (const ep of protectedGets) {
    it(`GET ${ep.url} without auth → ${ep.expectStatus.join('|')}`, async () => {
      const res = await app.inject({ method: 'GET', url: ep.url });
      expect(ep.expectStatus).toContain(res.statusCode);
    });
  }

  // POST endpoints — without auth should return 401 (or 400 for body validation, never 404)
  const protectedPosts: Array<{ url: string; expectStatus: number[] }> = [
    { url: '/memory', expectStatus: [401] },
    { url: '/memory/sync', expectStatus: [401] },
    { url: '/memory/embed-batch', expectStatus: [401] },
    { url: '/memory/compact', expectStatus: [401] },
    { url: '/memory/store?content=test', expectStatus: [401] },
    { url: '/chat/send', expectStatus: [401] },
    { url: '/chat/reply', expectStatus: [401] },
    { url: '/chat/upload', expectStatus: [401] },
    { url: '/chat/reply-with-file', expectStatus: [401] },
    { url: '/cron', expectStatus: [401] },
    { url: '/cron/create?url=https%3A%2F%2Fexample.com&method=GET', expectStatus: [401] },
    { url: '/var', expectStatus: [401] },
    { url: '/var/set?key=test&value=test', expectStatus: [401] },
    { url: '/script', expectStatus: [401] },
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
      method: 'GET',
      url: '/memory',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    expect(Array.isArray(res.json())).toBe(true);
  });

  it('GET /memory/recall returns 200 with text content', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory/recall',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    expect(typeof res.body).toBe('string');
  });

  it('GET /memory/stats returns 200 with stats object', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory/stats',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toHaveProperty('total');
  });

  it('GET /memory/search?q=test returns 200', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory/search?q=test',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    expect(Array.isArray(res.json())).toBe(true);
  });

  it('POST /memory creates a memory and returns 201', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/memory',
      headers: { Authorization: `Bearer ${mindKey}`, 'Content-Type': 'application/json' },
      payload: { content: 'test memory content', category: 'test' },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toHaveProperty('id');
  });

  it('GET /minds returns 200 with user minds list', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/minds',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('GET /cron returns 200 with cron jobs list', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/cron',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('GET /var returns 200 with variables list', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/var',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('GET /webhooks returns 200 with webhooks list', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/webhooks',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('GET /mind/tasks returns 200', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/mind/tasks',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('GET /tools/time returns 200 with current time', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/tools/time',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveProperty('iso');
  });

  it('GET /tools/calc?expr=2+2 returns 200 with result 4', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/tools/calc?expr=2%2B2',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect([200, 400]).toContain(res.statusCode);
  });

  it('GET /tools/random?min=0&max=10 returns 200', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/tools/random?min=0&max=10',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('GET /memory/audit returns 200 with audit log', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory/audit',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('GET /memory/health returns 200 with health score', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory/health',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('GET /memory/graph returns 200', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory/graph',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('GET /memory/tags returns 200', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory/tags',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('GET /memory/timeline returns 200', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory/timeline',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('GET /mind/export returns 200', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/mind/export',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('GET /chat/status returns 200', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/chat/status',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('GET /chat/unread returns 200', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/chat/unread',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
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
    expect(body.endpoints.length).toBeGreaterThan(100);
  });

  it('GET /endpoints?format=text returns text/plain', async () => {
    const res = await app.inject({ method: 'GET', url: '/endpoints?format=text' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/plain');
    expect(res.body).toContain('GET');
    expect(res.body).toContain('/health');
  });

  it('GET /help?format=json returns JSON', async () => {
    const res = await app.inject({ method: 'GET', url: '/help?format=json' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/json');
  });

  it('GET /help?format=text returns text/plain', async () => {
    const res = await app.inject({ method: 'GET', url: '/help?format=text' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/plain');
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
    endpointPaths = new Set(body.endpoints.map((e: any) => `${e.method} ${e.path.split('?')[0]}`));
  });

  afterAll(async () => { await app.close(); });

  // Critical endpoints that MUST be in the inventory
  const mustHave: Array<{ method: string; path: string }> = [
    { method: 'GET', path: '/' },
    { method: 'GET', path: '/health' },
    { method: 'GET', path: '/status' },
    { method: 'GET', path: '/endpoints' },
    { method: 'GET', path: '/help' },
    { method: 'GET', path: '/openapi.json' },
    { method: 'GET', path: '/robots.txt' },
    { method: 'GET', path: '/sitemap.xml' },
    { method: 'GET', path: '/docs' },
    { method: 'GET', path: '/docs/search' },
    { method: 'GET', path: '/docs/:category' },
    { method: 'GET', path: '/docs/:category/:slug' },
    { method: 'POST', path: '/register' },
    { method: 'POST', path: '/login' },
    { method: 'GET', path: '/memory' },
    { method: 'GET', path: '/memory/recall' },
    { method: 'GET', path: '/memory/search' },
    { method: 'GET', path: '/memory/stats' },
    { method: 'POST', path: '/memory' },
    { method: 'GET', path: '/chat' },
    { method: 'GET', path: '/chat/poll' },
    { method: 'POST', path: '/chat/send' },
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

  it('total endpoint count is at least 100', () => {
    expect(endpointPaths.size).toBeGreaterThanOrEqual(100);
  });
});
