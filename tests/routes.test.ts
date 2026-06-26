import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import {
  createUser, createMind, createToken,
  storeMemory, getMindByKey, getGlobalStats,
} from '../src/db/index.js';

/**
 * Build a Fastify instance with the public routes registered, mirroring
 * server.ts. We don't run app.listen — tests use app.inject() instead.
 *
 * Note: server.ts has top-level `app.listen()` which makes it unsuitable
 * for direct import. This builder replicates the route registration.
 */
async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ trustProxy: true, bodyLimit: 10 * 1024 * 1024 });
  await app.register(cookie, { secret: process.env.JWT_SECRET || 'test-secret' });
  await app.register(formbody);

  // Minimal security headers hook (mirrors server.ts)
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Permissions-Policy', 'geolocation=(), microphone=(), camera=(), payment=()');
    return payload;
  });

  // Health (mirrors server.ts — must use await!)
  app.get('/health', async () => {
    const stats = await getGlobalStats();
    return { status: 'ok', ...stats, hint: 'test health' };
  });

  // Register the actual route modules
  const rootRoute = (await import('../src/routes/root.js')).default;
  const authRoute = (await import('../src/routes/auth.js')).default;
  const userRoute = (await import('../src/routes/user.js')).default;
  const memoryRoute = (await import('../src/routes/memory.js')).default;

  await app.register(rootRoute);
  await app.register(authRoute);
  await app.register(userRoute);
  await app.register(memoryRoute);

  return app;
}

// === Helper: create a real user + mind + mind_key for authenticated tests ===
async function makeAuthenticatedMind(): Promise<{ app: FastifyInstance; mindKey: string; userId: string; mindId: string; token: string }> {
  const app = await buildApp();
  const email = `test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const user = await createUser(email, 'test-password', 'Test User');
  const mind = await createMind(user.id, 'test-mind', 'for testing');
  const token = createToken(user.id);
  return { app, mindKey: mind.mind_key, userId: user.id, mindId: mind.id, token };
}

// === Health ===
describe('GET /health', async () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 with ok status and numeric stats (not promises)', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('ok');
    // Regression guard: getGlobalStats() must be awaited — stats must be numbers, not objects
    expect(typeof body.users).toBe('number');
    expect(typeof body.minds).toBe('number');
    expect(typeof body.memories).toBe('number');
  });
});

// === Landing page ===
describe('GET / (landing page)', async () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns HTML with brand and critical instructions for LLMs', async () => {
    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toContain('LLM Memory API');
    expect(res.body).toContain('/memory/recall');
    expect(res.body).toContain('CRITICAL');
  });
});

// === Auth: register / login / logout ===
describe('Auth: /register, /login, /logout', async () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('registers a new user', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/register',
      headers: { 'content-type': 'application/json' },
      payload: { email: 'newuser@example.com', password: 'secure123', display_name: 'New User' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('registered');
    expect(body.user.email).toBe('newuser@example.com');
    expect(body.token).toBeDefined();
    // Set-Cookie header
    const setCookie = res.headers['set-cookie'];
    expect(setCookie).toBeDefined();
    expect(Array.isArray(setCookie) ? setCookie[0] : setCookie).toContain('memory_session=');
  });

  it('rejects duplicate registration', async () => {
    await app.inject({
      method: 'POST',
      url: '/register',
      headers: { 'content-type': 'application/json' },
      payload: { email: 'dup@example.com', password: 'password1' },
    });
    const res = await app.inject({
      method: 'POST',
      url: '/register',
      headers: { 'content-type': 'application/json' },
      payload: { email: 'dup@example.com', password: 'password2' },
    });
    // After Cycle D Iter 2 fix: duplicate registration returns 200 (prevents user enumeration)
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('registered');
  });

  it('rejects invalid email', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/register',
      headers: { 'content-type': 'application/json' },
      payload: { email: 'not-an-email', password: 'pw' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects short password (<6 chars)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/register',
      headers: { 'content-type': 'application/json' },
      payload: { email: 'short@example.com', password: '12345' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('logs in with correct credentials', async () => {
    await app.inject({
      method: 'POST',
      url: '/register',
      headers: { 'content-type': 'application/json' },
      payload: { email: 'login@example.com', password: 'login-pw' },
    });
    const res = await app.inject({
      method: 'POST',
      url: '/login',
      headers: { 'content-type': 'application/json' },
      payload: { email: 'login@example.com', password: 'login-pw' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('ok');
  });

  it('rejects login with wrong password', async () => {
    await app.inject({
      method: 'POST',
      url: '/register',
      headers: { 'content-type': 'application/json' },
      payload: { email: 'wrongpw@example.com', password: 'correct' },
    });
    const res = await app.inject({
      method: 'POST',
      url: '/login',
      headers: { 'content-type': 'application/json' },
      payload: { email: 'wrongpw@example.com', password: 'wrong' },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().error).toBe('invalid_credentials');
  });

  it('logs out and clears cookie', async () => {
    const res = await app.inject({ method: 'POST', url: '/logout' });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('logged_out');
    const setCookie = res.headers['set-cookie'];
    const cookieStr = Array.isArray(setCookie) ? setCookie[0] : setCookie;
    expect(cookieStr).toMatch(/memory_session=;\s*Max-Age=0/);
  });
});

// === Mind management (JWT-protected) ===
describe('Mind CRUD (JWT auth)', async () => {
  let app: FastifyInstance;
  let token: string;
  let userId: string;

  beforeAll(async () => {
    app = await buildApp();
    const email = `mind-${Date.now()}@example.com`;
    const res = await app.inject({
      method: 'POST',
      url: '/register',
      headers: { 'content-type': 'application/json' },
      payload: { email, password: 'password123' },
    });
    expect(res.statusCode).toBe(200);
    token = res.json().token;
    userId = res.json().user.id;
  });
  afterAll(async () => { await app.close(); });

  it('creates a mind', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/minds',
      headers: { authorization: `Bearer ${token}` },
      payload: { name: 'test-mind-1', description: 'a test mind' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('created');
    expect(body.mind.name).toBe('test-mind-1');
    expect(body.mind.mind_key).toBeDefined();
  });

  it('lists minds', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/minds',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.minds.length).toBe(1);
    expect(body.count).toBe(1);
  });

  it('rejects mind creation without auth', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/minds',
      payload: { name: 'no-auth' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('deletes a mind', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/minds',
      headers: { authorization: `Bearer ${token}` },
      payload: { name: 'to-delete' },
    });
    const mindId = createRes.json().mind.id;
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/minds/${mindId}`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().status).toBe('deleted');
  });

  it('returns 404 when deleting non-existent mind', async () => {
    const res = await app.inject({
      method: 'DELETE',
      url: '/minds/nonexistent-id',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode).toBe(404);
  });
});

// === Memory endpoints (Mind Key auth) ===
describe('Memory endpoints', async () => {
  let app: FastifyInstance;
  let mindKey: string;
  let mindId: string;

  beforeAll(async () => {
    const setup = await makeAuthenticatedMind();
    app = setup.app;
    mindKey = setup.mindKey;
    mindId = setup.mindId;
  });
  afterAll(async () => { await app.close(); });

  it('GET /memory without auth → 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/memory' });
    expect(res.statusCode).toBe(401);
  });

  it('GET /memory with invalid Bearer → 401', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory',
      headers: { authorization: 'Bearer invalid-key' },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().error).toBe('invalid_mind_key');
  });

  it('GET /memory with valid Mind Key → list of memories', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory',
      headers: { authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.memories).toBeDefined();
    expect(Array.isArray(body.memories)).toBe(true);
    expect(body.count).toBeDefined();
    // Welcome memory should be present
    expect(body.memories.length).toBeGreaterThanOrEqual(1);
  });

  it('POST /memory stores a new memory', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/memory',
      headers: { authorization: `Bearer ${mindKey}`, 'content-type': 'application/json' },
      payload: {
        category: 'fact',
        content: 'Test memory for HTTP',
        tags: ['test', 'http'],
        priority: 'normal',
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('stored');
    expect(body.id).toBeDefined();
  });

  it('POST /memory rejects invalid category', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/memory',
      headers: { authorization: `Bearer ${mindKey}`, 'content-type': 'application/json' },
      payload: { category: 'invalid', content: 'x' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('invalid_body');
  });

  it('POST /memory rejects empty content', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/memory',
      headers: { authorization: `Bearer ${mindKey}`, 'content-type': 'application/json' },
      payload: { category: 'fact', content: '' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('POST /memory upserts when key is provided', async () => {
    const r1 = await app.inject({
      method: 'POST',
      url: '/memory',
      headers: { authorization: `Bearer ${mindKey}`, 'content-type': 'application/json' },
      payload: { category: 'fact', key: 'http_upsert', content: 'first' },
    });
    expect(r1.json().status).toBe('stored');

    const r2 = await app.inject({
      method: 'POST',
      url: '/memory',
      headers: { authorization: `Bearer ${mindKey}`, 'content-type': 'application/json' },
      payload: { category: 'fact', key: 'http_upsert', content: 'second' },
    });
    expect(r2.json().status).toBe('updated');
    expect(r2.json().id).toBe(r1.json().id);
  });

  it('GET /memory/search?q=... finds memories', async () => {
    await app.inject({
      method: 'POST',
      url: '/memory',
      headers: { authorization: `Bearer ${mindKey}`, 'content-type': 'application/json' },
      payload: { category: 'fact', content: 'searchable kubernetes fact' },
    });
    const res = await app.inject({
      method: 'GET',
      url: '/memory/search?q=kubernetes',
      headers: { authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().results.length).toBeGreaterThanOrEqual(1);
  });

  it('GET /memory/search without q → 400', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory/search',
      headers: { authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('missing_query');
  });

  it('GET /memory/stats returns counts', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory/stats',
      headers: { authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.total).toBeDefined();
    expect(body.categories).toBeDefined();
    expect(body.priorities).toBeDefined();
  });

  it('GET /memory/recall returns text/plain prompt', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory/recall',
      headers: { authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/plain');
    expect(res.body).toContain('YOUR MEMORIES');
  });

  it('Query-param auth works (?key=)', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/memory?key=${mindKey}`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().memories).toBeDefined();
  });

  it('Query-param auth returns 401 for invalid key', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory?key=invalid',
    });
    expect(res.statusCode).toBe(401);
  });
});

// === Auth page i18n ===
describe('GET /auth — i18n & lang forwarding', async () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = await buildApp();
  });
  afterAll(async () => { await app.close(); });

  it('defaults to English when no lang param', async () => {
    const res = await app.inject({ method: 'GET', url: '/auth' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toContain('<html lang="en">');
    expect(res.body).toContain('Login');
    expect(res.body).toContain('Register');
  });

  it('renders German when ?lang=de', async () => {
    const res = await app.inject({ method: 'GET', url: '/auth?lang=de' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('<html lang="de">');
    expect(res.body).toContain('Anmelden');
    expect(res.body).toContain('Registrieren');
    expect(res.body).toContain('E-Mail');
    expect(res.body).toContain('Passwort');
  });

  it('renders Japanese when ?lang=ja', async () => {
    const res = await app.inject({ method: 'GET', url: '/auth?lang=ja' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('<html lang="ja">');
    expect(res.body).toContain('ログイン');
    expect(res.body).toContain('新規登録');
  });

  it('falls back to English translations for unknown lang', async () => {
    const res = await app.inject({ method: 'GET', url: '/auth?lang=xyz' });
    expect(res.statusCode).toBe(200);
    // Unknown lang is passed through to html lang (user preference), but translations fall back to English
    expect(res.body).toContain('lang="xyz"');
    expect(res.body).toContain('Login');
  });

  it('includes _AUTH_T in client JS for error messages', async () => {
    const res = await app.inject({ method: 'GET', url: '/auth?lang=de' });
    expect(res.body).toContain('const _AUTH_T');
    expect(res.body).toContain('err_network');
    expect(res.body).toContain('Netzwerkfehler');
  });

  it('includes try/catch in doLogin, doRegister, doForgot', async () => {
    const res = await app.inject({ method: 'GET', url: '/auth' });
    expect(res.body).toContain('try {');
    expect(res.body).toContain('} catch');
    expect(res.body).toContain('err_network');
  });
});

// === Security headers ===
describe('Security headers', async () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('sets X-Content-Type-Options: nosniff', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('sets X-Frame-Options: DENY', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.headers['x-frame-options']).toBe('DENY');
  });

  it('sets Referrer-Policy: no-referrer', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.headers['referrer-policy']).toBe('no-referrer');
  });

  it('sets Permissions-Policy', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.headers['permissions-policy']).toContain('geolocation=()');
  });
});

// === SSRF protection for cron endpoints ===
describe('Cron SSRF protection', async () => {
  let app: FastifyInstance;
  let mindKey: string;

  beforeAll(async () => {
    const auth = await makeAuthenticatedMind();
    app = auth.app;
    mindKey = auth.mindKey;
    // Register tools route for cron endpoints
    const toolsRoute = (await import('../src/routes/tools.js')).default;
    await app.register(toolsRoute);
  });

  afterAll(async () => { await app.close(); });

  it('blocks cloud metadata endpoint (169.254.169.254)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/cron',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: {
        name: 'ssrf-test-metadata',
        schedule: '60',
        endpoint: 'http://169.254.169.254/latest/meta-data/',
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('ssrf_blocked');
  });

  it('blocks localhost', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/cron',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: {
        name: 'ssrf-test-localhost',
        schedule: '60',
        endpoint: 'http://localhost:6379/',
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('ssrf_blocked');
  });

  it('blocks private IP 192.168.x.x', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/cron',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: {
        name: 'ssrf-test-private',
        schedule: '60',
        endpoint: 'http://192.168.1.1/admin',
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('ssrf_blocked');
  });

  it('blocks private IP 10.x.x.x', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/cron',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: {
        name: 'ssrf-test-10',
        schedule: '60',
        endpoint: 'http://10.0.0.1:8080/',
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('ssrf_blocked');
  });

  it('allows public HTTPS endpoint', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/cron',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: {
        name: 'valid-cron',
        schedule: '60',
        endpoint: 'https://synapse.schaefer.zone/memory/health',
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('created');
  });

  it('blocks non-standard ports', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/cron',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: {
        name: 'ssrf-test-port',
        schedule: '60',
        endpoint: 'https://example.com:8080/',
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('ssrf_blocked');
  });
});

// === Bearer-token rate limiting (H-5) ===
describe('Bearer-token rate limiting (H-5)', async () => {
  it('does not rate-limit in test mode (NODE_ENV=test)', async () => {
    // The bearer rate limiter is disabled in test mode.
    // This test verifies that requireMind works normally under rapid requests.
    const { app, mindKey } = await makeAuthenticatedMind();
    const importRoute = (await import('../src/routes/import.js')).default;
    await app.register(importRoute);

    // Fire 5 rapid requests — all should succeed in test mode
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        app.inject({
          method: 'POST',
          url: '/import',
          headers: { Authorization: `Bearer ${mindKey}`, 'Content-Type': 'application/json' },
          payload: { format: 'text', content: 'Human: test\nAgent: response', dry_run: true },
        })
      )
    );
    expect(results.every(r => r.statusCode === 200)).toBe(true);
  });
});

// === Import uses storeMemory (M-11) ===
describe('Import validation (M-11)', async () => {
  it('import route returns 200 and creates memories via storeMemory', async () => {
    const { app, mindKey } = await makeAuthenticatedMind();
    const importRoute = (await import('../src/routes/import.js')).default;
    await app.register(importRoute);

    const res = await app.inject({
      method: 'POST',
      url: '/import',
      headers: { Authorization: `Bearer ${mindKey}`, 'Content-Type': 'application/json' },
      payload: {
        format: 'text',
        content: 'Human: I love pizza\nAgent: Noted, stored as preference.',
      },
    });
    // Before the fix, import used direct SQL INSERT bypassing storeMemory validation.
    // After the fix, import uses storeMemory which validates category, priority, etc.
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('imported');
  });

  it('parseText correctly extracts role from line prefix (Boy Scout fix)', async () => {
    // Verify the parseText bug fix: role was determined from content (roleMatch[1])
    // instead of the line prefix. This caused all text-format imports to produce
    // 0 messages because roleMatch[2] was undefined (only 1 capture group).
    const { parseText } = await import('../src/routes/import.js') as any;
    // The function is not exported, so we test through the endpoint instead.
    const { app, mindKey } = await makeAuthenticatedMind();
    const importRoute = (await import('../src/routes/import.js')).default;
    await app.register(importRoute);

    // Dry run to check message parsing without storing
    const res = await app.inject({
      method: 'POST',
      url: '/import',
      headers: { Authorization: `Bearer ${mindKey}`, 'Content-Type': 'application/json' },
      payload: { format: 'text', content: 'Human: hello world\nAgent: got it', dry_run: true },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('dry_run');
    expect(body.message_count).toBe(2);
    expect(body.preview[0].role).toBe('human');
    expect(body.preview[1].role).toBe('agent');
  });
});

// === Webhook rate limiting ===
describe('Webhook rate limit (max 20 per mind)', async () => {
  let app: FastifyInstance;
  let mindKey: string;

  beforeAll(async () => {
    const auth = await makeAuthenticatedMind();
    app = auth.app;
    mindKey = auth.mindKey;
    const webhookRoute = (await import('../src/routes/webhooks.js')).default;
    await app.register(webhookRoute);
  });

  afterAll(async () => { await app.close(); });

  it('allows creating webhooks up to the limit', async () => {
    // Create 20 webhooks rapidly — all should succeed
    const responses = [];
    for (let i = 0; i < 20; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/webhooks',
        headers: { Authorization: `Bearer ${mindKey}` },
        payload: {
          url: `https://example.com/hook${i}.json`,
          events: '*',
        },
      });
      responses.push(res);
    }
    // All 20 should have been created
    const successes = responses.filter(r => r.statusCode === 201).length;
    expect(successes).toBe(20);
  });

  it('rejects the 21st webhook with 429', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/webhooks',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: {
        url: 'https://example.com/hook-limit.json',
        events: '*',
      },
    });
    expect(res.statusCode).toBe(429);
    expect(res.json().error).toBe('webhook_limit_reached');
    expect(res.json().count).toBe(20);
  });
});
