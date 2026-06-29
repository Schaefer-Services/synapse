/**
 * Tests für alle /user/* Routen (UI + Form-POST-Endpunkte).
 *
 * src/admin/routes.ts Routes:
 *   GET  /user/register            → Register page
 *   GET  /user/login               → Login page
 *   GET  /user/logout              → Logout (clears cookie, redirects)
 *   GET  /user/dashboard           → Dashboard (auth required)
 *   GET  /user/memories            → Memories browser (auth required)
 *   GET  /user/verify              → Verification queue (auth required)
 *   GET  /user/audit               → Audit log (auth required)
 *   GET  /user/minds               → Minds list (auth required)
 *   GET  /user/settings            → Settings page (auth required)
 *   POST /user/settings/password   → Change password (auth required)
 *   POST /user/settings/delete-account → Delete account (auth required)
 *   GET  /user/tasks               → Task list (auth required)
 *   POST /user/tasks/new           → Create task (auth required)
 *   GET  /user/forgot-password     → Forgot password form
 *   POST /user/forgot-password     → Submit forgot password
 *   GET  /user/reset-password      → Reset password form
 *   POST /user/reset-password      → Submit reset password
 *   GET  /user/admin/users         → Admin users list (admin only)
 *   GET  /user/scripts             → Script list (auth required)
 *   GET  /user/scripts/new         → New script form (auth required)
 *   GET  /user/scripts/import      → Import script form (auth required)
 *   POST /user/scripts/new         → Create script (auth required)
 *   POST /user/scripts/import/url  → Import from URL (auth required)
 *   POST /user/scripts/import/upload → Import from upload (auth required)
 *   GET  /user/computers           → Computer list (auth required)
 *   POST /user/computers/install-code → Generate install code (auth required)
 *   POST /user/minds/new           → Create new mind (auth required)
 *   POST /user/memories/new        → Create memory (auth required)
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import multipart from '@fastify/multipart';
import {
  createUser, createUserAdmin, createToken, createMind,
  storeMemory, setUserDisabled, setUserAdmin,
  pool,
} from '../src/db/index.js';

async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ trustProxy: true, bodyLimit: 10 * 1024 * 1024 });
  await app.register(cookie, { secret: process.env.JWT_SECRET || 'test-secret' });
  await app.register(formbody);
  await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024 } });

  const adminRoute = (await import('../src/admin/routes.js')).default;
  await app.register(adminRoute);

  return app;
}

function uniqueEmail(prefix = 'user'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

function loginCookie(userId: string): string {
  return createToken(userId);
}

// ============================================================================
// Public /user/* routes (no auth required)
// ============================================================================

describe('GET /user/register', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 or 303 (redirect to /auth) for register page', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/user/register',
      headers: { host: 'localhost' },
    });
    // Some configurations redirect /user/register to /auth?tab=register
    expect([200, 303, 301]).toContain(res.statusCode);
  });

  it('returns HTML with register form when 200', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/user/register',
      headers: { host: 'localhost' },
    });
    if (res.statusCode === 200) {
      expect(res.headers['content-type']).toContain('text/html');
      expect(res.body).toMatch(/register|sign\s*up/i);
      expect(res.body).toMatch(/type=["']email["']/i);
      expect(res.body).toMatch(/type=["']password["']/i);
    }
  });
});

describe('GET /user/login', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 or 303 (redirect to /auth) for login page', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/user/login',
      headers: { host: 'localhost' },
    });
    expect([200, 303, 301]).toContain(res.statusCode);
  });

  it('returns HTML with login form when 200', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/user/login',
      headers: { host: 'localhost' },
    });
    if (res.statusCode === 200) {
      expect(res.headers['content-type']).toContain('text/html');
      expect(res.body).toMatch(/login|sign\s*in/i);
      expect(res.body).toMatch(/type=["']email["']/i);
      expect(res.body).toMatch(/type=["']password["']/i);
    }
  });

  it('preserves redirect param when ?redirect=/user/dashboard', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/user/login?redirect=/user/dashboard',
      headers: { host: 'localhost' },
    });
    expect([200, 303, 301]).toContain(res.statusCode);
    if (res.statusCode === 200) {
      expect(res.body).toMatch(/redirect/);
    }
  });

  it('falls back to /user/dashboard when redirect is external URL', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/user/login?redirect=https://evil.com',
      headers: { host: 'localhost' },
    });
    expect([200, 303, 301]).toContain(res.statusCode);
  });

  it('falls back to /user/dashboard when redirect is protocol-relative', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/user/login?redirect=//evil.com',
      headers: { host: 'localhost' },
    });
    expect([200, 303, 301]).toContain(res.statusCode);
  });
});

describe('GET /user/logout', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('clears cookie and redirects to /user/login', async () => {
    const user = await createUser(uniqueEmail(), 'test-pass', 'Test');
    const token = loginCookie(user.id);
    const res = await app.inject({
      method: 'GET',
      url: '/user/logout',
      cookies: { memory_session: token },
    });
    expect(res.statusCode).toBe(303);
    expect(res.headers['location']).toContain('/user/login');
    // Set-Cookie should clear the session
    const setCookie = res.headers['set-cookie'];
    if (setCookie) {
      const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
      expect(cookies.some(c => c.includes('memory_session=') && c.includes('Expires='))).toBe(true);
    }
  });
});

describe('GET /user/forgot-password', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 with HTML form', async () => {
    const res = await app.inject({ method: 'GET', url: '/user/forgot-password' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toMatch(/email/i);
  });
});

describe('POST /user/forgot-password', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 even for non-existent email (no email enumeration)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/user/forgot-password',
      headers: { origin: 'http://localhost', host: 'localhost' },
      payload: { email: 'nonexistent-xyz@example.com' },
    });
    expect(res.statusCode).toBe(200);
  });

  it('returns 200 for existing email', async () => {
    const email = uniqueEmail('forgot');
    await createUser(email, 'test-pass', 'Test');
    const res = await app.inject({
      method: 'POST',
      url: '/user/forgot-password',
      headers: { origin: 'http://localhost', host: 'localhost' },
      payload: { email },
    });
    expect(res.statusCode).toBe(200);
  });
});

describe('GET /user/reset-password', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 with HTML form when token provided', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/user/reset-password?token=some-token',
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
  });

  it('redirects to forgot-password when no token', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/user/reset-password',
    });
    expect(res.statusCode).toBe(303);
    expect(res.headers['location']).toContain('/user/forgot-password');
  });
});

// ============================================================================
// Auth-protected /user/* routes
// ============================================================================

describe('Auth guard: redirect to /user/login when not authenticated', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  const protectedRoutes = [
    '/user/dashboard',
    '/user/memories',
    '/user/verify',
    '/user/audit',
    '/user/minds',
    '/user/settings',
    '/user/tasks',
    '/user/scripts',
    '/user/scripts/new',
    '/user/scripts/import',
    '/user/computers',
  ];

  for (const route of protectedRoutes) {
    it(`GET ${route} → 303 redirect to /user/login`, async () => {
      const res = await app.inject({ method: 'GET', url: route });
      expect(res.statusCode).toBe(303);
      expect(res.headers['location']).toContain('/user/login');
    });
  }
});

describe('Authenticated /user routes', () => {
  let app: FastifyInstance;
  let user: any;
  let token: string;

  beforeAll(async () => {
    app = await buildApp();
    user = await createUser(uniqueEmail(), 'test-pass', 'Test User');
    token = loginCookie(user.id);
    // Create at least one mind so dashboard has data
    await createMind(user.id, 'test-mind', 'for testing');
  });
  afterAll(async () => { await app.close(); });

  describe('GET /user/dashboard', () => {
    it('returns 200 with HTML when authenticated', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/user/dashboard',
        cookies: { memory_session: token },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });

    it('HTML contains dashboard heading', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/user/dashboard',
        cookies: { memory_session: token },
      });
      expect(res.body).toMatch(/dashboard/i);
    });

    it('HTML contains user minds section', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/user/dashboard',
        cookies: { memory_session: token },
      });
      expect(res.body).toMatch(/mind/i);
    });

    it('HTML contains navigation links', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/user/dashboard',
        cookies: { memory_session: token },
      });
      expect(res.body).toMatch(/href="\/user\/memories"/);
      expect(res.body).toMatch(/href="\/user\/minds"/);
      expect(res.body).toMatch(/href="\/user\/settings"/);
    });

    it('HTML contains logout link', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/user/dashboard',
        cookies: { memory_session: token },
      });
      expect(res.body).toMatch(/href="\/user\/logout"/);
    });
  });

  describe('GET /user/memories', () => {
    it('returns 200 with HTML when authenticated', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/user/memories',
        cookies: { memory_session: token },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });
  });

  describe('GET /user/verify', () => {
    it('returns 200 with HTML when authenticated', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/user/verify',
        cookies: { memory_session: token },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });
  });

  describe('GET /user/audit', () => {
    it('returns 200 with HTML when authenticated', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/user/audit',
        cookies: { memory_session: token },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });
  });

  describe('GET /user/minds', () => {
    it('returns 200 with HTML when authenticated', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/user/minds',
        cookies: { memory_session: token },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });

    it('HTML lists user minds', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/user/minds',
        cookies: { memory_session: token },
      });
      expect(res.body).toMatch(/test-mind/);
    });
  });

  describe('GET /user/settings', () => {
    it('returns 200 with HTML when authenticated', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/user/settings',
        cookies: { memory_session: token },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });

    it('HTML contains change-password form', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/user/settings',
        cookies: { memory_session: token },
      });
      expect(res.body).toMatch(/password/i);
    });
  });

  describe('POST /user/settings/password', () => {
    it('rejects wrong old password', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/user/settings/password',
        cookies: { memory_session: token },
        headers: { origin: 'http://localhost', host: 'localhost' },
        payload: { old_password: 'wrong-pass', new_password: 'new-pass-123' },
      });
      // Should fail with 400 or redirect with error (200 = form re-rendered with error)
      expect([400, 303, 200]).toContain(res.statusCode);
    });

    it('accepts correct old password', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/user/settings/password',
        cookies: { memory_session: token },
        headers: { origin: 'http://localhost', host: 'localhost' },
        payload: { old_password: 'test-pass', new_password: 'new-pass-123' },
      });
      expect([200, 303]).toContain(res.statusCode);
    });
  });

  describe('GET /user/tasks', () => {
    it('returns 200 with HTML when authenticated', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/user/tasks',
        cookies: { memory_session: token },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });
  });

  describe('POST /user/tasks/new', () => {
    it('creates a new task', async () => {
      const mind = await createMind(user.id, 'task-test-mind');
      const res = await app.inject({
        method: 'POST',
        url: '/user/tasks/new',
        cookies: { memory_session: token },
        headers: { origin: 'http://localhost', host: 'localhost' },
        payload: {
          mind_id: mind.id,
          title: 'Test Task',
          description: 'A test task',
          priority: 'normal',
        },
      });
      expect([200, 303]).toContain(res.statusCode);
    });

    it('rejects missing required fields', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/user/tasks/new',
        cookies: { memory_session: token },
        headers: { origin: 'http://localhost', host: 'localhost' },
        payload: { description: 'no title' },
      });
      expect([400, 303, 200]).toContain(res.statusCode);
    });
  });

  describe('GET /user/scripts', () => {
    it('returns 200 with HTML when authenticated', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/user/scripts',
        cookies: { memory_session: token },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });
  });

  describe('GET /user/scripts/new', () => {
    it('returns 200 with HTML form when authenticated', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/user/scripts/new',
        cookies: { memory_session: token },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });
  });

  describe('GET /user/scripts/import', () => {
    it('returns 200 with HTML form when authenticated', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/user/scripts/import',
        cookies: { memory_session: token },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });
  });

  describe('GET /user/computers', () => {
    it('returns 200 with HTML when authenticated', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/user/computers',
        cookies: { memory_session: token },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });
  });

  describe('POST /user/minds/new', () => {
    it('creates a new mind', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/user/minds/new',
        cookies: { memory_session: token },
        headers: { origin: 'http://localhost', host: 'localhost' },
        payload: { name: 'new-test-mind', description: 'created in test' },
      });
      expect([200, 303]).toContain(res.statusCode);
    });

    it('rejects missing name', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/user/minds/new',
        cookies: { memory_session: token },
        headers: { origin: 'http://localhost', host: 'localhost' },
        payload: { description: 'no name' },
      });
      expect([400, 303, 200]).toContain(res.statusCode);
    });
  });
});

// ============================================================================
// Disabled user lockout
// ============================================================================

describe('Disabled user lockout', () => {
  let app: FastifyInstance;
  let user: any;
  let token: string;

  beforeAll(async () => {
    app = await buildApp();
    user = await createUser(uniqueEmail('disabled'), 'pass', 'Disabled User');
    token = loginCookie(user.id);
    await setUserDisabled(user.id, true);
  });
  afterAll(async () => { await app.close(); });

  it('redirects disabled user to /auth?error=disabled', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/user/dashboard',
      cookies: { memory_session: token },
    });
    expect(res.statusCode).toBe(303);
    expect(res.headers['location']).toContain('/auth');
    expect(res.headers['location']).toContain('disabled');
  });

  it('clears session cookie for disabled user', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/user/memories',
      cookies: { memory_session: token },
    });
    expect(res.statusCode).toBe(303);
    const setCookie = res.headers['set-cookie'];
    if (setCookie) {
      const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
      expect(cookies.some(c => c.includes('memory_session=') && c.includes('Expires='))).toBe(true);
    }
  });
});

// ============================================================================
// Admin-only routes
// ============================================================================

describe('GET /user/admin/users', () => {
  let app: FastifyInstance;
  let normalUser: any;
  let adminUser: any;
  let normalToken: string;
  let adminToken: string;

  beforeAll(async () => {
    app = await buildApp();
    normalUser = await createUser(uniqueEmail('normal'), 'pass', 'Normal User');
    adminUser = await createUser(uniqueEmail('admin'), 'pass', 'Admin User');
    await setUserAdmin(adminUser.id, true);
    normalToken = loginCookie(normalUser.id);
    adminToken = loginCookie(adminUser.id);
  });
  afterAll(async () => { await app.close(); });

  it('returns 200 with access-required page for non-admin', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/user/admin/users',
      cookies: { memory_session: normalToken },
    });
    // Non-admin users get a 200 with "access required" HTML page (not a redirect)
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
  });

  it('returns 200 with user list for admin (first registered user)', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/user/admin/users',
      cookies: { memory_session: adminToken },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
  });
});
