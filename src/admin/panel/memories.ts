/**
 * Admin Panel — Memories Management
 *
 * Full CRUD for memories across all users/minds. Admin-only access.
 * Routes mounted under /admin/panel/memories by the parent plugin.
 *
 * DB functions (from ../../db/index.js):
 *   listAllMemories, getMemoryById, updateMemory, deleteMemory,
 *   verifyMemory, unverifyMemory, searchMemoriesGlobal, bulkDeleteMemories
 *
 * Shared utilities (from ./shared.js):
 *   requireAdmin, adminShell, flashMessage, escapeHtml, formatDate, truncate
 */
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import {
  listAllMemories,
  getMemoryById,
  updateMemory,
  deleteMemory,
  verifyMemory,
  unverifyMemory,
  searchMemoriesGlobal,
  bulkDeleteMemoriesByFilter,
  CATEGORIES,
  PRIORITIES,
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

const PER_PAGE = 50;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Build <option> elements for a dropdown, marking the selected value. */
function optionList(items: readonly string[], selected?: string): string {
  return items.map(c =>
    `<option value="${escapeHtml(c)}"${c === selected ? ' selected' : ''}>${escapeHtml(c)}</option>`
  ).join('');
}

/** Build a distinct list of minds for the mind filter dropdown. */
async function getMindFilterOptions(): Promise<{ id: string; name: string }[]> {
  const { rows } = await pool.query(
    `SELECT DISTINCT m.id, m.name FROM minds m ORDER BY m.name LIMIT 500`
  );
  return rows as { id: string; name: string }[];
}

/** Parse string query param to int with fallback. */
function toInt(v: unknown, fallback: number): number {
  const n = parseInt(String(v || ''), 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** Build query string from current filters, overriding specific keys. */
function buildFilterQs(
  current: Record<string, string | undefined>,
  overrides: Record<string, string | undefined>
): string {
  const merged = { ...current, ...overrides };
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(merged)) {
    if (v !== undefined && v !== '') params.set(k, v);
  }
  return params.toString();
}

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

export default async function adminMemoriesRoutes(app: FastifyInstance) {

  // =======================================================================
  // GET /admin/panel/memories — All memories list with filters & pagination
  // =======================================================================
  app.get('/admin/panel/memories', async (req: FastifyRequest, reply: FastifyReply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const q = req.query as Record<string, string | undefined>;
    const page = toInt(q.page, 1);
    const category = q.category || '';
    const priority = q.priority || '';
    const verified = q.verified || '';   // 'yes' | 'no' | ''
    const mindId = q.mind_id || '';
    const search = (q.search || '').trim();
    const offset = (page - 1) * PER_PAGE;

    // Build WHERE clauses for the global query
    const conditions: string[] = [];
    const params: any[] = [];
    let idx = 1;

    if (category) {
      conditions.push(`m.category = $${idx++}`);
      params.push(category);
    }
    if (priority) {
      conditions.push(`m.priority = $${idx++}`);
      params.push(priority);
    }
    if (verified === 'yes') {
      conditions.push(`m.verified_at IS NOT NULL`);
    } else if (verified === 'no') {
      conditions.push(`m.verified_at IS NULL`);
    }
    if (mindId) {
      conditions.push(`m.mind_id = $${idx++}`);
      params.push(mindId);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    // If searching, delegate to searchMemoriesGlobal instead
    let memories: any[];
    let totalCount: number;

    if (search) {
      memories = await searchMemoriesGlobal(search, PER_PAGE);
      totalCount = memories.length; // approximate — search results are capped
    } else {
      // Count total for pagination
      const countRes = await pool.query(
        `SELECT COUNT(*) as cnt FROM memories m ${whereClause}`,
        params
      );
      totalCount = parseInt(countRes.rows[0].cnt, 10);

      // Fetch page — join with minds + users for display
      const priorityOrder = `CASE m.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 WHEN 'low' THEN 3 END`;
      const pageParams = [...params, PER_PAGE, offset];
      const limitIdx = idx;
      const offsetIdx = idx + 1;
      const { rows } = await pool.query(
        `SELECT m.*, md.name as mind_name, u.email as user_email
         FROM memories m
         LEFT JOIN minds md ON m.mind_id = md.id
         LEFT JOIN users u ON md.user_id = u.id
         ${whereClause}
         ORDER BY ${priorityOrder}, m.updated_at DESC
         LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
        pageParams
      );
      memories = rows.map((r: any) => ({ ...r, tags: r.tags ?? [] }));
    }

    const totalPages = Math.max(1, Math.ceil(totalCount / PER_PAGE));

    // Mind filter options
    const mindOptions = await getMindFilterOptions();

    // ---- Build filter bar ----
    const filterHtml = `
      <div class="card" style="margin-bottom:16px">
        <form method="GET" action="/admin/panel/memories" style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end">
          <div style="flex:1;min-width:140px">
            <label for="f-search" style="font-size:0.8em;color:var(--muted)">Search</label>
            <input type="text" id="f-search" name="search" value="${escapeHtml(search)}" placeholder="Search content…">
          </div>
          <div style="min-width:130px">
            <label for="f-cat" style="font-size:0.8em;color:var(--muted)">Category</label>
            <select id="f-cat" name="category">
              <option value="">— all —</option>
              ${optionList(CATEGORIES, category)}
            </select>
          </div>
          <div style="min-width:120px">
            <label for="f-pri" style="font-size:0.8em;color:var(--muted)">Priority</label>
            <select id="f-pri" name="priority">
              <option value="">— all —</option>
              ${optionList(PRIORITIES, priority)}
            </select>
          </div>
          <div style="min-width:120px">
            <label for="f-ver" style="font-size:0.8em;color:var(--muted)">Verified</label>
            <select id="f-ver" name="verified">
              <option value="">— all —</option>
              <option value="yes"${verified === 'yes' ? ' selected' : ''}>Verified</option>
              <option value="no"${verified === 'no' ? ' selected' : ''}>Unverified</option>
            </select>
          </div>
          <div style="min-width:160px">
            <label for="f-mind" style="font-size:0.8em;color:var(--muted)">Mind</label>
            <select id="f-mind" name="mind_id">
              <option value="">— all minds —</option>
              ${mindOptions.map(m =>
                `<option value="${escapeHtml(m.id)}"${m.id === mindId ? ' selected' : ''}>${escapeHtml(m.name)}</option>`
              ).join('')}
            </select>
          </div>
          <button type="submit">Filter</button>
          <a class="btn secondary" href="/admin/panel/memories">Reset</a>
        </form>
      </div>`;

    // ---- Build table ----
    const rowsHtml = memories.length === 0
      ? `<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--muted)">No memories found.</td></tr>`
      : memories.map((m: any) => {
          const verifiedBadge = m.verified_at
            ? '<span class="badge" style="background:#1a3a26;color:var(--acc2)">✓ verified</span>'
            : '<span class="badge" style="background:#4a1a1a;color:var(--err)">unverified</span>';
          const priClass = ['critical', 'high', 'normal', 'low'].includes(m.priority) ? m.priority : 'normal';
          return `
            <tr>
              <td>
                <input type="checkbox" name="selected_ids" value="${escapeHtml(m.id)}" form="bulk-form" style="width:auto;margin-right:4px" aria-label="Select memory ${escapeHtml(m.id)}">
                <a href="/admin/panel/memories/${encodeURIComponent(m.id)}">${escapeHtml(truncate(m.content, 80))}</a>
              </td>
              <td><span class="badge cat">${escapeHtml(m.category)}</span></td>
              <td title="${escapeHtml(m.mind_name || m.mind_id)}">${escapeHtml(truncate(m.mind_name || m.mind_id, 20))}</td>
              <td><span class="badge ${priClass}">${escapeHtml(m.priority)}</span></td>
              <td>${verifiedBadge}</td>
              <td class="muted">${formatDate(m.created_at)}</td>
              <td>
                <a class="btn secondary" href="/admin/panel/memories/${encodeURIComponent(m.id)}" style="font-size:0.8em">View</a>
              </td>
            </tr>`;
        }).join('');

    // ---- Pagination ----
    const prevQs = buildFilterQs(q, { page: page > 1 ? String(page - 1) : undefined });
    const nextQs = buildFilterQs(q, { page: page < totalPages ? String(page + 1) : undefined });
    const paginationHtml = totalPages > 1 ? `
      <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:12px">
        <span class="muted">Page ${page} of ${totalPages} (${totalCount} memories)</span>
        ${page > 1 ? `<a class="btn secondary" href="/admin/panel/memories?${prevQs}">← Prev</a>` : ''}
        ${page < totalPages ? `<a class="btn secondary" href="/admin/panel/memories?${nextQs}">Next →</a>` : ''}
      </div>` : `<div class="muted" style="margin-top:8px">${totalCount} memories total</div>`;

    // ---- Bulk actions bar ----
    const bulkHtml = `
      <form id="bulk-form" method="POST" action="/admin/panel/memories/bulk-delete" style="margin-bottom:12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap"
        onsubmit="var checked=document.querySelectorAll('input[name=selected_ids]:checked');if(checked.length===0){var el=document.getElementById('bulk-msg');if(el){el.style.display='block';el.textContent='Select at least one memory.';}return false;}return confirm('Delete '+checked.length+' selected memories? This cannot be undone.');">
        <span class="muted" style="font-size:0.85em">With selected:</span>
        <button type="submit" class="danger" style="font-size:0.85em">🗑️ Delete Selected</button>
        <button type="button" class="secondary" style="font-size:0.85em"
          onclick="var ids=[...document.querySelectorAll('input[name=selected_ids]:checked')].map(c=>c.value);if(ids.length===0){var el=document.getElementById('bulk-msg');if(el){el.style.display='block';el.textContent='Select at least one memory.';}return;}var btn=this;btn.disabled=true;btn.textContent='Verifying...';fetch('/admin/panel/memories/bulk-verify',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({memoryIds:ids})}).then(function(r){if(r.ok)location.reload();else{btn.disabled=false;btn.textContent='✓ Verify Selected';var el=document.getElementById('bulk-msg');if(el){el.style.display='block';el.textContent='Verify failed.';}}})">✓ Verify Selected</button>
        <span id="bulk-msg" class="err" style="display:none;font-size:0.85em;padding:2px 8px"></span>
        <script>
          // Select-all checkbox
          function toggleAll(source) {
            document.querySelectorAll('input[name=selected_ids]').forEach(cb => cb.checked = source.checked);
          }
        </script>
      </form>`;

    const body = `
      <h1>📝 Memories</h1>
      <p class="muted">All memories across all users and minds. Use filters to narrow down.</p>
      ${filterHtml}
      ${bulkHtml}
      <div class="table-wrap"><table>
        <tr>
          <th><input type="checkbox" onchange="toggleAll(this)" aria-label="Select all"></th>
          <th>Content</th>
          <th>Category</th>
          <th>Mind</th>
          <th>Priority</th>
          <th>Verified</th>
          <th>Created</th>
          <th>Actions</th>
        </tr>
        ${rowsHtml}
      </table></div>
      ${paginationHtml}
      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel">← Back to Admin Panel</a></p>
    `;

    return reply.type('text/html').send(await adminShell('Memories', body, req));
  });

  // =======================================================================
  // GET /admin/panel/memories/search — AJAX search (HTML fragment)
  // =======================================================================
  app.get('/admin/panel/memories/search', async (req: FastifyRequest, reply: FastifyReply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const queryStr = String((req.query as any).q || '').trim();
    if (!queryStr) {
      return reply.type('text/html').send('<p class="muted">Type a search term above.</p>');
    }

    const memories = await searchMemoriesGlobal(queryStr, 30);

    if (memories.length === 0) {
      return reply.type('text/html').send('<p class="muted">No memories match your search.</p>');
    }

    const html = memories.map((m: any) => {
      const priClass = ['critical', 'high', 'normal', 'low'].includes(m.priority) ? m.priority : 'normal';
      const verifiedBadge = m.verified_at
        ? '<span class="badge" style="background:#1a3a26;color:var(--acc2)">✓</span>'
        : '';
      return `
        <div class="card" style="margin-bottom:6px;padding:10px 14px">
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:4px">
            <span class="badge cat">${escapeHtml(m.category)}</span>
            <span class="badge ${priClass}">${escapeHtml(m.priority)}</span>
            ${verifiedBadge}
            <span class="muted" style="font-size:0.8em">${formatDate(m.created_at)}</span>
          </div>
          <div style="font-size:0.9em"><a href="/admin/panel/memories/${encodeURIComponent(m.id)}">${escapeHtml(truncate(m.content, 120))}</a></div>
        </div>`;
    }).join('');

    return reply.type('text/html').send(html);
  });

  // =======================================================================
  // GET /admin/panel/memories/:id — Memory detail view
  // =======================================================================
  app.get<{ Params: { id: string } }>('/admin/panel/memories/:id', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const memory = await getMemoryById(req.params.id);
    if (!memory) {
      return reply.code(404).type('text/html').send(
        await adminShell('Not Found', '<div class="card err">Memory not found.</div><p><a class="btn" href="/admin/panel/memories">Back</a></p>', req)
      );
    }

    // Fetch mind name + user email for context
    const { rows: mindRows } = await pool.query(
      `SELECT m.name as mind_name, u.email as user_email, u.display_name as user_display_name
       FROM minds m LEFT JOIN users u ON m.user_id = u.id WHERE m.id = $1`,
      [memory.mind_id]
    );
    const mindInfo = mindRows[0] || {};

    const tagsStr = Array.isArray(memory.tags) ? memory.tags.join(', ') : '';

    const verifiedBadge = memory.verified_at
      ? `<span class="badge" style="background:#1a3a26;color:var(--acc2)">✓ Verified by ${escapeHtml(memory.verified_by || 'unknown')} on ${formatDate(memory.verified_at)}</span>`
      : '<span class="badge" style="background:#4a1a1a;color:var(--err)">Unverified</span>';

    const priClass = ['critical', 'high', 'normal', 'low'].includes(memory.priority) ? memory.priority : 'normal';

    const body = `
      <h1>📝 Memory Detail</h1>

      <div class="card">
        <div class="table-wrap"><table>
          <tr><th>ID</th><td><code>${escapeHtml(memory.id)}</code></td></tr>
          <tr><th>Mind</th><td><a href="/admin/panel/minds/${encodeURIComponent(memory.mind_id)}">${escapeHtml(mindInfo.mind_name || memory.mind_id)}</a></td></tr>
          <tr><th>Owner</th><td>${escapeHtml(mindInfo.user_email || '—')}${mindInfo.user_display_name ? ` (${escapeHtml(mindInfo.user_display_name)})` : ''}</td></tr>
          <tr><th>Category</th><td><span class="badge cat">${escapeHtml(memory.category)}</span></td></tr>
          <tr><th>Priority</th><td><span class="badge ${priClass}">${escapeHtml(memory.priority)}</span></td></tr>
          <tr><th>Source</th><td><span class="badge cat">${escapeHtml(memory.source || 'agent')}</span></td></tr>
          <tr><th>Confidence</th><td>${typeof memory.confidence === 'number' ? memory.confidence.toFixed(2) : '—'}</td></tr>
          <tr><th>Key</th><td>${memory.key ? `<code>${escapeHtml(memory.key)}</code>` : '<span class="muted">—</span>'}</td></tr>
          <tr><th>Verified</th><td>${verifiedBadge}</td></tr>
          <tr><th>Created</th><td>${formatDate(memory.created_at)}</td></tr>
          <tr><th>Updated</th><td>${formatDate(memory.updated_at)}</td></tr>
          ${memory.expires_at ? `<tr><th>Expires</th><td>${formatDate(memory.expires_at)}</td></tr>` : ''}
        </table></div>
      </div>

      <h2>Content</h2>
      <div class="card">
        <pre style="white-space:pre-wrap">${escapeHtml(memory.content)}</pre>
      </div>

      ${Array.isArray(memory.tags) && memory.tags.length > 0 ? `
        <h2>Tags</h2>
        <div class="card">
          ${memory.tags.map((t: string) => `<span class="tag">${escapeHtml(t)}</span>`).join(' ')}
        </div>
      ` : ''}

      <h2>Edit Memory</h2>
      <div class="card">
        <form method="POST" action="/admin/panel/memories/${encodeURIComponent(memory.id)}/update" style="max-width:800px">
          <p>
            <label for="m-content">Content</label>
            <textarea id="m-content" name="content" rows="6" required>${escapeHtml(memory.content)}</textarea>
          </p>
          <div class="grid2">
            <p>
              <label for="m-category">Category</label>
              <select id="m-category" name="category">
                ${optionList(CATEGORIES, memory.category)}
              </select>
            </p>
            <p>
              <label for="m-priority">Priority</label>
              <select id="m-priority" name="priority">
                ${optionList(PRIORITIES, memory.priority)}
              </select>
            </p>
          </div>
          <p>
            <label for="m-tags">Tags (comma-separated)</label>
            <input type="text" id="m-tags" name="tags" value="${escapeHtml(tagsStr)}" placeholder="tag1, tag2, tag3">
          </p>
          <button type="submit">💾 Save Changes</button>
        </form>
      </div>

      <h2>Actions</h2>
      <div class="card" style="display:flex;gap:8px;flex-wrap:wrap">
        ${memory.verified_at
          ? `<form method="POST" action="/admin/panel/memories/${encodeURIComponent(memory.id)}/unverify" style="display:inline"><button type="submit" class="secondary">🔓 Unverify</button></form>`
          : `<form method="POST" action="/admin/panel/memories/${encodeURIComponent(memory.id)}/verify" style="display:inline"><button type="submit">✓ Verify</button></form>`
        }
        <form method="POST" action="/admin/panel/memories/${encodeURIComponent(memory.id)}/delete" style="display:inline"
          onsubmit="return confirm('Permanently delete this memory? This cannot be undone.')">
          <button type="submit" class="danger">🗑️ Delete Memory</button>
        </form>
      </div>

      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel/memories">← Back to Memories</a></p>
    `;

    return reply.type('text/html').send(await adminShell(`Memory: ${truncate(memory.content, 40)}`, body, req));
  });

  // =======================================================================
  // POST /admin/panel/memories/:id/update — Edit memory fields
  // =======================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/memories/:id/update', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const { id } = req.params;
    const body = req.body as Record<string, string | undefined>;

    const content = String(body.content || '').trim();
    const category = String(body.category || '').trim();
    const priority = String(body.priority || '').trim();
    const tagsRaw = String(body.tags || '').trim();
    const tags = tagsRaw ? tagsRaw.split(',').map(t => t.trim()).filter(Boolean) : undefined;

    if (!content) {
      return reply.type('text/html').send(
        await adminShell('Error', `${flashMessage('err', 'Content cannot be empty.')}<p><a class="btn" href="/admin/panel/memories/${encodeURIComponent(id)}">Back</a></p>`, req)
      );
    }

    // We need the mind_id for the existing updateMemory function
    const existing = await getMemoryById(id);
    if (!existing) {
      return reply.code(404).type('text/html').send(
        await adminShell('Not Found', '<div class="card err">Memory not found.</div><p><a class="btn" href="/admin/panel/memories">Back</a></p>', req)
      );
    }

    const result = await updateMemory(existing.mind_id, id, {
      content,
      category: category || undefined,
      priority: priority || undefined,
      tags,
    });

    if (!result) {
      return reply.type('text/html').send(
        await adminShell('Error', `${flashMessage('err', 'Failed to update memory.')}<p><a class="btn" href="/admin/panel/memories/${encodeURIComponent(id)}">Back</a></p>`, req)
      );
    }

    return reply.redirect(`/admin/panel/memories/${encodeURIComponent(id)}`, 303);
  });

  // =======================================================================
  // POST /admin/panel/memories/:id/verify — Verify a memory
  // =======================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/memories/:id/verify', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const { id } = req.params;
    const userId = (req as any).userId as string;

    const existing = await getMemoryById(id);
    if (!existing) {
      return reply.code(404).type('text/html').send(
        await adminShell('Not Found', '<div class="card err">Memory not found.</div><p><a class="btn" href="/admin/panel/memories">Back</a></p>', req)
      );
    }

    await verifyMemory(existing.mind_id, id, userId);
    return reply.redirect(`/admin/panel/memories/${encodeURIComponent(id)}`, 303);
  });

  // =======================================================================
  // POST /admin/panel/memories/:id/unverify — Remove verification
  // =======================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/memories/:id/unverify', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const { id } = req.params;

    const existing = await getMemoryById(id);
    if (!existing) {
      return reply.code(404).type('text/html').send(
        await adminShell('Not Found', '<div class="card err">Memory not found.</div><p><a class="btn" href="/admin/panel/memories">Back</a></p>', req)
      );
    }

    await unverifyMemory(existing.mind_id, id);
    return reply.redirect(`/admin/panel/memories/${encodeURIComponent(id)}`, 303);
  });

  // =======================================================================
  // POST /admin/panel/memories/:id/delete — Delete a memory
  // =======================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/memories/:id/delete', async (req, reply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const { id } = req.params;

    const existing = await getMemoryById(id);
    if (!existing) {
      return reply.code(404).type('text/html').send(
        await adminShell('Not Found', '<div class="card err">Memory not found.</div><p><a class="btn" href="/admin/panel/memories">Back</a></p>', req)
      );
    }

    await deleteMemory(existing.mind_id, id);
    return reply.redirect('/admin/panel/memories', 303);
  });

  // =======================================================================
  // POST /admin/panel/memories/bulk-delete — Bulk delete memories
  // =======================================================================
  app.post('/admin/panel/memories/bulk-delete', async (req: FastifyRequest, reply: FastifyReply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const body = req.body as any;

    // Two modes: explicit IDs, or filter criteria
    if (Array.isArray(body.memoryIds) && body.memoryIds.length > 0) {
      // Delete by explicit IDs
      let deleted = 0;
      for (const mid of body.memoryIds as string[]) {
        const existing = await getMemoryById(mid);
        if (existing) {
          const ok = await deleteMemory(existing.mind_id, mid);
          if (ok) deleted++;
        }
      }
      return reply.type('text/html').send(
        await adminShell('Bulk Delete', `
          <div class="card ok">Deleted ${deleted} memor${deleted === 1 ? 'y' : 'ies'}.</div>
          <p><a class="btn" href="/admin/panel/memories">← Back to Memories</a></p>
        `, req)
      );
    }

    // Filter-based bulk delete
    const mindId = String(body.mind_id || '').trim();
    const category = String(body.category || '').trim() || undefined;
    const olderThanRaw = String(body.older_than || '').trim();
    const olderThan = olderThanRaw ? toInt(olderThanRaw, 0) : undefined;

    if (!mindId) {
      return reply.type('text/html').send(
        await adminShell('Error', `${flashMessage('err', 'Either memoryIds[] or mind_id is required for bulk delete.')}<p><a class="btn" href="/admin/panel/memories">Back</a></p>`, req)
      );
    }

    const deleted = await bulkDeleteMemoriesByFilter({ mindId, category, olderThan });

    return reply.type('text/html').send(
      await adminShell('Bulk Delete', `
        <div class="card ok">Bulk delete completed. ${deleted} memor${deleted === 1 ? 'y' : 'ies'} removed.</div>
        <p><a class="btn" href="/admin/panel/memories">← Back to Memories</a></p>
      `, req)
    );
  });

  // =======================================================================
  // POST /admin/panel/memories/bulk-verify — Bulk verify (AJAX, JSON body)
  // =======================================================================
  app.post('/admin/panel/memories/bulk-verify', async (req: FastifyRequest, reply: FastifyReply) => {
    const adminOk = await requireAdmin(req, reply);
    if (!adminOk) return;

    const body = req.body as any;
    const ids: string[] = Array.isArray(body?.memoryIds) ? body.memoryIds : [];
    const userId = (req as any).userId as string;

    if (ids.length === 0) {
      return reply.code(400).send({ error: 'missing_memory_ids', message: 'No memory IDs provided.' });
    }

    let verified = 0;
    for (const mid of ids) {
      const existing = await getMemoryById(mid);
      if (existing && !existing.verified_at) {
        await verifyMemory(existing.mind_id, mid, userId);
        verified++;
      }
    }

    return reply.send({ verified });
  });
}
