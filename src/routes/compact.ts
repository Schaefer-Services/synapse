/**
 * Memory Compact — auto-summarize similar memories to reduce clutter.
 *
 * When a mind has many memories (>500 by default), running /memory/compact
 * will:
 *   1. Find clusters of similar memories (by tag overlap)
 *   2. Generate a summary
 *   3. Mark old memories as 'compacted' (soft-delete via expires_at)
 *   4. Create a new summary memory with the combined content
 *
 * Verified memories are NEVER compacted.
 */

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool } from '../db/index.js';
import { requireMind } from '../lib/auth.js';
import { notifyWebhooks } from './webhooks.js';
import { randomUUID } from 'node:crypto';

const CompactSchema = z.object({
  older_than: z.number().int().positive().default(30 * 86400).optional(),
  category: z.enum([
    'identity', 'preference', 'fact', 'project',
    'skill', 'mistake', 'context', 'note',
  ]).optional(),
  dry_run: z.boolean().default(false),
  max_clusters: z.number().int().min(1).max(50).default(10),
  min_cluster_size: z.number().int().min(2).max(20).default(3),
});

interface MemoryRow {
  id: string;
  category: string;
  key: string | null;
  content: string;
  tags: string;
  priority: string;
  source: string;
  confidence: number;
  created_at: number;
}

export default async function compactRoutes(app: FastifyInstance) {
  app.post('/memory/compact', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const parsed = CompactSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.flatten() });
    }

    const opts = parsed.data;
    const cutoff = Math.floor(Date.now() / 1000) - (opts.older_than ?? 30 * 86400);

<<<<<<< HEAD
    // 1. Find candidate memories (old, unverified, source=agent)
    let sql = 'SELECT id, category, key, content, tags, priority, source, confidence, created_at FROM memories WHERE mind_id = $1 AND verified_at IS NULL AND source = $2 AND created_at < $3 AND (expires_at IS NULL OR expires_at > $4)';
=======
    // 1. Find candidate memories (old, unverified, source=agent).
    // Safety LIMIT: clusterByTags() is O(n²) — without a cap, a mind with
    // 100k unverified agent memories would do 10B tag-set intersections in JS.
    // 50k matches /mind/export and semanticSearch caps; worst case 2.5B
    // intersections (~5s) is tractable. Verified memories are NEVER compacted.
    const MAX_COMPACT_SCAN = 50_000;
    let sql = 'SELECT id, category, key, content, tags, priority, source, confidence, created_at FROM memories WHERE mind_id = ? AND verified_at IS NULL AND source = ? AND created_at < ? AND (expires_at IS NULL OR expires_at > ?)';
>>>>>>> a97fde903f4f4935205a950e71a00b22e547cc4d
    const params: any[] = [mind.id, 'agent', cutoff, Math.floor(Date.now() / 1000)];
    let nextParamIdx = 5;
    if (opts.category) {
      sql += ` AND category = $${nextParamIdx}`;
      params.push(opts.category);
      nextParamIdx++;
    }
    sql += ' ORDER BY created_at ASC LIMIT ?';
    params.push(MAX_COMPACT_SCAN);

    const { rows: candidateRows } = await pool.query(sql, params);
    const candidates = candidateRows as MemoryRow[];
    if (candidates.length < opts.min_cluster_size) {
      return {
        status: 'no_action',
        message: 'Not enough candidates for compaction',
        candidates: candidates.length,
        min_required: opts.min_cluster_size,
      };
    }

    // 2. Find clusters by tag overlap
    const clusters = findClusters(candidates, opts.min_cluster_size);
    if (clusters.length === 0) {
      return {
        status: 'no_action',
        message: 'No similar memory clusters found above minimum size',
        candidates: candidates.length,
      };
    }

    const limitedClusters = clusters.slice(0, opts.max_clusters);
    const results: any[] = [];
    let totalCompacted = 0;

    // Dry-run path: no DB writes, skip the transaction wrapper.
    if (opts.dry_run) {
      for (const cluster of limitedClusters) {
        const summary = generateSummary(cluster);
        results.push({
          category: cluster[0].category,
          memory_count: cluster.length,
          oldest: cluster[0].created_at,
          newest: cluster[cluster.length - 1].created_at,
          tags: extractCommonTags(cluster),
          summary_preview: summary.slice(0, 200),
          memory_ids: cluster.map(m => m.id),
          action: 'would_compact',
        });
      }
      return {
        status: 'dry_run',
        clusters_processed: results.length,
        memories_compacted: 0,
        candidates_total: candidates.length,
        results,
        _meta: {
          hint: 'Dry run — no changes made. Re-run with dry_run=false to actually compact.',
        },
      };
    }

    // Write path: wrap the cluster-processing loop in a single transaction.
    // For each cluster we do 1 INSERT (summary) + 1 UPDATE (soft-delete the
    // originals). With up to 50 clusters that's 100 fsyncs without the wrap.
    const now = Math.floor(Date.now() / 1000);
    const compactFn = db.transaction(() => {
      for (const cluster of limitedClusters) {
        const summary = generateSummary(cluster);

<<<<<<< HEAD
      await pool.query(
        'INSERT INTO memories (id, mind_id, category, key, content, tags, priority, created_at, updated_at, expires_at, source, confidence, verified_at, verified_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NULL, $10, $11, NULL, NULL)',
        [
          summaryId, mind.id, cluster[0].category,
          summaryKey, summary, tags, 'normal',
          now, now, 'system', 0.7,
        ]
      );

      // Soft-delete (expire) the original memories
      const ids = cluster.map(m => m.id);
      for (const memId of ids) {
        await pool.query('UPDATE memories SET expires_at = $1 WHERE id = $2', [now, memId]);
=======
        // Create summary memory
        const summaryId = randomUUID();
        const tags = JSON.stringify(extractCommonTags(cluster));
        const summaryKey = 'compacted_' + cluster[0].category + '_' + now;

        db.prepare(
          'INSERT INTO memories (id, mind_id, category, key, content, tags, priority, created_at, updated_at, expires_at, source, confidence, verified_at, verified_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL, NULL)',
        ).run(
          summaryId, mind.id, cluster[0].category,
          summaryKey, summary, tags, 'normal',
          now, now, 'system', 0.7,
        );

        // Soft-delete (expire) the original memories — single batched UPDATE
        const ids = cluster.map(m => m.id);
        if (ids.length > 0) {
          const placeholders = ids.map(() => '?').join(',');
          db.prepare(`UPDATE memories SET expires_at = ? WHERE id IN (${placeholders})`)
            .run(now, ...ids);
        }

        results.push({
          category: cluster[0].category,
          memory_count: cluster.length,
          summary_id: summaryId,
          compacted_ids: ids,
          summary_preview: summary.slice(0, 200),
          action: 'compacted',
        });
        totalCompacted += cluster.length;
>>>>>>> a97fde903f4f4935205a950e71a00b22e547cc4d
      }
    });
    compactFn();

    // Fire webhooks AFTER the transaction commits — fire-and-forget, never blocks.
    for (const r of results) {
      notifyWebhooks(mind.id, 'memory.created', {
        id: r.summary_id,
        category: r.category,
        content: r.summary_preview,
        source: 'system',
        compacted_from: r.compacted_ids,
      });
    }

    return {
      status: 'completed',
      clusters_processed: results.length,
      memories_compacted: totalCompacted,
      candidates_total: candidates.length,
      results,
      _meta: {
        hint: 'Compacted ' + totalCompacted + ' memories into ' + results.length + ' summaries.',
      },
    };
  });
}

function findClusters(memories: MemoryRow[], minSize: number): MemoryRow[][] {
  const byCategory = new Map<string, MemoryRow[]>();
  for (const m of memories) {
    if (!byCategory.has(m.category)) byCategory.set(m.category, []);
    byCategory.get(m.category)!.push(m);
  }

  const clusters: MemoryRow[][] = [];
  for (const [, mems] of byCategory) {
    const subClusters = clusterByTags(mems, 2);
    for (const sub of subClusters) {
      if (sub.length >= minSize) {
        clusters.push(sub);
      }
    }
  }
  return clusters;
}

function clusterByTags(memories: MemoryRow[], minCommonTags: number): MemoryRow[][] {
  const parsed = memories.map(m => ({ ...m, tagSet: new Set(parseTags(m.tags)) }));
  const clusters: MemoryRow[][] = [];
  const assigned = new Set<string>();

  for (let i = 0; i < parsed.length; i++) {
    if (assigned.has(parsed[i].id)) continue;
    const cluster: MemoryRow[] = [parsed[i]];
    assigned.add(parsed[i].id);

    for (let j = i + 1; j < parsed.length; j++) {
      if (assigned.has(parsed[j].id)) continue;
      const common = [...parsed[i].tagSet].filter(t => parsed[j].tagSet.has(t));
      if (common.length >= minCommonTags) {
        cluster.push(parsed[j]);
        assigned.add(parsed[j].id);
      }
    }
    clusters.push(cluster);
  }
  return clusters;
}

function parseTags(tagsJson: string): string[] {
  try {
    const arr = JSON.parse(tagsJson);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function extractCommonTags(cluster: MemoryRow[]): string[] {
  if (cluster.length === 0) return [];
  const tagSets = cluster.map(m => new Set(parseTags(m.tags)));
  const common: string[] = [];
  for (const tag of tagSets[0]) {
    if (tagSets.every(s => s.has(tag))) {
      common.push(tag);
    }
  }
  return common;
}

function generateSummary(cluster: MemoryRow[]): string {
  const commonTags = extractCommonTags(cluster);
  const lines = cluster.map((m, i) => {
    const preview = m.content.slice(0, 150).replace(/\n/g, ' ');
    const ellipsis = m.content.length > 150 ? '...' : '';
    return (i + 1) + '. ' + preview + ellipsis;
  });

  return 'Auto-compacted summary of ' + cluster.length + ' similar memories ' +
    '(category: ' + cluster[0].category + ', tags: ' + commonTags.join(', ') + ').\n\n' +
    'Key points:\n' + lines.join('\n') + '\n\n' +
    'Compacted at ' + new Date().toISOString() + ' from ' + cluster.length + ' memories.';
}
