/**
 * Admin Panel routes — privileged admin operations.
 *
 * All routes are mounted under `/admin/panel/*` to avoid colliding with the
 * existing user-facing `/admin/minds` and `/admin/scripts` routes in
 * `admin/routes.ts`. The nav link "👑 Admin Panel" (shown only when
 * `isAdmin(userId)` is true) points here.
 *
 * Auth model:
 *   1. The onRequest hook verifies the `memory_session` JWT cookie.
 *   2. Disabled users are bounced to /login (defense in depth — the parent
 *      adminRoute plugin does the same check, but Fastify plugins are
 *      encapsulated by default so we re-do it here).
 *   3. `requireAdmin()` is called by every handler. Non-admins are redirected
 *      to /dashboard rather than receiving a 403, so the UX is "soft deny".
 *
 * Impersonation:
 *   GET  /admin/panel/impersonate/:userId  → sets `admin_impersonate` cookie
 *   with the original admin's userId, then rewrites `memory_session` to a
 *   fresh JWT for the target user. The yellow banner (rendered by
 *   buildImpersonationBanner in admin/routes.ts) shows on every page while
 *   impersonating. GET /admin/panel/impersonate/exit restores the original
 *   admin session.
 */
import type { FastifyPluginAsync, FastifyRequest, FastifyReply } from 'fastify';
import {
  verifyToken, createToken, isAdmin, isUserDisabled,
  listAllUsers, createUserAdmin, deleteUserAdmin, setUserDisabled,
  getUserById, getGlobalStats, listMindsForUser, getMindDetails,
  exportMind, importMind, importIntoMind, pool,
} from '../db/index.js';
import { shell, buildImpersonationBanner } from './routes.js';
import { detectLang } from '../lib/i18n.js';

const SESSION_COOKIE = 'memory_session';
const ADMIN_IMPERSONATE_COOKIE = 'admin_impersonate';
const SESSION_TTL = 30 * 86400; // 30 days

function escapeHtml(s: string): string {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * Admin guard. Returns true if the current session belongs to an admin,
 * otherwise redirects to /dashboard and returns false. Handlers must
 * `return` immediately when this returns false — Fastify doesn't have a
 * built-in "stop processing" primitive for hook-style guards.
 */
async function requireAdmin(req: FastifyRequest, reply: FastifyReply): Promise<boolean> {
  const userId = (req as any).userId as string | undefined;
  if (!userId || !(await isAdmin(userId))) {
    return reply.redirect('/dashboard', 303);
  }
  return true;
}

/**
 * Format an epoch-seconds timestamp as ISO yyyy-mm-dd for table display.
 */
function fmtDate(epoch: number | null | undefined): string {
  if (!epoch) return '—';
  return new Date(epoch * 1000).toISOString().slice(0, 10);
}

const adminPanelPlugin: FastifyPluginAsync = async (app) => {
  // ===================================================================
  // Auth + disabled-user guard
  // ===================================================================
  // We register our own onRequest hook because Fastify plugins are
  // encapsulated by default — the parent adminRoute's onRequest hook does
  // not propagate into this sibling plugin. Without this hook, /admin/panel/*
  // would be reachable without any auth at all.
  app.addHook('onRequest', async async async (req, reply) => {
    const cookie = (req as any).cookies?.[SESSION_COOKIE];
    if (!cookie) return reply.redirect('/login', 303);
    const payload = verifyToken(cookie);
    if (!payload) return reply.redirect('/login', 303);
    // Disabled-user lockout. Belt-and-braces with the same check in
    // admin/routes.ts — but since this plugin is encapsulated, the parent's
    // check doesn't run here. We must do it ourselves.
    if (await isUserDisabled(payload.userId)) {
      reply.clearCookie(SESSION_COOKIE, { path: '/' });
      return reply.redirect('/login?error=disabled', 303);
    }
    (req as any).userId = payload.userId;
  });

  // ===================================================================
  // GET /admin/panel — Dashboard
  // ===================================================================
  app.get('/admin/panel', async async async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const userId = (req as any).userId as string;

    const stats = await getGlobalStats();
    const users = await listAllUsers();
    const disabledCount = users.filter((u: any) => u.disabled === 1).length;
    const adminCount = users.filter((u: any) => u.is_admin === 1).length;

    // Recent users (last 5)
    const recentUsers = [...users].reverse().slice(0, 5);

    return reply.type('text/html').send(shell('Admin Panel', `
      <h1>👑 Admin Panel</h1>
      <p class="muted">Privileged operations on users, minds, and memories. Use with care — actions here affect real user data.</p>
      <div class="grid2" style="grid-template-columns:repeat(4,1fr);margin-bottom:16px">
        <div class="card" style="text-align:center"><strong style="font-size:1.6em;color:var(--acc)">${stats.users}</strong><br><span class="muted">Users</span></div>
        <div class="card" style="text-align:center"><strong style="font-size:1.6em;color:var(--acc2)">${stats.minds}</strong><br><span class="muted">Minds</span></div>
        <div class="card" style="text-align:center"><strong style="font-size:1.6em;color:var(--warn)">${stats.memories}</strong><br><span class="muted">Memories</span></div>
        <div class="card" style="text-align:center"><strong style="font-size:1.6em;color:var(--err)">${disabledCount}</strong><br><span class="muted">Disabled</span></div>
      </div>
      <h2>Quick Links</h2>
      <div class="card">
        <p>
          <a class="btn" href="/admin/panel/users">👥 User Management</a>
          <a class="btn secondary" href="/admin/panel/minds">🧠 All Minds</a>
        </p>
      </div>
      <h2>Admins (${adminCount})</h2>
      <div class="card">
        ${users.filter((u: any) => u.is_admin === 1).map((u: any) =>
          `<div>👑 <strong>${escapeHtml(u.email)}</strong> ${u.display_name ? `<span class="muted">(${escapeHtml(u.display_name)})</span>` : ''}</div>`
        ).join('') || '<p class="muted">No admins.</p>'}
      </div>
      <h2>Recent Users</h2>
      <table>
        <tr><th>Email</th><th>Name</th><th>Minds</th><th>Memories</th><th>Created</th><th>Status</th></tr>
        ${recentUsers.map((u: any) => `
          <tr>
            <td><strong>${escapeHtml(u.email)}</strong></td>
            <td>${escapeHtml(u.display_name || '')}</td>
            <td>${u.mind_count}</td>
            <td>${u.memory_count}</td>
            <td class="muted">${fmtDate(u.created_at)}</td>
            <td>${u.disabled === 1 ? '<span class="badge" style="background:#4a1a1a;color:var(--err)">DISABLED</span>' : '<span class="badge" style="background:#1a3a26;color:var(--acc2)">active</span>'}</td>
          </tr>
        `).join('')}
      </table>
      <p style="margin-top:16px"><a class="btn secondary" href="/dashboard">← Back to User Dashboard</a></p>
    `, userId, detectLang(req), buildImpersonationBanner(req), true));
  });

  // ===================================================================
  // GET /admin/panel/users — User list
  // ===================================================================
  app.get('/admin/panel/users', async async async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const userId = (req as any).userId as string;
    const users = await listAllUsers();

    const usersHtml = users.map((u: any) => {
      const isSelf = u.id === userId;
      const statusBadge = u.disabled === 1
        ? '<span class="badge" style="background:#4a1a1a;color:var(--err)">DISABLED</span>'
        : '<span class="badge" style="background:#1a3a26;color:var(--acc2)">active</span>';
      const adminBadge = u.is_admin === 1
        ? '<span class="badge" style="background:#4a3a1a;color:var(--warn)">👑 admin</span>'
        : '';
      return `
        <tr>
          <td>${isSelf ? '👉 ' : ''}<strong>${escapeHtml(u.email)}</strong> ${adminBadge}</td>
          <td>${escapeHtml(u.display_name || '')}</td>
          <td><a href="/admin/panel/minds?user_id=${encodeURIComponent(u.id)}">${u.mind_count}</a></td>
          <td>${u.memory_count}</td>
          <td class="muted">${fmtDate(u.created_at)}</td>
          <td>${statusBadge}</td>
          <td>
            <a class="btn secondary" href="/admin/panel/impersonate/${encodeURIComponent(u.id)}" title="Log in as this user">🕵️ Impersonate</a>
            ${u.disabled === 1
              ? `<form method="POST" action="/admin/panel/users/${encodeURIComponent(u.id)}/enable" style="display:inline"><button type="submit" class="btn secondary">Enable</button></form>`
              : `<form method="POST" action="/admin/panel/users/${encodeURIComponent(u.id)}/disable" style="display:inline" data-email="${escapeHtml(u.email)}" onsubmit="return confirm('Disable user ' + this.dataset.email + '? They will be logged out immediately.')"><button type="submit" class="btn secondary">Disable</button></form>`
            }
            ${!isSelf
              ? `<form method="POST" action="/admin/panel/users/${encodeURIComponent(u.id)}/delete" style="display:inline" data-email="${escapeHtml(u.email)}" onsubmit="return confirm('PERMANENTLY DELETE user ' + this.dataset.email + ' and ALL their data? This cannot be undone.')"><button type="submit" class="danger">Delete</button></form>`
              : '<span class="muted" style="font-size:0.75em">(self)</span>'
            }
          </td>
        </tr>`;
    }).join('');

    return reply.type('text/html').send(shell('User Management', `
      <h1>👥 User Management</h1>
      <p class="muted">${users.length} users total · ${users.filter((u: any) => u.is_admin === 1).length} admins · ${users.filter((u: any) => u.disabled === 1).length} disabled</p>
      <table>
        <tr><th>Email</th><th>Name</th><th>Minds</th><th>Memories</th><th>Created</th><th>Status</th><th>Actions</th></tr>
        ${usersHtml}
      </table>
      <h2>+ Create New User</h2>
      <form method="POST" action="/admin/panel/users/create" style="max-width:600px">
        <div class="grid2">
          <p><label for="admin-email">Email</label><input type="email" id="admin-email" name="email" required autocomplete="email"></p>
          <p><label for="admin-display">Display Name (optional)</label><input type="text" id="admin-display" name="display_name"></p>
        </div>
        <p><label for="admin-password">Password (min 6 chars)</label><input type="password" id="admin-password" name="password" required minlength="6" autocomplete="new-password"></p>
        <p><label><input type="checkbox" name="is_admin" value="1" style="width:auto"> Grant admin privileges (access to this panel)</label></p>
        <button type="submit">Create User</button>
      </form>
      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel">← Back to Admin Panel</a></p>
    `, userId, detectLang(req), buildImpersonationBanner(req), true));
  });

  // ===================================================================
  // POST /admin/panel/users/create — Create a new user
  // ===================================================================
  app.post('/admin/panel/users/create', async async async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const userId = (req as any).userId as string;
    const body = req.body as any;
    if (!body?.email || !body?.password) {
      return reply.type('text/html').send(shell('Error', '<div class="card err">Email and password are required.</div><p><a class="btn" href="/admin/panel/users">Back</a></p>', userId, detectLang(req), buildImpersonationBanner(req), true));
    }
    if (String(body.password).length < 6) {
      return reply.type('text/html').send(shell('Error', '<div class="card err">Password must be at least 6 characters.</div><p><a class="btn" href="/admin/panel/users">Back</a></p>', userId, detectLang(req), buildImpersonationBanner(req), true));
    }
    try {
      const isAdminFlag = body.is_admin === '1' || body.is_admin === 'on' || body.is_admin === true;
      await createUserAdmin(String(body.email), String(body.password), body.display_name || undefined, isAdminFlag);
    } catch (e: any) {
      // Most likely: UNIQUE constraint on email
      return reply.type('text/html').send(shell('Error', `<div class="card err">Failed to create user: ${escapeHtml(e.message)}</div><p><a class="btn" href="/admin/panel/users">Back</a></p>`, userId, detectLang(req), buildImpersonationBanner(req), true));
    }
    return reply.redirect('/admin/panel/users', 303);
  });

  // ===================================================================
  // POST /admin/panel/users/:id/delete — Permanently delete a user
  // ===================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/users/:id/delete', async async async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const userId = (req as any).userId as string;
    // Safety: forbid self-deletion — an admin should not be able to lock
    // themselves out of the panel by deleting their own account.
    if (req.params.id === userId) {
      return reply.type('text/html').send(shell('Error', '<div class="card err">You cannot delete your own account from the admin panel. Ask another admin.</div><p><a class="btn" href="/admin/panel/users">Back</a></p>', userId, detectLang(req), buildImpersonationBanner(req), true));
    }
    await deleteUserAdmin(req.params.id);
    return reply.redirect('/admin/panel/users', 303);
  });

  // ===================================================================
  // POST /admin/panel/users/:id/disable — Lock a user out
  // ===================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/users/:id/disable', async async async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const userId = (req as any).userId as string;
    // Safety: forbid self-disabling. An admin who disables themselves would
    // be logged out immediately and unable to re-enable their account.
    if (req.params.id === userId) {
      return reply.type('text/html').send(shell('Error', '<div class="card err">You cannot disable your own account from the admin panel.</div><p><a class="btn" href="/admin/panel/users">Back</a></p>', userId, detectLang(req), buildImpersonationBanner(req), true));
    }
    await setUserDisabled(req.params.id, true);
    return reply.redirect('/admin/panel/users', 303);
  });

  // ===================================================================
  // POST /admin/panel/users/:id/enable — Unlock a user
  // ===================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/users/:id/enable', async async async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    await setUserDisabled(req.params.id, false);
    return reply.redirect('/admin/panel/users', 303);
  });

  // ===================================================================
  // GET /admin/panel/minds — All minds (optionally filtered by ?user_id=)
  // ===================================================================
  app.get('/admin/panel/minds', async async async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const userId = (req as any).userId as string;
    const filterUserId = (req.query as any).user_id as string | undefined;

    // Get minds — either for a specific user or all users (with user info joined)
    let minds: any[];
    if (filterUserId) {
      minds = await listMindsForUser(filterUserId);
      const owner = await getUserById(filterUserId);
      minds = minds.map((m: any) => ({ ...m, user_email: owner?.email, user_display_name: owner?.display_name }));
    } else {
      // All minds across all users, joined with owner info
      const { rows } = await pool.query(`
        SELECT m.id, m.user_id, m.name, m.description, m.mind_key, m.created_at, m.last_access,
          u.email as user_email, u.display_name as user_display_name,
          (SELECT COUNT(*) FROM memories WHERE mind_id = m.id) as memory_count
        FROM minds m
        JOIN users u ON m.user_id = u.id
        ORDER BY m.created_at DESC
      `);
      minds = rows as any[];
    }

    const mindsHtml = minds.length === 0
      ? '<p class="muted" style="padding:20px;text-align:center">No minds found.</p>'
      : minds.map(m => `
        <tr>
          <td><strong>${escapeHtml(m.name)}</strong>${m.description ? `<br><span class="muted" style="font-size:0.85em">${escapeHtml(m.description)}</span>` : ''}</td>
          <td>${escapeHtml(m.user_email || '')}${m.user_display_name ? `<br><span class="muted" style="font-size:0.85em">${escapeHtml(m.user_display_name)}</span>` : ''}</td>
          <td><a href="/admin/panel/minds/${encodeURIComponent(m.id)}">${m.memory_count}</a></td>
          <td class="muted">${fmtDate(m.created_at)}</td>
          <td class="muted">${fmtDate(m.last_access)}</td>
          <td>
            <a class="btn secondary" href="/admin/panel/minds/${encodeURIComponent(m.id)}">View</a>
            <a class="btn secondary" href="/admin/panel/minds/${encodeURIComponent(m.id)}/export">Export</a>
          </td>
        </tr>
      `).join('');

    const filterNotice = filterUserId
      ? `<div class="card warn">Filtering by user: <code>${escapeHtml(filterUserId)}</code> · <a href="/admin/panel/minds">Show all</a></div>`
      : '';

    return reply.type('text/html').send(shell('All Minds', `
      <h1>🧠 All Minds</h1>
      ${filterNotice}
      <p class="muted">${minds.length} minds${filterUserId ? ' for this user' : ' across all users'}</p>
      <table>
        <tr><th>Name</th><th>Owner</th><th>Memories</th><th>Created</th><th>Last Access</th><th>Actions</th></tr>
        ${mindsHtml}
      </table>
      <h2>📥 Import Mind (JSON)</h2>
      <form method="POST" action="/admin/panel/minds/import" style="max-width:800px">
        <p><label for="admin-import-json">Paste exported mind JSON here</label><textarea id="admin-import-json" name="json" rows="10" placeholder='{"name":"...","description":"...","memories":[...]}' required></textarea></p>
        <p><label for="admin-import-owner">Owner user ID (the new mind will be owned by this user)</label><input id="admin-import-owner" type="text" name="user_id" required placeholder="UUID of the target user"></p>
        <button type="submit">📥 Import as New Mind</button>
      </form>
      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel">← Back to Admin Panel</a></p>
    `, userId, detectLang(req), buildImpersonationBanner(req), true));
  });

  // ===================================================================
  // GET /admin/panel/minds/:id — Mind details (all memories)
  // ===================================================================
  app.get<{ Params: { id: string } }>('/admin/panel/minds/:id', async async async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const userId = (req as any).userId as string;
    const details = await getMindDetails(req.params.id);
    if (!details) {
      return reply.code(404).type('text/html').send(shell('Not Found', '<div class="card err">Mind not found.</div><p><a class="btn" href="/admin/panel/minds">Back</a></p>', userId, detectLang(req), buildImpersonationBanner(req), true));
    }
    const { mind, memories, stats } = details;
    const owner = await getUserById(mind.user_id);

    const memoriesHtml = memories.length === 0
      ? '<p class="muted">No memories in this mind.</p>'
      : memories.map((m: any) => `
        <div class="card" style="margin-bottom:6px">
          <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;margin-bottom:4px">
            <span class="badge cat">${escapeHtml(m.category)}</span>
            <span class="badge ${escapeHtml(m.priority)}">${escapeHtml(m.priority)}</span>
            ${m.key ? `<code style="font-size:0.8em">${escapeHtml(m.key)}</code>` : ''}
            <span class="badge cat">${escapeHtml(m.source || 'agent')}</span>
            ${m.verified_at ? '<span class="badge" style="background:#1a3a26;color:var(--acc2)">✓ verified</span>' : ''}
          </div>
          <pre style="margin:4px 0;font-size:0.9em;white-space:pre-wrap">${escapeHtml(m.content)}</pre>
          ${m.tags && m.tags.length > 0 ? `<div>${m.tags.map((t: string) => `<span class="tag">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
        </div>
      `).join('');

    return reply.type('text/html').send(shell(`Mind: ${mind.name}`, `
      <h1>🧠 ${escapeHtml(mind.name)}</h1>
      <div class="card">
        <table>
          <tr><th>Mind ID</th><td><code>${escapeHtml(mind.id)}</code></td></tr>
          <tr><th>Owner</th><td>${escapeHtml(owner?.email || mind.user_id)} ${owner?.display_name ? `(${escapeHtml(owner.display_name)})` : ''}</td></tr>
          <tr><th>Description</th><td>${escapeHtml(mind.description || '—')}</td></tr>
          <tr><th>Created</th><td>${new Date(mind.created_at * 1000).toISOString()}</td></tr>
          <tr><th>Last Access</th><td>${mind.last_access ? new Date(mind.last_access * 1000).toISOString() : 'never'}</td></tr>
          <tr><th>Memories</th><td><strong>${stats.total}</strong> · ${stats.verified || 0} verified ✓ · ${stats.unverified || 0} pending</td></tr>
        </table>
      </div>
      <h2>Actions</h2>
      <div class="card">
        <p>
          <a class="btn secondary" href="/admin/panel/minds/${encodeURIComponent(mind.id)}/export">📥 Export as JSON</a>
          <a class="btn secondary" href="/memories?mind=${encodeURIComponent(mind.id)}">🔍 Browse as User</a>
          ${owner ? `<a class="btn secondary" href="/admin/panel/impersonate/${encodeURIComponent(owner.id)}">🕵️ Impersonate Owner</a>` : ''}
        </p>
      </div>
      <h2>📥 Import Into This Mind</h2>
      <form method="POST" action="/admin/panel/minds/${encodeURIComponent(mind.id)}/import" style="max-width:800px">
        <p><label for="admin-mem-import-json">Paste memories JSON array here</label><textarea id="admin-mem-import-json" name="json" rows="8" placeholder='[{"category":"fact","content":"...","priority":"normal"}]' required></textarea></p>
        <button type="submit">📥 Add Memories</button>
      </form>
      <h2>Memories (${memories.length})</h2>
      ${memoriesHtml}
      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel/minds">← Back to All Minds</a></p>
    `, userId, detectLang(req), buildImpersonationBanner(req), true));
  });

  // ===================================================================
  // GET /admin/panel/minds/:id/export — Download mind as JSON
  // ===================================================================
  app.get<{ Params: { id: string } }>('/admin/panel/minds/:id/export', async async async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const data = await exportMind(req.params.id);
    if (!data) {
      return reply.code(404).type('text/html').send(shell('Not Found', '<div class="card err">Mind not found.</div>', (req as any).userId, detectLang(req), buildImpersonationBanner(req), true));
    }
    // Wrap in an export envelope with metadata so the importer can validate it.
    const envelope = {
      format: 'synapse-mind-export',
      version: 1,
      exported_at: new Date().toISOString(),
      mind: {
        name: data.mind.name,
        description: data.mind.description,
      },
      memories: data.memories,
    };
    const json = JSON.stringify(envelope, null, 2);
    const safeName = String(data.mind.name || 'mind').replace(/[^a-zA-Z0-9._-]/g, '_');
    // Trigger a download with Content-Disposition. The browser will save it
    // as `<mind-name>-<date>.json`.
    reply.header('Content-Type', 'application/json; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="${safeName}-${Date.now()}.json"`);
    return reply.send(json);
  });

  // ===================================================================
  // POST /admin/panel/minds/import — Import JSON as a new mind
  // ===================================================================
  app.post('/admin/panel/minds/import', async async async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const userId = (req as any).userId as string;
    const body = req.body as any;
    const targetUserId = String(body?.user_id || '');
    if (!targetUserId) {
      return reply.type('text/html').send(shell('Error', '<div class="card err">Missing target user_id.</div><p><a class="btn" href="/admin/panel/minds">Back</a></p>', userId, detectLang(req), buildImpersonationBanner(req), true));
    }
    let parsed: any;
    const rawJson = String(body?.json || '');
    // Defensive size limit: reject unreasonably large imports (5 MB).
    if (rawJson.length > 5 * 1024 * 1024) {
      return reply.type('text/html').send(shell('Error', 'Import payload too large (max 5 MB). Split your export into smaller imports.', userId, detectLang(req), buildImpersonationBanner(req), true));
    }
    try {
      parsed = JSON.parse(rawJson);
    } catch (e: any) {
      return reply.type('text/html').send(shell('Error', `Invalid JSON: ${escapeHtml(e.message)}`, userId, detectLang(req), buildImpersonationBanner(req), true));
    }
    // Accept both shapes: raw {name, description, memories} or envelope
    // {format: 'synapse-mind-export', mind: {name, description}, memories: [...]}.
    const name = parsed.name || parsed.mind?.name || `Imported ${new Date().toISOString().slice(0, 10)}`;
    const description = parsed.description || parsed.mind?.description;
    const memories = Array.isArray(parsed.memories) ? parsed.memories : [];
    const result = await importMind(targetUserId, { name, description, memories });
    return reply.type('text/html').send(shell('Import OK', `
      <div class="card ok">
        <strong>✅ Mind imported successfully</strong>
        <p>New mind: <strong>${escapeHtml(result.mind.name)}</strong> (${result.mind.id})</p>
        <p class="muted">${result.imported} of ${memories.length} memories imported.</p>
      </div>
      <p>
        <a class="btn" href="/admin/panel/minds/${encodeURIComponent(result.mind.id)}">View Imported Mind</a>
        <a class="btn secondary" href="/admin/panel/minds">Back to All Minds</a>
      </p>
    `, userId, detectLang(req), buildImpersonationBanner(req), true));
  });

  // ===================================================================
  // POST /admin/panel/minds/:id/import — Import memories into existing mind
  // ===================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/minds/:id/import', async async async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const userId = (req as any).userId as string;
    const body = req.body as any;
    let parsed: any;
    const rawJson2 = String(body?.json || '');
    if (rawJson2.length > 5 * 1024 * 1024) {
      return reply.type('text/html').send(shell('Error', 'Import payload too large (max 5 MB). Split your export into smaller imports.', userId, detectLang(req), buildImpersonationBanner(req), true));
    }
    try {
      parsed = JSON.parse(rawJson2);
    } catch (e: any) {
      return reply.type('text/html').send(shell('Error', `<div class="card err">Invalid JSON: ${escapeHtml(e.message)}</div><p><a class="btn" href="/admin/panel/minds/${encodeURIComponent(req.params.id)}">Back</a></p>`, userId, detectLang(req), buildImpersonationBanner(req), true));
    }
    const memories = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.memories) ? parsed.memories : []);
    const result = await importIntoMind(req.params.id, memories);
    return reply.type('text/html').send(shell('Import OK', `
      <div class="card ok">
        <strong>✅ Memories imported</strong>
        <p class="muted">${result.imported} new · ${result.updated} updated · ${memories.length} total in input</p>
      </div>
      <p>
        <a class="btn" href="/admin/panel/minds/${encodeURIComponent(req.params.id)}">Back to Mind</a>
        <a class="btn secondary" href="/admin/panel/minds">All Minds</a>
      </p>
    `, userId, detectLang(req), buildImpersonationBanner(req), true));
  });

  // ===================================================================
  // GET /admin/panel/impersonate/:userId — Log in as another user
  // ===================================================================
  app.get<{ Params: { userId: string } }>('/admin/panel/impersonate/:userId', async async async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const adminUserId = (req as any).userId as string;
    const targetUserId = req.params.userId;

    // Verify target user exists BEFORE the disabled check — await isUserDisabled()
    // returns true for unknown users (defensive deny-by-default), so we have
    // to distinguish "user does not exist" from "user is disabled" here to
    // give the admin an accurate error message.
    const target = await getUserById(targetUserId);
    if (!target) {
      return reply.code(404).type('text/html').send(shell('Not Found', '<div class="card err">Target user not found.</div><p><a class="btn" href="/admin/panel/users">Back</a></p>', adminUserId, detectLang(req), buildImpersonationBanner(req), true));
    }

    // Safety: don't allow impersonating a disabled user (would create a
    // confusing state where the session is valid but every page bounces to
    // /login). The admin should enable the user first if they want to
    // impersonate them.
    if (await isUserDisabled(targetUserId)) {
      return reply.type('text/html').send(shell('Error', '<div class="card err">Cannot impersonate a disabled user. Enable the account first.</div><p><a class="btn" href="/admin/panel/users">Back</a></p>', adminUserId, detectLang(req), buildImpersonationBanner(req), true));
    }

    // Set the admin_impersonate cookie with the original admin's userId.
    // This is what buildImpersonationBanner() reads to detect impersonation,
    // and what /admin/panel/impersonate/exit reads to restore the session.
    reply.setCookie(ADMIN_IMPERSONATE_COOKIE, adminUserId, {
      path: '/',
      httpOnly: true,
      secure: process.env.NODE_ENV !== 'test',
      sameSite: 'lax',
      maxAge: SESSION_TTL,
    });
    // Replace the session cookie with a fresh JWT for the target user.
    const newToken = createToken(targetUserId);
    reply.setCookie(SESSION_COOKIE, newToken, {
      path: '/',
      httpOnly: true,
      secure: process.env.NODE_ENV !== 'test',
      sameSite: 'lax',
      maxAge: SESSION_TTL,
    });

    // Redirect to the user's dashboard so the admin sees what the user sees.
    return reply.redirect('/dashboard', 303);
  });

  // ===================================================================
  // GET /admin/panel/impersonate/exit — Restore the original admin session
  // ===================================================================
  app.get('/admin/panel/impersonate/exit', async async async (req, reply) => {
    // Note: this route doesn't require requireAdmin() on the current session,
    // because the current session IS the impersonated user (not an admin).
    // We trust the admin_impersonate cookie to find the original admin.
    const adminUserId = (req as any).cookies?.[ADMIN_IMPERSONATE_COOKIE] as string | undefined;
    if (!adminUserId) {
      // No impersonation in progress — just bounce to dashboard.
      return reply.redirect('/dashboard', 303);
    }

    // Safety: verify the original admin still exists and is still an admin.
    // If their admin privileges were revoked mid-impersonation, we don't
    // restore the session — we log them out instead.
    if (!(await isAdmin(adminUserId))) {
      reply.clearCookie(ADMIN_IMPERSONATE_COOKIE, { path: '/' });
      reply.clearCookie(SESSION_COOKIE, { path: '/' });
      return reply.redirect('/login', 303);
    }

    // Restore the admin session
    const adminToken = createToken(adminUserId);
    reply.setCookie(SESSION_COOKIE, adminToken, {
      path: '/',
      httpOnly: true,
      secure: process.env.NODE_ENV !== 'test',
      sameSite: 'lax',
      maxAge: SESSION_TTL,
    });
    reply.clearCookie(ADMIN_IMPERSONATE_COOKIE, { path: '/' });
    return reply.redirect('/admin/panel', 303);
  });

};

export default adminPanelPlugin;
