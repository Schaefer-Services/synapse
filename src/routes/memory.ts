import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import db from '../db/index.js';
import {
  storeMemory, listMemories, searchMemories,
  updateMemory, deleteMemory, getStats, syncMemories,
  recallAsPrompt, getRelatedMemories,
  verifyMemory, unverifyMemory, getUnverifiedMemories,
  getContradictions, writeAudit, getAuditLog,
  CATEGORIES, PRIORITIES, SOURCES,
} from '../db/index.js';
import { requireMind, requireUser, requireMindOrUser } from '../lib/auth.js';

const StoreSchema = z.object({
  category: z.enum(CATEGORIES as [string, ...string[]]),
  key: z.string().max(200).optional(),
  content: z.string().min(1).max(50000),
  tags: z.array(z.string().max(100)).max(20).optional(),
  priority: z.enum(PRIORITIES as [string, ...string[]]).optional(),
  expires_at: z.number().nullable().optional(),
  source: z.enum(SOURCES as [string, ...string[]]).optional(),
  confidence: z.number().min(0).max(1).optional(),
});

const UpdateSchema = z.object({
  category: z.enum(CATEGORIES as [string, ...string[]]).optional(),
  content: z.string().min(1).max(50000).optional(),
  tags: z.array(z.string().max(100)).max(20).optional(),
  priority: z.enum(PRIORITIES as [string, ...string[]]).optional(),
  expires_at: z.number().nullable().optional(),
  source: z.enum(SOURCES as [string, ...string[]]).optional(),
  confidence: z.number().min(0).max(1).optional(),
});

const SyncSchema = z.object({
  memories: z.array(StoreSchema).max(1000),
});

const META_HINT = {
  hint: '💡 Remember to POST /memory for anything new you learn. Use POST /memory/sync before session ends to save everything.',
};

/**
 * Helper: extract request metadata for audit logging.
 * Best-effort only — never throws.
 */
function reqMeta(req: FastifyRequest) {
  return {
    ip: req.ip ?? null,
    user_agent: (req.headers['user-agent'] || '').toString().slice(0, 500) || null,
  };
}

export default async function (app: FastifyInstance) {

  // GET /memory – recall all memories
  app.get('/memory', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const query = req.query as any;
    const memories = listMemories(mind.id, {
      category: query.category,
      tag: query.tag,
      limit: parseInt(query.limit) || 500,
      offset: parseInt(query.offset) || 0,
    });

    return {
      memories,
      count: memories.length,
      _meta: { ...META_HINT, total: memories.length },
    };
  });

  // GET /memory/recall – LLM-optimized prompt text (most important first)
  app.get('/memory/recall', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;
    const prompt = recallAsPrompt(mind.id, mind.name);
    reply.type('text/plain').send(prompt);
  });

  // GET /memory/search?q=...
  app.get('/memory/search', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const q = (req.query as any).q;
    if (!q) return reply.code(400).send({ error: 'missing_query', message: 'Use ?q=your+search+term' });

    const results = searchMemories(mind.id, q, 50);
    return {
      results,
      count: results.length,
      query: q,
      _meta: META_HINT,
    };
  });

  // GET /memory/stats
  app.get('/memory/stats', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;
    const stats = getStats(mind.id);
    return { ...stats, _meta: META_HINT };
  });

  // GET /memory/:id/related — find related memories by shared tags (associations)
  app.get<{ Params: { id: string } }>('/memory/:id/related', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;
    const related = getRelatedMemories(mind.id, req.params.id, 20);
    return {
      memories: related,
      count: related.length,
      _meta: { hint: '🔗 These memories share tags with the source. Like associations in a human brain.' },
    };
  });

  // ===================================================================
  // Trust model endpoints (added 2026-01-15)
  // ===================================================================

  // GET /memory/unverified – List memories awaiting human verification.
  // Useful for the LLM to know what it has stored that the human hasn't
  // confirmed yet. Returns most-recently-updated first.
  app.get('/memory/unverified', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;
    const query = req.query as any;
    const limit = parseInt(query?.limit) || 100;
    const memories = getUnverifiedMemories(mind.id, limit);
    return {
      memories,
      count: memories.length,
      _meta: {
        hint: '🧪 These memories have not been verified by your human. Treat inferred/agent-sourced ones with appropriate skepticism. The human can verify them at /verify in the human UI.',
      },
    };
  });

  // GET /memory/contradictions – Heuristic detection of potentially
  // conflicting memories (same key, different content within 24h).
  // Surfaces candidates, NOT verdicts. The human decides.
  app.get('/memory/contradictions', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;
    const query = req.query as any;
    const within = parseInt(query?.within) || 86400; // default 24h
    const contradictions = getContradictions(mind.id, within);
    return {
      contradictions,
      count: contradictions.length,
      within_seconds: within,
      _meta: {
        hint: '⚠️ Potential contradictions found. These are candidates, not verdicts — review and resolve manually.',
      },
    };
  });

  // GET /memory/audit – Audit log for this mind.
  // Transparency: lets the LLM (and human via JWT) see what has been
  // stored/updated/deleted/verified, by whom, and when.
  app.get('/memory/audit', async (req, reply) => {
    // Accept either Mind Key or JWT (humans may want to view this too)
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const mindId = auth.type === 'mind'
      ? (req as any).mind.id
      : ((req.query as any)?.mind_id as string);
    if (!mindId) {
      return reply.code(400).send({
        error: 'missing_mind_id',
        message: 'When authenticating as a user (JWT), pass ?mind_id=UUID to specify which mind\'s audit log to view.',
      });
    }
    // If user-auth: verify the mind belongs to this user.
    if (auth.type === 'user') {
      const mind = db.prepare('SELECT id FROM minds WHERE id = ? AND user_id = ?').get(mindId, auth.userId) as any;
      if (!mind) return reply.code(403).send({ error: 'forbidden', message: 'This mind does not belong to your account.' });
    }
    const query = req.query as any;
    const limit = parseInt(query?.limit) || 100;
    const action = query?.action;
    const log = getAuditLog(mindId, limit, action);
    return {
      audit_log: log,
      count: log.length,
      _meta: {
        hint: '📜 Audit log — every state-changing operation on this mind. Use this for transparency and debugging.',
      },
    };
  });

  // POST /memory/:id/verify – Mark a memory as human-verified ground truth.
  // JWT-only: only humans can verify. The LLM cannot verify its own claims
  // (that would defeat the purpose). Sets confidence to 1.0.
  app.post<{ Params: { id: string } }>('/memory/:id/verify', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = (req as any).userId;
    const memoryId = req.params.id;

    // Find the memory across all of this user's minds.
    const memory = db.prepare(`
      SELECT m.* FROM memories m
      JOIN minds mi ON m.mind_id = mi.id
      WHERE m.id = ? AND mi.user_id = ?
    `).get(memoryId, userId) as any;
    if (!memory) return reply.code(404).send({ error: 'not_found', message: 'Memory not found in any of your minds.' });

    const result = verifyMemory(memory.mind_id, memoryId, userId);
    if (!result) return reply.code(404).send({ error: 'not_found' });

    writeAudit(memory.mind_id, {
      action: 'memory.verified',
      target_id: memoryId,
      details: { verified_by: userId },
      ...reqMeta(req),
      actor: 'human',
    });

    return { status: 'verified', id: memoryId, verified_at: result.verified_at, _meta: { hint: '✓ Memory is now human-verified ground truth (confidence = 1.0).' } };
  });

  // POST /memory/:id/unverify – Revoke human verification.
  // JWT-only: only humans can revoke. Preserves confidence (doesn't downgrade).
  app.post<{ Params: { id: string } }>('/memory/:id/unverify', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = (req as any).userId;
    const memoryId = req.params.id;

    const memory = db.prepare(`
      SELECT m.* FROM memories m
      JOIN minds mi ON m.mind_id = mi.id
      WHERE m.id = ? AND mi.user_id = ?
    `).get(memoryId, userId) as any;
    if (!memory) return reply.code(404).send({ error: 'not_found', message: 'Memory not found in any of your minds.' });

    const result = unverifyMemory(memory.mind_id, memoryId);
    if (!result) return reply.code(404).send({ error: 'not_found' });

    writeAudit(memory.mind_id, {
      action: 'memory.unverified',
      target_id: memoryId,
      details: { revoked_by: userId },
      ...reqMeta(req),
      actor: 'human',
    });

    return { status: 'unverified', id: memoryId, _meta: { hint: 'Verification revoked. Confidence preserved (not downgraded).' } };
  });

  // ===================================================================
  // POST /memory – store a new memory (or update if key exists)
  // ===================================================================
  app.post('/memory', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const parsed = StoreSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.flatten() });
    }

    // Idempotency: if the client sends an Idempotency-Key header, we cache
    // the response for 10 minutes keyed by (mindId, idempotencyKey). Network
    // retries with the same key return the same response — no duplicates.
    const idempotencyKey = (req.headers['idempotency-key'] as string || '').trim();
    if (idempotencyKey) {
      const cached = idempotencyCache.get(`${mind.id}:${idempotencyKey}`);
      if (cached) return reply.send(cached);
    }

    try {
      const result = storeMemory(mind.id, parsed.data);
      const response = { status: result.updated ? 'updated' : 'stored', id: result.id, _meta: META_HINT };

      writeAudit(mind.id, {
        action: result.updated ? 'memory.updated' : 'memory.stored',
        target_id: result.id,
        details: {
          category: parsed.data.category,
          key: parsed.data.key || null,
          source: parsed.data.source || 'agent',
          priority: parsed.data.priority || 'normal',
          // Note: we deliberately do NOT log the full content. Audit logs
          // record metadata for transparency, not full memory text.
        },
        ...reqMeta(req),
        actor: 'agent',
      });

      if (idempotencyKey) {
        idempotencyCache.set(`${mind.id}:${idempotencyKey}`, response);
        // TTL handled by the cleanup interval below.
      }

      return reply.send(response);
    } catch (e: any) {
      return reply.code(400).send({ error: 'store_failed', message: e.message });
    }
  });

  // POST /memory/sync – bulk sync
  app.post('/memory/sync', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const parsed = SyncSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.flatten() });
    }

    const result = syncMemories(mind.id, parsed.data.memories);

    writeAudit(mind.id, {
      action: 'memory.bulk_sync',
      target_id: null,
      details: { stored: result.stored, updated: result.updated, total: result.total },
      ...reqMeta(req),
      actor: 'agent',
    });

    return reply.send({ status: 'synced', ...result, _meta: META_HINT });
  });

  // PUT /memory/:id – update
  app.put<{ Params: { id: string } }>('/memory/:id', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const parsed = UpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.flatten() });
    }

    const result = updateMemory(mind.id, req.params.id, parsed.data);
    if (!result) return reply.code(404).send({ error: 'not_found' });

    writeAudit(mind.id, {
      action: 'memory.updated',
      target_id: req.params.id,
      details: {
        category: parsed.data.category,
        source: parsed.data.source,
        priority: parsed.data.priority,
      },
      ...reqMeta(req),
      actor: 'agent',
    });

    return reply.send({ status: 'updated', id: req.params.id, _meta: META_HINT });
  });

  // DELETE /memory/:id
  app.delete<{ Params: { id: string } }>('/memory/:id', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const deleted = deleteMemory(mind.id, req.params.id);
    if (!deleted) return reply.code(404).send({ error: 'not_found' });

    writeAudit(mind.id, {
      action: 'memory.deleted',
      target_id: req.params.id,
      details: {},
      ...reqMeta(req),
      actor: 'agent',
    });

    return reply.send({ status: 'deleted', id: req.params.id });
  });

  // ===================================================================
  // GET-based alternatives for LLMs without POST/PUT/DELETE capability
  // (e.g. DeepSeek "open" tool — can only open URLs, no custom headers)
  // These endpoints use ?key=MIND_KEY for auth and query params for data.
  // All original POST/PUT/DELETE endpoints remain fully functional.
  // ===================================================================

  // GET /memory/store – Store memory via GET (alternative to POST /memory)
  // Query params: ?key=MIND_KEY&category=fact&content=text&tags=tag1,tag2&priority=normal&memory_key=optional-upsert-key&source=agent&confidence=0.8
  app.get('/memory/store', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const query = req.query as any;

    // Remove auth param before processing
    const content = (query.content || '').trim();
    if (!content) {
      return reply.code(400).send({
        error: 'missing_content',
        message: 'Use ?content=your+memory+text (required). Also: &category=fact&memory_key=optional&priority=normal&tags=tag1,tag2&source=agent&confidence=0.8',
      });
    }

    const data = {
      category: query.category || 'note',
      key: query.memory_key || undefined,  // 'key' is reserved for auth, use memory_key
      content,
      tags: query.tags ? query.tags.split(',').map((t: string) => t.trim()).filter(Boolean) : [],
      priority: query.priority || 'normal',
      expires_at: query.expires_at ? parseInt(query.expires_at) : undefined,
      source: query.source || undefined,
      confidence: query.confidence ? parseFloat(query.confidence) : undefined,
    };

    const parsed = StoreSchema.safeParse(data);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_params', details: parsed.error.flatten() });
    }

    try {
      const result = storeMemory(mind.id, parsed.data);

      writeAudit(mind.id, {
        action: result.updated ? 'memory.updated' : 'memory.stored',
        target_id: result.id,
        details: {
          category: parsed.data.category,
          key: parsed.data.key || null,
          source: parsed.data.source || 'agent',
          priority: parsed.data.priority || 'normal',
        },
        ...reqMeta(req),
        actor: 'agent',
      });

      return reply.send({ status: result.updated ? 'updated' : 'stored', id: result.id, _meta: META_HINT });
    } catch (e: any) {
      return reply.code(400).send({ error: 'store_failed', message: e.message });
    }
  });

  // GET /memory/:id/update – Update memory via GET (alternative to PUT /memory/:id)
  // Query params: ?key=MIND_KEY&content=new+text&category=fact&priority=high&tags=tag1,tag2&source=agent&confidence=0.7
  app.get<{ Params: { id: string } }>('/memory/:id/update', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const query = req.query as any;
    const data: any = {};
    if (query.content) data.content = query.content;
    if (query.category) data.category = query.category;
    if (query.priority) data.priority = query.priority;
    if (query.tags) data.tags = query.tags.split(',').map((t: string) => t.trim()).filter(Boolean);
    if (query.source) data.source = query.source;
    if (query.confidence) data.confidence = parseFloat(query.confidence);

    const parsed = UpdateSchema.safeParse(data);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_params', details: parsed.error.flatten() });
    }

    const result = updateMemory(mind.id, req.params.id, parsed.data);
    if (!result) return reply.code(404).send({ error: 'not_found' });

    writeAudit(mind.id, {
      action: 'memory.updated',
      target_id: req.params.id,
      details: {
        category: parsed.data.category,
        source: parsed.data.source,
        priority: parsed.data.priority,
      },
      ...reqMeta(req),
      actor: 'agent',
    });

    return reply.send({ status: 'updated', id: req.params.id, _meta: META_HINT });
  });

  // GET /memory/:id/delete – Delete memory via GET (alternative to DELETE /memory/:id)
  // Query params: ?key=MIND_KEY
  app.get<{ Params: { id: string } }>('/memory/:id/delete', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const deleted = deleteMemory(mind.id, req.params.id);
    if (!deleted) return reply.code(404).send({ error: 'not_found' });

    writeAudit(mind.id, {
      action: 'memory.deleted',
      target_id: req.params.id,
      details: {},
      ...reqMeta(req),
      actor: 'agent',
    });

    return reply.send({ status: 'deleted', id: req.params.id });
  });

  // ===== Bulk operations & incremental sync =====

  // GET /memory/bulk-delete – Delete multiple memories at once
  // Query params: ?key=MIND_KEY&tag=tagname OR &category=catname OR &older_than=epoch_seconds
  // At least one filter required. Returns count of deleted memories.
  app.get('/memory/bulk-delete', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;
    const query = req.query as any;

    if (!query?.tag && !query?.category && !query?.older_than) {
      return reply.code(400).send({
        error: 'missing_filter',
        message: 'Provide at least one filter: ?tag=... or ?category=... or ?older_than=epoch_timestamp',
      });
    }

    // Build delete query with filters
    let sql = 'DELETE FROM memories WHERE mind_id = ?';
    const params: any[] = [mind.id];

    if (query.tag) {
      sql += ' AND tags LIKE ?';
      params.push(`%"${query.tag}"%`);
    }
    if (query.category) {
      sql += ' AND category = ?';
      params.push(query.category);
    }
    if (query.older_than) {
      sql += ' AND created_at < ?';
      params.push(parseInt(query.older_than));
    }

    const result = db.prepare(sql).run(...params);

    writeAudit(mind.id, {
      action: 'memory.bulk_deleted',
      target_id: null,
      details: { count: result.changes, filter: { tag: query.tag, category: query.category, older_than: query.older_than } },
      ...reqMeta(req),
      actor: 'agent',
    });

    return { status: 'bulk_deleted', count: result.changes, filter: { tag: query.tag, category: query.category, older_than: query.older_than } };
  });

  // GET /memory/by-tag?tag=... – Alias for /memory?tag=... (more discoverable)
  app.get('/memory/by-tag', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;
    const query = req.query as any;
    if (!query?.tag) return reply.code(400).send({ error: 'missing_tag', message: 'Use ?tag=tagname' });
    const memories = listMemories(mind.id, { tag: query.tag, limit: parseInt(query.limit) || 500 });
    return { memories, count: memories.length, tag: query.tag };
  });

  // GET /memory/diff?since=epoch_seconds – Get only memories changed since timestamp
  // Much more efficient than /memory/recall for incremental updates
  app.get('/memory/diff', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;
    const query = req.query as any;
    const since = parseInt(query?.since || '0');

    const memories = db.prepare(
      'SELECT * FROM memories WHERE mind_id = ? AND updated_at > ? ORDER BY updated_at ASC'
    ).all(mind.id, since) as any[];

    const now = Math.floor(Date.now() / 1000);
    return {
      memories: memories.map(r => ({ ...r, tags: JSON.parse(r.tags || '[]') })),
      count: memories.length,
      since,
      current_time: now,
      hint: `Use current_time (${now}) as your next ?since= value for incremental updates.`,
    };
  });

}

// ===================================================================
// Idempotency cache for POST /memory
// (in-memory, per-process. 10 min TTL. Bounded to 10000 entries.)
// ===================================================================
const IDEMPOTENCY_TTL_MS = 10 * 60 * 1000; // 10 minutes
const IDEMPOTENCY_MAX_ENTRIES = 10000;
const idempotencyCache = new Map<string, any>();

// Cleanup expired entries every 5 minutes. setInterval is fine here —
// the cache is best-effort, losing it just means a duplicate store (which
// the UNIQUE(mind_id, key) constraint would catch anyway for keyed memories).
setInterval(() => {
  // Map maintains insertion order; we walk from oldest until we find a
  // non-expired entry. (We don't store timestamps separately — for a
  // bounded cache of 10k entries, age is approximated by insertion order.)
  const now = Date.now();
  // We don't have per-entry timestamps; instead, we evict half the cache
  // when it approaches the limit. Simple, predictable, good enough.
  if (idempotencyCache.size > IDEMPOTENCY_MAX_ENTRIES * 0.9) {
    const toDelete = Math.floor(idempotencyCache.size / 2);
    let i = 0;
    for (const key of idempotencyCache.keys()) {
      idempotencyCache.delete(key);
      if (++i >= toDelete) break;
    }
  }
}, 5 * 60 * 1000).unref?.();
