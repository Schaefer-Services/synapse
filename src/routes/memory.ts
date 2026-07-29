import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { pool } from '../db/index.js';
import {
  storeMemory, listMemories, searchMemories,
  updateMemory, deleteMemory, getStats, syncMemories,
  recallAsPrompt, recallAsQuery, generateLessonsLearned,
  generateReinstatementCues, getRelatedMemories,
  writeAudit, getAuditLog,
  storeEmbedding, deleteEmbedding, hasEmbedding, countEmbeddings,
  semanticSearch, getMindByKey,
  CATEGORIES, PRIORITIES, SOURCES, MAX_EXPORT_LIMIT,
} from '../db/index.js';
import { requireMind, requireUser, requireMindOrUser } from '../lib/auth.js';
import { generateEmbedding, generateEmbeddings } from '../lib/embeddings.js';

// === Shared embed-batch logic (used by both POST and GET endpoints) ===
async function handleEmbedBatch(mindId: string, limit: number) {
  const batchSize = 20;
  const cappedLimit = Math.min(Math.max(parseInt(String(limit), 10) || 100, 1), 1000);

  const { rows: memories } = await pool.query(
    `SELECT m.id, m.content FROM memories m
    LEFT JOIN memory_embeddings me ON m.id = me.memory_id
    WHERE m.mind_id = $1 AND me.memory_id IS NULL
    ORDER BY m.created_at ASC
    LIMIT $2`,
    [mindId, cappedLimit]
  );

  if (memories.length === 0) {
    return {
      status: 'already_embedded',
      embedded: 0,
      total_with_embeddings: await countEmbeddings(mindId),
      _meta: { hint: '✅ All memories already have embeddings. Nothing to do.' },
    };
  }

  let embeddedCount = 0;
  let failedCount = 0;

  for (let i = 0; i < memories.length; i += batchSize) {
    const batch = memories.slice(i, i + batchSize);
    const texts = batch.map((m: any) => m.content.slice(0, 2000));
    const embeddings = await generateEmbeddings(texts);

    // E3-8: Batch INSERT instead of sequential storeEmbedding() calls.
    // Collect valid embeddings, then insert in a single multi-row query.
    const toStore: Array<{ memoryId: string; buf: Buffer; model: string; dims: number }> = [];
    for (let j = 0; j < batch.length; j++) {
      const emb = embeddings[j];
      if (emb) {
        const buf = Buffer.from(emb.embedding.buffer, emb.embedding.byteOffset, emb.embedding.byteLength);
        toStore.push({ memoryId: batch[j].id, buf, model: emb.model, dims: emb.embedding.length });
        embeddedCount++;
      } else {
        failedCount++;
      }
    }
    if (toStore.length > 0) {
      try {
        const now = Math.floor(Date.now() / 1000);
        const valuesStr = toStore.map((_, idx) => `($${idx * 4 + 1}, $${idx * 4 + 2}, $${idx * 4 + 3}, $${idx * 4 + 4}, $${toStore.length * 4 + 1})`).join(', ');
        const params: any[] = [];
        for (const s of toStore) {
          params.push(s.memoryId, s.buf, s.model, s.dims);
        }
        params.push(now);
        await pool.query(
          `INSERT INTO memory_embeddings (memory_id, embedding, model, dims, created_at)
           VALUES ${valuesStr}
           ON CONFLICT(memory_id) DO UPDATE SET embedding = EXCLUDED.embedding, model = EXCLUDED.model, dims = EXCLUDED.dims, created_at = EXCLUDED.created_at`,
          params
        );
      } catch {
        // Fall back to individual inserts if batch fails
        for (const s of toStore) {
          try { await storeEmbedding(s.memoryId, new Float32Array(s.buf.buffer, s.buf.byteOffset, s.buf.byteLength / 4), s.model); }
          catch { failedCount++; embeddedCount--; }
        }
      }
    }
  }

  const totalWithEmbeddings = await countEmbeddings(mindId);
  return {
    status: 'batch_complete',
    embedded: embeddedCount,
    failed: failedCount,
    processed: memories.length,
    total_with_embeddings: totalWithEmbeddings,
    _meta: {
      hint: embeddedCount > 0
        ? `✅ Generated ${embeddedCount} embeddings${failedCount > 0 ? ` (${failedCount} failed)` : ''}. ${totalWithEmbeddings} total memories now have embeddings. Call again to process more.`
        : '⚠️ No embeddings generated — Ollama may be unavailable. Check server logs.',
    },
  };
}
import { notifyWebhooks } from './webhooks.js';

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
  // STREAMING FIX 2026-07-01: same as /memory/recall — large JSON responses
  // with ?key= auth can stall under nginx buffering. Disable compression
  // and tell nginx to stream directly.
  app.get('/memory', { compress: false }, async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;

    const query = req.query as any;
    try {
      const memories = await listMemories(mind.id, {
        category: query.category,
        tag: query.tag,
        limit: Math.min(Math.max(parseInt(query.limit) || 500, 1), 10000),
        offset: parseInt(query.offset) || 0,
      });

      reply.header('X-Accel-Buffering', 'no');
      return {
        memories,
        count: memories.length,
        _meta: { ...META_HINT, total: memories.length },
      };
    } catch (err: any) {
      req.log.error({ err: err.message, mindId: mind.id }, '/memory: DB query failed');
      return reply.code(503).send({
        error: 'db_unavailable',
        message: 'Database query failed. This is transient — retry in a few seconds.',
        retry_after_seconds: 2,
      });
    }
  });

  // GET /memory/recall – LLM-optimized prompt text (most important first)
  // STABILITY FIX 2026-07-01: wrapped in try/catch + returns 503 (not 500)
  // on DB errors. Previously a single "Connection terminated unexpectedly"
  // error would propagate as a 500 and confuse LLM clients into thinking
  // their Mind Key was wrong. Now: 503 + clear retry hint.
  //
  // TIMEOUT FIX 2026-07-07: Re-enabled gzip compression.
  // The previous `compress: false` (from 2026-07-01 streaming fix) caused
  // 870KB responses to transfer UNCOMPRESSED — 2-4s on fast connections,
  // 30s+ on slow ones (LLM APIs, mobile). Most LLM clients have a 30s
  // timeout and would see "empty page" instead of the response.
  // The original streaming issue (onSend hook + @fastify/compress race)
  // was resolved on 2026-06-29 when the onSend hook was made async.
  // gzip reduces the 870KB response to ~100KB (8-10x smaller), cutting
  // transfer time proportionally.
  //
  // Query params (optional):
  //   ?limit=N    — max memories to return (default 1000, max 1000)
  //   ?max_chars=N — max chars per memory (default 4000)
  // Useful for LLMs with small context windows that can't handle the full dump.
  app.get('/memory/recall', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;
    const query = req.query as any;
    const limit = Math.min(Math.max(parseInt(query?.limit) || 5000, 1), 10000);
    const maxChars = Math.min(Math.max(parseInt(query?.max_chars) || 4000, 100), 10000);
    try {
      const prompt = await recallAsPrompt(mind.id, mind.name, { limit, maxChars });
      reply.header('X-Accel-Buffering', 'no');
      reply.type('text/plain; charset=utf-8').send(prompt);
    } catch (err: any) {
      req.log.error({ err: err.message, mindId: mind.id, isDbError: !!err?.isDbError }, '/memory/recall: DB query failed');
      return reply.code(503).type('text/plain').send(
        `🧠 MEMORY RECALL TEMPORARILY UNAVAILABLE\n\n` +
        `The database connection was interrupted (likely under load or during a restart).\n` +
        `This is transient — please retry in 2-5 seconds.\n\n` +
        `Error: ${err?.message || 'unknown'}\n`
      );
    }
  });

  // GET /memory/recall/:mind_key – Same as /memory/recall but with the Mind Key
  // in the URL path instead of a query parameter or Authorization header.
  //
  // This endpoint exists specifically for LLM "open tool" integrations (like
  // DeepSeek's open_url tool) that can only open a URL via GET but cannot set
  // custom headers or append query parameters. With this route, the LLM can
  // simply open:
  //
  //   https://synapse.schaefer.zone/memory/recall/MIND_KEY
  //
  // and receive the full recall as plain text — no ?key= needed, no header
  // needed. The Mind Key is the URL path segment after /memory/recall/.
  //
  // Security: the Mind Key is treated as a secret. It is rate-limited the
  // same way as ?key= auth (60 req/min per IP). The key appears in the URL
  // path (and thus in access logs), but that's the same exposure as ?key=
  // query-param auth. For higher security, use the Authorization header
  // variant (GET /memory/recall with Bearer token).
  //
  // Registered BEFORE /memory/:id so that /memory/recall/KEY is not caught
  // by the :id param route. Fastify matches routes in registration order
  // for the same method, so this static path wins over the dynamic one.
  app.get<{ Params: { mind_key: string } }>('/memory/recall/:mind_key', async (req, reply) => {
    const mindKey = req.params.mind_key;
    if (!mindKey) {
      return reply.code(400).type('text/plain').send(
        'Error: Missing Mind Key in URL path. Usage: GET /memory/recall/YOUR_MIND_KEY\n'
      );
    }

    // Rate limit: same as ?key= query-param auth (60 req/min per IP)
    // We reuse the same qpRateLimit logic by calling requireMind with a
    // synthesized request that has the key as a query param.
    const ip = req.ip || 'unknown';
    const { checkQpRateLimitDetailed, attachRateLimitHeaders } = await import('../lib/auth.js');
    const rl = checkQpRateLimitDetailed(ip);
    req.rateLimitInfo = rl;
    if (!rl.allowed) {
      reply.header('X-RateLimit-Limit', String(rl.limit));
      reply.header('X-RateLimit-Remaining', '0');
      reply.header('X-RateLimit-Reset', String(Math.ceil(rl.resetAt / 1000)));
      reply.header('Retry-After', String(Math.ceil((rl.resetAt - Date.now()) / 1000)));
      return reply.code(429).type('text/plain').send(
        `🧠 RATE LIMITED\n\n` +
        `Too many requests (60/min limit). Retry after ${Math.ceil((rl.resetAt - Date.now()) / 1000)}s.\n`
      );
    }

    // Look up the mind by key
    const mind = await getMindByKey(mindKey);
    if (!mind) {
      return reply.code(401).type('text/plain').send(
        `🧠 INVALID MIND KEY\n\n` +
        `The Mind Key in the URL path was not found.\n` +
        `Check that you copied the full key (it's a long UUID-like string).\n`
      );
    }

    // Attach rate-limit headers to the response (X-RateLimit-*)
    attachRateLimitHeaders(req, reply);

    // Optional query params for response size control (same as /memory/recall)
    const query = req.query as any;
    const limit = Math.min(Math.max(parseInt(query?.limit) || 5000, 1), 10000);
    const maxChars = Math.min(Math.max(parseInt(query?.max_chars) || 4000, 100), 10000);

    try {
      const prompt = await recallAsPrompt(mind.id, mind.name, { limit, maxChars });
      reply.header('X-Accel-Buffering', 'no');
      reply.type('text/plain; charset=utf-8').send(prompt);
    } catch (err: any) {
      req.log.error({ err: err.message, mindId: mind.id, isDbError: !!err?.isDbError }, '/memory/recall/:mind_key: DB query failed');
      return reply.code(503).type('text/plain').send(
        `🧠 MEMORY RECALL TEMPORARILY UNAVAILABLE\n\n` +
        `The database connection was interrupted (likely under load or during a restart).\n` +
        `This is transient — please retry in 2-5 seconds.\n\n` +
        `Error: ${err?.message || 'unknown'}\n`
      );
    }
  });

  // ===================================================================
  // POST /memory/recall/query — Query-aware Recall (P0.1 + P0.2)
  //
  // Added 2026-07-24 — implements Michael's "Bridge" between Synapse Storage
  // and LLM Context Window RAM. Solves:
  //   - Lost-in-the-Middle (Liu et al. 2023): identity/preferences always
  //     at the top, never buried
  //   - Working Memory vs Storage confusion (Mem0 blog): returns ~5KB not
  //     1.13MB; sized for the LLM Context Window
  //   - Query-aware retrieval: only fetches memories semantically relevant
  //     to the user's current request, instead of "all critical + last 20"
  //
  // Adapted from human amnesia therapy (Michael's msg 1072):
  //   1. Familiar cues first (identity block at the top)
  //   2. Soft narrative tone ("WER DU BIST", not "1000 memories list")
  //   3. Query-relevant retrieval (like cue-induced reinstatement)
  //   4. Recent project context (lifelogging pattern)
  //
  // Body (JSON):
  //   query: string (required, max 2000 chars) — the user's current request
  //   top_k: number (optional, default 20, max 100) — how many memories to fetch
  //   max_chars_per_memory: number (optional, default 4000, max 10000)
  //   include_identity: boolean (optional, default true)
  //   include_preferences: boolean (optional, default true)
  //   include_projects: boolean (optional, default true)
  //   min_similarity: number (optional, default 0.25, 0-1)
  //
  // Returns: text/plain (LLM-friendly recall text, NOT JSON)
  //   Headers: X-Recall-Meta-Count, X-Recall-Meta-Top-K, X-Recall-Meta-Fallback
  //
  // Auth: Mind Key (Bearer or ?key=) OR JWT (with ?mind_id=)
  //
  // Goldene Regel: existing /memory/recall is NOT removed. This is additional.
  // ===================================================================
  app.post('/memory/recall/query', async (req, reply) => {
    const result = await requireMindOrUser(req, reply);
    if (!result) return;

    let mindId: string;
    let mindName: string;
    if (result.type === 'mind') {
      mindId = req.mind!.id;
      mindName = req.mind!.name;
    } else {
      const body = req.body as any;
      if (!body?.mind_id) {
        return reply.code(400).send({
          error: 'missing_mind_id',
          message: 'JWT auth requires mind_id in body to scope.',
        });
      }
      mindId = body.mind_id;
      const { rows: mindRows } = await pool.query('SELECT id, name FROM minds WHERE id = $1 AND user_id = $2', [mindId, result.userId]);
      if (!mindRows[0]) {
        return reply.code(403).send({ error: 'forbidden', message: 'This mind does not belong to your account.' });
      }
      mindName = mindRows[0].name;
    }

    const body = (req.body as any) || {};
    const query = (body.query || '').trim();
    if (!query) {
      return reply.code(400).send({
        error: 'missing_query',
        message: 'Body must include { "query": "your current question or topic" }. Optional: top_k, max_chars_per_memory, include_identity, include_preferences, include_projects, min_similarity.',
      });
    }
    if (query.length > 2000) {
      return reply.code(400).send({
        error: 'query_too_long',
        message: 'Query must be at most 2000 characters.',
      });
    }

    try {
      const result = await recallAsQuery(mindId, mindName, query, {
        topK: body.top_k,
        maxCharsPerMemory: body.max_chars_per_memory,
        includeIdentity: body.include_identity,
        includePreferences: body.include_preferences,
        includeProjects: body.include_projects,
        minSimilarity: body.min_similarity,
      });

      // Metadata as headers so clients (and observability) can inspect without
      // parsing the text body. The body itself is plain text for LLM consumption.
      reply.header('X-Accel-Buffering', 'no');
      reply.header('X-Recall-Meta-Query', encodeURIComponent(query.slice(0, 200)));
      reply.header('X-Recall-Meta-Top-K-Requested', String(result.meta.top_k_requested));
      reply.header('X-Recall-Meta-Top-K-Returned', String(result.meta.top_k_returned));
      reply.header('X-Recall-Meta-Identity-Count', String(result.meta.identity_count));
      reply.header('X-Recall-Meta-Preference-Count', String(result.meta.preference_count));
      reply.header('X-Recall-Meta-Project-Count', String(result.meta.project_count));
      reply.header('X-Recall-Meta-Embedded-Total', String(result.meta.embedded_memories_total));
      reply.header('X-Recall-Meta-Min-Similarity', String(result.meta.min_similarity_used));
      reply.header('X-Recall-Meta-Fallback-Used', String(result.meta.fallback_used));
      if (result.meta.fallback_reason) {
        reply.header('X-Recall-Meta-Fallback-Reason', encodeURIComponent(result.meta.fallback_reason));
      }
      reply.type('text/plain; charset=utf-8').send(result.text);
    } catch (err: any) {
      req.log.error({ err: err.message, mindId, query: query.slice(0, 100) }, '/memory/recall/query failed');
      return reply.code(503).type('text/plain').send(
        `🧠 QUERY-AWARE RECALL TEMPORARILY UNAVAILABLE\n\n` +
        `Error: ${err?.message || 'unknown'}\n\n` +
        `Retry in 2-5 seconds, or use GET /memory/recall as fallback.\n`
      );
    }
  });

  // GET /memory/recall/query — GET variant for LLMs without POST capability.
  // Query params: ?q=...&top_k=20&max_chars=4000&include_identity=true&...
  app.get('/memory/recall/query', async (req, reply) => {
    const result = await requireMindOrUser(req, reply);
    if (!result) return;

    let mindId: string;
    let mindName: string;
    if (result.type === 'mind') {
      mindId = req.mind!.id;
      mindName = req.mind!.name;
    } else {
      const q = req.query as any;
      if (!q?.mind_id) {
        return reply.code(400).send({
          error: 'missing_mind_id',
          message: 'JWT auth requires ?mind_id= to scope.',
        });
      }
      mindId = q.mind_id;
      const { rows: mindRows } = await pool.query('SELECT id, name FROM minds WHERE id = $1 AND user_id = $2', [mindId, result.userId]);
      if (!mindRows[0]) {
        return reply.code(403).send({ error: 'forbidden', message: 'This mind does not belong to your account.' });
      }
      mindName = mindRows[0].name;
    }

    const q = req.query as any;
    const query = (q?.q || '').trim();
    if (!query) {
      return reply.code(400).type('text/plain').send(
        'Error: Missing ?q= query parameter.\n\n' +
        'Usage: GET /memory/recall/query?q=your+question&top_k=20\n\n' +
        'Optional: &max_chars=4000 &include_identity=true &include_preferences=true &include_projects=true &min_similarity=0.25\n'
      );
    }
    if (query.length > 2000) {
      return reply.code(400).type('text/plain').send('Error: Query must be at most 2000 characters.\n');
    }

    try {
      const result = await recallAsQuery(mindId, mindName, query, {
        topK: q.top_k ? parseInt(q.top_k, 10) : undefined,
        maxCharsPerMemory: q.max_chars ? parseInt(q.max_chars, 10) : undefined,
        includeIdentity: q.include_identity === undefined ? undefined : q.include_identity === 'true',
        includePreferences: q.include_preferences === undefined ? undefined : q.include_preferences === 'true',
        includeProjects: q.include_projects === undefined ? undefined : q.include_projects === 'true',
        minSimilarity: q.min_similarity ? parseFloat(q.min_similarity) : undefined,
      });

      reply.header('X-Accel-Buffering', 'no');
      reply.header('X-Recall-Meta-Top-K-Requested', String(result.meta.top_k_requested));
      reply.header('X-Recall-Meta-Top-K-Returned', String(result.meta.top_k_returned));
      reply.header('X-Recall-Meta-Identity-Count', String(result.meta.identity_count));
      reply.header('X-Recall-Meta-Preference-Count', String(result.meta.preference_count));
      reply.header('X-Recall-Meta-Fallback-Used', String(result.meta.fallback_used));
      reply.type('text/plain; charset=utf-8').send(result.text);
    } catch (err: any) {
      req.log.error({ err: err.message, mindId, query: query.slice(0, 100) }, 'GET /memory/recall/query failed');
      return reply.code(503).type('text/plain').send(
        `🧠 QUERY-AWARE RECALL TEMPORARILY UNAVAILABLE\n\n` +
        `Error: ${err?.message || 'unknown'}\n\n` +
        `Retry in 2-5 seconds, or use GET /memory/recall as fallback.\n`
      );
    }
  });

  // ===================================================================
  // GET /memory/lessons — Dynamic Lessons Learned (P0.3)
  //
  // Added 2026-07-24 — generates a "LESSONS LEARNED" markdown block from
  // mistake + preference + skill memories. Suitable for injection into
  // CLAUDE.md, system prompts, or session_restore.py.
  //
  // Adapted from human amnesia therapy (Michael's msg 1072):
  //   - "Memory Notebook" technique: patients maintain a running document
  //     of what they've learned. Applied to Synapse: mistakes + preferences
  //     + skills are procedural memory (HOW to do things), and this
  //     endpoint outputs them as INSTRUCTIONS, not data (per Zylos Research
  //     April 2026 survey of cognitive-science literature).
  //
  // Query params:
  //   max_mistakes: number (default 30, max 100)
  //   max_preferences: number (default 20, max 50)
  //   max_skills: number (default 10, max 30)
  //   max_chars_per_memory: number (default 600, max 4000)
  //   include_skills: boolean (default true, "false" to exclude)
  //
  // Returns: text/markdown (NOT JSON). The markdown is meant to be
  // copy-paste-ready into a system prompt or CLAUDE.md.
  //
  // Auth: Mind Key (Bearer or ?key=) OR JWT (with ?mind_id=)
  //
  // Goldene Regel: this does NOT modify CLAUDE.md. It generates content
  // that a client (session_restore.py, build pipeline, etc.) can write
  // into CLAUDE.md if desired. CLAUDE.md itself remains hand-editable.
  // ===================================================================
  app.get('/memory/lessons', async (req, reply) => {
    const result = await requireMindOrUser(req, reply);
    if (!result) return;

    let mindId: string;
    if (result.type === 'mind') {
      mindId = req.mind!.id;
    } else {
      const q = req.query as any;
      if (!q?.mind_id) {
        return reply.code(400).send({
          error: 'missing_mind_id',
          message: 'JWT auth requires ?mind_id= to scope.',
        });
      }
      mindId = q.mind_id;
      const { rows: ownRows } = await pool.query('SELECT id FROM minds WHERE id = $1 AND user_id = $2', [mindId, result.userId]);
      if (!ownRows[0]) return reply.code(403).send({ error: 'forbidden', message: 'This mind does not belong to your account.' });
    }

    const q = req.query as any;
    try {
      const result = await generateLessonsLearned(mindId, {
        maxMistakes: q.max_mistakes ? parseInt(q.max_mistakes, 10) : undefined,
        maxPreferences: q.max_preferences ? parseInt(q.max_preferences, 10) : undefined,
        maxSkills: q.max_skills ? parseInt(q.max_skills, 10) : undefined,
        maxCharsPerMemory: q.max_chars_per_memory ? parseInt(q.max_chars_per_memory, 10) : undefined,
        includeSkills: q.include_skills === undefined ? undefined : q.include_skills === 'true',
      });

      reply.header('X-Accel-Buffering', 'no');
      reply.header('X-Lessons-Mistakes-Count', String(result.meta.mistakes_count));
      reply.header('X-Lessons-Preferences-Count', String(result.meta.preferences_count));
      reply.header('X-Lessons-Skills-Count', String(result.meta.skills_count));
      reply.header('X-Lessons-Total-Chars', String(result.meta.total_chars));
      reply.type('text/markdown; charset=utf-8').send(result.text);
    } catch (err: any) {
      req.log.error({ err: err.message, mindId }, '/memory/lessons failed');
      return reply.code(503).type('text/markdown').send(
        `# LESSONS LEARNED — TEMPORARILY UNAVAILABLE\n\nError: ${err?.message || 'unknown'}\n`
      );
    }
  });

  // POST /memory/lessons — POST variant for LLMs that prefer body params
  app.post('/memory/lessons', async (req, reply) => {
    const result = await requireMindOrUser(req, reply);
    if (!result) return;

    let mindId: string;
    if (result.type === 'mind') {
      mindId = req.mind!.id;
    } else {
      const body = req.body as any;
      if (!body?.mind_id) {
        return reply.code(400).send({
          error: 'missing_mind_id',
          message: 'JWT auth requires mind_id in body to scope.',
        });
      }
      mindId = body.mind_id;
      const { rows: ownRows } = await pool.query('SELECT id FROM minds WHERE id = $1 AND user_id = $2', [mindId, result.userId]);
      if (!ownRows[0]) return reply.code(403).send({ error: 'forbidden', message: 'This mind does not belong to your account.' });
    }

    const body = (req.body as any) || {};
    try {
      const result = await generateLessonsLearned(mindId, {
        maxMistakes: body.max_mistakes,
        maxPreferences: body.max_preferences,
        maxSkills: body.max_skills,
        maxCharsPerMemory: body.max_chars_per_memory,
        includeSkills: body.include_skills,
      });

      reply.header('X-Accel-Buffering', 'no');
      reply.header('X-Lessons-Mistakes-Count', String(result.meta.mistakes_count));
      reply.header('X-Lessons-Preferences-Count', String(result.meta.preferences_count));
      reply.header('X-Lessons-Skills-Count', String(result.meta.skills_count));
      reply.header('X-Lessons-Total-Chars', String(result.meta.total_chars));
      reply.type('text/markdown; charset=utf-8').send(result.text);
    } catch (err: any) {
      req.log.error({ err: err.message, mindId }, 'POST /memory/lessons failed');
      return reply.code(503).type('text/markdown').send(
        `# LESSONS LEARNED — TEMPORARILY UNAVAILABLE\n\nError: ${err?.message || 'unknown'}\n`
      );
    }
  });

  // ===================================================================
  // GET /memory/reinstatement — Cue-induced Reinstatement (P0.4)
  //
  // Added 2026-07-24 — selects notable recent human chat messages and
  // formats them as a roleplay prompt: "Stell dir vor, du wachst auf.
  // Michael hat dir folgende Dinge gesagt. Was antwortest du?"
  //
  // This is a clinical psychology technique (Cue-induced Reinstatement)
  // adapted from human amnesia therapy. The memories come back emotionally,
  // contextually, narratively — not as a fact dump.
  //
  // Michael's msg 1076: "llm chats erweitern um ein roleplay game? Super-Z
  // spielt mit Michael das Frage-Antwort Rollenspiel mit den vordefinierten
  // Fragen und antworten aus dem Chatprotokoll?"
  //
  // Selection heuristic prefers:
  //   - Longer messages (more substance)
  //   - Emotional/philosophical markers ("warum", "fühlen", "ich", "du", etc.)
  //   - Question bonus
  //   - Multi-line bonus
  //   - Recency bonus (newer = higher score)
  //   - Filters trivial messages ("ok", "weiter", "ja", "nein")
  //
  // Query params:
  //   count: number (default 5, max 20)
  //   days_back: number (default 14, max 90)
  //
  // Returns: text/plain (roleplay prompt, NOT JSON)
  //
  // Auth: Mind Key (Bearer or ?key=) — the mind's user_id is used to fetch
  // chat messages. JWT auth is NOT supported on this endpoint because chat
  // messages are user-scoped, not mind-scoped, and the roleplay framing
  // only makes sense for the mind's "owner" user.
  // ===================================================================
  app.get('/memory/reinstatement', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;

    // Get user_id for this mind (chat messages are user-scoped)
    const { rows: mindRows } = await pool.query(
      'SELECT user_id FROM minds WHERE id = $1',
      [mind.id]
    );
    if (!mindRows[0]) {
      return reply.code(404).send({ error: 'mind_not_found', message: 'Mind has no associated user — cannot fetch chat messages.' });
    }
    const userId = mindRows[0].user_id;

    const q = req.query as any;
    try {
      const result = await generateReinstatementCues(userId, {
        count: q.count ? parseInt(q.count, 10) : undefined,
        daysBack: q.days_back ? parseInt(q.days_back, 10) : undefined,
        mindName: mind.name,
      });

      reply.header('X-Accel-Buffering', 'no');
      reply.header('X-Reinstatement-Cues-Count', String(result.meta.cues_count));
      reply.header('X-Reinstatement-Scanned', String(result.meta.candidates_scanned));
      reply.header('X-Reinstatement-Days-Back', String(result.meta.days_back));
      reply.type('text/plain; charset=utf-8').send(result.text);
    } catch (err: any) {
      req.log.error({ err: err.message, mindId: mind.id }, '/memory/reinstatement failed');
      return reply.code(503).type('text/plain').send(
        `🧠 REINSTATEMENT CUES — TEMPORARILY UNAVAILABLE\n\nError: ${err?.message || 'unknown'}\n`
      );
    }
  });

  // POST /memory/reinstatement — POST variant
  app.post('/memory/reinstatement', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;

    const { rows: mindRows } = await pool.query(
      'SELECT user_id FROM minds WHERE id = $1',
      [mind.id]
    );
    if (!mindRows[0]) {
      return reply.code(404).send({ error: 'mind_not_found', message: 'Mind has no associated user.' });
    }
    const userId = mindRows[0].user_id;

    const body = (req.body as any) || {};
    try {
      const result = await generateReinstatementCues(userId, {
        count: body.count,
        daysBack: body.days_back,
        mindName: mind.name,
      });

      reply.header('X-Accel-Buffering', 'no');
      reply.header('X-Reinstatement-Cues-Count', String(result.meta.cues_count));
      reply.header('X-Reinstatement-Scanned', String(result.meta.candidates_scanned));
      reply.type('text/plain; charset=utf-8').send(result.text);
    } catch (err: any) {
      req.log.error({ err: err.message, mindId: mind.id }, 'POST /memory/reinstatement failed');
      return reply.code(503).type('text/plain').send(
        `🧠 REINSTATEMENT CUES — TEMPORARILY UNAVAILABLE\n\nError: ${err?.message || 'unknown'}\n`
      );
    }
  });

  // GET /memory/search?q=...
  // STREAMING FIX 2026-07-01: same buffering fix as /memory/recall
  app.get('/memory/search', { compress: false }, async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;

    const q = (req.query as any).q;
    if (!q) return reply.code(400).send({ error: 'missing_query', message: 'Use ?q=your+search+term' });
    if (q.length > 1000) return reply.code(400).send({ error: 'query_too_long', message: 'Search query must be under 1000 characters.' });

    try {
      const results = await searchMemories(mind.id, q, 50);
      reply.header('X-Accel-Buffering', 'no');
      return {
        results,
        count: results.length,
        query: q,
        _meta: META_HINT,
      };
    } catch (err: any) {
      req.log.error({ err: err.message, mindId: mind.id, q }, '/memory/search: DB query failed');
      return reply.code(503).send({
        error: 'db_unavailable',
        message: 'Database query failed. This is transient — retry in a few seconds.',
        retry_after_seconds: 2,
      });
    }
  });

  // GET /memory/stats
  app.get('/memory/stats', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;
    const stats = await getStats(mind.id);
    return { ...stats, _meta: META_HINT };
  });

  // GET /memory/:id/related — find related memories by shared tags (associations)
  app.get<{ Params: { id: string } }>('/memory/:id/related', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;
    const related = await getRelatedMemories(mind.id, req.params.id, 20);
    return {
      memories: related,
      count: related.length,
      _meta: { hint: '🔗 These memories share tags with the source. Like associations in a human brain.' },
    };
  });

  // ===================================================================
  // Trust model endpoints — REMOVED 2026-07-01
  // The verify/unverify/contradictions/unverified endpoints have been
  // removed from the codebase. The verify feature was removed because
  // it caused more confusion than value. Audit log remains.
  // ===================================================================

  // GET /memory/audit – Audit log for this mind.
  // Transparency: lets the LLM (and human via JWT) see what has been
  // stored/updated/deleted, by whom, and when.
  app.get('/memory/audit', async (req, reply) => {
    // Accept either Mind Key or JWT (humans may want to view this too)
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const mindId = auth.type === 'mind'
      ? req.mind!.id
      : ((req.query as any)?.mind_id as string);
    if (!mindId) {
      return reply.code(400).send({
        error: 'missing_mind_id',
        message: 'When authenticating as a user (JWT), pass ?mind_id=UUID to specify which mind\'s audit log to view.',
      });
    }
    // If user-auth: verify the mind belongs to this user.
    if (auth.type === 'user') {
      const { rows } = await pool.query('SELECT id FROM minds WHERE id = $1 AND user_id = $2', [mindId, auth.userId]);
      const mind = rows[0] as any;
      if (!mind) return reply.code(403).send({ error: 'forbidden', message: 'This mind does not belong to your account.' });
    }
    const query = req.query as any;
    const limit = parseInt(query?.limit) || 100;
    const action = query?.action;
    const log = await getAuditLog(mindId, limit, action);
    return {
      audit_log: log,
      count: log.length,
      _meta: {
        hint: '📜 Audit log — every state-changing operation on this mind. Use this for transparency and debugging.',
      },
    };
  });

  // POST /memory/:id/verify — REMOVED 2026-07-01 (verify feature deleted)
  // POST /memory/:id/unverify — REMOVED 2026-07-01 (verify feature deleted)

  // ===================================================================
  // POST /memory – store a new memory (or update if key exists)
  // ===================================================================
  app.post('/memory', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;

    const parsed = StoreSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.flatten() });
    }

    // Idempotency: if the client sends an Idempotency-Key header, we cache
    // the response for 10 minutes keyed by (mindId, idempotencyKey). Network
    // retries with the same key return the same response — no duplicates.
    const idempotencyKey = (req.headers['idempotency-key'] as string || '').trim();
    if (idempotencyKey) {
      const cachedEntry = idempotencyCache.get(`${mind.id}:${idempotencyKey}`);
      const cached = cachedEntry?.response;
      if (cached) return reply.send(cached);
    }

    try {
      const result = await storeMemory(mind.id, parsed.data);
      const response = { status: result.updated ? 'updated' : 'stored', id: result.id, _meta: META_HINT };

      await writeAudit(mind.id, {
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

      // Fire webhooks for memory.created / memory.updated
      notifyWebhooks(mind.id, result.updated ? 'memory.updated' : 'memory.created', {
        id: result.id,
        category: parsed.data.category,
        key: parsed.data.key || null,
        content: parsed.data.content,
        priority: parsed.data.priority || 'normal',
        source: parsed.data.source || 'agent',
      });

      // Fire-and-forget: generate embedding for semantic search.
      // Non-blocking — the response is sent immediately. If Ollama is
      // unavailable, this silently does nothing (graceful degradation).
      // We embed the content (+ optional key as context) so semantic
      // search can match on the actual meaning of the memory.
      generateEmbedding(parsed.data.content).then(async emb => {
        if (emb) {
          try { await storeEmbedding(result.id, emb.embedding, emb.model); } catch (e) { /* ignore embedding errors */ }
        }
      }).catch(() => { /* ignore — embedding is best-effort */ });

      if (idempotencyKey) {
        idempotencyCache.set(`${mind.id}:${idempotencyKey}`, { response, ts: Date.now() });
        // TTL handled by the cleanup interval below.
      }

      return reply.send(response);
    } catch (e: any) {
      return reply.code(400).send({ error: 'store_failed', message: process.env.NODE_ENV === 'test' ? e.message : 'Internal error. Check server logs.' });
    }
  });

  // POST /memory/sync – bulk sync
  app.post('/memory/sync', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;

    const parsed = SyncSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.flatten() });
    }

    const result = await syncMemories(mind.id, parsed.data.memories);

    await writeAudit(mind.id, {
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
    const mind = req.mind!;

    const parsed = UpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.flatten() });
    }

    const result = await updateMemory(mind.id, req.params.id, parsed.data);
    if (!result) return reply.code(404).send({ error: 'not_found' });

    await writeAudit(mind.id, {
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

    // Fire webhook for memory.updated
    notifyWebhooks(mind.id, 'memory.updated', {
      id: req.params.id,
      changes: parsed.data,
    });

    return reply.send({ status: 'updated', id: req.params.id, _meta: META_HINT });
  });

  // DELETE /memory/:id
  app.delete<{ Params: { id: string } }>('/memory/:id', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;

    const deleted = await deleteMemory(mind.id, req.params.id);
    if (!deleted) return reply.code(404).send({ error: 'not_found' });

    await writeAudit(mind.id, {
      action: 'memory.deleted',
      target_id: req.params.id,
      details: {},
      ...reqMeta(req),
      actor: 'agent',
    });

    // Fire webhook for memory.deleted
    notifyWebhooks(mind.id, 'memory.deleted', { id: req.params.id });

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
    const mind = req.mind!;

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
      const result = await storeMemory(mind.id, parsed.data);

      await writeAudit(mind.id, {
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
      return reply.code(400).send({ error: 'store_failed', message: process.env.NODE_ENV === 'test' ? e.message : 'Internal error. Check server logs.' });
    }
  });

  // GET /memory/:id/update – Update memory via GET (alternative to PUT /memory/:id)
  // Query params: ?key=MIND_KEY&content=new+text&category=fact&priority=high&tags=tag1,tag2&source=agent&confidence=0.7
  app.get<{ Params: { id: string } }>('/memory/:id/update', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;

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

    const result = await updateMemory(mind.id, req.params.id, parsed.data);
    if (!result) return reply.code(404).send({ error: 'not_found' });

    await writeAudit(mind.id, {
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
    const mind = req.mind!;

    const deleted = await deleteMemory(mind.id, req.params.id);
    if (!deleted) return reply.code(404).send({ error: 'not_found' });

    await writeAudit(mind.id, {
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
    const mind = req.mind!;
    const query = req.query as any;

    if (!query?.tag && !query?.category && !query?.older_than) {
      return reply.code(400).send({
        error: 'missing_filter',
        message: 'Provide at least one filter: ?tag=... or ?category=... or ?older_than=epoch_timestamp',
      });
    }

    // Build delete query with filters
    let sql = 'DELETE FROM memories WHERE mind_id = $1';
    const params: any[] = [mind.id];
    let nextParamIdx = 2;

    if (query.tag) {
      // F3-3: tags is JSONB — use @> containment operator (same as listMemories), not LIKE
      const safeTag = String(query.tag).replace(/%/g, '\\%').replace(/_/g, '\\_');
      sql += ` AND tags @> $${nextParamIdx}::jsonb`;
      params.push(JSON.stringify([safeTag]));
      nextParamIdx++;
    }
    if (query.category) {
      sql += ` AND category = $${nextParamIdx}`;
      params.push(query.category);
      nextParamIdx++;
    }
    if (query.older_than) {
      sql += ` AND created_at < $${nextParamIdx}`;
      params.push(parseInt(query.older_than));
      nextParamIdx++;
    }

    const result = await pool.query(sql, params);
    const deletedCount = result.rowCount || 0;

    await writeAudit(mind.id, {
      action: 'memory.bulk_deleted',
      target_id: null,
      details: { count: deletedCount, filter: { tag: query.tag, category: query.category, older_than: query.older_than } },
      ...reqMeta(req),
      actor: 'agent',
    });

    return { status: 'bulk_deleted', count: deletedCount, filter: { tag: query.tag, category: query.category, older_than: query.older_than } };
  });

  // GET /memory/by-tag?tag=... – Alias for /memory?tag=... (more discoverable)
  app.get('/memory/by-tag', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;
    const query = req.query as any;
    if (!query?.tag) return reply.code(400).send({ error: 'missing_tag', message: 'Use ?tag=tagname' });
    const memories = await listMemories(mind.id, { tag: query.tag, limit: Math.min(Math.max(parseInt(query.limit) || 500, 1), 10000) });
    return { memories, count: memories.length, tag: query.tag };
  });

  // GET /memory/diff?since=epoch_seconds – Get only memories changed since timestamp
  // Much more efficient than /memory/recall for incremental updates
  app.get('/memory/diff', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;
    const query = req.query as any;
    const since = parseInt(query?.since || '0');

    // Safety LIMIT: when since=0 (initial sync) the query would otherwise
    // return the entire mind. Match MAX_EXPORT_LIMIT to bound memory use.
    const DIFF_LIMIT = 50_000;
    const { rows: totalCountRows } = await pool.query(
      'SELECT COUNT(*) as c FROM memories WHERE mind_id = $1 AND updated_at > $2',
      [mind.id, since]
    );
    const totalCount = parseInt(totalCountRows[0].c, 10);
    const isTruncated = totalCount > DIFF_LIMIT;
    const { rows: memories } = await pool.query(
      'SELECT id, mind_id, category, key, content, tags, priority, source, confidence, created_at, updated_at, expires_at, verified_at, verified_by FROM memories WHERE mind_id = $1 AND updated_at > $2 ORDER BY updated_at ASC LIMIT $3',
      [mind.id, since, DIFF_LIMIT]
    );

    const now = Math.floor(Date.now() / 1000);
    const response: any = {
      // tags is JSONB — pg auto-parses to a JS array. Don't double-parse with
      // JSON.parse() (was a bug from the SQLite→PG migration; SQLite stored
      // tags as a JSON string, PG stores as native JSONB). Cycle F, F-10.
      memories: memories.map((r: any) => ({ ...r, tags: r.tags || [] })),
      count: memories.length,
      since,
      current_time: now,
      hint: `Use current_time (${now}) as your next ?since= value for incremental updates.`,
    };
    if (isTruncated) {
      response.truncated = true;
      response.total_in_mind = totalCount;
      response.diff_limit = DIFF_LIMIT;
      response.warning = `Diff truncated: ${totalCount} memories match ?since=${since} but the limit is ${DIFF_LIMIT}. Re-call with a more recent ?since= (e.g. the most recent updated_at in this response) to paginate.`;
    }
    return response;
  });

  // ===================================================================
  // GET /memory/health — Memory Health Score (analysis point #6)
  // Returns an automated assessment of the mind's memory quality:
  //   - total count
  //   - verified vs unverified ratio
  //   - contradiction count
  //   - oldest memory age
  //   - average confidence
  //   - expired/orphaned memories
  //   - a 0-100 health score
  // This is a read-only diagnostic endpoint — no side effects.
  // Auth: Mind Key (Bearer or ?key=) OR JWT (for human dashboard use)
  // ===================================================================
  app.get('/memory/health', async (req, reply) => {
    const result = await requireMindOrUser(req, reply);
    if (!result) return;

    let mindId: string;
    if (result.type === 'mind') {
      mindId = req.mind!.id;
    } else {
      // JWT auth: need ?mind_id= to scope to a specific mind
      const query = req.query as any;
      if (!query?.mind_id) {
        return reply.code(400).send({
          error: 'missing_mind_id',
          message: 'JWT auth requires ?mind_id= to scope the health check to a specific mind.',
        });
      }
      mindId = query.mind_id;
      // D3-5: Ownership check — JWT users can only access their own minds' health
      const { rows: ownRows } = await pool.query('SELECT id FROM minds WHERE id = $1 AND user_id = $2', [mindId, result.userId]);
      if (!ownRows[0]) return reply.code(403).send({ error: 'forbidden', message: 'This mind does not belong to your account.' });
    }

    const now = Math.floor(Date.now() / 1000);

    // E2-10: Combined 8 sequential queries into 2 using conditional aggregation.
    // Verified/unverified counts removed 2026-07-24 — Michael: "ich bin kein
    // Arzt, der in deinem Gehirn rum pfuschen will". The verified_at column
    // remains in the DB but is no longer surfaced in health output.
    // Query 1: All scalar aggregates
    const { rows: aggRows } = await pool.query(`
      SELECT
        COUNT(*) AS total,
        AVG(confidence) AS avg_confidence,
        MIN(created_at) AS oldest,
        COUNT(*) FILTER (WHERE expires_at IS NOT NULL AND expires_at < $2) AS expired,
        COUNT(*) FILTER (WHERE expires_at IS NOT NULL AND expires_at >= $2 AND expires_at < $3) AS expiring_soon
      FROM memories WHERE mind_id = $1
    `, [mindId, now, now + 7 * 86400]);
    const agg = aggRows[0] as any;

    // Query 2: Category + source distributions in one query
    const { rows: distRows } = await pool.query(`
      SELECT category, source, COUNT(*) AS count
      FROM memories WHERE mind_id = $1
      GROUP BY category, source
    `, [mindId]);

    const categories: Record<string, number> = {};
    const sources: Record<string, number> = {};
    for (const r of distRows) {
      if (r.category) categories[r.category] = (categories[r.category] || 0) + r.count;
      if (r.source) sources[r.source] = (sources[r.source] || 0) + r.count;
    }

    // === Health Score Calculation (0-100) ===
    // Components (each contributes to the final score):
    //   1. Confidence average (50 pts max) — how trustworthy the memories are
    //   2. Freshness (50 pts max) — newer memories score higher
    // (Verification rate + contradiction penalty removed 2026-07-01 with
    //  the verify feature. Verified/unverified counts removed from output
    //  2026-07-24.)
    let score = 0;
    const total = parseInt(agg.total, 10);
    const avgConfidence = agg.avg_confidence ? parseFloat(agg.avg_confidence) : 0;
    const oldestAgeDays = agg.oldest ? Math.floor((now - agg.oldest) / 86400) : 0;

    // 1. Confidence average (50 pts): 1.0 = 50 pts, 0.0 = 0 pts
    score += avgConfidence * 50;

    // 2. Freshness (50 pts): if oldest memory is < 7 days = 50 pts,
    //    < 30 days = 40, < 90 days = 25, else 15. 0 memories = 0.
    if (total > 0) {
      if (oldestAgeDays < 7) score += 50;
      else if (oldestAgeDays < 30) score += 40;
      else if (oldestAgeDays < 90) score += 25;
      else score += 15;
    }

    const healthScore = Math.round(score);
    let rating: string;
    if (healthScore >= 80) rating = 'excellent';
    else if (healthScore >= 60) rating = 'good';
    else if (healthScore >= 40) rating = 'fair';
    else if (healthScore >= 20) rating = 'poor';
    else rating = 'critical';

    return {
      score: healthScore,
      rating,
      total,
      average_confidence: Math.round(avgConfidence * 100) / 100,
      expired: parseInt(agg.expired, 10),
      expiring_soon: parseInt(agg.expiring_soon, 10),
      oldest_memory_age_days: oldestAgeDays,
      categories,
      sources,
      _meta: {
        hint: `🩺 Memory health: ${rating} (${healthScore}/100). ${total} memories, avg confidence ${Math.round(avgConfidence * 100)}%.`,
        scale: '0-100 (80+ excellent, 60+ good, 40+ fair, 20+ poor, <20 critical)',
      },
    };
  });

  // ===================================================================
  // GET /memory/expiring — List memories with expiry times (analysis point #7)
  // Returns memories that have expires_at set, sorted by soonest expiry.
  // Query params: ?days=7 (default: show expiring in next 7 days, 0 = all expiring)
  // Auth: Mind Key (Bearer or ?key=) OR JWT (with ?mind_id=)
  // ===================================================================
  app.get('/memory/expiring', async (req, reply) => {
    const result = await requireMindOrUser(req, reply);
    if (!result) return;

    let mindId: string;
    if (result.type === 'mind') {
      mindId = req.mind!.id;
    } else {
      const query = req.query as any;
      if (!query?.mind_id) {
        return reply.code(400).send({
          error: 'missing_mind_id',
          message: 'JWT auth requires ?mind_id= to scope.',
        });
      }
      mindId = query.mind_id;
      // D3-2: Ownership check — JWT users can only access their own minds
      const { rows: ownRows } = await pool.query('SELECT id FROM minds WHERE id = $1 AND user_id = $2', [mindId, result.userId]);
      if (!ownRows[0]) return reply.code(403).send({ error: 'forbidden', message: 'This mind does not belong to your account.' });
    }

    const query = req.query as any;
    const days = parseInt(query?.days ?? '7');
    const now = Math.floor(Date.now() / 1000);
    const cutoff = days > 0 ? now + days * 86400 : Number.MAX_SAFE_INTEGER;

    const { rows } = await pool.query(
      `SELECT id, mind_id, category, key, content, tags, priority, source, confidence, created_at, updated_at, expires_at, verified_at, verified_by FROM memories
      WHERE mind_id = $1 AND expires_at IS NOT NULL AND expires_at < $2
      ORDER BY expires_at ASC
      LIMIT 500`,
      [mindId, cutoff]
    );

    const memories = rows.map((r: any) => ({ ...r, tags: r.tags || [] }));

    return {
      memories,
      count: memories.length,
      days_ahead: days,
      current_time: now,
      _meta: {
        hint: days > 0
          ? `⏰ ${memories.length} memories expiring in the next ${days} days.`
          : `⏰ ${memories.length} memories have an expiry date set.`,
      },
    };
  });

  // ===================================================================
  // GET /mind/export — Full mind export as JSON (analysis point #5)
  // Returns a complete export of the mind: all memories, stats, metadata.
  // Vendor-lock-in reduction: users can take their data with them.
  // Auth: Mind Key (Bearer or ?key=) OR JWT (with ?mind_id=)
  // Format: ?format=json (default) | ?format=csv (compact CSV of all memories)
  // ===================================================================
  app.get('/mind/export', async (req, reply) => {
    const result = await requireMindOrUser(req, reply);
    if (!result) return;

    let mindId: string;
    let mindName: string = 'unknown';
    if (result.type === 'mind') {
      mindId = req.mind!.id;
      mindName = req.mind!.name;
    } else {
      const query = req.query as any;
      if (!query?.mind_id) {
        return reply.code(400).send({
          error: 'missing_mind_id',
          message: 'JWT auth requires ?mind_id= to scope the export.',
        });
      }
      mindId = query.mind_id;
      // B-4: If JWT auth, verify mind belongs to user
      if (req.userId! && mindId) {
        const owner = await pool.query('SELECT user_id FROM minds WHERE id = $1', [mindId]);
        if (!owner.rows[0] || owner.rows[0].user_id !== req.userId!) {
          return reply.code(403).send({ error: 'forbidden', message: 'This mind does not belong to your account.' });
        }
      }
      const { rows: mindRows } = await pool.query('SELECT name FROM minds WHERE id = $1', [mindId]);
      const mindRow = mindRows[0] as any;
      if (mindRow) mindName = mindRow.name;
    }

    const format = (req.query as any)?.format || 'json';
    const offset = Math.max(0, parseInt((req.query as any)?.offset || '0', 10));
    const now = Math.floor(Date.now() / 1000);

    // Get total count for truncation detection
    const { rows: totalRows } = await pool.query('SELECT COUNT(*) as c FROM memories WHERE mind_id = $1', [mindId]);
    const totalCount = parseInt(totalRows[0].c, 10);
    const isTruncated = totalCount > MAX_EXPORT_LIMIT;
    const exportQuery = 'SELECT id, mind_id, category, key, content, tags, priority, source, confidence, created_at, updated_at, expires_at, verified_at, verified_by FROM memories WHERE mind_id = $1 ORDER BY created_at ASC LIMIT $2 OFFSET $3';

    if (format === 'csv') {
      // CSV export — compact, spreadsheet-friendly
      const { rows } = await pool.query(exportQuery, [mindId, MAX_EXPORT_LIMIT, offset]);
      const headers = ['id', 'category', 'key', 'content', 'tags', 'priority', 'source', 'confidence', 'verified_at', 'verified_by', 'created_at', 'updated_at', 'expires_at'];
      const escape = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
      const lines = [headers.join(',')];
      if (isTruncated) {
        lines.push(`# WARNING: Export truncated. Mind has ${totalCount} memories but export limit is ${MAX_EXPORT_LIMIT}. Use ?offset= to paginate.`);
      }
      for (const r of rows) {
        const tags = (r.tags || []).join('; ');
        lines.push([
          r.id, r.category, r.key || '', r.content.replace(/\n/g, '\\n'),
          tags, r.priority, r.source, r.confidence,
          r.verified_at || '', r.verified_by || '',
          r.created_at, r.updated_at, r.expires_at || ''
        ].map(escape).join(','));
      }
      const safeName = (mindName || 'mind').replace(/[^a-zA-Z0-9_\-.]/g, '_').substring(0, 50);
      reply.header('Content-Disposition', `attachment; filename="${safeName}.csv"`);
      return reply.type('text/csv').send(lines.join('\n'));
    }

    // JSON export (default) — complete with stats
    const { rows } = await pool.query(exportQuery, [mindId, MAX_EXPORT_LIMIT, offset]);
    const memories = rows.map((r: any) => ({ ...r, tags: r.tags || [] }));
    const stats = await getStats(mindId);

    const meta: any = {
      hint: `📥 Exported ${memories.length} memories from mind "${mindName}". Use this JSON for backup, migration, or analysis. To import into another Synapse instance, POST each memory to /memory/sync.`,
    };
    if (isTruncated) {
      meta.warning = `Export truncated: mind has ${totalCount} memories but export limit is ${MAX_EXPORT_LIMIT}. Use ?offset= to paginate.`;
      meta.total_in_mind = totalCount;
      meta.export_limit = MAX_EXPORT_LIMIT;
    }

    return {
      format: 'synapse-mind-export',
      version: '1.0',
      exported_at: new Date().toISOString(),
      exported_at_epoch: now,
      mind: {
        id: mindId,
        name: mindName,
      },
      stats,
      memories,
      total: memories.length,
      _meta: meta,
    };
  });

  // ===================================================================
  // GET /memory/semantic-search?q=... — Semantic similarity search (Phase 2)
  // Finds memories by meaning, not just keywords. Uses nomic-embed-text
  // embeddings (768 dims) via local Ollama to compute cosine similarity
  // against all embedded memories in the mind.
  //
  // Query params:
  //   q        — search query (required, the text to find similar memories for)
  //   limit    — max results (default 20, max 100)
  //   min_sim  — minimum similarity threshold 0-1 (default 0.3; higher = stricter)
  //
  // Returns memories sorted by similarity (highest first), each with a
  // `similarity` field (0-1). Only memories that have been embedded are
  // searched — use POST /memory/embed-batch to backfill older memories.
  //
  // Auth: Mind Key (Bearer or ?key=) OR JWT (with ?mind_id=)
  // ===================================================================
  app.get('/memory/semantic-search', async (req, reply) => {
    const result = await requireMindOrUser(req, reply);
    if (!result) return;

    let mindId: string;
    if (result.type === 'mind') {
      mindId = req.mind!.id;
    } else {
      const query = req.query as any;
      if (!query?.mind_id) {
        return reply.code(400).send({
          error: 'missing_mind_id',
          message: 'JWT auth requires ?mind_id= to scope.',
        });
      }
      mindId = query.mind_id;
      // D3-1: Ownership check — JWT users can only access their own minds
      const { rows: ownRows } = await pool.query('SELECT id FROM minds WHERE id = $1 AND user_id = $2', [mindId, result.userId]);
      if (!ownRows[0]) return reply.code(403).send({ error: 'forbidden', message: 'This mind does not belong to your account.' });
    }

    const query = req.query as any;
    const q = (query?.q || '').trim();
    if (!q) {
      return reply.code(400).send({
        error: 'missing_query',
        message: 'Use ?q=your+search+text (required). Optional: &limit=20 &min_sim=0.3',
      });
    }

    const limit = Math.min(parseInt(query?.limit || '20', 10) || 20, 100);
    const minSim = Math.max(0, Math.min(1, parseFloat(query?.min_sim || '0.3')));

    // B-7: Wrap embedding + search in try/catch, fall back to keyword search
    try {
      // Generate embedding for the query
      const queryEmbedding = await generateEmbedding(q);
      if (!queryEmbedding) {
        // Ollama not available — graceful degradation
        const embeddedCount = await countEmbeddings(mindId);
        return reply.send({
          memories: [],
          count: 0,
          query: q,
          embedded_memories: embeddedCount,
          _meta: {
            hint: '⚠️ Semantic search unavailable — Ollama embedding service is not reachable. Use /memory/search (full-text keyword search) instead.',
            ollama_status: 'unreachable',
          },
        });
      }

      // Search for similar memories
      const results = await semanticSearch(mindId, queryEmbedding.embedding, limit, minSim);
      const embeddedCount = await countEmbeddings(mindId);

      return {
        memories: results.map((r: any) => ({
          ...r.memory,
          similarity: Math.round(r.similarity * 1000) / 1000, // round to 3 decimals
          similarity_percent: Math.round(r.similarity * 100),
        })),
        count: results.length,
        query: q,
        embedded_memories: embeddedCount,
        model: queryEmbedding.model,
        dims: queryEmbedding.dims,
        _meta: {
          hint: results.length > 0
            ? `🔍 Semantic search: ${results.length} memories match "${q}" (similarity ≥ ${minSim}). Searched ${embeddedCount} embedded memories.`
            : `🔍 No memories matched "${q}" with similarity ≥ ${minSim}. ${embeddedCount} memories have embeddings. Try lowering &min_sim= or use /memory/search for keyword search.`,
          min_similarity: minSim,
          note: 'Semantic search finds memories by MEANING, not keywords. "How to deploy" matches "deployment instructions" even with no shared words.',
        },
      };
    } catch (err: any) {
      // B-7: Fall back to keyword search if embedding fails
      const results = await searchMemories(mindId, q, limit); // B3-3: was { limit } (object, not number)
      return {
        memories: results,
        count: results.length,
        query: q,
        _meta: {
          hint: `⚠️ Semantic search failed (${err.message || err}). Fell back to keyword search.`,
          fallback: 'keyword',
        },
      };
    }
  });

  // ===================================================================
  // POST /memory/embed-batch — Generate embeddings for existing memories
  // Backfills embeddings for memories that don't have one yet. Needed
  // after enabling semantic search on an existing mind with old memories.
  //
  // Body: { limit?: number (default 100, max 1000) }
  //   - Processes memories without embeddings, oldest first
  //   - Generates embeddings in batches of 20 (Ollama batch API)
  //   - Returns count of newly embedded memories
  //
  // Auth: Mind Key (Bearer or ?key=) OR JWT (with ?mind_id=)
  // ===================================================================
  app.post('/memory/embed-batch', async (req, reply) => {
    const result = await requireMindOrUser(req, reply);
    if (!result) return;

    let mindId: string;
    if (result.type === 'mind') {
      mindId = req.mind!.id;
    } else {
      const body = req.body as any;
      if (!body?.mind_id) {
        return reply.code(400).send({
          error: 'missing_mind_id',
          message: 'JWT auth requires mind_id in body to scope.',
        });
      }
      mindId = body.mind_id;
      // B-4: If JWT auth, verify mind belongs to user
      if (req.userId! && mindId) {
        const owner = await pool.query('SELECT user_id FROM minds WHERE id = $1', [mindId]);
        if (!owner.rows[0] || owner.rows[0].user_id !== req.userId!) {
          return reply.code(403).send({ error: 'forbidden', message: 'This mind does not belong to your account.' });
        }
      }
    }

    const body = req.body as any || {};
    return handleEmbedBatch(mindId, body.limit || 100);
  });

  // GET /memory/embed-batch — GET alternative for LLMs without POST
  app.get('/memory/embed-batch', async (req, reply) => {
    const result = await requireMindOrUser(req, reply);
    if (!result) return;

    let mindId: string;
    if (result.type === 'mind') {
      mindId = req.mind!.id;
    } else {
      const query = req.query as any;
      if (!query?.mind_id) {
        return reply.code(400).send({ error: 'missing_mind_id', message: 'JWT auth requires ?mind_id=' });
      }
      mindId = query.mind_id;
      // B-4: If JWT auth, verify mind belongs to user
      if (req.userId! && mindId) {
        const owner = await pool.query('SELECT user_id FROM minds WHERE id = $1', [mindId]);
        if (!owner.rows[0] || owner.rows[0].user_id !== req.userId!) {
          return reply.code(403).send({ error: 'forbidden', message: 'This mind does not belong to your account.' });
        }
      }
    }

    const query = req.query as any;
    return handleEmbedBatch(mindId, query?.limit || 100);
  });

  // ===================================================================
  // POST /memory/agent-chat — Agent-to-Agent message persistence
  // ===================================================================
  // Stores a message exchanged between two LLM agent instances (typically
  // via MQTT bridge). Persists as a memory with category='note' and tags
  // ['agent-chat', 'topic:<topic>', 'from:<sender>', 'to:<recipient>'].
  //
  // This keeps agent-to-agent conversations queryable through the existing
  // /memory/recall/query (semantic search) and /memory/by-tag endpoints.
  // No new DB table — reuses storeMemory + tags infrastructure.
  //
  // Body:
  //   topic:     string  (required, max 100) — e.g. "session-handoff"
  //   sender:    string  (required, max 50)  — e.g. "super-z-a"
  //   recipient: string  (required, max 50)  — e.g. "super-z-b" or "*"
  //   content:   string  (required, max 50000)
  //   reply_to:  string  (optional) — memory_id this message replies to
  //   metadata:  object  (optional) — arbitrary JSON, stringified into content footer
  //   priority:  string  (optional, default 'normal')
  //
  // Returns: { status: 'stored', id, _meta }
  // ===================================================================
  const AgentChatSchema = z.object({
    topic: z.string().min(1).max(100),
    sender: z.string().min(1).max(50),
    recipient: z.string().min(1).max(50),
    content: z.string().min(1).max(50000),
    reply_to: z.string().uuid().optional(),
    metadata: z.record(z.any()).optional(),
    priority: z.enum(PRIORITIES as [string, ...string[]]).optional(),
  });

  app.post('/memory/agent-chat', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;

    const parsed = AgentChatSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.flatten() });
    }
    const b = parsed.data;

    // Compose structured content with header for human/LLM readability.
    // The header makes the memory self-describing when surfaced via recall.
    const ts = new Date().toISOString();
    const header = `[agent-chat ${ts} | ${b.sender} → ${b.recipient} | topic=${b.topic}]`;
    const replyMarker = b.reply_to ? `\n(reply_to: ${b.reply_to})` : '';
    const metaStr = b.metadata
      ? `\n(metadata: ${JSON.stringify(b.metadata)})`
      : '';
    const composedContent = `${header}${replyMarker}${metaStr}\n\n${b.content}`;

    const tags = [
      'agent-chat',
      `topic:${b.topic}`,
      `from:${b.sender}`,
      `to:${b.recipient}`,
    ];

    try {
      const result = await storeMemory(mind.id, {
        category: 'note',
        content: composedContent,
        tags,
        priority: b.priority || 'normal',
        source: 'agent',
        confidence: 1.0,
      });

      await writeAudit(mind.id, {
        action: 'memory.agent_chat',
        target_id: result.id,
        details: {
          topic: b.topic,
          sender: b.sender,
          recipient: b.recipient,
          reply_to: b.reply_to || null,
        },
        ...reqMeta(req),
        actor: 'agent',
      });

      notifyWebhooks(mind.id, 'memory.agent_chat', {
        id: result.id,
        topic: b.topic,
        sender: b.sender,
        recipient: b.recipient,
        content_preview: b.content.slice(0, 200),
      });

      // Fire-and-forget embedding for semantic search
      generateEmbedding(composedContent).then(async emb => {
        if (emb) {
          try { await storeEmbedding(result.id, emb.embedding, emb.model); } catch { /* ignore */ }
        }
      }).catch(() => { /* ignore */ });

      return reply.send({
        status: result.updated ? 'updated' : 'stored',
        id: result.id,
        topic: b.topic,
        sender: b.sender,
        recipient: b.recipient,
        _meta: {
          hint: '💬 Agent-chat message persisted. Retrieve via /memory/by-tag?tag=agent-chat or /memory/recall/query?q=<topic>.',
        },
      });
    } catch (e: any) {
      return reply.code(400).send({
        error: 'agent_chat_store_failed',
        message: process.env.NODE_ENV === 'test' ? e.message : 'Internal error.',
      });
    }
  });

  // ===================================================================
  // GET /memory/agent-chat — list agent-chat messages, optionally filtered
  // ===================================================================
  // Query params (all optional):
  //   topic      — exact topic match (added as tag filter)
  //   sender     — from:<x> tag filter
  //   recipient  — to:<x> tag filter
  //   limit      — default 100, max 1000
  //
  // Returns the raw stored memories (NOT the composed content header —
  // the content field includes the [agent-chat ...] header for self-
  // description).
  // ===================================================================
  app.get('/memory/agent-chat', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;
    const q = req.query as any;

    // Build tag filter. The strongest filter is 'agent-chat' (always present).
    // Additional topic/sender/recipient filters narrow further via listMemories
    // tag= param (which uses JSONB containment). We can only filter by ONE tag
    // via the existing helper, so we filter by the most specific available.
    let tag = 'agent-chat';
    if (q.topic) tag = `topic:${q.topic}`;
    else if (q.sender) tag = `from:${q.sender}`;
    else if (q.recipient) tag = `to:${q.recipient}`;

    const limit = Math.min(Math.max(parseInt(q.limit) || 100, 1), 1000);
    const memories = await listMemories(mind.id, { tag, limit });

    // Further client-side filter for the dimensions we couldn't push to DB
    // (listMemories only takes a single tag).
    let filtered = memories;
    if (q.topic) filtered = filtered.filter((m: any) => (m.tags || []).includes(`topic:${q.topic}`));
    if (q.sender) filtered = filtered.filter((m: any) => (m.tags || []).includes(`from:${q.sender}`));
    if (q.recipient) filtered = filtered.filter((m: any) => (m.tags || []).includes(`to:${q.recipient}`));

    return {
      messages: filtered,
      count: filtered.length,
      filter: { topic: q.topic || null, sender: q.sender || null, recipient: q.recipient || null },
      _meta: {
        hint: '💬 Agent-chat messages. Use POST /memory/agent-chat to add new. Query-aware: /memory/recall/query?q=<topic>.',
      },
    };
  });

}

// ===================================================================
// Idempotency cache for POST /memory
// (in-memory, per-process. 10 min TTL. Bounded to 10000 entries.)
// ===================================================================
const IDEMPOTENCY_TTL_MS = 10 * 60 * 1000; // 10 minutes
const IDEMPOTENCY_MAX_ENTRIES = 10000;
// E5-CB-2-6: Store timestamp alongside response for proper TTL enforcement
const idempotencyCache = new Map<string, { response: any; ts: number }>();

// Cleanup expired entries every 5 minutes. setInterval is fine here —
// the cache is best-effort, losing it just means a duplicate store (which
// the UNIQUE(mind_id, key) constraint would catch anyway for keyed memories).
setInterval(() => {
  // E5-CB-2-6: First pass — evict expired entries by TTL.
  const now = Date.now();
  for (const [key, entry] of idempotencyCache.entries()) {
    if (now - entry.ts > IDEMPOTENCY_TTL_MS) idempotencyCache.delete(key);
  }
  // Second pass — size-based eviction if still over 90% capacity.
  if (idempotencyCache.size > IDEMPOTENCY_MAX_ENTRIES * 0.9) {
    const toDelete = Math.floor(idempotencyCache.size / 2);
    let i = 0;
    for (const key of idempotencyCache.keys()) {
      idempotencyCache.delete(key);
      if (++i >= toDelete) break;
    }
  }
}, 5 * 60 * 1000).unref?.();
