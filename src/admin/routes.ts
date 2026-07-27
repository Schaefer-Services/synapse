/**
 * Admin UI for the Memory API.
 * Registration, Login, Mind management, Memory browser.
 */
import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import {
  createUser, verifyUser, createToken, verifyToken,
  createMind, listMinds, deleteMind, updateMind,
  listMemories, searchMemories, deleteMemory, getStats, updateMemory, getMemoryById,
  changePassword, createPasswordReset, verifyPasswordReset, usePasswordReset,
  getUserById, listAllUsers, pool,
  isAdmin, isUserDisabled, getUserBannerInfo,
  CATEGORIES, PRIORITIES, SOURCES,
  getAuditLog, writeAudit, storeMemory,
  // Screen Remote Agent
  createInstallCode, listComputers, getComputer, deleteComputer, disableComputer,
  createCommand, listCommands,
} from '../db/index.js';

// E5-UJ-4-9: isUserDisabled cache (60s TTL) — avoids DB round-trip per request
const _disabledCache = new Map<string, { disabled: boolean; ts: number }>();
const _DISABLED_CACHE_TTL = 60_000;
function getCachedDisabled(userId: string): boolean | null {
  const entry = _disabledCache.get(userId);
  if (!entry) return null;
  if (Date.now() - entry.ts > _DISABLED_CACHE_TTL) { _disabledCache.delete(userId); return null; }
  return entry.disabled;
}
function setCachedDisabled(userId: string, disabled: boolean): void {
  _disabledCache.set(userId, { disabled, ts: Date.now() });
}
function invalidateDisabledCache(userId: string): void {
  _disabledCache.delete(userId);
}
import { sendPasswordResetEmail, isSmtpConfigured } from '../lib/smtp.js';
import { detectLang, t, buildLangSelector, LANGUAGES } from '../lib/i18n.js';
import { isRTL } from '../routes/i18n/index.js';
import { SESSION_TTL } from '../lib/config.js';
import { z } from 'zod';

// A7-SEC-1/SEC-2: Zod schemas for password reset flows
const ForgotPwSchema = z.object({ email: z.string().email().max(255) });
const ResetPwSchema = z.object({
  token: z.string().min(1),
  new_password: z.string().min(6).max(100),
  confirm_password: z.string().min(6).max(100),
});

const SESSION_COOKIE = 'memory_session';

function escapeHtml(s: string): string {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * Build the impersonation banner HTML for the current request, or return
 * undefined if the request is not an impersonated session.
 *
 * Detection: the `admin_impersonate` cookie (set by /admin/panel/impersonate/:userId)
 * holds the original admin's user_id. If it's present AND differs from the
 * current session userId, we render a yellow banner with a "Zurück zum Admin"
 * link to /admin/panel/impersonate/exit.
 *
 * Exported so admin-routes.ts (the admin-panel plugin) can reuse the exact
 * same banner markup, ensuring visual consistency across all pages.
 */
export async function buildImpersonationBanner(req: any): Promise<string | undefined> {
  const adminUserId = req?.cookies?.['admin_impersonate'];
  const currentUserId = req?.userId as string | undefined;
  if (!adminUserId || !currentUserId || adminUserId === currentUserId) return undefined;
  // Look up the impersonated user's display info for the banner text.
  const info = await getUserBannerInfo(currentUserId);
  const displayName = info?.display_name || info?.email || currentUserId;
  const lang = detectLang(req);
  return `<span>${t(lang, 'imp.banner_text', { name: escapeHtml(displayName) })}</span>` +
    `<a href="/admin/panel/impersonate/exit" style="background:var(--warn);color:#0a0c10;padding:4px 10px;border-radius:4px;text-decoration:none;font-weight:700">${t(lang, 'imp.back_to_admin')}</a>`;
}

/**
 * Shared page shell — dark-themed SSR wrapper used by every admin UI page.
 *
 * `banner` (5th arg, optional) is used by the impersonation feature: when an
 * admin is impersonating a user, a yellow banner is rendered at the top of
 * every page so the admin can never forget they're acting as someone else.
 * Existing callers don't pass it, so the default is "no banner" — backwards
 * compatible.
 *
 * `isAdmin` (6th arg, optional) controls whether the 👑 Admin Panel link is
 * shown in the nav. The route layer checks await isAdmin(userId) once per request
 * and threads the result through, so the shell doesn't have to query the DB
 * for every nav render.
 */
export function shell(
  title: string,
  body: string,
  userId?: string,
  lang?: string,
  banner?: string,
  showAdminLink?: boolean,
): string {
  const l = lang || 'en';
  const dir = LANGUAGES[l]?._rtl ? 'rtl' : 'ltr';
  const langSelector = userId ? buildLangSelector(l) : '';
  const adminLink = (userId && showAdminLink) ? `<a href="/admin/panel" style="color:var(--warn);font-weight:600">${t(l, 'shell.admin_panel')}</a>` : '';
  const nav = userId ? `
    <nav>
      <div class="brand">🧠 <span>${t(l, 'nav.brand')}</span></div>
      <ul style="list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:2px;align-items:center">
        <li><a href="/user/dashboard">${t(l, 'nav.dashboard')}</a></li>
        <li><a href="/user/memories">${t(l, 'nav.memories')}</a></li>
        <li><a href="/user/files" class="nav-hide-sm">📁 Files</a></li>
        <li><a href="/user/projects" class="nav-hide-sm">📁 Projects</a></li>
        <li><a href="/user/minds">${t(l, 'nav.minds')}</a></li>
        <li><a href="/user/tasks" class="nav-hide-sm">${t(l, 'nav.tasks')}</a></li>
        <li><a href="/user/audit" class="nav-hide-sm">${t(l, 'nav.audit')}</a></li>
        <li><a href="/user/computers" class="nav-hide-sm">${t(l, 'nav.computers')}</a></li>
        <li><a href="/user/scripts" class="nav-hide-sm">${t(l, 'nav.scripts')}</a></li>
        <li><a href="/chat">${t(l, 'nav.chat')}</a></li>
        <li><a href="/user/settings">${t(l, 'nav.settings')}</a></li>
        ${adminLink ? `<li>${adminLink}</li>` : ''}
        ${langSelector ? `<li>${langSelector}</li>` : ''}
        <li><a href="/user/logout" style="color:var(--err)">${t(l, 'nav.logout')}</a></li>
      </ul>
    </nav>` : '';
  const bannerHtml = banner ? `<div style="background:#4a3a1a;color:var(--warn);padding:10px 24px;border-bottom:1px solid #6a5a2a;font-weight:600;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">${banner}</div>` : '';
  return `<!doctype html>
<html lang="${l}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0a0c10">
<link rel="manifest" href="/static/manifest.json">
<link rel="icon" type="image/svg+xml" href="/static/favicon.svg">
<link rel="apple-touch-icon" href="/static/apple-touch-icon.svg">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black">
<title>${escapeHtml(title)} · 🧠 Memory</title>
<style>
  :root { --bg:#0a0c10; --fg:#e6e9ef; --muted:#8b94a3; --acc:#7c9cff; --acc2:#4ade80; --warn:#fbbf24; --err:#f87171; --code:#141923; }
  * { box-sizing: border-box; }
  body { background: var(--bg); color: var(--fg); font: 14px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; }
  nav { background: #11141c; padding: 12px 24px; border-bottom: 1px solid #232834; display: flex; gap: 20px; align-items: center; flex-wrap: wrap; position: sticky; top: 0; z-index: 100; backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); }
  nav .brand { font-size: 1.1em; font-weight: 700; margin-inline-end: auto; }
  nav .brand span { color: var(--acc); }
  nav a { color: var(--muted); text-decoration: none; padding: 8px 12px; min-height: 44px; display: inline-flex; align-items: center; border-radius: 6px; -webkit-tap-highlight-color: transparent; touch-action: manipulation; transition: color 0.15s, background 0.15s; }
  nav a:hover { color: var(--acc); background: rgba(124,156,255,0.08); }
  nav a:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; border-radius: 6px; }
  main { max-width: 1000px; margin: 0 auto; padding: 24px 20px; }
  a:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
  h1 { font-size: 1.5rem; margin: 0 0 16px; }
  h2 { font-size: 1.1rem; margin: 20px 0 10px; color: var(--acc); }
  .card { background: #11141c; border: 1px solid #232834; border-radius: 10px; padding: 16px 20px; margin-bottom: 14px; transition: border-color 0.2s; }
  .card:hover { border-color: #2d3344; }
  .card.warn { border-color: #4a3a1a; }
  .card.ok { border-color: #1a3a26; }
  .card.err { border-color: #4a1a1a; }
  code { background: var(--code); padding: 2px 6px; border-radius: 4px; font-size: 0.9em; }
  pre { background: var(--code); padding: 14px; border-radius: 8px; overflow-x: auto; white-space: pre-wrap; word-wrap: break-word; }
  input, textarea, select { background: var(--code); color: var(--fg); border: 1px solid #232834; padding: 8px 12px; border-radius: 8px; font: inherit; width: 100%; min-height: 44px; font-size: 16px; transition: border-color 0.15s, box-shadow 0.15s; }
  input:focus, textarea:focus, select:focus { border-color: var(--acc); box-shadow: 0 0 0 2px rgba(124,156,255,0.2); }
  input[type=submit], button, .btn { background: var(--acc); color: #0a0c10; border: none; padding: 8px 16px; border-radius: 8px; font-weight: 600; cursor: pointer; text-decoration: none; display: inline-block; min-height: 44px; display: inline-flex; align-items: center; justify-content: center; -webkit-tap-highlight-color: transparent; touch-action: manipulation; transition: transform 0.1s, box-shadow 0.15s, background 0.15s; }
  input[type=submit]:hover, button:hover, .btn:hover { box-shadow: 0 2px 12px rgba(124,156,255,0.25); }
  input[type=submit]:active, button:active, .btn:active { transform: scale(0.97); }
  .btn-sm { font-size: 0.82em; padding: 4px 12px; min-height: 44px; }
  button.danger { background: var(--err); }
  button.secondary { background: #2a3142; color: var(--fg); }
  .muted { color: var(--muted); }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 8px 10px; text-align: start; border-bottom: 1px solid #1f242f; font-size: 0.9em; vertical-align: top; }
  th { color: var(--muted); font-weight: 600; font-size: 0.8em; text-transform: uppercase; letter-spacing: 0.04em; }
  .badge { display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: 0.76em; }
  .badge.critical { background: #4a1a1a; color: var(--err); }
  .badge.high { background: #4a3a1a; color: var(--warn); }
  .badge.normal, .badge.medium { background: #1a2536; color: var(--acc); }
  .badge.low { background: #1a3a26; color: var(--acc2); }
  .badge.cat { background: #232834; color: var(--fg); }
  .tag { display: inline-block; padding: 1px 6px; margin: 1px; background: #1a2030; border-radius: 3px; font-size: 0.78em; color: var(--muted); }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  .grid3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
  .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
  .sr-only:focus-visible, a.sr-only:focus-visible { position: static; width: auto; height: auto; padding: 8px 16px; margin: 0; overflow: visible; clip: auto; background: var(--acc); color: #0a0c10; z-index: 9999; }
  .table-wrap { overflow-x: auto; }
  @media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; } }
  @media (max-width: 900px) {
    table { font-size: 0.85em; }
    th, td { padding: 6px 8px; }
    h1 { font-size: 1.3rem; }
    .card { padding: 12px 14px; margin-bottom: 10px; }
  }
  @media (max-width: 700px) {
    .grid2 { grid-template-columns: 1fr; }
    .grid3 { grid-template-columns: 1fr; }
    nav { padding: 8px 12px; gap: 8px; }
    nav a { padding: 6px 10px; font-size: 0.88em; }
    main { padding: 16px 12px; }
    input[type=submit], button, .btn { padding: 10px 16px; }
    table { font-size: 0.85em; }
    th, td { padding: 6px 8px; }
  }
  @media (max-width: 480px) {
    main { padding: 12px 8px; }
    nav { padding: 8px; gap: 4px; }
    nav a { padding: 6px 8px; font-size: 0.82em; }
    .nav-hide-sm { display: none; }
    h1 { font-size: 1.1rem; }
  }
</style>
</head>
<body>
<a href="#main-content" class="sr-only">${t(l, 'common.skip_to_content')}</a>
${nav}
${bannerHtml}
<main id="main-content">
${body}
</main>
<footer style="padding:12px 20px;text-align:center;color:var(--muted);font-size:0.75em;border-top:1px solid #232834;margin-top:24px">🧠 Synapse Memory</footer>
<script>if('serviceWorker'in navigator){navigator.serviceWorker.register('/static/sw.js').catch(function(){})}</script>
</body>
</html>`;
}

const adminPlugin: FastifyPluginAsync = async (app) => {

  // GET /register → redirect to /auth
  // Legacy path redirects for onboarding UX
  app.get('/dashboard', async (_req, reply) => { return reply.redirect('/user/dashboard', 301); });
  app.get('/login', async (_req, reply) => { return reply.redirect('/auth?tab=login', 301); });
  app.get('/register', async (_req, reply) => { return reply.redirect('/auth?tab=register', 301); });

  app.get('/user/register', async (_req, reply) => {
    return reply.redirect('/auth?tab=register', 303);
  });

  // GET /login → redirect to /auth
  app.get('/user/login', async (req, reply) => {
    const rawRedirect = String((req.query as any).redirect || '/user/dashboard');
    const redirect = (rawRedirect.startsWith("/") && !rawRedirect.startsWith("//") && !rawRedirect.includes("\\"))
      ? rawRedirect : '/user/dashboard';
    return reply.redirect(`/auth?redirect=${encodeURIComponent(redirect)}`, 303);
  });

  // GET /logout
  app.get('/user/logout', async (_req, reply) => {
    reply.clearCookie(SESSION_COOKIE, { path: '/', secure: process.env.NODE_ENV !== 'test', sameSite: 'strict' });
    return reply.redirect('/user/login', 303);
  });

  // CSRF guard for user-facing mutating requests (D2-1)
  // Protects all POST/PUT/DELETE to /user/* (form-based cookie auth).
  // Excluded: auth flow endpoints (no session cookie yet).
  // Strategy: compare the HOSTNAME of Origin/Referer against the Host header.
  // We intentionally do NOT compare the protocol (http vs https) because
  // behind a TLS-terminating reverse proxy (nginx), req.protocol may be
  // 'http' even though the browser sees 'https'. With trustProxy=true,
  // Fastify should set req.protocol correctly, but hostname-only comparison
  // is more robust against proxy misconfigurations.
  app.addHook('onRequest', async (req, reply) => {
    if (req.method !== 'POST' && req.method !== 'PUT' && req.method !== 'DELETE' && req.method !== 'PATCH') return;
    // Exclude auth flow endpoints (no session yet)
    if (req.url.startsWith('/user/forgot-password') ||
        req.url.startsWith('/user/reset-password') ||
        req.url.startsWith('/forgot-password') ||
        req.url.startsWith('/reset-password') ||
        req.url.startsWith('/auth')) return;
    // Extract the expected hostname from the Host header
    const host = (req.headers.host || '').replace(/:\d+$/, ''); // strip port
    if (!host) {
      if (process.env.NODE_ENV === 'test') return;
      return reply.code(403).send({ error: 'csrf_rejected', message: 'Missing Host header.' });
    }
    // Get Origin or Referer from the browser
    const origin = req.headers.origin || req.headers.referer || '';
    if (!origin) {
      if (process.env.NODE_ENV === 'test') return;
      return reply.code(403).send({ error: 'csrf_rejected', message: 'Missing Origin/Referer.' });
    }
    // Parse the Origin/Referer URL to extract just the hostname
    let originHost = '';
    try {
      originHost = new URL(origin).hostname;
    } catch {
      // Not a valid URL, might be a partial origin
      originHost = origin.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/:\d+$/, '');
    }
    // Compare hostnames (case-insensitive)
    if (originHost.toLowerCase() !== host.toLowerCase()) {
      return reply.code(403).send({ error: 'csrf_rejected', message: 'Origin mismatch.' });
    }
  });

  // Auth guard
  app.addHook('onRequest', async (req, reply) => {
    // Allow public pages
    if (req.url === '/register' || req.url === '/login' ||
        req.url === '/user/register' || req.url === '/user/login' ||
        req.url.startsWith('/register?') || req.url.startsWith('/login?') ||
        req.url.startsWith('/user/register?') || req.url.startsWith('/user/login?') ||
        req.url.startsWith('/auth') || req.url.startsWith('/forgot-password') ||
        req.url.startsWith('/user/forgot-password') ||
        req.url.startsWith('/reset-password') ||
        req.url.startsWith('/user/reset-password')) return;
    const cookie = (req as any).cookies?.[SESSION_COOKIE];
    if (!cookie) return reply.redirect('/user/login', 303);
    const payload = verifyToken(cookie);
    if (!payload) return reply.redirect('/user/login', 303);
    // Disabled-user lockout: an admin who locked a user must not be able to
    // keep using their existing session. We clear the cookie and bounce them
    // to /auth so the next login attempt sees the disabled error. This runs
    // AFTER verifyToken (so we have a userId) and BEFORE any route handler.
    // E5-UJ-4-9: Check cache first to avoid DB round-trip per request
    const _cached = getCachedDisabled(payload.userId);
    const _isDis = _cached !== null ? _cached : await isUserDisabled(payload.userId);
    if (_cached === null) setCachedDisabled(payload.userId, _isDis);
    if (_isDis) {
      reply.clearCookie(SESSION_COOKIE, { path: '/', secure: process.env.NODE_ENV !== 'test', sameSite: 'strict' });
      return reply.redirect('/auth?tab=login&error=disabled', 303);
    }
    (req as any).userId = payload.userId;
  });

  // GET /dashboard
  app.get('/user/dashboard', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const minds = await listMinds(userId);
    // A3-7: Batch stats query — single DB round-trip for all minds (was N+1 getStats per mind)
    const statsMap = new Map<string, {total: number, verified: number, unverified: number}>();
    if (minds.length > 0) {
      const mindIds = minds.map((m: any) => m.id);
      const { rows } = await pool.query(
        `SELECT mind_id,
                COUNT(*) AS total,
                COUNT(*) FILTER (WHERE verified_at IS NOT NULL) AS verified,
                COUNT(*) FILTER (WHERE verified_at IS NULL) AS unverified
         FROM memories WHERE mind_id = ANY($1) GROUP BY mind_id`,
        [mindIds]
      );
      for (const r of rows) {
        statsMap.set(r.mind_id, { total: parseInt(r.total), verified: parseInt(r.verified), unverified: parseInt(r.unverified) });
      }
    }
    let totalMemories = 0;
    for (const m of minds) {
      const s = statsMap.get(m.id) || { total: 0, verified: 0, unverified: 0 };
      (m as any).memory_count = s.total;
      totalMemories += s.total;
    }
    const mindsBlock = minds.length ? `
      <div class="table-wrap"><table>
        <tr><th>${t(lang, 'dash.your_minds')}</th><th>${t(lang, 'dash.memories')}</th><th>${t(lang, 'minds.mind_key')}</th><th>${t(lang, 'mem.created')}</th><th></th></tr>
        ${minds.map((m: any) => `
          <tr>
            <td><strong>${escapeHtml(m.name)}</strong></td>
            <td>${m.memory_count}</td>
            <td><code style="font-size:0.8em">${escapeHtml(m.mind_key.slice(0, 20))}...</code></td>
            <td class="muted">${new Date(m.created_at * 1000).toISOString().slice(0, 10)}</td>
            <td>
              <a class="btn secondary btn-sm" href="/user/memories?mind=${m.id}">${t(lang, 'dash.browse')}</a>
              <a class="btn secondary btn-sm" href="/user/minds/${m.id}/key">${t(lang, 'dash.show_key')}</a>
            </td>
          </tr>
        `).join('')}
      </table></div>
` : `<p class="muted">${t(lang, 'dash.no_minds')}</p>`;

    // Error flash from redirect (e.g. ?error=mind_create_failed)
    const errorParam = (req.query as any).error;
    const errorMsg = errorParam ? (errorParam === 'mind_create_failed'
      ? t(lang, 'dash.error_flash')
      : errorParam === 'name_required'
      ? t(lang, 'dash.name_required')
      : errorParam === 'name_too_long'
      ? t(lang, 'dash.name_too_long')
      : errorParam === 'description_too_long'
      ? t(lang, 'dash.description_too_long')
      : escapeHtml(errorParam)) : '';
    const errorFlash = errorMsg ? `
      <div class="card warn" style="margin-bottom:16px" role="alert">
        <strong>⚠️</strong> ${errorMsg}
      </div>` : '';

    // Onboarding nudge for new users with 0 minds
    const onboardingNudge = minds.length === 0 ? `
      <div class="card ok" style="margin-bottom:16px;border-inline-start:4px solid var(--acc2)">
        <h2 style="margin-top:0">${t(lang, 'dash.onboarding_title')}</h2>
        <p style="margin:0 0 12px 0">${t(lang, 'dash.onboarding_body')}</p>
        <ol style="margin:0;padding-inline-start:20px;color:var(--muted);font-size:0.92em;line-height:1.9">
          <li>${t(lang, 'dash.onboarding_step1')}</li>
          <li>${t(lang, 'dash.onboarding_step2')}</li>
          <li>${t(lang, 'dash.onboarding_step3')}</li>
        </ol>
      </div>` : '';

    return reply.type('text/html').send(shell('Dashboard', `
      ${errorFlash}
      <h1>${t(lang, 'dash.title')}</h1>
      ${onboardingNudge}
      <div class="grid2">
        <div class="card" style="border-inline-start:3px solid var(--acc);text-align:center;padding:20px">
          <div style="font-size:2em;font-weight:800;color:var(--acc);line-height:1.1">${minds.length}</div>
          <div class="muted" style="font-size:0.85em;margin-top:4px">${t(lang, 'dash.minds')}</div>
        </div>
        <div class="card" style="border-inline-start:3px solid var(--acc2);text-align:center;padding:20px">
          <div style="font-size:2em;font-weight:800;color:var(--acc2);line-height:1.1">${totalMemories}</div>
          <div class="muted" style="font-size:0.85em;margin-top:4px">${t(lang, 'dash.total_memories')}</div>
        </div>
      </div>
      <h2>${t(lang, 'dash.your_minds')}</h2>
      ${mindsBlock}
      <h2>${t(lang, 'dash.quick_actions')}</h2>
      <div class="card">
        <p style="display:flex;flex-wrap:wrap;gap:10px">
          <a class="btn" href="/chat">💬 ${t(lang, 'dash.open_chat')}</a>
          <a class="btn secondary" href="/import">${t(lang, 'dash.import_export')}</a>
          <a class="btn secondary" href="/user/memories">🔍 ${t(lang, 'dash.view_memories')}</a>
          <a class="btn secondary" href="/user/audit">${t(lang, 'dash.view_audit')}</a>
          ${await isAdmin(userId) ? `<a class="btn secondary" href="/admin/panel" style="background:#4a3a1a;color:var(--warn)">👑 ${t(lang, 'shell.admin_panel')}</a>` : ''}
        </p>
        <p class="muted" style="margin-top:8px;font-size:0.85em">
          ${t(lang, 'dash.import_hint')}
        </p>
        ${minds.length === 0 ? `<p class="muted" style="margin-top:6px;font-size:0.82em;font-style:italic">💡 ${t(lang, 'dash.actions_locked')}</p>` : ''}
      </div>
      <h2>${t(lang, 'dash.create_mind')}</h2>
      <div class="card" style="max-width:500px">
        <form method="POST" action="/user/minds/new" id="create-mind-form">
          <div style="margin-bottom:12px"><label for="a11y-dash.name-label-2" style="display:block;color:var(--muted);font-size:0.85em;margin-bottom:6px">${t(lang, 'dash.name_label')}</label><input id="a11y-dash.name-label-2" type="text" name="name" required maxlength="100" placeholder="${t(lang, 'dash.name_placeholder') || 'My AI Assistant'}" style="width:100%"></div>
          <div style="margin-bottom:16px"><label for="a11y-dash.desc-label-2" style="display:block;color:var(--muted);font-size:0.85em;margin-bottom:6px">${t(lang, 'dash.desc_label')}</label><input id="a11y-dash.desc-label-2" type="text" name="description" maxlength="500" placeholder="${t(lang, 'dash.desc_placeholder') || 'Optional description'}" style="width:100%"></div>
          <button type="submit" style="width:100%">✨ ${t(lang, 'dash.create_mind')}</button>
        </form>
      </div>
    `, userId, lang, await buildImpersonationBanner(req), await isAdmin(userId)));
  });

  // POST /minds/new (form)
  app.post('/user/minds/new', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const body = req.body as any;
    const name = body?.name?.trim();
    if (!name) return reply.redirect('/user/dashboard?error=name_required', 303);
    if (name.length > 100) return reply.redirect('/user/dashboard?error=name_too_long', 303);
    const description = body.description?.trim() || undefined;
    if (description && description.length > 500) return reply.redirect('/user/dashboard?error=description_too_long', 303);
    try {
      const mind = await createMind(userId, name, description, lang);
      return reply.redirect(`/user/minds/${mind.id}/key`, 303);
    } catch (e: any) {
      console.error('[/minds/new]', e);
      return reply.redirect('/user/dashboard?error=mind_create_failed', 303);
    }
  });

  // GET /minds/:id/key – show the full mind key
  app.get<{ Params: { id: string } }>('/user/minds/:id/key', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const minds = await listMinds(userId);
    const mind = minds.find(m => m.id === req.params.id);
    if (!mind) return reply.code(404).type('text/html').send(shell(t(lang, 'common.error'), `<div class="card err">${t(lang, 'minds.not_found')}</div>`, userId, lang));
    // The system prompt is fully i18n'd — the user gives it to their LLM,
    // so it must be in the user's language to ensure the LLM responds in
    // that language. The {mind_key} placeholder is replaced by t().
    const systemPrompt = t(lang, 'mindkey.system_prompt', { mind_key: mind.mind_key });
    // A3-6: Reveal-click pattern — key is masked by default to prevent shoulder-surfing
    const maskedKey = '•••••••••••••••••••••••••••••••';
    return reply.type('text/html').send(shell(t(lang, 'mindkey.title', { name: mind.name }), `
      <h1>${t(lang, 'mindkey.title', { name: mind.name })}</h1>
      <div class="card ok">
        <p style="margin-top:0">${t(lang, 'mindkey.explain')}</p>
        <pre id="mind-key-pre" style="font-size:0.85em;word-break:break-all" data-real="${escapeHtml(mind.mind_key)}">${maskedKey}</pre>
        <button type="button" id="reveal-btn" class="btn secondary" onclick="toggleKey(this)">${t(lang, 'mindkey.reveal')}</button>
        <button type="button" class="btn secondary" onclick="copyText(document.getElementById('mind-key-pre').getAttribute('data-real'), this)">${t(lang, 'mindkey.copy_key')}</button>
      </div>
      <div class="card">
        <h2>${t(lang, 'mindkey.quickstart')}</h2>
        <p>${t(lang, 'mindkey.prompt_intro')}</p>
        <pre id="sys-prompt-pre" style="font-size:0.85em">${escapeHtml(systemPrompt)}</pre>
        <button type="button" class="btn secondary" onclick="copyText(document.getElementById('sys-prompt-pre').textContent, this)">${t(lang, 'mindkey.copy_prompt')}</button>
      </div>
      <div class="card" style="border-inline-start:4px solid var(--warn)">
        <p style="margin:0;font-size:0.9em">${t(lang, 'mindkey.security')}</p>
      </div>
      <p>
        <a class="btn secondary" href="/user/dashboard">${t(lang, 'mindkey.back')}</a>
        <a class="btn" href="/chat">${t(lang, 'mindkey.next_chat')}</a>
        <a class="btn secondary" href="/user/memories?mind=${mind.id}">${t(lang, 'mindkey.next_memories')}</a>
      </p>
      <script>
        var _revealText = ${JSON.stringify(t(lang, 'mindkey.reveal'))};
        var _hideText = ${JSON.stringify(t(lang, 'mindkey.hide'))};
        function toggleKey(btn) {
          var pre = document.getElementById('mind-key-pre');
          if (btn.textContent === _revealText) {
            pre.textContent = pre.getAttribute('data-real');
            btn.textContent = _hideText;
          } else {
            pre.textContent = '${maskedKey}';
            btn.textContent = _revealText;
          }
        }
        function copyText(text, btn) {
          var original = btn.textContent;
          var _copied = ${JSON.stringify(t(lang, 'mindkey.copied'))};
          var _copyFailed = ${JSON.stringify(t(lang, 'mindkey.copy_failed'))};
          function ok() { btn.textContent = _copied; btn.style.background = 'var(--acc2)'; btn.style.color = '#0a0c10'; setTimeout(function(){ btn.textContent = original; btn.style.background = ''; btn.style.color = ''; }, 2200); }
          function fail() { btn.textContent = _copyFailed; setTimeout(function(){ btn.textContent = original; }, 2200); }
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(ok, function() { fallbackCopy(text) ? ok() : fail(); });
          } else {
            fallbackCopy(text) ? ok() : fail();
          }
        }
        function fallbackCopy(text) {
          try {
            var ta = document.createElement('textarea');
            ta.value = text; ta.style.position='fixed'; ta.style.opacity='0';
            document.body.appendChild(ta); ta.select();
            var ok = document.execCommand('copy');
            document.body.removeChild(ta);
            return ok;
          } catch(e) { return false; }
        }
      </script>
    `, userId, lang));
  });

  // GET /memories?mind=ID
  app.get('/user/memories', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const minds = await listMinds(userId);
    const mindId = (req.query as any).mind || minds[0]?.id;
    const mind = minds.find(m => m.id === mindId);
    if (!mind) return reply.redirect('/user/dashboard', 303);

    const q = (req.query as any).q;
    const category = (req.query as any).category;
    let memories: any[];
    if (q) {
      memories = await searchMemories(mind.id, q, 200);
    } else {
      memories = await listMemories(mind.id, { category, limit: 500 });
    }
    const stats = await getStats(mind.id);

    // Fetch linked projects for all displayed memories (single query, then group by memory_id)
    const memoryIds = memories.map(m => m.id);
    let projectsByMemory: Record<string, any[]> = {};
    if (memoryIds.length > 0) {
      const { pool } = await import('../db/index.js');
      const { rows: projLinks } = await pool.query(`
        SELECT mp.memory_id, p.id AS project_id, p.name, p.slug, p.status
        FROM memory_projects mp
        JOIN projects p ON mp.project_id = p.id
        WHERE mp.memory_id = ANY($1::text[])
        ORDER BY p.name
      `, [memoryIds]);
      for (const link of projLinks) {
        if (!projectsByMemory[link.memory_id]) projectsByMemory[link.memory_id] = [];
        projectsByMemory[link.memory_id].push(link);
      }
    }

    const mindSelect = (await Promise.all(minds.map(async (m: any) => {
      const s = m.id === mindId ? stats : await getStats(m.id);
      return `<option value="${m.id}" ${m.id === mindId ? 'selected' : ''}>${escapeHtml(m.name)} (${s.total})</option>`;
    }))).join('');

    return reply.type('text/html').send(shell(t(lang, 'mem.title'), `
      <h1>${t(lang, 'mem.title')}</h1>
      <form method="GET" action="/user/memories" style="display:flex;gap:10px;margin-bottom:16px">
        <select name="mind" style="width:auto;min-height:44px" aria-label="${t(lang, 'tasks.mind_badge')}">${mindSelect}</select>
        <label for="mem-search" class="sr-only">${t(lang, 'mem.search_placeholder')}</label>
        <input id="mem-search" type="text" name="q" placeholder="${t(lang, 'mem.search_placeholder')}" value="${escapeHtml(q || '')}" style="flex:1">
        <select name="category" style="width:auto;min-height:44px" aria-label="${t(lang, 'mem.category')}">
          <option value="">${t(lang, 'mem.all_categories')}</option>
          ${CATEGORIES.map(c => `<option value="${c}" ${category === c ? 'selected' : ''}>${c}</option>`).join('')}
        </select>
        <button type="submit">${t(lang, 'tasks.filter')}</button>
      </form>
      <div class="card muted" style="font-size:0.9em">
        ${memories.length} ${t(lang, 'mem.x_memories')} · ${stats.total} ${t(lang, 'mem.x_total')}
      </div>
      ${memories.map((m: any) => {
        // Trust badges: source + confidence
        const sourceBadge = `<span class="badge cat" title="${t(lang, 'mem.source_colon')} ${escapeHtml(m.source || 'agent')}">${escapeHtml(m.source || 'agent')}</span>`;
        const confBadge = m.confidence !== undefined && m.confidence !== null
          ? `<span class="badge cat" title="${t(lang, 'mem.confidence')}">${(m.confidence * 100).toFixed(0)}%</span>`
          : '';
        return `
        <div class="card" style="margin-bottom:8px">
          <div style="display:flex;justify-content:space-between;align-items:start;flex-wrap:wrap;gap:6px">
            <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center">
              <span class="badge cat">${m.category}</span>
              <span class="badge ${m.priority}">${m.priority}</span>
              ${m.key ? `<code style="font-size:0.8em">${escapeHtml(m.key)}</code>` : ''}
              ${sourceBadge}
              ${confBadge}
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <a class="btn secondary" href="/user/memories/${m.id}/edit?mind=${mind.id}">${t(lang, 'common.edit')}</a>
              <form method="POST" action="/user/memories/${m.id}/delete?mind=${mind.id}" style="display:inline"
                    data-confirm="${escapeHtml(t(lang, 'mem.delete_confirm'))}" onsubmit="return confirm(this.dataset.confirm)">
                <button type="submit" class="danger">${t(lang, 'mem.del_button')}</button>
              </form>
            </div>
          </div>
          <pre style="margin:8px 0 4px 0;font-size:0.9em;white-space:pre-wrap">${escapeHtml(m.content)}</pre>
          ${m.tags.length > 0 ? `<div>${m.tags.map((t: string) => `<span class="tag">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
          ${(projectsByMemory[m.id] || []).length > 0 ? `<div style="margin-top:4px"><span class="muted" style="font-size:0.8em">📁 Projects:</span> ${(projectsByMemory[m.id] || []).map((p: any) => `<a href="/user/projects/${p.project_id}" class="tag" style="text-decoration:none;background:#1a2235;color:#7c9cff">${escapeHtml(p.name)}</a>`).join(' ')}</div>` : ''}
          <div class="muted" style="font-size:0.78em;margin-top:4px">${t(lang, 'mem.updated_prefix')} ${new Date(m.updated_at * 1000).toISOString().slice(0,19)}</div>
        </div>`;
      }).join('')}
      <h2>${t(lang, 'mem.add_memory')}</h2>
      <form method="POST" action="/user/memories/new?mind=${mind.id}" style="max-width:600px">
        <p><label for="a11y-mem.category-1">${t(lang, 'mem.category')}</label>
          <select id="a11y-mem.category-1" name="category">${CATEGORIES.map(c => `<option value="${c}">${c}</option>`).join('')}</select>
        </p>
        <p><label for="a11y-mem.key-optional-2">${t(lang, 'mem.key_optional')}</label><input id="a11y-mem.key-optional-2" type="text" name="key"></p>
        <p><label for="a11y-mem.content-2">${t(lang, 'mem.content')}</label><textarea id="a11y-mem.content-2" name="content" rows="3" required></textarea></p>
        <p><label for="a11y-mem.tags-comma-2">${t(lang, 'mem.tags_comma')}</label><input id="a11y-mem.tags-comma-2" type="text" name="tags" placeholder="${t(lang, 'mem.tags_placeholder')}"></p>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
          <p><label for="a11y-mem.priority-2">${t(lang, 'mem.priority')}</label>
            <select id="a11y-mem.priority-2" name="priority">${PRIORITIES.map(p => `<option value="${p}">${p}</option>`).join('')}</select>
          </p>
          <p><label for="a11y-mem.source-label-3">${t(lang, 'mem.source_label')}</label>
            <select id="a11y-mem.source-label-3" name="source">
              ${SOURCES.map(s => `<option value="${s}" ${s === 'user' ? 'selected' : ''}>${s}${s === 'user' ? t(lang, 'mem.source_user_hint') : s === 'agent' ? t(lang, 'mem.source_agent_hint') : ''}</option>`).join('')}
            </select>
          </p>
        </div>
        <button type="submit">${t(lang, 'mem.store_memory')}</button>
      </form>
    `, userId, lang, await buildImpersonationBanner(req), await isAdmin(userId)));
  });

  // POST /memories/new (form)
  app.post('/user/memories/new', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = await listMinds(userId);
    const mindId = (req.query as any).mind;
    const mind = minds.find(m => m.id === mindId);
    if (!mind) return reply.redirect('/user/dashboard', 303);

    const body = req.body as any;
    const tags = (body.tags || '').split(',').map((t: string) => t.trim()).filter(Boolean);
    const result = await storeMemory(mind.id, {
      category: body.category,
      key: body.key || undefined,
      content: body.content,
      tags,
      priority: body.priority || 'normal',
      source: body.source || 'user',  // human-created via admin UI defaults to 'user'
    });
    await writeAudit(mind.id, {
      action: result.updated ? 'memory.updated' : 'memory.stored',
      target_id: result.id,
      details: { category: body.category, key: body.key || null, source: body.source || 'user', priority: body.priority || 'normal', via: 'admin_ui' },
      actor: 'human',
    });
    return reply.redirect(`/user/memories?mind=${mindId}`, 303);
  });

  // GET /memories/:id/edit
  app.get<{ Params: { id: string } }>('/user/memories/:id/edit', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const minds = await listMinds(userId);
    const mindId = (req.query as any).mind;
    const mind = minds.find(m => m.id === mindId);
    if (!mind) return reply.redirect('/user/dashboard', 303);

    // A3-8: Direct DB lookup by ID instead of loading up to 10K memories
    const mem = await getMemoryById(req.params.id);
    if (!mem || mem.mind_id !== mind.id) return reply.code(404).type('text/html').send(shell(t(lang, 'common.error'), `<div class="card err">${t(lang, 'mem.not_found')}</div>`, userId, lang));

    return reply.type('text/html').send(shell(t(lang, 'mem.edit_memory'), `
      <h1>${t(lang, 'mem.edit_memory')}</h1>
      <form method="POST" action="/user/memories/${mem.id}/update?mind=${mind.id}" style="max-width:600px">
        <p><label for="a11y-mem.category-4">${t(lang, 'mem.category')}</label>
          <select id="a11y-mem.category-4" name="category">${CATEGORIES.map(c => `<option value="${c}" ${mem.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
        </p>
        <p><label for="a11y-mem.content-3">${t(lang, 'mem.content')}</label><textarea id="a11y-mem.content-3" name="content" rows="5" required>${escapeHtml(mem.content)}</textarea></p>
        <p><label for="a11y-mem.tags-comma-3">${t(lang, 'mem.tags_comma')}</label><input id="a11y-mem.tags-comma-3" type="text" name="tags" value="${escapeHtml(mem.tags.join(', '))}"></p>
        <p><label for="a11y-mem.priority-5">${t(lang, 'mem.priority')}</label>
          <select id="a11y-mem.priority-5" name="priority">${PRIORITIES.map(p => `<option value="${p}" ${mem.priority === p ? 'selected' : ''}>${p}</option>`).join('')}</select>
        </p>
        <button type="submit">${t(lang, 'mem.update_button')}</button>
        <a class="btn secondary" href="/user/memories?mind=${mind.id}">${t(lang, 'common.cancel')}</a>
      </form>
    `, userId, lang));
  });

  // POST /memories/:id/update
  app.post<{ Params: { id: string } }>('/user/memories/:id/update', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = await listMinds(userId);
    const mindId = (req.query as any).mind;
    const mind = minds.find(m => m.id === mindId);
    if (!mind) return reply.redirect('/user/dashboard', 303);

    const body = req.body as any;
    const tags = (body.tags || '').split(',').map((t: string) => t.trim()).filter(Boolean);
    await updateMemory(mind.id, req.params.id, {
      category: body.category,
      content: body.content,
      tags,
      priority: body.priority,
    });
    return reply.redirect(`/user/memories?mind=${mindId}`, 303);
  });

  // POST /memories/:id/delete
  app.post<{ Params: { id: string } }>('/user/memories/:id/delete', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = await listMinds(userId);
    const mindId = (req.query as any).mind;
    const mind = minds.find(m => m.id === mindId);
    if (!mind) return reply.redirect('/user/dashboard', 303);
    await deleteMemory(mind.id, req.params.id);
    await writeAudit(mind.id, {
      action: 'memory.deleted',
      target_id: req.params.id,
      details: { via: 'admin_ui' },
      actor: 'human',
    });
    return reply.redirect(`/user/memories?mind=${mindId}`, 303);
  });

  // POST /memories/:id/verify — REMOVED 2026-07-01 (verify feature deleted)
  // POST /memories/:id/unverify — REMOVED 2026-07-01 (verify feature deleted)

  // ===================================================================
  // Audit Log: GET /audit
  // Transparent record of every state-changing operation.
  // ===================================================================
  app.get('/user/audit', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const minds = await listMinds(userId);
    const selectedMindId = (req.query as any).mind || minds[0]?.id;
    const actionFilter = (req.query as any).action;

    if (!selectedMindId || !minds.find((m: any) => m.id === selectedMindId)) {
      return reply.type('text/html').send(shell(t(lang, 'audit.title'), `
        <h1>${t(lang, 'audit.title')}</h1>
        <div class="card muted">${t(lang, 'audit.select_mind')}</div>
      `, userId, lang));
    }

    const mind = minds.find((m: any) => m.id === selectedMindId);
    const log = await getAuditLog(selectedMindId, 200, actionFilter);
    const mindSelect = minds.map((m: any) =>
      `<option value="${m.id}" ${m.id === selectedMindId ? 'selected' : ''}>${escapeHtml(m.name)}</option>`
    ).join('');

    // Action types for the filter dropdown
    const actionTypes = [
      'memory.stored', 'memory.updated', 'memory.deleted',
      'memory.bulk_sync', 'memory.bulk_deleted',
    ];

    return reply.type('text/html').send(shell(t(lang, 'audit.title'), `
      <h1>${t(lang, 'audit.title_with_name', { name: mind.name })}</h1>
      <form method="GET" action="/user/audit" style="display:flex;gap:10px;margin-bottom:16px">
        <select name="mind" style="width:auto" aria-label="${t(lang, 'nav.minds')}" onchange="this.form.submit()">${mindSelect}</select>
        <select name="action" style="width:auto" aria-label="${t(lang, 'audit.action')}" onchange="this.form.submit()">
          <option value="">${t(lang, 'audit.all_actions')}</option>
          ${actionTypes.map(a => `<option value="${a}" ${actionFilter === a ? 'selected' : ''}>${a}</option>`).join('')}
        </select>
      </form>
      <div class="card muted" style="font-size:0.9em">${t(lang, 'audit.entries_count', { count: String(log.length) })}</div>
      ${log.length === 0 ? `<div class="card muted">${t(lang, 'audit.no_entries_yet')}</div>` : `
<div class="table-wrap">
        <table>
          <tr><th>${t(lang, 'audit.time')}</th><th>${t(lang, 'audit.action')}</th><th>${t(lang, 'audit.target')}</th><th>${t(lang, 'audit.actor')}</th><th>${t(lang, 'audit.source_col')}</th><th>${t(lang, 'audit.details')}</th></tr>
          ${log.map((e: any) => `
            <tr>
              <td class="muted" style="white-space:nowrap">${new Date(e.created_at * 1000).toISOString().slice(0,19)}</td>
              <td><code style="font-size:0.85em">${escapeHtml(e.action)}</code></td>
              <td>${e.target_id ? `<code style="font-size:0.78em">${escapeHtml(e.target_id.slice(0, 8))}…</code>` : `<span class="muted">—</span>`}</td>
              <td><span class="badge cat">${escapeHtml(e.actor)}</span></td>
              <td class="muted" style="font-size:0.8em">${escapeHtml(e.ip || '—')}${e.user_agent ? `<br><span style="font-size:0.75em">${escapeHtml(e.user_agent.slice(0, 50))}</span>` : ''}</td>
              <td class="muted" style="font-size:0.85em">${Object.keys(e.details || {}).length > 0 ? `<code>${escapeHtml(JSON.stringify(e.details))}</code>` : '—'}</td>
            </tr>
          `).join('')}
        </table>
</div>
      `}
    `, userId, lang));
  });

  // GET /minds (list with delete option)
  app.get('/user/minds', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const minds = await listMinds(userId);
    const mindCards = (await Promise.all(minds.map(async (m: any) => {
      const stats = await getStats(m.id);
      return `
          <div class="card">
            <h2>${escapeHtml(m.name)}</h2>
            <p class="muted">${escapeHtml(m.description || '')}</p>
            <p><strong>${stats.total}</strong> ${t(lang, 'mem.x_memories')}</p>
            <p><code style="font-size:0.8em;word-break:break-all">${escapeHtml(m.mind_key.slice(0, 20))}…</code></p>
            <div style="display:flex;gap:8px">
              <a class="btn secondary" href="/user/memories?mind=${m.id}">${t(lang, 'minds.browse_memories')}</a>
              <a class="btn secondary" href="/user/minds/${m.id}/key">${t(lang, 'dash.show_key')}</a>
              <a class="btn secondary" href="/user/minds/${m.id}/edit">✏️ ${t(lang, 'common.edit')}</a>
              <form method="POST" action="/user/minds/${m.id}/delete" data-confirm="${escapeHtml(t(lang, 'minds.delete_confirm_short'))}" onsubmit="return confirm(this.dataset.confirm)">
                <button type="submit" class="danger">${t(lang, 'common.delete')}</button>
              </form>
            </div>
          </div>
        `;
    }))).join('');
    return reply.type('text/html').send(shell(t(lang, 'minds.title'), `
      <h1>${t(lang, 'dash.your_minds')}</h1>
      ${mindCards}
      <h2>${t(lang, 'dash.create_mind')}</h2>
      <form method="POST" action="/user/minds/new" style="max-width:500px">
        <p><label for="a11y-minds.name-2">${t(lang, 'minds.name')}</label><input id="a11y-minds.name-2" type="text" name="name" maxlength="100" required></p>
        <p><label for="a11y-minds.description-2">${t(lang, 'minds.description')}</label><input id="a11y-minds.description-2" type="text" name="description"></p>
        <button type="submit">${t(lang, 'common.create')}</button>
      </form>
    `, userId, lang));
  });

  // GET /user/minds/:id/edit – Edit Mind name/description
  app.get<{ Params: { id: string } }>('/user/minds/:id/edit', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const minds = await listMinds(userId);
    const mind = minds.find((m: any) => m.id === req.params.id);
    if (!mind) return reply.code(404).send(shell(t(lang, 'minds.not_found'), `<h1>${t(lang, 'minds.not_found')}</h1><p><a class="btn" href="/user/minds">${t(lang, 'nav.minds')}</a></p>`, userId, lang));
    return reply.type('text/html').send(shell(t(lang, 'common.edit') + ' · ' + mind.name, `
      <h1>✏️ ${t(lang, 'common.edit')} ${escapeHtml(mind.name)}</h1>
      <div class="card">
        <form method="POST" action="/user/minds/${mind.id}/edit" style="max-width:500px">
          <p><label for="a11y-edit-mind-name">${t(lang, 'minds.name')}</label><input id="a11y-edit-mind-name" type="text" name="name" maxlength="100" required value="${escapeHtml(mind.name)}"></p>
          <p><label for="a11y-edit-mind-desc">${t(lang, 'minds.description')}</label><input id="a11y-edit-mind-desc" type="text" name="description" maxlength="500" value="${escapeHtml(mind.description || '')}"></p>
          <div style="display:flex;gap:8px">
            <button type="submit">${t(lang, 'common.save')}</button>
            <a class="btn secondary" href="/user/minds">${t(lang, 'common.cancel') || 'Cancel'}</a>
          </div>
        </form>
      </div>
    `, userId, lang));
  });

  // POST /user/minds/:id/edit – Save Mind name/description changes
  app.post<{ Params: { id: string } }>('/user/minds/:id/edit', async (req, reply) => {
    const userId = (req as any).userId;
    const body = req.body as any;
    const name = String(body?.name || '').trim();
    const description = String(body?.description || '').trim();
    if (!name || name.length > 100) {
      return reply.redirect(`/user/minds/${req.params.id}/edit`, 303);
    }
    await updateMind(userId, req.params.id, name, description || undefined);
    return reply.redirect('/user/minds', 303);
  });

  // POST /minds/:id/delete
  app.post<{ Params: { id: string } }>('/user/minds/:id/delete', async (req, reply) => {
    const userId = (req as any).userId;
    await deleteMind(userId, req.params.id);
    return reply.redirect('/user/dashboard', 303);
  });

  // ===== Settings (Password change + Account deletion) =====
  app.get('/user/settings', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const user = await getUserById(userId);
    return reply.type('text/html').send(shell(t(lang, 'settings.title'), `
      <h1>${t(lang, 'settings.title')}</h1>
      <div class="card">
        <h2>${t(lang, 'nav.settings')}</h2>
        <p><strong>${t(lang, 'settings.email') || 'Email'}:</strong> ${escapeHtml(user?.email || '')}</p>
        <p><strong>${t(lang, 'settings.name') || 'Name'}:</strong> ${escapeHtml(user?.display_name || '—')}</p>
      </div>
      <div class="card">
        <h2>${t(lang, 'settings.tools')}</h2>
        <p><a class="btn" href="/import">📥 ${t(lang, 'settings.import_hint').split('.')[0]}</a></p>
        <p class="muted" style="margin-top:6px;font-size:0.88em">${t(lang, 'settings.import_hint')}</p>
        <p class="muted" style="font-size:0.85em">${t(lang, 'settings.tampermonkey_hint')}</p>
      </div>
      <div class="card">
        <h2>${t(lang, 'settings.change_password')}</h2>
        <form method="POST" action="/user/settings/password" style="max-width:400px">
          <p><label for="settings-old-pw">${t(lang, 'settings.current_password') || 'Current Password'}</label><input type="password" id="settings-old-pw" name="old_password" required autocomplete="current-password"></p>
          <p><label for="settings-new-pw">${t(lang, 'settings.new_password_min')}</label><input type="password" id="settings-new-pw" name="new_password" required minlength="6" autocomplete="new-password"></p>
          <p><label for="settings-confirm-pw">${t(lang, 'settings.confirm_password_new')}</label><input type="password" id="settings-confirm-pw" name="confirm_password" required autocomplete="new-password"></p>
          <button type="submit">${t(lang, 'settings.change_password')}</button>
        </form>
      </div>
      <div class="card err" style="border-color:var(--err)">
        <h2>⚠️ ${t(lang, 'settings.danger_zone')}</h2>
        <p>${t(lang, 'settings.delete_account_desc')}</p>
        <form method="POST" action="/user/settings/delete-account" style="max-width:400px;margin-top:12px" data-confirm="${escapeHtml(t(lang, 'settings.delete_account_confirm'))}" onsubmit="return confirm(this.dataset.confirm)">
          <p><label for="a11y-settings.delete-account-passwo-2">${t(lang, 'settings.delete_account_password')}</label><input id="a11y-settings.delete-account-passwo-2" type="password" name="password" required></p>
          <p><label for="a11y-settings.delete-account-confir-2">${t(lang, 'settings.delete_account_confirm')}</label><input id="a11y-settings.delete-account-confir-2" type="text" name="confirm_text" required pattern="DELETE" placeholder="DELETE"></p>
          <button type="submit" class="danger">${t(lang, 'settings.delete_account_btn')}</button>
        </form>
      </div>
    `, userId, lang));
  });

  app.post('/user/settings/password', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const body = req.body as any;
    if (!body.new_password || body.new_password.length < 6) {
      return reply.type('text/html').send(shell(t(lang, 'settings.title'), '<div class="card err">' + escapeHtml(t(lang, 'settings.new_password_min') || 'Password must be at least 6 characters.') + '</div><a class="btn" href="/user/settings">' + escapeHtml(t(lang, 'common.back') || 'Back') + '</a>', userId, lang));
    }
    if (body.new_password !== body.confirm_password) {
      return reply.type('text/html').send(shell(t(lang, 'settings.title'), '<div class="card err">' + escapeHtml(t(lang, 'settings.password_mismatch') || 'Passwords do not match.') + '</div><a class="btn" href="/user/settings">' + escapeHtml(t(lang, 'common.back') || 'Back') + '</a>', userId, lang));
    }
    const ok = await changePassword(userId, body.old_password, body.new_password);
    if (!ok) {
      return reply.type('text/html').send(shell(t(lang, 'settings.title'), '<div class="card err">' + escapeHtml(t(lang, 'settings.password_wrong') || 'Current password is incorrect.') + '</div><a class="btn" href="/user/settings">' + escapeHtml(t(lang, 'common.back') || 'Back') + '</a>', userId, lang));
    }
    return reply.type('text/html').send(shell(t(lang, 'settings.title'), '<div class="card ok">✅ ' + escapeHtml(t(lang, 'settings.password_changed') || 'Password changed successfully.') + '</div><a class="btn" href="/user/dashboard">' + escapeHtml(t(lang, 'nav.dashboard')) + '</a>', userId, lang));
  });

  // POST /settings/delete-account — Self-service account deletion
  app.post('/user/settings/delete-account', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const body = req.body as any;

    // Verify password
    const user = (await pool.query(`SELECT * FROM users WHERE id = $1`, [userId])).rows[0] as any;
    if (!user) return reply.redirect('/user/logout', 303);
    const bcrypt = await import('bcryptjs');
    if (!(await bcrypt.compare(body.password || '', user.password_hash))) {
      return reply.type('text/html').send(shell(t(lang, 'settings.title'), '<div class="card err">' + escapeHtml(t(lang, 'settings.password_wrong') || 'Current password is incorrect.') + '</div><a class="btn" href="/user/settings">' + escapeHtml(t(lang, 'common.back') || 'Back') + '</a>', userId, lang));
    }

    // Verify confirmation text
    if (body.confirm_text !== 'DELETE') {
      return reply.type('text/html').send(shell(t(lang, 'settings.title'), '<div class="card err">' + escapeHtml(t(lang, 'settings.delete_account_confirm')) + '</div><a class="btn" href="/user/settings">' + escapeHtml(t(lang, 'common.back') || 'Back') + '</a>', userId, lang));
    }

    // Don't allow admin to delete themselves if they're the only admin
    const { isAdmin } = await import('../db/index.js');
    if (await isAdmin(userId)) {
      const adminCount = ((await pool.query(`SELECT COUNT(*) as c FROM users WHERE is_admin = 1`, [])).rows[0] as any).c;
      if (adminCount <= 1) {
        return reply.type('text/html').send(shell(t(lang, 'settings.title'), '<div class="card err">' + escapeHtml(t(lang, 'settings.last_admin') || 'Cannot delete the last admin account.') + '</div><a class="btn" href="/user/settings">' + escapeHtml(t(lang, 'common.back') || 'Back') + '</a>', userId, lang));
      }
    }

    // Delete the account — cascading FK deletes all minds, memories, chat, etc.
    const { deleteUserAdmin } = await import('../db/index.js');
    await deleteUserAdmin(userId);

    // Clear session cookie and redirect to landing page
    reply.clearCookie(SESSION_COOKIE, { path: '/', secure: process.env.NODE_ENV !== 'test', sameSite: 'strict' });
    return reply.type('text/html').send(`<!doctype html><html lang="${lang}"${isRTL(lang) ? ' dir="rtl"' : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#0a0c10"><meta http-equiv="refresh" content="3;url=/"></head><body style="background:#0a0c10;color:#e6e9ef;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh"><div style="text-align:center"><h1>✅ ${escapeHtml(t(lang, 'settings.deleted'))}</h1><p>${escapeHtml(t(lang, 'common.redirecting') || 'Redirecting...')}</p></div></body></html>`);
  });

  // ===== Agent Task Management =====

  // Ensure agent_tasks table exists
  // (agent_tasks table is created by schema-postgres.sql on startup, so the
  // idempotent CREATE TABLE IF NOT EXISTS that lived here in the SQLite version
  // is no longer needed.)

  // GET /tasks – List all tasks for all minds (or filter by mind)
  app.get('/user/tasks', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const minds = await listMinds(userId);

    if (minds.length === 0) return reply.redirect('/user/dashboard', 303);

    const selectedMind = (req.query as any).mind || 'all'; // default: show all
    const statusFilter = (req.query as any).status || '';

    // Build query: either all minds of this user, or a specific one
    const mindIds = minds.map((m: any) => m.id);
    let sql: string;
    const params: any[] = [];
    if (selectedMind === 'all') {
      const placeholders = mindIds.map((_, i) => `$${i + 1}`).join(',');
      sql = `SELECT * FROM agent_tasks WHERE mind_id IN (${placeholders})`;
      params.push(...mindIds);
    } else {
      sql = 'SELECT * FROM agent_tasks WHERE mind_id = $1';
      params.push(selectedMind);
    }
    if (statusFilter) { sql += ` AND status = $${params.length + 1}`; params.push(statusFilter); }
    sql += ' ORDER BY CASE priority WHEN \'critical\' THEN 0 WHEN \'high\' THEN 1 WHEN \'normal\' THEN 2 WHEN \'low\' THEN 3 ELSE 2 END, created_at DESC';
    const { rows: taskRows } = await pool.query(sql, params);
    const tasks = taskRows as any[];

    // Index minds for quick lookup
    const mindById = new Map(minds.map((m: any) => [m.id, m]));

    const pending = tasks.filter(t => t.status === 'pending').length;
    const inProgress = tasks.filter(t => t.status === 'in_progress').length;
    const done = tasks.filter(t => t.status === 'done').length;

    const mindSelect = `<option value="all" ${selectedMind === 'all' ? 'selected' : ''}>${t(lang, 'tasks.all_minds_count', { count: String(mindIds.length) })}</option>`
      + minds.map((m: any) =>
        `<option value="${m.id}" ${m.id === selectedMind ? 'selected' : ''}>${escapeHtml(m.name)}</option>`
      ).join('');

    const statusColors: Record<string, string> = {
      pending: '#fbbf24', in_progress: '#7c9cff', done: '#4ade80', cancelled: '#8b94a3',
    };
    const statusLabels: Record<string, string> = {
      pending: `⏳ ${t(lang, 'tasks.pending')}`,
      in_progress: `🔄 ${t(lang, 'tasks.in_progress')}`,
      done: `✅ ${t(lang, 'tasks.done')}`,
      cancelled: `❌ ${t(lang, 'tasks.cancelled')}`,
    };

    const tasksHtml = tasks.length === 0
      ? `<p class="muted" style="text-align:center;padding:40px">${t(lang, 'tasks.no_tasks_full')}</p>`
      : tasks.map((tk: any) => {
        const tm = mindById.get(tk.mind_id);
        return `
        <div class="card" style="margin-bottom:8px;border-inline-start:4px solid ${statusColors[tk.status] || '#8b94a3'}">
          <div style="display:flex;justify-content:space-between;align-items:start;gap:12px">
            <div style="flex:1">
              <div style="display:flex;gap:8px;align-items:center;margin-bottom:4px;flex-wrap:wrap">
                <span class="badge ${tk.priority}">${tk.priority}</span>
                <span style="color:${statusColors[tk.status]};font-size:0.85em;font-weight:600">${statusLabels[tk.status] || tk.status}</span>
                ${tm ? `<span class="badge cat" title="${t(lang, 'tasks.mind_badge')}">🧠 ${escapeHtml(tm.name)}</span>` : ''}
                ${tk.due_at ? `<span class="muted" style="font-size:0.78em">${t(lang, 'tasks.due_label')} ${new Date(tk.due_at * 1000).toISOString().slice(0,10)}</span>` : ''}
              </div>
              <strong>${escapeHtml(tk.title)}</strong>
              ${tk.description ? `<p class="muted" style="margin:4px 0 0;font-size:0.9em;white-space:pre-wrap">${escapeHtml(tk.description)}</p>` : ''}
              <div class="muted" style="font-size:0.78em;margin-top:4px">${t(lang, 'tasks.created_label')} ${new Date(tk.created_at * 1000).toISOString().slice(0,16)}${tk.completed_at ? ' · ' + t(lang, 'tasks.completed_label') + ' ' + new Date(tk.completed_at * 1000).toISOString().slice(0,16) : ''}</div>
            </div>
            <div style="display:flex;gap:4px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end">
              ${tk.status === 'pending' ? `<form method="POST" action="/user/tasks/${tk.id}/status?mind=${tk.mind_id}" style="display:inline"><input type="hidden" name="status" value="in_progress"><button type="submit" class="btn secondary">${t(lang, 'tasks.start')}</button></form>` : ''}
              ${tk.status === 'in_progress' ? `<form method="POST" action="/user/tasks/${tk.id}/status?mind=${tk.mind_id}" style="display:inline"><input type="hidden" name="status" value="done"><button type="submit" style="background:#4ade80;color:#000">${t(lang, 'tasks.done')}</button></form>` : ''}
              ${tk.status !== 'done' && tk.status !== 'cancelled' ? `<form method="POST" action="/user/tasks/${tk.id}/status?mind=${tk.mind_id}" style="display:inline"><input type="hidden" name="status" value="cancelled"><button type="submit" class="btn secondary">${t(lang, 'tasks.cancel')}</button></form>` : ''}
              ${tk.status === 'done' || tk.status === 'cancelled' ? `<form method="POST" action="/user/tasks/${tk.id}/status?mind=${tk.mind_id}" style="display:inline"><input type="hidden" name="status" value="pending"><button type="submit" class="btn secondary">${t(lang, 'tasks.reopen')}</button></form>` : ''}
              <a class="btn secondary" href="/user/tasks/${tk.id}/edit?mind=${tk.mind_id}">${t(lang, 'common.edit')}</a>
              <form method="POST" action="/user/tasks/${tk.id}/delete?mind=${tk.mind_id}" style="display:inline" data-confirm="${escapeHtml(t(lang, 'tasks.delete_confirm'))}" onsubmit="return confirm(this.dataset.confirm)">
                <button type="submit" class="danger">${t(lang, 'tasks.del_button')}</button>
              </form>
            </div>
          </div>
        </div>
      `;
      }).join('');

    // For "Add Task" form, default to first mind if "all" is selected
    const addTaskMindId = selectedMind === 'all' ? minds[0].id : selectedMind;

    return reply.type('text/html').send(shell(t(lang, 'tasks.title'), `
      <h1>${t(lang, 'tasks.title')}</h1>
      <div class="grid3" style="margin-bottom:16px">
        <div class="card" style="text-align:center"><strong style="color:#fbbf24">${pending}</strong><br><span class="muted" style="font-size:0.85em">${t(lang, 'tasks.pending')}</span></div>
        <div class="card" style="text-align:center"><strong style="color:#7c9cff">${inProgress}</strong><br><span class="muted" style="font-size:0.85em">${t(lang, 'tasks.in_progress')}</span></div>
        <div class="card" style="text-align:center"><strong style="color:#4ade80">${done}</strong><br><span class="muted" style="font-size:0.85em">${t(lang, 'tasks.done')}</span></div>
      </div>
      <form method="GET" action="/user/tasks" style="display:flex;gap:10px;margin-bottom:16px;flex-wrap:wrap">
        <select name="mind" style="width:auto;min-height:44px" aria-label="${t(lang, 'tasks.mind_badge')}">${mindSelect}</select>
        <select name="status" style="width:auto;min-height:44px" aria-label="${t(lang, 'tasks.status')}">
          <option value="" ${!statusFilter ? 'selected' : ''}>${t(lang, 'tasks.filter_all')}</option>
          <option value="pending" ${statusFilter === 'pending' ? 'selected' : ''}>${t(lang, 'tasks.pending')}</option>
          <option value="in_progress" ${statusFilter === 'in_progress' ? 'selected' : ''}>${t(lang, 'tasks.in_progress')}</option>
          <option value="done" ${statusFilter === 'done' ? 'selected' : ''}>${t(lang, 'tasks.done')}</option>
          <option value="cancelled" ${statusFilter === 'cancelled' ? 'selected' : ''}>${t(lang, 'tasks.cancelled')}</option>
        </select>
        <button type="submit">${t(lang, 'tasks.filter')}</button>
      </form>
      ${tasksHtml}
      <h2>${t(lang, 'tasks.add')}</h2>
      <form method="POST" action="/user/tasks/new?mind=${addTaskMindId}" style="max-width:600px">
        <p><label for="a11y-tasks.title-label-2">${t(lang, 'tasks.title_label')}</label><input id="a11y-tasks.title-label-2" type="text" name="title" required></p>
        <p><label for="a11y-tasks.description-optional-2">${t(lang, 'tasks.description_optional')}</label><textarea id="a11y-tasks.description-optional-2" name="description" rows="2"></textarea></p>
        <div style="display:flex;gap:12px">
          <div style="flex:1"><label for="a11y-tasks.priority-6">${t(lang, 'tasks.priority')}</label>
            <select id="a11y-tasks.priority-6" name="priority">
              <option value="normal">${t(lang, 'tasks.priority_normal')}</option>
              <option value="critical">${t(lang, 'tasks.priority_critical')}</option>
              <option value="high">${t(lang, 'tasks.priority_high')}</option>
              <option value="low">${t(lang, 'tasks.priority_low')}</option>
            </select>
          </div>
          <div style="flex:1"><label for="a11y-tasks.due-date-optional-2">${t(lang, 'tasks.due_date_optional')}</label><input id="a11y-tasks.due-date-optional-2" type="date" name="due_date"></div>
        </div>
        <p style="margin-top:12px"><button type="submit">${t(lang, 'tasks.create_task')}</button></p>
      </form>
    `, userId, lang));
  });

  // POST /tasks/new – Create task via form
  app.post('/user/tasks/new', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = await listMinds(userId);
    const mindId = (req.query as any).mind;
    const mind = minds.find(m => m.id === mindId);
    if (!mind) return reply.redirect('/user/dashboard', 303);

    const body = req.body as any;
    if (!body?.title) return reply.redirect(`/user/tasks`, 303);

    const { randomUUID } = await import('node:crypto');
    const id = randomUUID();
    const now = Math.floor(Date.now() / 1000);
    const dueAt = body.due_date ? Math.floor(new Date(body.due_date).getTime() / 1000) : null;

    await pool.query('INSERT INTO agent_tasks (id, mind_id, title, description, status, priority, due_at, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
      [id, mind.id, body.title.trim(), body.description?.trim() || null, 'pending', body.priority || 'normal', dueAt, now, now]);
    return reply.redirect(`/user/tasks`, 303);
  });

  // POST /tasks/:id/status – Change task status
  app.post<{ Params: { id: string } }>('/user/tasks/:id/status', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = await listMinds(userId);
    const mindId = (req.query as any).mind;
    const mind = minds.find(m => m.id === mindId);
    if (!mind) return reply.redirect('/user/dashboard', 303);

    const body = req.body as any;
    const newStatus = body?.status;
    if (!['pending', 'in_progress', 'done', 'cancelled'].includes(newStatus)) {
      return reply.redirect(`/user/tasks`, 303);
    }

    const now = Math.floor(Date.now() / 1000);
    const completedAt = newStatus === 'done' ? now : null;
    await pool.query('UPDATE agent_tasks SET status = $1, updated_at = $2, completed_at = COALESCE($3, completed_at) WHERE id = $4 AND mind_id = $5',
      [newStatus, now, completedAt, req.params.id, mind.id]);
    return reply.redirect(`/user/tasks`, 303);
  });

  // GET /tasks/:id/edit – Edit task form
  app.get<{ Params: { id: string } }>('/user/tasks/:id/edit', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const minds = await listMinds(userId);
    const mindId = (req.query as any).mind;
    const mind = minds.find(m => m.id === mindId);
    if (!mind) return reply.redirect('/user/dashboard', 303);

    const task = (await pool.query(`SELECT * FROM agent_tasks WHERE id = $1 AND mind_id = $2`, [req.params.id, mind.id])).rows[0] as any;
    if (!task) return reply.type('text/html').send(shell(t(lang, 'common.error'), `<div class="card err">${t(lang, 'tasks.not_found')}</div>`, userId, lang));

    const dueDate = task.due_at ? new Date(task.due_at * 1000).toISOString().slice(0, 10) : '';

    const priorityLabels: Record<string, string> = {
      critical: t(lang, 'tasks.priority_critical'),
      high: t(lang, 'tasks.priority_high'),
      normal: t(lang, 'tasks.priority_normal'),
      low: t(lang, 'tasks.priority_low'),
    };
    const statusLabels: Record<string, string> = {
      pending: t(lang, 'tasks.pending'),
      in_progress: t(lang, 'tasks.in_progress'),
      done: t(lang, 'tasks.done'),
      cancelled: t(lang, 'tasks.cancelled'),
    };

    return reply.type('text/html').send(shell(t(lang, 'tasks.edit_task_title'), `
      <h1>${t(lang, 'tasks.edit_task_title')}</h1>
      <form method="POST" action="/user/tasks/${task.id}/update?mind=${mind.id}" style="max-width:600px">
        <p><label for="a11y-tasks.title-label-3">${t(lang, 'tasks.title_label')}</label><input id="a11y-tasks.title-label-3" type="text" name="title" value="${escapeHtml(task.title)}" required></p>
        <p><label for="a11y-tasks.description-2">${t(lang, 'tasks.description')}</label><textarea id="a11y-tasks.description-2" name="description" rows="3">${escapeHtml(task.description || '')}</textarea></p>
        <div style="display:flex;gap:12px">
          <div style="flex:1"><label for="a11y-tasks.priority-7">${t(lang, 'tasks.priority')}</label>
            <select id="a11y-tasks.priority-7" name="priority">
              ${['critical','high','normal','low'].map(p => `<option value="${p}" ${task.priority === p ? 'selected' : ''}>${priorityLabels[p]}</option>`).join('')}
            </select>
          </div>
          <div style="flex:1"><label for="a11y-tasks.status-8">${t(lang, 'tasks.status')}</label>
            <select id="a11y-tasks.status-8" name="status">
              ${['pending','in_progress','done','cancelled'].map(s => `<option value="${s}" ${task.status === s ? 'selected' : ''}>${statusLabels[s]}</option>`).join('')}
            </select>
          </div>
          <div style="flex:1"><label for="a11y-tasks.due-date-label-2">${t(lang, 'tasks.due_date_label')}</label><input id="a11y-tasks.due-date-label-2" type="date" name="due_date" value="${dueDate}"></div>
        </div>
        <p style="margin-top:12px">
          <button type="submit">${t(lang, 'tasks.update_button')}</button>
          <a class="btn secondary" href="/user/tasks?mind=${mind.id}">${t(lang, 'common.cancel')}</a>
        </p>
      </form>
    `, userId, lang));
  });

  // POST /tasks/:id/update – Save edited task
  app.post<{ Params: { id: string } }>('/user/tasks/:id/update', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = await listMinds(userId);
    const mindId = (req.query as any).mind;
    const mind = minds.find(m => m.id === mindId);
    if (!mind) return reply.redirect('/user/dashboard', 303);

    const body = req.body as any;
    const now = Math.floor(Date.now() / 1000);
    const dueAt = body.due_date ? Math.floor(new Date(body.due_date).getTime() / 1000) : null;
    const completedAt = body.status === 'done' ? now : null;

    await pool.query('UPDATE agent_tasks SET title = $1, description = $2, priority = $3, status = $4, due_at = $5, updated_at = $6, completed_at = COALESCE($7, completed_at) WHERE id = $8 AND mind_id = $9',
      [body.title?.trim(), body.description?.trim() || null, body.priority || 'normal', body.status || 'pending', dueAt, now, completedAt, req.params.id, mind.id]);
    return reply.redirect(`/user/tasks`, 303);
  });

  // POST /tasks/:id/delete – Delete task
  app.post<{ Params: { id: string } }>('/user/tasks/:id/delete', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = await listMinds(userId);
    const mindId = (req.query as any).mind;
    const mind = minds.find(m => m.id === mindId);
    if (!mind) return reply.redirect('/user/dashboard', 303);

    await pool.query(`DELETE FROM agent_tasks WHERE id = $1 AND mind_id = $2`, [req.params.id, mind.id]);
    return reply.redirect(`/user/tasks`, 303);
  });

  // ===== Forgot Password =====
  app.get('/user/forgot-password', async (req, reply) => {
    const lang = detectLang(req);
    const smtpOk = isSmtpConfigured();
    return reply.type('text/html').send(shell(t(lang, 'forgot.title'), `
      <h1>${t(lang, 'forgot.title')}</h1>
      ${!smtpOk ? `<div class="card warn">${t(lang, 'forgot.smtp_warning')}</div>` : ''}
      <form method="POST" action="/user/forgot-password" style="max-width:400px">
        <p><label for="a11y-auth.email-2">${t(lang, 'auth.email')}</label><input id="a11y-auth.email-2" type="email" name="email" required></p>
        <button type="submit" ${!smtpOk ? 'disabled' : ''}>${t(lang, 'forgot.send_reset_link')}</button>
      </form>
      <p class="muted" style="margin-top:14px"><a href="/user/login" style="color:var(--acc)">${t(lang, 'forgot.back_to_login')}</a></p>
    `, undefined, lang));
  });

  // D5-14: In-memory rate limit for forgot-password (5 req/min/IP)
  const forgotPwRateLimit = new Map<string, { count: number; resetAt: number }>();
  setInterval(() => { const n = Date.now(); for (const [k,v] of forgotPwRateLimit) { if (n > v.resetAt) forgotPwRateLimit.delete(k); } }, 60_000).unref();

  app.post('/user/forgot-password', async (req, reply) => {
    // D5-14: Rate limit forgot-password to prevent email bombing
    const fpIp = req.ip || 'unknown';
    const fpNow = Date.now();
    const fpEntry = forgotPwRateLimit.get(fpIp);
    if (!fpEntry || fpNow > fpEntry.resetAt) {
      forgotPwRateLimit.set(fpIp, { count: 1, resetAt: fpNow + 60_000 });
    } else {
      fpEntry.count++;
      if (fpEntry.count > 5) {
        reply.header('Retry-After', '60');
        return reply.code(429).type('text/html').send('Too many requests. Try again later.');
      }
    }

    const lang = detectLang(req);
    const parsed = ForgotPwSchema.safeParse(req.body);
    if (!parsed.success) return reply.redirect('/user/forgot-password', 303);
    const email = parsed.data.email;
    const token = await createPasswordReset(email);
    if (token) {
      const baseUrl = process.env.BASE_URL || `https://${req.hostname}`;
      const resetLink = `${baseUrl}/user/reset-password?token=${token}`;
      const sent = await sendPasswordResetEmail(email, resetLink, lang);
      if (sent) {
        return reply.type('text/html').send(shell(t(lang, 'forgot.title'), `<div class="card ok">${t(lang, 'forgot.reset_sent')}</div>`, undefined, lang));
      }
    }
    // Don't reveal if email exists or not
    return reply.type('text/html').send(shell(t(lang, 'forgot.title'), `<div class="card ok">${t(lang, 'auth.reset_sent')}</div>`, undefined, lang));
  });

  // GET /reset-password?token=XXX
  app.get('/user/reset-password', async (req, reply) => {
    const lang = detectLang(req);
    const token = (req.query as any).token;
    if (!token) return reply.redirect('/user/forgot-password', 303);
    const reset = await verifyPasswordReset(token);
    if (!reset) {
      return reply.type('text/html').send(shell(t(lang, 'auth.reset_password'), `<div class="card err">${t(lang, 'reset.invalid_link')}</div><a class="btn" href="/user/forgot-password">${t(lang, 'reset.request_new')}</a>`, undefined, lang));
    }
    return reply.type('text/html').send(shell(t(lang, 'auth.reset_password'), `
      <h1>${t(lang, 'auth.reset_password')}</h1>
      <form method="POST" action="/user/reset-password" style="max-width:400px">
        <input type="hidden" name="token" value="${escapeHtml(token)}">
<p><label for="reset-new-pw">${t(lang, 'reset.new_password_min')}</label><input type="password" id="reset-new-pw" name="new_password" required minlength="6" autocomplete="new-password"></p>
        <p><label for="reset-confirm-pw">${t(lang, 'auth.confirm_password')}</label><input type="password" id="reset-confirm-pw" name="confirm_password" required autocomplete="new-password"></p>
        <button type="submit">${t(lang, 'auth.reset_password')}</button>
      </form>
    `, undefined, lang));
  });

  app.post('/user/reset-password', async (req, reply) => {
    const lang = detectLang(req);
    const parsed = ResetPwSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.type('text/html').send(shell(t(lang, 'auth.reset_password'), `<div class="card err">${t(lang, 'reset.invalid_link')}</div><a class="btn" href="/user/forgot-password">${t(lang, 'reset.request_new')}</a>`, undefined, lang));
    }
    const { token, new_password, confirm_password } = parsed.data;
    if (new_password !== confirm_password) {
      return reply.type('text/html').send(shell(t(lang, 'auth.reset_password'), `<div class="card err">${t(lang, 'settings.password_mismatch')}</div>`, undefined, lang));
    }
    const ok = await usePasswordReset(token, new_password);
    if (!ok) {
      return reply.type('text/html').send(shell(t(lang, 'auth.reset_password'), `<div class="card err">${t(lang, 'reset.invalid_token')}</div>`, undefined, lang));
    }
    return reply.type('text/html').send(shell(t(lang, 'auth.reset_password'), `<div class="card ok">${t(lang, 'reset.success')}</div><a class="btn" href="/user/login">${t(lang, 'auth.login')}</a>`, undefined, lang));
  });

  // ===== User Management (admin) =====
  app.get('/user/admin/users', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    // First registered user = admin
    const users = await listAllUsers();
    const isFirst = users.length > 0 && users[0].id === userId;
    if (!isFirst) {
      return reply.type('text/html').send(shell(t(lang, 'admin.access_required'), `<div class="card err">${t(lang, 'admin.access_required')}</div>`, userId, lang));
    }
    const usersHtml = users.map((u: any, i: number) => `
      <tr>
        <td>${i === 0 ? '👑 ' : ''}${escapeHtml(u.email)}</td>
        <td>${escapeHtml(u.display_name || '')}</td>
        <td>${u.mind_count}</td>
        <td>${u.memory_count}</td>
        <td class="muted">${new Date(u.created_at * 1000).toISOString().slice(0, 10)}</td>
      </tr>
    `).join('');
    return reply.type('text/html').send(shell(t(lang, 'admin.user_management_title'), `
      <h1>${t(lang, 'admin.user_management_title')}</h1>
<div class="table-wrap">
      <table>
        <tr><th>${t(lang, 'auth.email')}</th><th>${t(lang, 'settings.name')}</th><th>${t(lang, 'nav.minds')}</th><th>${t(lang, 'nav.memories')}</th><th>${t(lang, 'admin.th_registered')}</th></tr>
        ${usersHtml}
      </table>
</div>
    `, userId, lang));
  });

  // ===== Script Management (User-level, shared across all minds) =====

  // GET /scripts — list all scripts for the logged-in user
  app.get('/user/scripts', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const { rows: scripts } = await pool.query(
      `SELECT name, description, language, length(content) as size,
              created_at, updated_at
       FROM agent_scripts WHERE user_id = $1
       ORDER BY name`,
      [userId]
    );

    const scriptsHtml = scripts.length === 0
      ? `<p class="muted" style="text-align:center;padding:40px">${t(lang, 'scripts.no_scripts_body')}</p>`
      : scripts.map((s: any) => `
        <div class="card" style="margin-bottom:8px">
          <div style="display:flex;justify-content:space-between;align-items:start;gap:12px">
            <div style="flex:1">
              <div style="display:flex;gap:8px;align-items:center;margin-bottom:4px;flex-wrap:wrap">
                <span class="badge cat">${s.language}</span>
                <strong style="font-family:monospace">${escapeHtml(s.name)}</strong>
                <span class="muted" style="font-size:0.78em">${s.size} ${t(lang, 'scripts.bytes')}</span>
              </div>
              ${s.description ? `<p class="muted" style="margin:4px 0 0;font-size:0.9em">${escapeHtml(s.description)}</p>` : ''}
              <div class="muted" style="font-size:0.78em;margin-top:4px">${t(lang, 'mem.created_prefix')} ${new Date(s.created_at * 1000).toISOString().slice(0,16)} · ${t(lang, 'mem.updated_prefix')} ${new Date(s.updated_at * 1000).toISOString().slice(0,16)}</div>
            </div>
            <div style="display:flex;gap:4px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end">
              <a class="btn secondary" href="/user/scripts/${encodeURIComponent(s.name)}/edit">${t(lang, 'common.edit')}</a>
              <a class="btn secondary" href="/user/scripts/${encodeURIComponent(s.name)}/view">${t(lang, 'comp.view')}</a>
              <form method="POST" action="/user/scripts/${encodeURIComponent(s.name)}/delete" style="display:inline" data-confirm="${escapeHtml(t(lang, 'scripts.delete_confirm'))}" onsubmit="return confirm(this.dataset.confirm)">
                <button type="submit" class="danger">${t(lang, 'scripts.del_button')}</button>
              </form>
            </div>
          </div>
        </div>
      `).join('');

    return reply.type('text/html').send(shell(t(lang, 'scripts.title'), `
      <h1>${t(lang, 'scripts.script_store_title')}</h1>
      <p class="muted">${t(lang, 'scripts.intro')}</p>
      <div style="margin:12px 0">
        <a class="btn" href="/user/scripts/new">${t(lang, 'scripts.add')}</a>
        <a class="btn secondary" href="/user/scripts/import">${t(lang, 'scripts.import')}</a>
      </div>
      ${scriptsHtml}
    `, userId, lang));
  });

  // GET /scripts/new — form to create a new script
  app.get('/user/scripts/new', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    return reply.type('text/html').send(shell(t(lang, 'scripts.new_script_title'), `
      <h1>${t(lang, 'scripts.add')}</h1>
      <form method="POST" action="/user/scripts/new" style="max-width:800px">
        <p><label for="a11y-scripts.name-2">${t(lang, 'scripts.name')} <span class="muted">${t(lang, 'scripts.name_hint')}</span></label><input id="a11y-scripts.name-2" type="text" name="name" required pattern="[a-zA-Z0-9._-]+" maxlength="128" placeholder="worker.sh" style="width:300px"></p>
        <p><label for="a11y-scripts.description-optional-2">${t(lang, 'scripts.description_optional')}</label><input id="a11y-scripts.description-optional-2" type="text" name="description" maxlength="1024" placeholder="${t(lang, 'scripts.description_placeholder')}"></p>
        <p><label for="a11y-scripts.language-9">${t(lang, 'scripts.language')}</label>
          <select id="a11y-scripts.language-9" name="language" style="width:auto">
            <option value="bash">bash</option>
            <option value="python">python</option>
            <option value="text">text</option>
          </select>
        </p>
        <p><label for="a11y-scripts.content-2">${t(lang, 'scripts.content')}</label><textarea id="a11y-scripts.content-2" name="content" rows="20" required style="font-family:monospace;font-size:0.9em" placeholder="${t(lang, 'scripts.content_placeholder')}"></textarea></p>
        <p><button type="submit">${t(lang, 'scripts.save_script')}</button> <a class="btn secondary" href="/user/scripts">${t(lang, 'common.cancel')}</a></p>
      </form>
    `, userId, lang));
  });

  // POST /scripts/new — save new script
  app.post('/user/scripts/new', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const body = req.body as any;
    if (!body?.name || !body?.content) return reply.redirect('/user/scripts', 303);
    const name = String(body.name).trim();
    if (!/^[a-zA-Z0-9._-]+$/.test(name)) return reply.redirect('/user/scripts', 303);
    const language = ['bash', 'python', 'text'].includes(body.language) ? body.language : 'bash';
    const description = body.description ? String(body.description).slice(0, 1024) : null;
    const now = Math.floor(Date.now() / 1000);
    try {
      await pool.query('INSERT INTO agent_scripts (user_id, name, content, description, language, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [userId, name, String(body.content), description, language, now, now]);
    } catch (e: any) {
      return reply.type('text/html').send(shell(t(lang, 'common.error'), `<div class="card err">${t(lang, 'scripts.failed_save')}</div><p><a class="btn" href="/user/scripts">${t(lang, 'common.back')}</a></p>`, userId, lang));
    }
    return reply.redirect('/user/scripts', 303);
  });

  // GET /scripts/:name/edit — edit a script
  app.get<{ Params: { name: string } }>('/user/scripts/:name/edit', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const script = (await pool.query(`SELECT * FROM agent_scripts WHERE user_id = $1 AND name = $2`, [userId, req.params.name])).rows[0] as any;
    if (!script) return reply.type('text/html').send(shell(t(lang, 'common.error'), `<div class="card err">${t(lang, 'scripts.not_found')}</div>`, userId, lang));
    return reply.type('text/html').send(shell(t(lang, 'scripts.edit_title'), `
      <h1>${t(lang, 'scripts.edit_script_title', { name: script.name })}</h1>
      <form method="POST" action="/user/scripts/${encodeURIComponent(script.name)}/edit" style="max-width:800px">
        <p><label for="a11y-scripts.name-3">${t(lang, 'scripts.name')}</label><input id="a11y-scripts.name-3" type="text" value="${escapeHtml(script.name)}" disabled style="width:300px;background:#1a1f2a"></p>
        <p><label for="a11y-scripts.description-2">${t(lang, 'scripts.description')}</label><input id="a11y-scripts.description-2" type="text" name="description" value="${escapeHtml(script.description || '')}" maxlength="1024"></p>
        <p><label for="a11y-scripts.language-10">${t(lang, 'scripts.language')}</label>
          <select id="a11y-scripts.language-10" name="language" style="width:auto">
            ${['bash', 'python', 'text'].map(l => `<option value="${l}" ${script.language === l ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </p>
        <p><label for="a11y-scripts.content-3">${t(lang, 'scripts.content')}</label><textarea id="a11y-scripts.content-3" name="content" rows="20" required style="font-family:monospace;font-size:0.9em">${escapeHtml(script.content)}</textarea></p>
        <p><button type="submit">${t(lang, 'scripts.save_button')}</button> <a class="btn secondary" href="/user/scripts">${t(lang, 'common.cancel')}</a></p>
      </form>
    `, userId, lang));
  });

  // POST /scripts/:name/edit — save edited script
  app.post<{ Params: { name: string } }>('/user/scripts/:name/edit', async (req, reply) => {
    const userId = (req as any).userId;
    const body = req.body as any;
    if (!body?.content) return reply.redirect('/user/scripts', 303);
    const language = ['bash', 'python', 'text'].includes(body.language) ? body.language : 'bash';
    const description = body.description ? String(body.description).slice(0, 1024) : null;
    const now = Math.floor(Date.now() / 1000);
    await pool.query('UPDATE agent_scripts SET content = $1, description = $2, language = $3, updated_at = $4 WHERE user_id = $5 AND name = $6',
      [String(body.content), description, language, now, userId, req.params.name]);
    return reply.redirect('/user/scripts', 303);
  });

  // GET /scripts/:name/view — view script content (read-only)
  app.get<{ Params: { name: string } }>('/user/scripts/:name/view', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const script = (await pool.query(`SELECT * FROM agent_scripts WHERE user_id = $1 AND name = $2`, [userId, req.params.name])).rows[0] as any;
    if (!script) return reply.type('text/html').send(shell(t(lang, 'common.error'), `<div class="card err">${t(lang, 'scripts.not_found')}</div>`, userId, lang));
    return reply.type('text/html').send(shell(t(lang, 'scripts.view_title', { name: script.name }), `
      <h1>📜 ${escapeHtml(script.name)}</h1>
      <p class="muted">${escapeHtml(script.description || '')} · ${script.language} · ${script.content.length} ${t(lang, 'scripts.bytes')}</p>
      <p>
        <a class="btn secondary" href="/user/scripts/${encodeURIComponent(script.name)}/edit">${t(lang, 'scripts.edit_button')}</a>
        <a class="btn secondary" href="/user/scripts">${t(lang, 'scripts.back_button')}</a>
      </p>
      <pre style="background:#0a0c10;padding:16px;border-radius:8px;overflow:auto;font-size:0.85em;line-height:1.4">${escapeHtml(script.content)}</pre>
    `, userId, lang));
  });

  // POST /scripts/:name/delete — delete a script
  app.post<{ Params: { name: string } }>('/user/scripts/:name/delete', async (req, reply) => {
    const userId = (req as any).userId;
    await pool.query(`DELETE FROM agent_scripts WHERE user_id = $1 AND name = $2`, [userId, req.params.name]);
    return reply.redirect('/user/scripts', 303);
  });

  // GET /scripts/import — import a script from URL or file upload
  app.get('/user/scripts/import', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    return reply.type('text/html').send(shell(t(lang, 'scripts.import'), `
      <h1>${t(lang, 'scripts.import')}</h1>
      <h2>${t(lang, 'scripts.from_url')}</h2>
      <form method="POST" action="/user/scripts/import/url" style="max-width:800px">
        <p><label for="a11y-scripts.url-label-2">${t(lang, 'scripts.url_label')}</label><input id="a11y-scripts.url-label-2" type="url" name="url" required placeholder="${t(lang, 'scripts.url_placeholder')}" style="width:100%"></p>
        <p><label for="a11y-scripts.save-as-name-2">${t(lang, 'scripts.save_as_name')}</label><input id="a11y-scripts.save-as-name-2" type="text" name="name" required pattern="[a-zA-Z0-9._-]+" maxlength="128" placeholder="${t(lang, 'scripts.save_as_name_placeholder')}" style="width:300px"></p>
        <p><label for="a11y-scripts.language-11">${t(lang, 'scripts.language')}</label>
          <select id="a11y-scripts.language-11" name="language" style="width:auto">
            <option value="bash">bash</option>
            <option value="python">python</option>
            <option value="text">text</option>
          </select>
        </p>
        <p><button type="submit">${t(lang, 'scripts.import_from_url')}</button> <a class="btn secondary" href="/user/scripts">${t(lang, 'common.cancel')}</a></p>
      </form>
      <h2>${t(lang, 'scripts.from_file_upload')}</h2>
      <form method="POST" action="/user/scripts/import/upload" enctype="multipart/form-data" style="max-width:800px">
        <p><label for="a11y-scripts.file-label-2">${t(lang, 'scripts.file_label')}</label><input id="a11y-scripts.file-label-2" type="file" name="file" required></p>
        <p><label for="a11y-scripts.save-as-name-optional-2">${t(lang, 'scripts.save_as_name_optional')}</label><input id="a11y-scripts.save-as-name-optional-2" type="text" name="name" pattern="[a-zA-Z0-9._-]+" maxlength="128" placeholder="${t(lang, 'scripts.save_as_name_placeholder')}" style="width:300px"></p>
        <p><label for="a11y-scripts.language-12">${t(lang, 'scripts.language')}</label>
          <select id="a11y-scripts.language-12" name="language" style="width:auto">
            <option value="bash">bash</option>
            <option value="python">python</option>
            <option value="text">text</option>
          </select>
        </p>
        <p><button type="submit">${t(lang, 'scripts.upload_button')}</button> <a class="btn secondary" href="/user/scripts">${t(lang, 'common.cancel')}</a></p>
      </form>
    `, userId, lang));
  });

  // POST /scripts/import/url — fetch from URL and store
  app.post('/user/scripts/import/url', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const body = req.body as any;
    if (!body?.url || !body?.name) return reply.redirect('/user/scripts/import', 303);
    const name = String(body.name).trim();
    if (!/^[a-zA-Z0-9._-]+$/.test(name)) return reply.redirect('/user/scripts/import', 303);
    const language = ['bash', 'python', 'text'].includes(body.language) ? body.language : 'bash';

    // Security: validate URL to prevent SSRF — D5-17: use shared guard
    const { isWebhookUrlAllowed: isScriptUrlAllowed } = await import('../lib/ssrf-guard.js');
    if (!isScriptUrlAllowed(body.url)) {
      return reply.type('text/html').send(shell(t(lang, 'common.error'), `<div class="card err">${t(lang, 'scripts.no_private_ips')}</div><p><a class="btn" href="/user/scripts/import">${t(lang, 'scripts.try_again')}</a></p>`, userId, lang));
    }

    try {
      // Security: use redirect: 'manual' + shared guard to prevent redirect-based SSRF
      const resp = await fetch(body.url, { redirect: 'manual' });
      // Handle redirect: follow one level only if target is public
      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get('location');
        if (location) {
          const redirectUrl = new URL(location, body.url).href;
          if (!isScriptUrlAllowed(redirectUrl)) {
            throw new Error('Redirect to private IP blocked');
          }
          const redir = await fetch(redirectUrl, { redirect: 'manual' });
          if (!redir.ok) throw new Error(`HTTP ${redir.status}`);
          var content = await redir.text();
        } else {
          throw new Error(`HTTP ${resp.status}`);
        }
      } else {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        var content = await resp.text();
      }
      if (content.length > 1024 * 1024) throw new Error(t(lang, 'scripts.too_large'));
      const now = Math.floor(Date.now() / 1000);
      // Upsert
      const existing = (await pool.query(`SELECT id FROM agent_scripts WHERE user_id = $1 AND name = $2`, [userId, name])).rows[0];
      if (existing) {
        await pool.query(`UPDATE agent_scripts SET content = $1, language = $2, updated_at = $3 WHERE id = $4`, [content, language, now, (existing as any).id]);
      } else {
        await pool.query(`INSERT INTO agent_scripts (user_id, name, content, description, language, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [userId, name, content, t(lang, 'scripts.imported_from', { url: body.url }), language, now, now]);
      }
      return reply.redirect('/user/scripts', 303);
    } catch (e: any) {
      return reply.type('text/html').send(shell(t(lang, 'common.error'), `<div class="card err">${t(lang, 'scripts.failed_import')}</div><p><a class="btn" href="/user/scripts/import">${t(lang, 'scripts.try_again')}</a> <a class="btn secondary" href="/user/scripts">${t(lang, 'common.back')}</a></p>`, userId, lang));
    }
  });

  // POST /scripts/import/upload — handle file upload
  app.post('/user/scripts/import/upload', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    try {
      const file = await req.file();
      if (!file) return reply.redirect('/user/scripts/import', 303);
      const buffer = await file.toBuffer();
      const content = buffer.toString('utf-8');
      if (content.length > 1024 * 1024) throw new Error(t(lang, 'scripts.too_large'));

      // Get name from form field or filename
      const fields = req.body as any;
      let name = fields?.name ? String(fields.name).trim() : file.filename || 'uploaded.sh';
      name = name.replace(/[^a-zA-Z0-9._-]/g, '_');
      if (!/^[a-zA-Z0-9._-]+$/.test(name)) name = 'uploaded_' + Date.now();

      const language = ['bash', 'python', 'text'].includes(fields?.language) ? fields.language : 'bash';
      const now = Math.floor(Date.now() / 1000);
      const existing = (await pool.query(`SELECT id FROM agent_scripts WHERE user_id = $1 AND name = $2`, [userId, name])).rows[0];
      if (existing) {
        await pool.query(`UPDATE agent_scripts SET content = $1, language = $2, updated_at = $3 WHERE id = $4`, [content, language, now, (existing as any).id]);
      } else {
        await pool.query(`INSERT INTO agent_scripts (user_id, name, content, description, language, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [userId, name, content, t(lang, 'scripts.uploaded_from', { filename: file.filename || '' }), language, now, now]);
      }
      return reply.redirect('/user/scripts', 303);
    } catch (e: any) {
      return reply.type('text/html').send(shell(t(lang, 'common.error'), `<div class="card err">${t(lang, 'scripts.failed_upload')}</div><p><a class="btn" href="/user/scripts/import">${t(lang, 'scripts.try_again')}</a></p>`, userId, lang));
    }
  });

  // ===========================================================================
  // Screen Remote Agent — /computers (computers.html)
  // ===========================================================================
  app.get('/user/computers', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const computers = await listComputers(userId);
    const installCode = (req.query as any).code;

    let installCodeCard = '';
    if (installCode) {
      // Code was just generated — show it prominently
      const host = req.headers.host;
      const proto = req.protocol;
      installCodeCard = `
        <div class="card ok" style="border-inline-start:4px solid var(--acc2)">
          <h2 style="margin-top:0;color:var(--acc2)">${t(lang, 'comp.install_code_created')}</h2>
          <p class="muted">${t(lang, 'comp.code_expires')}</p>
          <pre style="font-size:1.5em;letter-spacing:0.1em;text-align:center;background:#0a1a0a;padding:20px;border-radius:6px">${escapeHtml(installCode)}</pre>
          <h3>${t(lang, 'comp.on_target_run')}</h3>
          <pre># 1. Install Python 3.10+ (Windows: winget install Python.Python.3.12)
# 2. Clone the agent
git clone https://gitlab.com/schaefer-services/screen-remote-agent.git
cd screen-remote-agent
pip install -r requirements.txt

# 3. Register with this Synapse
python install.py --synapse ${proto}://${host} --code ${escapeHtml(installCode)}</pre>
          <p class="muted">${t(lang, 'comp.after_install')}</p>
        </div>
      `;
    }

    const computersHtml = computers.length === 0
      ? `<p class="muted" style="text-align:center;padding:40px">${t(lang, 'comp.no_computers')}</p>`
      : computers.map(c => {
        const lastSeen = c.last_seen ? new Date(c.last_seen * 1000).toISOString().slice(0, 19) : t(lang, 'chat.never');
        const onlineBadge = c.disabled
          ? `<span class="badge" style="background:#4a1a1a;color:var(--err)">${t(lang, 'comp.disabled')}</span>`
          : c.online
            ? `<span class="badge" style="background:#1a3a26;color:var(--acc2)">${t(lang, 'comp.online')}</span>`
            : `<span class="badge" style="background:#4a3a1a;color:var(--warn)">${t(lang, 'comp.offline')}</span>`;
        return `
        <div class="card" style="margin-bottom:8px">
          <div style="display:flex;justify-content:space-between;align-items:start;gap:12px">
            <div style="flex:1">
              <div style="display:flex;gap:8px;align-items:center;margin-bottom:4px;flex-wrap:wrap">
                ${onlineBadge}
                <strong>${escapeHtml(c.name)}</strong>
                <span class="badge cat">${escapeHtml(c.platform || '?')}</span>
              </div>
              <div class="muted" style="font-size:0.85em">
                ${t(lang, 'comp.id_label')} <code>${escapeHtml(c.id)}</code><br>
                ${t(lang, 'comp.last_seen')} ${lastSeen}<br>
                ${t(lang, 'comp.created')} ${new Date(c.created_at * 1000).toISOString().slice(0, 19)}
                ${c.platform_release ? `<br>${t(lang, 'comp.os_label')} ${escapeHtml(c.platform)} ${escapeHtml(c.platform_release)}` : ''}
                ${c.python_version ? `<br>${t(lang, 'comp.python')}: ${escapeHtml(c.python_version)}` : ''}
              </div>
            </div>
            <div style="display:flex;gap:4px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end">
              <a class="btn secondary" href="/user/computers/${c.id}/view">${t(lang, 'comp.view')}</a>
              ${!c.disabled ? `<form method="POST" action="/user/computers/${c.id}/disable-ui" style="display:inline" data-confirm="${escapeHtml(t(lang, 'comp.disable_confirm'))}" onsubmit="return confirm(this.dataset.confirm)">
                <button type="submit" class="btn secondary">${t(lang, 'comp.disable')}</button>
              </form>` : ''}
              <form method="POST" action="/user/computers/${c.id}/delete-ui" style="display:inline" data-confirm="${escapeHtml(t(lang, 'comp.delete_confirm'))}" onsubmit="return confirm(this.dataset.confirm)">
                <button type="submit" class="danger">${t(lang, 'common.delete')}</button>
              </form>
            </div>
          </div>
        </div>`;
      }).join('');

    return reply.type('text/html').send(shell(t(lang, 'comp.title'), `
      <h1>${t(lang, 'comp.title')}</h1>
      <p class="muted">${t(lang, 'comp.intro')}</p>

      <h2>${t(lang, 'comp.add_computer')}</h2>
      <form method="POST" action="/user/computers/install-code" style="margin-bottom:16px">
        <button type="submit">${t(lang, 'comp.add')}</button>
      </form>

      ${installCodeCard}

      <h2>${t(lang, 'comp.registered_count', { count: String(computers.length) })}</h2>
      ${computersHtml}
    `, userId, lang));
  });

  // POST /computers/install-code — generate code (WebUI form action)
  app.post('/user/computers/install-code', async (req, reply) => {
    const userId = (req as any).userId;
    const result = await createInstallCode(userId);
    return reply.redirect(`/user/computers?code=${encodeURIComponent(result.code)}`, 303);
  });

  // GET /computers/:id/view — computer detail + command history + send command UI
  app.get<{ Params: { id: string } }>('/user/computers/:id/view', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const computer = await getComputer(userId, req.params.id);
    if (!computer) return reply.code(404).send(shell(t(lang, 'common.error'), `<div class="card err">${t(lang, 'comp.computer_not_found')}</div>`, userId, lang));

    const commands = await listCommands(userId, computer.id, 50);

    const statusColors: Record<string, string> = {
      pending: '#fbbf24', running: '#7c9cff', done: '#4ade80', error: '#f87171',
    };

    const commandsHtml = commands.length === 0
      ? `<p class="muted" style="padding:20px;text-align:center">${t(lang, 'comp.no_commands')}</p>`
      : commands.map(c => {
        const created = new Date(c.created_at * 1000).toISOString().slice(0, 19);
        const completed = c.completed_at ? new Date(c.completed_at * 1000).toISOString().slice(0, 19) : null;
        const isImage = c.result?.image;
        return `
        <div class="card" style="margin-bottom:6px">
          <div style="display:flex;justify-content:space-between;gap:8px;align-items:start">
            <div style="flex:1">
              <div style="display:flex;gap:8px;align-items:center;margin-bottom:4px">
                <span class="badge" style="background:#232834;color:${statusColors[c.status] || '#8b94a3'}">${c.status}</span>
                <code style="background:transparent;padding:0">${escapeHtml(c.type)}</code>
                <span class="muted" style="font-size:0.8em">${created}${completed ? ' → ' + completed : ''}</span>
              </div>
              <details>
                <summary class="muted" style="cursor:pointer;font-size:0.85em">${t(lang, 'comp.payload_result')}</summary>
                <pre style="font-size:0.85em;margin-top:6px">${escapeHtml(JSON.stringify(c.payload, null, 2))}</pre>
                ${c.result ? (isImage
                  ? `<details><summary class="muted" style="cursor:pointer">${t(lang, 'comp.screenshot_view')}</summary><img src="data:image/png;base64,${escapeHtml(c.result.image)}" alt="Screenshot of computer command output" style="max-width:100%;border:1px solid #232834;border-radius:6px;margin-top:6px"></details>`
                  : `<pre style="font-size:0.85em">${escapeHtml(JSON.stringify(c.result, null, 2))}</pre>`
                ) : ''}
              </details>
            </div>
          </div>
        </div>`;
      }).join('');

    const onlineBadge = computer.disabled
      ? `<span class="badge" style="background:#4a1a1a;color:var(--err)">${t(lang, 'comp.disabled')}</span>`
      : computer.online
        ? `<span class="badge" style="background:#1a3a26;color:var(--acc2)">${t(lang, 'comp.online')}</span>`
        : `<span class="badge" style="background:#4a3a1a;color:var(--warn)">${t(lang, 'comp.offline')}</span>`;

    return reply.type('text/html').send(shell(t(lang, 'comp.computer_with_name', { name: computer.name }), `
      <p><a href="/user/computers">${t(lang, 'comp.back_to_computers')}</a></p>
      <h1>${escapeHtml(computer.name)} ${onlineBadge}</h1>
      <div class="card">
<div class="table-wrap">
        <table>
          <tr><th>${t(lang, 'comp.id_th')}</th><td><code>${escapeHtml(computer.id)}</code></td></tr>
          <tr><th>${t(lang, 'comp.platform')}</th><td>${escapeHtml(computer.platform || '?')} ${escapeHtml(computer.platform_release || '')}</td></tr>
          <tr><th>${t(lang, 'comp.python')}</th><td>${escapeHtml(computer.python_version || '?')}</td></tr>
          <tr><th>${t(lang, 'comp.created')}</th><td>${new Date(computer.created_at * 1000).toISOString()}</td></tr>
          <tr><th>${t(lang, 'comp.last_seen')}</th><td>${computer.last_seen ? new Date(computer.last_seen * 1000).toISOString() : t(lang, 'chat.never')}</td></tr>
        </table>
</div>
      </div>

      <h2>${t(lang, 'comp.quick_actions')}</h2>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px">
        <form method="POST" action="/user/computers/${computer.id}/command" style="display:inline">
          <input type="hidden" name="type" value="screenshot">
          <button type="submit">${t(lang, 'comp.take_screenshot')}</button>
        </form>
      </div>

      <h2>${t(lang, 'comp.recent_commands_count', { count: String(commands.length) })}</h2>
      ${commandsHtml}
    `, userId, lang));
  });

  // POST /computers/:id/command — WebUI form: queue a command
  app.post<{ Params: { id: string } }>('/user/computers/:id/command', async (req, reply) => {
    const userId = (req as any).userId;
    const body = req.body as any;
    try {
      let payload: any = {};
      if (body.type === 'click' || body.type === 'move') {
        payload = { x: parseInt(body.x || '0'), y: parseInt(body.y || '0') };
      } else if (body.type === 'type') {
        payload = { text: body.text || '' };
      } else if (body.type === 'key') {
        payload = body.hotkey ? { hotkey: body.hotkey.split('+') } : { key: body.key || '' };
      } else if (body.type === 'scroll') {
        payload = { dx: parseInt(body.dx || '0'), dy: parseInt(body.dy || '0') };
      }
      const cmd = await createCommand(userId, req.params.id, body.type, payload);
      return reply.redirect(`/user/computers/${req.params.id}/view#cmd-${cmd.id}`, 303);
    } catch (e: any) {
      const errLang = detectLang(req);
      return reply.code(400).send(shell(t(errLang, 'common.error'), `<div class="card err">${t(errLang, 'common.error')}</div>`, userId, errLang));
    }
  });

  // POST /computers/:id/disable-ui (WebUI form action — redirects to /computers)
  // NOTE: The JSON API endpoint POST /computers/:id/disable is registered in
  // routes/computers.ts. We use a different path here to avoid Fastify duplicate-route error.
  app.post<{ Params: { id: string } }>('/user/computers/:id/disable-ui', async (req, reply) => {
    const userId = (req as any).userId;
    await disableComputer(userId, req.params.id);
    return reply.redirect('/user/computers', 303);
  });

  // POST /computers/:id/delete-ui (WebUI form action — redirects to /computers)
  app.post<{ Params: { id: string } }>('/user/computers/:id/delete-ui', async (req, reply) => {
    const userId = (req as any).userId;
    await deleteComputer(userId, req.params.id);
    return reply.redirect('/user/computers', 303);
  });

  // ===================================================================
  // USER FILE MANAGER — /user/files
  // ===================================================================
  app.get('/user/files', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);

    // Import storage functions dynamically
    const { getStorageInfo, listUserAttachments } = await import('../db/index.js');
    const info = await getStorageInfo(userId);
    const query = req.query as any;
    const sortBy = query?.sort || 'date';
    const attachments = await listUserAttachments(userId, { limit: 500, sortBy });

    const usedMB = (parseInt(info.used_bytes || '0') / 1024 / 1024).toFixed(1);
    const quotaMB = (parseInt(info.quota_bytes || '104857600') / 1024 / 1024).toFixed(0);
    const pct = Math.min(100, Math.round(parseInt(info.used_bytes || '0') / parseInt(info.quota_bytes || '104857600') * 100));

    const sortOptions = [
      { val: 'date', label: 'Date' },
      { val: 'size', label: 'Size' },
      { val: 'name', label: 'Name' },
      { val: 'type', label: 'Type' },
    ];

    const fileRows = attachments.map((a: any) => {
      const sizeStr = a.file_size > 1024*1024 ? `${(a.file_size/1024/1024).toFixed(1)} MB` : `${Math.round(a.file_size/1024)} KB`;
      const date = new Date(parseInt(a.created_at) * 1000).toISOString().slice(0, 19);
      const icon = a.mime_type.startsWith('image/') ? '🖼️' : a.mime_type.startsWith('video/') ? '🎬' : a.mime_type.startsWith('text/') ? '📄' : a.mime_type.includes('pdf') ? '📕' : a.mime_type.includes('zip') ? '🗜️' : '📎';
      return `<tr>
        <td>${icon} ${escapeHtml(a.filename)}</td>
        <td>${escapeHtml(a.mime_type)}</td>
        <td style="text-align:right">${sizeStr}</td>
        <td class="muted">${date}</td>
        <td>${a.description ? escapeHtml(a.description.substring(0, 50)) : '<span class="muted">—</span>'}</td>
        <td>
          <a class="btn secondary btn-sm" href="/attachments/${a.id}/download">Download</a>
          <form method="POST" action="/user/files/${a.id}/delete" style="display:inline"
                data-confirm="Delete this file?">
            <button type="submit" class="danger btn-sm">Delete</button>
          </form>
        </td>
      </tr>`;
    }).join('');

    return reply.type('text/html').send(shell('My Files', `
      <h1>📁 My Files</h1>
      <div class="card" style="margin-bottom:16px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <strong>Storage Usage</strong>
          <span class="muted">${usedMB} MB / ${quotaMB} MB (${pct}%)</span>
        </div>
        <div style="background:#1a1f2a;border-radius:4px;height:20px;overflow:hidden">
          <div style="background:${pct > 90 ? 'var(--err)' : pct > 70 ? 'var(--warn)' : 'var(--acc2)'};height:100%;width:${pct}%"></div>
        </div>
        <p class="muted" style="margin:8px 0 0 0;font-size:0.85em">${info.file_count || 0} files · ${(parseInt(info.quota_bytes) - parseInt(info.used_bytes || '0')) / 1024 / 1024} MB free</p>
      </div>

      <div style="display:flex;gap:10px;margin-bottom:16px;align-items:center">
        <label>Sort by:</label>
        <select onchange="window.location.href='/user/files?sort='+this.value" style="width:auto">
          ${sortOptions.map(s => `<option value="${s.val}" ${sortBy === s.val ? 'selected' : ''}>${s.label}</option>`).join('')}
        </select>
      </div>

      ${fileRows ? `<div class="table-wrap"><table>
        <tr><th>Filename</th><th>Type</th><th>Size</th><th>Created</th><th>Description</th><th>Actions</th></tr>
        ${fileRows}
      </table></div>` : '<div class="card muted">No files uploaded yet. Attach files to memories via the API or memory browser.</div>'}

      <p style="margin-top:16px"><a class="btn secondary" href="/user/dashboard">← Back to Dashboard</a></p>
    `, userId, lang));
  });

  // POST /user/files/:id/delete — Delete file from user panel
  app.post<{ Params: { id: string } }>('/user/files/:id/delete', async (req, reply) => {
    const userId = (req as any).userId;
    const { deleteAttachment } = await import('../db/index.js');
    const result = await deleteAttachment(req.params.id, userId);
    if (result.deleted) {
      // Delete from disk
      if (result.storedPath) {
        try { await (await import('node:fs/promises')).unlink(`/app/data/attachments/${result.storedPath}`); } catch {}
      }
    }
    return reply.redirect('/user/files', 303);
  });

  // ===================================================================
  // ADMIN FILE MANAGER — /user/admin/files
  // ===================================================================
  app.get('/user/admin/files', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);

    const { rows: userRows } = await pool.query('SELECT is_admin FROM users WHERE id = $1', [userId]);
    if (!userRows[0] || userRows[0].is_admin !== 1) return reply.code(403).send('Forbidden');

    const { listAllAttachments, getGlobalStorageStats, listUserStorageStats } = await import('../db/index.js');
    const query = req.query as any;
    const sortBy = query?.sort || 'date';
    const attachments = await listAllAttachments({ limit: 500, sortBy });
    const globalStats = await getGlobalStorageStats();
    const userStats = await listUserStorageStats();

    const totalGB = (parseInt(globalStats.total_bytes || '0') / 1024 / 1024 / 1024).toFixed(2);
    const totalQuotaGB = (parseInt(globalStats.total_quota || '0') / 1024 / 1024 / 1024).toFixed(2);

    const sortOptions = [
      { val: 'date', label: 'Newest first' },
      { val: 'size', label: 'Largest first' },
      { val: 'name', label: 'Name (A-Z)' },
      { val: 'type', label: 'File type' },
    ];

    const fileRows = attachments.map((a: any) => {
      const sizeStr = a.file_size > 1024*1024 ? `${(a.file_size/1024/1024).toFixed(1)} MB` : `${Math.round(a.file_size/1024)} KB`;
      const date = new Date(parseInt(a.created_at) * 1000).toISOString().slice(0, 19);
      const icon = a.mime_type?.startsWith('image/') ? '🖼️' : a.mime_type?.includes('pdf') ? '📕' : a.mime_type?.includes('zip') ? '🗜️' : '📎';
      return `<tr>
        <td>${icon} ${escapeHtml(a.filename)}</td>
        <td>${escapeHtml(a.user_email || '?')}</td>
        <td>${escapeHtml(a.mime_type || '?')}</td>
        <td style="text-align:right">${sizeStr}</td>
        <td class="muted">${date}</td>
        <td class="muted">${a.memory_preview ? escapeHtml(a.memory_preview.substring(0, 60)) : '—'}</td>
      </tr>`;
    }).join('');

    const userRowsHtml = userStats.map((u: any) => {
      const usedMB = (parseInt(u.actual_used_bytes || u.used_bytes || '0') / 1024 / 1024).toFixed(1);
      const quotaMB = (parseInt(u.quota_bytes || '104857600') / 1024 / 1024).toFixed(0);
      const pct = Math.min(100, Math.round(parseInt(u.actual_used_bytes || u.used_bytes || '0') / parseInt(u.quota_bytes || '104857600') * 100));
      return `<tr>
        <td>${escapeHtml(u.email)}</td>
        <td style="text-align:right">${usedMB} / ${quotaMB} MB</td>
        <td style="text-align:right">${u.actual_file_count || u.file_count || 0}</td>
        <td style="width:200px"><div style="background:#1a1f2a;border-radius:4px;height:12px;overflow:hidden"><div style="background:${pct > 90 ? 'var(--err)' : pct > 70 ? 'var(--warn)' : 'var(--acc2)'};height:100%;width:${pct}%"></div></div></td>
      </tr>`;
    }).join('');

    return reply.type('text/html').send(shell('Admin — File Storage', `
      <h1>📁 File Storage — Admin Overview</h1>

      <div class="grid2" style="margin-bottom:16px">
        <div class="card" style="text-align:center;padding:16px">
          <div style="font-size:2em;font-weight:800;color:var(--acc2)">${totalGB} GB</div>
          <div class="muted">Total used</div>
        </div>
        <div class="card" style="text-align:center;padding:16px">
          <div style="font-size:2em;font-weight:800;color:var(--acc)">${globalStats.total_files || 0}</div>
          <div class="muted">Total files</div>
        </div>
      </div>

      <h2>Per-User Storage</h2>
      <div class="table-wrap"><table>
        <tr><th>User</th><th>Used / Quota</th><th>Files</th><th>Usage</th></tr>
        ${userRowsHtml}
      </table></div>

      <h2 style="margin-top:24px">All Files</h2>
      <div style="margin-bottom:12px">
        <label>Sort: </label>
        <select onchange="window.location.href='/user/admin/files?sort='+this.value" style="width:auto">
          ${sortOptions.map(s => `<option value="${s.val}" ${sortBy === s.val ? 'selected' : ''}>${s.label}</option>`).join('')}
        </select>
      </div>
      ${fileRows ? `<div class="table-wrap"><table>
        <tr><th>Filename</th><th>User</th><th>Type</th><th>Size</th><th>Created</th><th>Memory</th></tr>
        ${fileRows}
      </table></div>` : '<div class="card muted">No files uploaded yet.</div>'}

      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel">← Back to Admin Panel</a></p>
    `, userId, lang));
  });

  // ===================================================================
  // USER PROJECT MANAGER — /user/projects
  // ===================================================================
  app.get('/user/projects', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const query = req.query as any;
    const statusFilter = query?.status || '';
    const priorityFilter = query?.priority || '';
    const view = query?.view || 'list'; // 'list' or 'timeline'

    const { listProjects, getProjectStats } = await import('../db/index.js');
    const projects = await listProjects(userId, {
      status: statusFilter || undefined,
      priority: priorityFilter || undefined,
      includeArchived: true,
      limit: 500,
    });
    const stats = await getProjectStats(userId);

    const STATUS_COLORS: Record<string, string> = {
      idea: '#8b94a3', planning: '#7c9cff', in_progress: '#4ade80',
      paused: '#fbbf24', completed: '#10b981', archived: '#6b7280', deprecated: '#f87171',
    };
    const STATUS_LABELS: Record<string, string> = {
      idea: '💡 Idea', planning: '📋 Planning', in_progress: '🔄 In Progress',
      paused: '⏸ Paused', completed: '✅ Completed', archived: '📦 Archived', deprecated: '⚠ Deprecated',
    };
    const PRIORITY_COLORS: Record<string, string> = {
      critical: '#f87171', high: '#fbbf24', normal: '#7c9cff', low: '#8b94a3',
    };

    const projectRows = projects.map((p: any) => {
      const statusColor = STATUS_COLORS[p.status] || '#8b94a3';
      const statusLabel = STATUS_LABELS[p.status] || p.status;
      const prioColor = PRIORITY_COLORS[p.priority] || '#7c9cff';
      const updated = new Date(parseInt(p.updated_at) * 1000).toISOString().slice(0, 10);
      const tags = (p.tags || []).slice(0, 4).map((t: string) => `<span class="tag">${escapeHtml(t)}</span>`).join(' ');
      const repoLink = p.repository_url ? `<a href="${escapeHtml(p.repository_url)}" target="_blank" rel="noopener">repo</a>` : '<span class="muted">—</span>';
      return `<tr>
        <td><a href="/user/projects/${p.id}" style="font-weight:600">${escapeHtml(p.name)}</a></td>
        <td><span style="color:${statusColor}">${statusLabel}</span></td>
        <td><span style="color:${prioColor}">${escapeHtml(p.priority)}</span></td>
        <td>${tags || '<span class="muted">—</span>'}</td>
        <td class="muted">${repoLink}</td>
        <td class="muted">${updated}</td>
      </tr>`;
    }).join('');

    const statusOptions = Object.entries(STATUS_LABELS).map(([val, label]) =>
      `<option value="${val}" ${statusFilter === val ? 'selected' : ''}>${label}</option>`
    ).join('');

    return reply.type('text/html').send(shell('My Projects', `
      <h1>📁 My Projects</h1>

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:20px">
        <div class="card"><div class="muted" style="font-size:0.8em">Total</div><div style="font-size:1.8em;font-weight:700">${stats.total}</div></div>
        <div class="card"><div class="muted" style="font-size:0.8em">In Progress</div><div style="font-size:1.8em;font-weight:700;color:#4ade80">${stats.byStatus.in_progress || 0}</div></div>
        <div class="card"><div class="muted" style="font-size:0.8em">Ideas</div><div style="font-size:1.8em;font-weight:700;color:#8b94a3">${stats.byStatus.idea || 0}</div></div>
        <div class="card"><div class="muted" style="font-size:0.8em">Completed</div><div style="font-size:1.8em;font-weight:700;color:#10b981">${stats.byStatus.completed || 0}</div></div>
        <div class="card"><div class="muted" style="font-size:0.8em">Paused</div><div style="font-size:1.8em;font-weight:700;color:#fbbf24">${stats.byStatus.paused || 0}</div></div>
      </div>

      <div style="display:flex;gap:12px;margin-bottom:16px;align-items:center;flex-wrap:wrap">
        <a class="btn" href="/user/projects/new">+ New Project</a>
        <form method="GET" action="/user/projects" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <label>Status:</label>
          <select name="status" onchange="this.form.submit()" style="width:auto">
            <option value="">All</option>
            ${statusOptions}
          </select>
          <label>Priority:</label>
          <select name="priority" onchange="this.form.submit()" style="width:auto">
            <option value="">All</option>
            <option value="critical" ${priorityFilter === 'critical' ? 'selected' : ''}>Critical</option>
            <option value="high" ${priorityFilter === 'high' ? 'selected' : ''}>High</option>
            <option value="normal" ${priorityFilter === 'normal' ? 'selected' : ''}>Normal</option>
            <option value="low" ${priorityFilter === 'low' ? 'selected' : ''}>Low</option>
          </select>
          <input type="hidden" name="view" value="${view}">
        </form>
        <div style="margin-left:auto;display:flex;gap:4px">
          <a class="btn ${view === 'list' ? '' : 'secondary'}" href="/user/projects?view=list&status=${statusFilter}&priority=${priorityFilter}">📋 List</a>
          <a class="btn ${view === 'timeline' ? '' : 'secondary'}" href="/user/projects?view=timeline&status=${statusFilter}&priority=${priorityFilter}">📅 Timeline</a>
        </div>
      </div>

      ${view === 'timeline' ? (() => {
        // Timeline view — group projects by status, show as horizontal bars
        const statusOrder = ['in_progress', 'idea', 'planning', 'paused', 'completed', 'archived', 'deprecated'];
        const statusGroups: Record<string, any[]> = {};
        for (const p of projects) {
          if (!statusGroups[p.status]) statusGroups[p.status] = [];
          statusGroups[p.status].push(p);
        }
        const timelineHtml = statusOrder.filter(s => statusGroups[s]?.length).map(status => {
          const items = statusGroups[status].map(p => {
            const prioColor = PRIORITY_COLORS[p.priority] || '#7c9cff';
            const tags = (p.tags || []).slice(0, 3).map((t: string) => `<span class="tag" style="font-size:0.75em">${escapeHtml(t)}</span>`).join(' ');
            const dates = [];
            if (p.started_at) dates.push(`started ${new Date(parseInt(p.started_at)*1000).toISOString().slice(0,10)}`);
            if (p.completed_at) dates.push(`completed ${new Date(parseInt(p.completed_at)*1000).toISOString().slice(0,10)}`);
            return `<div style="display:flex;align-items:center;gap:8px;padding:8px 12px;background:var(--bg2);border-radius:6px;margin-bottom:4px;border-left:3px solid ${prioColor}">
              <a href="/user/projects/${p.id}" style="font-weight:600;color:var(--fg);text-decoration:none">${escapeHtml(p.name)}</a>
              <span class="muted" style="font-size:0.8em">${escapeHtml(p.priority)}</span>
              ${tags}
              ${dates.length ? `<span class="muted" style="font-size:0.78em;margin-left:auto">${dates.join(' · ')}</span>` : ''}
            </div>`;
          }).join('');
          return `<div style="margin-bottom:16px">
            <h3 style="margin:0 0 8px 0;color:${STATUS_COLORS[status]}">${STATUS_LABELS[status]} (${statusGroups[status].length})</h3>
            ${items}
          </div>`;
        }).join('');
        return timelineHtml || '<div class="card muted">No projects to display.</div>';
      })() : (projectRows ? `<div class="table-wrap"><table>
        <tr><th>Name</th><th>Status</th><th>Priority</th><th>Tags</th><th>Repo</th><th>Updated</th></tr>
        ${projectRows}
      </table></div>` : '<div class="card muted">No projects yet. Click "+ New Project" to create one.</div>')}

      <p style="margin-top:16px"><a class="btn secondary" href="/user/dashboard">← Back to Dashboard</a></p>
    `, userId, lang));
  });

  // GET /user/projects/new — New project form
  app.get('/user/projects/new', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    return reply.type('text/html').send(shell('New Project', `
      <h1>+ New Project</h1>
      <form method="POST" action="/user/projects/new" style="max-width:600px">
        <div style="margin-bottom:12px">
          <label><b>Name *</b></label>
          <input type="text" name="name" required style="width:100%;padding:8px;margin-top:4px" placeholder="e.g. Synapse Ecosystem">
        </div>
        <div style="margin-bottom:12px">
          <label><b>Slug</b> <span class="muted">(optional, auto-generated from name)</span></label>
          <input type="text" name="slug" style="width:100%;padding:8px;margin-top:4px" placeholder="synapse-ecosystem">
        </div>
        <div style="margin-bottom:12px">
          <label><b>Description</b></label>
          <textarea name="description" rows="4" style="width:100%;padding:8px;margin-top:4px" placeholder="What is this project about?"></textarea>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px">
          <div>
            <label><b>Status</b></label>
            <select name="status" style="width:100%;padding:8px;margin-top:4px">
              <option value="idea">💡 Idea</option>
              <option value="planning">📋 Planning</option>
              <option value="in_progress">🔄 In Progress</option>
              <option value="paused">⏸ Paused</option>
              <option value="completed">✅ Completed</option>
              <option value="archived">📦 Archived</option>
              <option value="deprecated">⚠ Deprecated</option>
            </select>
          </div>
          <div>
            <label><b>Priority</b></label>
            <select name="priority" style="width:100%;padding:8px;margin-top:4px">
              <option value="low">Low</option>
              <option value="normal" selected>Normal</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px">
          <div>
            <label><b>Repository URL</b></label>
            <input type="url" name="repository_url" style="width:100%;padding:8px;margin-top:4px" placeholder="https://gitlab.com/...">
          </div>
          <div>
            <label><b>Homepage URL</b></label>
            <input type="url" name="homepage_url" style="width:100%;padding:8px;margin-top:4px" placeholder="https://...">
          </div>
        </div>
        <div style="margin-bottom:12px">
          <label><b>Tags</b> <span class="muted">(comma-separated, used for auto-linking memories)</span></label>
          <input type="text" name="tags" style="width:100%;padding:8px;margin-top:4px" placeholder="synapse, mcp, llm">
        </div>
        <button type="submit" class="btn">Create Project</button>
        <a class="btn secondary" href="/user/projects">Cancel</a>
      </form>
    `, userId, lang));
  });

  // POST /user/projects/new — Create project from form
  app.post('/user/projects/new', async (req, reply) => {
    const userId = (req as any).userId;
    const body = req.body as any;
    const { createProject } = await import('../db/index.js');
    const tags = (body?.tags || '').split(',').map((t: string) => t.trim()).filter(Boolean);
    try {
      const project = await createProject(userId, {
        name: body.name,
        slug: body.slug || undefined,
        description: body.description || undefined,
        status: body.status || 'idea',
        priority: body.priority || 'normal',
        repository_url: body.repository_url || undefined,
        homepage_url: body.homepage_url || undefined,
        tags,
      });
      return reply.redirect(`/user/projects/${project.id}`, 303);
    } catch (err: any) {
      return reply.code(400).type('text/html').send(`Error creating project: ${escapeHtml(err?.message || 'unknown')}`);
    }
  });

  // GET /user/projects/:id — Project detail with linked memories + tasks
  app.get<{ Params: { id: string } }>('/user/projects/:id', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const { getProject, listProjectMemories, listProjectTasks } = await import('../db/index.js');
    const project = await getProject(userId, req.params.id);
    if (!project) return reply.code(404).type('text/html').send('Project not found');

    const memories = await listProjectMemories(req.params.id, { limit: 100 });
    const tasks = await listProjectTasks(req.params.id, { limit: 100 });

    const STATUS_LABELS: Record<string, string> = {
      idea: '💡 Idea', planning: '📋 Planning', in_progress: '🔄 In Progress',
      paused: '⏸ Paused', completed: '✅ Completed', archived: '📦 Archived', deprecated: '⚠ Deprecated',
    };

    const memoryRows = memories.map((m: any) => {
      const date = new Date(parseInt(m.created_at) * 1000).toISOString().slice(0, 10);
      return `<tr>
        <td><span class="muted">[${escapeHtml(m.category)}]</span> ${escapeHtml((m.content || '').substring(0, 80))}${m.content && m.content.length > 80 ? '…' : ''}</td>
        <td class="muted">${escapeHtml(m.key || '')}</td>
        <td class="muted">${date}</td>
        <td>
          <form method="POST" action="/user/projects/${project.id}/memories/${m.id}/unlink" style="display:inline" data-confirm="Unlink this memory?">
            <button type="submit" class="danger btn-sm">Unlink</button>
          </form>
        </td>
      </tr>`;
    }).join('');

    const taskRows = tasks.map((t: any) => {
      const statusIcon = t.status === 'done' ? '✅' : t.status === 'in_progress' ? '🔄' : '⏳';
      return `<tr>
        <td>${statusIcon} ${escapeHtml(t.title)}</td>
        <td class="muted">${escapeHtml(t.priority)}</td>
        <td class="muted">${escapeHtml(t.status)}</td>
        <td>
          <form method="POST" action="/user/projects/${project.id}/tasks/${t.id}/unlink" style="display:inline" data-confirm="Unlink this task?">
            <button type="submit" class="danger btn-sm">Unlink</button>
          </form>
        </td>
      </tr>`;
    }).join('');

    return reply.type('text/html').send(shell(`Project: ${project.name}`, `
      <h1>${escapeHtml(project.name)}</h1>
      <p class="muted" style="margin-top:-8px">slug: <code>${escapeHtml(project.slug)}</code> · status: ${STATUS_LABELS[project.status] || project.status} · priority: ${escapeHtml(project.priority)}</p>

      ${project.description ? `<div class="card" style="margin-bottom:16px"><h3 style="margin-top:0">Description</h3>${escapeHtml(project.description)}</div>` : ''}

      <div style="display:flex;gap:8px;margin-bottom:16px;flex-wrap:wrap">
        ${project.repository_url ? `<a class="btn secondary" href="${escapeHtml(project.repository_url)}" target="_blank" rel="noopener">Repository →</a>` : ''}
        ${project.homepage_url ? `<a class="btn secondary" href="${escapeHtml(project.homepage_url)}" target="_blank" rel="noopener">Homepage →</a>` : ''}
        <a class="btn secondary" href="/user/projects/${project.id}/edit">Edit</a>
        <form method="POST" action="/user/projects/${project.id}/delete" style="display:inline" data-confirm="Delete this project? Linked memories and tasks are NOT deleted, only the project.">
          <button type="submit" class="danger">Delete</button>
        </form>
        <form method="POST" action="/user/projects/${project.id}/auto-link" style="display:inline" data-confirm="Auto-link memories by tag? This will link all memories that share at least one tag with this project.">
          <button type="submit" class="btn">⚡ Auto-link by Tag</button>
        </form>
      </div>

      ${(project.tags || []).length > 0 ? `<div style="margin-bottom:16px"><strong>Tags:</strong> ${(project.tags || []).map((t: string) => `<span class="tag">${escapeHtml(t)}</span>`).join(' ')}</div>` : ''}

      <h2>📋 Linked Tasks (${tasks.length})</h2>
      ${taskRows ? `<div class="table-wrap"><table>
        <tr><th>Task</th><th>Priority</th><th>Status</th><th>Actions</th></tr>
        ${taskRows}
      </table></div>` : '<div class="card muted">No tasks linked yet.</div>'}

      <details style="margin-top:12px">
        <summary class="btn secondary" style="cursor:pointer;display:inline-block">+ Create New Task in this Project</summary>
        <form method="POST" action="/user/projects/${project.id}/tasks/new" style="margin-top:12px;max-width:600px;padding:16px;background:var(--card);border-radius:8px">
          <div style="margin-bottom:8px">
            <label><b>Title *</b></label>
            <input type="text" name="title" required style="width:100%;padding:8px;margin-top:4px" placeholder="What needs to be done?">
          </div>
          <div style="margin-bottom:8px">
            <label><b>Description</b></label>
            <textarea name="description" rows="2" style="width:100%;padding:8px;margin-top:4px" placeholder="Optional details"></textarea>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:8px">
            <div>
              <label><b>Priority</b></label>
              <select name="priority" style="width:100%;padding:8px;margin-top:4px">
                <option value="low">Low</option>
                <option value="normal" selected>Normal</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>
            <div>
              <label><b>Due (epoch, optional)</b></label>
              <input type="number" name="due_at" style="width:100%;padding:8px;margin-top:4px" placeholder="e.g. 1784000000">
            </div>
          </div>
          <button type="submit" class="btn">Create + Link Task</button>
        </form>
      </details>

      <details style="margin-top:8px">
        <summary class="btn secondary" style="cursor:pointer;display:inline-block">+ Link Existing Task by ID</summary>
        <form method="POST" action="/user/projects/${project.id}/tasks" style="margin-top:12px;max-width:600px;padding:16px;background:var(--card);border-radius:8px">
          <label><b>Task ID</b> <span class="muted">(from GET /mind/tasks)</span></label>
          <input type="text" name="task_id" required style="width:100%;padding:8px;margin-top:4px" placeholder="e.g. abc123-def456-...">
          <button type="submit" class="btn" style="margin-top:8px">Link Task</button>
        </form>
      </details>

      <h2>🧠 Linked Memories (${memories.length})</h2>
      ${memoryRows ? `<div class="table-wrap"><table>
        <tr><th>Content</th><th>Key</th><th>Created</th><th>Actions</th></tr>
        ${memoryRows}
      </table></div>` : '<div class="card muted">No memories linked. Use POST /projects/' + project.id + '/memories to link one, or click "Auto-link by Tag" above.</div>'}

      <p style="margin-top:16px"><a class="btn secondary" href="/user/projects">← Back to Projects</a></p>
    `, userId, lang));
  });

  // GET /user/projects/:id/edit — Edit project form
  app.get<{ Params: { id: string } }>('/user/projects/:id/edit', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const { getProject } = await import('../db/index.js');
    const project = await getProject(userId, req.params.id);
    if (!project) return reply.code(404).type('text/html').send('Project not found');

    return reply.type('text/html').send(shell(`Edit: ${project.name}`, `
      <h1>Edit Project</h1>
      <form method="POST" action="/user/projects/${project.id}/edit" style="max-width:600px">
        <div style="margin-bottom:12px">
          <label><b>Name *</b></label>
          <input type="text" name="name" value="${escapeHtml(project.name)}" required style="width:100%;padding:8px;margin-top:4px">
        </div>
        <div style="margin-bottom:12px">
          <label><b>Description</b></label>
          <textarea name="description" rows="4" style="width:100%;padding:8px;margin-top:4px">${escapeHtml(project.description || '')}</textarea>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px">
          <div>
            <label><b>Status</b></label>
            <select name="status" style="width:100%;padding:8px;margin-top:4px">
              ${['idea', 'planning', 'in_progress', 'paused', 'completed', 'archived', 'deprecated'].map(s =>
                `<option value="${s}" ${project.status === s ? 'selected' : ''}>${s}</option>`
              ).join('')}
            </select>
          </div>
          <div>
            <label><b>Priority</b></label>
            <select name="priority" style="width:100%;padding:8px;margin-top:4px">
              ${['low', 'normal', 'high', 'critical'].map(p =>
                `<option value="${p}" ${project.priority === p ? 'selected' : ''}>${p}</option>`
              ).join('')}
            </select>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px">
          <div>
            <label><b>Repository URL</b></label>
            <input type="url" name="repository_url" value="${escapeHtml(project.repository_url || '')}" style="width:100%;padding:8px;margin-top:4px">
          </div>
          <div>
            <label><b>Homepage URL</b></label>
            <input type="url" name="homepage_url" value="${escapeHtml(project.homepage_url || '')}" style="width:100%;padding:8px;margin-top:4px">
          </div>
        </div>
        <div style="margin-bottom:12px">
          <label><b>Tags</b> <span class="muted">(comma-separated)</span></label>
          <input type="text" name="tags" value="${escapeHtml((project.tags || []).join(', '))}" style="width:100%;padding:8px;margin-top:4px">
        </div>
        <button type="submit" class="btn">Save Changes</button>
        <a class="btn secondary" href="/user/projects/${project.id}">Cancel</a>
      </form>
    `, userId, lang));
  });

  // POST /user/projects/:id/edit — Update project from form
  app.post<{ Params: { id: string } }>('/user/projects/:id/edit', async (req, reply) => {
    const userId = (req as any).userId;
    const body = req.body as any;
    const { updateProject } = await import('../db/index.js');
    const tags = (body?.tags || '').split(',').map((t: string) => t.trim()).filter(Boolean);
    await updateProject(userId, req.params.id, {
      name: body.name,
      description: body.description || null,
      status: body.status,
      priority: body.priority,
      repository_url: body.repository_url || null,
      homepage_url: body.homepage_url || null,
      tags,
    });
    return reply.redirect(`/user/projects/${req.params.id}`, 303);
  });

  // POST /user/projects/:id/delete — Delete project
  app.post<{ Params: { id: string } }>('/user/projects/:id/delete', async (req, reply) => {
    const userId = (req as any).userId;
    const { deleteProject } = await import('../db/index.js');
    await deleteProject(userId, req.params.id);
    return reply.redirect('/user/projects', 303);
  });

  // POST /user/projects/:id/auto-link — Auto-link memories by tag
  app.post<{ Params: { id: string } }>('/user/projects/:id/auto-link', async (req, reply) => {
    const userId = (req as any).userId;
    const { autoLinkMemoriesByTag } = await import('../db/index.js');
    const result = await autoLinkMemoriesByTag(userId, req.params.id);
    return reply.redirect(`/user/projects/${req.params.id}?auto_linked=${result.matched}`, 303);
  });

  // POST /user/projects/:id/memories/:memoryId/unlink — Unlink memory from project
  app.post<{ Params: { id: string; memoryId: string } }>('/user/projects/:id/memories/:memoryId/unlink', async (req, reply) => {
    const userId = (req as any).userId;
    const { unlinkMemoryFromProject } = await import('../db/index.js');
    await unlinkMemoryFromProject(req.params.memoryId, req.params.id);
    return reply.redirect(`/user/projects/${req.params.id}`, 303);
  });

  // POST /user/projects/:id/tasks/:taskId/unlink — Unlink task from project
  app.post<{ Params: { id: string; taskId: string } }>('/user/projects/:id/tasks/:taskId/unlink', async (req, reply) => {
    const userId = (req as any).userId;
    const { unlinkTaskFromProject } = await import('../db/index.js');
    await unlinkTaskFromProject(req.params.taskId, req.params.id);
    return reply.redirect(`/user/projects/${req.params.id}`, 303);
  });

  // POST /user/projects/:id/tasks/new — Create a new task AND link it to the project
  // Creates the task in the user's first mind, then links it.
  app.post<{ Params: { id: string } }>('/user/projects/:id/tasks/new', async (req, reply) => {
    const userId = (req as any).userId;
    const body = req.body as any;
    const { listMinds, pool: dbPool, linkTaskToProject } = await import('../db/index.js');
    const { randomUUID } = await import('node:crypto');

    // Get user's first mind (tasks are mind-scoped in agent_tasks)
    const minds = await listMinds(userId);
    if (!minds[0]) return reply.code(400).send('No mind found for this user');
    const mindId = minds[0].id;

    const id = randomUUID();
    const now = Math.floor(Date.now() / 1000);
    const priority = ['low', 'normal', 'high', 'critical'].includes(body?.priority) ? body.priority : 'normal';
    const dueAt = body?.due_at ? parseInt(body.due_at) : null;

    await dbPool.query(
      'INSERT INTO agent_tasks (id, mind_id, title, description, status, priority, due_at, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)',
      [id, mindId, body.title, body.description || null, 'pending', priority, dueAt, now]
    );
    await linkTaskToProject(id, req.params.id, userId, 'human');
    return reply.redirect(`/user/projects/${req.params.id}`, 303);
  });

  // POST /user/projects/:id/tasks — Link existing task by ID (form handler, redirects)
  app.post<{ Params: { id: string } }>('/user/projects/:id/tasks', async (req, reply) => {
    const userId = (req as any).userId;
    const body = req.body as any;
    if (!body?.task_id) return reply.code(400).send('Missing task_id');
    const { linkTaskToProject } = await import('../db/index.js');
    const ok = await linkTaskToProject(body.task_id, req.params.id, userId, 'human');
    if (!ok) return reply.code(404).send('Project not found');
    return reply.redirect(`/user/projects/${req.params.id}`, 303);
  });

};

export default adminPlugin;
