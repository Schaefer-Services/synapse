import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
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

}
