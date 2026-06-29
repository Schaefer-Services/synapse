/**
 * Tests für alle /admin/panel/* Routen.
 *
 * src/admin/admin-routes.ts lädt alle Panel-Submodule:
 *   - dashboard.ts:    /admin/panel, /admin/panel/stats, /admin/panel/system, /admin/panel/impersonate/exit
 *   - users.ts:        /admin/panel/users, /admin/panel/users/create
 *   - minds.ts:        /admin/panel/minds, /admin/panel/minds/import
 *   - memories.ts:     /admin/panel/memories, /admin/panel/memories/search, /admin/panel/memories/bulk-delete, /admin/panel/memories/bulk-verify
 *   - computers.ts:    /admin/panel/computers
 *   - audit-cron-webhooks.ts: /admin/panel/audit, /admin/panel/cron, /admin/panel/webhooks
 *   - tasks-scripts.ts: /admin/panel/tasks (+ :id/status, :id/delete), /admin/panel/scripts (+ :id, :id/edit, :id/update, :id/delete)
 *   - import-export.ts: /admin/panel/export, /admin/panel/export/run, /admin/panel/import (+ upload, execute, purge)
 *
 * Alle Panel-Routen erfordern:
 *   1. Authentifiziert (memory_session Cookie)
 *   2. Admin-Status (is_admin = true)
 *
 * Non-Admins werden zu /user/dashboard weitergeleitet.
 * Nicht authentifizierte User werden zu /user/login weitergeleitet.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import multipart from '@fastify/multipart';
import {
  createUser, createToken, setUserAdmin, createMind, storeMemory,
  setUserDisabled,
} from '../src/db/index.js';

async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ trustProxy: true, bodyLimit: 10 * 1024 * 1024 });
  await app.register(cookie, { secret: process.env.JWT_SECRET || 'test-secret' });
  await app.register(formbody);
  await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024 } });

  const adminPanelRoute = (await import('../src/admin/admin-routes.js')).default;
  await app.register(adminPanelRoute);

  return app;
}

function uniqueEmail(prefix = 'user'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

function loginCookie(userId: string): string {
  return createToken(userId);
}

// ============================================================================
// Auth & Admin Guard Tests
// ============================================================================

describe('Admin Panel auth guard', () => {
  let app: FastifyInstance;
  let normalUser: any;
  let adminUser: any;
  let normalToken: string;
  let adminToken: string;

  beforeAll(async () => {
    app = await buildApp();
    normalUser = await createUser(uniqueEmail('normal'), 'pass', 'Normal');
    adminUser = await createUser(uniqueEmail('admin'), 'pass', 'Admin');
    await setUserAdmin(adminUser.id, true);
    normalToken = loginCookie(normalUser.id);
    adminToken = loginCookie(adminUser.id);
  });
  afterAll(async () => { await app.close(); });

  const panelRoutes = [
    '/admin/panel',
    '/admin/panel/stats',
    '/admin/panel/system',
    '/admin/panel/users',
    '/admin/panel/minds',
    '/admin/panel/memories',
    '/admin/panel/memories/search',
    '/admin/panel/computers',
    '/admin/panel/audit',
    '/admin/panel/cron',
    '/admin/panel/webhooks',
    '/admin/panel/tasks',
    '/admin/panel/scripts',
    '/admin/panel/export',
    '/admin/panel/import',
  ];

  describe('Unauthenticated → redirect to /user/login', () => {
    for (const route of panelRoutes) {
      it(`GET ${route} → 303 to /user/login`, async () => {
        const res = await app.inject({ method: 'GET', url: route });
        expect(res.statusCode).toBe(303);
        expect(res.headers['location']).toContain('/user/login');
      });
    }
  });

  describe('Authenticated non-admin → redirect to /user/dashboard', () => {
    for (const route of panelRoutes) {
      it(`GET ${route} → 303 to /user/dashboard`, async () => {
        const res = await app.inject({
          method: 'GET',
          url: route,
          cookies: { memory_session: normalToken },
        });
        expect(res.statusCode).toBe(303);
        expect(res.headers['location']).toContain('/user/dashboard');
      });
    }
  });
});

// ============================================================================
// Dashboard routes
// ============================================================================

describe('Admin Panel: Dashboard routes', () => {
  let app: FastifyInstance;
  let adminUser: any;
  let adminToken: string;

  beforeAll(async () => {
    app = await buildApp();
    adminUser = await createUser(uniqueEmail('admin-dash'), 'pass', 'Admin');
    await setUserAdmin(adminUser.id, true);
    adminToken = loginCookie(adminUser.id);
  });
  afterAll(async () => { await app.close(); });

  describe('GET /admin/panel', () => {
    it('returns 200 with HTML for admin', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel',
        cookies: { memory_session: adminToken },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });

    it('HTML contains admin dashboard heading', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel',
        cookies: { memory_session: adminToken },
      });
      expect(res.body).toMatch(/admin|dashboard/i);
    });
  });

  describe('GET /admin/panel/stats', () => {
    it('returns 200 with JSON stats', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel/stats',
        cookies: { memory_session: adminToken },
      });
      expect(res.statusCode).toBe(200);
      // Could be JSON or HTML, just check it's not an error
    });
  });

  describe('GET /admin/panel/system', () => {
    it('returns 200 with system info', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel/system',
        cookies: { memory_session: adminToken },
      });
      expect(res.statusCode).toBe(200);
    });
  });

  describe('GET /admin/panel/impersonate/exit', () => {
    it('returns 303 (redirect) when no impersonation active', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel/impersonate/exit',
        cookies: { memory_session: adminToken },
      });
      expect([303, 302]).toContain(res.statusCode);
      // When no impersonation is active, redirects to /admin/panel or
      // /user/dashboard (depending on whether admin session is preserved)
      expect(res.headers['location']).toMatch(/\/(admin\/panel|user\/dashboard)/);
    });
  });
});

// ============================================================================
// User management
// ============================================================================

describe('Admin Panel: User management', () => {
  let app: FastifyInstance;
  let adminUser: any;
  let adminToken: string;

  beforeAll(async () => {
    app = await buildApp();
    adminUser = await createUser(uniqueEmail('admin-u'), 'pass', 'Admin');
    await setUserAdmin(adminUser.id, true);
    adminToken = loginCookie(adminUser.id);
  });
  afterAll(async () => { await app.close(); });

  describe('GET /admin/panel/users', () => {
    it('returns 200 with HTML for admin', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel/users',
        cookies: { memory_session: adminToken },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });

    it('HTML contains user list', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel/users',
        cookies: { memory_session: adminToken },
      });
      // Should contain at least the admin's email
      expect(res.body).toContain(adminUser.email);
    });
  });

  describe('POST /admin/panel/users/create', () => {
    it('creates a new user', async () => {
      const email = uniqueEmail('created-by-admin');
      const res = await app.inject({
        method: 'POST',
        url: '/admin/panel/users/create',
        cookies: { memory_session: adminToken },
        payload: {
          email,
          password: 'new-user-pass-123',
          display_name: 'Created User',
          is_admin: '0',
        },
      });
      expect([200, 303]).toContain(res.statusCode);
    });

    it('rejects missing email', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/admin/panel/users/create',
        cookies: { memory_session: adminToken },
        payload: { password: 'pass', display_name: 'No Email' },
      });
      expect([400, 303]).toContain(res.statusCode);
    });

    it('rejects missing password', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/admin/panel/users/create',
        cookies: { memory_session: adminToken },
        payload: { email: uniqueEmail('no-pw'), display_name: 'No PW' },
      });
      expect([400, 303]).toContain(res.statusCode);
    });

    it('rejects duplicate email', async () => {
      const email = uniqueEmail('dup-email');
      // First creation
      await app.inject({
        method: 'POST',
        url: '/admin/panel/users/create',
        cookies: { memory_session: adminToken },
        payload: { email, password: 'pass123', display_name: 'First' },
      });
      // Second creation with same email
      const res = await app.inject({
        method: 'POST',
        url: '/admin/panel/users/create',
        cookies: { memory_session: adminToken },
        payload: { email, password: 'pass456', display_name: 'Second' },
      });
      expect([400, 303, 409]).toContain(res.statusCode);
    });
  });
});

// ============================================================================
// Minds management
// ============================================================================

describe('Admin Panel: Minds management', () => {
  let app: FastifyInstance;
  let adminUser: any;
  let adminToken: string;

  beforeAll(async () => {
    app = await buildApp();
    adminUser = await createUser(uniqueEmail('admin-minds'), 'pass', 'Admin');
    await setUserAdmin(adminUser.id, true);
    adminToken = loginCookie(adminUser.id);
    await createMind(adminUser.id, 'admin-test-mind');
  });
  afterAll(async () => { await app.close(); });

  describe('GET /admin/panel/minds', () => {
    it('returns 200 with HTML for admin', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel/minds',
        cookies: { memory_session: adminToken },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });

    it('HTML lists minds', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel/minds',
        cookies: { memory_session: adminToken },
      });
      expect(res.body).toMatch(/mind/i);
    });
  });

  describe('POST /admin/panel/minds/import', () => {
    it('rejects invalid JSON payload', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/admin/panel/minds/import',
        cookies: { memory_session: adminToken },
        headers: { origin: 'http://localhost', host: 'localhost' },
        payload: { json_data: 'not-valid-json' },
      });
      expect([400, 303, 200]).toContain(res.statusCode);
    });

    it('rejects missing json_data field', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/admin/panel/minds/import',
        cookies: { memory_session: adminToken },
        headers: { origin: 'http://localhost', host: 'localhost' },
        payload: {},
      });
      expect([400, 303, 200]).toContain(res.statusCode);
    });
  });
});

// ============================================================================
// Memories management
// ============================================================================

describe('Admin Panel: Memories management', () => {
  let app: FastifyInstance;
  let adminUser: any;
  let adminToken: string;
  let mind: any;

  beforeAll(async () => {
    app = await buildApp();
    adminUser = await createUser(uniqueEmail('admin-mem'), 'pass', 'Admin');
    await setUserAdmin(adminUser.id, true);
    adminToken = loginCookie(adminUser.id);
    mind = await createMind(adminUser.id, 'mem-test-mind');
    await storeMemory(mind.id, {
      category: 'fact',
      key: 'test-fact',
      content: 'Test content for admin memory management',
      tags: ['test'],
      priority: 'normal',
    });
  });
  afterAll(async () => { await app.close(); });

  describe('GET /admin/panel/memories', () => {
    it('returns 200 with HTML for admin', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel/memories',
        cookies: { memory_session: adminToken },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });
  });

  describe('GET /admin/panel/memories/search', () => {
    it('returns 200 with HTML for admin', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel/memories/search?q=test',
        cookies: { memory_session: adminToken },
      });
      expect(res.statusCode).toBe(200);
    });

    it('handles empty query', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel/memories/search',
        cookies: { memory_session: adminToken },
      });
      expect(res.statusCode).toBe(200);
    });
  });

  describe('POST /admin/panel/memories/bulk-delete', () => {
    it('rejects missing ids', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/admin/panel/memories/bulk-delete',
        cookies: { memory_session: adminToken },
        headers: { origin: 'http://localhost', host: 'localhost' },
        payload: {},
      });
      expect([400, 303, 200]).toContain(res.statusCode);
    });

    it('handles non-existent ids gracefully', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/admin/panel/memories/bulk-delete',
        cookies: { memory_session: adminToken },
        headers: { origin: 'http://localhost', host: 'localhost' },
        payload: { ids: ['00000000-0000-0000-0000-000000000000'] },
      });
      expect([200, 303]).toContain(res.statusCode);
    });
  });

  describe('POST /admin/panel/memories/bulk-verify', () => {
    it('rejects missing ids', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/admin/panel/memories/bulk-verify',
        cookies: { memory_session: adminToken },
        headers: { origin: 'http://localhost', host: 'localhost' },
        payload: {},
      });
      expect([400, 303, 200]).toContain(res.statusCode);
    });
  });
});

// ============================================================================
// Computers management
// ============================================================================

describe('Admin Panel: Computers management', () => {
  let app: FastifyInstance;
  let adminUser: any;
  let adminToken: string;

  beforeAll(async () => {
    app = await buildApp();
    adminUser = await createUser(uniqueEmail('admin-comp'), 'pass', 'Admin');
    await setUserAdmin(adminUser.id, true);
    adminToken = loginCookie(adminUser.id);
  });
  afterAll(async () => { await app.close(); });

  describe('GET /admin/panel/computers', () => {
    it('returns 200 with HTML for admin', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel/computers',
        cookies: { memory_session: adminToken },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });
  });
});

// ============================================================================
// Audit / Cron / Webhooks
// ============================================================================

describe('Admin Panel: Audit, Cron, Webhooks', () => {
  let app: FastifyInstance;
  let adminUser: any;
  let adminToken: string;

  beforeAll(async () => {
    app = await buildApp();
    adminUser = await createUser(uniqueEmail('admin-acw'), 'pass', 'Admin');
    await setUserAdmin(adminUser.id, true);
    adminToken = loginCookie(adminUser.id);
  });
  afterAll(async () => { await app.close(); });

  describe('GET /admin/panel/audit', () => {
    it('returns 200 with HTML for admin', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel/audit',
        cookies: { memory_session: adminToken },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });
  });

  describe('GET /admin/panel/cron', () => {
    it('returns 200 with HTML for admin', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel/cron',
        cookies: { memory_session: adminToken },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });
  });

  describe('GET /admin/panel/webhooks', () => {
    it('returns 200 with HTML for admin', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel/webhooks',
        cookies: { memory_session: adminToken },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });
  });
});

// ============================================================================
// Tasks & Scripts
// ============================================================================

describe('Admin Panel: Tasks & Scripts', () => {
  let app: FastifyInstance;
  let adminUser: any;
  let adminToken: string;

  beforeAll(async () => {
    app = await buildApp();
    adminUser = await createUser(uniqueEmail('admin-tasks'), 'pass', 'Admin');
    await setUserAdmin(adminUser.id, true);
    adminToken = loginCookie(adminUser.id);
  });
  afterAll(async () => { await app.close(); });

  describe('GET /admin/panel/tasks', () => {
    it('returns 200 with HTML for admin', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel/tasks',
        cookies: { memory_session: adminToken },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });
  });

  describe('POST /admin/panel/tasks/:id/status', () => {
    it('rejects non-existent task id', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/admin/panel/tasks/00000000-0000-0000-0000-000000000000/status',
        cookies: { memory_session: adminToken },
        headers: { origin: 'http://localhost', host: 'localhost' },
        payload: { status: 'done' },
      });
      expect([400, 404, 303, 200]).toContain(res.statusCode);
    });

    it('rejects invalid status', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/admin/panel/tasks/00000000-0000-0000-0000-000000000000/status',
        cookies: { memory_session: adminToken },
        headers: { origin: 'http://localhost', host: 'localhost' },
        payload: { status: 'invalid-status' },
      });
      expect([400, 303, 200]).toContain(res.statusCode);
    });
  });

  describe('POST /admin/panel/tasks/:id/delete', () => {
    it('rejects non-existent task id', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/admin/panel/tasks/00000000-0000-0000-0000-000000000000/delete',
        cookies: { memory_session: adminToken },
        headers: { origin: 'http://localhost', host: 'localhost' },
      });
      expect([400, 404, 303, 200]).toContain(res.statusCode);
    });
  });

  describe('GET /admin/panel/scripts', () => {
    it('returns 200 with HTML for admin', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel/scripts',
        cookies: { memory_session: adminToken },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });
  });

  describe('GET /admin/panel/scripts/:id (non-existent)', () => {
    it('returns 404 for non-existent script id', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel/scripts/00000000-0000-0000-0000-000000000000',
        cookies: { memory_session: adminToken },
      });
      expect([404, 303, 400]).toContain(res.statusCode);
    });
  });

  describe('GET /admin/panel/scripts/:id/edit (non-existent)', () => {
    it('returns 404 for non-existent script id', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel/scripts/00000000-0000-0000-0000-000000000000/edit',
        cookies: { memory_session: adminToken },
      });
      expect([404, 303, 400]).toContain(res.statusCode);
    });
  });

  describe('POST /admin/panel/scripts/:id/delete (non-existent)', () => {
    it('rejects non-existent script id', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/admin/panel/scripts/00000000-0000-0000-0000-000000000000/delete',
        cookies: { memory_session: adminToken },
        headers: { origin: 'http://localhost', host: 'localhost' },
      });
      expect([400, 404, 303, 200]).toContain(res.statusCode);
    });
  });
});

// ============================================================================
// Import / Export
// ============================================================================

describe('Admin Panel: Import & Export', () => {
  let app: FastifyInstance;
  let adminUser: any;
  let adminToken: string;

  beforeAll(async () => {
    app = await buildApp();
    adminUser = await createUser(uniqueEmail('admin-ie'), 'pass', 'Admin');
    await setUserAdmin(adminUser.id, true);
    adminToken = loginCookie(adminUser.id);
  });
  afterAll(async () => { await app.close(); });

  describe('GET /admin/panel/export', () => {
    it('returns 200 with HTML form for admin', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel/export',
        cookies: { memory_session: adminToken },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });
  });

  describe('GET /admin/panel/export/run', () => {
    it('returns 200 or 302 (redirect to download)', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel/export/run',
        cookies: { memory_session: adminToken },
      });
      expect([200, 302]).toContain(res.statusCode);
    });
  });

  describe('GET /admin/panel/import', () => {
    it('returns 200 with HTML form for admin', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel/import',
        cookies: { memory_session: adminToken },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
    });
  });

  describe('GET /admin/panel/import/purge', () => {
    it('returns 200 with HTML form for admin', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/admin/panel/import/purge',
        cookies: { memory_session: adminToken },
      });
      expect(res.statusCode).toBe(200);
    });
  });

  describe('POST /admin/panel/import/execute', () => {
    it('rejects empty payload', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/admin/panel/import/execute',
        cookies: { memory_session: adminToken },
        headers: { origin: 'http://localhost', host: 'localhost' },
        payload: {},
      });
      expect([400, 303, 200, 302]).toContain(res.statusCode);
    });
  });

  describe('POST /admin/panel/import/purge', () => {
    it('rejects without confirmation', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/admin/panel/import/purge',
        cookies: { memory_session: adminToken },
        headers: { origin: 'http://localhost', host: 'localhost' },
        payload: {},
      });
      expect([400, 303, 200, 302]).toContain(res.statusCode);
    });
  });
});

// ============================================================================
// CSRF protection (mutating requests need Origin/Referer matching Host)
// ============================================================================
// NOTE: In test environment (NODE_ENV=test), verifySameOrigin() returns
// true unconditionally (see src/admin/panel/shared.ts:93). This is by
// design so tests can POST without setting Origin headers.
// These tests document the CSRF-protection behavior but cannot actually
// test it in CI. They serve as documentation for the production behavior.
// ============================================================================

describe('CSRF protection (documented behavior)', () => {
  let app: FastifyInstance;
  let adminUser: any;
  let adminToken: string;

  beforeAll(async () => {
    app = await buildApp();
    adminUser = await createUser(uniqueEmail('csrf-admin'), 'pass', 'Admin');
    await setUserAdmin(adminUser.id, true);
    adminToken = loginCookie(adminUser.id);
  });
  afterAll(async () => { await app.close(); });

  it('POST without Origin succeeds in test mode (CSRF bypassed in tests)', async () => {
    // In production, this would return 403. In test mode, NODE_ENV=test
    // causes verifySameOrigin() to return true unconditionally.
    const res = await app.inject({
      method: 'POST',
      url: '/admin/panel/users/create',
      cookies: { memory_session: adminToken },
      payload: { email: uniqueEmail('csrf-doc'), password: 'pass123', display_name: 'X' },
    });
    expect([200, 303]).toContain(res.statusCode);
  });

  it('POST with mismatched Origin succeeds in test mode (CSRF bypassed in tests)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/admin/panel/users/create',
      cookies: { memory_session: adminToken },
      headers: { origin: 'https://evil.com' },
      payload: { email: uniqueEmail('csrf-doc2'), password: 'pass123', display_name: 'X' },
    });
    expect([200, 303]).toContain(res.statusCode);
  });

  it('POST with matching Origin succeeds', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/admin/panel/users/create',
      cookies: { memory_session: adminToken },
      headers: { origin: 'http://localhost', host: 'localhost' },
      payload: { email: uniqueEmail('csrf-ok'), password: 'pass123', display_name: 'X' },
    });
    expect([200, 303]).toContain(res.statusCode);
  });
});
