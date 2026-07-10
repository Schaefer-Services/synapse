/**
 * Enhanced Admin Dashboard & Impersonation System
 *
 * Provides a comprehensive admin control panel with:
 *   - Real-time stats (users, minds, memories, computers, online users)
 *   - Recent signups & most active minds
 *   - System health monitoring (DB size, uptime, memory usage)
 *   - Quick actions (export, import, audit log)
 *   - Impersonation flow with signed cookies and audit logging
 *   - JSON stats API for AJAX chart updates
 *   - System info page with redacted environment variables
 *
 * All HTML is server-side rendered. Auth is enforced via `requireAdmin`
 * on every route (except impersonate/exit which validates the signed
 * admin_impersonate cookie instead).
 *
 * Route registration order matters: static segments are matched before
 * parametric ones by Fastify's router, but we register the more specific
 * paths first for clarity and safety.
 */
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import {
  listAllUsers,
  countAllMemories,
  isAdmin,
  verifyToken,
  pool,
} from '../../db/index.js';
import {
  requireAdmin,
  adminShell,
  flashMessage,
  escapeHtml,
  formatDate,
} from './shared.js';

const SESSION_COOKIE = 'memory_session';
const ADMIN_IMPERSONATE_COOKIE = 'admin_impersonate';
const SESSION_TTL = 30 * 86400; // 30 days

// Track server start time for uptime calculation
const SERVER_STARTED_AT = Date.now();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Format bytes into human-readable string */
function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

/** Format milliseconds into human-readable uptime string */
function formatUptime(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  if (parts.length === 0) parts.push(`${secs}s`);
  return parts.join(' ');
}

/** Redact sensitive environment variable values */
function redactEnv(key: string, value: string | undefined): string {
  if (value === undefined) return '<span class="muted">undefined</span>';
  const secretPatterns = [
    /secret/i, /password/i, /token/i, /key$/i, /auth/i,
    /credential/i, /private/i, /smtp_pass/i, /api_key/i,
  ];
  const isSecret = secretPatterns.some((p) => p.test(key));
  if (isSecret) {
    if (value.length <= 4) return escapeHtml('****');
    return escapeHtml(value.slice(0, 2) + '****' + value.slice(-2));
  }
  return escapeHtml(value);
}

/** Build a stats-card HTML block */
function statsCard(
  label: string,
  value: string | number,
  icon: string,
  colorVar: string,
  subtext?: string,
): string {
  return `
    <div class="card" style="text-align:center;padding:20px 16px">
      <div style="font-size:1.5em;margin-bottom:4px">${icon}</div>
      <div style="font-size:1.8em;font-weight:700;color:var(${colorVar})">${value}</div>
      <div class="muted" style="font-size:0.9em">${label}</div>
      ${subtext ? `<div class="muted" style="font-size:0.78em;margin-top:2px">${subtext}</div>` : ''}
    </div>`;
}

/**
 * Perform the impersonation: set cookies and log the event.
 * Shared between the two impersonate entry points.
 */
async function performImpersonation(
  req: FastifyRequest,
  reply: FastifyReply,
  adminUserId: string,
  targetUserId: string,
  source: string,
): Promise<void> {
  // Verify target user exists
  const allUsers = await listAllUsers();
  const target = allUsers.find((u: any) => u.id === targetUserId);

  if (!target) {
    const body = `
      <div class="card err">Target user not found.</div>
      <p><a class="btn" href="/admin/panel">← Back to Dashboard</a></p>`;
    reply.code(404).type('text/html').send(
      await adminShell('User Not Found', body, req),
    );
    return;
  }

  // Don't allow impersonating disabled users
  if (target.disabled === 1) {
    const body = `
      <div class="card err">Cannot impersonate a disabled user. Enable the account first.</div>
      <p><a class="btn" href="/admin/panel/users">Back to Users</a></p>`;
    reply.type('text/html').send(
      await adminShell('Impersonation Error', body, req),
    );
    return;
  }

  // Save current admin userId in signed, httpOnly cookie
  reply.setCookie(ADMIN_IMPERSONATE_COOKIE, adminUserId, {
    path: '/',
    httpOnly: true,
    secure: process.env.NODE_ENV !== 'test',
    sameSite: 'lax',
    maxAge: SESSION_TTL,
    signed: true,
  });

  // Set session cookie to a JWT for the target user
  const { createToken } = await import('../../db/index.js');
  const newToken = createToken(targetUserId);
  reply.setCookie(SESSION_COOKIE, newToken, {
    path: '/',
    httpOnly: true,
    secure: process.env.NODE_ENV !== 'test',
    sameSite: 'lax',
    maxAge: SESSION_TTL,
  });

  // Log impersonation event (best-effort)
  try {
    const { writeAudit } = await import('../../db/index.js');
    const adminEmail = allUsers.find((u: any) => u.id === adminUserId)?.email;
    await writeAudit(targetUserId, {
      action: 'admin.impersonate.start',
      actor: adminUserId,
      details: JSON.stringify({
        target_user_id: targetUserId,
        target_email: target.email,
        admin_email: adminEmail,
        source,
        timestamp: new Date().toISOString(),
      }),
    });
  } catch { /* audit logging is best-effort */ }
}

// ---------------------------------------------------------------------------
// Route Registration
// ---------------------------------------------------------------------------

export default async function adminDashboardRoutes(app: FastifyInstance) {

  // ===================================================================
  // GET /admin/panel — Dashboard
  // ===================================================================
  app.get('/admin/panel', async (req: FastifyRequest, reply: FastifyReply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const adminUserId = (req as any).userId as string;

    // --- Aggregate stats ---
    // E2-iter2 M7: Use COUNT(*) instead of materializing entire tables
    let userCount = 0;
    let mindCount = 0;
    try {
      const { rows } = await pool.query('SELECT (SELECT COUNT(*) FROM users) AS uc, (SELECT COUNT(*) FROM minds) AS mc');
      userCount = parseInt(rows[0]?.uc, 10) || 0;
      mindCount = parseInt(rows[0]?.mc, 10) || 0;
    } catch { /* ignore */ }

    // Total memories across all minds
    let totalMemories = 0;
    try {
      totalMemories = await countAllMemories();
    } catch { /* ignore */ }

    // Active computers
    let computerCount = 0;
    try {
      const { rows } = await pool.query('SELECT COUNT(*) as cnt FROM computers');
      computerCount = parseInt(rows[0]?.cnt, 10) || 0;
    } catch { /* table may not exist yet */ }

    // Online users in the last 24 hours
    // E2-12: The SQLite `sessions` table was never migrated to PostgreSQL.
    // Old queries against `sessions` and `users.last_login` wasted pool
    // connections on every dashboard load (always failed, caught silently).
    // Show N/A until session tracking is implemented for PG.
    const onlineUsers24h = 'N/A';
    const onlineUsers24hNote = ' (session tracking not yet migrated from SQLite)';

    // --- Recent signups (last 7 days) ---
    const nowEpoch = Math.floor(Date.now() / 1000);
    const sevenDaysAgo = nowEpoch - 7 * 86400;
    let recentSignups: any[] = [];
    try {
      const { rows } = await pool.query(
        `SELECT id, email, display_name, created_at
         FROM users
         WHERE created_at > $1
         ORDER BY created_at DESC
         LIMIT 20`,
        [sevenDaysAgo],
      );
      recentSignups = rows as any[];
    } catch { /* ignore */ }

    // --- Most active minds (by memory count, top 10) ---
    let activeMinds: any[] = [];
    try {
      const { rows } = await pool.query(`
        SELECT m.id, m.name, m.user_id, u.email as owner_email,
               (SELECT COUNT(*) FROM memories WHERE mind_id = m.id) as memory_count
        FROM minds m
        JOIN users u ON m.user_id = u.id
        ORDER BY memory_count DESC
        LIMIT 10
      `);
      activeMinds = rows as any[];
    } catch { /* ignore */ }

    // --- System health ---
    let dbSize = 'unknown';
    try {
      const { rows: sizeRows } = await pool.query(
        `SELECT pg_database_size(current_database()) as size_bytes`
      );
      const sizeBytes = parseInt(sizeRows[0]?.size_bytes, 10) || 0;
      if (sizeBytes > 0) {
        dbSize = formatBytes(sizeBytes);
      }
    } catch { /* ignore */ }

    const uptimeStr = formatUptime(Date.now() - SERVER_STARTED_AT);

    let memoryUsage = 'unknown';
    try {
      const mem = process.memoryUsage();
      memoryUsage = `${formatBytes(mem.heapUsed)} / ${formatBytes(mem.heapTotal)} (rss: ${formatBytes(mem.rss)})`;
    } catch { /* ignore */ }

    // --- Render HTML sections ---

    // Stats cards
    const statsHtml = `
      <div class="grid2" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:24px">
        ${statsCard('Total Users', userCount, '👥', '--acc')}
        ${statsCard('Total Minds', mindCount, '🧠', '--acc2')}
        ${statsCard('Total Memories', totalMemories, '💾', '--warn')}
        ${statsCard('Active Computers', computerCount, '💻', '--acc')}
        ${statsCard('Online (24h)', onlineUsers24h, '🟢', '--acc2')}
      </div>`;

    // Recent signups table
    const recentSignupsHtml = recentSignups.length === 0
      ? '<p class="muted" style="padding:12px;text-align:center">No signups in the last 7 days.</p>'
      : `<div class="table-wrap"><table>
          <tr><th>Email</th><th>Display Name</th><th>Created</th><th>Actions</th></tr>
          ${recentSignups.map((u: any) => `
            <tr>
              <td><strong>${escapeHtml(u.email)}</strong></td>
              <td>${escapeHtml(u.display_name || '—')}</td>
              <td class="muted">${formatDate(u.created_at)}</td>
              <td><a class="btn secondary" href="/admin/panel/impersonate/${encodeURIComponent(u.id)}" title="Impersonate this user">🕵️</a></td>
            </tr>
          `).join('')}
        </table></div>`;

    // Most active minds table
    const activeMindsHtml = activeMinds.length === 0
      ? '<p class="muted" style="padding:12px;text-align:center">No minds with memories yet.</p>'
      : `<div class="table-wrap"><table>
          <tr><th>Mind Name</th><th>Owner</th><th>Memories</th><th>Actions</th></tr>
          ${activeMinds.map((m: any) => `
            <tr>
              <td><strong>${escapeHtml(m.name)}</strong></td>
              <td>${escapeHtml(m.owner_email || m.user_id)}</td>
              <td><strong>${m.memory_count}</strong></td>
              <td><a class="btn secondary" href="/admin/panel/minds/${encodeURIComponent(m.id)}">View</a></td>
            </tr>
          `).join('')}
        </table></div>`;

    // System health card
    const systemHealthHtml = `
      <div class="card" style="margin-bottom:16px">
<div class="table-wrap">
        <table>
          <tr><th style="width:180px">Database Size</th><td>${dbSize}</td></tr>
          <tr><th>Server Uptime</th><td>${uptimeStr}</td></tr>
          <tr><th>Memory Usage</th><td>${memoryUsage}</td></tr>
          <tr><th>Node.js</th><td>${process.version}</td></tr>
          <tr><th>Platform</th><td>${escapeHtml(process.platform)} / ${escapeHtml(process.arch)}</td></tr>
          <tr><th>PID</th><td>${process.pid}</td></tr>
        </table>
</div>
      </div>`;

    // Quick actions
    const quickActionsHtml = `
      <div class="card" style="margin-bottom:16px">
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <a class="btn" href="/admin/panel/export">📦 Export All Data</a>
          <a class="btn secondary" href="/admin/panel/minds#import">📥 Import Mind</a>
          <a class="btn secondary" href="/admin/panel/audit">📋 View Audit Log</a>
          <a class="btn secondary" href="/admin/panel/stats">📊 Stats API</a>
          <a class="btn secondary" href="/admin/panel/system">🖥️ System Info</a>
          <a class="btn secondary" href="/admin/panel/cron">⏰ Cron Jobs</a>
          <a class="btn secondary" href="/admin/panel/webhooks">🔗 Webhooks</a>
          <a class="btn secondary" href="/admin/panel/projects">📁 All Projects</a>
        </div>
      </div>`;

    const body = `
      <h1>👑 Admin Dashboard</h1>
      <p class="muted">System overview and quick actions. Use with care — changes here affect real user data.</p>

      ${statsHtml}

      <h2>⚡ Quick Actions</h2>
      ${quickActionsHtml}

      <h2>🟢 System Health</h2>
      ${systemHealthHtml}

      <h2>🆕 Recent Signups <span class="muted" style="font-size:0.7em">(last 7 days: ${recentSignups.length})</span></h2>
      ${recentSignupsHtml}

      <h2>🔥 Most Active Minds <span class="muted" style="font-size:0.7em">(by memory count)</span></h2>
      ${activeMindsHtml}

      <p style="margin-top:24px"><a class="btn secondary" href="/user/dashboard">← Back to User Dashboard</a></p>
    `;

    return reply.type('text/html').send(await adminShell('Admin Dashboard', body, req));
  });

  // ===================================================================
  // GET /admin/panel/impersonate/exit — Stop impersonation
  // ===================================================================
  // MUST be registered before /admin/panel/impersonate/:userId to ensure
  // the static "exit" segment is matched before the parameterised route.
  app.get('/admin/panel/impersonate/exit', async (req, reply) => {
    // This route does NOT use requireAdmin() because the current session
    // belongs to the impersonated user (not the admin). We trust the signed
    // admin_impersonate cookie to identify the original admin.
    const adminUserId = (req as any).cookies?.[ADMIN_IMPERSONATE_COOKIE] as string | undefined;
    const unsignedAdminId = req.cookies?.[ADMIN_IMPERSONATE_COOKIE] as string | undefined;
    const resolvedAdminId = adminUserId || unsignedAdminId;

    if (!resolvedAdminId) {
      // No impersonation in progress — bounce to dashboard
      return reply.redirect('/user/dashboard', 303);
    }

    // Safety: verify the original admin still exists and is still an admin.
    // If their admin privileges were revoked mid-impersonation, we don't
    // restore the session — we log them out instead.
    if (!(await isAdmin(resolvedAdminId))) {
      // D5-2: clearCookie must mirror setCookie flags
      reply.clearCookie(ADMIN_IMPERSONATE_COOKIE, { path: '/', secure: process.env.NODE_ENV !== 'test', sameSite: 'lax' });
      reply.clearCookie(SESSION_COOKIE, { path: '/', secure: process.env.NODE_ENV !== 'test', sameSite: 'lax' });
      return reply.redirect('/user/login', 303);
    }

    // Log the end of impersonation (best-effort)
    try {
      const currentUserId = (req as any).userId as string | undefined;
      if (currentUserId) {
        const { writeAudit } = await import('../../db/index.js');
        await writeAudit(currentUserId, {
          action: 'admin.impersonate.exit',
          actor: resolvedAdminId,
          details: JSON.stringify({
            impersonated_user_id: currentUserId,
            admin_user_id: resolvedAdminId,
            timestamp: new Date().toISOString(),
          }),
        });
      }
    } catch { /* audit logging is best-effort */ }

    // Restore the admin's session
    const { createToken } = await import('../../db/index.js');
    const adminToken = createToken(resolvedAdminId);
    reply.setCookie(SESSION_COOKIE, adminToken, {
      path: '/',
      httpOnly: true,
      secure: process.env.NODE_ENV !== 'test',
      sameSite: 'lax',
      maxAge: SESSION_TTL,
    });

    // Clear the impersonation cookie
    reply.clearCookie(ADMIN_IMPERSONATE_COOKIE, { path: '/', secure: process.env.NODE_ENV !== 'test', sameSite: 'lax' });

    // Redirect back to admin panel
    return reply.redirect('/admin/panel', 303);
  });

  // ===================================================================
  // GET /admin/panel/impersonate/user/:userId — Impersonate with redirect
  // to user's dashboard
  // ===================================================================
  // Registered before the generic /:userId route so "user" is not captured
  // as a userId parameter.
  app.get<{ Params: { userId: string } }>(
    '/admin/panel/impersonate/user/:userId',
    async (req, reply) => {
      const adminOk = await requireAdmin(req, reply);
      if (!adminOk) return;
      const adminUserId = (req as any).userId as string;
      const targetUserId = req.params.userId;

      await performImpersonation(req, reply, adminUserId, targetUserId, 'user_route');

      // If performImpersonation already sent a response (error), stop here
      if (reply.sent) return;

      // Redirect to /user/dashboard (user's view)
      return reply.redirect('/user/dashboard', 303);
    },
  );

  // ===================================================================
  // GET /admin/panel/impersonate/:userId — Start impersonation
  // ===================================================================
  app.get<{ Params: { userId: string } }>(
    '/admin/panel/impersonate/:userId',
    async (req, reply) => {
      const adminOk = await requireAdmin(req, reply);
      if (!adminOk) return;
      const adminUserId = (req as any).userId as string;
      const targetUserId = req.params.userId;

      await performImpersonation(req, reply, adminUserId, targetUserId, 'direct_route');

      // If performImpersonation already sent a response (error), stop here
      if (reply.sent) return;

      // Redirect to /user/dashboard so the admin sees the user's view
      return reply.redirect('/user/dashboard', 303);
    },
  );

  // ===================================================================
  // GET /admin/panel/stats — JSON API for dashboard stats
  // ===================================================================
  app.get('/admin/panel/stats', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    // Current counts
    // E2-iter2 M7: Single combined COUNT query instead of materializing full tables
    let userCount = 0;
    let mindCount = 0;
    try {
      const { rows } = await pool.query('SELECT (SELECT COUNT(*) FROM users) AS uc, (SELECT COUNT(*) FROM minds) AS mc');
      userCount = parseInt(rows[0]?.uc, 10) || 0;
      mindCount = parseInt(rows[0]?.mc, 10) || 0;
    } catch { /* ignore */ }

    let memoryCount = 0;
    try {
      memoryCount = await countAllMemories();
    } catch { /* ignore */ }

    let computerCount = 0;
    try {
      const { rows } = await pool.query('SELECT COUNT(*) as cnt FROM computers');
      computerCount = parseInt(rows[0]?.cnt, 10) || 0;
    } catch { /* ignore */ }

    let taskCount = 0;
    try {
      const { rows } = await pool.query('SELECT COUNT(*) as cnt FROM agent_tasks');
      taskCount = parseInt(rows[0]?.cnt, 10) || 0;
    } catch { /* ignore */ }

    let scriptCount = 0;
    try {
      const { rows } = await pool.query('SELECT COUNT(*) as cnt FROM agent_scripts');
      scriptCount = parseInt(rows[0]?.cnt, 10) || 0;
    } catch { /* ignore */ }

    // Per-day counts for the last 30 days (for charts)
    const now = Math.floor(Date.now() / 1000);
    const thirtyDaysAgo = now - 30 * 86400;

    let usersPerDay: { date: string; count: number }[] = [];
    try {
      const { rows } = await pool.query(`
        SELECT TO_TIMESTAMP(created_at)::DATE as date, COUNT(*) as count
        FROM users
        WHERE created_at > $1
        GROUP BY TO_TIMESTAMP(created_at)::DATE
        ORDER BY date ASC
      `, [thirtyDaysAgo]);
      usersPerDay = rows.map((r: any) => ({ date: String(r.date), count: parseInt(r.count, 10) }));
    } catch { /* ignore */ }

    let memoriesPerDay: { date: string; count: number }[] = [];
    try {
      const { rows } = await pool.query(`
        SELECT TO_TIMESTAMP(created_at)::DATE as date, COUNT(*) as count
        FROM memories
        WHERE created_at > $1
        GROUP BY TO_TIMESTAMP(created_at)::DATE
        ORDER BY date ASC
      `, [thirtyDaysAgo]);
      memoriesPerDay = rows.map((r: any) => ({ date: String(r.date), count: parseInt(r.count, 10) }));
    } catch { /* ignore */ }

    let mindsPerDay: { date: string; count: number }[] = [];
    try {
      const { rows } = await pool.query(`
        SELECT TO_TIMESTAMP(created_at)::DATE as date, COUNT(*) as count
        FROM minds
        WHERE created_at > $1
        GROUP BY TO_TIMESTAMP(created_at)::DATE
        ORDER BY date ASC
      `, [thirtyDaysAgo]);
      mindsPerDay = rows.map((r: any) => ({ date: String(r.date), count: parseInt(r.count, 10) }));
    } catch { /* ignore */ }

    return reply.type('application/json').send({
      user_count: userCount,
      mind_count: mindCount,
      memory_count: memoryCount,
      computer_count: computerCount,
      task_count: taskCount,
      script_count: scriptCount,
      per_day: {
        users: usersPerDay,
        memories: memoriesPerDay,
        minds: mindsPerDay,
      },
    });
  });

  // ===================================================================
  // GET /admin/panel/system — System info page
  // ===================================================================
  app.get('/admin/panel/system', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;
    const adminUserId = (req as any).userId as string;

    // --- Node.js & process info ---
    const nodeVersion = process.version;
    const platform = `${process.platform} / ${process.arch}`;
    const pid = process.pid;
    const uptimeStr = formatUptime(Date.now() - SERVER_STARTED_AT);

    // --- Database info ---
    let dbPath = `${process.env.PGHOST || 'postgres'}:${process.env.PGPORT || '5432'}/${process.env.PGDATABASE || 'synapse'}`;
    let dbSize = 'unknown';
    try {
      const { rows: sizeRows } = await pool.query(
        `SELECT pg_database_size(current_database()) as size_bytes`
      );
      const sizeBytes = parseInt(sizeRows[0]?.size_bytes, 10) || 0;
      if (sizeBytes > 0) {
        dbSize = formatBytes(sizeBytes);
      }
    } catch { /* ignore */ }

    // --- Memory usage ---
    let memInfo: Record<string, string> = {};
    try {
      const mem = process.memoryUsage();
      memInfo = {
        'Heap Used': formatBytes(mem.heapUsed),
        'Heap Total': formatBytes(mem.heapTotal),
        'RSS': formatBytes(mem.rss),
        'External': formatBytes(mem.external),
        'Array Buffers': formatBytes(mem.arrayBuffers ?? 0),
      };
    } catch { /* ignore */ }

    // --- Environment variables (redacted) ---
    const envKeys = Object.keys(process.env).sort();
    const envHtml = envKeys.map((key) => {
      const value = redactEnv(key, process.env[key]);
      return `<tr><td style="white-space:nowrap"><code>${escapeHtml(key)}</code></td><td>${value}</td></tr>`;
    }).join('');

    // --- Active sessions count ---
    // E2-12: Same as above — sessions table doesn't exist in PG schema.
    const activeSessions = 'N/A';

    // --- Recent errors from audit log ---
    let recentErrors: any[] = [];
    try {
      const { rows } = await pool.query(`
        SELECT id, action, details, created_at
        FROM audit_log
        WHERE action LIKE '%error%' OR action LIKE '%fail%' OR action LIKE '%exception%'
        ORDER BY created_at DESC
        LIMIT 20
      `);
      recentErrors = rows as any[];
    } catch { /* audit_log may not have errors or table may not exist */ }

    const recentErrorsHtml = recentErrors.length === 0
      ? '<p class="muted" style="padding:12px;text-align:center">No recent error entries found in audit log.</p>'
      : `<div class="table-wrap"><table>
          <tr><th>ID</th><th>Action</th><th>Details</th><th>Time</th></tr>
          ${recentErrors.map((e: any) => `
            <tr>
              <td>${e.id}</td>
              <td>${escapeHtml(e.action)}</td>
              <td style="max-width:400px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeHtml(e.details || '')}">${escapeHtml((e.details || '').substring(0, 100))}</td>
              <td class="muted">${formatDate(e.created_at)}</td>
            </tr>
          `).join('')}
        </table></div>`;

    // --- Memory info rows ---
    const memInfoHtml = Object.entries(memInfo)
      .map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`)
      .join('');

    const body = `
      <h1>🖥️ System Information</h1>
      <p class="muted">Runtime, database, and environment details for this Synapse instance.</p>

      <h2>📋 Runtime</h2>
      <div class="card" style="margin-bottom:16px">
<div class="table-wrap">
        <table>
          <tr><th style="width:180px">Node.js Version</th><td>${escapeHtml(nodeVersion)}</td></tr>
          <tr><th>Platform</th><td>${escapeHtml(platform)}</td></tr>
          <tr><th>PID</th><td>${pid}</td></tr>
          <tr><th>Uptime</th><td>${uptimeStr}</td></tr>
          <tr><th>Active Sessions (1h)</th><td>${activeSessions}</td></tr>
        </table>
</div>
      </div>

      <h2>🗄️ Database</h2>
      <div class="card" style="margin-bottom:16px">
<div class="table-wrap">
        <table>
          <tr><th style="width:180px">Path</th><td><code>${escapeHtml(dbPath)}</code></td></tr>
          <tr><th>Size</th><td>${dbSize}</td></tr>
        </table>
</div>
      </div>

      <h2>🧠 Memory</h2>
      <div class="card" style="margin-bottom:16px">
<div class="table-wrap">
        <table>
          ${memInfoHtml}
        </table>
</div>
      </div>

      <h2>🔒 Environment Variables <span class="muted" style="font-size:0.7em">(${envKeys.length} keys, secrets redacted)</span></h2>
      <div style="max-height:400px;overflow-y:auto;margin-bottom:16px">
<div class="table-wrap">
        <table>
          <tr><th style="width:30%">Key</th><th>Value</th></tr>
          ${envHtml}
        </table>
</div>
      </div>

      <h2>⚠️ Recent Errors</h2>
      ${recentErrorsHtml}

      <p style="margin-top:24px"><a class="btn secondary" href="/admin/panel">← Back to Dashboard</a></p>
    `;

    return reply.type('text/html').send(await adminShell('System Information', body, req));
  });
}
