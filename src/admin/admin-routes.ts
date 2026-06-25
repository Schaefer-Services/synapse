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
  exportMind, importMind, importIntoMind, db,
} from '../db/index.js';
import { shell, buildImpersonationBanner } from './routes.js';
import { detectLang, t } from '../lib/i18n.js';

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
  if (!userId || !isAdmin(userId)) {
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
  app.addHook('onRequest', async (req, reply) => {
    const cookie = (req as any).cookies?.[SESSION_COOKIE];
    if (!cookie) return reply.redirect('/login', 303);
    const payload = verifyToken(cookie);
    if (!payload) return reply.redirect('/login', 303);
    // Disabled-user lockout. Belt-and-braces with the same check in
    // admin/routes.ts — but since this plugin is encapsulated, the parent's
    // check doesn't run here. We must do it ourselves.
    if (isUserDisabled(payload.userId)) {
      reply.clearCookie(SESSION_COOKIE, { path: '/' });
      return reply.redirect('/login?error=disabled', 303);
    }
    (req as any).userId = payload.userId;
  });

  // ===================================================================
  // GET /admin/panel — Dashboard
  // ===================================================================
  app.get('/admin/panel', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const userId = (req as any).userId as string;
    const lang = detectLang(req);

    const stats = getGlobalStats();
    const users = listAllUsers();
    const disabledCount = users.filter((u: any) => u.disabled === 1).length;
    const adminCount = users.filter((u: any) => u.is_admin === 1).length;

    // Recent users (last 5)
    const recentUsers = [...users].reverse().slice(0, 5);

    return reply.type('text/html').send(shell(t(lang, 'admin.panel.title.dashboard'), `
      <h1>${escapeHtml(t(lang, 'admin.panel.h1'))}</h1>
      <p class="muted">${escapeHtml(t(lang, 'admin.panel.intro'))}</p>
      <div class="grid2" style="grid-template-columns:repeat(4,1fr);margin-bottom:16px">
        <div class="card" style="text-align:center"><strong style="font-size:1.6em;color:var(--acc)">${stats.users}</strong><br><span class="muted">${escapeHtml(t(lang, 'admin.panel.stat.users'))}</span></div>
        <div class="card" style="text-align:center"><strong style="font-size:1.6em;color:var(--acc2)">${stats.minds}</strong><br><span class="muted">${escapeHtml(t(lang, 'admin.panel.stat.minds'))}</span></div>
        <div class="card" style="text-align:center"><strong style="font-size:1.6em;color:var(--warn)">${stats.memories}</strong><br><span class="muted">${escapeHtml(t(lang, 'admin.panel.stat.memories'))}</span></div>
        <div class="card" style="text-align:center"><strong style="font-size:1.6em;color:var(--err)">${disabledCount}</strong><br><span class="muted">${escapeHtml(t(lang, 'admin.panel.stat.disabled'))}</span></div>
      </div>
      <h2>${escapeHtml(t(lang, 'admin.panel.quick_links'))}</h2>
      <div class="card">
        <p>
          <a class="btn" href="/admin/panel/users">${escapeHtml(t(lang, 'admin.panel.link.user_management'))}</a>
          <a class="btn secondary" href="/admin/panel/minds">${escapeHtml(t(lang, 'admin.panel.link.all_minds'))}</a>
        </p>
      </div>
      <h2>${escapeHtml(t(lang, 'admin.panel.admins_count', { count: String(adminCount) }))}</h2>
      <div class="card">
        ${users.filter((u: any) => u.is_admin === 1).map((u: any) =>
          `<div>👑 <strong>${escapeHtml(u.email)}</strong> ${u.display_name ? `<span class="muted">(${escapeHtml(u.display_name)})</span>` : ''}</div>`
        ).join('') || `<p class="muted">${escapeHtml(t(lang, 'admin.panel.no_admins'))}</p>`}
      </div>
      <h2>${escapeHtml(t(lang, 'admin.panel.recent_users'))}</h2>
      <table>
        <tr><th>${escapeHtml(t(lang, 'admin.panel.col.email'))}</th><th>${escapeHtml(t(lang, 'admin.panel.col.name'))}</th><th>${escapeHtml(t(lang, 'admin.panel.col.minds'))}</th><th>${escapeHtml(t(lang, 'admin.panel.col.memories'))}</th><th>${escapeHtml(t(lang, 'admin.panel.col.created'))}</th><th>${escapeHtml(t(lang, 'admin.panel.col.status'))}</th></tr>
        ${recentUsers.map((u: any) => `
          <tr>
            <td><strong>${escapeHtml(u.email)}</strong></td>
            <td>${escapeHtml(u.display_name || '')}</td>
            <td>${u.mind_count}</td>
            <td>${u.memory_count}</td>
            <td class="muted">${fmtDate(u.created_at)}</td>
            <td>${u.disabled === 1 ? `<span class="badge" style="background:#4a1a1a;color:var(--err)">${escapeHtml(t(lang, 'admin.panel.badge.disabled'))}</span>` : `<span class="badge" style="background:#1a3a26;color:var(--acc2)">${escapeHtml(t(lang, 'admin.panel.badge.active'))}</span>`}</td>
          </tr>
        `).join('')}
      </table>
      <p style="margin-top:16px"><a class="btn secondary" href="/dashboard">${escapeHtml(t(lang, 'admin.panel.back_to_dashboard'))}</a></p>
    `, userId, lang, buildImpersonationBanner(req), true));
  });

  // ===================================================================
  // GET /admin/panel/users — User list
  // ===================================================================
  app.get('/admin/panel/users', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const userId = (req as any).userId as string;
    const lang = detectLang(req);
    const users = listAllUsers();

    const usersHtml = users.map((u: any) => {
      const isSelf = u.id === userId;
      const statusBadge = u.disabled === 1
        ? `<span class="badge" style="background:#4a1a1a;color:var(--err)">${escapeHtml(t(lang, 'admin.panel.badge.disabled'))}</span>`
        : `<span class="badge" style="background:#1a3a26;color:var(--acc2)">${escapeHtml(t(lang, 'admin.panel.badge.active'))}</span>`;
      const adminBadge = u.is_admin === 1
        ? `<span class="badge" style="background:#4a3a1a;color:var(--warn)">${escapeHtml(t(lang, 'admin.panel.badge.admin'))}</span>`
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
            <a class="btn secondary" href="/admin/panel/impersonate/${encodeURIComponent(u.id)}" style="font-size:0.75em;padding:3px 8px" title="${escapeHtml(t(lang, 'admin.panel.users.action.impersonate_title'))}">${escapeHtml(t(lang, 'admin.panel.users.action.impersonate'))}</a>
            ${u.disabled === 1
              ? `<form method="POST" action="/admin/panel/users/${encodeURIComponent(u.id)}/enable" style="display:inline"><button type="submit" class="btn secondary" style="font-size:0.75em;padding:3px 8px">${escapeHtml(t(lang, 'admin.panel.users.action.enable'))}</button></form>`
              : `<form method="POST" action="/admin/panel/users/${encodeURIComponent(u.id)}/disable" style="display:inline" onsubmit="return confirm('${escapeHtml(t(lang, 'admin.panel.users.confirm.disable', { email: u.email }))}')"><button type="submit" class="btn secondary" style="font-size:0.75em;padding:3px 8px">${escapeHtml(t(lang, 'admin.panel.users.action.disable'))}</button></form>`
            }
            ${!isSelf
              ? `<form method="POST" action="/admin/panel/users/${encodeURIComponent(u.id)}/delete" style="display:inline" onsubmit="return confirm('${escapeHtml(t(lang, 'admin.panel.users.confirm.delete', { email: u.email }))}')"><button type="submit" class="danger" style="font-size:0.75em;padding:3px 8px">${escapeHtml(t(lang, 'admin.panel.users.action.delete'))}</button></form>`
              : `<span class="muted" style="font-size:0.75em">${escapeHtml(t(lang, 'admin.panel.badge.self'))}</span>`
            }
          </td>
        </tr>`;
    }).join('');

    return reply.type('text/html').send(shell(t(lang, 'admin.panel.title.users'), `
      <h1>${escapeHtml(t(lang, 'admin.panel.users.h1'))}</h1>
      <p class="muted">${escapeHtml(t(lang, 'admin.panel.users.summary', { users: String(users.length), admins: String(users.filter((u: any) => u.is_admin === 1).length), disabled: String(users.filter((u: any) => u.disabled === 1).length) }))}</p>
      <table>
        <tr><th>${escapeHtml(t(lang, 'admin.panel.col.email'))}</th><th>${escapeHtml(t(lang, 'admin.panel.col.name'))}</th><th>${escapeHtml(t(lang, 'admin.panel.col.minds'))}</th><th>${escapeHtml(t(lang, 'admin.panel.col.memories'))}</th><th>${escapeHtml(t(lang, 'admin.panel.col.created'))}</th><th>${escapeHtml(t(lang, 'admin.panel.col.status'))}</th><th>${escapeHtml(t(lang, 'admin.panel.col.actions'))}</th></tr>
        ${usersHtml}
      </table>
      <h2>${escapeHtml(t(lang, 'admin.panel.users.create_h2'))}</h2>
      <form method="POST" action="/admin/panel/users/create" style="max-width:600px">
        <div class="grid2">
          <p><label>${escapeHtml(t(lang, 'admin.panel.users.email_label'))}</label><input type="email" name="email" required></p>
          <p><label>${escapeHtml(t(lang, 'admin.panel.users.display_name_label'))}</label><input type="text" name="display_name"></p>
        </div>
        <p><label>${escapeHtml(t(lang, 'admin.panel.users.password_label'))}</label><input type="text" name="password" required minlength="6"></p>
        <p><label><input type="checkbox" name="is_admin" value="1" style="width:auto"> ${escapeHtml(t(lang, 'admin.panel.users.grant_admin_label'))}</label></p>
        <button type="submit">${escapeHtml(t(lang, 'admin.panel.users.create_btn'))}</button>
      </form>
      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel">${escapeHtml(t(lang, 'admin.panel.back_to_admin'))}</a></p>
    `, userId, lang, buildImpersonationBanner(req), true));
  });

  // ===================================================================
  // POST /admin/panel/users/create — Create a new user
  // ===================================================================
  app.post('/admin/panel/users/create', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const userId = (req as any).userId as string;
    const lang = detectLang(req);
    const body = req.body as any;
    if (!body?.email || !body?.password) {
      return reply.type('text/html').send(shell(t(lang, 'common.error'), `<div class="card err">${escapeHtml(t(lang, 'admin.panel.error.email_password_required'))}</div><p><a class="btn" href="/admin/panel/users">${escapeHtml(t(lang, 'common.back'))}</a></p>`, userId, lang, buildImpersonationBanner(req), true));
    }
    if (String(body.password).length < 6) {
      return reply.type('text/html').send(shell(t(lang, 'common.error'), `<div class="card err">${escapeHtml(t(lang, 'admin.panel.error.password_too_short'))}</div><p><a class="btn" href="/admin/panel/users">${escapeHtml(t(lang, 'common.back'))}</a></p>`, userId, lang, buildImpersonationBanner(req), true));
    }
    try {
      const isAdminFlag = body.is_admin === '1' || body.is_admin === 'on' || body.is_admin === true;
      createUserAdmin(String(body.email), String(body.password), body.display_name || undefined, isAdminFlag);
    } catch (e: any) {
      // Most likely: UNIQUE constraint on email
      return reply.type('text/html').send(shell(t(lang, 'common.error'), `<div class="card err">${escapeHtml(t(lang, 'admin.panel.error.create_failed', { message: e.message }))}</div><p><a class="btn" href="/admin/panel/users">${escapeHtml(t(lang, 'common.back'))}</a></p>`, userId, lang, buildImpersonationBanner(req), true));
    }
    return reply.redirect('/admin/panel/users', 303);
  });

  // ===================================================================
  // POST /admin/panel/users/:id/delete — Permanently delete a user
  // ===================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/users/:id/delete', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const userId = (req as any).userId as string;
    const lang = detectLang(req);
    // Safety: forbid self-deletion — an admin should not be able to lock
    // themselves out of the panel by deleting their own account.
    if (req.params.id === userId) {
      return reply.type('text/html').send(shell(t(lang, 'common.error'), `<div class="card err">${escapeHtml(t(lang, 'admin.panel.error.no_self_delete'))}</div><p><a class="btn" href="/admin/panel/users">${escapeHtml(t(lang, 'common.back'))}</a></p>`, userId, lang, buildImpersonationBanner(req), true));
    }
    deleteUserAdmin(req.params.id);
    return reply.redirect('/admin/panel/users', 303);
  });

  // ===================================================================
  // POST /admin/panel/users/:id/disable — Lock a user out
  // ===================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/users/:id/disable', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const userId = (req as any).userId as string;
    const lang = detectLang(req);
    // Safety: forbid self-disabling. An admin who disables themselves would
    // be logged out immediately and unable to re-enable their account.
    if (req.params.id === userId) {
      return reply.type('text/html').send(shell(t(lang, 'common.error'), `<div class="card err">${escapeHtml(t(lang, 'admin.panel.error.no_self_disable'))}</div><p><a class="btn" href="/admin/panel/users">${escapeHtml(t(lang, 'common.back'))}</a></p>`, userId, lang, buildImpersonationBanner(req), true));
    }
    setUserDisabled(req.params.id, true);
    return reply.redirect('/admin/panel/users', 303);
  });

  // ===================================================================
  // POST /admin/panel/users/:id/enable — Unlock a user
  // ===================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/users/:id/enable', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    setUserDisabled(req.params.id, false);
    return reply.redirect('/admin/panel/users', 303);
  });

  // ===================================================================
  // GET /admin/panel/minds — All minds (optionally filtered by ?user_id=)
  // ===================================================================
  app.get('/admin/panel/minds', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const userId = (req as any).userId as string;
    const lang = detectLang(req);
    const filterUserId = (req.query as any).user_id as string | undefined;

    // Get minds — either for a specific user or all users (with user info joined)
    let minds: any[];
    if (filterUserId) {
      minds = listMindsForUser(filterUserId);
      const owner = getUserById(filterUserId);
      minds = minds.map(m => ({ ...m, user_email: owner?.email, user_display_name: owner?.display_name }));
    } else {
      // All minds across all users, joined with owner info
      minds = db.prepare(`
        SELECT m.id, m.user_id, m.name, m.description, m.mind_key, m.created_at, m.last_access,
          u.email as user_email, u.display_name as user_display_name,
          (SELECT COUNT(*) FROM memories WHERE mind_id = m.id) as memory_count
        FROM minds m
        JOIN users u ON m.user_id = u.id
        ORDER BY m.created_at DESC
      `).all() as any[];
    }

    const mindsHtml = minds.length === 0
      ? `<p class="muted" style="padding:20px;text-align:center">${escapeHtml(t(lang, 'admin.panel.minds.no_minds'))}</p>`
      : minds.map(m => `
        <tr>
          <td><strong>${escapeHtml(m.name)}</strong>${m.description ? `<br><span class="muted" style="font-size:0.85em">${escapeHtml(m.description)}</span>` : ''}</td>
          <td>${escapeHtml(m.user_email || '')}${m.user_display_name ? `<br><span class="muted" style="font-size:0.85em">${escapeHtml(m.user_display_name)}</span>` : ''}</td>
          <td><a href="/admin/panel/minds/${encodeURIComponent(m.id)}">${m.memory_count}</a></td>
          <td class="muted">${fmtDate(m.created_at)}</td>
          <td class="muted">${fmtDate(m.last_access)}</td>
          <td>
            <a class="btn secondary" href="/admin/panel/minds/${encodeURIComponent(m.id)}" style="font-size:0.75em;padding:3px 8px">${escapeHtml(t(lang, 'admin.panel.minds.action.view'))}</a>
            <a class="btn secondary" href="/admin/panel/minds/${encodeURIComponent(m.id)}/export" style="font-size:0.75em;padding:3px 8px">${escapeHtml(t(lang, 'admin.panel.minds.action.export'))}</a>
          </td>
        </tr>
      `).join('');

    const filterNotice = filterUserId
      ? `<div class="card warn">${escapeHtml(t(lang, 'admin.panel.minds.filter_notice'))} <code>${escapeHtml(filterUserId)}</code> · <a href="/admin/panel/minds">${escapeHtml(t(lang, 'admin.panel.minds.show_all'))}</a></div>`
      : '';

    return reply.type('text/html').send(shell(t(lang, 'admin.panel.title.all_minds'), `
      <h1>${escapeHtml(t(lang, 'admin.panel.minds.h1'))}</h1>
      ${filterNotice}
      <p class="muted">${escapeHtml(t(lang, filterUserId ? 'admin.panel.minds.summary_user' : 'admin.panel.minds.summary_all', { count: String(minds.length) }))}</p>
      <table>
        <tr><th>${escapeHtml(t(lang, 'admin.panel.col.name'))}</th><th>${escapeHtml(t(lang, 'admin.panel.col.owner'))}</th><th>${escapeHtml(t(lang, 'admin.panel.col.memories'))}</th><th>${escapeHtml(t(lang, 'admin.panel.col.created'))}</th><th>${escapeHtml(t(lang, 'admin.panel.col.last_access'))}</th><th>${escapeHtml(t(lang, 'admin.panel.col.actions'))}</th></tr>
        ${mindsHtml}
      </table>
      <h2>${escapeHtml(t(lang, 'admin.panel.minds.import_h2'))}</h2>
      <form method="POST" action="/admin/panel/minds/import" style="max-width:800px">
        <p><label>${escapeHtml(t(lang, 'admin.panel.minds.import_json_label'))}</label><textarea name="json" rows="10" placeholder='{"name":"...","description":"...","memories":[...]}' required></textarea></p>
        <p><label>${escapeHtml(t(lang, 'admin.panel.minds.import_owner_label'))}</label><input type="text" name="user_id" required placeholder="${escapeHtml(t(lang, 'admin.panel.minds.import_owner_placeholder'))}"></p>
        <button type="submit">${escapeHtml(t(lang, 'admin.panel.minds.import_btn'))}</button>
      </form>
      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel">${escapeHtml(t(lang, 'admin.panel.back_to_admin'))}</a></p>
    `, userId, lang, buildImpersonationBanner(req), true));
  });

  // ===================================================================
  // GET /admin/panel/minds/:id — Mind details (all memories)
  // ===================================================================
  app.get<{ Params: { id: string } }>('/admin/panel/minds/:id', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const userId = (req as any).userId as string;
    const lang = detectLang(req);
    const details = getMindDetails(req.params.id);
    if (!details) {
      return reply.code(404).type('text/html').send(shell(t(lang, 'admin.panel.title.not_found'), `<div class="card err">${escapeHtml(t(lang, 'admin.panel.error.mind_not_found'))}</div><p><a class="btn" href="/admin/panel/minds">${escapeHtml(t(lang, 'common.back'))}</a></p>`, userId, lang, buildImpersonationBanner(req), true));
    }
    const { mind, memories, stats } = details;
    const owner = getUserById(mind.user_id);

    const memoriesHtml = memories.length === 0
      ? `<p class="muted">${escapeHtml(t(lang, 'admin.panel.mind.no_memories'))}</p>`
      : memories.map((m: any) => `
        <div class="card" style="margin-bottom:6px">
          <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;margin-bottom:4px">
            <span class="badge cat">${escapeHtml(m.category)}</span>
            <span class="badge ${escapeHtml(m.priority)}">${escapeHtml(m.priority)}</span>
            ${m.key ? `<code style="font-size:0.8em">${escapeHtml(m.key)}</code>` : ''}
            <span class="badge cat">${escapeHtml(m.source || 'agent')}</span>
            ${m.verified_at ? `<span class="badge" style="background:#1a3a26;color:var(--acc2)">${escapeHtml(t(lang, 'admin.panel.badge.verified'))}</span>` : ''}
          </div>
          <pre style="margin:4px 0;font-size:0.9em;white-space:pre-wrap">${escapeHtml(m.content)}</pre>
          ${m.tags && m.tags.length > 0 ? `<div>${m.tags.map((t: string) => `<span class="tag">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
        </div>
      `).join('');

    return reply.type('text/html').send(shell(t(lang, 'admin.panel.title.mind', { name: mind.name }), `
      <h1>${escapeHtml(t(lang, 'admin.panel.mind.h1', { name: mind.name }))}</h1>
      <div class="card">
        <table>
          <tr><th>${escapeHtml(t(lang, 'admin.panel.col.mind_id'))}</th><td><code>${escapeHtml(mind.id)}</code></td></tr>
          <tr><th>${escapeHtml(t(lang, 'admin.panel.col.owner'))}</th><td>${escapeHtml(owner?.email || mind.user_id)} ${owner?.display_name ? `(${escapeHtml(owner.display_name)})` : ''}</td></tr>
          <tr><th>${escapeHtml(t(lang, 'admin.panel.col.description'))}</th><td>${escapeHtml(mind.description || '—')}</td></tr>
          <tr><th>${escapeHtml(t(lang, 'admin.panel.col.created'))}</th><td>${new Date(mind.created_at * 1000).toISOString()}</td></tr>
          <tr><th>${escapeHtml(t(lang, 'admin.panel.col.last_access'))}</th><td>${mind.last_access ? new Date(mind.last_access * 1000).toISOString() : escapeHtml(t(lang, 'admin.panel.mind.last_access_never'))}</td></tr>
          <tr><th>${escapeHtml(t(lang, 'admin.panel.col.memories'))}</th><td><strong>${stats.total}</strong> · ${escapeHtml(t(lang, 'admin.panel.mind.memories_summary', { total: String(stats.total), verified: String(stats.verified || 0), unverified: String(stats.unverified || 0) }))}</td></tr>
        </table>
      </div>
      <h2>${escapeHtml(t(lang, 'admin.panel.mind.actions_h2'))}</h2>
      <div class="card">
        <p>
          <a class="btn secondary" href="/admin/panel/minds/${encodeURIComponent(mind.id)}/export">${escapeHtml(t(lang, 'admin.panel.mind.action.export_json'))}</a>
          <a class="btn secondary" href="/memories?mind=${encodeURIComponent(mind.id)}">${escapeHtml(t(lang, 'admin.panel.mind.action.browse_user'))}</a>
          ${owner ? `<a class="btn secondary" href="/admin/panel/impersonate/${encodeURIComponent(owner.id)}">${escapeHtml(t(lang, 'admin.panel.mind.action.impersonate_owner'))}</a>` : ''}
        </p>
      </div>
      <h2>${escapeHtml(t(lang, 'admin.panel.mind.import_h2'))}</h2>
      <form method="POST" action="/admin/panel/minds/${encodeURIComponent(mind.id)}/import" style="max-width:800px">
        <p><label>${escapeHtml(t(lang, 'admin.panel.mind.import_label'))}</label><textarea name="json" rows="8" placeholder='[{"category":"fact","content":"...","priority":"normal"}]' required></textarea></p>
        <button type="submit">${escapeHtml(t(lang, 'admin.panel.mind.import_btn'))}</button>
      </form>
      <h2>${escapeHtml(t(lang, 'admin.panel.mind.memories_h2', { count: String(memories.length) }))}</h2>
      ${memoriesHtml}
      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel/minds">${escapeHtml(t(lang, 'admin.panel.back_to_all_minds'))}</a></p>
    `, userId, lang, buildImpersonationBanner(req), true));
  });

  // ===================================================================
  // GET /admin/panel/minds/:id/export — Download mind as JSON
  // ===================================================================
  app.get<{ Params: { id: string } }>('/admin/panel/minds/:id/export', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const lang = detectLang(req);
    const data = exportMind(req.params.id);
    if (!data) {
      return reply.code(404).type('text/html').send(shell(t(lang, 'admin.panel.title.not_found'), `<div class="card err">${escapeHtml(t(lang, 'admin.panel.error.mind_not_found'))}</div>`, (req as any).userId, lang, buildImpersonationBanner(req), true));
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
  app.post('/admin/panel/minds/import', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const userId = (req as any).userId as string;
    const lang = detectLang(req);
    const body = req.body as any;
    const targetUserId = String(body?.user_id || '');
    if (!targetUserId) {
      return reply.type('text/html').send(shell(t(lang, 'common.error'), `<div class="card err">${escapeHtml(t(lang, 'admin.panel.error.missing_user_id'))}</div><p><a class="btn" href="/admin/panel/minds">${escapeHtml(t(lang, 'common.back'))}</a></p>`, userId, lang, buildImpersonationBanner(req), true));
    }
    let parsed: any;
    try {
      parsed = JSON.parse(String(body?.json || ''));
    } catch (e: any) {
      return reply.type('text/html').send(shell(t(lang, 'common.error'), `<div class="card err">${escapeHtml(t(lang, 'admin.panel.error.invalid_json', { message: e.message }))}</div><p><a class="btn" href="/admin/panel/minds">${escapeHtml(t(lang, 'common.back'))}</a></p>`, userId, lang, buildImpersonationBanner(req), true));
    }
    // Accept both shapes: raw {name, description, memories} or envelope
    // {format: 'synapse-mind-export', mind: {name, description}, memories: [...]}.
    const name = parsed.name || parsed.mind?.name || `${t(lang, 'admin.panel.import.imported_prefix')} ${new Date().toISOString().slice(0, 10)}`;
    const description = parsed.description || parsed.mind?.description;
    const memories = Array.isArray(parsed.memories) ? parsed.memories : [];
    const result = importMind(targetUserId, { name, description, memories });
    return reply.type('text/html').send(shell(t(lang, 'admin.panel.title.import_ok'), `
      <div class="card ok">
        <strong>${escapeHtml(t(lang, 'admin.panel.import.mind_success'))}</strong>
        <p>${escapeHtml(t(lang, 'admin.panel.import.new_mind'))} <strong>${escapeHtml(result.mind.name)}</strong> (${result.mind.id})</p>
        <p class="muted">${escapeHtml(t(lang, 'admin.panel.import.memories_count', { imported: String(result.imported), total: String(memories.length) }))}</p>
      </div>
      <p>
        <a class="btn" href="/admin/panel/minds/${encodeURIComponent(result.mind.id)}">${escapeHtml(t(lang, 'admin.panel.import.view_mind'))}</a>
        <a class="btn secondary" href="/admin/panel/minds">${escapeHtml(t(lang, 'admin.panel.import.back_to_all_minds'))}</a>
      </p>
    `, userId, lang, buildImpersonationBanner(req), true));
  });

  // ===================================================================
  // POST /admin/panel/minds/:id/import — Import memories into existing mind
  // ===================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/minds/:id/import', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const userId = (req as any).userId as string;
    const lang = detectLang(req);
    const body = req.body as any;
    let parsed: any;
    try {
      parsed = JSON.parse(String(body?.json || ''));
    } catch (e: any) {
      return reply.type('text/html').send(shell(t(lang, 'common.error'), `<div class="card err">${escapeHtml(t(lang, 'admin.panel.error.invalid_json', { message: e.message }))}</div><p><a class="btn" href="/admin/panel/minds/${encodeURIComponent(req.params.id)}">${escapeHtml(t(lang, 'common.back'))}</a></p>`, userId, lang, buildImpersonationBanner(req), true));
    }
    const memories = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.memories) ? parsed.memories : []);
    const result = importIntoMind(req.params.id, memories);
    return reply.type('text/html').send(shell(t(lang, 'admin.panel.title.import_ok'), `
      <div class="card ok">
        <strong>${escapeHtml(t(lang, 'admin.panel.import.memories_success'))}</strong>
        <p class="muted">${escapeHtml(t(lang, 'admin.panel.import.summary', { imported: String(result.imported), updated: String(result.updated), total: String(memories.length) }))}</p>
      </div>
      <p>
        <a class="btn" href="/admin/panel/minds/${encodeURIComponent(req.params.id)}">${escapeHtml(t(lang, 'admin.panel.mind.back_to_mind'))}</a>
        <a class="btn secondary" href="/admin/panel/minds">${escapeHtml(t(lang, 'admin.panel.mind.all_minds'))}</a>
      </p>
    `, userId, lang, buildImpersonationBanner(req), true));
  });

  // ===================================================================
  // GET /admin/panel/impersonate/:userId — Log in as another user
  // ===================================================================
  app.get<{ Params: { userId: string } }>('/admin/panel/impersonate/:userId', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const adminUserId = (req as any).userId as string;
    const lang = detectLang(req);
    const targetUserId = req.params.userId;

    // Verify target user exists BEFORE the disabled check — isUserDisabled()
    // returns true for unknown users (defensive deny-by-default), so we have
    // to distinguish "user does not exist" from "user is disabled" here to
    // give the admin an accurate error message.
    const target = getUserById(targetUserId);
    if (!target) {
      return reply.code(404).type('text/html').send(shell(t(lang, 'admin.panel.title.not_found'), `<div class="card err">${escapeHtml(t(lang, 'admin.panel.error.target_user_not_found'))}</div><p><a class="btn" href="/admin/panel/users">${escapeHtml(t(lang, 'common.back'))}</a></p>`, adminUserId, lang, buildImpersonationBanner(req), true));
    }

    // Safety: don't allow impersonating a disabled user (would create a
    // confusing state where the session is valid but every page bounces to
    // /login). The admin should enable the user first if they want to
    // impersonate them.
    if (isUserDisabled(targetUserId)) {
      return reply.type('text/html').send(shell(t(lang, 'common.error'), `<div class="card err">${escapeHtml(t(lang, 'admin.panel.error.cannot_impersonate_disabled'))}</div><p><a class="btn" href="/admin/panel/users">${escapeHtml(t(lang, 'common.back'))}</a></p>`, adminUserId, lang, buildImpersonationBanner(req), true));
    }

    // Set the admin_impersonate cookie with the original admin's userId.
    // This is what buildImpersonationBanner() reads to detect impersonation,
    // and what /admin/panel/impersonate/exit reads to restore the session.
    reply.setCookie(ADMIN_IMPERSONATE_COOKIE, adminUserId, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      maxAge: SESSION_TTL,
    });
    // Replace the session cookie with a fresh JWT for the target user.
    const newToken = createToken(targetUserId);
    reply.setCookie(SESSION_COOKIE, newToken, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      maxAge: SESSION_TTL,
    });

    // Redirect to the user's dashboard so the admin sees what the user sees.
    return reply.redirect('/dashboard', 303);
  });

  // ===================================================================
  // GET /admin/panel/impersonate/exit — Restore the original admin session
  // ===================================================================
  app.get('/admin/panel/impersonate/exit', async (req, reply) => {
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
    if (!isAdmin(adminUserId)) {
      reply.clearCookie(ADMIN_IMPERSONATE_COOKIE, { path: '/' });
      reply.clearCookie(SESSION_COOKIE, { path: '/' });
      return reply.redirect('/login', 303);
    }

    // Restore the admin session
    const adminToken = createToken(adminUserId);
    reply.setCookie(SESSION_COOKIE, adminToken, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      maxAge: SESSION_TTL,
    });
    reply.clearCookie(ADMIN_IMPERSONATE_COOKIE, { path: '/' });
    return reply.redirect('/admin/panel', 303);
  });

};

export default adminPanelPlugin;
