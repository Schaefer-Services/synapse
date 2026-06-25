/**
 * Admin UI for the Memory API.
 * Registration, Login, Mind management, Memory browser.
 */
import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import {
  createUser, verifyUser, createToken, verifyToken,
  createMind, listMinds, deleteMind,
  listMemories, searchMemories, deleteMemory, getStats, updateMemory,
  changePassword, createPasswordReset, verifyPasswordReset, usePasswordReset,
  getUserById, listAllUsers, db,
  isAdmin, isUserDisabled, getUserBannerInfo,
  CATEGORIES, PRIORITIES, SOURCES,
  verifyMemory, unverifyMemory, getUnverifiedMemories,
  getContradictions, getAuditLog, writeAudit, storeMemory,
  // Screen Remote Agent
  createInstallCode, listComputers, getComputer, deleteComputer, disableComputer,
  createCommand, listCommands,
} from '../db/index.js';
import { sendPasswordResetEmail, isSmtpConfigured } from '../lib/smtp.js';
import { detectLang, t, buildLangSelector, LANGUAGES } from '../lib/i18n.js';

const SESSION_COOKIE = 'memory_session';
const SESSION_TTL = 30 * 86400; // 30 days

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
export function buildImpersonationBanner(req: any): string | undefined {
  const adminUserId = req?.cookies?.['admin_impersonate'];
  const currentUserId = req?.userId as string | undefined;
  if (!adminUserId || !currentUserId || adminUserId === currentUserId) return undefined;
  // Look up the impersonated user's display info for the banner text.
  const info = getUserBannerInfo(currentUserId);
  const displayName = info?.display_name || info?.email || currentUserId;
  return `<span>⚠️ Sie sind als <strong>${escapeHtml(displayName)}</strong> angemeldet (Impersonation).</span>` +
    `<a href="/admin/panel/impersonate/exit" style="background:var(--warn);color:#0a0c10;padding:4px 10px;border-radius:4px;text-decoration:none;font-weight:700">↩ Zurück zum Admin</a>`;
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
 * shown in the nav. The route layer checks isAdmin(userId) once per request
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
  const adminLink = (userId && showAdminLink) ? `<a href="/admin/panel" style="color:var(--warn);font-weight:600">👑 Admin Panel</a>` : '';
  const nav = userId ? `
    <nav>
      <div class="brand">🧠 <span>${t(l, 'nav.brand')}</span></div>
      <a href="/dashboard">${t(l, 'nav.dashboard')}</a>
      <a href="/memories">${t(l, 'nav.memories')}</a>
      <a href="/verify">${t(l, 'nav.verify')}</a>
      <a href="/admin/minds">${t(l, 'nav.minds')}</a>
      <a href="/tasks">${t(l, 'nav.tasks')}</a>
      <a href="/audit">${t(l, 'nav.audit')}</a>
      <a href="/computers">${t(l, 'nav.computers')}</a>
      <a href="/admin/scripts">${t(l, 'nav.scripts')}</a>
      <a href="/chat">${t(l, 'nav.chat')}</a>
      <a href="/settings">${t(l, 'nav.settings')}</a>
      ${adminLink}
      ${langSelector}
      <a href="/logout" style="color:var(--err)">${t(l, 'nav.logout')}</a>
    </nav>` : '';
  const bannerHtml = banner ? `<div style="background:#4a3a1a;color:var(--warn);padding:10px 24px;border-bottom:1px solid #6a5a2a;font-weight:600;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">${banner}</div>` : '';
  return `<!doctype html>
<html lang="${l}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0a0c10">
<title>${escapeHtml(title)} · 🧠 Memory</title>
<style>
  :root { --bg:#0a0c10; --fg:#e6e9ef; --muted:#8b94a3; --acc:#7c9cff; --acc2:#4ade80; --warn:#fbbf24; --err:#f87171; --code:#141923; }
  * { box-sizing: border-box; }
  body { background: var(--bg); color: var(--fg); font: 14px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; }
  nav { background: #11141c; padding: 12px 24px; border-bottom: 1px solid #232834; display: flex; gap: 20px; align-items: center; flex-wrap: wrap; }
  nav .brand { font-size: 1.1em; font-weight: 700; margin-right: auto; }
  nav .brand span { color: var(--acc); }
  nav a { color: var(--muted); text-decoration: none; }
  nav a:hover { color: var(--acc); }
  nav a:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; border-radius: 4px; }
  main { max-width: 1000px; margin: 0 auto; padding: 24px 20px; }
  a:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
  h1 { font-size: 1.5rem; margin: 0 0 16px; }
  h2 { font-size: 1.1rem; margin: 20px 0 10px; color: var(--acc); }
  .card { background: #11141c; border: 1px solid #232834; border-radius: 8px; padding: 16px 20px; margin-bottom: 14px; }
  .card.warn { border-color: #4a3a1a; }
  .card.ok { border-color: #1a3a26; }
  .card.err { border-color: #4a1a1a; }
  code { background: var(--code); padding: 2px 6px; border-radius: 4px; font-size: 0.9em; }
  pre { background: var(--code); padding: 14px; border-radius: 6px; overflow-x: auto; white-space: pre-wrap; word-wrap: break-word; }
  input, textarea, select { background: var(--code); color: var(--fg); border: 1px solid #232834; padding: 8px 12px; border-radius: 6px; font: inherit; width: 100%; }
  input[type=submit], button, .btn { background: var(--acc); color: #0a0c10; border: none; padding: 8px 16px; border-radius: 6px; font-weight: 600; cursor: pointer; text-decoration: none; display: inline-block; }
  button.danger { background: var(--err); }
  button.secondary { background: #2a3142; color: var(--fg); }
  .muted { color: var(--muted); }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 8px 10px; text-align: left; border-bottom: 1px solid #1f242f; font-size: 0.9em; vertical-align: top; }
  th { color: var(--muted); font-weight: 600; font-size: 0.8em; text-transform: uppercase; letter-spacing: 0.04em; }
  .badge { display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: 0.76em; }
  .badge.critical { background: #4a1a1a; color: var(--err); }
  .badge.high { background: #4a3a1a; color: var(--warn); }
  .badge.normal, .badge.medium { background: #1a2536; color: var(--acc); }
  .badge.low { background: #1a3a26; color: var(--acc2); }
  .badge.cat { background: #232834; color: var(--fg); }
  .tag { display: inline-block; padding: 1px 6px; margin: 1px; background: #1a2030; border-radius: 3px; font-size: 0.78em; color: var(--muted); }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
  @media (max-width: 700px) {
    .grid2 { grid-template-columns: 1fr; }
    nav { padding: 8px 12px; gap: 8px; }
    nav a { padding: 6px 10px; font-size: 0.88em; }
    main { padding: 16px 12px; }
    input[type=submit], button, .btn { padding: 10px 16px; }
    table { font-size: 0.85em; }
    th, td { padding: 6px 8px; }
  }
</style>
</head>
<body>
<a href="#main-content" class="sr-only">Skip to main content</a>
${nav}
${bannerHtml}
<main id="main-content">
${body}
</main>
</body>
</html>`;
}

const adminPlugin: FastifyPluginAsync = async (app) => {

  // GET /register → redirect to /auth
  app.get('/register', async (_req, reply) => {
    return reply.redirect('/auth?tab=register', 303);
  });

  // GET /login → redirect to /auth
  app.get('/login', async (req, reply) => {
    const redirect = (req.query as any).redirect || '/dashboard';
    return reply.redirect(`/auth?redirect=${redirect}`, 303);
  });

  // GET /logout
  app.get('/logout', async (_req, reply) => {
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.redirect('/login', 303);
  });

  // Auth guard
  app.addHook('onRequest', async (req, reply) => {
    // Allow public pages
    if (req.url === '/register' || req.url === '/login' ||
        req.url.startsWith('/register?') || req.url.startsWith('/login?') ||
        req.url.startsWith('/auth') || req.url.startsWith('/forgot-password') ||
        req.url.startsWith('/reset-password')) return;
    const cookie = (req as any).cookies?.[SESSION_COOKIE];
    if (!cookie) return reply.redirect('/login', 303);
    const payload = verifyToken(cookie);
    if (!payload) return reply.redirect('/login', 303);
    // Disabled-user lockout: an admin who locked a user must not be able to
    // keep using their existing session. We clear the cookie and bounce them
    // to /login so the next login attempt sees the disabled error. This runs
    // AFTER verifyToken (so we have a userId) and BEFORE any route handler.
    if (isUserDisabled(payload.userId)) {
      reply.clearCookie(SESSION_COOKIE, { path: '/' });
      return reply.redirect('/login?error=disabled', 303);
    }
    (req as any).userId = payload.userId;
  });

  // GET /dashboard
  app.get('/dashboard', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const minds = listMinds(userId);
    let totalMemories = 0;
    let totalUnverified = 0;
    let totalVerified = 0;
    for (const m of minds) {
      const stats = getStats(m.id);
      (m as any).memory_count = stats.total;
      (m as any).unverified_count = stats.unverified || 0;
      (m as any).verified_count = stats.verified || 0;
      totalMemories += stats.total;
      totalUnverified += stats.unverified || 0;
      totalVerified += stats.verified || 0;
    }
    const mindsBlock = minds.length ? `
      <table>
        <tr><th>${t(lang, 'dash.your_minds')}</th><th>${t(lang, 'dash.memories')}</th><th>${t(lang, 'dash.verified')}</th><th>${t(lang, 'dash.pending_verification')}</th><th>Mind Key</th><th>${t(lang, 'mem.created')}</th><th></th></tr>
        ${minds.map((m: any) => `
          <tr>
            <td><strong>${escapeHtml(m.name)}</strong></td>
            <td>${m.memory_count}</td>
            <td>${m.verified_count}</td>
            <td>${m.unverified_count > 0 ? `<a href="/verify?mind=${m.id}" style="color:var(--warn);font-weight:600">${m.unverified_count}</a>` : `<span class="muted">0</span>`}</td>
            <td><code style="font-size:0.8em">${escapeHtml(m.mind_key.slice(0, 20))}...</code></td>
            <td class="muted">${new Date(m.created_at * 1000).toISOString().slice(0, 10)}</td>
            <td>
              <a class="btn secondary" href="/memories?mind=${m.id}" style="font-size:0.8em;padding:4px 8px">${t(lang, 'dash.browse')}</a>
              <a class="btn secondary" href="/minds/${m.id}/key" style="font-size:0.8em;padding:4px 8px">${t(lang, 'dash.show_key')}</a>
            </td>
          </tr>
        `).join('')}
      </table>` : `<p class="muted">${t(lang, 'dash.no_minds')}</p>`;

    // Show a prominent alert if there are unverified memories.
    const verifyAlert = totalUnverified > 0 ? `
      <div class="card warn" style="margin-bottom:16px">
        <strong>⚠️ ${totalUnverified} ${t(lang, 'dash.pending_verification')}</strong>
        <p style="margin:8px 0 0 0"><a class="btn" href="/verify" style="font-size:0.85em">${t(lang, 'nav.verify')} →</a></p>
      </div>` : '';

    // Onboarding nudge for new users with 0 minds
    const onboardingNudge = minds.length === 0 ? `
      <div class="card ok" style="margin-bottom:16px;border-left:4px solid var(--acc2)">
        <h2 style="margin-top:0">${t(lang, 'dash.onboarding_title')}</h2>
        <p style="margin:0 0 12px 0">${t(lang, 'dash.onboarding_body')}</p>
        <ol style="margin:0;padding-left:20px;color:var(--muted);font-size:0.92em;line-height:1.9">
          <li>${t(lang, 'dash.onboarding_step1')}</li>
          <li>${t(lang, 'dash.onboarding_step2')}</li>
          <li>${t(lang, 'dash.onboarding_step3')}</li>
        </ol>
      </div>` : '';

    return reply.type('text/html').send(shell('Dashboard', `
      <h1>${t(lang, 'dash.title')}</h1>
      ${onboardingNudge}
      ${verifyAlert}
      <div class="grid2">
        <div class="card"><strong>${minds.length}</strong> ${t(lang, 'dash.minds')}</div>
        <div class="card"><strong>${totalMemories}</strong> ${t(lang, 'dash.total_memories')}</div>
        <div class="card"><strong>${totalVerified}</strong> ${t(lang, 'dash.verified')}</div>
        <div class="card"><strong style="color:var(--warn)">${totalUnverified}</strong> ${t(lang, 'dash.pending_verification')}</div>
      </div>
      <h2>${t(lang, 'dash.your_minds')}</h2>
      ${mindsBlock}
      <h2>${t(lang, 'dash.quick_actions')}</h2>
      <div class="card">
        <p>
          <a class="btn" href="/chat">💬 ${t(lang, 'dash.open_chat')}</a>
          <a class="btn secondary" href="/import">${t(lang, 'dash.import_export')}</a>
          <a class="btn secondary" href="/memories">🔍 ${t(lang, 'dash.view_memories')}</a>
          <a class="btn secondary" href="/audit">${t(lang, 'dash.view_audit')}</a>
          ${isAdmin(userId) ? '<a class="btn secondary" href="/admin/panel" style="background:#4a3a1a;color:var(--warn)">👑 Admin Panel</a>' : ''}
        </p>
        <p class="muted" style="margin-top:8px;font-size:0.85em">
          ${t(lang, 'dash.import_hint')}
        </p>
        ${minds.length === 0 ? `<p class="muted" style="margin-top:6px;font-size:0.82em;font-style:italic">💡 ${t(lang, 'dash.actions_locked')}</p>` : ''}
      </div>
      <h2>${t(lang, 'dash.create_mind')}</h2>
      <form method="POST" action="/minds/new" style="max-width:500px">
        <p><label>${t(lang, 'dash.name_label')}</label><input type="text" name="name" required></p>
        <p><label>${t(lang, 'dash.desc_label')}</label><input type="text" name="description"></p>
        <button type="submit">${t(lang, 'dash.create_mind')}</button>
      </form>
    `, userId, lang, buildImpersonationBanner(req), isAdmin(userId)));
  });

  // POST /minds/new (form)
  app.post('/minds/new', async (req, reply) => {
    const userId = (req as any).userId;
    const body = req.body as any;
    if (!body?.name) return reply.redirect('/dashboard', 303);
    const mind = createMind(userId, body.name, body.description, detectLang(req));
    return reply.redirect(`/minds/${mind.id}/key`, 303);
  });

  // GET /minds/:id/key – show the full mind key
  app.get<{ Params: { id: string } }>('/minds/:id/key', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const minds = listMinds(userId);
    const mind = minds.find(m => m.id === req.params.id);
    if (!mind) return reply.code(404).type('text/html').send(shell('Error', '<div class="card err">Mind not found.</div>', userId, lang));
    const systemPrompt = `You have an external memory at https://synapse.schaefer.zone.
Use this Mind Key as Bearer token: ${mind.mind_key}

At the START of every session, call:
  GET /memory/recall  (returns all memories as readable text)

When you learn something new, call:
  POST /memory  (store a new memory)

To search your memories:
  GET /memory/search?q=keyword`;
    return reply.type('text/html').send(shell('Mind Key', `
      <h1>${t(lang, 'mindkey.title', { name: mind.name })}</h1>
      <div class="card ok">
        <p style="margin-top:0">${t(lang, 'mindkey.explain')}</p>
        <pre id="mind-key-pre" style="font-size:0.85em;word-break:break-all">${escapeHtml(mind.mind_key)}</pre>
        <button type="button" class="btn secondary" onclick="copyText(document.getElementById('mind-key-pre').textContent, this)">${t(lang, 'mindkey.copy_key')}</button>
      </div>
      <div class="card">
        <h2>${t(lang, 'mindkey.quickstart')}</h2>
        <p>${t(lang, 'mindkey.prompt_intro')}</p>
        <pre id="sys-prompt-pre" style="font-size:0.85em">${escapeHtml(systemPrompt)}</pre>
        <button type="button" class="btn secondary" onclick="copyText(document.getElementById('sys-prompt-pre').textContent, this)">${t(lang, 'mindkey.copy_prompt')}</button>
      </div>
      <div class="card" style="border-left:4px solid var(--warn)">
        <p style="margin:0;font-size:0.9em">${t(lang, 'mindkey.security')}</p>
      </div>
      <p>
        <a class="btn secondary" href="/dashboard">${t(lang, 'mindkey.back')}</a>
        <a class="btn" href="/chat">${t(lang, 'mindkey.next_chat')}</a>
        <a class="btn secondary" href="/memories?mind=${mind.id}">${t(lang, 'mindkey.next_memories')}</a>
      </p>
      <script>
        function copyText(text, btn) {
          var original = btn.textContent;
          function ok() { btn.textContent = '${t(lang, 'mindkey.copied')}'; btn.style.background = 'var(--acc2)'; btn.style.color = '#0a0c10'; setTimeout(function(){ btn.textContent = original; btn.style.background = ''; btn.style.color = ''; }, 2200); }
          function fail() { btn.textContent = '${t(lang, 'mindkey.copy_failed')}'; setTimeout(function(){ btn.textContent = original; }, 2200); }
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
  app.get('/memories', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = listMinds(userId);
    const mindId = (req.query as any).mind || minds[0]?.id;
    const mind = minds.find(m => m.id === mindId);
    if (!mind) return reply.redirect('/dashboard', 303);

    const q = (req.query as any).q;
    const category = (req.query as any).category;
    let memories: any[];
    if (q) {
      memories = searchMemories(mind.id, q, 200);
    } else {
      memories = listMemories(mind.id, { category, limit: 500 });
    }
    const stats = getStats(mind.id);

    const mindSelect = minds.map((m: any) =>
      `<option value="${m.id}" ${m.id === mindId ? 'selected' : ''}>${escapeHtml(m.name)} (${m.id === mindId ? stats.total : getStats(m.id).total})</option>`
    ).join('');

    return reply.type('text/html').send(shell('Memories', `
      <h1>Memories</h1>
      <form method="GET" action="/memories" style="display:flex;gap:10px;margin-bottom:16px">
        <select name="mind" style="width:auto">${mindSelect}</select>
        <input type="text" name="q" placeholder="Search..." value="${escapeHtml(q || '')}" style="flex:1">
        <select name="category" style="width:auto">
          <option value="">All categories</option>
          ${CATEGORIES.map(c => `<option value="${c}" ${category === c ? 'selected' : ''}>${c}</option>`).join('')}
        </select>
        <button type="submit">Filter</button>
      </form>
      <div class="card muted" style="font-size:0.9em">
        ${memories.length} memories · ${stats.total} total · ${stats.verified || 0} verified ✓ · ${stats.unverified || 0} pending
      </div>
      ${memories.map((m: any) => {
        // Trust badges: source + confidence + verification status
        const sourceBadge = `<span class="badge cat" title="Source: ${escapeHtml(m.source || 'agent')}">${escapeHtml(m.source || 'agent')}</span>`;
        const verifiedBadge = m.verified_at
          ? `<span class="badge" style="background:#1a3a26;color:var(--acc2)" title="Verified by human on ${new Date(m.verified_at * 1000).toISOString().slice(0,19)}">✓ verified</span>`
          : `<span class="badge" style="background:#3a2f1f;color:var(--warn)" title="Not yet verified by human">unverified</span>`;
        const confBadge = m.confidence !== undefined && m.confidence !== null
          ? `<span class="badge cat" title="Confidence">${(m.confidence * 100).toFixed(0)}%</span>`
          : '';
        // Verify/Unverify button
        const verifyBtn = m.verified_at
          ? `<form method="POST" action="/memories/${m.id}/unverify?mind=${mind.id}" style="display:inline"><button type="submit" class="secondary" style="font-size:0.72em;padding:3px 8px" title="Revoke verification">Unverify</button></form>`
          : `<form method="POST" action="/memories/${m.id}/verify?mind=${mind.id}" style="display:inline"><button type="submit" style="font-size:0.72em;padding:3px 8px;background:var(--acc2);color:#0a0c10" title="Mark as verified ground truth">✓ Verify</button></form>`;
        return `
        <div class="card" style="margin-bottom:8px">
          <div style="display:flex;justify-content:space-between;align-items:start;flex-wrap:wrap;gap:6px">
            <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center">
              <span class="badge cat">${m.category}</span>
              <span class="badge ${m.priority}">${m.priority}</span>
              ${m.key ? `<code style="font-size:0.8em">${escapeHtml(m.key)}</code>` : ''}
              ${sourceBadge}
              ${confBadge}
              ${verifiedBadge}
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              ${verifyBtn}
              <a class="btn secondary" href="/memories/${m.id}/edit?mind=${mind.id}" style="font-size:0.75em;padding:3px 8px">Edit</a>
              <form method="POST" action="/memories/${m.id}/delete?mind=${mind.id}" style="display:inline"
                    onsubmit="return confirm('Delete this memory?')">
                <button type="submit" class="danger" style="font-size:0.75em;padding:3px 8px">Del</button>
              </form>
            </div>
          </div>
          <pre style="margin:8px 0 4px 0;font-size:0.9em;white-space:pre-wrap">${escapeHtml(m.content)}</pre>
          ${m.tags.length > 0 ? `<div>${m.tags.map((t: string) => `<span class="tag">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
          <div class="muted" style="font-size:0.78em;margin-top:4px">Updated: ${new Date(m.updated_at * 1000).toISOString().slice(0,19)}${m.verified_at ? ` · Verified: ${new Date(m.verified_at * 1000).toISOString().slice(0,19)}` : ''}</div>
        </div>`;
      }).join('')}
      <h2>Add Memory</h2>
      <form method="POST" action="/memories/new?mind=${mind.id}" style="max-width:600px">
        <p><label>Category</label>
          <select name="category">${CATEGORIES.map(c => `<option value="${c}">${c}</option>`).join('')}</select>
        </p>
        <p><label>Key (optional, for upsert)</label><input type="text" name="key"></p>
        <p><label>Content</label><textarea name="content" rows="3" required></textarea></p>
        <p><label>Tags (comma-separated)</label><input type="text" name="tags" placeholder="personal, project"></p>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
          <p><label>Priority</label>
            <select name="priority">${PRIORITIES.map(p => `<option value="${p}">${p}</option>`).join('')}</select>
          </p>
          <p><label>Source (who/what produced this?)</label>
            <select name="source">
              ${SOURCES.map(s => `<option value="${s}" ${s === 'user' ? 'selected' : ''}>${s}${s === 'user' ? ' (you told the AI)' : s === 'agent' ? ' (AI inferred)' : ''}</option>`).join('')}
            </select>
          </p>
        </div>
        <button type="submit">Store Memory</button>
      </form>
    `, userId));
  });

  // POST /memories/new (form)
  app.post('/memories/new', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = listMinds(userId);
    const mindId = (req.query as any).mind;
    const mind = minds.find(m => m.id === mindId);
    if (!mind) return reply.redirect('/dashboard', 303);

    const body = req.body as any;
    const tags = (body.tags || '').split(',').map((t: string) => t.trim()).filter(Boolean);
    const result = storeMemory(mind.id, {
      category: body.category,
      key: body.key || undefined,
      content: body.content,
      tags,
      priority: body.priority || 'normal',
      source: body.source || 'user',  // human-created via admin UI defaults to 'user'
    });
    writeAudit(mind.id, {
      action: result.updated ? 'memory.updated' : 'memory.stored',
      target_id: result.id,
      details: { category: body.category, key: body.key || null, source: body.source || 'user', priority: body.priority || 'normal', via: 'admin_ui' },
      actor: 'human',
    });
    return reply.redirect(`/memories?mind=${mindId}`, 303);
  });

  // GET /memories/:id/edit
  app.get<{ Params: { id: string } }>('/memories/:id/edit', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = listMinds(userId);
    const mindId = (req.query as any).mind;
    const mind = minds.find(m => m.id === mindId);
    if (!mind) return reply.redirect('/dashboard', 303);

    const memories = listMemories(mind.id, { limit: 10000 });
    const mem = memories.find(m => m.id === req.params.id);
    if (!mem) return reply.code(404).type('text/html').send(shell('Error', '<div class="card err">Memory not found.</div>', userId, detectLang(req)));

    return reply.type('text/html').send(shell('Edit Memory', `
      <h1>Edit Memory</h1>
      <form method="POST" action="/memories/${mem.id}/update?mind=${mind.id}" style="max-width:600px">
        <p><label>Category</label>
          <select name="category">${CATEGORIES.map(c => `<option value="${c}" ${mem.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
        </p>
        <p><label>Content</label><textarea name="content" rows="5" required>${escapeHtml(mem.content)}</textarea></p>
        <p><label>Tags (comma-separated)</label><input type="text" name="tags" value="${escapeHtml(mem.tags.join(', '))}"></p>
        <p><label>Priority</label>
          <select name="priority">${PRIORITIES.map(p => `<option value="${p}" ${mem.priority === p ? 'selected' : ''}>${p}</option>`).join('')}</select>
        </p>
        <button type="submit">Update</button>
        <a class="btn secondary" href="/memories?mind=${mind.id}">Cancel</a>
      </form>
    `, userId));
  });

  // POST /memories/:id/update
  app.post<{ Params: { id: string } }>('/memories/:id/update', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = listMinds(userId);
    const mindId = (req.query as any).mind;
    const mind = minds.find(m => m.id === mindId);
    if (!mind) return reply.redirect('/dashboard', 303);

    const body = req.body as any;
    const tags = (body.tags || '').split(',').map((t: string) => t.trim()).filter(Boolean);
    updateMemory(mind.id, req.params.id, {
      category: body.category,
      content: body.content,
      tags,
      priority: body.priority,
    });
    return reply.redirect(`/memories?mind=${mindId}`, 303);
  });

  // POST /memories/:id/delete
  app.post<{ Params: { id: string } }>('/memories/:id/delete', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = listMinds(userId);
    const mindId = (req.query as any).mind;
    const mind = minds.find(m => m.id === mindId);
    if (!mind) return reply.redirect('/dashboard', 303);
    deleteMemory(mind.id, req.params.id);
    writeAudit(mind.id, {
      action: 'memory.deleted',
      target_id: req.params.id,
      details: { via: 'admin_ui' },
      actor: 'human',
    });
    return reply.redirect(`/memories?mind=${mindId}`, 303);
  });

  // POST /memories/:id/verify — mark as human-verified ground truth
  app.post<{ Params: { id: string } }>('/memories/:id/verify', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = listMinds(userId);
    const mindId = (req.query as any).mind;
    const mind = minds.find(m => m.id === mindId);
    if (!mind) return reply.redirect('/dashboard', 303);
    const result = verifyMemory(mind.id, req.params.id, userId);
    if (result) {
      writeAudit(mind.id, {
        action: 'memory.verified',
        target_id: req.params.id,
        details: { verified_by: userId, via: 'admin_ui' },
        actor: 'human',
      });
    }
    // Redirect back to wherever the user came from (memories list or verify queue)
    const referer = req.headers.referer || `/memories?mind=${mindId}`;
    return reply.redirect(referer, 303);
  });

  // POST /memories/:id/unverify — revoke human verification
  app.post<{ Params: { id: string } }>('/memories/:id/unverify', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = listMinds(userId);
    const mindId = (req.query as any).mind;
    const mind = minds.find(m => m.id === mindId);
    if (!mind) return reply.redirect('/dashboard', 303);
    const result = unverifyMemory(mind.id, req.params.id);
    if (result) {
      writeAudit(mind.id, {
        action: 'memory.unverified',
        target_id: req.params.id,
        details: { revoked_by: userId, via: 'admin_ui' },
        actor: 'human',
      });
    }
    const referer = req.headers.referer || `/memories?mind=${mindId}`;
    return reply.redirect(referer, 303);
  });

  // ===================================================================
  // Verification Queue: GET /verify
  // Shows all unverified memories across all of the user's minds.
  // The human reviews them and either verifies (✓) or deletes.
  // ===================================================================
  app.get('/verify', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = listMinds(userId);
    const selectedMindId = (req.query as any).mind || minds[0]?.id;

    // Gather unverified memories from the selected mind (or all minds).
    let unverified: any[] = [];
    const mindMap = new Map(minds.map((m: any) => [m.id, m]));
    if (selectedMindId && mindMap.has(selectedMindId)) {
      unverified = getUnverifiedMemories(selectedMindId, 200).map((m: any) => ({
        ...m,
        mind_name: mindMap.get(selectedMindId).name,
      }));
    } else {
      // Aggregate across all minds (cap at 50 per mind to avoid overload)
      for (const m of minds) {
        const items = getUnverifiedMemories(m.id, 50).map((item: any) => ({
          ...item,
          mind_name: m.name,
        }));
        unverified.push(...items);
      }
    }

    // Also surface potential contradictions as a separate section.
    const contradictions = selectedMindId && mindMap.has(selectedMindId)
      ? getContradictions(selectedMindId)
      : [];

    const mindSelect = minds.map((m: any) => {
      const s = getStats(m.id);
      return `<option value="${m.id}" ${m.id === selectedMindId ? 'selected' : ''}>${escapeHtml(m.name)} (${s.unverified || 0} pending)</option>`;
    }).join('');
    const allMindsOption = `<option value="" ${!selectedMindId ? 'selected' : ''}>All minds</option>`;

    return reply.type('text/html').send(shell('Verification Queue', `
      <h1>✓ Verification Queue</h1>
      <div class="card muted" style="font-size:0.9em;margin-bottom:16px">
        ${unverified.length} unverified memories${selectedMindId ? ` in ${escapeHtml(mindMap.get(selectedMindId).name)}` : ' across all minds'}.
        Verified memories become ground truth (confidence = 1.0).
      </div>
      <form method="GET" action="/verify" style="margin-bottom:16px">
        <select name="mind" style="width:auto" onchange="this.form.submit()">
          ${allMindsOption}
          ${mindSelect}
        </select>
      </form>
      ${unverified.length === 0 ? `
        <div class="card ok">
          <strong>✓ All caught up!</strong>
          <p class="muted" style="margin:6px 0 0 0">No unverified memories. Your LLM's claims have all been confirmed.</p>
        </div>
      ` : unverified.map((m: any) => {
        const sourceBadge = `<span class="badge cat">${escapeHtml(m.source || 'agent')}</span>`;
        const confBadge = m.confidence !== undefined
          ? `<span class="badge cat" title="Confidence">${(m.confidence * 100).toFixed(0)}%</span>`
          : '';
        return `
        <div class="card" style="margin-bottom:8px">
          <div style="display:flex;justify-content:space-between;align-items:start;flex-wrap:wrap;gap:6px;margin-bottom:6px">
            <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center">
              <span class="badge cat">${m.category}</span>
              <span class="badge ${m.priority}">${m.priority}</span>
              ${m.key ? `<code style="font-size:0.8em">${escapeHtml(m.key)}</code>` : ''}
              ${sourceBadge}
              ${confBadge}
              <span class="badge" style="background:#3a2f1f;color:var(--warn)">unverified</span>
              ${!selectedMindId ? `<span class="tag" style="background:#1a2536;color:var(--acc)">${escapeHtml(m.mind_name)}</span>` : ''}
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <form method="POST" action="/memories/${m.id}/verify?mind=${m.mind_id}" style="display:inline">
                <button type="submit" style="font-size:0.78em;padding:4px 10px;background:var(--acc2);color:#0a0c10;font-weight:600">✓ Verify</button>
              </form>
              <form method="POST" action="/memories/${m.id}/delete?mind=${m.mind_id}" style="display:inline"
                    onsubmit="return confirm('Delete this memory?')">
                <button type="submit" class="danger" style="font-size:0.78em;padding:4px 10px">Delete</button>
              </form>
            </div>
          </div>
          <pre style="margin:4px 0;font-size:0.9em;white-space:pre-wrap">${escapeHtml(m.content)}</pre>
          ${m.tags.length > 0 ? `<div>${m.tags.map((t: string) => `<span class="tag">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
          <div class="muted" style="font-size:0.78em;margin-top:4px">Stored: ${new Date(m.created_at * 1000).toISOString().slice(0,19)} · Updated: ${new Date(m.updated_at * 1000).toISOString().slice(0,19)}</div>
        </div>`;
      }).join('')}

      ${contradictions.length > 0 ? `
        <h2 style="margin-top:32px;color:var(--err)">⚠️ Potential Contradictions (${contradictions.length})</h2>
        <div class="card err" style="margin-bottom:12px">
          <p style="margin:0;font-size:0.9em">
            <strong>Heuristic flag:</strong> these memories share the same <code>key</code> but have different content.
            This doesn't always mean a real contradiction — sometimes the agent legitimately updates a value.
            Review and resolve manually.
          </p>
        </div>
        ${contradictions.map((c: any) => `
          <div class="card" style="margin-bottom:12px;border-color:#4a1a1a">
            <h3 style="margin:0 0 8px 0;color:var(--err)">Key: <code>${escapeHtml(c.key)}</code> · ${c.count} variants</h3>
            ${c.variants.map((v: any, i: number) => `
              <div style="margin:6px 0;padding:8px;background:#141923;border-radius:4px">
                <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px;font-size:0.8em" class="muted">
                  <span>Variant ${i + 1} · source: ${escapeHtml(v.source)} · confidence: ${(v.confidence * 100).toFixed(0)}%${v.verified ? ' · ✓ verified' : ''}</span>
                  <span>${new Date(v.updated_at * 1000).toISOString().slice(0,19)}</span>
                </div>
                <pre style="margin:4px 0;font-size:0.85em;white-space:pre-wrap">${escapeHtml(v.content)}</pre>
              </div>
            `).join('')}
          </div>
        `).join('')}
      ` : ''}
    `, userId));
  });

  // ===================================================================
  // Audit Log: GET /audit
  // Transparent record of every state-changing operation.
  // ===================================================================
  app.get('/audit', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = listMinds(userId);
    const selectedMindId = (req.query as any).mind || minds[0]?.id;
    const actionFilter = (req.query as any).action;

    if (!selectedMindId || !minds.find((m: any) => m.id === selectedMindId)) {
      return reply.type('text/html').send(shell('Audit Log', `
        <h1>📜 Audit Log</h1>
        <div class="card muted">Select a mind to view its audit log.</div>
      `, userId));
    }

    const mind = minds.find((m: any) => m.id === selectedMindId);
    const log = getAuditLog(selectedMindId, 200, actionFilter);
    const mindSelect = minds.map((m: any) =>
      `<option value="${m.id}" ${m.id === selectedMindId ? 'selected' : ''}>${escapeHtml(m.name)}</option>`
    ).join('');

    // Action types for the filter dropdown
    const actionTypes = [
      'memory.stored', 'memory.updated', 'memory.deleted',
      'memory.verified', 'memory.unverified',
      'memory.bulk_sync', 'memory.bulk_deleted',
    ];

    return reply.type('text/html').send(shell('Audit Log', `
      <h1>📜 Audit Log · ${escapeHtml(mind.name)}</h1>
      <form method="GET" action="/audit" style="display:flex;gap:10px;margin-bottom:16px">
        <select name="mind" style="width:auto" onchange="this.form.submit()">${mindSelect}</select>
        <select name="action" style="width:auto" onchange="this.form.submit()">
          <option value="">All actions</option>
          ${actionTypes.map(a => `<option value="${a}" ${actionFilter === a ? 'selected' : ''}>${a}</option>`).join('')}
        </select>
      </form>
      <div class="card muted" style="font-size:0.9em">${log.length} entries (max 200 shown)</div>
      ${log.length === 0 ? '<div class="card muted">No audit entries yet.</div>' : `
        <table>
          <tr><th>Time</th><th>Action</th><th>Target</th><th>Actor</th><th>Source</th><th>Details</th></tr>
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
      `}
    `, userId));
  });

  // GET /minds (list with delete option)
  app.get('/admin/minds', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = listMinds(userId);
    return reply.type('text/html').send(shell('Minds', `
      <h1>Your Minds</h1>
      ${minds.map((m: any) => {
        const stats = getStats(m.id);
        return `
          <div class="card">
            <h2>${escapeHtml(m.name)}</h2>
            <p class="muted">${escapeHtml(m.description || '')}</p>
            <p><strong>${stats.total}</strong> memories</p>
            <p><code style="font-size:0.8em;word-break:break-all">${escapeHtml(m.mind_key)}</code></p>
            <div style="display:flex;gap:8px">
              <a class="btn secondary" href="/memories?mind=${m.id}">Browse Memories</a>
              <a class="btn secondary" href="/minds/${m.id}/key">Show Key</a>
              <form method="POST" action="/minds/${m.id}/delete" onsubmit="return confirm('Delete mind and ALL its memories?')">
                <button type="submit" class="danger">Delete</button>
              </form>
            </div>
          </div>
        `;
      }).join('')}
      <h2>Create New Mind</h2>
      <form method="POST" action="/minds/new" style="max-width:500px">
        <p><label>Name</label><input type="text" name="name" required></p>
        <p><label>Description</label><input type="text" name="description"></p>
        <button type="submit">Create</button>
      </form>
    `, userId));
  });

  // POST /minds/:id/delete
  app.post<{ Params: { id: string } }>('/minds/:id/delete', async (req, reply) => {
    const userId = (req as any).userId;
    deleteMind(userId, req.params.id);
    return reply.redirect('/dashboard', 303);
  });

  // ===== Settings (Password change + Account deletion) =====
  app.get('/settings', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const user = getUserById(userId);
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
        <form method="POST" action="/settings/password" style="max-width:400px">
          <p><label>${t(lang, 'settings.current_password') || 'Current Password'}</label><input type="password" name="old_password" required></p>
          <p><label>${t(lang, 'settings.new_password') || 'New Password (min 6 chars)'}</label><input type="password" name="new_password" required minlength="6"></p>
          <p><label>${t(lang, 'settings.confirm_password') || 'Confirm New Password'}</label><input type="password" name="confirm_password" required></p>
          <button type="submit">${t(lang, 'settings.change_password')}</button>
        </form>
      </div>
      <div class="card err" style="border-color:var(--err)">
        <h2>⚠️ ${t(lang, 'settings.danger_zone')}</h2>
        <p>${t(lang, 'settings.delete_account_desc')}</p>
        <form method="POST" action="/settings/delete-account" style="max-width:400px;margin-top:12px" onsubmit="return confirm(${JSON.stringify(t(lang, 'settings.delete_account_confirm'))})">
          <p><label>${t(lang, 'settings.delete_account_password')}</label><input type="password" name="password" required></p>
          <p><label>${t(lang, 'settings.delete_account_confirm')}</label><input type="text" name="confirm_text" required pattern="DELETE" placeholder="DELETE"></p>
          <button type="submit" class="danger">${t(lang, 'settings.delete_account_btn')}</button>
        </form>
      </div>
    `, userId, lang));
  });

  app.post('/settings/password', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const body = req.body as any;
    if (body.new_password !== body.confirm_password) {
      return reply.type('text/html').send(shell(t(lang, 'settings.title'), '<div class="card err">' + escapeHtml(t(lang, 'settings.password_mismatch') || 'Passwords do not match.') + '</div><a class="btn" href="/settings">' + escapeHtml(t(lang, 'common.back') || 'Back') + '</a>', userId, lang));
    }
    const ok = changePassword(userId, body.old_password, body.new_password);
    if (!ok) {
      return reply.type('text/html').send(shell(t(lang, 'settings.title'), '<div class="card err">' + escapeHtml(t(lang, 'settings.password_wrong') || 'Current password is incorrect.') + '</div><a class="btn" href="/settings">' + escapeHtml(t(lang, 'common.back') || 'Back') + '</a>', userId, lang));
    }
    return reply.type('text/html').send(shell(t(lang, 'settings.title'), '<div class="card ok">✅ ' + escapeHtml(t(lang, 'settings.password_changed') || 'Password changed successfully.') + '</div><a class="btn" href="/dashboard">' + escapeHtml(t(lang, 'nav.dashboard')) + '</a>', userId, lang));
  });

  // POST /settings/delete-account — Self-service account deletion
  app.post('/settings/delete-account', async (req, reply) => {
    const userId = (req as any).userId;
    const lang = detectLang(req);
    const body = req.body as any;

    // Verify password
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as any;
    if (!user) return reply.redirect('/logout', 303);
    const bcrypt = await import('bcryptjs');
    if (!bcrypt.compareSync(body.password || '', user.password_hash)) {
      return reply.type('text/html').send(shell(t(lang, 'settings.title'), '<div class="card err">' + escapeHtml(t(lang, 'settings.password_wrong') || 'Current password is incorrect.') + '</div><a class="btn" href="/settings">' + escapeHtml(t(lang, 'common.back') || 'Back') + '</a>', userId, lang));
    }

    // Verify confirmation text
    if (body.confirm_text !== 'DELETE') {
      return reply.type('text/html').send(shell(t(lang, 'settings.title'), '<div class="card err">' + escapeHtml(t(lang, 'settings.delete_account_confirm')) + '</div><a class="btn" href="/settings">' + escapeHtml(t(lang, 'common.back') || 'Back') + '</a>', userId, lang));
    }

    // Don't allow admin to delete themselves if they're the only admin
    const { isAdmin } = await import('../db/index.js');
    if (isAdmin(userId)) {
      const adminCount = (db.prepare('SELECT COUNT(*) as c FROM users WHERE is_admin = 1').get() as any).c;
      if (adminCount <= 1) {
        return reply.type('text/html').send(shell(t(lang, 'settings.title'), '<div class="card err">' + escapeHtml(t(lang, 'settings.last_admin') || 'Cannot delete the last admin account.') + '</div><a class="btn" href="/settings">' + escapeHtml(t(lang, 'common.back') || 'Back') + '</a>', userId, lang));
      }
    }

    // Delete the account — cascading FK deletes all minds, memories, chat, etc.
    const { deleteUserAdmin } = await import('../db/index.js');
    deleteUserAdmin(userId);

    // Clear session cookie and redirect to landing page
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.type('text/html').send(`<!doctype html><html><head><meta http-equiv="refresh" content="3;url=/"></head><body style="background:#0a0c10;color:#e6e9ef;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh"><div style="text-align:center"><h1>✅ ${escapeHtml(t(lang, 'settings.deleted'))}</h1><p>Redirecting...</p></div></body></html>`);
  });

  // ===== Agent Task Management =====

  // Ensure agent_tasks table exists
  db.exec(`
    CREATE TABLE IF NOT EXISTS agent_tasks (
      id          TEXT PRIMARY KEY,
      mind_id     TEXT NOT NULL,
      title       TEXT NOT NULL,
      description TEXT,
      status      TEXT DEFAULT 'pending',
      priority    TEXT DEFAULT 'normal',
      due_at      INTEGER,
      created_at  INTEGER NOT NULL,
      updated_at  INTEGER NOT NULL,
      completed_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_tasks_mind ON agent_tasks(mind_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_status ON agent_tasks(mind_id, status);
  `);

  // GET /tasks – List all tasks for all minds (or filter by mind)
  app.get('/tasks', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = listMinds(userId);

    if (minds.length === 0) return reply.redirect('/dashboard', 303);

    const selectedMind = (req.query as any).mind || 'all'; // default: show all
    const statusFilter = (req.query as any).status || '';

    // Build query: either all minds of this user, or a specific one
    const mindIds = minds.map((m: any) => m.id);
    let sql: string;
    const params: any[] = [];
    if (selectedMind === 'all') {
      const placeholders = mindIds.map(() => '?').join(',');
      sql = `SELECT * FROM agent_tasks WHERE mind_id IN (${placeholders})`;
      params.push(...mindIds);
    } else {
      sql = 'SELECT * FROM agent_tasks WHERE mind_id = ?';
      params.push(selectedMind);
    }
    if (statusFilter) { sql += ' AND status = ?'; params.push(statusFilter); }
    sql += ' ORDER BY CASE priority WHEN \'critical\' THEN 0 WHEN \'high\' THEN 1 WHEN \'normal\' THEN 2 WHEN \'low\' THEN 3 ELSE 2 END, created_at DESC';
    const tasks = db.prepare(sql).all(...params) as any[];

    // Index minds for quick lookup
    const mindById = new Map(minds.map((m: any) => [m.id, m]));

    const pending = tasks.filter(t => t.status === 'pending').length;
    const inProgress = tasks.filter(t => t.status === 'in_progress').length;
    const done = tasks.filter(t => t.status === 'done').length;

    const mindSelect = `<option value="all" ${selectedMind === 'all' ? 'selected' : ''}>All Minds (${mindIds.length})</option>`
      + minds.map((m: any) =>
        `<option value="${m.id}" ${m.id === selectedMind ? 'selected' : ''}>${escapeHtml(m.name)}</option>`
      ).join('');

    const statusColors: Record<string, string> = {
      pending: '#fbbf24', in_progress: '#7c9cff', done: '#4ade80', cancelled: '#8b94a3',
    };
    const statusLabels: Record<string, string> = {
      pending: '⏳ Pending', in_progress: '🔄 In Progress', done: '✅ Done', cancelled: '❌ Cancelled',
    };

    const tasksHtml = tasks.length === 0
      ? '<p class="muted" style="text-align:center;padding:40px">No tasks yet. Your AI can create tasks via <code>GET /mind/task?title=...</code> or you can add one below.</p>'
      : tasks.map((t: any) => {
        const tm = mindById.get(t.mind_id);
        return `
        <div class="card" style="margin-bottom:8px;border-left:4px solid ${statusColors[t.status] || '#8b94a3'}">
          <div style="display:flex;justify-content:space-between;align-items:start;gap:12px">
            <div style="flex:1">
              <div style="display:flex;gap:8px;align-items:center;margin-bottom:4px;flex-wrap:wrap">
                <span class="badge ${t.priority}">${t.priority}</span>
                <span style="color:${statusColors[t.status]};font-size:0.85em;font-weight:600">${statusLabels[t.status] || t.status}</span>
                ${tm ? `<span class="badge cat" title="Mind">🧠 ${escapeHtml(tm.name)}</span>` : ''}
                ${t.due_at ? `<span class="muted" style="font-size:0.78em">Due: ${new Date(t.due_at * 1000).toISOString().slice(0,10)}</span>` : ''}
              </div>
              <strong>${escapeHtml(t.title)}</strong>
              ${t.description ? `<p class="muted" style="margin:4px 0 0;font-size:0.9em;white-space:pre-wrap">${escapeHtml(t.description)}</p>` : ''}
              <div class="muted" style="font-size:0.78em;margin-top:4px">Created: ${new Date(t.created_at * 1000).toISOString().slice(0,16)}${t.completed_at ? ' · Completed: ' + new Date(t.completed_at * 1000).toISOString().slice(0,16) : ''}</div>
            </div>
            <div style="display:flex;gap:4px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end">
              ${t.status === 'pending' ? `<form method="POST" action="/tasks/${t.id}/status?mind=${t.mind_id}" style="display:inline"><input type="hidden" name="status" value="in_progress"><button type="submit" class="btn secondary" style="font-size:0.75em;padding:3px 8px">Start</button></form>` : ''}
              ${t.status === 'in_progress' ? `<form method="POST" action="/tasks/${t.id}/status?mind=${t.mind_id}" style="display:inline"><input type="hidden" name="status" value="done"><button type="submit" style="font-size:0.75em;padding:3px 8px;background:#4ade80;color:#000">Done</button></form>` : ''}
              ${t.status !== 'done' && t.status !== 'cancelled' ? `<form method="POST" action="/tasks/${t.id}/status?mind=${t.mind_id}" style="display:inline"><input type="hidden" name="status" value="cancelled"><button type="submit" class="btn secondary" style="font-size:0.75em;padding:3px 8px">Cancel</button></form>` : ''}
              ${t.status === 'done' || t.status === 'cancelled' ? `<form method="POST" action="/tasks/${t.id}/status?mind=${t.mind_id}" style="display:inline"><input type="hidden" name="status" value="pending"><button type="submit" class="btn secondary" style="font-size:0.75em;padding:3px 8px">Reopen</button></form>` : ''}
              <a class="btn secondary" href="/tasks/${t.id}/edit?mind=${t.mind_id}" style="font-size:0.75em;padding:3px 8px">Edit</a>
              <form method="POST" action="/tasks/${t.id}/delete?mind=${t.mind_id}" style="display:inline" onsubmit="return confirm('Delete this task?')">
                <button type="submit" class="danger" style="font-size:0.75em;padding:3px 8px">Del</button>
              </form>
            </div>
          </div>
        </div>
      `;
      }).join('');

    // For "Add Task" form, default to first mind if "all" is selected
    const addTaskMindId = selectedMind === 'all' ? minds[0].id : selectedMind;

    return reply.type('text/html').send(shell('Agent Tasks', `
      <h1>📋 Agent Tasks</h1>
      <div class="grid2" style="grid-template-columns:1fr 1fr 1fr;margin-bottom:16px">
        <div class="card" style="text-align:center"><strong style="color:#fbbf24">${pending}</strong><br><span class="muted" style="font-size:0.85em">Pending</span></div>
        <div class="card" style="text-align:center"><strong style="color:#7c9cff">${inProgress}</strong><br><span class="muted" style="font-size:0.85em">In Progress</span></div>
        <div class="card" style="text-align:center"><strong style="color:#4ade80">${done}</strong><br><span class="muted" style="font-size:0.85em">Done</span></div>
      </div>
      <form method="GET" action="/tasks" style="display:flex;gap:10px;margin-bottom:16px;flex-wrap:wrap">
        <select name="mind" style="width:auto">${mindSelect}</select>
        <select name="status" style="width:auto">
          <option value="" ${!statusFilter ? 'selected' : ''}>All statuses</option>
          <option value="pending" ${statusFilter === 'pending' ? 'selected' : ''}>Pending</option>
          <option value="in_progress" ${statusFilter === 'in_progress' ? 'selected' : ''}>In Progress</option>
          <option value="done" ${statusFilter === 'done' ? 'selected' : ''}>Done</option>
          <option value="cancelled" ${statusFilter === 'cancelled' ? 'selected' : ''}>Cancelled</option>
        </select>
        <button type="submit">Filter</button>
      </form>
      ${tasksHtml}
      <h2>+ Add Task</h2>
      <form method="POST" action="/tasks/new?mind=${addTaskMindId}" style="max-width:600px">
        <p><label>Title</label><input type="text" name="title" required></p>
        <p><label>Description (optional)</label><textarea name="description" rows="2"></textarea></p>
        <div style="display:flex;gap:12px">
          <div style="flex:1"><label>Priority</label>
            <select name="priority">
              <option value="normal">Normal</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="low">Low</option>
            </select>
          </div>
          <div style="flex:1"><label>Due Date (optional)</label><input type="date" name="due_date"></div>
        </div>
        <p style="margin-top:12px"><button type="submit">Create Task</button></p>
      </form>
    `, userId));
  });

  // POST /tasks/new – Create task via form
  app.post('/tasks/new', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = listMinds(userId);
    const mindId = (req.query as any).mind;
    const mind = minds.find(m => m.id === mindId);
    if (!mind) return reply.redirect('/dashboard', 303);

    const body = req.body as any;
    if (!body?.title) return reply.redirect(`/tasks`, 303);

    const { randomUUID } = await import('node:crypto');
    const id = randomUUID();
    const now = Math.floor(Date.now() / 1000);
    const dueAt = body.due_date ? Math.floor(new Date(body.due_date).getTime() / 1000) : null;

    db.prepare('INSERT INTO agent_tasks (id, mind_id, title, description, status, priority, due_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, mind.id, body.title.trim(), body.description?.trim() || null, 'pending', body.priority || 'normal', dueAt, now, now);
    return reply.redirect(`/tasks`, 303);
  });

  // POST /tasks/:id/status – Change task status
  app.post<{ Params: { id: string } }>('/tasks/:id/status', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = listMinds(userId);
    const mindId = (req.query as any).mind;
    const mind = minds.find(m => m.id === mindId);
    if (!mind) return reply.redirect('/dashboard', 303);

    const body = req.body as any;
    const newStatus = body?.status;
    if (!['pending', 'in_progress', 'done', 'cancelled'].includes(newStatus)) {
      return reply.redirect(`/tasks`, 303);
    }

    const now = Math.floor(Date.now() / 1000);
    const completedAt = newStatus === 'done' ? now : null;
    db.prepare('UPDATE agent_tasks SET status = ?, updated_at = ?, completed_at = COALESCE(?, completed_at) WHERE id = ? AND mind_id = ?')
      .run(newStatus, now, completedAt, req.params.id, mind.id);
    return reply.redirect(`/tasks`, 303);
  });

  // GET /tasks/:id/edit – Edit task form
  app.get<{ Params: { id: string } }>('/tasks/:id/edit', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = listMinds(userId);
    const mindId = (req.query as any).mind;
    const mind = minds.find(m => m.id === mindId);
    if (!mind) return reply.redirect('/dashboard', 303);

    const task = db.prepare('SELECT * FROM agent_tasks WHERE id = ? AND mind_id = ?').get(req.params.id, mind.id) as any;
    if (!task) return reply.type('text/html').send(shell('Error', '<div class="card err">Task not found.</div>', userId, detectLang(req)));

    const dueDate = task.due_at ? new Date(task.due_at * 1000).toISOString().slice(0, 10) : '';

    return reply.type('text/html').send(shell('Edit Task', `
      <h1>Edit Task</h1>
      <form method="POST" action="/tasks/${task.id}/update?mind=${mind.id}" style="max-width:600px">
        <p><label>Title</label><input type="text" name="title" value="${escapeHtml(task.title)}" required></p>
        <p><label>Description</label><textarea name="description" rows="3">${escapeHtml(task.description || '')}</textarea></p>
        <div style="display:flex;gap:12px">
          <div style="flex:1"><label>Priority</label>
            <select name="priority">
              ${['critical','high','normal','low'].map(p => `<option value="${p}" ${task.priority === p ? 'selected' : ''}>${p}</option>`).join('')}
            </select>
          </div>
          <div style="flex:1"><label>Status</label>
            <select name="status">
              ${['pending','in_progress','done','cancelled'].map(s => `<option value="${s}" ${task.status === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
          <div style="flex:1"><label>Due Date</label><input type="date" name="due_date" value="${dueDate}"></div>
        </div>
        <p style="margin-top:12px">
          <button type="submit">Update</button>
          <a class="btn secondary" href="/tasks?mind=${mind.id}">Cancel</a>
        </p>
      </form>
    `, userId));
  });

  // POST /tasks/:id/update – Save edited task
  app.post<{ Params: { id: string } }>('/tasks/:id/update', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = listMinds(userId);
    const mindId = (req.query as any).mind;
    const mind = minds.find(m => m.id === mindId);
    if (!mind) return reply.redirect('/dashboard', 303);

    const body = req.body as any;
    const now = Math.floor(Date.now() / 1000);
    const dueAt = body.due_date ? Math.floor(new Date(body.due_date).getTime() / 1000) : null;
    const completedAt = body.status === 'done' ? now : null;

    db.prepare('UPDATE agent_tasks SET title = ?, description = ?, priority = ?, status = ?, due_at = ?, updated_at = ?, completed_at = COALESCE(?, completed_at) WHERE id = ? AND mind_id = ?')
      .run(body.title?.trim(), body.description?.trim() || null, body.priority || 'normal', body.status || 'pending', dueAt, now, completedAt, req.params.id, mind.id);
    return reply.redirect(`/tasks`, 303);
  });

  // POST /tasks/:id/delete – Delete task
  app.post<{ Params: { id: string } }>('/tasks/:id/delete', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = listMinds(userId);
    const mindId = (req.query as any).mind;
    const mind = minds.find(m => m.id === mindId);
    if (!mind) return reply.redirect('/dashboard', 303);

    db.prepare('DELETE FROM agent_tasks WHERE id = ? AND mind_id = ?').run(req.params.id, mind.id);
    return reply.redirect(`/tasks`, 303);
  });

  // ===== Forgot Password =====
  app.get('/forgot-password', async (_req, reply) => {
    const smtpOk = isSmtpConfigured();
    return reply.type('text/html').send(shell('Forgot Password', `
      <h1>🔑 Forgot Password</h1>
      ${!smtpOk ? '<div class="card warn">⚠️ SMTP is not configured. Password reset via email is unavailable. Ask the admin to reset your password.</div>' : ''}
      <form method="POST" action="/forgot-password" style="max-width:400px">
        <p><label>Email</label><input type="email" name="email" required></p>
        <button type="submit" ${!smtpOk ? 'disabled' : ''}>Send Reset Link</button>
      </form>
      <p class="muted" style="margin-top:14px"><a href="/login" style="color:var(--acc)">← Back to Login</a></p>
    `));
  });

  app.post('/forgot-password', async (req, reply) => {
    const email = (req.body as any)?.email;
    if (!email) return reply.redirect('/forgot-password', 303);
    const token = createPasswordReset(email);
    if (token) {
      const resetLink = `https://${req.hostname}/reset-password?token=${token}`;
      const sent = await sendPasswordResetEmail(email, resetLink, detectLang(req));
      if (sent) {
        return reply.type('text/html').send(shell('Forgot Password', '<div class="card ok">✅ Reset link sent. Check your email.</div>', undefined, detectLang(req)));
      }
    }
    // Don't reveal if email exists or not
    return reply.type('text/html').send(shell('Forgot Password', '<div class="card ok">If the email exists, a reset link has been sent.</div>', undefined, detectLang(req)));
  });

  // GET /reset-password?token=XXX
  app.get('/reset-password', async (req, reply) => {
    const token = (req.query as any).token;
    if (!token) return reply.redirect('/forgot-password', 303);
    const reset = verifyPasswordReset(token);
    if (!reset) {
      return reply.type('text/html').send(shell('Reset Password', '<div class="card err">Invalid or expired reset link. Please request a new one.</div><a class="btn" href="/forgot-password">Request New Link</a>', undefined, detectLang(req)));
    }
    return reply.type('text/html').send(shell('Reset Password', `
      <h1>🔑 Reset Password</h1>
      <form method="POST" action="/reset-password" style="max-width:400px">
        <input type="hidden" name="token" value="${escapeHtml(token)}">
        <p><label>New Password (min 6 chars)</label><input type="password" name="new_password" required minlength="6"></p>
        <p><label>Confirm Password</label><input type="password" name="confirm_password" required></p>
        <button type="submit">Reset Password</button>
      </form>
    `));
  });

  app.post('/reset-password', async (req, reply) => {
    const body = req.body as any;
    if (body.new_password !== body.confirm_password) {
      return reply.type('text/html').send(shell('Reset Password', '<div class="card err">Passwords do not match.</div>', undefined, detectLang(req)));
    }
    const ok = usePasswordReset(body.token, body.new_password);
    if (!ok) {
      return reply.type('text/html').send(shell('Reset Password', '<div class="card err">Invalid or expired token.</div>', undefined, detectLang(req)));
    }
    return reply.type('text/html').send(shell('Reset Password', '<div class="card ok">✅ Password reset successful. You can now login.</div><a class="btn" href="/login">Login</a>', undefined, detectLang(req)));
  });

  // ===== User Management (admin) =====
  app.get('/admin/users', async (req, reply) => {
    const userId = (req as any).userId;
    // First registered user = admin
    const users = listAllUsers();
    const isFirst = users.length > 0 && users[0].id === userId;
    if (!isFirst) {
      return reply.type('text/html').send(shell('Access Denied', '<div class="card err">Admin access required.</div>', userId, detectLang(req)));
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
    return reply.type('text/html').send(shell('User Management', `
      <h1>👥 User Management</h1>
      <table>
        <tr><th>Email</th><th>Name</th><th>Minds</th><th>Memories</th><th>Registered</th></tr>
        ${usersHtml}
      </table>
    `, userId));
  });

  // ===== Script Management (User-level, shared across all minds) =====

  // GET /scripts — list all scripts for the logged-in user
  app.get('/admin/scripts', async (req, reply) => {
    const userId = (req as any).userId;
    const scripts = db.prepare(
      `SELECT name, description, language, length(content) as size,
              created_at, updated_at
       FROM agent_scripts WHERE user_id = ?
       ORDER BY name`
    ).all(userId) as any[];

    const scriptsHtml = scripts.length === 0
      ? '<p class="muted" style="text-align:center;padding:40px">No scripts yet. Scripts stored here survive container resets and can be fetched via <code>curl -s -H "Authorization: Bearer $MIND_KEY" https://synapse.schaefer.zone/script/NAME | bash</code></p>'
      : scripts.map((s: any) => `
        <div class="card" style="margin-bottom:8px">
          <div style="display:flex;justify-content:space-between;align-items:start;gap:12px">
            <div style="flex:1">
              <div style="display:flex;gap:8px;align-items:center;margin-bottom:4px;flex-wrap:wrap">
                <span class="badge cat">${s.language}</span>
                <strong style="font-family:monospace">${escapeHtml(s.name)}</strong>
                <span class="muted" style="font-size:0.78em">${s.size} bytes</span>
              </div>
              ${s.description ? `<p class="muted" style="margin:4px 0 0;font-size:0.9em">${escapeHtml(s.description)}</p>` : ''}
              <div class="muted" style="font-size:0.78em;margin-top:4px">Created: ${new Date(s.created_at * 1000).toISOString().slice(0,16)} · Updated: ${new Date(s.updated_at * 1000).toISOString().slice(0,16)}</div>
            </div>
            <div style="display:flex;gap:4px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end">
              <a class="btn secondary" href="/admin/scripts/${encodeURIComponent(s.name)}/edit" style="font-size:0.75em;padding:3px 8px">Edit</a>
              <a class="btn secondary" href="/admin/scripts/${encodeURIComponent(s.name)}/view" style="font-size:0.75em;padding:3px 8px">View</a>
              <form method="POST" action="/admin/scripts/${encodeURIComponent(s.name)}/delete" style="display:inline" onsubmit="return confirm('Delete this script?')">
                <button type="submit" class="danger" style="font-size:0.75em;padding:3px 8px">Del</button>
              </form>
            </div>
          </div>
        </div>
      `).join('');

    return reply.type('text/html').send(shell('Scripts', `
      <h1>📜 Script Store</h1>
      <p class="muted">Persistent scripts shared across all your minds. Survive container resets. Fetch via <code>curl -s -H "Authorization: Bearer $MIND_KEY" https://synapse.schaefer.zone/script/NAME | bash</code></p>
      <div style="margin:12px 0">
        <a class="btn" href="/admin/scripts/new">+ New Script</a>
        <a class="btn secondary" href="/admin/scripts/import">📥 Import from URL/file</a>
      </div>
      ${scriptsHtml}
    `, userId));
  });

  // GET /scripts/new — form to create a new script
  app.get('/admin/scripts/new', async (req, reply) => {
    const userId = (req as any).userId;
    return reply.type('text/html').send(shell('New Script', `
      <h1>+ New Script</h1>
      <form method="POST" action="/admin/scripts/new" style="max-width:800px">
        <p><label>Name <span class="muted">(a-z, 0-9, ., _, -)</span></label><input type="text" name="name" required pattern="[a-zA-Z0-9._-]+" maxlength="128" placeholder="worker.sh" style="width:300px"></p>
        <p><label>Description (optional)</label><input type="text" name="description" maxlength="1024" placeholder="What does this script do?"></p>
        <p><label>Language</label>
          <select name="language" style="width:auto">
            <option value="bash">bash</option>
            <option value="python">python</option>
            <option value="text">text</option>
          </select>
        </p>
        <p><label>Content</label><textarea name="content" rows="20" required style="font-family:monospace;font-size:0.9em" placeholder="#!/bin/bash&#10;echo hello"></textarea></p>
        <p><button type="submit">💾 Save Script</button> <a class="btn secondary" href="/admin/scripts">Cancel</a></p>
      </form>
    `, userId));
  });

  // POST /scripts/new — save new script
  app.post('/admin/scripts/new', async (req, reply) => {
    const userId = (req as any).userId;
    const body = req.body as any;
    if (!body?.name || !body?.content) return reply.redirect('/admin/scripts', 303);
    const name = String(body.name).trim();
    if (!/^[a-zA-Z0-9._-]+$/.test(name)) return reply.redirect('/admin/scripts', 303);
    const language = ['bash', 'python', 'text'].includes(body.language) ? body.language : 'bash';
    const description = body.description ? String(body.description).slice(0, 1024) : null;
    const now = Math.floor(Date.now() / 1000);
    try {
      db.prepare('INSERT INTO agent_scripts (user_id, name, content, description, language, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(userId, name, String(body.content), description, language, now, now);
    } catch (e: any) {
      return reply.type('text/html').send(shell('Error', `<div class="card err">Failed to save: ${escapeHtml(e.message)}</div><p><a class="btn" href="/admin/scripts">Back</a></p>`, userId, detectLang(req)));
    }
    return reply.redirect('/admin/scripts', 303);
  });

  // GET /scripts/:name/edit — edit a script
  app.get<{ Params: { name: string } }>('/admin/scripts/:name/edit', async (req, reply) => {
    const userId = (req as any).userId;
    const script = db.prepare('SELECT * FROM agent_scripts WHERE user_id = ? AND name = ?').get(userId, req.params.name) as any;
    if (!script) return reply.type('text/html').send(shell('Error', '<div class="card err">Script not found.</div>', userId, detectLang(req)));
    return reply.type('text/html').send(shell('Edit Script', `
      <h1>Edit Script: ${escapeHtml(script.name)}</h1>
      <form method="POST" action="/admin/scripts/${encodeURIComponent(script.name)}/edit" style="max-width:800px">
        <p><label>Name</label><input type="text" value="${escapeHtml(script.name)}" disabled style="width:300px;background:#1a1f2a"></p>
        <p><label>Description</label><input type="text" name="description" value="${escapeHtml(script.description || '')}" maxlength="1024"></p>
        <p><label>Language</label>
          <select name="language" style="width:auto">
            ${['bash', 'python', 'text'].map(l => `<option value="${l}" ${script.language === l ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
        </p>
        <p><label>Content</label><textarea name="content" rows="20" required style="font-family:monospace;font-size:0.9em">${escapeHtml(script.content)}</textarea></p>
        <p><button type="submit">💾 Save</button> <a class="btn secondary" href="/admin/scripts">Cancel</a></p>
      </form>
    `, userId));
  });

  // POST /scripts/:name/edit — save edited script
  app.post<{ Params: { name: string } }>('/admin/scripts/:name/edit', async (req, reply) => {
    const userId = (req as any).userId;
    const body = req.body as any;
    if (!body?.content) return reply.redirect('/admin/scripts', 303);
    const language = ['bash', 'python', 'text'].includes(body.language) ? body.language : 'bash';
    const description = body.description ? String(body.description).slice(0, 1024) : null;
    const now = Math.floor(Date.now() / 1000);
    db.prepare('UPDATE agent_scripts SET content = ?, description = ?, language = ?, updated_at = ? WHERE user_id = ? AND name = ?')
      .run(String(body.content), description, language, now, userId, req.params.name);
    return reply.redirect('/admin/scripts', 303);
  });

  // GET /scripts/:name/view — view script content (read-only)
  app.get<{ Params: { name: string } }>('/admin/scripts/:name/view', async (req, reply) => {
    const userId = (req as any).userId;
    const script = db.prepare('SELECT * FROM agent_scripts WHERE user_id = ? AND name = ?').get(userId, req.params.name) as any;
    if (!script) return reply.type('text/html').send(shell('Error', '<div class="card err">Script not found.</div>', userId, detectLang(req)));
    return reply.type('text/html').send(shell(`View: ${script.name}`, `
      <h1>📜 ${escapeHtml(script.name)}</h1>
      <p class="muted">${escapeHtml(script.description || '')} · ${script.language} · ${script.content.length} bytes</p>
      <p>
        <a class="btn secondary" href="/admin/scripts/${encodeURIComponent(script.name)}/edit">✏️ Edit</a>
        <a class="btn secondary" href="/admin/scripts">← Back</a>
      </p>
      <pre style="background:#0a0c10;padding:16px;border-radius:8px;overflow:auto;font-size:0.85em;line-height:1.4">${escapeHtml(script.content)}</pre>
    `, userId));
  });

  // POST /scripts/:name/delete — delete a script
  app.post<{ Params: { name: string } }>('/admin/scripts/:name/delete', async (req, reply) => {
    const userId = (req as any).userId;
    db.prepare('DELETE FROM agent_scripts WHERE user_id = ? AND name = ?').run(userId, req.params.name);
    return reply.redirect('/admin/scripts', 303);
  });

  // GET /scripts/import — import a script from URL or file upload
  app.get('/admin/scripts/import', async (req, reply) => {
    const userId = (req as any).userId;
    return reply.type('text/html').send(shell('Import Script', `
      <h1>📥 Import Script</h1>
      <h2>From URL</h2>
      <form method="POST" action="/admin/scripts/import/url" style="max-width:800px">
        <p><label>URL (raw text, e.g. GitHub raw URL)</label><input type="url" name="url" required placeholder="https://raw.githubusercontent.com/.../script.sh" style="width:100%"></p>
        <p><label>Save as name</label><input type="text" name="name" required pattern="[a-zA-Z0-9._-]+" maxlength="128" placeholder="imported.sh" style="width:300px"></p>
        <p><label>Language</label>
          <select name="language" style="width:auto">
            <option value="bash">bash</option>
            <option value="python">python</option>
            <option value="text">text</option>
          </select>
        </p>
        <p><button type="submit">📥 Import from URL</button> <a class="btn secondary" href="/admin/scripts">Cancel</a></p>
      </form>
      <h2>From File Upload</h2>
      <form method="POST" action="/admin/scripts/import/upload" enctype="multipart/form-data" style="max-width:800px">
        <p><label>File</label><input type="file" name="file" required></p>
        <p><label>Save as name (optional — uses filename if empty)</label><input type="text" name="name" pattern="[a-zA-Z0-9._-]+" maxlength="128" placeholder="imported.sh" style="width:300px"></p>
        <p><label>Language</label>
          <select name="language" style="width:auto">
            <option value="bash">bash</option>
            <option value="python">python</option>
            <option value="text">text</option>
          </select>
        </p>
        <p><button type="submit">📥 Upload</button> <a class="btn secondary" href="/admin/scripts">Cancel</a></p>
      </form>
    `, userId));
  });

  // POST /scripts/import/url — fetch from URL and store
  app.post('/admin/scripts/import/url', async (req, reply) => {
    const userId = (req as any).userId;
    const body = req.body as any;
    if (!body?.url || !body?.name) return reply.redirect('/admin/scripts/import', 303);
    const name = String(body.name).trim();
    if (!/^[a-zA-Z0-9._-]+$/.test(name)) return reply.redirect('/admin/scripts/import', 303);
    const language = ['bash', 'python', 'text'].includes(body.language) ? body.language : 'bash';

    try {
      const resp = await fetch(body.url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const content = await resp.text();
      if (content.length > 1024 * 1024) throw new Error('Script too large (max 1MB)');
      const now = Math.floor(Date.now() / 1000);
      // Upsert
      const existing = db.prepare('SELECT id FROM agent_scripts WHERE user_id = ? AND name = ?').get(userId, name);
      if (existing) {
        db.prepare('UPDATE agent_scripts SET content = ?, language = ?, updated_at = ? WHERE id = ?').run(content, language, now, (existing as any).id);
      } else {
        db.prepare('INSERT INTO agent_scripts (user_id, name, content, description, language, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(userId, name, content, `Imported from ${body.url}`, language, now, now);
      }
      return reply.redirect('/admin/scripts', 303);
    } catch (e: any) {
      return reply.type('text/html').send(shell('Import Error', `<div class="card err">Failed to import: ${escapeHtml(e.message)}</div><p><a class="btn" href="/admin/scripts/import">Try again</a> <a class="btn secondary" href="/admin/scripts">Back</a></p>`, userId, detectLang(req)));
    }
  });

  // POST /scripts/import/upload — handle file upload
  app.post('/admin/scripts/import/upload', async (req, reply) => {
    const userId = (req as any).userId;
    try {
      const file = await req.file();
      if (!file) return reply.redirect('/admin/scripts/import', 303);
      const buffer = await file.toBuffer();
      const content = buffer.toString('utf-8');
      if (content.length > 1024 * 1024) throw new Error('Script too large (max 1MB)');

      // Get name from form field or filename
      const fields = req.body as any;
      let name = fields?.name ? String(fields.name).trim() : file.filename || 'uploaded.sh';
      name = name.replace(/[^a-zA-Z0-9._-]/g, '_');
      if (!/^[a-zA-Z0-9._-]+$/.test(name)) name = 'uploaded_' + Date.now();

      const language = ['bash', 'python', 'text'].includes(fields?.language) ? fields.language : 'bash';
      const now = Math.floor(Date.now() / 1000);
      const existing = db.prepare('SELECT id FROM agent_scripts WHERE user_id = ? AND name = ?').get(userId, name);
      if (existing) {
        db.prepare('UPDATE agent_scripts SET content = ?, language = ?, updated_at = ? WHERE id = ?').run(content, language, now, (existing as any).id);
      } else {
        db.prepare('INSERT INTO agent_scripts (user_id, name, content, description, language, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(userId, name, content, `Uploaded from ${file.filename}`, language, now, now);
      }
      return reply.redirect('/admin/scripts', 303);
    } catch (e: any) {
      return reply.type('text/html').send(shell('Upload Error', `<div class="card err">Failed to upload: ${escapeHtml(e.message)}</div><p><a class="btn" href="/admin/scripts/import">Try again</a></p>`, userId, detectLang(req)));
    }
  });

  // ===========================================================================
  // Screen Remote Agent — /computers (computers.html)
  // ===========================================================================
  app.get('/computers', async (req, reply) => {
    const userId = (req as any).userId;
    const computers = listComputers(userId);
    const installCode = (req.query as any).code;

    let installCodeCard = '';
    if (installCode) {
      // Code was just generated — show it prominently
      const host = req.headers.host;
      const proto = req.protocol;
      installCodeCard = `
        <div class="card ok" style="border-left:4px solid var(--acc2)">
          <h2 style="margin-top:0;color:var(--acc2)">✅ Install Code Created</h2>
          <p class="muted">Use this code within 24h to register a new computer.</p>
          <pre style="font-size:1.5em;letter-spacing:0.1em;text-align:center;background:#0a1a0a;padding:20px;border-radius:6px">${escapeHtml(installCode)}</pre>
          <h3>On the target computer, run:</h3>
          <pre># 1. Install Python 3.10+ (Windows: winget install Python.Python.3.12)
# 2. Clone the agent
git clone https://gitlab.com/schaefer-services/screen-remote-agent.git
cd screen-remote-agent
pip install -r requirements.txt

# 3. Register with this Synapse
python install.py --synapse ${proto}://${host} --code ${escapeHtml(installCode)}</pre>
          <p class="muted">After install completes, the computer appears below automatically.</p>
        </div>
      `;
    }

    const computersHtml = computers.length === 0
      ? '<p class="muted" style="text-align:center;padding:40px">No computers registered yet. Create an install code above.</p>'
      : computers.map(c => {
        const lastSeen = c.last_seen ? new Date(c.last_seen * 1000).toISOString().slice(0, 19) : 'never';
        const onlineBadge = c.disabled
          ? '<span class="badge" style="background:#4a1a1a;color:var(--err)">DISABLED</span>'
          : c.online
            ? '<span class="badge" style="background:#1a3a26;color:var(--acc2)">● ONLINE</span>'
            : '<span class="badge" style="background:#4a3a1a;color:var(--warn)">● OFFLINE</span>';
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
                ID: <code>${escapeHtml(c.id)}</code><br>
                Last seen: ${lastSeen}<br>
                Created: ${new Date(c.created_at * 1000).toISOString().slice(0, 19)}
                ${c.platform_release ? `<br>OS: ${escapeHtml(c.platform)} ${escapeHtml(c.platform_release)}` : ''}
                ${c.python_version ? `<br>Python: ${escapeHtml(c.python_version)}` : ''}
              </div>
            </div>
            <div style="display:flex;gap:4px;flex-shrink:0;flex-wrap:wrap;justify-content:flex-end">
              <a class="btn secondary" href="/computers/${c.id}/view" style="font-size:0.75em;padding:3px 8px">View</a>
              ${!c.disabled ? `<form method="POST" action="/computers/${c.id}/disable-ui" style="display:inline" onsubmit="return confirm('Disable this computer? It will lose access immediately.')">
                <button type="submit" class="btn secondary" style="font-size:0.75em;padding:3px 8px">Disable</button>
              </form>` : ''}
              <form method="POST" action="/computers/${c.id}/delete-ui" style="display:inline" onsubmit="return confirm('Delete this computer permanently? Command history will be lost.')">
                <button type="submit" class="danger" style="font-size:0.75em;padding:3px 8px">Delete</button>
              </form>
            </div>
          </div>
        </div>`;
      }).join('');

    return reply.type('text/html').send(shell('Computers', `
      <h1>💻 Computers</h1>
      <p class="muted">Register computers running <a href="https://gitlab.com/schaefer-services/screen-remote-agent" target="_blank">screen-remote-agent</a> for remote screenshot + mouse + keyboard control.</p>

      <h2>+ Add Computer</h2>
      <form method="POST" action="/computers/install-code" style="margin-bottom:16px">
        <button type="submit">🎲 Generate Install Code</button>
      </form>

      ${installCodeCard}

      <h2>Registered Computers (${computers.length})</h2>
      ${computersHtml}
    `, userId));
  });

  // POST /computers/install-code — generate code (WebUI form action)
  app.post('/computers/install-code', async (req, reply) => {
    const userId = (req as any).userId;
    const result = createInstallCode(userId);
    return reply.redirect(`/computers?code=${encodeURIComponent(result.code)}`, 303);
  });

  // GET /computers/:id/view — computer detail + command history + send command UI
  app.get<{ Params: { id: string } }>('/computers/:id/view', async (req, reply) => {
    const userId = (req as any).userId;
    const computer = getComputer(userId, req.params.id);
    if (!computer) return reply.code(404).send(shell('Not Found', '<div class="card err">Computer not found.</div>', userId, detectLang(req)));

    const commands = listCommands(userId, computer.id, 50);

    const statusColors: Record<string, string> = {
      pending: '#fbbf24', running: '#7c9cff', done: '#4ade80', error: '#f87171',
    };

    const commandsHtml = commands.length === 0
      ? '<p class="muted" style="padding:20px;text-align:center">No commands sent yet.</p>'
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
                <summary class="muted" style="cursor:pointer;font-size:0.85em">Payload + Result</summary>
                <pre style="font-size:0.85em;margin-top:6px">${escapeHtml(JSON.stringify(c.payload, null, 2))}</pre>
                ${c.result ? (isImage
                  ? `<details><summary class="muted" style="cursor:pointer">Screenshot (click to view)</summary><img src="data:image/png;base64,${escapeHtml(c.result.image)}" style="max-width:100%;border:1px solid #232834;border-radius:6px;margin-top:6px"></details>`
                  : `<pre style="font-size:0.85em">${escapeHtml(JSON.stringify(c.result, null, 2))}</pre>`
                ) : ''}
              </details>
            </div>
          </div>
        </div>`;
      }).join('');

    const onlineBadge = computer.disabled
      ? '<span class="badge" style="background:#4a1a1a;color:var(--err)">DISABLED</span>'
      : computer.online
        ? '<span class="badge" style="background:#1a3a26;color:var(--acc2)">● ONLINE</span>'
        : '<span class="badge" style="background:#4a3a1a;color:var(--warn)">● OFFLINE</span>';

    return reply.type('text/html').send(shell(`Computer: ${computer.name}`, `
      <p><a href="/computers">← Back to Computers</a></p>
      <h1>${escapeHtml(computer.name)} ${onlineBadge}</h1>
      <div class="card">
        <table>
          <tr><th>ID</th><td><code>${escapeHtml(computer.id)}</code></td></tr>
          <tr><th>Platform</th><td>${escapeHtml(computer.platform || '?')} ${escapeHtml(computer.platform_release || '')}</td></tr>
          <tr><th>Python</th><td>${escapeHtml(computer.python_version || '?')}</td></tr>
          <tr><th>Created</th><td>${new Date(computer.created_at * 1000).toISOString()}</td></tr>
          <tr><th>Last seen</th><td>${computer.last_seen ? new Date(computer.last_seen * 1000).toISOString() : 'never'}</td></tr>
        </table>
      </div>

      <h2>Quick Actions</h2>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px">
        <form method="POST" action="/computers/${computer.id}/command" style="display:inline">
          <input type="hidden" name="type" value="screenshot">
          <button type="submit">📸 Take Screenshot</button>
        </form>
      </div>

      <h2>Recent Commands (${commands.length})</h2>
      ${commandsHtml}
    `, userId));
  });

  // POST /computers/:id/command — WebUI form: queue a command
  app.post<{ Params: { id: string } }>('/computers/:id/command', async (req, reply) => {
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
      const cmd = createCommand(userId, req.params.id, body.type, payload);
      return reply.redirect(`/computers/${req.params.id}/view#cmd-${cmd.id}`, 303);
    } catch (e: any) {
      return reply.code(400).send(shell('Error', `<div class="card err">${escapeHtml(e.message)}</div>`, userId, detectLang(req)));
    }
  });

  // POST /computers/:id/disable-ui (WebUI form action — redirects to /computers)
  // NOTE: The JSON API endpoint POST /computers/:id/disable is registered in
  // routes/computers.ts. We use a different path here to avoid Fastify duplicate-route error.
  app.post<{ Params: { id: string } }>('/computers/:id/disable-ui', async (req, reply) => {
    const userId = (req as any).userId;
    disableComputer(userId, req.params.id);
    return reply.redirect('/computers', 303);
  });

  // POST /computers/:id/delete-ui (WebUI form action — redirects to /computers)
  app.post<{ Params: { id: string } }>('/computers/:id/delete-ui', async (req, reply) => {
    const userId = (req as any).userId;
    deleteComputer(userId, req.params.id);
    return reply.redirect('/computers', 303);
  });

};

export default adminPlugin;
