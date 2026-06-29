/**
 * Admin Panel — Audit Log, Cron Jobs, and Webhooks management.
 *
 * Routes:
 *   GET  /admin/panel/audit              — Global audit log with filters + pagination
 *   GET  /admin/panel/cron               — All cron jobs with filters + actions
 *   POST /admin/panel/cron/:id/toggle    — Enable/disable a cron job
 *   POST /admin/panel/cron/:id/delete    — Delete a cron job
 *   GET  /admin/panel/webhooks           — All webhooks with actions
 *   POST /admin/panel/webhooks/:id/toggle  — Enable/disable a webhook
 *   POST /admin/panel/webhooks/:id/delete  — Delete a webhook
 */
import type { FastifyInstance } from 'fastify';
import { pool } from '../../db/index.js';
import { requireAdmin, adminShell, flashMessage, escapeHtml, formatDate, truncate } from './shared.js';

const PAGE_SIZE = 100;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Build a <select> dropdown for action types found in audit_log. */
function actionSelect(selected: string, actions: string[], id?: string): string {
  const opts = actions.map(a =>
    `<option value="${escapeHtml(a)}"${a === selected ? ' selected' : ''}>${escapeHtml(a)}</option>`
  ).join('');
  const idAttr = id ? ` id="${id}"` : '';
  return `<select name="action"${idAttr}><option value="">All actions</option>${opts}</select>`;
}

/** Build a <select> dropdown for mind IDs. */
function mindSelect(selected: string, minds: { id: string; name?: string }[], id?: string): string {
  const opts = minds.map(m =>
    `<option value="${escapeHtml(m.id)}"${m.id === selected ? ' selected' : ''}>${escapeHtml(m.name || m.id)}</option>`
  ).join('');
  const idAttr = id ? ` id="${id}"` : '';
  return `<select name="mind_id"${idAttr}><option value="">All minds</option>${opts}</select>`;
}

/** Pagination links for audit log. */
function paginationHtml(currentPage: number, totalPages: number, basePath: string, qs: Record<string, string>): string {
  if (totalPages <= 1) return '';
  const qsBase = new URLSearchParams(qs).toString();
  const prefix = qsBase ? `${basePath}?${qsBase}&page=` : `${basePath}?page=`;

  const links: string[] = [];
  if (currentPage > 1) {
    links.push(`<a class="btn secondary" href="${prefix}${currentPage - 1}">← Prev</a>`);
  }
  links.push(`<span class="muted" style="padding:0 8px">Page ${currentPage} of ${totalPages}</span>`);
  if (currentPage < totalPages) {
    links.push(`<a class="btn secondary" href="${prefix}${currentPage + 1}">Next →</a>`);
  }
  return `<div style="display:flex;align-items:center;gap:8px;margin-top:12px">${links.join('')}</div>`;
}

/** Small badge for enabled/disabled state. */
function enabledBadge(enabled: boolean): string {
  return enabled
    ? '<span class="badge" style="background:#1a3a26;color:var(--acc2)">enabled</span>'
    : '<span class="badge" style="background:#4a1a1a;color:var(--err)">disabled</span>';
}

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

export default async function adminAuditCronWebhooksRoutes(app: FastifyInstance) {

  // =======================================================================
  // GET /admin/panel/audit — Global audit log
  // =======================================================================
  app.get('/admin/panel/audit', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const query = req.query as Record<string, string | undefined>;
    const filterAction  = query.action   || '';
    const filterMind    = query.mind_id  || '';
    const filterActor   = query.actor    || '';
    const filterDateFrom = query.date_from || '';
    const filterDateTo   = query.date_to   || '';
    const page = Math.max(1, parseInt(query.page || '1', 10) || 1);
    const offset = (page - 1) * PAGE_SIZE;

    // --- Build dynamic query ---
    const conditions: string[] = [];
    const params: any[] = [];
    let idx = 1;

    if (filterAction) {
      conditions.push(`action = $${idx++}`);
      params.push(filterAction);
    }
    if (filterMind) {
      conditions.push(`mind_id = $${idx++}`);
      params.push(filterMind);
    }
    if (filterActor) {
      conditions.push(`actor = $${idx++}`);
      params.push(filterActor);
    }
    if (filterDateFrom) {
      const fromEpoch = Math.floor(new Date(filterDateFrom).getTime() / 1000);
      if (!isNaN(fromEpoch)) {
        conditions.push(`created_at >= $${idx++}`);
        params.push(fromEpoch);
      }
    }
    if (filterDateTo) {
      const toEpoch = Math.floor(new Date(filterDateTo + 'T23:59:59').getTime() / 1000);
      if (!isNaN(toEpoch)) {
        conditions.push(`created_at <= $${idx++}`);
        params.push(toEpoch);
      }
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    // Count total rows for pagination
    const countSql = `SELECT COUNT(*) AS cnt FROM audit_log ${where}`;
    const countResult = await pool.query(countSql, params);
    const totalRows = parseInt(countResult.rows[0]?.cnt, 10) || 0;
    const totalPages = Math.max(1, Math.ceil(totalRows / PAGE_SIZE));

    // Fetch page
    const dataSql = `SELECT * FROM audit_log ${where} ORDER BY created_at DESC LIMIT ${PAGE_SIZE} OFFSET ${offset}`;
    const dataResult = await pool.query(dataSql, params);
    const rows = dataResult.rows as any[];

    // Fetch distinct actions for the filter dropdown
    const actionResult = await pool.query('SELECT DISTINCT action FROM audit_log ORDER BY action');
    const distinctActions = actionResult.rows.map((r: any) => r.action);

    // Fetch distinct mind IDs for the filter dropdown
    const mindResult = await pool.query('SELECT DISTINCT mind_id FROM audit_log ORDER BY mind_id');
    const distinctMinds = mindResult.rows.map((r: any) => ({ id: r.mind_id }));

    // Build query-string params to preserve filters during pagination
    const qsParams: Record<string, string> = {};
    if (filterAction)  qsParams.action   = filterAction;
    if (filterMind)    qsParams.mind_id  = filterMind;
    if (filterActor)   qsParams.actor    = filterActor;
    if (filterDateFrom) qsParams.date_from = filterDateFrom;
    if (filterDateTo)   qsParams.date_to   = filterDateTo;

    const tableRows = rows.length
      ? rows.map((r: any) => `
          <tr>
            <td class="muted" style="white-space:nowrap">${formatDate(r.created_at)}</td>
            <td style="max-width:120px;overflow:hidden;text-overflow:ellipsis">${escapeHtml(r.mind_id)}</td>
            <td><span class="badge cat">${escapeHtml(r.action)}</span></td>
            <td style="max-width:150px;overflow:hidden;text-overflow:ellipsis">${escapeHtml(r.target_id || '—')}</td>
            <td class="muted">${escapeHtml(r.actor || '—')}</td>
            <td class="muted" style="font-size:0.78em">${escapeHtml(r.ip || '—')}</td>
          </tr>`).join('')
      : '<tr><td colspan="6" style="text-align:center;color:var(--muted)">No audit entries found.</td></tr>';

    const html = `
      <h1>📜 Audit Log</h1>
      <p class="muted">${totalRows} entries total · ${PAGE_SIZE} per page</p>

      <div class="card" style="margin-bottom:16px">
        <form method="GET" action="/admin/panel/audit" style="display:flex;flex-wrap:wrap;gap:10px;align-items:end">
          <div style="flex:1;min-width:140px">
            <label for="audit-action" style="display:block;font-size:0.8em;color:var(--muted);margin-bottom:4px">Action</label>
            ${actionSelect(filterAction, distinctActions, 'audit-action')}
          </div>
          <div style="flex:1;min-width:140px">
            <label for="audit-mind" style="display:block;font-size:0.8em;color:var(--muted);margin-bottom:4px">Mind</label>
            ${mindSelect(filterMind, distinctMinds, 'audit-mind')}
          </div>
          <div style="flex:1;min-width:120px">
            <label for="audit-actor" style="display:block;font-size:0.8em;color:var(--muted);margin-bottom:4px">Actor</label>
            <input id="audit-actor" type="text" name="actor" value="${escapeHtml(filterActor)}" placeholder="actor name">
          </div>
          <div style="flex:1;min-width:130px">
            <label for="audit-date-from" style="display:block;font-size:0.8em;color:var(--muted);margin-bottom:4px">From</label>
            <input id="audit-date-from" type="date" name="date_from" value="${escapeHtml(filterDateFrom)}">
          </div>
          <div style="flex:1;min-width:130px">
            <label for="audit-date-to" style="display:block;font-size:0.8em;color:var(--muted);margin-bottom:4px">To</label>
            <input id="audit-date-to" type="date" name="date_to" value="${escapeHtml(filterDateTo)}">
          </div>
          <button type="submit">Filter</button>
          <a class="btn secondary" href="/admin/panel/audit">Clear</a>
        </form>
      </div>

      <div class="table-wrap"><table>
        <tr><th>Time</th><th>Mind</th><th>Action</th><th>Target</th><th>Actor</th><th>IP</th></tr>
        ${tableRows}
      </table></div>

      ${paginationHtml(page, totalPages, '/admin/panel/audit', qsParams)}

      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel">← Back to Admin Panel</a></p>
    `;

    return reply.type('text/html').send(await adminShell('Audit Log', html, req));
  });

  // =======================================================================
  // GET /admin/panel/cron — All cron jobs
  // =======================================================================
  app.get('/admin/panel/cron', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const query = req.query as Record<string, string | undefined>;
    const filterEnabled = query.enabled || '';  // '' = all, '1' = enabled, '0' = disabled
    const filterMind    = query.mind_id || '';

    // Fetch all cron jobs using pool.query
    let cronRows: any[];
    try {
      const conditions: string[] = [];
      const params: any[] = [];
      let paramIdx = 1;

      if (filterEnabled === '1') {
        conditions.push('enabled = 1');
      } else if (filterEnabled === '0') {
        conditions.push('enabled = 0');
      }
      if (filterMind) {
        conditions.push(`mind_id = $${paramIdx++}`);
        params.push(filterMind);
      }

      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      // E2-6: Added LIMIT 500 — unbounded query could load thousands of rows
      const { rows } = await pool.query(`SELECT * FROM cron_jobs ${where} ORDER BY id DESC LIMIT 500`, params);
      cronRows = rows as any[];
    } catch {
      // Table may not exist yet in some environments
      cronRows = [];
    }

    // Fetch distinct mind IDs for filter
    let mindRows: any[] = [];
    try {
      const { rows } = await pool.query('SELECT DISTINCT mind_id FROM cron_jobs ORDER BY mind_id');
      mindRows = rows as any[];
    } catch { /* ignore */ }

    const tableRows = cronRows.length
      ? cronRows.map((c: any) => `
          <tr>
            <td><strong>${escapeHtml(c.name)}</strong></td>
            <td style="max-width:120px;overflow:hidden;text-overflow:ellipsis">${escapeHtml(c.mind_id)}</td>
            <td><code>${escapeHtml(c.schedule)}</code></td>
            <td style="max-width:180px;overflow:hidden;text-overflow:ellipsis">${escapeHtml(c.endpoint)}</td>
            <td>${enabledBadge(!!c.enabled)}</td>
            <td class="muted" style="white-space:nowrap">${c.next_run ? formatDate(c.next_run) : '—'}</td>
            <td class="muted" style="white-space:nowrap">${c.last_run ? formatDate(c.last_run) : '—'}</td>
            <td class="muted" style="white-space:nowrap">${c.run_count ?? 0}</td>
            <td style="max-width:150px;overflow:hidden;text-overflow:ellipsis;color:${c.last_error ? 'var(--err)' : 'var(--muted)'}" title="${escapeHtml(c.last_error || '')}">${c.last_error ? escapeHtml(c.last_error.substring(0, 60)) + (c.last_error.length > 60 ? '...' : '') : '—'}</td>
            <td style="white-space:nowrap">
              <form method="POST" action="/admin/panel/cron/${encodeURIComponent(c.id)}/toggle" style="display:inline">
                <button type="submit" class="btn secondary" style="font-size:0.82em">${c.enabled ? 'Disable' : 'Enable'}</button>
              </form>
              <form method="POST" action="/admin/panel/cron/${encodeURIComponent(c.id)}/delete" style="display:inline"
                    data-confirm="Delete cron job &quot;${escapeHtml(c.name)}&quot;? This cannot be undone." onsubmit="return confirm(this.dataset.confirm)">
                <button type="submit" class="danger" style="font-size:0.82em">Delete</button>
              </form>
            </td>
          </tr>`).join('')
      : '<tr><td colspan="10" style="text-align:center;color:var(--muted)">No cron jobs found.</td></tr>';

    const enabledSelect = `
      <select id="cron-enabled" name="enabled">
        <option value="">All</option>
        <option value="1"${filterEnabled === '1' ? ' selected' : ''}>Enabled</option>
        <option value="0"${filterEnabled === '0' ? ' selected' : ''}>Disabled</option>
      </select>`;

    const mindFilterHtml = mindSelect(filterMind, mindRows.map((r: any) => ({ id: r.mind_id })), 'cron-mind');

    const html = `
      <h1>⏰ Cron Jobs</h1>
      <p class="muted">${cronRows.length} cron job(s)</p>

      <div class="card" style="margin-bottom:16px">
        <form method="GET" action="/admin/panel/cron" style="display:flex;flex-wrap:wrap;gap:10px;align-items:end">
          <div style="flex:1;min-width:120px">
            <label for="cron-enabled" style="display:block;font-size:0.8em;color:var(--muted);margin-bottom:4px">Status</label>
            ${enabledSelect}
          </div>
          <div style="flex:1;min-width:160px">
            <label for="cron-mind" style="display:block;font-size:0.8em;color:var(--muted);margin-bottom:4px">Mind</label>
            ${mindFilterHtml}
          </div>
          <button type="submit">Filter</button>
          <a class="btn secondary" href="/admin/panel/cron">Clear</a>
        </form>
      </div>

      <div class="table-wrap"><table>
        <tr><th>Name</th><th>Mind</th><th>Schedule</th><th>Endpoint</th><th>Enabled</th><th>Next Run</th><th>Last Run</th><th>Runs</th><th>Error</th><th>Actions</th></tr>
        ${tableRows}
      </table></div>

      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel">← Back to Admin Panel</a></p>
    `;

    return reply.type('text/html').send(await adminShell('Cron Jobs', html, req));
  });

  // =======================================================================
  // POST /admin/panel/cron/:id/toggle — Enable/disable cron job
  // =======================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/cron/:id/toggle', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const cronId = req.params.id;
    try {
      // Toggle cron job enabled state
      const { rows } = await pool.query('SELECT enabled FROM cron_jobs WHERE id = $1', [cronId]);
      if (rows.length > 0) {
        const newEnabled = !rows[0].enabled;
        await pool.query('UPDATE cron_jobs SET enabled = $1 WHERE id = $2', [newEnabled, cronId]);
      }
    } catch (e: any) {
      return reply.type('text/html').send(
        await adminShell('Error', '<div class="card err">Failed to toggle cron job. Check server logs.</div><p><a class="btn" href="/admin/panel/cron">Back</a></p>', req)
      );
    }
    return reply.redirect('/admin/panel/cron', 303);
  });

  // =======================================================================
  // POST /admin/panel/cron/:id/delete — Delete cron job
  // =======================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/cron/:id/delete', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const cronId = req.params.id;
    try {
      await pool.query('DELETE FROM cron_jobs WHERE id = $1', [cronId]);
    } catch (e: any) {
      return reply.type('text/html').send(
        await adminShell('Error', '<div class="card err">Failed to delete cron job. Check server logs.</div><p><a class="btn" href="/admin/panel/cron">Back</a></p>', req)
      );
    }
    return reply.redirect('/admin/panel/cron', 303);
  });

  // =======================================================================
  // GET /admin/panel/webhooks — All webhooks
  // =======================================================================
  app.get('/admin/panel/webhooks', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const query = req.query as Record<string, string | undefined>;
    const filterEnabled = query.enabled || '';
    const filterMind    = query.mind_id || '';

    // Fetch webhooks using pool.query
    let webhookRows: any[];
    try {
      const conditions: string[] = [];
      const params: any[] = [];
      let paramIdx = 1;

      if (filterEnabled === '1') {
        conditions.push('enabled = 1');
      } else if (filterEnabled === '0') {
        conditions.push('enabled = 0');
      }
      if (filterMind) {
        conditions.push(`mind_id = $${paramIdx++}`);
        params.push(filterMind);
      }

      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      // E2-6: Added LIMIT 500 — unbounded query could load thousands of rows
      const { rows } = await pool.query(`SELECT * FROM webhooks ${where} ORDER BY id DESC LIMIT 500`, params);
      webhookRows = rows as any[];
    } catch {
      webhookRows = [];
    }

    // Fetch distinct mind IDs for filter
    let mindRows: any[] = [];
    try {
      const { rows } = await pool.query('SELECT DISTINCT mind_id FROM webhooks ORDER BY mind_id');
      mindRows = rows as any[];
    } catch { /* ignore */ }

    const tableRows = webhookRows.length
      ? webhookRows.map((w: any) => {
          // events may be stored as JSON array or comma-separated
          let eventsDisplay = '';
          try {
            const parsed = typeof w.events === 'string' ? JSON.parse(w.events) : w.events;
            if (Array.isArray(parsed)) {
              eventsDisplay = parsed.map((e: string) => `<span class="tag">${escapeHtml(e)}</span>`).join(' ');
            } else {
              eventsDisplay = escapeHtml(String(w.events));
            }
          } catch {
            eventsDisplay = escapeHtml(String(w.events));
          }

          return `
          <tr>
            <td style="max-width:220px;overflow:hidden;text-overflow:ellipsis">${escapeHtml(w.url)}</td>
            <td style="max-width:120px;overflow:hidden;text-overflow:ellipsis">${escapeHtml(w.mind_id)}</td>
            <td style="max-width:200px">${eventsDisplay}</td>
            <td>${enabledBadge(!!w.enabled)}</td>
            <td class="muted">${w.call_count ?? 0}</td>
            <td class="muted" style="color:${(w.fail_count ?? 0) > 0 ? 'var(--err)' : 'var(--muted)'}">${w.fail_count ?? 0}</td>
            <td style="white-space:nowrap">
              <form method="POST" action="/admin/panel/webhooks/${encodeURIComponent(w.id)}/toggle" style="display:inline">
                <button type="submit" class="btn secondary" style="font-size:0.82em">${w.enabled ? 'Disable' : 'Enable'}</button>
              </form>
              <form method="POST" action="/admin/panel/webhooks/${encodeURIComponent(w.id)}/delete" style="display:inline"
                    onsubmit="return confirm('Delete this webhook? This cannot be undone.')">
                <button type="submit" class="danger" style="font-size:0.82em">Delete</button>
              </form>
            </td>
          </tr>`;
        }).join('')
      : '<tr><td colspan="7" style="text-align:center;color:var(--muted)">No webhooks found.</td></tr>';

    const enabledSelect = `
      <select id="webhook-enabled" name="enabled">
        <option value="">All</option>
        <option value="1"${filterEnabled === '1' ? ' selected' : ''}>Enabled</option>
        <option value="0"${filterEnabled === '0' ? ' selected' : ''}>Disabled</option>
      </select>`;

    const mindFilterHtml = mindSelect(filterMind, mindRows.map((r: any) => ({ id: r.mind_id })), 'webhook-mind');

    const html = `
      <h1>🔗 Webhooks</h1>
      <p class="muted">${webhookRows.length} webhook(s)</p>

      <div class="card" style="margin-bottom:16px">
        <form method="GET" action="/admin/panel/webhooks" style="display:flex;flex-wrap:wrap;gap:10px;align-items:end">
          <div style="flex:1;min-width:120px">
            <label for="webhook-enabled" style="display:block;font-size:0.8em;color:var(--muted);margin-bottom:4px">Status</label>
            ${enabledSelect}
          </div>
          <div style="flex:1;min-width:160px">
            <label for="webhook-mind" style="display:block;font-size:0.8em;color:var(--muted);margin-bottom:4px">Mind</label>
            ${mindFilterHtml}
          </div>
          <button type="submit">Filter</button>
          <a class="btn secondary" href="/admin/panel/webhooks">Clear</a>
        </form>
      </div>

      <div class="table-wrap"><table>
        <tr><th>URL</th><th>Mind</th><th>Events</th><th>Enabled</th><th>Calls</th><th>Failures</th><th>Actions</th></tr>
        ${tableRows}
      </table></div>

      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel">← Back to Admin Panel</a></p>
    `;

    return reply.type('text/html').send(await adminShell('Webhooks', html, req));
  });

  // =======================================================================
  // POST /admin/panel/webhooks/:id/toggle — Enable/disable webhook
  // =======================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/webhooks/:id/toggle', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const webhookId = req.params.id;
    try {
      // Toggle webhook enabled state
      const { rows } = await pool.query('SELECT enabled FROM webhooks WHERE id = $1', [webhookId]);
      if (rows.length > 0) {
        const newEnabled = !rows[0].enabled;
        await pool.query('UPDATE webhooks SET enabled = $1 WHERE id = $2', [newEnabled, webhookId]);
      }
    } catch (e: any) {
      return reply.type('text/html').send(
        await adminShell('Error', '<div class="card err">Failed to toggle webhook. Check server logs.</div><p><a class="btn" href="/admin/panel/webhooks">Back</a></p>', req)
      );
    }
    return reply.redirect('/admin/panel/webhooks', 303);
  });

  // =======================================================================
  // POST /admin/panel/webhooks/:id/delete — Delete webhook
  // =======================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/webhooks/:id/delete', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const webhookId = req.params.id;
    try {
      await pool.query('DELETE FROM webhooks WHERE id = $1', [webhookId]);
    } catch (e: any) {
      return reply.type('text/html').send(
        await adminShell('Error', '<div class="card err">Failed to delete webhook. Check server logs.</div><p><a class="btn" href="/admin/panel/webhooks">Back</a></p>', req)
      );
    }
    return reply.redirect('/admin/panel/webhooks', 303);
  });
}
