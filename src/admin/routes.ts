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
  getUserById, listAllUsers,
  CATEGORIES, PRIORITIES,
} from '../db/index.js';
import { sendPasswordResetEmail, isSmtpConfigured } from '../lib/smtp.js';

const SESSION_COOKIE = 'memory_session';
const SESSION_TTL = 30 * 86400; // 30 days

function escapeHtml(s: string): string {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function shell(title: string, body: string, userId?: string): string {
  const nav = userId ? `
    <nav>
      <div class="brand">🧠 <span>Synapse</span></div>
      <a href="/dashboard">Dashboard</a>
      <a href="/memories">Memories</a>
      <a href="/admin/minds">Minds</a>
      <a href="/chat">💬 Chat</a>
      <a href="/settings">⚙️ Settings</a>
      <a href="/logout" style="color:var(--err)">Logout</a>
    </nav>` : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · 🧠 Memory</title>
<style>
  :root { --bg:#0a0c10; --fg:#e6e9ef; --muted:#8b94a3; --acc:#7c9cff; --acc2:#4ade80; --warn:#fbbf24; --err:#f87171; --code:#141923; }
  * { box-sizing: border-box; }
  body { background: var(--bg); color: var(--fg); font: 14px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; }
  nav { background: #11141c; padding: 12px 24px; border-bottom: 1px solid #232834; display: flex; gap: 20px; align-items: center; }
  nav .brand { font-size: 1.1em; font-weight: 700; margin-right: auto; }
  nav .brand span { color: var(--acc); }
  nav a { color: var(--muted); text-decoration: none; }
  nav a:hover { color: var(--acc); }
  main { max-width: 1000px; margin: 0 auto; padding: 24px 20px; }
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
  .badge.normal { background: #1a2536; color: var(--acc); }
  .badge.low { background: #1a3a26; color: var(--acc2); }
  .badge.cat { background: #232834; color: var(--fg); }
  .tag { display: inline-block; padding: 1px 6px; margin: 1px; background: #1a2030; border-radius: 3px; font-size: 0.78em; color: var(--muted); }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  @media (max-width: 700px) { .grid2 { grid-template-columns: 1fr; } }
</style>
</head>
<body>
${nav}
<main>
${body}
</main>
</body>
</html>`;
}

const adminPlugin: FastifyPluginAsync = async (app) => {

  // GET /register (HTML form)
  app.get('/register', async (_req, reply) => {
    return reply.type('text/html').send(shell('Register', `
      <h1>🧠 Create Account</h1>
      <form method="POST" action="/auth/register" style="max-width:400px">
        <p><label>Email</label><input type="email" name="email" required></p>
        <p><label>Display Name (optional)</label><input type="text" name="display_name"></p>
        <p><label>Password (min 6 chars)</label><input type="password" name="password" required minlength="6"></p>
        <button type="submit">Register</button>
      </form>
      <p class="muted" style="margin-top:14px"><a href="/login" style="color:var(--acc)">Already have an account? Login →</a></p>
    `));
  });

  // POST /auth/register (form handler, different path from API's /register)
  app.post('/auth/register', async (req, reply) => {
    const body = req.body as any;
    const email = body?.email;
    const password = body?.password;
    const displayName = body?.display_name;
    if (!email || !password || password.length < 6) {
      return reply.type('text/html').send(shell('Register', `<div class="card err">Invalid input. Password must be at least 6 characters.</div>`));
    }
    try {
      const user = createUser(email, password, displayName);
      const token = createToken(user.id);
      reply.setCookie(SESSION_COOKIE, token, {
        httpOnly: true, secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict', path: '/', maxAge: SESSION_TTL,
      });
      return reply.redirect('/dashboard', 303);
    } catch {
      return reply.type('text/html').send(shell('Register', `<div class="card err">Email already registered.</div>`));
    }
  });

  // GET /login (HTML form)
  app.get('/login', async (_req, reply) => {
    return reply.type('text/html').send(shell('Login', `
      <h1>🧠 Login</h1>
      <form method="POST" action="/auth/login" style="max-width:400px">
        <p><label>Email</label><input type="email" name="email" required></p>
        <p><label>Password</label><input type="password" name="password" required></p>
        <button type="submit">Login</button>
      </form>
      <p class="muted" style="margin-top:14px"><a href="/register" style="color:var(--acc)">No account? Register →</a></p>
    `));
  });

  // POST /auth/login (form handler)
  app.post('/auth/login', async (req, reply) => {
    const body = req.body as any;
    const user = verifyUser(body?.email, body?.password);
    if (!user) {
      return reply.type('text/html').send(shell('Login', `<div class="card err">Invalid credentials.</div>`));
    }
    const token = createToken(user.id);
    reply.setCookie(SESSION_COOKIE, token, {
      httpOnly: true, secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict', path: '/', maxAge: SESSION_TTL,
    });
    return reply.redirect('/dashboard', 303);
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
        req.url.startsWith('/auth/')) return;
    const cookie = (req as any).cookies?.[SESSION_COOKIE];
    if (!cookie) return reply.redirect('/login', 303);
    const payload = verifyToken(cookie);
    if (!payload) return reply.redirect('/login', 303);
    (req as any).userId = payload.userId;
  });

  // GET /dashboard
  app.get('/dashboard', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = listMinds(userId);
    let totalMemories = 0;
    for (const m of minds) {
      const stats = getStats(m.id);
      (m as any).memory_count = stats.total;
      totalMemories += stats.total;
    }
    const mindsBlock = minds.length ? `
      <table>
        <tr><th>Name</th><th>Memories</th><th>Mind Key</th><th>Created</th><th>Actions</th></tr>
        ${minds.map((m: any) => `
          <tr>
            <td><strong>${escapeHtml(m.name)}</strong></td>
            <td>${m.memory_count}</td>
            <td><code style="font-size:0.8em">${escapeHtml(m.mind_key.slice(0, 20))}...</code></td>
            <td class="muted">${new Date(m.created_at * 1000).toISOString().slice(0, 10)}</td>
            <td>
              <a class="btn secondary" href="/memories?mind=${m.id}" style="font-size:0.8em;padding:4px 8px">Browse</a>
              <a class="btn secondary" href="/minds/${m.id}/key" style="font-size:0.8em;padding:4px 8px">Show Key</a>
            </td>
          </tr>
        `).join('')}
      </table>` : '<p class="muted">No minds yet. Create one below.</p>';

    return reply.type('text/html').send(shell('Dashboard', `
      <h1>🧠 Dashboard</h1>
      <div class="grid2">
        <div class="card"><strong>${minds.length}</strong> Minds</div>
        <div class="card"><strong>${totalMemories}</strong> Total Memories</div>
      </div>
      <h2>Your Minds</h2>
      ${mindsBlock}
      <h2>Create New Mind</h2>
      <form method="POST" action="/minds/new" style="max-width:500px">
        <p><label>Name (e.g. "super-z", "chatgpt", "claude")</label><input type="text" name="name" required></p>
        <p><label>Description (optional)</label><input type="text" name="description"></p>
        <button type="submit">Create Mind</button>
      </form>
    `, userId));
  });

  // POST /minds/new (form)
  app.post('/minds/new', async (req, reply) => {
    const userId = (req as any).userId;
    const body = req.body as any;
    if (!body?.name) return reply.redirect('/dashboard', 303);
    const mind = createMind(userId, body.name, body.description);
    return reply.redirect(`/minds/${mind.id}/key`, 303);
  });

  // GET /minds/:id/key – show the full mind key
  app.get<{ Params: { id: string } }>('/minds/:id/key', async (req, reply) => {
    const userId = (req as any).userId;
    const minds = listMinds(userId);
    const mind = minds.find(m => m.id === req.params.id);
    if (!mind) return reply.code(404).type('text/html').send(shell('Error', '<div class="card err">Mind not found.</div>', userId));
    return reply.type('text/html').send(shell('Mind Key', `
      <h1>Mind Key for "${escapeHtml(mind.name)}"</h1>
      <div class="card ok">
        <p>This is your <strong>Mind Key</strong>. Give it to your LLM as a Bearer token.</p>
        <pre style="font-size:0.85em;word-break:break-all">${escapeHtml(mind.mind_key)}</pre>
      </div>
      <div class="card">
        <h2>Quick Start for your LLM</h2>
        <p>Add this to your LLM's system prompt or first message:</p>
        <pre style="font-size:0.85em">You have an external memory at https://memory.schaefer.zone.
Use this Mind Key as Bearer token: ${escapeHtml(mind.mind_key)}

At the START of every session, call:
  GET /memory/recall  (returns all memories as readable text)

When you learn something new, call:
  POST /memory  (store a new memory)

To search your memories:
  GET /memory/search?q=keyword</pre>
      </div>
      <p><a class="btn" href="/dashboard">← Back to Dashboard</a></p>
    `, userId));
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
      <div class="card muted" style="font-size:0.9em">${memories.length} memories · ${stats.total} total</div>
      ${memories.map((m: any) => `
        <div class="card" style="margin-bottom:8px">
          <div style="display:flex;justify-content:space-between;align-items:start">
            <div>
              <span class="badge cat">${m.category}</span>
              <span class="badge ${m.priority}">${m.priority}</span>
              ${m.key ? `<code style="font-size:0.8em">${escapeHtml(m.key)}</code>` : ''}
            </div>
            <div style="display:flex;gap:6px">
              <a class="btn secondary" href="/memories/${m.id}/edit?mind=${mind.id}" style="font-size:0.75em;padding:3px 8px">Edit</a>
              <form method="POST" action="/memories/${m.id}/delete?mind=${mind.id}" style="display:inline"
                    onsubmit="return confirm('Delete this memory?')">
                <button type="submit" class="danger" style="font-size:0.75em;padding:3px 8px">Del</button>
              </form>
            </div>
          </div>
          <pre style="margin:8px 0 4px 0;font-size:0.9em;white-space:pre-wrap">${escapeHtml(m.content)}</pre>
          ${m.tags.length > 0 ? `<div>${m.tags.map((t: string) => `<span class="tag">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
          <div class="muted" style="font-size:0.78em;margin-top:4px">Updated: ${new Date(m.updated_at * 1000).toISOString().slice(0,19)}</div>
        </div>
      `).join('')}
      <h2>Add Memory</h2>
      <form method="POST" action="/memories/new?mind=${mind.id}" style="max-width:600px">
        <p><label>Category</label>
          <select name="category">${CATEGORIES.map(c => `<option value="${c}">${c}</option>`).join('')}</select>
        </p>
        <p><label>Key (optional, for upsert)</label><input type="text" name="key"></p>
        <p><label>Content</label><textarea name="content" rows="3" required></textarea></p>
        <p><label>Tags (comma-separated)</label><input type="text" name="tags" placeholder="personal, project"></p>
        <p><label>Priority</label>
          <select name="priority">${PRIORITIES.map(p => `<option value="${p}">${p}</option>`).join('')}</select>
        </p>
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
    // We need to use the mind's mind_key to store... but we're in admin context.
    // Direct DB access:
    const { storeMemory } = await import('../db/index.js');
    storeMemory(mind.id, {
      category: body.category,
      key: body.key || undefined,
      content: body.content,
      tags,
      priority: body.priority || 'normal',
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
    if (!mem) return reply.code(404).type('text/html').send(shell('Error', '<div class="card err">Memory not found.</div>', userId));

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
    return reply.redirect(`/memories?mind=${mindId}`, 303);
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

  // ===== Settings (Password change) =====
  app.get('/settings', async (req, reply) => {
    const userId = (req as any).userId;
    const user = getUserById(userId);
    return reply.type('text/html').send(shell('Settings', `
      <h1>⚙️ Settings</h1>
      <div class="card">
        <h2>Account</h2>
        <p><strong>Email:</strong> ${escapeHtml(user?.email || '')}</p>
        <p><strong>Name:</strong> ${escapeHtml(user?.display_name || '(none)')}</p>
      </div>
      <div class="card">
        <h2>Change Password</h2>
        <form method="POST" action="/settings/password" style="max-width:400px">
          <p><label>Current Password</label><input type="password" name="old_password" required></p>
          <p><label>New Password (min 6 chars)</label><input type="password" name="new_password" required minlength="6"></p>
          <p><label>Confirm New Password</label><input type="password" name="confirm_password" required></p>
          <button type="submit">Change Password</button>
        </form>
      </div>
    `, userId));
  });

  app.post('/settings/password', async (req, reply) => {
    const userId = (req as any).userId;
    const body = req.body as any;
    if (body.new_password !== body.confirm_password) {
      return reply.type('text/html').send(shell('Settings', '<div class="card err">Passwords do not match.</div><a class="btn" href="/settings">Back</a>', userId));
    }
    const ok = changePassword(userId, body.old_password, body.new_password);
    if (!ok) {
      return reply.type('text/html').send(shell('Settings', '<div class="card err">Current password is incorrect.</div><a class="btn" href="/settings">Back</a>', userId));
    }
    return reply.type('text/html').send(shell('Settings', '<div class="card ok">✅ Password changed successfully.</div><a class="btn" href="/dashboard">Dashboard</a>', userId));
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
      const sent = await sendPasswordResetEmail(email, resetLink);
      if (sent) {
        return reply.type('text/html').send(shell('Forgot Password', '<div class="card ok">✅ Reset link sent. Check your email.</div>'));
      }
    }
    // Don't reveal if email exists or not
    return reply.type('text/html').send(shell('Forgot Password', '<div class="card ok">If the email exists, a reset link has been sent.</div>'));
  });

  // GET /reset-password?token=XXX
  app.get('/reset-password', async (req, reply) => {
    const token = (req.query as any).token;
    if (!token) return reply.redirect('/forgot-password', 303);
    const reset = verifyPasswordReset(token);
    if (!reset) {
      return reply.type('text/html').send(shell('Reset Password', '<div class="card err">Invalid or expired reset link. Please request a new one.</div><a class="btn" href="/forgot-password">Request New Link</a>'));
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
      return reply.type('text/html').send(shell('Reset Password', '<div class="card err">Passwords do not match.</div>'));
    }
    const ok = usePasswordReset(body.token, body.new_password);
    if (!ok) {
      return reply.type('text/html').send(shell('Reset Password', '<div class="card err">Invalid or expired token.</div>'));
    }
    return reply.type('text/html').send(shell('Reset Password', '<div class="card ok">✅ Password reset successful. You can now login.</div><a class="btn" href="/login">Login</a>'));
  });

  // ===== User Management (admin) =====
  app.get('/admin/users', async (req, reply) => {
    const userId = (req as any).userId;
    // First registered user = admin
    const users = listAllUsers();
    const isFirst = users.length > 0 && users[0].id === userId;
    if (!isFirst) {
      return reply.type('text/html').send(shell('Access Denied', '<div class="card err">Admin access required.</div>', userId));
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

};

export default adminPlugin;
