/**
 * Admin Panel — Users management routes.
 *
 * All routes are mounted under `/admin/panel/users` and require admin
 * privileges. Server-side rendered HTML using adminShell().
 */
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import bcrypt from 'bcryptjs';
import {
  isAdmin,
  listAllUsers,
  createUserAdmin,
  deleteUserAdmin,
  setUserDisabled,
  setUserAdmin,
  resetUserPassword,
  updateUserEmail,
  updateUserDisplayName,
  getUserById,
  listMindsForUser,
  pool,
} from '../../db/index.js';
import {
  requireAdmin,
  adminShell,
  flashMessage,
  escapeHtml,
  formatDate,
} from './shared.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Extract the current session userId from the request (set by auth hook). */
function getUserId(req: FastifyRequest): string {
  return (req as any).userId as string;
}

/** Read a flash message from the `flash` query parameter and clear it. */
function getFlash(req: FastifyRequest): { type: 'ok' | 'err' | 'warn'; text: string } | null {
  const q = req.query as Record<string, string | undefined>;
  if (q.flash) {
    try {
      const parsed = JSON.parse(decodeURIComponent(q.flash));
      if (parsed.type && parsed.text) return parsed as any;
    } catch { /* ignore */ }
  }
  return null;
}

/** Build a redirect URL with a flash payload. */
function redirectWithFlash(
  reply: FastifyReply,
  url: string,
  type: 'ok' | 'err' | 'warn',
  text: string,
): void {
  const flash = encodeURIComponent(JSON.stringify({ type, text }));
  const sep = url.includes('?') ? '&' : '?';
  void reply.redirect(`${url}${sep}flash=${flash}`, 303);
}

/** Render flash message HTML from the query param, if present. */
function renderFlash(req: FastifyRequest): string {
  const f = getFlash(req);
  if (!f) return '';
  return flashMessage(f.type, f.text);
}

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

export default async function adminUsersRoutes(app: FastifyInstance) {

  // ===================================================================
  // GET /admin/panel/users — User list page
  // ===================================================================
  app.get('/admin/panel/users', async (req: FastifyRequest, reply: FastifyReply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const userId = getUserId(req);
    const allUsers = await listAllUsers();
    const searchQuery = ((req.query as any).q as string || '').toLowerCase().trim();

    // Filter by search query if provided
    const filtered = searchQuery
      ? allUsers.filter((u: any) =>
          u.email.toLowerCase().includes(searchQuery) ||
          (u.display_name || '').toLowerCase().includes(searchQuery))
      : allUsers;

    const flashHtml = renderFlash(req);

    const rowsHtml = filtered.map((u: any) => {
      const isSelf = u.id === userId;
      const statusBadge = u.disabled === 1
        ? '<span class="badge" style="background:#4a1a1a;color:var(--err)">DISABLED</span>'
        : '<span class="badge" style="background:#1a3a26;color:var(--acc2)">active</span>';
      const adminBadge = u.is_admin === 1
        ? '<span class="badge" style="background:#4a3a1a;color:var(--warn)">👑 admin</span>'
        : '<span class="muted">no</span>';

      return `
        <tr>
          <td>${isSelf ? '👉 ' : ''}<strong>${escapeHtml(u.email)}</strong></td>
          <td>${escapeHtml(u.display_name || '—')}</td>
          <td>${adminBadge}</td>
          <td>${statusBadge}</td>
          <td class="muted">${formatDate(u.created_at)}</td>
          <td style="white-space:nowrap">
            <a class="btn secondary" href="/admin/panel/users/${encodeURIComponent(u.id)}" title="View details">🔍</a>
            <a class="btn secondary" href="/admin/panel/impersonate/${encodeURIComponent(u.id)}" title="Log in as this user">🕵️</a>
            <form method="POST" action="/admin/panel/users/${encodeURIComponent(u.id)}/toggle-admin" style="display:inline">
              <button type="submit" class="btn secondary" title="Toggle admin flag">${u.is_admin === 1 ? '👤' : '👑'}</button>
            </form>
            <form method="POST" action="/admin/panel/users/${encodeURIComponent(u.id)}/toggle-disabled" style="display:inline">
              <button type="submit" class="btn secondary" title="${u.disabled === 1 ? 'Enable' : 'Disable'} user">${u.disabled === 1 ? '✅' : '🚫'}</button>
            </form>
            <button type="button" class="btn secondary" title="Reset password" onclick="var d=document.getElementById('pw-reset-${u.id}');if(d)d.style.display=d.style.display==='none'?'block':'none'" style="min-height:44px;min-width:44px;display:inline-flex;align-items:center">🔑</button>
            <span id="pw-reset-${escapeHtml(u.id)}" style="display:none;position:absolute;background:var(--code);border:1px solid var(--acc);padding:12px;border-radius:8px;z-index:9999;min-width:250px">
              <form method="POST" action="/admin/panel/users/${encodeURIComponent(u.id)}/reset-password" style="margin:0">
                <label style="display:block;margin-bottom:6px;font-size:0.85em">New password for ${escapeHtml(u.email)} (min 6 chars):</label>
                <input type="password" name="newPassword" required minlength="6" autocomplete="new-password" style="width:100%;margin-bottom:8px">
                <div style="display:flex;gap:6px">
                  <button type="submit" class="btn" style="flex:1">Set Password</button>
                  <button type="button" class="btn secondary" onclick="this.closest('span').style.display='none'" style="flex:1">Cancel</button>
                </div>
              </form>
            </span>
            ${!isSelf
              ? `<form method="POST" action="/admin/panel/users/${encodeURIComponent(u.id)}/delete" style="display:inline" data-email="${escapeHtml(u.email)}" onsubmit="return confirm('PERMANENTLY DELETE ${escapeHtml(u.email)} and ALL their data? This cannot be undone.')"><button type="submit" class="danger" title="Delete user permanently">🗑️</button></form>`
              : '<span class="muted" style="font-size:0.75em">(self)</span>'
            }
          </td>
        </tr>`;
    }).join('');

    const html = await adminShell('User Management', `
      ${flashHtml}
      <h1>👥 User Management</h1>
      <p class="muted">${filtered.length} users total · ${filtered.filter((u: any) => u.is_admin === 1).length} admins · ${filtered.filter((u: any) => u.disabled === 1).length} disabled</p>

      <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:16px">
        <form method="GET" action="/admin/panel/users" style="display:flex;gap:8px;flex:1;min-width:200px;max-width:400px">
          <input type="text" name="q" placeholder="Search by email or name…" value="${escapeHtml(searchQuery)}" style="flex:1">
          <button type="submit">Search</button>
        </form>
        ${searchQuery ? `<a class="btn secondary" href="/admin/panel/users">Clear</a>` : ''}
      </div>

<div class="table-wrap">
      <table>
        <tr><th>Email</th><th>Display Name</th><th>Admin?</th><th>Active?</th><th>Created</th><th>Actions</th></tr>
        ${rowsHtml || '<tr><td colspan="6" style="text-align:center;padding:20px" class="muted">No users match your search.</td></tr>'}
      </table>
</div>

      <h2>+ Create New User</h2>
      <form method="POST" action="/admin/panel/users/create" style="max-width:600px">
        <div class="grid2">
          <p><label for="create-email">Email</label><input type="email" id="create-email" name="email" required autocomplete="email"></p>
          <p><label for="create-display">Display Name (optional)</label><input type="text" id="create-display" name="displayName"></p>
        </div>
        <p><label for="create-password">Password (min 6 chars)</label><input type="password" id="create-password" name="password" required minlength="6" autocomplete="new-password"></p>
        <p><label><input type="checkbox" name="isAdmin" value="1" style="width:auto"> Grant admin privileges</label></p>
        <button type="submit">Create User</button>
      </form>

      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel">← Back to Admin Panel</a></p>
    `, req);

    return reply.type('text/html').send(html);
  });

  // ===================================================================
  // POST /admin/panel/users/create — Create new user
  // ===================================================================
  app.post('/admin/panel/users/create', async (req: FastifyRequest, reply: FastifyReply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const body = req.body as Record<string, string | undefined>;
    const email = String(body?.email || '').trim();
    const password = String(body?.password || '');
    const displayName = String(body?.displayName || '').trim() || undefined;
    const isAdminFlag = body?.isAdmin === '1' || body?.isAdmin === 'on' || body?.isAdmin === 'true';

    if (!email || !password) {
      redirectWithFlash(reply, '/admin/panel/users', 'err', 'Email and password are required.');
      return;
    }
    if (password.length < 6) {
      redirectWithFlash(reply, '/admin/panel/users', 'err', 'Password must be at least 6 characters.');
      return;
    }

    try {
      await createUserAdmin(email, password, displayName, isAdminFlag);
      redirectWithFlash(reply, '/admin/panel/users', 'ok', `User ${email} created successfully.`);
    } catch (e: any) {
      redirectWithFlash(reply, '/admin/panel/users', 'err', 'Failed to create user. Check server logs for details.');
    }
  });

  // ===================================================================
  // POST /admin/panel/users/:id/toggle-admin — Toggle admin flag
  // ===================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/users/:id/toggle-admin', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const userId = getUserId(req);

    // Prevent self-demotion — an admin should not be able to remove their
    // own admin flag and lock themselves out of the panel.
    if (req.params.id === userId) {
      redirectWithFlash(reply, '/admin/panel/users', 'err', 'You cannot remove your own admin privileges. Ask another admin.');
      return;
    }

    const user = await getUserById(req.params.id);
    if (!user) {
      redirectWithFlash(reply, '/admin/panel/users', 'err', 'User not found.');
      return;
    }

    const currentAdmin = await isAdmin(req.params.id);
    const newAdmin = !currentAdmin;
    await setUserAdmin(req.params.id, newAdmin);
    redirectWithFlash(reply, '/admin/panel/users', 'ok', `${user.email} admin privileges ${newAdmin ? 'granted' : 'revoked'}.`);
  });

  // ===================================================================
  // POST /admin/panel/users/:id/toggle-disabled — Enable/disable user
  // ===================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/users/:id/toggle-disabled', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const userId = getUserId(req);

    // Prevent self-disabling
    if (req.params.id === userId) {
      redirectWithFlash(reply, '/admin/panel/users', 'err', 'You cannot disable your own account from the admin panel.');
      return;
    }

    const user = await getUserById(req.params.id);
    if (!user) {
      redirectWithFlash(reply, '/admin/panel/users', 'err', 'User not found.');
      return;
    }

    // Check current disabled state from the full list (getUserById doesn't return disabled)
    const allUsers = await listAllUsers();
    const fullUser = allUsers.find((u: any) => u.id === req.params.id);
    const isDisabled = fullUser ? fullUser.disabled === 1 : false;

    await setUserDisabled(req.params.id, !isDisabled);
    redirectWithFlash(reply, '/admin/panel/users', 'ok', `${user.email} ${isDisabled ? 'enabled' : 'disabled'} successfully.`);
  });

  // ===================================================================
  // POST /admin/panel/users/:id/reset-password — Reset user password
  // ===================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/users/:id/reset-password', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const body = req.body as Record<string, string | undefined>;
    const newPassword = String(body?.newPassword || '');

    if (!newPassword || newPassword.length < 6) {
      redirectWithFlash(reply, '/admin/panel/users', 'err', 'New password must be at least 6 characters.');
      return;
    }

    const user = await getUserById(req.params.id);
    if (!user) {
      redirectWithFlash(reply, '/admin/panel/users', 'err', 'User not found.');
      return;
    }

    const hash = await bcrypt.hash(newPassword, 10);
    await resetUserPassword(req.params.id, hash);
    redirectWithFlash(reply, '/admin/panel/users', 'ok', `Password reset for ${user.email}.`);
  });

  // ===================================================================
  // POST /admin/panel/users/:id/update — Update user email/display name
  // ===================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/users/:id/update', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const body = req.body as Record<string, string | undefined>;
    const email = String(body?.email || '').trim();
    const displayName = String(body?.displayName || '').trim();

    if (!email) {
      redirectWithFlash(reply, `/admin/panel/users/${encodeURIComponent(req.params.id)}`, 'err', 'Email cannot be empty.');
      return;
    }

    const user = await getUserById(req.params.id);
    if (!user) {
      redirectWithFlash(reply, '/admin/panel/users', 'err', 'User not found.');
      return;
    }

    try {
      await updateUserEmail(req.params.id, email);
    } catch (e: any) {
      redirectWithFlash(reply, `/admin/panel/users/${encodeURIComponent(req.params.id)}`, 'err', 'Failed to update email. Check server logs for details.');
      return;
    }

    await updateUserDisplayName(req.params.id, displayName);
    redirectWithFlash(reply, `/admin/panel/users/${encodeURIComponent(req.params.id)}`, 'ok', 'User updated successfully.');
  });

  // ===================================================================
  // POST /admin/panel/users/:id/delete — Delete user permanently
  // ===================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/users/:id/delete', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const userId = getUserId(req);

    // Prevent self-deletion
    if (req.params.id === userId) {
      redirectWithFlash(reply, '/admin/panel/users', 'err', 'You cannot delete your own account from the admin panel. Ask another admin.');
      return;
    }

    const body = req.body as Record<string, string | undefined>;
    const confirmEmail = String(body?.confirm || '').trim();

    const user = await getUserById(req.params.id);
    if (!user) {
      redirectWithFlash(reply, '/admin/panel/users', 'err', 'User not found.');
      return;
    }

    // Require confirmation: the submitted email must match the user's email
    if (confirmEmail.toLowerCase() !== user.email.toLowerCase()) {
      redirectWithFlash(reply, '/admin/panel/users', 'err', `Confirmation failed: email "${confirmEmail}" does not match "${user.email}".`);
      return;
    }

    await deleteUserAdmin(req.params.id);
    redirectWithFlash(reply, '/admin/panel/users', 'ok', `User ${user.email} deleted permanently.`);
  });

  // ===================================================================
  // GET /admin/panel/users/:id — User detail page
  // ===================================================================
  app.get<{ Params: { id: string } }>('/admin/panel/users/:id', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const currentUserId = getUserId(req);

    const user = await getUserById(req.params.id);
    if (!user) {
      const html = await adminShell('Not Found', flashMessage('err', 'User not found.') + '<p><a class="btn" href="/admin/panel/users">Back</a></p>', req);
      return reply.code(404).type('text/html').send(html);
    }

    // E5-CB-4-11: Use targeted query instead of loading all 1000 users
    // just to get is_admin/disabled flags for a single user.
    const { rows: allUsersArr } = await pool.query('SELECT id, is_admin, disabled FROM users WHERE id = $1', [req.params.id]);
    const fullUser = allUsersArr[0];

    // Get user's minds
    const minds = await listMindsForUser(req.params.id);

    // Get recent activity (last 20 memories across all minds)
    let recentMemories: any[] = [];
    try {
      const { rows } = await pool.query(`
        SELECT m.content, m.category, m.priority, m.source, m.created_at, mi.name as mind_name
        FROM memories m
        JOIN minds mi ON m.mind_id = mi.id
        WHERE mi.user_id = $1
        ORDER BY m.created_at DESC
        LIMIT 20
      `, [req.params.id]);
      recentMemories = rows;
    } catch {
      // Graceful degradation if query fails
    }

    const flashHtml = renderFlash(req);
    const isSelf = req.params.id === currentUserId;
    const isUserAdmin = fullUser ? fullUser.is_admin === 1 : false;
    const isUserDisabled = fullUser ? fullUser.disabled === 1 : false;

    const statusBadge = isUserDisabled
      ? '<span class="badge" style="background:#4a1a1a;color:var(--err)">DISABLED</span>'
      : '<span class="badge" style="background:#1a3a26;color:var(--acc2)">active</span>';
    const adminBadge = isUserAdmin
      ? '<span class="badge" style="background:#4a3a1a;color:var(--warn)">👑 admin</span>'
      : '<span class="muted">no</span>';

    const mindsHtml = minds.length === 0
      ? '<p class="muted">No minds.</p>'
      : `<div class="table-wrap"><table>
          <tr><th>Name</th><th>Memories</th><th>Created</th><th>Last Access</th></tr>
          ${minds.map((m: any) => `
            <tr>
              <td><strong>${escapeHtml(m.name)}</strong>${m.description ? `<br><span class="muted" style="font-size:0.85em">${escapeHtml(m.description)}</span>` : ''}</td>
              <td>${m.memory_count ?? 0}</td>
              <td class="muted">${formatDate(m.created_at)}</td>
              <td class="muted">${formatDate(m.last_access)}</td>
            </tr>
          `).join('')}
        </table></div>`;

    const recentHtml = recentMemories.length === 0
      ? '<p class="muted">No recent activity.</p>'
      : recentMemories.map((m: any) => `
          <div class="card" style="margin-bottom:6px">
            <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;margin-bottom:4px">
              <span class="badge cat">${escapeHtml(m.category)}</span>
              <span class="badge ${escapeHtml(m.priority)}">${escapeHtml(m.priority)}</span>
              <span class="badge cat">${escapeHtml(m.source || 'agent')}</span>
              <span class="muted" style="font-size:0.8em">in ${escapeHtml(m.mind_name)}</span>
            </div>
            <pre style="margin:4px 0;font-size:0.85em;white-space:pre-wrap">${escapeHtml(m.content)}</pre>
          </div>
        `).join('');

    const html = await adminShell(`User: ${user.email}`, `
      ${flashHtml}
      <h1>👤 ${escapeHtml(user.display_name || user.email)}</h1>
      ${isSelf ? '<p class="muted" style="font-size:0.85em">(this is your account)</p>' : ''}

      <div class="card">
<div class="table-wrap">
        <table>
          <tr><th style="width:140px">User ID</th><td><code>${escapeHtml(user.id)}</code></td></tr>
          <tr><th>Email</th><td>${escapeHtml(user.email)}</td></tr>
          <tr><th>Display Name</th><td>${escapeHtml(user.display_name || '—')}</td></tr>
          <tr><th>Admin</th><td>${adminBadge}</td></tr>
          <tr><th>Status</th><td>${statusBadge}</td></tr>
          <tr><th>Created</th><td class="muted">${formatDate(user.created_at)}</td></tr>
          ${fullUser ? `
            <tr><th>Minds</th><td>${fullUser.mind_count ?? 0}</td></tr>
            <tr><th>Memories</th><td>${fullUser.memory_count ?? 0}</td></tr>
          ` : ''}
        </table>
</div>
      </div>

      <h2>⚡ Quick Actions</h2>
      <div class="card">
        <p>
          ${isUserDisabled ? '<span class="btn secondary" style="opacity:0.5;cursor:not-allowed;min-height:44px;display:inline-flex;align-items:center" title="Cannot impersonate a disabled user">🕵️ Impersonate (disabled)</span>' : '<a class="btn secondary" href="/admin/panel/impersonate/' + encodeURIComponent(user.id) + '" title="Impersonate this user">🕵️ Impersonate</a>'}
          <form method="POST" action="/admin/panel/users/${encodeURIComponent(user.id)}/toggle-admin" style="display:inline">
            <button type="submit" class="btn secondary">${isUserAdmin ? '👤 Revoke Admin' : '👑 Grant Admin'}</button>
          </form>
          <form method="POST" action="/admin/panel/users/${encodeURIComponent(user.id)}/toggle-disabled" style="display:inline">
            <button type="submit" class="btn secondary">${isUserDisabled ? '✅ Enable' : '🚫 Disable'}</button>
          </form>
        </p>
      </div>

      <h2>✏️ Edit User</h2>
      <form method="POST" action="/admin/panel/users/${encodeURIComponent(user.id)}/update" style="max-width:600px">
        <div class="grid2">
          <p><label for="edit-email">Email</label><input type="email" id="edit-email" name="email" value="${escapeHtml(user.email)}" required></p>
          <p><label for="edit-display">Display Name</label><input type="text" id="edit-display" name="displayName" value="${escapeHtml(user.display_name || '')}"></p>
        </div>
        <button type="submit">Update User</button>
      </form>

      <h2>🔑 Reset Password</h2>
      <form method="POST" action="/admin/panel/users/${encodeURIComponent(user.id)}/reset-password" style="max-width:600px">
        <p><label for="reset-password">New Password (min 6 chars)</label><input type="password" id="reset-password" name="newPassword" required minlength="6" autocomplete="new-password"></p>
        <button type="submit">Reset Password</button>
      </form>

      ${!isSelf ? `
        <h2 style="color:var(--err)">🗑️ Danger Zone</h2>
        <div class="card err">
          <p><strong>Permanently delete this user and ALL their data.</strong> This action cannot be undone.</p>
          <form method="POST" action="/admin/panel/users/${encodeURIComponent(user.id)}/delete" onsubmit="return confirm('Are you ABSOLUTELY SURE? Type the user email to confirm.')">
            <p><label for="delete-confirm">Type <code>${escapeHtml(user.email)}</code> to confirm:</label><input type="text" id="delete-confirm" name="confirm" required placeholder="${escapeHtml(user.email)}"></p>
            <button type="submit" class="danger">Delete User Permanently</button>
          </form>
        </div>
      ` : ''}

      <h2>🧠 Minds (${minds.length})</h2>
      ${mindsHtml}

      <h2>📋 Recent Activity</h2>
      ${recentHtml}

      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel/users">← Back to User List</a></p>
    `, req);

    return reply.type('text/html').send(html);
  });

}
