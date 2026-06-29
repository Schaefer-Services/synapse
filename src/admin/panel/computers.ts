/**
 * Admin Panel — Computers management.
 *
 * Routes:
 *   GET  /admin/panel/computers                       — list all computers
 *   GET  /admin/panel/computers/:id                   — computer detail + command history
 *   POST /admin/panel/computers/:id/toggle-disabled   — enable / disable computer
 *   POST /admin/panel/computers/:id/delete            — permanently delete computer
 *
 * All pages are server-side rendered HTML using the shared admin shell.
 */
import type { FastifyInstance } from 'fastify';
import {
  listAllComputers,
  getComputerById,
  deleteComputerAdmin,
  toggleComputerDisabled,
  getComputerCommands,
} from '../../db/index.js';
import {
  requireAdmin,
  adminShell,
  flashMessage,
  escapeHtml,
  formatDate,
} from './shared.js';

export default async function adminComputersRoutes(app: FastifyInstance) {

  // ===================================================================
  // GET /admin/panel/computers — All computers list
  // ===================================================================
  app.get('/admin/panel/computers', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const computers = await listAllComputers();
    const query = req.query as Record<string, string | undefined>;
    const filterOnline = query?.online;   // '1' = online only, '0' = offline only
    const filterOwner = query?.owner;     // user_id to filter by

    // Apply filters
    let filtered = computers;
    if (filterOnline === '1') {
      filtered = filtered.filter((c: any) => c.online === 1);
    } else if (filterOnline === '0') {
      filtered = filtered.filter((c: any) => c.online === 0);
    }
    if (filterOwner) {
      filtered = filtered.filter((c: any) => c.user_id === filterOwner);
    }

    // Unique owners for the filter dropdown
    const owners = Array.from(
      new Map(computers.map((c: any) => [c.user_id, { id: c.user_id, email: c.user_email, display_name: c.user_display_name }])).values(),
    ) as { id: string; email: string; display_name: string }[];

    // Summary stats
    const onlineCount = computers.filter((c: any) => c.online === 1).length;
    const offlineCount = computers.filter((c: any) => c.online === 0).length;
    const disabledCount = computers.filter((c: any) => c.disabled === 1).length;

    // Build filter form
    const filterHtml = `
      <form method="GET" action="/admin/panel/computers" style="display:flex;gap:12px;flex-wrap:wrap;align-items:end;margin-bottom:16px">
        <div>
          <label for="filter-online" style="display:block;font-size:0.8em;color:var(--muted);margin-bottom:4px">Online Status</label>
          <select id="filter-online" name="online" style="width:auto;min-width:140px">
            <option value="">All</option>
            <option value="1" ${filterOnline === '1' ? 'selected' : ''}>🟢 Online</option>
            <option value="0" ${filterOnline === '0' ? 'selected' : ''}>⚫ Offline</option>
          </select>
        </div>
        <div>
          <label for="filter-owner" style="display:block;font-size:0.8em;color:var(--muted);margin-bottom:4px">Owner</label>
          <select id="filter-owner" name="owner" style="width:auto;min-width:180px">
            <option value="">All owners</option>
            ${owners.map(o => `<option value="${escapeHtml(o.id)}" ${filterOwner === o.id ? 'selected' : ''}>${escapeHtml(o.email)}${o.display_name ? ` (${escapeHtml(o.display_name)})` : ''}</option>`).join('')}
          </select>
        </div>
        <button type="submit" class="btn secondary">Filter</button>
        <a class="btn secondary" href="/admin/panel/computers">Reset</a>
      </form>
    `;

    // Build table rows
    const rowsHtml = filtered.length === 0
      ? '<tr><td colspan="7" style="text-align:center;padding:20px" class="muted">No computers found.</td></tr>'
      : filtered.map((c: any) => {
          const onlineBadge = c.online === 1
            ? '<span class="badge" style="background:#1a3a26;color:var(--acc2)">🟢 online</span>'
            : '<span class="badge" style="background:#232834;color:var(--muted)">⚫ offline</span>';
          const disabledBadge = c.disabled === 1
            ? '<span class="badge" style="background:#4a1a1a;color:var(--err)">DISABLED</span>'
            : '';
          const toggleLabel = c.disabled === 1 ? 'Enable' : 'Disable';
          const toggleBtnClass = c.disabled === 1 ? 'btn secondary' : 'btn secondary';
          return `
            <tr>
              <td><strong>${escapeHtml(c.name || 'unnamed')}</strong></td>
              <td>${escapeHtml(c.user_email || '')}${c.user_display_name ? `<br><span class="muted" style="font-size:0.85em">${escapeHtml(c.user_display_name)}</span>` : ''}</td>
              <td><code>${escapeHtml(c.platform || 'unknown')}</code></td>
              <td>${onlineBadge}</td>
              <td class="muted">${formatDate(c.last_seen)}</td>
              <td>${disabledBadge || '<span class="muted">—</span>'}</td>
              <td style="white-space:nowrap">
                <a class="btn secondary" href="/admin/panel/computers/${encodeURIComponent(c.id)}">View</a>
                <form method="POST" action="/admin/panel/computers/${encodeURIComponent(c.id)}/toggle-disabled" style="display:inline" data-confirm="${c.disabled === 1 ? 'Enable' : 'Disable'} computer ${escapeHtml(c.name || c.id)}?" onsubmit="return confirm(this.dataset.confirm)"><button type="submit" class="${toggleBtnClass}">${toggleLabel}</button></form>
              </td>
            </tr>`;
        }).join('');

    // Flash message from redirect
    const msg = query?.msg;
    const flashHtml = msg ? flashMessage('ok', msg) : '';

    const body = `
      <h1>🖥️ Computers</h1>
      <p class="muted">${computers.length} total · ${onlineCount} online · ${offlineCount} offline · ${disabledCount} disabled</p>
      ${flashHtml}
      ${filterHtml}
      <div class="table-wrap"><table>
        <tr><th>Name</th><th>Owner</th><th>Platform</th><th>Online?</th><th>Last Seen</th><th>Disabled?</th><th>Actions</th></tr>
        ${rowsHtml}
      </table></div>
      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel">← Back to Admin Panel</a></p>
    `;

    return reply.type('text/html').send(await adminShell('Computers', body, req));
  });

  // ===================================================================
  // GET /admin/panel/computers/:id — Computer detail
  // ===================================================================
  app.get<{ Params: { id: string } }>('/admin/panel/computers/:id', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const computer = await getComputerById(req.params.id);
    if (!computer) {
      return reply.code(404).type('text/html').send(
        await adminShell('Not Found', flashMessage('err', 'Computer not found.') + '<p><a class="btn" href="/admin/panel/computers">Back to Computers</a></p>', req),
      );
    }

    // Fetch recent commands
    const commands = await getComputerCommands(req.params.id, 50);
    const recentCommands = commands.slice(0, 20);

    // Status badges
    const onlineBadge = computer.online === 1
      ? '<span class="badge" style="background:#1a3a26;color:var(--acc2)">🟢 Online</span>'
      : '<span class="badge" style="background:#232834;color:var(--muted)">⚫ Offline</span>';
    const disabledBadge = computer.disabled === 1
      ? '<span class="badge" style="background:#4a1a1a;color:var(--err)">DISABLED</span>'
      : '<span class="badge" style="background:#1a3a26;color:var(--acc2)">Active</span>';

    // Command history table
    const commandRowsHtml = recentCommands.length === 0
      ? '<tr><td colspan="6" style="text-align:center;padding:16px" class="muted">No commands recorded.</td></tr>'
      : recentCommands.map((cmd: any) => {
          const statusBadge = cmd.status === 'done'
            ? '<span class="badge" style="background:#1a3a26;color:var(--acc2)">done</span>'
            : cmd.status === 'error'
              ? '<span class="badge" style="background:#4a1a1a;color:var(--err)">error</span>'
              : cmd.status === 'running'
                ? '<span class="badge" style="background:#4a3a1a;color:var(--warn)">running</span>'
                : '<span class="badge" style="background:#232834;color:var(--muted)">pending</span>';
          const payloadStr = typeof cmd.payload === 'object'
            ? JSON.stringify(cmd.payload)
            : String(cmd.payload || '{}');
          const truncatedPayload = payloadStr.length > 80 ? payloadStr.slice(0, 80) + '…' : payloadStr;
          return `
            <tr>
              <td><code>${escapeHtml(cmd.type)}</code></td>
              <td>${statusBadge}</td>
              <td style="max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escapeHtml(payloadStr)}">${escapeHtml(truncatedPayload)}</td>
              <td class="muted">${formatDate(cmd.created_at)}</td>
              <td class="muted">${formatDate(cmd.completed_at)}</td>
            </tr>`;
        }).join('');

    const toggleLabel = computer.disabled === 1 ? 'Enable Computer' : 'Disable Computer';
    const toggleBtnStyle = computer.disabled === 1 ? '' : 'background:var(--warn);color:#0a0c10';

    // Flash message from redirect
    const detailQuery = req.query as Record<string, string | undefined>;
    const detailMsg = detailQuery?.msg;
    const detailFlash = detailMsg ? flashMessage('ok', detailMsg) : '';

    const body = `
      <h1>🖥️ ${escapeHtml(computer.name || 'unnamed')}</h1>
      ${detailFlash}
      <div class="card">
        <div class="table-wrap"><table>
          <tr><th>Computer ID</th><td><code>${escapeHtml(computer.id)}</code></td></tr>
          <tr><th>Name</th><td><strong>${escapeHtml(computer.name || 'unnamed')}</strong></td></tr>
          <tr><th>Platform</th><td><code>${escapeHtml(computer.platform || 'unknown')}</code>${computer.platform_release ? ` <span class="muted">(${escapeHtml(computer.platform_release)})</span>` : ''}</td></tr>
          ${computer.python_version ? `<tr><th>Python</th><td><code>${escapeHtml(computer.python_version)}</code></td></tr>` : ''}
          <tr><th>Status</th><td>${onlineBadge} ${disabledBadge}</td></tr>
          <tr><th>Created</th><td>${formatDate(computer.created_at)}</td></tr>
          <tr><th>Last Seen</th><td>${formatDate(computer.last_seen)}</td></tr>
          <tr><th>Token</th><td><code style="font-size:0.8em;word-break:break-all">${escapeHtml(computer.computer_token || '—')}</code></td></tr>
        </table></div>
      </div>

      <h2>Owner</h2>
      <div class="card">
        <div class="table-wrap"><table>
          <tr><th>User ID</th><td><code>${escapeHtml(computer.user_id)}</code></td></tr>
          <tr><th>Email</th><td><strong>${escapeHtml(computer.user_email || '')}</strong></td></tr>
          <tr><th>Display Name</th><td>${escapeHtml(computer.user_display_name || '—')}</td></tr>
        </table></div>
      </div>

      <h2>Actions</h2>
      <div class="card" style="display:flex;gap:12px;flex-wrap:wrap;align-items:center">
        <form method="POST" action="/admin/panel/computers/${encodeURIComponent(computer.id)}/toggle-disabled" data-confirm="${computer.disabled === 1 ? 'Enable' : 'Disable'} this computer?" onsubmit="return confirm(this.dataset.confirm)">
          <button type="submit" class="btn secondary" style="${toggleBtnStyle}">${toggleLabel}</button>
        </form>
        <form method="POST" action="/admin/panel/computers/${encodeURIComponent(computer.id)}/delete" data-confirm="PERMANENTLY DELETE computer ${escapeHtml(computer.name || computer.id)} and ALL its command history? This cannot be undone." onsubmit="return confirm(this.dataset.confirm)">
          <button type="submit" class="danger">🗑️ Delete Computer</button>
        </form>
      </div>

      <h2>Command History (${commands.length} total, showing latest ${recentCommands.length})</h2>
      <div class="table-wrap"><table>
        <tr><th>Type</th><th>Status</th><th>Payload</th><th>Created</th><th>Completed</th></tr>
        ${commandRowsHtml}
      </table></div>
      ${commands.length > 20 ? `<p class="muted" style="text-align:center">${commands.length - 20} older commands not shown.</p>` : ''}

      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel/computers">← Back to Computers</a></p>
    `;

    return reply.type('text/html').send(await adminShell(`Computer: ${computer.name || computer.id}`, body, req));
  });

  // ===================================================================
  // POST /admin/panel/computers/:id/toggle-disabled — Enable / Disable
  // ===================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/computers/:id/toggle-disabled', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const computer = await getComputerById(req.params.id);
    if (!computer) {
      return reply.code(404).type('text/html').send(
        await adminShell('Not Found', flashMessage('err', 'Computer not found.') + '<p><a class="btn" href="/admin/panel/computers">Back to Computers</a></p>', req),
      );
    }

    const newDisabled = await toggleComputerDisabled(req.params.id);
    const action = newDisabled === 1 ? 'disabled' : 'enabled';

    // Redirect back to the computer detail page with a flash message via query param
    return reply.redirect(`/admin/panel/computers/${encodeURIComponent(req.params.id)}?msg=${encodeURIComponent(`Computer ${action} successfully.`)}`, 303);
  });

  // ===================================================================
  // POST /admin/panel/computers/:id/delete — Delete computer permanently
  // ===================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/computers/:id/delete', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const computer = await getComputerById(req.params.id);
    if (!computer) {
      return reply.code(404).type('text/html').send(
        await adminShell('Not Found', flashMessage('err', 'Computer not found.') + '<p><a class="btn" href="/admin/panel/computers">Back to Computers</a></p>', req),
      );
    }

    const deleted = await deleteComputerAdmin(req.params.id);
    if (!deleted) {
      return reply.type('text/html').send(
        await adminShell('Error', flashMessage('err', 'Failed to delete computer. It may have already been removed.') + '<p><a class="btn" href="/admin/panel/computers">Back to Computers</a></p>', req),
      );
    }

    // Redirect to the computers list with a success message
    return reply.redirect('/admin/panel/computers?msg=' + encodeURIComponent(`Computer "${computer.name || computer.id}" deleted.`), 303);
  });

}
