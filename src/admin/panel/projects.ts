/**
 * Admin Projects Management Panel
 *
 * Cross-user view of ALL projects in the system. Admins can see, filter,
 * and inspect any user's projects. Read-only — project mutations happen
 * via the user panel (/user/projects) or the API.
 *
 * Routes:
 *   GET /admin/panel/projects          — list all projects (filter by user, status, priority)
 *   GET /admin/panel/projects/:id      — project detail (with linked memories + tasks)
 */
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { pool } from '../../db/index.js';
import { requireAdmin, adminShell, escapeHtml, formatDate } from './shared.js';

const STATUS_LABELS: Record<string, string> = {
  idea: '💡 Idea', planning: '📋 Planning', in_progress: '🔄 In Progress',
  paused: '⏸ Paused', completed: '✅ Completed', archived: '📦 Archived', deprecated: '⚠ Deprecated',
};
const STATUS_COLORS: Record<string, string> = {
  idea: '#8b94a3', planning: '#7c9cff', in_progress: '#4ade80',
  paused: '#fbbf24', completed: '#10b981', archived: '#6b7280', deprecated: '#f87171',
};
const PRIORITY_COLORS: Record<string, string> = {
  critical: '#f87171', high: '#fbbf24', normal: '#7c9cff', low: '#8b94a3',
};

export default async function adminProjectsRoutes(app: FastifyInstance) {

  // ===================================================================
  // GET /admin/panel/projects — List all projects across all users
  // ===================================================================
  app.get('/admin/panel/projects', async (req: FastifyRequest, reply: FastifyReply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const query = req.query as any;
    const statusFilter = query?.status || '';
    const priorityFilter = query?.priority || '';
    const userFilter = query?.user_id || '';
    const search = query?.q || '';

    const params: any[] = [];
    let where = '1=1';
    let idx = 1;

    if (statusFilter) { where += ` AND p.status = $${idx++}`; params.push(statusFilter); }
    if (priorityFilter) { where += ` AND p.priority = $${idx++}`; params.push(priorityFilter); }
    if (userFilter) { where += ` AND p.user_id = $${idx++}`; params.push(userFilter); }
    if (search) { where += ` AND (p.name ILIKE $${idx} OR p.description ILIKE $${idx})`; params.push(`%${search}%`); idx++; }

    const { rows: projects } = await pool.query(`
      SELECT p.*, u.email, u.display_name,
        COALESCE(mp.cnt, 0) AS memory_count,
        COALESCE(tp.cnt, 0) AS task_count
      FROM projects p
      JOIN users u ON p.user_id = u.id
      LEFT JOIN (SELECT project_id, COUNT(*) AS cnt FROM memory_projects GROUP BY project_id) mp ON mp.project_id = p.id
      LEFT JOIN (SELECT project_id, COUNT(*) AS cnt FROM task_projects GROUP BY project_id) tp ON tp.project_id = p.id
      WHERE ${where}
      ORDER BY
        CASE p.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 WHEN 'low' THEN 3 ELSE 2 END,
        p.updated_at DESC
      LIMIT 500
    `, params);

    // Global stats
    const { rows: statsRows } = await pool.query(`
      SELECT
        COUNT(*) AS total,
        COUNT(*) FILTER (WHERE status = 'in_progress') AS in_progress,
        COUNT(*) FILTER (WHERE status = 'idea') AS ideas,
        COUNT(*) FILTER (WHERE status = 'completed') AS completed,
        COUNT(*) FILTER (WHERE status = 'paused') AS paused,
        COUNT(DISTINCT user_id) AS users_with_projects
      FROM projects
    `);
    const stats = statsRows[0] || {};

    const projectRows = projects.map((p: any) => {
      const statusColor = STATUS_COLORS[p.status] || '#8b94a3';
      const statusLabel = STATUS_LABELS[p.status] || p.status;
      const prioColor = PRIORITY_COLORS[p.priority] || '#7c9cff';
      const updated = formatDate(p.updated_at);
      return `<tr>
        <td><a href="/admin/panel/projects/${p.id}" style="font-weight:600">${escapeHtml(p.name)}</a></td>
        <td>${escapeHtml(p.email)}</td>
        <td><span style="color:${statusColor}">${statusLabel}</span></td>
        <td><span style="color:${prioColor}">${escapeHtml(p.priority)}</span></td>
        <td style="text-align:center">${p.memory_count}</td>
        <td style="text-align:center">${p.task_count}</td>
        <td class="muted">${updated}</td>
      </tr>`;
    }).join('');

    const statusOptions = Object.entries(STATUS_LABELS).map(([val, label]) =>
      `<option value="${val}" ${statusFilter === val ? 'selected' : ''}>${label}</option>`
    ).join('');

    return reply.type('text/html').send(await adminShell('All Projects', `
      <h1>📁 All Projects (Admin)</h1>

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;margin-bottom:20px">
        <div class="card"><div class="muted" style="font-size:0.8em">Total Projects</div><div style="font-size:1.8em;font-weight:700">${stats.total || 0}</div></div>
        <div class="card"><div class="muted" style="font-size:0.8em">In Progress</div><div style="font-size:1.8em;font-weight:700;color:#4ade80">${stats.in_progress || 0}</div></div>
        <div class="card"><div class="muted" style="font-size:0.8em">Ideas</div><div style="font-size:1.8em;font-weight:700;color:#8b94a3">${stats.ideas || 0}</div></div>
        <div class="card"><div class="muted" style="font-size:0.8em">Completed</div><div style="font-size:1.8em;font-weight:700;color:#10b981">${stats.completed || 0}</div></div>
        <div class="card"><div class="muted" style="font-size:0.8em">Paused</div><div style="font-size:1.8em;font-weight:700;color:#fbbf24">${stats.paused || 0}</div></div>
        <div class="card"><div class="muted" style="font-size:0.8em">Users w/ Projects</div><div style="font-size:1.8em;font-weight:700">${stats.users_with_projects || 0}</div></div>
      </div>

      <form method="GET" action="/admin/panel/projects" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:16px">
        <input type="text" name="q" value="${escapeHtml(search)}" placeholder="Search name/description..." style="flex:1;min-width:200px;padding:6px">
        <select name="status" style="width:auto;padding:6px">
          <option value="">All Status</option>
          ${statusOptions}
        </select>
        <select name="priority" style="width:auto;padding:6px">
          <option value="">All Priority</option>
          <option value="critical" ${priorityFilter === 'critical' ? 'selected' : ''}>Critical</option>
          <option value="high" ${priorityFilter === 'high' ? 'selected' : ''}>High</option>
          <option value="normal" ${priorityFilter === 'normal' ? 'selected' : ''}>Normal</option>
          <option value="low" ${priorityFilter === 'low' ? 'selected' : ''}>Low</option>
        </select>
        <button type="submit" class="btn">Filter</button>
        <a class="btn secondary" href="/admin/panel/projects">Reset</a>
      </form>

      ${projectRows ? `<div class="table-wrap"><table>
        <tr><th>Project</th><th>Owner</th><th>Status</th><th>Priority</th><th style="text-align:center">Mems</th><th style="text-align:center">Tasks</th><th>Updated</th></tr>
        ${projectRows}
      </table></div>` : '<div class="card muted">No projects found.</div>'}

      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel">← Back to Admin Panel</a></p>
    `, req));
  });

  // ===================================================================
  // GET /admin/panel/projects/:id — Project detail (admin view)
  // ===================================================================
  app.get<{ Params: { id: string } }>('/admin/panel/projects/:id', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const { rows } = await pool.query(`
      SELECT p.*, u.email, u.display_name
      FROM projects p
      JOIN users u ON p.user_id = u.id
      WHERE p.id = $1
    `, [req.params.id]);

    if (!rows[0]) {
      return reply.code(404).type('text/html').send(await adminShell('Not Found',
        `<h1>Project not found</h1><a class="btn secondary" href="/admin/panel/projects">← Back</a>`, req));
    }
    const project = rows[0];

    // Linked memories
    const { rows: memories } = await pool.query(`
      SELECT m.id, m.category, m.key, m.content, m.created_at, mp.linked_by
      FROM memory_projects mp
      JOIN memories m ON mp.memory_id = m.id
      WHERE mp.project_id = $1
      ORDER BY mp.created_at DESC
      LIMIT 100
    `, [req.params.id]);

    // Linked tasks
    const { rows: tasks } = await pool.query(`
      SELECT t.id, t.title, t.status, t.priority, t.created_at, tp.linked_by
      FROM task_projects tp
      JOIN agent_tasks t ON tp.task_id = t.id
      WHERE tp.project_id = $1
      ORDER BY
        CASE t.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 WHEN 'low' THEN 3 ELSE 2 END,
        t.created_at DESC
      LIMIT 100
    `, [req.params.id]);

    const statusLabel = STATUS_LABELS[project.status] || project.status;
    const statusColor = STATUS_COLORS[project.status] || '#8b94a3';

    const memoryRows = memories.map((m: any) => {
      return `<tr>
        <td><span class="muted">[${escapeHtml(m.category)}]</span> ${escapeHtml((m.content || '').substring(0, 80))}${m.content && m.content.length > 80 ? '…' : ''}</td>
        <td class="muted">${escapeHtml(m.key || '')}</td>
        <td class="muted">${escapeHtml(m.linked_by || '')}</td>
      </tr>`;
    }).join('');

    const taskRows = tasks.map((t: any) => {
      const icon = t.status === 'done' ? '✅' : t.status === 'in_progress' ? '🔄' : '⏳';
      return `<tr>
        <td>${icon} ${escapeHtml(t.title)}</td>
        <td class="muted">${escapeHtml(t.priority)}</td>
        <td class="muted">${escapeHtml(t.status)}</td>
        <td class="muted">${escapeHtml(t.linked_by || '')}</td>
      </tr>`;
    }).join('');

    return reply.type('text/html').send(await adminShell(`Project: ${project.name}`, `
      <h1>${escapeHtml(project.name)}</h1>
      <p class="muted" style="margin-top:-8px">
        Owner: <strong>${escapeHtml(project.email)}</strong> ·
        slug: <code>${escapeHtml(project.slug)}</code> ·
        status: <span style="color:${statusColor}">${statusLabel}</span> ·
        priority: ${escapeHtml(project.priority)}
      </p>

      ${project.description ? `<div class="card" style="margin-bottom:16px"><h3 style="margin-top:0">Description</h3>${escapeHtml(project.description)}</div>` : ''}

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px">
        <div class="card">
          <h3 style="margin-top:0">📋 Linked Tasks (${tasks.length})</h3>
          ${taskRows ? `<table style="width:100%;font-size:0.85em">
            <tr><th>Title</th><th>Prio</th><th>Status</th><th>By</th></tr>
            ${taskRows}
          </table>` : '<span class="muted">No tasks linked.</span>'}
        </div>
        <div class="card">
          <h3 style="margin-top:0">🧠 Linked Memories (${memories.length})</h3>
          ${memoryRows ? `<table style="width:100%;font-size:0.85em">
            <tr><th>Content</th><th>Key</th><th>By</th></tr>
            ${memoryRows}
          </table>` : '<span class="muted">No memories linked.</span>'}
        </div>
      </div>

      ${(project.tags || []).length > 0 ? `<div style="margin-bottom:16px"><strong>Tags:</strong> ${(project.tags || []).map((t: string) => `<span class="tag">${escapeHtml(t)}</span>`).join(' ')}</div>` : ''}

      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${project.repository_url ? `<a class="btn secondary" href="${escapeHtml(project.repository_url)}" target="_blank" rel="noopener">Repository →</a>` : ''}
        ${project.homepage_url ? `<a class="btn secondary" href="${escapeHtml(project.homepage_url)}" target="_blank" rel="noopener">Homepage →</a>` : ''}
        <a class="btn secondary" href="/admin/panel/users/${project.user_id}">View Owner</a>
      </div>

      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel/projects">← Back to All Projects</a></p>
    `, req));
  });
}
