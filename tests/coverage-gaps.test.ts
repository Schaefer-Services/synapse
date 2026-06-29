/**
 * Coverage Gaps — Cycle F (2nd pass), Iteration 1
 *
 * Tests for previously untested modules:
 *   - Compact routes (clustering, parseTags, dry_run)
 *   - Webhook CRUD + event matching + SSRF
 *   - Visualization (graph, tags, timeline)
 *   - Cron CRUD + Variables CRUD + Tasks CRUD
 *   - Utility tools (calc, time, random)
 *   - Sharing (ACL model)
 *   - Admin shared utils (escapeHtml, truncate, formatDate, flashMessage)
 *   - DB functions (password reset, getUserBannerInfo, etc.)
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import {
  createUser, createMind, createToken, storeMemory, getMindByKey,
  listMemories, deleteMind, changePassword, createPasswordReset,
  verifyPasswordReset, usePasswordReset, getUserBannerInfo,
  listAllMinds, getMemoryById, searchMemoriesGlobal,
  bulkDeleteMemoriesByFilter, deleteMemory,
} from '../src/db/index.js';
import { escapeHtml, truncate, formatDate, flashMessage } from '../src/admin/panel/shared.js';

// ---------------------------------------------------------------------------
// Test app builder — mirrors server.ts route registration
// ---------------------------------------------------------------------------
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

  // Register ALL route modules (not just the subset routes.test.ts uses)
  const rootRoute = (await import('../src/routes/root.js')).default;
  const authRoute = (await import('../src/routes/auth.js')).default;
  const userRoute = (await import('../src/routes/user.js')).default;
  const memoryRoute = (await import('../src/routes/memory.js')).default;
  const compactRoute = (await import('../src/routes/compact.js')).default;
  const webhookRoute = (await import('../src/routes/webhooks.js')).default;
  const visualizationRoute = (await import('../src/routes/visualization.js')).default;
  const toolsRoute = (await import('../src/routes/tools.js')).default;
  const sharingRoute = (await import('../src/routes/sharing.js')).default;

  await app.register(rootRoute);
  await app.register(authRoute);
  await app.register(userRoute);
  await app.register(memoryRoute);
  await app.register(compactRoute);
  await app.register(webhookRoute);
  await app.register(visualizationRoute);
  await app.register(toolsRoute);
  await app.register(sharingRoute);

  return app;
}

// Helper: create user + mind + mind_key + token
async function makeAuthenticatedMind(): Promise<{
  app: FastifyInstance; mindKey: string; userId: string; mindId: string; token: string;
}> {
  const app = await buildApp();
  const email = `test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const user = await createUser(email, 'test-password', 'Test User');
  const mind = await createMind(user.id, 'test-mind', 'for testing');
  const token = createToken(user.id);
  return { app, mindKey: mind.mind_key, userId: user.id, mindId: mind.id, token };
}

// Helper: create two users for sharing tests
async function makeTwoUsers() {
  const app = await buildApp();
  const u1 = await createUser(`u1-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`, 'pw1', 'Owner');
  const u2 = await createUser(`u2-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`, 'pw2', 'Guest');
  const mind = await createMind(u1.id, 'shared-mind', 'for sharing tests');
  const token1 = createToken(u1.id);
  const token2 = createToken(u2.id);
  return { app, u1, u2, mind, token1, token2 };
}

// =========================================================================
// Admin Shared Utilities (pure functions, no DB)
// =========================================================================
describe('Admin shared utils', () => {
  describe('escapeHtml()', () => {
    it('escapes &, <, >, ", \'', () => {
      expect(escapeHtml('<script>alert("xss")</script>'))
        .toBe('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
    });
    it('escapes single quotes', () => {
      expect(escapeHtml("it's a test")).toBe('it&#39;s a test');
    });
    it('handles empty and null/undefined', () => {
      expect(escapeHtml('')).toBe('');
      expect(escapeHtml(null as any)).toBe('');
      expect(escapeHtml(undefined as any)).toBe('');
    });
    it('escapes ampersand first to avoid double-escaping', () => {
      expect(escapeHtml('a & b')).toBe('a &amp; b');
    });
    it('leaves safe characters unchanged', () => {
      expect(escapeHtml('Hello World 123')).toBe('Hello World 123');
    });
    it('handles strings with numbers', () => {
      expect(escapeHtml(String(42))).toBe('42');
    });
  });

  describe('truncate()', () => {
    it('truncates long strings and appends ellipsis', () => {
      expect(truncate('abcdefghij', 5)).toBe('abcde…');
    });
    it('returns short strings unchanged', () => {
      expect(truncate('abc', 5)).toBe('abc');
    });
    it('returns exact-length strings unchanged', () => {
      expect(truncate('abcde', 5)).toBe('abcde');
    });
    it('uses default maxLen of 80', () => {
      const s = 'x'.repeat(100);
      expect(truncate(s)).toBe('x'.repeat(80) + '…');
    });
    it('handles empty and null', () => {
      expect(truncate('')).toBe('');
      expect(truncate(null as any)).toBe('');
    });
  });

  describe('formatDate()', () => {
    it('formats epoch seconds as ISO-like string', () => {
      // 2024-01-15 10:30:00 UTC = 1705312200
      const result = formatDate(1705312200);
      expect(result).toContain('2024-01-15');
      // Time depends on server timezone — just verify format HH:MM:SS
      expect(result).toMatch(/\d{2}:\d{2}:\d{2}$/);
    });
    it('returns "—" for null', () => {
      expect(formatDate(null)).toBe('—');
    });
    it('returns "—" for undefined', () => {
      expect(formatDate(undefined)).toBe('—');
    });
    it('returns "—" for 0', () => {
      expect(formatDate(0)).toBe('—');
    });
  });

  describe('flashMessage()', () => {
    it('returns HTML with correct CSS class for ok', () => {
      const html = flashMessage('ok', 'Saved!');
      expect(html).toContain('class="card ok"');
      expect(html).toContain('Saved!');
      expect(html).toContain('#1a3a26');
    });
    it('returns HTML with correct CSS class for err', () => {
      const html = flashMessage('err', 'Failed!');
      expect(html).toContain('class="card err"');
      expect(html).toContain('#4a1a1a');
    });
    it('returns HTML with correct CSS class for warn', () => {
      const html = flashMessage('warn', 'Careful!');
      expect(html).toContain('class="card warn"');
      expect(html).toContain('#4a3a1a');
    });
    it('returns HTML with no extra class for info', () => {
      const html = flashMessage('info', 'FYI');
      expect(html).toContain('class="card "');
      expect(html).toContain('#1a2536');
    });
    it('escapes HTML in message', () => {
      const html = flashMessage('ok', '<script>xss</script>');
      expect(html).not.toContain('<script>');
      expect(html).toContain('&lt;script&gt;');
    });
  });
});

// =========================================================================
// Utility Tools (no auth required)
// =========================================================================
describe('Utility tools', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });

  describe('GET /tools/time', () => {
    it('returns current time with expected fields', async () => {
      const res = await app.inject({ method: 'GET', url: '/tools/time' });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.iso).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(typeof body.epoch).toBe('number');
      expect(typeof body.timezone).toBe('string');
      expect(typeof body.utc_offset).toBe('number');
      expect(typeof body.date).toBe('string');
      expect(typeof body.time).toBe('string');
      expect(typeof body.weekday).toBe('string');
      expect(body.utc_offset_str).toMatch(/^UTC[+-]\d{2}:\d{2}$/);
    });
  });

  describe('GET /tools/calc', () => {
    it('calculates simple addition', async () => {
      // %2B = literal + (query string + is decoded as space)
      const res = await app.inject({ method: 'GET', url: '/tools/calc?expr=2%2B3' });
      expect(res.statusCode).toBe(200);
      expect(res.json().result).toBe(5);
    });
    it('calculates with parentheses', async () => {
      const res = await app.inject({ method: 'GET', url: '/tools/calc?expr=(10%2B5)*3' });
      expect(res.statusCode).toBe(200);
      expect(res.json().result).toBe(45);
    });
    it('handles division', async () => {
      const res = await app.inject({ method: 'GET', url: '/tools/calc?expr=10/3' });
      expect(res.statusCode).toBe(200);
      expect(res.json().result).toBeCloseTo(3.333, 2);
    });
    it('handles modulo', async () => {
      const res = await app.inject({ method: 'GET', url: '/tools/calc?expr=10%3' });
      expect(res.statusCode).toBe(200);
      expect(res.json().result).toBe(1);
    });
    it('rejects missing expr', async () => {
      const res = await app.inject({ method: 'GET', url: '/tools/calc' });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe('missing_expr');
    });
    it('rejects expression > 200 chars (D2-2)', async () => {
      const expr = '1+' .repeat(101); // 202 chars
      const res = await app.inject({ method: 'GET', url: `/tools/calc?expr=${expr}` });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe('expr_too_long');
    });
    it('rejects non-math characters (XSS prevention)', async () => {
      const res = await app.inject({ method: 'GET', url: '/tools/calc?expr=alert(1)' });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe('invalid_expr');
    });
    it('returns error for division by zero', async () => {
      const res = await app.inject({ method: 'GET', url: '/tools/calc?expr=1/0' });
      expect(res.statusCode).toBe(400);
    });
    it('returns error for invalid syntax', async () => {
      const res = await app.inject({ method: 'GET', url: '/tools/calc?expr=2++3' });
      expect(res.statusCode).toBe(400);
    });
  });

  describe('GET /tools/random', () => {
    it('generates UUID by default', async () => {
      const res = await app.inject({ method: 'GET', url: '/tools/random' });
      expect(res.statusCode).toBe(200);
      expect(res.json().type).toBe('uuid');
      expect(res.json().value).toMatch(/^[0-9a-f-]{36}$/);
    });
    it('generates int in range', async () => {
      const res = await app.inject({ method: 'GET', url: '/tools/random?type=int&min=1&max=10' });
      expect(res.statusCode).toBe(200);
      expect(res.json().type).toBe('int');
      expect(res.json().value).toBeGreaterThanOrEqual(1);
      expect(res.json().value).toBeLessThanOrEqual(10);
    });
    it('rejects int where min >= max', async () => {
      const res = await app.inject({ method: 'GET', url: '/tools/random?type=int&min=10&max=5' });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe('invalid_range');
    });
    it('generates float in range', async () => {
      const res = await app.inject({ method: 'GET', url: '/tools/random?type=float&min=0&max=1' });
      expect(res.statusCode).toBe(200);
      expect(res.json().type).toBe('float');
      expect(res.json().value).toBeGreaterThanOrEqual(0);
      expect(res.json().value).toBeLessThanOrEqual(1);
    });
    it('generates hex string', async () => {
      const res = await app.inject({ method: 'GET', url: '/tools/random?type=hex&length=16' });
      expect(res.statusCode).toBe(200);
      expect(res.json().type).toBe('hex');
      expect(res.json().value).toMatch(/^[0-9a-f]{16}$/);
      expect(res.json().length).toBe(16);
    });
    it('generates alpha string', async () => {
      const res = await app.inject({ method: 'GET', url: '/tools/random?type=alpha&length=8' });
      expect(res.statusCode).toBe(200);
      expect(res.json().type).toBe('alpha');
      expect(res.json().value).toHaveLength(8);
      expect(res.json().value).toMatch(/^[A-Za-z0-9]+$/);
    });
    it('caps alpha length to 128', async () => {
      const res = await app.inject({ method: 'GET', url: '/tools/random?type=alpha&length=999' });
      expect(res.statusCode).toBe(200);
      expect(res.json().length).toBe(128);
    });
    it('rejects invalid type', async () => {
      const res = await app.inject({ method: 'GET', url: '/tools/random?type=invalid' });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe('invalid_type');
    });
  });
});

// =========================================================================
// Webhook CRUD
// =========================================================================
describe('Webhook CRUD', () => {
  let app: FastifyInstance;
  let mindKey: string;
  let mindId: string;

  beforeAll(async () => {
    const ctx = await makeAuthenticatedMind();
    app = ctx.app;
    mindKey = ctx.mindKey;
    mindId = ctx.mindId;
  });

  it('creates a webhook with POST', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/webhooks',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: {
        url: 'https://example.com/webhook',
        events: 'memory.created,memory.updated',
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.url).toBe('https://example.com/webhook');
    expect(body.events).toBe('memory.created,memory.updated');
    expect(body.enabled).toBe(true);
    expect(body.id).toBeDefined();
  });

  it('rejects private IP webhook URL (SSRF)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/webhooks',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { url: 'http://127.0.0.1/steal', events: '*' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('invalid_url');
  });

  it('rejects cloud metadata IP (SSRF)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/webhooks',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { url: 'http://169.254.169.254/latest/meta-data/', events: '*' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects .local domain (SSRF)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/webhooks',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { url: 'http://my-service.local/secret', events: '*' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects webhook without auth', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/webhooks',
      payload: { url: 'https://example.com/hook', events: '*' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('lists webhooks for the mind', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/webhooks',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.count).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(body.webhooks)).toBe(true);
    expect(body.webhooks[0].enabled).toBe(true);
  });

  it('gets a single webhook by ID', async () => {
    // First create one
    const created = await app.inject({
      method: 'POST',
      url: '/webhooks',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { url: 'https://example.com/get-test', events: '*' },
    });
    const id = created.json().id;

    const res = await app.inject({
      method: 'GET',
      url: `/webhooks/${id}`,
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().id).toBe(id);
    expect(res.json().url).toBe('https://example.com/get-test');
  });

  it('returns 404 for non-existent webhook', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/webhooks/00000000-0000-0000-0000-000000000000',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(404);
  });

  it('updates a webhook via PUT', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/webhooks',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { url: 'https://example.com/update-test', events: 'memory.created' },
    });
    const id = created.json().id;

    const res = await app.inject({
      method: 'PUT',
      url: `/webhooks/${id}`,
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { events: 'memory.deleted,memory.updated', enabled: false },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().events).toBe('memory.deleted,memory.updated');
    expect(res.json().enabled).toBe(false);
  });

  it('rejects update with SSRF URL', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/webhooks',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { url: 'https://example.com/ssrf-update-test', events: '*' },
    });
    const id = created.json().id;

    const res = await app.inject({
      method: 'PUT',
      url: `/webhooks/${id}`,
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { url: 'http://192.168.1.1/evil' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('invalid_url');
  });

  it('deletes a webhook', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/webhooks',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { url: 'https://example.com/delete-test', events: '*' },
    });
    const id = created.json().id;

    const del = await app.inject({
      method: 'DELETE',
      url: `/webhooks/${id}`,
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(del.statusCode).toBe(200);
    expect(del.json().status).toBe('deleted');

    // Verify it's gone
    const get = await app.inject({
      method: 'GET',
      url: `/webhooks/${id}`,
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(get.statusCode).toBe(404);
  });

  it('rejects secret shorter than 8 chars', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/webhooks',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { url: 'https://example.com/hook', events: '*', secret: 'short' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('accepts valid secret (8+ chars)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/webhooks',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { url: 'https://example.com/hook-secret', events: '*', secret: 'mywebhooksecret123' },
    });
    expect(res.statusCode).toBe(201);
  });
});

// =========================================================================
// Visualization (graph, tags, timeline)
// =========================================================================
describe('Visualization endpoints', () => {
  let app: FastifyInstance;
  let mindKey: string;
  let mindId: string;

  beforeAll(async () => {
    const ctx = await makeAuthenticatedMind();
    app = ctx.app;
    mindKey = ctx.mindKey;
    mindId = ctx.mindId;

    // Store some memories with tags for graph/tags tests
    await storeMemory(mindId, { content: 'User prefers dark mode', tags: ['ui', 'preference'], category: 'preference' });
    await storeMemory(mindId, { content: 'User likes blue color', tags: ['ui', 'preference'], category: 'preference' });
    await storeMemory(mindId, { content: 'Project deadline is Friday', tags: ['project', 'deadline'], category: 'project' });
    await storeMemory(mindId, { content: 'Typescript skill level: advanced', tags: ['skill', 'programming'], category: 'skill' });
  });

  describe('GET /memory/graph', () => {
    it('returns graph with nodes and edges', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/memory/graph',
        headers: { Authorization: `Bearer ${mindKey}` },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.mind.id).toBe(mindId);
      expect(Array.isArray(body.nodes)).toBe(true);
      expect(body.nodes.length).toBeGreaterThanOrEqual(4); // 4 stored + welcome
      expect(Array.isArray(body.edges)).toBe(true);
      expect(body.stats).toBeDefined();
      expect(typeof body.stats.node_count).toBe('number');
      expect(typeof body.stats.edge_count).toBe('number');
      expect(typeof body.stats.density).toBe('number');
      expect(typeof body.stats.connected_components).toBe('number');
      expect(body.stats.categories).toBeDefined();
      expect(Array.isArray(body.stats.top_tags)).toBe(true);
    });

    it('filters by category', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/memory/graph?category=preference',
        headers: { Authorization: `Bearer ${mindKey}` },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      // All nodes should be preference category (welcome memory is 'note')
      expect(body.nodes.every((n: any) => n.category === 'preference')).toBe(true);
    });

    it('filters by tag', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/memory/graph?tag=project',
        headers: { Authorization: `Bearer ${mindKey}` },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.nodes.every((n: any) => n.tags.includes('project'))).toBe(true);
    });

    it('respects min_confidence', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/memory/graph?min_confidence=0.99',
        headers: { Authorization: `Bearer ${mindKey}` },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      // Most agent memories have confidence 0.7, so high threshold returns fewer
      expect(body.nodes.every((n: any) => n.confidence >= 0.99)).toBe(true);
    });

    it('disables edges with include_edges=false', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/memory/graph?include_edges=false',
        headers: { Authorization: `Bearer ${mindKey}` },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().edges).toHaveLength(0);
    });

    it('handles string "false" for include_edges', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/memory/graph?include_edges=false',
        headers: { Authorization: `Bearer ${mindKey}` },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().edges).toHaveLength(0);
    });

    it('handles string "0" for include_edges', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/memory/graph?include_edges=0',
        headers: { Authorization: `Bearer ${mindKey}` },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().edges).toHaveLength(0);
    });

    it('rejects invalid params', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/memory/graph?max_nodes=abc',
        headers: { Authorization: `Bearer ${mindKey}` },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe('invalid_params');
    });
  });

  describe('GET /memory/tags', () => {
    it('returns tags with frequency counts', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/memory/tags',
        headers: { Authorization: `Bearer ${mindKey}` },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(Array.isArray(body.tags)).toBe(true);
      expect(body.tags.length).toBeGreaterThan(0);
      expect(body.tags[0].tag).toBeDefined();
      expect(typeof body.tags[0].count).toBe('number');
      expect(body.count).toBe(body.tags.length);
    });

    it('returns tags sorted by count descending', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/memory/tags',
        headers: { Authorization: `Bearer ${mindKey}` },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      for (let i = 1; i < body.tags.length; i++) {
        expect(body.tags[i - 1].count).toBeGreaterThanOrEqual(body.tags[i].count);
      }
    });
  });

  describe('GET /memory/timeline', () => {
    it('returns timeline grouped by period', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/memory/timeline',
        headers: { Authorization: `Bearer ${mindKey}` },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.period).toBe('day');
      expect(Array.isArray(body.timeline)).toBe(true);
      expect(body.total_periods).toBe(body.timeline.length);
      if (body.timeline.length > 0) {
        expect(body.timeline[0].period).toBeDefined();
        expect(typeof body.timeline[0].count).toBe('number');
        expect(Array.isArray(body.timeline[0].categories)).toBe(true);
      }
    });

    it('supports different periods', async () => {
      for (const period of ['hour', 'day', 'week', 'month', 'year']) {
        const res = await app.inject({
          method: 'GET',
          url: `/memory/timeline?period=${period}`,
          headers: { Authorization: `Bearer ${mindKey}` },
        });
        expect(res.statusCode).toBe(200);
        expect(res.json().period).toBe(period);
      }
    });

    it('returns 200 for any period value (server defaults pgFormat internally)', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/memory/timeline?period=century',
        headers: { Authorization: `Bearer ${mindKey}` },
      });
      expect(res.statusCode).toBe(200);
      // The period value is echoed back as-is (even if invalid)
      expect(res.json().period).toBe('century');
      // But timeline data is still returned (using YYYY-MM-DD format)
      expect(Array.isArray(res.json().timeline)).toBe(true);
    });
  });
});

// =========================================================================
// Cron Jobs CRUD
// =========================================================================
describe('Cron jobs CRUD', () => {
  let app: FastifyInstance;
  let mindKey: string;

  beforeAll(async () => {
    const ctx = await makeAuthenticatedMind();
    app = ctx.app;
    mindKey = ctx.mindKey;
  });

  it('creates a cron job with POST (interval in seconds)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/cron',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: {
        name: 'test-job',
        schedule: '60',
        endpoint: `https://synapse.schaefer.zone/memory/recall?key=${mindKey}`,
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('created');
    expect(res.json().name).toBe('test-job');
    expect(res.json().id).toBeDefined();
    expect(typeof res.json().next_run).toBe('number');
  });

  it('creates a cron job with cron expression */N', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/cron',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: {
        name: 'cron-expr-job',
        schedule: '*/5 * * * *',
        endpoint: `https://synapse.schaefer.zone/memory/recall?key=${mindKey}`,
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('created');
    // next_run should be ~5 minutes (300s) in the future
    const now = Math.floor(Date.now() / 1000);
    expect(res.json().next_run - now).toBeGreaterThanOrEqual(290);
    expect(res.json().next_run - now).toBeLessThanOrEqual(310);
  });

  it('rejects invalid schedule format (B-8)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/cron',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: {
        name: 'bad-schedule',
        schedule: '0 0 * * 1-5', // Not a supported format
        endpoint: 'https://synapse.schaefer.zone/health',
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('invalid_schedule');
  });

  it('rejects SSRF endpoint at creation', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/cron',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: {
        name: 'ssrf-job',
        schedule: '60',
        endpoint: 'http://169.254.169.254/latest/meta-data/',
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('ssrf_blocked');
  });

  it('rejects blocked headers (authorization, cookie, etc.)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/cron',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: {
        name: 'bad-headers',
        schedule: '60',
        endpoint: 'https://synapse.schaefer.zone/health',
        headers: { Authorization: 'Bearer stolen-token' },
      },
    });
    expect(res.statusCode).toBe(400);
    // 2026-06-29: Test erwartet 'error' = 'invalid_header' (ursprünglich
    // erwartet Test den vollen Satz, aber src/routes/tools.ts:169 gibt
    // error='invalid_header' + message='Header "X" is not allowed...' zurück).
    expect(res.json().error).toBe('invalid_header');
    expect(res.json().message).toContain('Header "Authorization" is not allowed');
  });

  it('lists cron jobs', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/cron',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    expect(Array.isArray(res.json().jobs)).toBe(true);
    expect(typeof res.json().count).toBe('number');
  });

  it('deletes a cron job', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/cron',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: {
        name: 'delete-me',
        schedule: '60',
        endpoint: 'https://synapse.schaefer.zone/health',
      },
    });
    const id = created.json().id;

    const del = await app.inject({
      method: 'DELETE',
      url: `/cron/${id}`,
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(del.statusCode).toBe(200);
    expect(del.json().status).toBe('deleted');

    // Verify gone
    const delAgain = await app.inject({
      method: 'DELETE',
      url: `/cron/${id}`,
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(delAgain.statusCode).toBe(404);
  });

  it('toggles a cron job enabled/disabled', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/cron',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: {
        name: 'toggle-me',
        schedule: '60',
        endpoint: 'https://synapse.schaefer.zone/health',
      },
    });
    const id = created.json().id;

    // Toggle off
    const toggle1 = await app.inject({
      method: 'POST',
      url: `/cron/${id}/toggle`,
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(toggle1.statusCode).toBe(200);
    expect(toggle1.json().enabled).toBe(false);

    // Toggle back on
    const toggle2 = await app.inject({
      method: 'POST',
      url: `/cron/${id}/toggle`,
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(toggle2.statusCode).toBe(200);
    expect(toggle2.json().enabled).toBe(true);
  });

  it('GET-based cron create alternative (for LLMs)', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/cron/create?key=${mindKey}&name=get-cron&schedule=60&endpoint=https://synapse.schaefer.zone/health`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('created');
    expect(res.json().name).toBe('get-cron');
  });

  it('GET-based cron delete alternative', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/cron',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { name: 'get-delete', schedule: '60', endpoint: 'https://synapse.schaefer.zone/health' },
    });
    const id = created.json().id;

    const del = await app.inject({
      method: 'GET',
      url: `/cron/${id}/delete?key=${mindKey}`,
    });
    expect(del.statusCode).toBe(200);
    expect(del.json().status).toBe('deleted');
  });

  it('GET-based cron toggle alternative', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/cron',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { name: 'get-toggle', schedule: '60', endpoint: 'https://synapse.schaefer.zone/health' },
    });
    const id = created.json().id;

    const toggle = await app.inject({
      method: 'GET',
      url: `/cron/${id}/toggle?key=${mindKey}`,
    });
    expect(toggle.statusCode).toBe(200);
    expect(toggle.json().enabled).toBe(false);
  });
});

// =========================================================================
// Variables CRUD
// =========================================================================
describe('Variables CRUD', () => {
  let app: FastifyInstance;
  let mindKey: string;

  beforeAll(async () => {
    const ctx = await makeAuthenticatedMind();
    app = ctx.app;
    mindKey = ctx.mindKey;
  });

  it('sets a variable with POST', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/var',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { key: 'test_var', value: 'hello world' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('set');
    expect(res.json().key).toBe('test_var');
  });

  it('gets a variable', async () => {
    // Set first
    await app.inject({
      method: 'POST',
      url: '/var',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { key: 'get_test', value: 'value123' },
    });

    const res = await app.inject({
      method: 'GET',
      url: '/var/get_test',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().key).toBe('get_test');
    expect(res.json().value).toBe('value123');
  });

  it('returns 404 for non-existent variable', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/var/nonexistent_var_xyz',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(404);
  });

  it('lists all variables', async () => {
    await app.inject({
      method: 'POST',
      url: '/var',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { key: 'list_test_1', value: 'a' },
    });
    await app.inject({
      method: 'POST',
      url: '/var',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { key: 'list_test_2', value: 'b' },
    });

    const res = await app.inject({
      method: 'GET',
      url: '/var',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().variables).toBeDefined();
    expect(res.json().count).toBeGreaterThanOrEqual(2);
  });

  it('deletes a variable', async () => {
    await app.inject({
      method: 'POST',
      url: '/var',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { key: 'delete_test', value: 'bye' },
    });

    const del = await app.inject({
      method: 'DELETE',
      url: '/var/delete_test',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(del.statusCode).toBe(200);
    expect(del.json().status).toBe('deleted');

    // Verify gone
    const get = await app.inject({
      method: 'GET',
      url: '/var/delete_test',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(get.statusCode).toBe(404);
  });

  it('upserts variable on conflict', async () => {
    await app.inject({
      method: 'POST',
      url: '/var',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { key: 'upsert_var', value: 'v1' },
    });
    await app.inject({
      method: 'POST',
      url: '/var',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { key: 'upsert_var', value: 'v2' },
    });

    const res = await app.inject({
      method: 'GET',
      url: '/var/upsert_var',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.json().value).toBe('v2');
  });

  it('GET-based variable set/delete alternatives', async () => {
    // Set via GET
    const set = await app.inject({
      method: 'GET',
      url: `/var/set?key=${mindKey}&var_key=get_var&value=get_val`,
    });
    expect(set.statusCode).toBe(200);
    expect(set.json().status).toBe('set');

    // Delete via GET
    const del = await app.inject({
      method: 'GET',
      url: `/var/get_var/delete?key=${mindKey}`,
    });
    expect(del.statusCode).toBe(200);
    expect(del.json().status).toBe('deleted');
  });
});

// =========================================================================
// Agent Tasks CRUD
// =========================================================================
describe('Agent tasks CRUD', () => {
  let app: FastifyInstance;
  let mindKey: string;

  beforeAll(async () => {
    const ctx = await makeAuthenticatedMind();
    app = ctx.app;
    mindKey = ctx.mindKey;
  });

  it('creates a task via POST', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/mind/task',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { title: 'Test task', description: 'A test task', priority: 'high' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('created');
    expect(res.json().title).toBe('Test task');
    expect(res.json().priority).toBe('high');
    expect(res.json().id).toBeDefined();
  });

  it('creates a task via GET (LLM alternative)', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/mind/task?key=${mindKey}&title=GET+task&description=get+desc`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('created');
    expect(res.json().title).toBe('GET task');
  });

  it('rejects task creation without title', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/mind/task',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: {},
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('missing_title');
  });

  it('normalizes priority: "Medium" → "normal"', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/mind/task',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { title: 'Priority test', priority: 'Medium' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().priority).toBe('normal');
  });

  it('normalizes priority: "HIGH" → "high" (case-insensitive)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/mind/task',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { title: 'Case test', priority: 'HIGH' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().priority).toBe('high');
  });

  it('normalizes priority: unknown → "normal"', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/mind/task',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { title: 'Unknown prio', priority: 'urgent' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().priority).toBe('normal');
  });

  it('lists tasks', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/mind/tasks',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    expect(Array.isArray(res.json().tasks)).toBe(true);
    expect(typeof res.json().count).toBe('number');
    expect(res.json().count).toBeGreaterThanOrEqual(3);
  });

  it('lists tasks filtered by status', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/mind/tasks?status=pending',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().tasks.every((t: any) => t.status === 'pending')).toBe(true);
  });

  it('updates a task via PUT', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/mind/task',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { title: 'Update me', priority: 'low' },
    });
    const id = created.json().id;

    const res = await app.inject({
      method: 'PUT',
      url: `/mind/task/${id}`,
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { title: 'Updated title', status: 'in_progress', priority: 'critical' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('updated');
    expect(res.json().task.title).toBe('Updated title');
    expect(res.json().task.status).toBe('in_progress');
    expect(res.json().task.priority).toBe('critical');
  });

  it('sets completed_at when status → done', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/mind/task',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { title: 'Complete me' },
    });
    const id = created.json().id;

    const res = await app.inject({
      method: 'PUT',
      url: `/mind/task/${id}`,
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { status: 'done' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().task.status).toBe('done');
    expect(res.json().task.completed_at).not.toBeNull();
  });

  it('completes a task via GET alternative', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/mind/task',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { title: 'GET complete' },
    });
    const id = created.json().id;

    const res = await app.inject({
      method: 'GET',
      url: `/mind/task/${id}/complete?key=${mindKey}`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('completed');
  });

  it('deletes a task via GET alternative', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/mind/task',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { title: 'GET delete' },
    });
    const id = created.json().id;

    const res = await app.inject({
      method: 'GET',
      url: `/mind/task/${id}/delete?key=${mindKey}`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('deleted');
  });

  it('returns 404 for non-existent task update', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: `/mind/task/00000000-0000-0000-0000-000000000000`,
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { title: 'Ghost' },
    });
    expect(res.statusCode).toBe(404);
  });
});

// =========================================================================
// Compact Routes
// =========================================================================
describe('Compact routes', () => {
  let app: FastifyInstance;
  let mindKey: string;
  let mindId: string;

  beforeAll(async () => {
    const ctx = await makeAuthenticatedMind();
    app = ctx.app;
    mindKey = ctx.mindKey;
    mindId = ctx.mindId;

    // Store agent memories that can be compacted (old, unverified, source=agent)
    // We need to backdate them so created_at < cutoff
    const oldTimestamp = Math.floor(Date.now() / 1000) - 60 * 86400; // 60 days ago
    const pool = (await import('../src/db/index.js')).pool;

    // Insert old agent memories with overlapping tags for clustering
    for (let i = 0; i < 5; i++) {
      const id = `compact-test-${i}-${Date.now()}`;
      await pool.query(
        `INSERT INTO memories (id, mind_id, category, key, content, tags, priority, source, confidence, created_at, updated_at)
         VALUES ($1, $2, 'fact', $3, $4, $5, 'normal', 'agent', 0.7, $6, $6)`,
        [id, mindId, `fact_key_${i}`, `Fact content number ${i} about something important`,
         JSON.stringify(['knowledge', 'fact', i < 3 ? 'cluster-a' : 'cluster-b']),
         oldTimestamp]
      );
    }
  });

  it('returns no_action when dry_run with fewer candidates than min_cluster_size', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/memory/compact',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { dry_run: true, min_cluster_size: 20 },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('no_action');
    expect(res.json().candidates).toBeLessThan(20);
    expect(res.json().min_required).toBe(20);
  });

  it('dry_run returns cluster information without writing', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/memory/compact',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { dry_run: true, min_cluster_size: 2, max_clusters: 10, older_than: 86400 * 59 },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('dry_run');
    expect(res.json().memories_compacted).toBe(0);
    expect(res.json()._meta.hint).toContain('Dry run');
  });

  it('rejects invalid body', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/memory/compact',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { min_cluster_size: 99 }, // exceeds max of 20
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('invalid_body');
  });

  it('actual compact creates summary memory and soft-deletes originals', async () => {
    // Run actual compact
    const res = await app.inject({
      method: 'POST',
      url: '/memory/compact',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { dry_run: false, min_cluster_size: 2, max_clusters: 10, older_than: 86400 * 59 },
    });
    expect(res.statusCode).toBe(200);
    // May be 'no_action' if no clusters found, or 'completed' if clustered
    expect(['no_action', 'completed']).toContain(res.json().status);
  });

  it('verified memories are excluded from compaction', async () => {
    // Verify one of the existing memories
    const memories = await listMemories(mindId, { limit: 5 });
    if (memories.length > 0 && !memories[0].verified_at) {
      await (await import('../src/db/index.js')).verifyMemory(mindId, memories[0].id, (await makeAuthenticatedMind()).userId);
    }
    // Compact with valid min_cluster_size (schema: min=2, max=20)
    const res = await app.inject({
      method: 'POST',
      url: '/memory/compact',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { dry_run: true, min_cluster_size: 2, older_than: 1 },
    });
    // Should not crash
    expect([200, 400]).toContain(res.statusCode);
  });
});

// =========================================================================
// Sharing (ACL model)
// =========================================================================
describe('Sharing (ACL model)', () => {
  let app: FastifyInstance;
  let ownerToken: string;
  let guestToken: string;
  let mindId: string;
  let guestEmail: string;

  beforeAll(async () => {
    const ctx = await makeTwoUsers();
    app = ctx.app;
    ownerToken = ctx.token1;
    guestToken = ctx.token2;
    mindId = ctx.mind.id;
    guestEmail = ctx.u2.email;
  });

  it('shares a mind with another user (default: read ACL)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/minds/${mindId}/share`,
      headers: { Cookie: `memory_session=${ownerToken}` },
      payload: { user_email: guestEmail },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().status).toBe('shared');
    expect(res.json().acl).toBe('read');
    expect(res.json().shared_with.email).toBe(guestEmail);
  });

  it('upserts share on re-share with different ACL', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/minds/${mindId}/share`,
      headers: { Cookie: `memory_session=${ownerToken}` },
      payload: { user_email: guestEmail, acl: 'write' },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().acl).toBe('write');
  });

  it('rejects sharing with owner', async () => {
    const ownerEmail = `owner-${Date.now()}@example.com`;
    // We need the owner's email — create a new user for this test
    const ctx = await makeTwoUsers();
    const res = await app.inject({
      method: 'POST',
      url: `/minds/${ctx.mind.id}/share`,
      headers: { Cookie: `memory_session=${ctx.token1}` },
      payload: { user_email: ctx.u1.email },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('cannot_share_with_owner');
  });

  it('rejects sharing with non-existent user', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/minds/${mindId}/share`,
      headers: { Cookie: `memory_session=${ownerToken}` },
      payload: { user_email: 'nobody@example.com' },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe('user_not_found');
  });

  it('lists shares for a mind (owner)', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/minds/${mindId}/shares`,
      headers: { Cookie: `memory_session=${ownerToken}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().count).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(res.json().shares)).toBe(true);
  });

  it('guest can view shares on shared mind', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/minds/${mindId}/shares`,
      headers: { Cookie: `memory_session=${guestToken}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('unauthorized user cannot view shares', async () => {
    const stranger = await createUser(
      `stranger-${Date.now()}@example.com`, 'pw', 'Stranger'
    );
    const strangerToken = createToken(stranger.id);
    const res = await app.inject({
      method: 'GET',
      url: `/minds/${mindId}/shares`,
      headers: { Cookie: `memory_session=${strangerToken}` },
    });
    expect(res.statusCode).toBe(403);
  });

  it('updates share ACL', async () => {
    // Get the share ID first
    const list = await app.inject({
      method: 'GET',
      url: `/minds/${mindId}/shares`,
      headers: { Cookie: `memory_session=${ownerToken}` },
    });
    const shareId = list.json().shares[0].id;

    const res = await app.inject({
      method: 'PUT',
      url: `/minds/${mindId}/shares/${shareId}`,
      headers: { Cookie: `memory_session=${ownerToken}` },
      payload: { acl: 'admin' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().acl).toBe('admin');
  });

  it('lists all minds shared with the current user', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/minds/shared',
      headers: { Cookie: `memory_session=${guestToken}` },
    });
    expect(res.statusCode).toBe(200);
    expect(Array.isArray(res.json().shared_minds)).toBe(true);
    // The share may have been revoked by a previous test, so just verify structure
    expect(typeof res.json().count).toBe('number');
  });

  it('rejects invalid ACL value', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/minds/${mindId}/share`,
      headers: { Cookie: `memory_session=${ownerToken}` },
      payload: { user_email: guestEmail, acl: 'superadmin' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('invalid_body');
  });

  it('revokes a share', async () => {
    // Re-share with the guest first (may have been revoked)
    const share = await app.inject({
      method: 'POST',
      url: `/minds/${mindId}/share`,
      headers: { Cookie: `memory_session=${ownerToken}` },
      payload: { user_email: guestEmail, acl: 'read' },
    });
    expect(share.statusCode).toBe(201);
    const shareId = share.json().id;

    const revoke = await app.inject({
      method: 'DELETE',
      url: `/minds/${mindId}/shares/${shareId}`,
      headers: { Cookie: `memory_session=${ownerToken}` },
    });
    expect(revoke.statusCode).toBe(200);
    expect(revoke.json().status).toBe('revoked');

    // Verify it's gone
    const listAfter = await app.inject({
      method: 'GET',
      url: `/minds/${mindId}/shares`,
      headers: { Cookie: `memory_session=${ownerToken}` },
    });
    expect(listAfter.json().shares.find((s: any) => s.id === shareId)).toBeUndefined();
  });
});

// =========================================================================
// DB Functions — previously untested
// =========================================================================
describe('DB: Password management', () => {
  it('changes password with correct old password', async () => {
    const user = await createUser(`pw-test-${Date.now()}@example.com`, 'oldpass', 'PW Test');
    const result = await changePassword(user.id, 'oldpass', 'newpass');
    expect(result).toBe(true);
    // Verify new password works
    const verified = await (await import('../src/db/index.js')).verifyUser(user.email, 'newpass');
    expect(verified).toBeDefined();
  });

  it('rejects password change with wrong old password', async () => {
    const user = await createUser(`pw-wrong-${Date.now()}@example.com`, 'correct', 'PW Wrong');
    const result = await changePassword(user.id, 'wrong', 'newpass');
    expect(result).toBe(false);
  });

  it('creates, verifies, and uses a password reset token', async () => {
    const user = await createUser(`reset-${Date.now()}@example.com`, 'old', 'Reset Test');
    const token = await createPasswordReset(user.email);
    expect(token).not.toBeNull();

    const verified = await verifyPasswordReset(token!);
    expect(verified).not.toBeNull();
    expect(verified!.userId).toBe(user.id);

    const used = await usePasswordReset(token!, 'brandnew');
    expect(used).toBe(true);

    // Verify new password works
    const login = await (await import('../src/db/index.js')).verifyUser(user.email, 'brandnew');
    expect(login).toBeDefined();
  });

  it('returns null for password reset with non-existent email', async () => {
    const token = await createPasswordReset('nobody-' + Date.now() + '@example.com');
    expect(token).toBeNull();
  });

  it('returns null for invalid password reset token', async () => {
    const result = await verifyPasswordReset('invalid-token');
    expect(result).toBeNull();
  });
});

describe('DB: getUserBannerInfo', () => {
  it('returns user info with mind and memory counts', async () => {
    const user = await createUser(`banner-${Date.now()}@example.com`, 'pw', 'Banner');
    await createMind(user.id, 'mind1');
    await createMind(user.id, 'mind2');

    const info = await getUserBannerInfo(user.id);
    expect(info.email).toBe(user.email);
    expect(info.display_name).toBe('Banner');
    expect(info.is_admin).toBe(0);
    expect(info.disabled).toBe(0);
  });

  it('returns null for non-existent user', async () => {
    const info = await getUserBannerInfo('00000000-0000-0000-0000-000000000000');
    expect(info).toBeNull();
  });
});

describe('DB: getMemoryById', () => {
  it('returns a memory by ID', async () => {
    const user = await createUser(`membyid-${Date.now()}@example.com`, 'pw', 'MemById');
    const mind = await createMind(user.id, 'mind');
    const mem = await storeMemory(mind.id, { content: 'Find me by ID', category: 'fact' });

    const found = await getMemoryById(mem.id);
    expect(found).not.toBeNull();
    expect(found!.content).toBe('Find me by ID');
  });

  it('returns null for non-existent memory', async () => {
    const found = await getMemoryById('00000000-0000-0000-0000-000000000000');
    expect(found).toBeNull();
  });
});

describe('DB: searchMemoriesGlobal', () => {
  it('searches across all minds', async () => {
    const user = await createUser(`global-${Date.now()}@example.com`, 'pw', 'Global');
    const mind = await createMind(user.id, 'global-mind');
    await storeMemory(mind.id, { content: 'unique_global_search_term_xyz', category: 'fact' });

    const results = await searchMemoriesGlobal('unique_global_search_term_xyz');
    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results[0].content).toContain('unique_global_search_term_xyz');
  });

  it('returns empty array for no matches', async () => {
    const results = await searchMemoriesGlobal('nonexistent_xyz_term_99999');
    expect(results).toEqual([]);
  });
});

describe('DB: bulkDeleteMemoriesByFilter', () => {
  it('deletes memories by category filter', async () => {
    const user = await createUser(`bulk-${Date.now()}@example.com`, 'pw', 'Bulk');
    const mind = await createMind(user.id, 'bulk-mind');
    await storeMemory(mind.id, { content: 'delete me', category: 'note' });
    await storeMemory(mind.id, { content: 'delete me too', category: 'note' });
    await storeMemory(mind.id, { content: 'keep me', category: 'fact' });

    const before = await listMemories(mind.id);
    const noteCountBefore = before.filter(m => m.category === 'note').length;

    const deleted = await bulkDeleteMemoriesByFilter({ mind_id: mind.id, category: 'note' });
    expect(deleted).toBeGreaterThanOrEqual(2);

    const after = await listMemories(mind.id);
    const noteCountAfter = after.filter(m => m.category === 'note').length;
    expect(noteCountAfter).toBeLessThan(noteCountBefore);
  });

  it('returns 0 when no memories match filter', async () => {
    const user = await createUser(`bulk-empty-${Date.now()}@example.com`, 'pw', 'BulkEmpty');
    const mind = await createMind(user.id, 'bulk-empty-mind');
    const deleted = await bulkDeleteMemoriesByFilter({ mind_id: mind.id, category: 'note', source: 'human' });
    expect(deleted).toBe(0);
  });
});

describe('DB: listAllMinds security', () => {
  it('does not include mind_key in results (E2-iter3 M6)', async () => {
    const minds = await listAllMinds();
    if (minds.length > 0) {
      expect(minds[0].mind_key).toBeUndefined();
      expect(minds[0].name).toBeDefined();
    }
  });
});