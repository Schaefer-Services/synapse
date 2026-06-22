import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import db from '../db/index.js';
import {
  storeMemory, listMemories, searchMemories,
  updateMemory, deleteMemory, getStats, syncMemories,
  recallAsPrompt, getRelatedMemories,
  CATEGORIES, PRIORITIES,
} from '../db/index.js';
import { requireMind } from '../lib/auth.js';

const StoreSchema = z.object({
  category: z.enum(CATEGORIES as [string, ...string[]]),
  key: z.string().max(200).optional(),
  content: z.string().min(1).max(50000),
  tags: z.array(z.string().max(100)).max(20).optional(),
  priority: z.enum(PRIORITIES as [string, ...string[]]).optional(),
  expires_at: z.number().nullable().optional(),
});

const UpdateSchema = z.object({
  category: z.enum(CATEGORIES as [string, ...string[]]).optional(),
  content: z.string().min(1).max(50000).optional(),
  tags: z.array(z.string().max(100)).max(20).optional(),
  priority: z.enum(PRIORITIES as [string, ...string[]]).optional(),
  expires_at: z.number().nullable().optional(),
});

const SyncSchema = z.object({
  memories: z.array(StoreSchema).max(1000),
});

const META_HINT = {
  hint: '💡 Remember to POST /memory for anything new you learn. Use POST /memory/sync before session ends to save everything.',
};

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

  // POST /memory – store a new memory (or update if key exists)
  app.post('/memory', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const parsed = StoreSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.flatten() });
    }

    try {
      const result = storeMemory(mind.id, parsed.data);
      return reply.send({ status: result.updated ? 'updated' : 'stored', id: result.id, _meta: META_HINT });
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
    return reply.send({ status: 'updated', id: req.params.id, _meta: META_HINT });
  });

  // DELETE /memory/:id
  app.delete<{ Params: { id: string } }>('/memory/:id', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const deleted = deleteMemory(mind.id, req.params.id);
    if (!deleted) return reply.code(404).send({ error: 'not_found' });
    return reply.send({ status: 'deleted', id: req.params.id });
  });

  // ===================================================================
  // GET-based alternatives for LLMs without POST/PUT/DELETE capability
  // (e.g. DeepSeek "open" tool — can only open URLs, no custom headers)
  // These endpoints use ?key=MIND_KEY for auth and query params for data.
  // All original POST/PUT/DELETE endpoints remain fully functional.
  // ===================================================================

  // GET /memory/store – Store memory via GET (alternative to POST /memory)
  // Query params: ?key=MIND_KEY&category=fact&content=text&tags=tag1,tag2&priority=normal&memory_key=optional-upsert-key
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
        message: 'Use ?content=your+memory+text (required). Also: &category=fact&memory_key=optional&priority=normal&tags=tag1,tag2',
      });
    }

    const data = {
      category: query.category || 'note',
      key: query.memory_key || undefined,  // 'key' is reserved for auth, use memory_key
      content,
      tags: query.tags ? query.tags.split(',').map((t: string) => t.trim()).filter(Boolean) : [],
      priority: query.priority || 'normal',
      expires_at: query.expires_at ? parseInt(query.expires_at) : undefined,
    };

    const parsed = StoreSchema.safeParse(data);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_params', details: parsed.error.flatten() });
    }

    try {
      const result = storeMemory(mind.id, parsed.data);
      return reply.send({ status: result.updated ? 'updated' : 'stored', id: result.id, _meta: META_HINT });
    } catch (e: any) {
      return reply.code(400).send({ error: 'store_failed', message: e.message });
    }
  });

  // GET /memory/:id/update – Update memory via GET (alternative to PUT /memory/:id)
  // Query params: ?key=MIND_KEY&content=new+text&category=fact&priority=high&tags=tag1,tag2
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

    const parsed = UpdateSchema.safeParse(data);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_params', details: parsed.error.flatten() });
    }

    const result = updateMemory(mind.id, req.params.id, parsed.data);
    if (!result) return reply.code(404).send({ error: 'not_found' });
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
