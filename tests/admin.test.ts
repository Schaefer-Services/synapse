import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import {
  createUser, createUserAdmin, createToken, verifyToken,
  createMind, storeMemory, listMemories,
  isAdmin, setUserDisabled, isUserDisabled, deleteUserAdmin,
  exportMind, importMind, importIntoMind, listMindsForUser, getMindDetails,
  getUserById, listAllUsers,
  pool,
} from '../src/db/index.js';
import { buildImpersonationBanner } from '../src/admin/routes.js';

/**
 * Build a Fastify instance that mirrors the admin UI route registration in
 * server.ts. We register BOTH the user-facing adminRoute (which owns
 * /dashboard, /admin/minds, /admin/users, /admin/scripts, etc.) AND the new
 * adminPanelRoute (which owns /admin/panel/*).
 *
 * Each plugin is encapsulated, so each has its own onRequest auth hook.
 */
async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ trustProxy: true, bodyLimit: 10 * 1024 * 1024 });
  await app.register(cookie, { secret: process.env.JWT_SECRET || 'test-secret' });
  await app.register(formbody);

  const adminRoute = (await import('../src/admin/routes.js')).default;
  const adminPanelRoute = (await import('../src/admin/admin-routes.js')).default;

  await app.register(adminRoute);
  await app.register(adminPanelRoute);

  return app;
}

// === Helpers ===

function uniqueEmail(prefix = 'user'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

function loginCookie(userId: string): string {
  return createToken(userId);
}

// ============================================================================
// === Unit tests: DB functions ===============================================
// ============================================================================

describe('Admin DB functions', async () => {

  describe('isAdmin()', async () => {
    it('returns false for a regular user', async () => {
      const u = await createUser(uniqueEmail('regular'), 'pw123456', 'Regular');
      expect(await isAdmin(u.id)).toBe(false);
    });

    it('returns true for a user created with admin flag', async () => {
      const u = await createUserAdmin(uniqueEmail('admin1'), 'pw123456', 'Admin', true);
      expect(await isAdmin(u.id)).toBe(true);
    });

    it('returns false for a non-existent user (defensive default)', async () => {
      expect(await isAdmin('00000000-0000-0000-0000-000000000000')).toBe(false);
    });

    it('reflects promotion/demotion via direct DB update', async () => {
      const u = await createUser(uniqueEmail('promote'), 'pw123456');
      expect(await isAdmin(u.id)).toBe(false);
      await pool.query('UPDATE users SET is_admin = 1 WHERE id = $1', [u.id]);
      expect(await isAdmin(u.id)).toBe(true);
      await pool.query('UPDATE users SET is_admin = 0 WHERE id = $1', [u.id]);
      expect(await isAdmin(u.id)).toBe(false);
    });
  });

  describe('setUserDisabled() / isUserDisabled()', async () => {
    it('starts active (disabled = false) for new users', async () => {
      const u = await createUser(uniqueEmail('active'), 'pw123456');
      expect(await isUserDisabled(u.id)).toBe(false);
    });

    it('setUserDisabled(true) locks the user', async () => {
      const u = await createUser(uniqueEmail('lockable'), 'pw123456');
      expect(await setUserDisabled(u.id, true)).toBe(true);
      expect(await isUserDisabled(u.id)).toBe(true);
    });

    it('setUserDisabled(false) unlocks the user', async () => {
      const u = await createUser(uniqueEmail('unlockable'), 'pw123456');
      await setUserDisabled(u.id, true);
      expect(await setUserDisabled(u.id, false)).toBe(true);
      expect(await isUserDisabled(u.id)).toBe(false);
    });

    it('returns false when the user does not exist', async () => {
      expect(await setUserDisabled('nonexistent-user-id', true)).toBe(false);
    });

    it('treats unknown users as disabled (deny by default)', async () => {
      expect(await isUserDisabled('nonexistent-user-id')).toBe(true);
    });
  });

  describe('createUserAdmin()', async () => {
    it('creates a regular user when isAdminFlag is false', async () => {
      const u = await createUserAdmin(uniqueEmail('create-regular'), 'pw123456', 'Name', false);
      expect(u.id).toBeDefined();
      expect(u.is_admin).toBe(0);
      expect(await isAdmin(u.id)).toBe(false);
      // Verify the user can log in
      const fetched = await getUserById(u.id);
      expect(fetched).toBeDefined();
      expect(fetched!.email).toBe(u.email);
    });

    it('creates an admin user when isAdminFlag is true', async () => {
      const u = await createUserAdmin(uniqueEmail('create-admin'), 'pw123456', 'Name', true);
      expect(u.is_admin).toBe(1);
      expect(await isAdmin(u.id)).toBe(true);
    });

    it('lowercases the email on insert', async () => {
      const email = `MixedCase-${Date.now()}@Example.COM`;
      const u = await createUserAdmin(email, 'pw123456');
      expect(u.email).toBe(email.toLowerCase());
    });

    it('throws on duplicate email (UNIQUE constraint)', async () => {
      const email = uniqueEmail('dup-admin');
      await createUserAdmin(email, 'pw123456');
      await expect(createUserAdmin(email, 'pw123456')).rejects.toThrow();
    });
  });

  describe('deleteUserAdmin()', async () => {
    it('deletes a user and cascades to their minds and memories', async () => {
      const u = await createUser(uniqueEmail('deletable'), 'pw123456');
      const mind = await createMind(u.id, 'to-be-deleted');
      await storeMemory(mind.id, {
        category: 'fact', content: 'will be deleted',
        priority: 'normal',
      });

      // Verify the data exists
      expect((await listMindsForUser(u.id)).length).toBe(1);
      expect((await listMemories(mind.id)).length).toBeGreaterThan(0);

      const ok = await deleteUserAdmin(u.id);
      expect(ok).toBe(true);

      // User is gone
      expect(await getUserById(u.id)).toBeUndefined();
      // Minds are gone (cascade)
      expect((await listMindsForUser(u.id)).length).toBe(0);
      // Memories are gone (cascade through mind)
      const { rows: remainingRows } = await pool.query('SELECT COUNT(*)::int as c FROM memories WHERE mind_id = $1', [mind.id]);
      expect(remainingRows[0].c).toBe(0);
    });

    it('returns false when the user does not exist', async () => {
      expect(await deleteUserAdmin('nonexistent-user-id')).toBe(false);
    });
  });

  describe('exportMind() / importMind() round-trip', async () => {
    it('exports a mind and re-imports it losslessly (content, tags, priority, category)', async () => {
      // Set up: user + mind + several memories
      const u = await createUser(uniqueEmail('export-source'), 'pw123456');
      const sourceMind = await createMind(u.id, 'export-source', 'desc');
      // createMind auto-creates a welcome memory, so we have at least 1.
      await storeMemory(sourceMind.id, {
        category: 'fact', key: 'fact-1',
        content: 'The sky is blue.', tags: ['nature', 'color'],
        priority: 'high', source: 'user',
      });
      await storeMemory(sourceMind.id, {
        category: 'preference', key: 'pref-1',
        content: 'I prefer dark mode.', tags: ['ui'],
        priority: 'normal', source: 'agent', confidence: 0.8,
      });

      const exported = await exportMind(sourceMind.id);
      expect(exported).not.toBeNull();
      expect(exported!.mind.name).toBe('export-source');
      expect(exported!.memories.length).toBeGreaterThanOrEqual(3); // welcome + 2

      // Round-trip: import into a new mind owned by a different user
      const u2 = await createUser(uniqueEmail('import-target'), 'pw123456');
      const result = await importMind(u2.id, {
        name: exported!.mind.name + ' (imported)',
        description: exported!.mind.description,
        memories: exported!.memories,
      });
      expect(result.imported).toBe(exported!.memories.length);

      // Verify the imported mind has the same memories (by key + content)
      const importedMemories = await listMemories(result.mind.id);
      expect(importedMemories.length).toBeGreaterThanOrEqual(exported!.memories.length);

      // Find the imported 'fact-1' memory and verify content + tags + priority
      const importedFact = importedMemories.find(m => m.key === 'fact-1');
      expect(importedFact).toBeDefined();
      expect(importedFact!.content).toBe('The sky is blue.');
      expect(importedFact!.tags).toEqual(['nature', 'color']);
      expect(importedFact!.priority).toBe('high');
      expect(importedFact!.source).toBe('user');
    });

    it('exportMind() returns null for a non-existent mind', async () => {
      expect(await exportMind('nonexistent-mind-id')).toBeNull();
    });

    it('does not export the mind_key (security: leaked export cannot access the original)', async () => {
      const u = await createUser(uniqueEmail('export-no-key'), 'pw123456');
      const m = await createMind(u.id, 'no-key-export');
      const exported = await exportMind(m.id);
      expect(exported).not.toBeNull();
      expect(exported!.mind.mind_key).toBeUndefined();
    });
  });

  describe('importIntoMind()', async () => {
    it('adds memories to an existing mind', async () => {
      const u = await createUser(uniqueEmail('import-into'), 'pw123456');
      const m = await createMind(u.id, 'target');
      const before = (await listMemories(m.id)).length;

      const result = await importIntoMind(m.id, [
        { category: 'fact', content: 'memory 1', priority: 'normal' },
        { category: 'fact', content: 'memory 2', priority: 'normal' },
      ]);
      expect(result.imported).toBe(2);
      expect(result.updated).toBe(0);

      const after = (await listMemories(m.id)).length;
      expect(after).toBe(before + 2);
    });

    it('updates in place when memories have the same key (upsert)', async () => {
      const u = await createUser(uniqueEmail('import-upsert'), 'pw123456');
      const m = await createMind(u.id, 'upsert-target');
      // Initial import
      await importIntoMind(m.id, [
        { category: 'fact', key: 'k1', content: 'original', priority: 'normal' },
      ]);
      // Second import with same key → should update, not insert
      const result = await importIntoMind(m.id, [
        { category: 'fact', key: 'k1', content: 'updated', priority: 'high' },
      ]);
      expect(result.imported).toBe(0);
      expect(result.updated).toBe(1);

      const mems = (await listMemories(m.id)).filter(x => x.key === 'k1');
      expect(mems.length).toBe(1);
      expect(mems[0].content).toBe('updated');
      expect(mems[0].priority).toBe('high');
    });

    it('skips invalid memory entries without aborting the whole import', async () => {
      const u = await createUser(uniqueEmail('import-skip-bad'), 'pw123456');
      const m = await createMind(u.id, 'skip-bad');
      const result = await importIntoMind(m.id, [
        { category: 'fact', content: 'valid', priority: 'normal' },
        { category: 'INVALID_CATEGORY', content: 'bad', priority: 'normal' },
        { category: 'fact', content: 'also valid', priority: 'normal' },
      ]);
      expect(result.imported).toBe(2);
    });
  });

  describe('listMindsForUser() and getMindDetails()', async () => {
    it('lists minds with memory counts', async () => {
      const u = await createUser(uniqueEmail('list-minds'), 'pw123456');
      const m1 = await createMind(u.id, 'm1');
      const m2 = await createMind(u.id, 'm2');
      await storeMemory(m1.id, { category: 'fact', content: 'x', priority: 'normal' });

      const minds = await listMindsForUser(u.id);
      expect(minds.length).toBe(2);
      const withM1 = minds.find(m => m.id === m1.id);
      const withM2 = minds.find(m => m.id === m2.id);
      // m1 has welcome + 1 stored = 2; m2 has just welcome = 1
      expect(withM1!.memory_count).toBe(2);
      expect(withM2!.memory_count).toBe(1);
    });

    it('getMindDetails() returns mind + memories + stats', async () => {
      const u = await createUser(uniqueEmail('mind-details'), 'pw123456');
      const m = await createMind(u.id, 'details-mind');
      const details = await getMindDetails(m.id);
      expect(details).not.toBeNull();
      expect(details!.mind.id).toBe(m.id);
      expect(details!.memories.length).toBeGreaterThan(0);
      expect(details!.stats.total).toBe(details!.memories.length);
    });

    it('getMindDetails() returns null for non-existent mind', async () => {
      expect(await getMindDetails('nonexistent-mind-id')).toBeNull();
    });
  });

  describe('listAllUsers() includes admin/disabled columns', async () => {
    it('returns is_admin and disabled fields for each user', async () => {
      const u1 = await createUserAdmin(uniqueEmail('list-admin'), 'pw', 'A', true);
      const u2 = await createUser(uniqueEmail('list-normal'), 'pw');
      const users = await listAllUsers();
      const a = users.find(x => x.id === u1.id);
      const n = users.find(x => x.id === u2.id);
      expect(a).toBeDefined();
      expect(a!.is_admin).toBe(1);
      expect(a!.disabled).toBe(0);
      expect(n).toBeDefined();
      expect(n!.is_admin).toBe(0);
      expect(n!.disabled).toBe(0);
    });
  });
});

// ============================================================================
// === Integration tests: admin route guards =================================
// ============================================================================

describe('Admin Panel route guards', async () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('redirects unauthenticated requests to /login', async () => {
    const res = await app.inject({ method: 'GET', url: '/admin/panel' });
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe('/login');
  });

  it('redirects non-admin authenticated users to /dashboard', async () => {
    const u = await createUser(uniqueEmail('nonadmin-route'), 'pw123456');
    const res = await app.inject({
      method: 'GET', url: '/admin/panel',
      cookies: { memory_session: loginCookie(u.id) },
    });
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe('/dashboard');
  });

  it('admits admin users to /admin/panel', async () => {
    const u = await createUserAdmin(uniqueEmail('admin-route'), 'pw123456', 'Admin', true);
    const res = await app.inject({
      method: 'GET', url: '/admin/panel',
      cookies: { memory_session: loginCookie(u.id) },
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('Admin Panel');
    expect(res.body).toContain('Quick Links');
  });

  it('blocks disabled users from /admin/panel (bounces to /login?error=disabled)', async () => {
    const u = await createUserAdmin(uniqueEmail('admin-disabled'), 'pw123456', 'Admin', true);
    await setUserDisabled(u.id, true);
    const res = await app.inject({
      method: 'GET', url: '/admin/panel',
      cookies: { memory_session: loginCookie(u.id) },
    });
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toContain('/login');
    // Restore for cleanup
    await setUserDisabled(u.id, false);
  });

  it('shows admin nav link for admin users on /dashboard', async () => {
    const u = await createUserAdmin(uniqueEmail('admin-navlink'), 'pw123456', 'Admin', true);
    const res = await app.inject({
      method: 'GET', url: '/dashboard',
      cookies: { memory_session: loginCookie(u.id) },
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('Admin Panel');
    expect(res.body).toContain('href="/admin/panel"');
  });
});

// ============================================================================
// === Integration tests: user management routes =============================
// ============================================================================

describe('Admin Panel: user management', async () => {
  let app: FastifyInstance;
  let admin: { id: string; email: string };
  let adminCookies: Record<string, string>;

  beforeAll(async () => {
    app = await buildApp();
    admin = await createUserAdmin(uniqueEmail('admin-usermgmt'), 'pw123456', 'Admin', true);
    adminCookies = { memory_session: loginCookie(admin.id) };
  });
  afterAll(async () => { await app.close(); });

  it('GET /admin/panel/users lists users', async () => {
    const res = await app.inject({
      method: 'GET', url: '/admin/panel/users',
      cookies: adminCookies,
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('User Management');
    expect(res.body).toContain(admin.email);
  });

  it('POST /admin/panel/users/create creates a new user', async () => {
    const email = uniqueEmail('created-via-panel');
    const res = await app.inject({
      method: 'POST', url: '/admin/panel/users/create',
      cookies: adminCookies,
      payload: {
        email, password: 'pw123456', display_name: 'Via Panel',
        is_admin: '0',
      },
    });
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe('/admin/panel/users');
    // Verify the user actually exists in the DB
    const users = await listAllUsers();
    expect(users.some(u => u.email === email)).toBe(true);
  });

  it('POST /admin/panel/users/create can grant admin flag', async () => {
    const email = uniqueEmail('created-admin-via-panel');
    await app.inject({
      method: 'POST', url: '/admin/panel/users/create',
      cookies: adminCookies,
      payload: { email, password: 'pw123456', is_admin: '1' },
    });
    const users = await listAllUsers();
    const u = users.find(x => x.email === email);
    expect(u).toBeDefined();
    expect(u!.is_admin).toBe(1);
  });

  it('POST /admin/panel/users/:id/toggle-disabled locks a user out', async () => {
    const target = await createUser(uniqueEmail('disable-target'), 'pw123456');
    const res = await app.inject({
      method: 'POST', url: `/admin/panel/users/${target.id}/toggle-disabled`,
      cookies: adminCookies,
    });
    expect(res.statusCode).toBe(303);
    expect(await isUserDisabled(target.id)).toBe(true);
  });

  it('POST /admin/panel/users/:id/toggle-disabled can also enable a user', async () => {
    const target = await createUser(uniqueEmail('enable-target'), 'pw123456');
    await setUserDisabled(target.id, true);
    const res = await app.inject({
      method: 'POST', url: `/admin/panel/users/${target.id}/toggle-disabled`,
      cookies: adminCookies,
    });
    expect(res.statusCode).toBe(303);
    expect(await isUserDisabled(target.id)).toBe(false);
  });

  it('forbids admin from disabling their own account', async () => {
    const res = await app.inject({
      method: 'POST', url: `/admin/panel/users/${admin.id}/toggle-disabled`,
      cookies: adminCookies,
    });
    // Redirect with flash message (303) or error page
    expect([200, 303]).toContain(res.statusCode);
    if (res.statusCode === 200) {
      expect(res.body).toContain('cannot disable your own account');
    }
    expect(await isUserDisabled(admin.id)).toBe(false);
  });

  it('POST /admin/panel/users/:id/delete removes a user (with email confirmation)', async () => {
    const target = await createUser(uniqueEmail('delete-target'), 'pw123456');
    const res = await app.inject({
      method: 'POST', url: `/admin/panel/users/${target.id}/delete`,
      cookies: adminCookies,
      payload: { confirm: target.email },
    });
    expect(res.statusCode).toBe(303);
    expect(await getUserById(target.id)).toBeUndefined();
  });

  it('forbids admin from deleting their own account', async () => {
    const res = await app.inject({
      method: 'POST', url: `/admin/panel/users/${admin.id}/delete`,
      cookies: adminCookies,
      payload: { confirm: admin.email },
    });
    // Redirect with flash message (303) or error page
    expect([200, 303]).toContain(res.statusCode);
    if (res.statusCode === 200) {
      expect(res.body).toContain('cannot delete your own account');
    }
    expect(await getUserById(admin.id)).toBeDefined();
  });
});

// ============================================================================
// === Integration tests: mind export/import routes ==========================
// ============================================================================

describe('Admin Panel: mind export/import', async () => {
  let app: FastifyInstance;
  let admin: { id: string };
  let adminCookies: Record<string, string>;

  beforeAll(async () => {
    app = await buildApp();
    admin = await createUserAdmin(uniqueEmail('admin-mind-export'), 'pw123456', 'Admin', true);
    adminCookies = { memory_session: loginCookie(admin.id) };
  });
  afterAll(async () => { await app.close(); });

  it('GET /admin/panel/minds lists all minds', async () => {
    // Create a user with a mind so there's something to list
    const u = await createUser(uniqueEmail('mind-list-owner'), 'pw123456');
    await createMind(u.id, 'list-test-mind');
    const res = await app.inject({
      method: 'GET', url: '/admin/panel/minds',
      cookies: adminCookies,
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('All Minds');
    expect(res.body).toContain('list-test-mind');
  });

  it('GET /admin/panel/minds?user_id=XXX filters by user', async () => {
    const u = await createUser(uniqueEmail('mind-filter-owner'), 'pw123456');
    const m = await createMind(u.id, 'filtered-mind');
    const res = await app.inject({
      method: 'GET', url: `/admin/panel/minds?user_id=${encodeURIComponent(u.id)}`,
      cookies: adminCookies,
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('filtered-mind');
    expect(res.body).toContain('Filtering by user');
  });

  it('GET /admin/panel/minds/:id shows mind details with memories', async () => {
    const u = await createUser(uniqueEmail('mind-detail-owner'), 'pw123456');
    const m = await createMind(u.id, 'detail-test-mind');
    await storeMemory(m.id, {
      category: 'fact', content: 'visible in admin view',
      priority: 'normal', tags: ['test'],
    });
    const res = await app.inject({
      method: 'GET', url: `/admin/panel/minds/${m.id}`,
      cookies: adminCookies,
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('detail-test-mind');
    expect(res.body).toContain('visible in admin view');
  });

  it('GET /admin/panel/minds/:id/export returns JSON download', async () => {
    const u = await createUser(uniqueEmail('mind-export-owner'), 'pw123456');
    const m = await createMind(u.id, 'export-test-mind');
    await storeMemory(m.id, {
      category: 'fact', content: 'export me',
      priority: 'high', tags: ['x'],
    });
    const res = await app.inject({
      method: 'GET', url: `/admin/panel/minds/${m.id}/export`,
      cookies: adminCookies,
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.headers['content-disposition']).toContain('attachment');
    const parsed = JSON.parse(res.body);
    expect(parsed.format).toBe('synapse-mind-export');
    expect(parsed.mind.name).toBe('export-test-mind');
    expect(Array.isArray(parsed.memories)).toBe(true);
    expect(parsed.memories.some((mm: any) => mm.content === 'export me')).toBe(true);
  });

  it('POST /admin/panel/minds/import creates a new mind from JSON', async () => {
    const u = await createUser(uniqueEmail('import-new-owner'), 'pw123456');
    const json = JSON.stringify({
      name: 'imported-mind-via-route',
      description: 'created by admin import',
      memories: [
        { category: 'fact', content: 'imported fact', priority: 'normal' },
      ],
    });
    const res = await app.inject({
      method: 'POST', url: '/admin/panel/minds/import',
      cookies: adminCookies,
      payload: { json, user_id: u.id },
    });
    // The new panel modules redirect on success (303) — follow or accept
    expect([200, 303]).toContain(res.statusCode);
    if (res.statusCode === 200) {
      expect(res.body).toContain('Mind imported successfully');
      expect(res.body).toContain('imported-mind-via-route');
    }
  });

  it('POST /admin/panel/minds/:id/import adds memories to an existing mind', async () => {
    const u = await createUser(uniqueEmail('import-into-owner'), 'pw123456');
    const m = await createMind(u.id, 'import-into-target');
    const before = (await listMemories(m.id)).length;
    const json = JSON.stringify([
      { category: 'fact', content: 'added via import route', priority: 'normal' },
    ]);
    const res = await app.inject({
      method: 'POST', url: `/admin/panel/minds/${m.id}/import`,
      cookies: adminCookies,
      payload: { json },
    });
    // The new panel modules redirect on success (303)
    expect([200, 303]).toContain(res.statusCode);
    if (res.statusCode === 200) {
      expect(res.body).toContain('Memories imported');
    }
    const after = (await listMemories(m.id)).length;
    expect(after).toBe(before + 1);
  });

  it('rejects invalid JSON on import with a clear error', async () => {
    const u = await createUser(uniqueEmail('import-bad-owner'), 'pw123456');
    const res = await app.inject({
      method: 'POST', url: '/admin/panel/minds/import',
      cookies: adminCookies,
      payload: { json: 'not valid json{', user_id: u.id },
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('Invalid JSON');
  });
});

// ============================================================================
// === Integration tests: impersonation ======================================
// ============================================================================

describe('Admin Panel: impersonation', async () => {
  let app: FastifyInstance;
  let admin: { id: string; email: string };
  let target: { id: string; email: string };
  let adminCookies: Record<string, string>;

  beforeAll(async () => {
    app = await buildApp();
    admin = await createUserAdmin(uniqueEmail('admin-impersonate'), 'pw123456', 'Admin', true);
    target = await createUser(uniqueEmail('impersonate-target'), 'pw123456', 'Target');
    adminCookies = { memory_session: loginCookie(admin.id) };
  });
  afterAll(async () => { await app.close(); });

  it('GET /admin/panel/impersonate/:userId sets admin_impersonate cookie + new session', async () => {
    const res = await app.inject({
      method: 'GET', url: `/admin/panel/impersonate/${target.id}`,
      cookies: adminCookies,
    });
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe('/dashboard');

    // Check the set-cookie headers: both admin_impersonate and a new memory_session
    const setCookies = (res as any).cookies as any[];
    expect(setCookies).toBeDefined();
    const cookieNames = setCookies.map((c: any) => c.name);
    expect(cookieNames).toContain('admin_impersonate');
    expect(cookieNames).toContain('memory_session');

    // The new memory_session should be a valid JWT for the TARGET user
    const sessionCookie = setCookies.find((c: any) => c.name === 'memory_session');
    const payload = verifyToken(sessionCookie.value);
    expect(payload).not.toBeNull();
    expect(payload!.userId).toBe(target.id);

    // The admin_impersonate cookie holds the ADMIN's userId
    // Note: with @fastify/cookie secret, the value may be signed (userId.signature)
    const impCookie = setCookies.find((c: any) => c.name === 'admin_impersonate');
    // The value is either the plain userId or a signed cookie containing it
    expect(impCookie.value).toContain(admin.id);
  });

  it('buildImpersonationBanner() returns undefined when not impersonating', async () => {
    const fakeReq = { cookies: {}, userId: admin.id, headers: {} };
    expect(await buildImpersonationBanner(fakeReq)).toBeUndefined();
  });

  it('buildImpersonationBanner() returns banner HTML when impersonating', async () => {
    const fakeReq = { cookies: { admin_impersonate: admin.id }, userId: target.id, headers: {} };
    const banner = await buildImpersonationBanner(fakeReq);
    expect(banner).toBeDefined();
    expect(banner).toContain('/admin/panel/impersonate/exit');
  });

  it('buildImpersonationBanner() returns undefined when admin_impersonate === current user (not impersonating)', async () => {
    const fakeReq = { cookies: { admin_impersonate: admin.id }, userId: admin.id };
    expect(await buildImpersonationBanner(fakeReq)).toBeUndefined();
  });

  it('GET /admin/panel/impersonate/exit restores the original admin session', async () => {
    // Simulate a session where the admin is impersonating the target
    const impersonatingCookies = {
      memory_session: loginCookie(target.id),
      admin_impersonate: admin.id,
    };
    const res = await app.inject({
      method: 'GET', url: '/admin/panel/impersonate/exit',
      cookies: impersonatingCookies,
    });
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe('/admin/panel');

    // The new memory_session should be a JWT for the ADMIN (restored)
    const setCookies = (res as any).cookies as any[];
    const sessionCookie = setCookies.find((c: any) => c.name === 'memory_session');
    const payload = verifyToken(sessionCookie.value);
    expect(payload).not.toBeNull();
    expect(payload!.userId).toBe(admin.id);

    // The admin_impersonate cookie should be cleared
    const impCookie = setCookies.find((c: any) => c.name === 'admin_impersonate');
    expect(impCookie.value).toBe('');
  });

  it('GET /admin/panel/impersonate/exit without impersonation cookie bounces to /dashboard', async () => {
    const res = await app.inject({
      method: 'GET', url: '/admin/panel/impersonate/exit',
      cookies: { memory_session: loginCookie(admin.id) },
    });
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe('/dashboard');
  });

  it('refuses to impersonate a disabled user', async () => {
    const disabledUser = await createUser(uniqueEmail('impersonate-disabled'), 'pw123456');
    await setUserDisabled(disabledUser.id, true);
    const res = await app.inject({
      method: 'GET', url: `/admin/panel/impersonate/${disabledUser.id}`,
      cookies: adminCookies,
    });
    // May return 200 (error page) or 303 (redirect with error)
    expect([200, 303]).toContain(res.statusCode);
    if (res.statusCode === 200) {
      expect(res.body).toContain('Cannot impersonate a disabled user');
    }
    // Restore
    await setUserDisabled(disabledUser.id, false);
  });

  it('refuses to impersonate a non-existent user', async () => {
    const res = await app.inject({
      method: 'GET', url: '/admin/panel/impersonate/nonexistent-user-id',
      cookies: adminCookies,
    });
    expect(res.statusCode).toBe(404);
    expect(res.body).toContain('not found');
  });

  it('non-admin cannot start impersonation', async () => {
    const nonAdmin = await createUser(uniqueEmail('nonadmin-impersonate'), 'pw123456');
    const res = await app.inject({
      method: 'GET', url: `/admin/panel/impersonate/${target.id}`,
      cookies: { memory_session: loginCookie(nonAdmin.id) },
    });
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe('/dashboard');
  });
});

// ============================================================================
// === Integration tests: disabled-user lockout on regular routes ============
// ============================================================================

describe('Disabled-user lockout on regular admin UI routes', async () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('a disabled user is bounced from /dashboard to /login?error=disabled', async () => {
    const u = await createUser(uniqueEmail('locked-out'), 'pw123456');
    await setUserDisabled(u.id, true);
    const res = await app.inject({
      method: 'GET', url: '/dashboard',
      cookies: { memory_session: loginCookie(u.id) },
    });
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toContain('/login');
    // Restore
    await setUserDisabled(u.id, false);
  });
});
