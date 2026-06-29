/**
 * Admin Panel — Tasks & Scripts management routes.
 *
 * Provides CRUD for agent_tasks and agent_scripts across all minds/users.
 * All routes require admin privileges (enforced via requireAdmin from shared.js).
 *
 * Task routes:
 *   GET  /admin/panel/tasks                  — list all tasks with filters
 *   POST /admin/panel/tasks/:id/status       — change task status
 *   POST /admin/panel/tasks/:id/delete       — delete a task
 *
 * Script routes:
 *   GET  /admin/panel/scripts                — list all scripts
 *   GET  /admin/panel/scripts/:id            — script detail (read-only)
 *   GET  /admin/panel/scripts/:id/edit       — edit form
 *   POST /admin/panel/scripts/:id/update     — save edits
 *   POST /admin/panel/scripts/:id/delete     — delete script
 */
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import {
  listAllTasks,
  listAllScripts,
  pool,
} from '../../db/index.js';
import {
  requireAdmin,
  adminShell,
  flashMessage,
  escapeHtml,
  formatDate,
  truncate,
} from './shared.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const STATUS_OPTIONS = ['pending', 'in_progress', 'completed', 'cancelled'] as const;
const PRIORITY_OPTIONS = ['low', 'medium', 'high', 'critical'] as const;
const LANGUAGE_OPTIONS = ['javascript', 'typescript', 'python', 'shell', 'lua', 'other'] as const;

/** Build a <select> for task status with optional current selection */
function statusSelect(current?: string): string {
  return `<select name="status">${STATUS_OPTIONS.map(s =>
    `<option value="${s}"${s === current ? ' selected' : ''}>${s.replace('_', ' ')}</option>`
  ).join('')}</select>`;
}

/** Badge HTML for task status */
function statusBadge(status: string): string {
  const colours: Record<string, string> = {
    pending: 'background:#4a3a1a;color:var(--warn)',
    in_progress: 'background:#1a2a4a;color:#6ba3f7',
    completed: 'background:#1a3a26;color:var(--acc2)',
    cancelled: 'background:#4a1a1a;color:var(--err)',
  };
  return `<span class="badge" style="${colours[status] || ''}">${escapeHtml(status.replace('_', ' '))}</span>`;
}

/** Badge HTML for priority */
function priorityBadge(priority: string): string {
  const colours: Record<string, string> = {
    low: 'background:#1a3a26;color:var(--acc2)',
    medium: 'background:#4a3a1a;color:var(--warn)',
    high: 'background:#4a2a1a;color:#f0a050',
    critical: 'background:#4a1a1a;color:var(--err)',
  };
  return `<span class="badge" style="${colours[priority] || ''}">${escapeHtml(priority)}</span>`;
}

/** Language badge */
function languageBadge(lang: string): string {
  const colours: Record<string, string> = {
    javascript: 'background:#4a3a1a;color:#f7df1e',
    typescript: 'background:#1a2a4a;color:#3178c6',
    python: 'background:#1a3a26;color:#3776ab',
    shell: 'background:#2a2a2a;color:#89e051',
    lua: 'background:#1a1a4a;color:#000080',
  };
  return `<span class="badge" style="${colours[lang] || 'background:#2a2a2a;color:#ccc'}">${escapeHtml(lang)}</span>`;
}

/** Safe integer param */
function toId(raw: string | undefined): string | null {
  if (!raw) return null;
  return /^\d+$/.test(raw) ? raw : null;
}

// ---------------------------------------------------------------------------
// Route plugin
// ---------------------------------------------------------------------------

export default async function adminTasksScriptsRoutes(app: FastifyInstance) {

  // =======================================================================
  // TASKS — List
  // =======================================================================
  app.get('/admin/panel/tasks', async (req: FastifyRequest, reply: FastifyReply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const query = req.query as Record<string, string | undefined>;
    const filterStatus = query.status || '';
    const filterPriority = query.priority || '';
    const filterMind = query.mind || '';

    const allTasks = await listAllTasks();

    // Unique mind IDs for filter dropdown (derived before filtering)
    const mindIds = [...new Set(allTasks.map((t: any) => String(t.mind_id)))];

    // Apply filters
    let tasks = allTasks;
    if (filterStatus) {
      tasks = tasks.filter((t: any) => t.status === filterStatus);
    }
    if (filterPriority) {
      tasks = tasks.filter((t: any) => t.priority === filterPriority);
    }
    if (filterMind) {
      tasks = tasks.filter((t: any) => String(t.mind_id) === filterMind);
    }

    // Flash message from redirect
    const flashType = query.flash_type as 'ok' | 'err' | 'warn' | undefined;
    const flashText = query.flash_text;
    const flashHtml = (flashType && flashText) ? flashMessage(flashType, flashText) : '';

    const rowsHtml = tasks.length === 0
      ? '<tr><td colspan="6" style="text-align:center" class="muted">No tasks found.</td></tr>'
      : tasks.map((t: any) => `
        <tr>
          <td><strong>${escapeHtml(t.title)}</strong>${t.description ? `<br><span class="muted" style="font-size:0.85em">${escapeHtml(truncate(t.description, 80))}</span>` : ''}</td>
          <td><a href="/admin/panel/minds?id=${encodeURIComponent(String(t.mind_id))}">${escapeHtml(String(t.mind_id))}</a></td>
          <td>${statusBadge(t.status)}</td>
          <td>${priorityBadge(t.priority)}</td>
          <td class="muted">${t.due_at ? formatDate(t.due_at) : '—'}</td>
          <td style="white-space:nowrap">
            <form method="POST" action="/admin/panel/tasks/${encodeURIComponent(String(t.id))}/status" style="display:inline-flex;gap:4px;align-items:center">
              <select name="status" style="font-size:0.85em;padding:2px 6px">
                ${STATUS_OPTIONS.map(s => `<option value="${s}"${s === t.status ? ' selected' : ''}>${s.replace('_', ' ')}</option>`).join('')}
              </select>
              <button type="submit" class="btn secondary" style="font-size:0.85em">Set</button>
            </form>
            <form method="POST" action="/admin/panel/tasks/${encodeURIComponent(String(t.id))}/delete" style="display:inline" onsubmit="return confirm('Delete this task?')">
              <button type="submit" class="danger" style="font-size:0.85em">Delete</button>
            </form>
          </td>
        </tr>
      `).join('');

    const html = `
      <h1>📋 Tasks</h1>
      ${flashHtml}
      <p class="muted">${tasks.length} task${tasks.length === 1 ? '' : 's'} found.</p>

      <form method="GET" action="/admin/panel/tasks" style="margin-bottom:16px">
        <div class="grid2" style="grid-template-columns:repeat(3,1fr) auto;align-items:end">
          <p>
            <label for="f-status">Status</label>
            <select id="f-status" name="status">
              <option value="">— any —</option>
              ${STATUS_OPTIONS.map(s => `<option value="${s}"${s === filterStatus ? ' selected' : ''}>${s.replace('_', ' ')}</option>`).join('')}
            </select>
          </p>
          <p>
            <label for="f-priority">Priority</label>
            <select id="f-priority" name="priority">
              <option value="">— any —</option>
              ${PRIORITY_OPTIONS.map(p => `<option value="${p}"${p === filterPriority ? ' selected' : ''}>${p}</option>`).join('')}
            </select>
          </p>
          <p>
            <label for="f-mind">Mind ID</label>
            <select id="f-mind" name="mind">
              <option value="">— any —</option>
              ${mindIds.map(m => `<option value="${m}"${m === filterMind ? ' selected' : ''}>${escapeHtml(m)}</option>`).join('')}
            </select>
          </p>
          <p><button type="submit" class="btn secondary">Filter</button> <a class="btn secondary" href="/admin/panel/tasks">Clear</a></p>
        </div>
      </form>

<div class="table-wrap">
      <table>
        <tr><th>Title</th><th>Mind</th><th>Status</th><th>Priority</th><th>Due</th><th>Actions</th></tr>
        ${rowsHtml}
      </table>
</div>

      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel">← Back to Admin Panel</a></p>
    `;

    return reply.type('text/html').send(await adminShell('Tasks', html, req));
  });

  // =======================================================================
  // TASKS — Update status
  // =======================================================================
  app.post('/admin/panel/tasks/:id/status', async (req: FastifyRequest, reply: FastifyReply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const taskId = toId((req.params as any).id);
    const body = req.body as Record<string, string | undefined> | undefined;
    const newStatus = body?.status;

    if (!taskId) {
      return reply.redirect(`/admin/panel/tasks?flash_type=err&flash_text=${encodeURIComponent('Invalid task ID')}`, 303);
    }
    if (!newStatus || !STATUS_OPTIONS.includes(newStatus as any)) {
      return reply.redirect(`/admin/panel/tasks?flash_type=err&flash_text=${encodeURIComponent('Invalid status value')}`, 303);
    }

    await pool.query('UPDATE agent_tasks SET status = $1 WHERE id = $2', [newStatus, taskId]);
    return reply.redirect(`/admin/panel/tasks?flash_type=ok&flash_text=${encodeURIComponent(`Task #${taskId} status → ${newStatus.replace('_', ' ')}`)}`, 303);
  });

  // =======================================================================
  // TASKS — Delete
  // =======================================================================
  app.post('/admin/panel/tasks/:id/delete', async (req: FastifyRequest, reply: FastifyReply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const taskId = toId((req.params as any).id);
    if (!taskId) {
      return reply.redirect(`/admin/panel/tasks?flash_type=err&flash_text=${encodeURIComponent('Invalid task ID')}`, 303);
    }

    await pool.query('DELETE FROM agent_tasks WHERE id = $1', [taskId]);
    return reply.redirect(`/admin/panel/tasks?flash_type=ok&flash_text=${encodeURIComponent(`Task #${taskId} deleted`)}`, 303);
  });

  // =======================================================================
  // SCRIPTS — List
  // =======================================================================
  app.get('/admin/panel/scripts', async (req: FastifyRequest, reply: FastifyReply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const scripts = await listAllScripts();

    // Flash message from redirect
    const scriptQuery = req.query as Record<string, string | undefined>;
    const scriptFlashType = scriptQuery.flash_type as 'ok' | 'err' | 'warn' | undefined;
    const scriptFlashText = scriptQuery.flash_text;
    const scriptFlashHtml = (scriptFlashType && scriptFlashText) ? flashMessage(scriptFlashType, scriptFlashText) : '';

    const rowsHtml = scripts.length === 0
      ? '<tr><td colspan="6" style="text-align:center" class="muted">No scripts found.</td></tr>'
      : scripts.map((s: any) => `
        <tr>
          <td><strong>${escapeHtml(s.name)}</strong></td>
          <td class="muted">${escapeHtml(String(s.user_id))}</td>
          <td>${languageBadge(s.language || 'other')}</td>
          <td>${escapeHtml(truncate(s.description || '', 60))}</td>
          <td class="muted">${formatDate(s.updated_at || s.created_at)}</td>
          <td style="white-space:nowrap">
            <a class="btn secondary" href="/admin/panel/scripts/${encodeURIComponent(String(s.id))}" style="font-size:0.85em">View</a>
            <a class="btn secondary" href="/admin/panel/scripts/${encodeURIComponent(String(s.id))}/edit" style="font-size:0.85em">Edit</a>
            <form method="POST" action="/admin/panel/scripts/${encodeURIComponent(String(s.id))}/delete" style="display:inline" onsubmit="return confirm('Delete script ' + ${JSON.stringify(String(s.name))} + '?')">
              <button type="submit" class="danger" style="font-size:0.85em">Delete</button>
            </form>
          </td>
        </tr>
      `).join('');

    const html = `
      <h1>📜 Scripts</h1>
      ${scriptFlashHtml}
      <p class="muted">${scripts.length} script${scripts.length === 1 ? '' : 's'} total.</p>

<div class="table-wrap">
      <table>
        <tr><th>Name</th><th>Owner</th><th>Language</th><th>Description</th><th>Updated</th><th>Actions</th></tr>
        ${rowsHtml}
      </table>
</div>

      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel">← Back to Admin Panel</a></p>
    `;

    return reply.type('text/html').send(await adminShell('Scripts', html, req));
  });

  // =======================================================================
  // SCRIPTS — Detail (read-only)
  // =======================================================================
  app.get('/admin/panel/scripts/:id', async (req: FastifyRequest, reply: FastifyReply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const scriptId = toId((req.params as any).id);
    if (!scriptId) {
      return reply.redirect(`/admin/panel/scripts?flash_type=err&flash_text=${encodeURIComponent('Invalid script ID')}`, 303);
    }

    const { rows: scriptRows } = await pool.query('SELECT * FROM agent_scripts WHERE id = $1', [scriptId]);
    const script = scriptRows[0] as any;
    if (!script) {
      return reply.redirect(`/admin/panel/scripts?flash_type=err&flash_text=${encodeURIComponent('Script not found')}`, 303);
    }

    const html = `
      <h1>📜 Script: ${escapeHtml(script.name)}</h1>

      <div class="card" style="margin-bottom:16px">
        <div class="grid2" style="grid-template-columns:1fr 1fr">
          <p><strong>Name:</strong> ${escapeHtml(script.name)}</p>
          <p><strong>Language:</strong> ${languageBadge(script.language || 'other')}</p>
          <p><strong>Owner ID:</strong> <span class="muted">${escapeHtml(String(script.user_id))}</span></p>
          <p><strong>Created:</strong> <span class="muted">${formatDate(script.created_at)}</span></p>
          <p><strong>Updated:</strong> <span class="muted">${formatDate(script.updated_at)}</span></p>
        </div>
        ${script.description ? `<p style="margin-top:8px"><strong>Description:</strong> ${escapeHtml(script.description)}</p>` : ''}
      </div>

      <h2>Content</h2>
      <div class="card" style="overflow-x:auto">
        <pre style="margin:0;font-size:0.9em;line-height:1.5;white-space:pre-wrap;word-break:break-word">${escapeHtml(script.content || '')}</pre>
      </div>

      <div style="margin-top:16px;display:flex;gap:8px">
        <a class="btn secondary" href="/admin/panel/scripts/${encodeURIComponent(String(script.id))}/edit">✏️ Edit</a>
        <form method="POST" action="/admin/panel/scripts/${encodeURIComponent(String(script.id))}/delete" style="display:inline" onsubmit="return confirm('Delete script &quot;${escapeHtml(script.name)}&quot;?')">
          <button type="submit" class="danger">Delete</button>
        </form>
        <a class="btn secondary" href="/admin/panel/scripts">← All Scripts</a>
      </div>
    `;

    return reply.type('text/html').send(await adminShell(`Script: ${script.name}`, html, req));
  });

  // =======================================================================
  // SCRIPTS — Edit form
  // =======================================================================
  app.get('/admin/panel/scripts/:id/edit', async (req: FastifyRequest, reply: FastifyReply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const scriptId = toId((req.params as any).id);
    if (!scriptId) {
      return reply.redirect(`/admin/panel/scripts?flash_type=err&flash_text=${encodeURIComponent('Invalid script ID')}`, 303);
    }

    const { rows: editScriptRows } = await pool.query('SELECT * FROM agent_scripts WHERE id = $1', [scriptId]);
    const script = editScriptRows[0] as any;
    if (!script) {
      return reply.redirect(`/admin/panel/scripts?flash_type=err&flash_text=${encodeURIComponent('Script not found')}`, 303);
    }

    // Flash message from redirect
    const editQuery = req.query as Record<string, string | undefined>;
    const editFlashType = editQuery.flash_type as 'ok' | 'err' | 'warn' | undefined;
    const editFlashText = editQuery.flash_text;
    const flash = (editFlashType && editFlashText) ? flashMessage(editFlashType, editFlashText) : '';

    const html = `
      <h1>✏️ Edit Script: ${escapeHtml(script.name)}</h1>
      ${flash}

      <form method="POST" action="/admin/panel/scripts/${encodeURIComponent(String(script.id))}/update" style="max-width:800px">
        <p>
          <label for="s-name">Name</label>
          <input type="text" id="s-name" name="name" value="${escapeHtml(script.name)}" required maxlength="200">
        </p>
        <p>
          <label for="s-language">Language</label>
          <select id="s-language" name="language">
            ${LANGUAGE_OPTIONS.map(l => `<option value="${l}"${l === (script.language || '') ? ' selected' : ''}>${l}</option>`).join('')}
          </select>
        </p>
        <p>
          <label for="s-description">Description</label>
          <input type="text" id="s-description" name="description" value="${escapeHtml(script.description || '')}" maxlength="500">
        </p>
        <p>
          <label for="s-content">Content</label>
          <textarea id="s-content" name="content" rows="20" style="font-family:monospace;font-size:0.9em;line-height:1.4">${escapeHtml(script.content || '')}</textarea>
        </p>
        <div style="display:flex;gap:8px;align-items:center">
          <button type="submit">Save Changes</button>
          <a class="btn secondary" href="/admin/panel/scripts/${encodeURIComponent(String(script.id))}">Cancel</a>
        </div>
      </form>

      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel/scripts">← All Scripts</a></p>
    `;

    return reply.type('text/html').send(await adminShell(`Edit: ${script.name}`, html, req));
  });

  // =======================================================================
  // SCRIPTS — Save edits
  // =======================================================================
  app.post('/admin/panel/scripts/:id/update', async (req: FastifyRequest, reply: FastifyReply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const scriptId = toId((req.params as any).id);
    if (!scriptId) {
      return reply.redirect(`/admin/panel/scripts?flash_type=err&flash_text=${encodeURIComponent('Invalid script ID')}`, 303);
    }

    const body = req.body as Record<string, string | undefined> | undefined;
    const name = (body?.name || '').trim();
    const content = body?.content ?? '';
    const description = (body?.description || '').trim();
    const language = (body?.language || 'other').trim();

    if (!name) {
      return reply.redirect(`/admin/panel/scripts/${scriptId}/edit?flash_type=err&flash_text=${encodeURIComponent('Script name is required')}`, 303);
    }

    await pool.query(
      'UPDATE agent_scripts SET name = $1, content = $2, description = $3, language = $4, updated_at = $5 WHERE id = $6',
      [name, content, description, language, Math.floor(Date.now() / 1000), scriptId]
    );
    return reply.redirect(`/admin/panel/scripts/${scriptId}?flash_type=ok&flash_text=${encodeURIComponent(`Script "${name}" updated`)}`, 303);
  });

  // =======================================================================
  // SCRIPTS — Delete
  // =======================================================================
  app.post('/admin/panel/scripts/:id/delete', async (req: FastifyRequest, reply: FastifyReply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const scriptId = toId((req.params as any).id);
    if (!scriptId) {
      return reply.redirect(`/admin/panel/scripts?flash_type=err&flash_text=${encodeURIComponent('Invalid script ID')}`, 303);
    }

    const { rows: delScriptRows } = await pool.query('SELECT name FROM agent_scripts WHERE id = $1', [scriptId]);
    const scriptName = delScriptRows[0]?.name || `#${scriptId}`;

    await pool.query('DELETE FROM agent_scripts WHERE id = $1', [scriptId]);
    return reply.redirect(`/admin/panel/scripts?flash_type=ok&flash_text=${encodeURIComponent(`Script "${scriptName}" deleted`)}`, 303);
  });
}
