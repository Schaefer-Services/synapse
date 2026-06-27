/**
 * Admin Minds Management Panel
 *
 * All routes for CRUD operations on minds from the admin perspective.
 * Auth is delegated to shared helpers (requireAdmin, adminShell) so every
 * handler is guaranteed to run only for authenticated admin users.
 *
 * Routes:
 *   GET  /admin/panel/minds                  — list all minds (filterable)
 *   GET  /admin/panel/minds/:id              — mind detail + paginated memories
 *   POST /admin/panel/minds/:id/update       — edit name / description
 *   POST /admin/panel/minds/:id/regenerate-key — new mind_key
 *   POST /admin/panel/minds/:id/delete       — delete mind (confirm=name)
 *   GET  /admin/panel/minds/:id/export       — download mind as JSON
 *   POST /admin/panel/minds/import           — import mind from JSON
 */
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { randomUUID } from 'node:crypto';
import {
  pool,
  listMemories,
  getStats,
  exportMind,
  importMind,
  importIntoMind,
  getUserById,
  listMindsForUser,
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
// DB helpers — thin wrappers for operations that don't have a dedicated
// export in db/index.js yet.  These use the shared `pool` directly so they
// stay consistent with the existing query patterns in admin-routes.ts.
// ---------------------------------------------------------------------------

/** Return all minds across all users, joined with owner info + memory count. */
async function listAllMinds(): Promise<any[]> {
  const { rows } = await pool.query(`
    SELECT m.id, m.user_id, m.name, m.description, m.mind_key, m.created_at, m.last_access,
      u.email AS user_email, u.display_name AS user_display_name,
      (SELECT COUNT(*) FROM memories WHERE mind_id = m.id) AS memory_count
    FROM minds m
    JOIN users u ON m.user_id = u.id
    ORDER BY m.created_at DESC
  `);
  return rows as any[];
}

/** Return a single mind row (no memories). */
async function getMindById(id: string): Promise<any | undefined> {
  const { rows } = await pool.query(
    'SELECT id, user_id, name, description, mind_key, created_at, last_access FROM minds WHERE id = $1',
    [id],
  );
  return rows[0];
}

/** Admin delete — no ownership check, cascades to memories via FK or manual. */
async function deleteMindAdmin(id: string): Promise<boolean> {
  // Delete memories first (defensive — if FK has ON DELETE CASCADE this is a no-op,
  // but if it doesn't, we avoid orphan rows).
  await pool.query('DELETE FROM memories WHERE mind_id = $1', [id]);
  const result = await pool.query('DELETE FROM minds WHERE id = $1', [id]);
  return (result.rowCount ?? 0) > 0;
}

/** Rename a mind. */
async function updateMindName(id: string, name: string): Promise<void> {
  await pool.query('UPDATE minds SET name = $1 WHERE id = $2', [name, id]);
}

/** Update mind description. */
async function updateMindDescription(id: string, desc: string | null): Promise<void> {
  await pool.query('UPDATE minds SET description = $1 WHERE id = $2', [desc, id]);
}

/** Generate a fresh mind_key (UUID-based). */
async function regenerateMindKey(id: string): Promise<string> {
  const newKey = randomUUID() + randomUUID().replace(/-/g, '');
  await pool.query('UPDATE minds SET mind_key = $1 WHERE id = $2', [newKey, id]);
  return newKey;
}

/** Count memories for a single mind. */
async function countMemories(mindId: string): Promise<number> {
  const { rows } = await pool.query('SELECT COUNT(*)::int AS count FROM memories WHERE mind_id = $1', [mindId]);
  return rows[0]?.count ?? 0;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const MEMORIES_PER_PAGE = 50;

/** Mask a mind key for display: show first 8 chars, then "…". */
function maskKey(key: string | null | undefined): string {
  if (!key) return '—';
  if (key.length <= 12) return key.slice(0, 4) + '…';
  return key.slice(0, 8) + '…' + key.slice(-4);
}

/** Build pagination HTML for the memory list. */
function paginationHtml(currentPage: number, totalPages: number, basePath: string): string {
  if (totalPages <= 1) return '';
  const pages: string[] = [];
  for (let p = 1; p <= totalPages; p++) {
    if (p === currentPage) {
      pages.push(`<strong style="margin:0 4px">${p}</strong>`);
    } else {
      pages.push(`<a href="${basePath}?page=${p}" style="margin:0 4px;min-height:44px;min-width:44px;display:inline-flex;align-items:center;justify-content:center;padding:4px 12px">${p}</a>`);
    }
  }
  const prev = currentPage > 1
    ? `<a href="${basePath}?page=${currentPage - 1}" class="btn secondary" style="margin-inline-end:8px">← Prev</a>`
    : '';
  const next = currentPage < totalPages
    ? `<a href="${basePath}?page=${currentPage + 1}" class="btn secondary" style="margin-inline-start:8px">Next →</a>`
    : '';
  return `<div style="display:flex;align-items:center;gap:4px;margin:12px 0">${prev}${pages.join('')}${next}</div>`;
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export default async function adminMindsRoutes(app: FastifyInstance) {

  // ===================================================================
  // GET /admin/panel/minds — All minds list
  // ===================================================================
  app.get('/admin/panel/minds', async (req: FastifyRequest, reply: FastifyReply) => {
    if (!(await requireAdmin(req, reply))) return;

    const query = req.query as Record<string, string | undefined>;
    const filterUserId = query.user_id;
    const searchName = query.search?.trim();

    let minds: any[];

    if (filterUserId) {
      // Filter by owner
      minds = await listMindsForUser(filterUserId);
      const owner = await getUserById(filterUserId);
      minds = minds.map((m: any) => ({
        ...m,
        user_email: owner?.email,
        user_display_name: owner?.display_name,
      }));
    } else {
      minds = await listAllMinds();
    }

    // Client-side search filter by name
    if (searchName) {
      const lowerSearch = searchName.toLowerCase();
      minds = minds.filter((m: any) =>
        String(m.name || '').toLowerCase().includes(lowerSearch),
      );
    }

    // ---- Filter bar ----
    const filterNotice = filterUserId
      ? `<div class="card warn">Filtering by owner: <code>${escapeHtml(filterUserId)}</code> · <a href="/admin/panel/minds">Show all</a></div>`
      : '';

    // ---- Table rows ----
    const rowsHtml = minds.length === 0
      ? '<tr><td colspan="7" style="text-align:center;padding:20px" class="muted">No minds found.</td></tr>'
      : minds.map((m: any) => {
          const owner = escapeHtml(m.user_email || m.user_id || '');
          const ownerDisplay = m.user_display_name
            ? `<br><span class="muted" style="font-size:0.85em">${escapeHtml(m.user_display_name)}</span>`
            : '';
          const desc = m.description
            ? `<br><span class="muted" style="font-size:0.85em">${escapeHtml(truncate(m.description, 80))}</span>`
            : '';
          return `
            <tr>
              <td><strong>${escapeHtml(m.name)}</strong>${desc}</td>
              <td>${owner}${ownerDisplay}</td>
              <td>${escapeHtml(truncate(m.description || '', 60) || '—')}</td>
              <td style="text-align:center"><a href="/admin/panel/minds/${encodeURIComponent(m.id)}">${m.memory_count ?? 0}</a></td>
              <td class="muted">${formatDate(m.last_access)}</td>
              <td class="muted">${formatDate(m.created_at)}</td>
              <td style="white-space:nowrap">
                <a class="btn secondary" href="/admin/panel/minds/${encodeURIComponent(m.id)}">View</a>
                <a class="btn secondary" href="/admin/panel/minds/${encodeURIComponent(m.id)}#edit">Edit</a>
                <a class="btn secondary" href="/admin/panel/minds/${encodeURIComponent(m.id)}/export">Export</a>
                <form method="POST" action="/admin/panel/minds/${encodeURIComponent(m.id)}/delete" style="display:inline" data-name="${escapeHtml(m.name)}" onsubmit="return confirm('PERMANENTLY DELETE mind \\'' + this.dataset.name + '\\' and ALL its memories?')"><button type="submit" class="danger" style="font-size:0.85em">Delete</button></form>
                ${m.user_id ? `<a class="btn secondary" href="/admin/panel/impersonate/${encodeURIComponent(m.user_id)}" title="Impersonate owner">🕵️</a>` : ''}
              </td>
            </tr>`;
        }).join('');

    // ---- Flash message ----
    const mindQuery = req.query as Record<string, string | undefined>;
    const mindFlashType = mindQuery.flash_type as 'ok' | 'err' | 'warn' | undefined;
    const mindFlashText = mindQuery.flash_text;
    const flash = (mindFlashType && mindFlashText) ? flashMessage(mindFlashType, mindFlashText) : '';

    const body = `
      <h1>🧠 Minds Management</h1>
      ${flash}
      ${filterNotice}
      <div class="card" style="margin-bottom:16px">
        <form method="GET" action="/admin/panel/minds" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <label for="mind-search" style="font-weight:600">Search:</label>
          <input type="text" id="mind-search" name="search" value="${escapeHtml(searchName || '')}" placeholder="Filter by mind name…" style="flex:1;min-width:180px">
          ${filterUserId ? `<input type="hidden" name="user_id" value="${escapeHtml(filterUserId)}">` : ''}
          <button type="submit" class="btn secondary">Search</button>
          ${searchName ? `<a class="btn secondary" href="/admin/panel/minds${filterUserId ? `?user_id=${encodeURIComponent(filterUserId)}` : ''}">Clear</a>` : ''}
        </form>
      </div>
      <p class="muted">${minds.length} mind${minds.length === 1 ? '' : 's'}${filterUserId ? ' for this owner' : ' across all users'}</p>
<div class="table-wrap">
      <table>
        <tr><th>Name</th><th>Owner</th><th>Description</th><th>Memories</th><th>Last Access</th><th>Created</th><th>Actions</th></tr>
        ${rowsHtml}
      </table>
</div>
      <h2 style="margin-top:24px">📥 Import Mind (JSON)</h2>
      <div class="card">
        <form method="POST" action="/admin/panel/minds/import" style="max-width:800px">
          <p><label for="admin-import-json">Paste exported mind JSON</label>
          <textarea id="admin-import-json" name="json" rows="10" placeholder='{"name":"...","description":"...","memories":[...]}' required style="font-family:monospace;font-size:0.9em"></textarea></p>
          <div style="display:flex;gap:12px;flex-wrap:wrap">
            <p style="flex:1"><label for="admin-import-owner">Owner user ID</label>
            <input id="admin-import-owner" type="text" name="user_id" required placeholder="UUID of target user"></p>
            <p style="flex:1"><label for="admin-import-mind-id">Import into existing mind ID <span class="muted">(optional — leave blank to create new)</span></label>
            <input id="admin-import-mind-id" type="text" name="mind_id" placeholder="Existing mind UUID"></p>
          </div>
          <button type="submit">📥 Import</button>
        </form>
      </div>
      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel">← Back to Admin Panel</a></p>
    `;

    return reply.type('text/html').send(await adminShell('Minds Management', body, req));
  });

  // ===================================================================
  // GET /admin/panel/minds/:id — Mind detail
  // ===================================================================
  app.get<{ Params: { id: string } }>('/admin/panel/minds/:id', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;

    const mindId = req.params.id;
    const query = req.query as Record<string, string | undefined>;
    const page = Math.max(1, parseInt(query.page || '1', 10) || 1);

    const mind = await getMindById(mindId);
    if (!mind) {
      return reply.code(404).type('text/html').send(
        await adminShell('Not Found', '<div class="card err">Mind not found.</div><p><a class="btn" href="/admin/panel/minds">Back</a></p>', req),
      );
    }

    const owner = await getUserById(mind.user_id);
    const memCount = await countMemories(mindId);
    const totalPages = Math.max(1, Math.ceil(memCount / MEMORIES_PER_PAGE));
    const offset = (page - 1) * MEMORIES_PER_PAGE;

    // Paginated memories
    const memories = await listMemories(mindId, {
      limit: MEMORIES_PER_PAGE,
      offset,
    });

    // E2-iter2 H1: Use getStats() directly instead of getMindDetails()
    // which loads up to 100K memories just to extract .stats.
    const stats = await getStats(mindId);

    const memoriesHtml = memories.length === 0
      ? '<p class="muted">No memories in this mind.</p>'
      : memories.map((m: any) => `
          <div class="card" style="margin-bottom:6px">
            <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;margin-bottom:4px">
              <span class="badge cat">${escapeHtml(m.category)}</span>
              <span class="badge ${escapeHtml(m.priority)}">${escapeHtml(m.priority)}</span>
              ${m.key ? `<code style="font-size:0.8em">${escapeHtml(m.key)}</code>` : ''}
              <span class="badge cat">${escapeHtml(m.source || 'agent')}</span>
              ${m.verified_at ? '<span class="badge" style="background:#1a3a26;color:var(--acc2)">✓ verified</span>' : ''}
              <span class="muted" style="font-size:0.75em;margin-inline-start:auto">${formatDate(m.created_at)}</span>
            </div>
            <pre style="margin:4px 0;font-size:0.9em;white-space:pre-wrap">${escapeHtml(m.content)}</pre>
            ${m.tags && m.tags.length > 0 ? `<div>${(m.tags as string[]).map((t: string) => `<span class="tag">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
          </div>
        `).join('');

    const pagination = paginationHtml(page, totalPages, `/admin/panel/minds/${encodeURIComponent(mindId)}`);

    // Flash
    const detailQuery = req.query as Record<string, string | undefined>;
    const detailFlashType = detailQuery.flash_type as 'ok' | 'err' | 'warn' | undefined;
    const detailFlashText = detailQuery.flash_text;
    const flash = (detailFlashType && detailFlashText) ? flashMessage(detailFlashType, detailFlashText) : '';

    const body = `
      <h1>🧠 ${escapeHtml(mind.name)}</h1>
      ${flash}

      <div class="card" style="margin-bottom:16px">
<div class="table-wrap">
        <table>
          <tr><th style="width:140px">Mind ID</th><td><code>${escapeHtml(mind.id)}</code></td></tr>
          <tr><th>Mind Key</th><td><code>${maskKey(mind.mind_key)}</code> <span class="muted" style="font-size:0.8em">(masked — <button type="button" class="btn secondary" style="font-size:0.8em;padding:0 12px;min-height:44px;min-width:44px;display:inline-flex;align-items:center" onclick="fetch('/admin/panel/minds/${encodeURIComponent(mind.id)}/reveal-key').then(r=>r.json()).then(d=>{navigator.clipboard.writeText(d.mind_key);this.textContent='Copied!';setTimeout(()=>this.textContent='copy',1500)}).catch(()=>{this.textContent='Error';setTimeout(()=>this.textContent='copy',1500)})">copy</button>)</span></td></tr>
          <tr><th>Owner</th><td>${escapeHtml(owner?.email || mind.user_id)}${owner?.display_name ? ` (${escapeHtml(owner.display_name)})` : ''}${owner ? ` <a class="btn secondary" href="/admin/panel/impersonate/${encodeURIComponent(owner.id)}" style="font-size:0.8em;margin-inline-start:8px">🕵️ Impersonate</a>` : ''}</td></tr>
          <tr><th>Description</th><td>${escapeHtml(mind.description || '—')}</td></tr>
          <tr><th>Created</th><td>${formatDate(mind.created_at)}</td></tr>
          <tr><th>Last Access</th><td>${mind.last_access ? formatDate(mind.last_access) : 'never'}</td></tr>
          <tr><th>Memories</th><td><strong>${memCount}</strong>${stats ? ` · ${stats.verified || 0} verified ✓ · ${stats.unverified || 0} pending` : ''}</td></tr>
        </table>
</div>
      </div>

      <h2>Actions</h2>
      <div class="card" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px">
        <a class="btn secondary" href="/admin/panel/minds/${encodeURIComponent(mind.id)}/export">📥 Export as JSON</a>
        <form method="POST" action="/admin/panel/minds/${encodeURIComponent(mind.id)}/regenerate-key" style="display:inline" onsubmit="return confirm('Regenerate the mind key? The old key will stop working immediately.')"><button type="submit" class="btn secondary">🔑 Regenerate Key</button></form>
        <a class="btn secondary" href="/user/memories?mind=${encodeURIComponent(mind.id)}">🔍 Browse as User</a>
      </div>

      <h2 id="edit">✏️ Edit Mind</h2>
      <div class="card" style="margin-bottom:16px">
        <form method="POST" action="/admin/panel/minds/${encodeURIComponent(mind.id)}/update" style="max-width:600px">
          <p><label for="edit-name">Name</label><input type="text" id="edit-name" name="name" value="${escapeHtml(mind.name)}" required></p>
          <p><label for="edit-desc">Description</label><textarea id="edit-desc" name="description" rows="3">${escapeHtml(mind.description || '')}</textarea></p>
          <button type="submit">Save Changes</button>
        </form>
      </div>

      <h2>📥 Import Into This Mind</h2>
      <div class="card" style="margin-bottom:16px">
        <form method="POST" action="/admin/panel/minds/${encodeURIComponent(mind.id)}/import" style="max-width:800px">
          <p><label for="detail-import-json">Paste memories JSON array</label>
          <textarea id="detail-import-json" name="json" rows="6" placeholder='[{"category":"fact","content":"...","priority":"normal"}]' required style="font-family:monospace;font-size:0.9em"></textarea></p>
          <button type="submit">📥 Add Memories</button>
        </form>
      </div>

      <h2>🗑️ Danger Zone</h2>
      <div class="card" style="border-color:var(--err)">
        <form method="POST" action="/admin/panel/minds/${encodeURIComponent(mind.id)}/delete" onsubmit="const n=prompt('Type the mind name to confirm deletion:');if(n!==this.dataset.name){alert('Name did not match. Deletion cancelled.');return false}this.querySelector('[name=confirm]').value=n;return true" data-name="${escapeHtml(mind.name)}">
          <input type="hidden" name="confirm" value="">
          <p><strong>Permanently delete this mind and all <code>${memCount}</code> memories.</strong> This cannot be undone.</p>
          <button type="submit" class="danger">Delete Mind</button>
        </form>
      </div>

      <h2 style="margin-top:24px">Memories (${memCount})</h2>
      ${pagination}
      ${memoriesHtml}
      ${pagination}

      <p style="margin-top:16px"><a class="btn secondary" href="/admin/panel/minds">← Back to All Minds</a></p>
    `;

    return reply.type('text/html').send(await adminShell(`Mind: ${mind.name}`, body, req));
  });

  // ===================================================================
  // POST /admin/panel/minds/:id/update — Edit name / description
  // ===================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/minds/:id/update', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;

    const mindId = req.params.id;
    const body = req.body as Record<string, string | undefined>;
    const name = String(body?.name || '').trim();
    const description = body?.description !== undefined ? String(body.description).trim() : undefined;

    if (!name) {
      return reply.type('text/html').send(
        await adminShell('Error', '<div class="card err">Mind name cannot be empty.</div><p><a class="btn" href="/admin/panel/minds/' + encodeURIComponent(mindId) + '">Back</a></p>', req),
      );
    }

    const mind = await getMindById(mindId);
    if (!mind) {
      return reply.code(404).type('text/html').send(
        await adminShell('Not Found', '<div class="card err">Mind not found.</div><p><a class="btn" href="/admin/panel/minds">Back</a></p>', req),
      );
    }

    await updateMindName(mindId, name);
    if (description !== undefined) {
      await updateMindDescription(mindId, description || null);
    }

    // Redirect back to detail with flash
    reply.header('Set-Cookie', [
      `admin_flash=${encodeURIComponent('✅ Mind updated successfully.')}; Path=/admin/panel; Max-Age=10; SameSite=Lax`,
    ]);
    return reply.redirect(`/admin/panel/minds/${encodeURIComponent(mindId)}`, 303);
  });

  // ===================================================================
  // GET /admin/panel/minds/:id/reveal-key — Return full mind key (D2-4)
  // ===================================================================
  // Returns the full mind key as JSON so the admin copy button can
  // fetch it on demand, rather than embedding it in the HTML/DOM.
  app.get<{ Params: { id: string } }>('/admin/panel/minds/:id/reveal-key', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;
    const mind = await getMindById(req.params.id);
    if (!mind) return reply.code(404).send({ error: 'not_found' });
    return { mind_key: mind.mind_key };
  });

  // ===================================================================
  // POST /admin/panel/minds/:id/regenerate-key — New mind key
  // ===================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/minds/:id/regenerate-key', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;

    const mindId = req.params.id;
    const mind = await getMindById(mindId);
    if (!mind) {
      return reply.code(404).type('text/html').send(
        await adminShell('Not Found', '<div class="card err">Mind not found.</div><p><a class="btn" href="/admin/panel/minds">Back</a></p>', req),
      );
    }

    const newKey = await regenerateMindKey(mindId);

    reply.header('Set-Cookie', [
      `admin_flash=${encodeURIComponent('🔑 Mind key regenerated. The old key is no longer valid.')}; Path=/admin/panel; Max-Age=10; SameSite=Lax`,
    ]);
    return reply.redirect(`/admin/panel/minds/${encodeURIComponent(mindId)}`, 303);
  });

  // ===================================================================
  // POST /admin/panel/minds/:id/delete — Delete mind (confirm=name)
  // ===================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/minds/:id/delete', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;

    const mindId = req.params.id;
    const body = req.body as Record<string, string | undefined>;
    const confirmName = String(body?.confirm || '').trim();

    const mind = await getMindById(mindId);
    if (!mind) {
      return reply.code(404).type('text/html').send(
        await adminShell('Not Found', '<div class="card err">Mind not found — it may have already been deleted.</div><p><a class="btn" href="/admin/panel/minds">Back</a></p>', req),
      );
    }

    if (confirmName !== mind.name) {
      reply.header('Set-Cookie', [
        `admin_flash=${encodeURIComponent('❌ Confirmation name did not match. Mind was NOT deleted.')}; Path=/admin/panel; Max-Age=10; SameSite=Lax`,
      ]);
      return reply.redirect(`/admin/panel/minds/${encodeURIComponent(mindId)}`, 303);
    }

    const deleted = await deleteMindAdmin(mindId);
    if (!deleted) {
      reply.header('Set-Cookie', [
        `admin_flash=${encodeURIComponent('❌ Failed to delete mind — it may have been removed already.')}; Path=/admin/panel; Max-Age=10; SameSite=Lax`,
      ]);
      return reply.redirect('/admin/panel/minds', 303);
    }

    reply.header('Set-Cookie', [
      `admin_flash=${encodeURIComponent('🗑️ Mind "' + mind.name + '" deleted successfully.')}; Path=/admin/panel; Max-Age=10; SameSite=Lax`,
    ]);
    return reply.redirect('/admin/panel/minds', 303);
  });

  // ===================================================================
  // GET /admin/panel/minds/:id/export — Download mind as JSON
  // ===================================================================
  app.get<{ Params: { id: string } }>('/admin/panel/minds/:id/export', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;

    const mindId = req.params.id;
    const data = await exportMind(mindId);
    if (!data) {
      return reply.code(404).type('text/html').send(
        await adminShell('Not Found', '<div class="card err">Mind not found.</div><p><a class="btn" href="/admin/panel/minds">Back</a></p>', req),
      );
    }

    // Build an export envelope with metadata
    const envelope = {
      format: 'synapse-mind-export',
      version: 1,
      exported_at: new Date().toISOString(),
      mind: {
        id: data.mind.id,
        name: data.mind.name,
        description: data.mind.description,
        user_id: data.mind.user_id,
        created_at: data.mind.created_at,
        last_access: data.mind.last_access,
      },
      memories: data.memories,
    };

    const json = JSON.stringify(envelope, null, 2);
    const safeName = String(data.mind.name || 'mind').replace(/[^a-zA-Z0-9._-]/g, '_');

    reply.header('Content-Type', 'application/json; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="${safeName}-${Date.now()}.json"`);
    return reply.send(json);
  });

  // ===================================================================
  // POST /admin/panel/minds/import — Import mind from JSON
  // ===================================================================
  app.post('/admin/panel/minds/import', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;

    const body = req.body as Record<string, string | undefined>;
    const targetUserId = String(body?.user_id || '').trim();
    const targetMindId = String(body?.mind_id || '').trim();
    const rawJson = String(body?.json || '');

    if (!targetUserId) {
      return reply.type('text/html').send(
        await adminShell('Error', '<div class="card err">Missing target user_id.</div><p><a class="btn" href="/admin/panel/minds">Back</a></p>', req),
      );
    }

    if (!rawJson) {
      return reply.type('text/html').send(
        await adminShell('Error', '<div class="card err">No JSON provided.</div><p><a class="btn" href="/admin/panel/minds">Back</a></p>', req),
      );
    }

    // Size limit: 5 MB
    if (rawJson.length > 5 * 1024 * 1024) {
      return reply.type('text/html').send(
        await adminShell('Error', '<div class="card err">Import payload too large (max 5 MB). Split your export into smaller imports.</div><p><a class="btn" href="/admin/panel/minds">Back</a></p>', req),
      );
    }

    let parsed: any;
    try {
      parsed = JSON.parse(rawJson);
    } catch (e: any) {
      return reply.type('text/html').send(
        await adminShell('Error', `<div class="card err">Invalid JSON: ${escapeHtml(e.message)}</div><p><a class="btn" href="/admin/panel/minds">Back</a></p>`, req),
      );
    }

    // Accept both shapes:
    //   - raw: { name, description, memories: [...] }
    //   - envelope: { format: 'synapse-mind-export', mind: { name, description }, memories: [...] }
    const name = parsed.name || parsed.mind?.name || `Imported ${new Date().toISOString().slice(0, 10)}`;
    const description = parsed.description || parsed.mind?.description;
    const memories = Array.isArray(parsed.memories) ? parsed.memories : [];

    // If a target mind_id was provided, import INTO that existing mind
    if (targetMindId) {
      const existing = await getMindById(targetMindId);
      if (!existing) {
        return reply.type('text/html').send(
          await adminShell('Error', `<div class="card err">Target mind <code>${escapeHtml(targetMindId)}</code> not found.</div><p><a class="btn" href="/admin/panel/minds">Back</a></p>`, req),
        );
      }

      const result = await importIntoMind(targetMindId, memories);
      reply.header('Set-Cookie', [
        `admin_flash=${encodeURIComponent('✅ Imported ' + result.imported + ' new / ' + result.updated + ' updated memories into existing mind.')}; Path=/admin/panel; Max-Age=10; SameSite=Lax`,
      ]);
      return reply.redirect(`/admin/panel/minds/${encodeURIComponent(targetMindId)}`, 303);
    }

    // Otherwise, create a brand-new mind for the target user
    try {
      const result = await importMind(targetUserId, { name, description, memories });
      reply.header('Set-Cookie', [
        `admin_flash=${encodeURIComponent('✅ Mind imported successfully: ' + result.mind.name + ' (' + result.imported + ' memories)')}; Path=/admin/panel; Max-Age=10; SameSite=Lax`,
      ]);
      return reply.redirect(`/admin/panel/minds/${encodeURIComponent(result.mind.id)}`, 303);
    } catch (e: any) {
      return reply.type('text/html').send(
        await adminShell('Import Error', `<div class="card err">Failed to import mind: ${escapeHtml(e.message)}</div><p><a class="btn" href="/admin/panel/minds">Back</a></p>`, req),
      );
    }
  });

  // ===================================================================
  // POST /admin/panel/minds/:id/import — Import memories into existing mind
  // (kept for backward compatibility with the mind detail page form)
  // ===================================================================
  app.post<{ Params: { id: string } }>('/admin/panel/minds/:id/import', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;

    const mindId = req.params.id;
    const body = req.body as Record<string, string | undefined>;
    const rawJson = String(body?.json || '');

    if (rawJson.length > 5 * 1024 * 1024) {
      return reply.type('text/html').send(
        await adminShell('Error', '<div class="card err">Import payload too large (max 5 MB).</div><p><a class="btn" href="/admin/panel/minds/' + encodeURIComponent(mindId) + '">Back</a></p>', req),
      );
    }

    let parsed: any;
    try {
      parsed = JSON.parse(rawJson);
    } catch (e: any) {
      return reply.type('text/html').send(
        await adminShell('Error', `<div class="card err">Invalid JSON: ${escapeHtml(e.message)}</div><p><a class="btn" href="/admin/panel/minds/${encodeURIComponent(mindId)}">Back</a></p>`, req),
      );
    }

    const memories = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.memories) ? parsed.memories : []);
    const result = await importIntoMind(mindId, memories);

    reply.header('Set-Cookie', [
      `admin_flash=${encodeURIComponent('✅ ' + result.imported + ' new / ' + result.updated + ' updated memories imported.')}; Path=/admin/panel; Max-Age=10; SameSite=Lax`,
    ]);
    return reply.redirect(`/admin/panel/minds/${encodeURIComponent(mindId)}`, 303);
  });

}
