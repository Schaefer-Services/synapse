/**
 * Memory Visualization API — graph data for memory relationships.
 *
 * Returns memory graph data suitable for visualization in a frontend
 * (e.g. D3.js, Cytoscape.js, react-force-graph).
 *
 * Nodes = memories, edges = shared tags between memories.
 * Useful for: discovering hidden connections, finding clusters,
 * exploring the mind's structure.
 */

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool } from '../db/index.js';
import { requireMind } from '../lib/auth.js';

const GraphSchema = z.object({
  // Maximum number of nodes to return (default 200, max 1000)
  // z.coerce.number() accepts string query params ("200") and parses them
  max_nodes: z.coerce.number().int().min(10).max(1000).default(200),
  // Only include memories from these categories
  category: z.enum([
    'identity', 'preference', 'fact', 'project',
    'skill', 'mistake', 'context', 'note', 'credentials', 'task_state',
  ]).optional(),
  // Only include memories with this tag
  tag: z.string().optional(),
  // Min confidence threshold (default 0 = include all)
  min_confidence: z.coerce.number().min(0).max(1).default(0),
  // Include edges (shared tags between memories)
  // Accept "true"/"false" strings OR real booleans (z.coerce.boolean() doesn't
  // handle "false" properly — it coerces any non-empty string to true).
  // Use a preprocess that converts "false"/"0"/"" → false, anything else → true.
  include_edges: z.preprocess((v) => {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'string') return !(v === 'false' || v === '0' || v === '');
    return Boolean(v);
  }, z.boolean().default(true)),
  // Only include edges with at least N shared tags
  min_shared_tags: z.coerce.number().int().min(1).max(10).default(1),
});

export default async function visualizationRoutes(app: FastifyInstance) {
  // GET /memory/graph — graph data for visualization
  app.get('/memory/graph', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;

    const parsed = GraphSchema.safeParse(req.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_params', details: parsed.error.flatten() });
    }
    const opts = parsed.data;

    // Fetch memories
    let sql = 'SELECT id, category, key, content, tags, priority, source, confidence, verified_at, created_at FROM memories WHERE mind_id = $1 AND confidence >= $2';
    const params: any[] = [mind.id, opts.min_confidence];
    let nextParamIdx = 3;
    if (opts.category) {
      sql += ` AND category = $${nextParamIdx}`;
      params.push(opts.category);
      nextParamIdx++;
    }
    sql += ` ORDER BY created_at DESC LIMIT $${nextParamIdx}`;
    params.push(opts.max_nodes);

    const { rows: memories } = await pool.query(sql, params);

    // Filter by tag if specified
    const filteredMemories = opts.tag
      ? memories.filter((m: any) => {
          const tags = m.tags || [];
          return Array.isArray(tags) && tags.includes(opts.tag);
        })
      : memories;

    // Build nodes
    const nodes = filteredMemories.map((m: any) => {
      const tags: string[] = Array.isArray(m.tags) ? m.tags : [];
      return {
        id: m.id,
        category: m.category,
        key: m.key,
        title: m.content.slice(0, 80) + (m.content.length > 80 ? '...' : ''),
        content_length: m.content.length,
        tags,
        priority: m.priority,
        source: m.source,
        confidence: m.confidence,
        verified: !!m.verified_at,
        created_at: m.created_at,
      };
    });

    // Build edges (memories that share tags)
    let edges: any[] = [];
    const MAX_EDGES = 5000;
    if (opts.include_edges) {
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const common = nodes[i].tags.filter((t: string) => nodes[j].tags.includes(t));
          if (common.length >= opts.min_shared_tags) {
            edges.push({
              source: nodes[i].id,
              target: nodes[j].id,
              shared_tags: common,
              weight: common.length,
            });
          }
        }
      }
    }

    // B-6: Check if edges were truncated
    let edgesTruncated = false;
    const originalEdgeCount = edges.length; // B3-5: save before truncation for accurate warning
    if (edges.length > MAX_EDGES) {
      edges = edges.slice(0, MAX_EDGES);
      edgesTruncated = true;
    }

    // Compute graph statistics
    const categories = new Map<string, number>();
    const tagFrequency = new Map<string, number>();
    for (const node of nodes) {
      categories.set(node.category, (categories.get(node.category) || 0) + 1);
      for (const tag of node.tags) {
        tagFrequency.set(tag, (tagFrequency.get(tag) || 0) + 1);
      }
    }

    // Find connected components (clusters)
    const adjacency = new Map<string, Set<string>>();
    for (const node of nodes) adjacency.set(node.id, new Set());
    for (const edge of edges) {
      adjacency.get(edge.source)?.add(edge.target);
      adjacency.get(edge.target)?.add(edge.source);
    }
    const visited = new Set<string>();
    const components: string[][] = [];
    for (const node of nodes) {
      if (visited.has(node.id)) continue;
      const component: string[] = [];
      const queue = [node.id];
      while (queue.length > 0) {
        const id = queue.shift()!;
        if (visited.has(id)) continue;
        visited.add(id);
        component.push(id);
        for (const neighbor of adjacency.get(id) || []) {
          if (!visited.has(neighbor)) queue.push(neighbor);
        }
      }
      components.push(component);
    }

    return {
      mind: { id: mind.id, name: mind.name },
      nodes,
      edges,
      stats: {
        node_count: nodes.length,
        edge_count: edges.length,
        density: nodes.length > 1 ? (2 * edges.length) / (nodes.length * (nodes.length - 1)) : 0,
        categories: Object.fromEntries(categories),
        top_tags: Array.from(tagFrequency.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 20)
          .map(([tag, count]) => ({ tag, count })),
        connected_components: components.length,
        largest_component_size: components.length > 0 ? Math.max(...components.map(c => c.length)) : 0,
        isolated_nodes: nodes.length - components.reduce((sum, c) => sum + (c.length > 1 ? c.length : 0), 0),
      },
      _meta: {
        hint: 'Graph data for memory visualization. Use nodes/edges to render in D3.js, Cytoscape.js, or similar.',
        format: 'compatible with D3 force-directed graph',
        ...(edgesTruncated ? { warning: `Edges truncated to ${MAX_EDGES} (out of ${originalEdgeCount} total). Use a smaller max_nodes or higher min_shared_tags.` } : {}),
      },
    };
  });

  // GET /memory/tags — list all tags with frequency
  app.get('/memory/tags', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;

    // E2-9: SQL-side tag frequency count using jsonb_array_elements_text() instead of
    // loading up to 100K full memory rows into JS.
    // F2-1 fix: tags column is JSONB, not text[] — unnest() does not work on JSONB.
    // Use jsonb_array_elements_text() and jsonb_array_length() instead.
    const { rows } = await pool.query(
      `SELECT tag, COUNT(*) AS count
       FROM (
         SELECT jsonb_array_elements_text(tags) AS tag
         FROM memories
         WHERE mind_id = $1 AND tags IS NOT NULL AND jsonb_array_length(tags) > 0
       ) sub
       GROUP BY tag
       ORDER BY count DESC
       LIMIT 500`,
      [mind.id]
    );

    return {
      tags: rows.map((r: any) => ({ tag: r.tag, count: Number(r.count) })),
      count: rows.length,
      // Backwards compat: scanned_memories is no longer available since
      // we don't scan individual rows anymore. Set to -1 to signal
      // "approximate" to callers.
      total_memories: -1,
      scanned_memories: -1,
    };
  });

  // GET /memory/timeline — memories grouped by time period
  app.get('/memory/timeline', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;

    // Accept any period string from the client. Known values map to a
    // tailored Postgres `to_char` format; unknown values fall back to the
    // default YYYY-MM-DD format while the original period label is echoed
    // back in the response. This keeps the endpoint lenient (always 200)
    // rather than rejecting unsupported periods with a 400.
    const TimelinePeriodSchema = z.object({
      period: z.string().default('day'),
    });
    const periodParsed = TimelinePeriodSchema.safeParse(req.query);
    const period = periodParsed.success && periodParsed.data.period
      ? periodParsed.data.period
      : 'day';
    let pgFormat: string;
    switch (period) {
      case 'hour': pgFormat = 'YYYY-MM-DD HH24":00"'; break;
      case 'day': pgFormat = 'YYYY-MM-DD'; break;
      case 'week': pgFormat = 'YYYY-"W"IW'; break;
      case 'month': pgFormat = 'YYYY-MM'; break;
      case 'year': pgFormat = 'YYYY'; break;
      default: pgFormat = 'YYYY-MM-DD';
    }

    const { rows: timeline } = await pool.query(
      `SELECT to_char(to_timestamp(created_at), $1) as period,
             COUNT(*) as count,
             string_agg(DISTINCT category, ',') as categories
      FROM memories
      WHERE mind_id = $2
      GROUP BY period
      ORDER BY period DESC
      LIMIT 365`,
      [pgFormat, mind.id]
    );

    return {
      period,
      timeline: timeline.map((t: any) => ({
        period: t.period,
        count: t.count,
        categories: t.categories ? t.categories.split(',') : [],
      })),
      total_periods: timeline.length,
    };
  });
}
