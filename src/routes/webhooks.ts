/**
 * Webhook system for Synapse.
 *
 * Allows external services (like synapse-mcp) to register HTTP endpoints
 * that get called when memories, tasks, or chat messages change.
 *
 * Architecture: Fire-and-forget. Webhooks are called asynchronously after
 * the database transaction commits. Failures are logged but don't block
 * the original operation.
 *
 * See ADR: docs/adr/0005-webhook-retry-strategy.md (planned)
 */

import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { createHmac } from 'node:crypto';

// === SSRF protection for webhook URLs ===
// Webhooks are outbound-only (no self-referencing needed), so all private IPs are blocked.
function isWebhookUrlAllowed(urlStr: string): boolean {
  let url: URL;
  try {
    url = new URL(urlStr);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  const hostname = url.hostname.toLowerCase();
  // Block all private/reserved patterns (including IPv6, hex, decimal notation)
  // Also block full 169.254.0.0/16 (link-local), 100.64.0.0/10 (CGNAT), 198.18.0.0/15 (benchmark)
  if (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '0.0.0.0' ||
    hostname === '::1' ||
    hostname.startsWith('169.254.') ||       // Full link-local range (was only .169.254)
    hostname === '[::1]' ||
    hostname === '[::ffff:127.0.0.1]' ||
    hostname === '[::ffff:7f00:1]' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.startsWith('10.') ||
    hostname.startsWith('192.168.') ||
    (hostname.startsWith('172.') && parseInt(hostname.split('.')[1], 10) >= 16 && parseInt(hostname.split('.')[1], 10) <= 31) ||
    (hostname.startsWith('100.') && parseInt(hostname.split('.')[1], 10) >= 64 && parseInt(hostname.split('.')[1], 10) <= 127) ||  // CGNAT
    (hostname.startsWith('198.') && (parseInt(hostname.split('.')[1], 10) === 18 || parseInt(hostname.split('.')[1], 10) === 19)) ||  // Benchmark
    /^0x[0-9a-f]{1,8}$/i.test(hostname) ||
    /^\d{1,10}$/.test(hostname)
  ) {
    return false;
  }
  // Block self-referencing (prevent circular webhook triggers)
  const selfHost = (process.env.SYNAPSE_HOST || 'synapse').toLowerCase();
  if (hostname === selfHost || hostname.endsWith('.' + selfHost)) return false;
  return true;
}
import { pool } from '../db/index.js';
import { requireMind, requireMindOrUser } from '../lib/auth.js';
import { randomUUID } from 'node:crypto';

// === Schema ===
// (The webhooks table is created by schema-postgres.sql on startup, so the
// in-route CREATE TABLE is no longer needed.)

// === Event types ===
export type WebhookEvent =
  | 'memory.created'
  | 'memory.updated'
  | 'memory.deleted'
  | 'memory.verified'
  | 'memory.unverified'
  | 'task.created'
  | 'task.updated'
  | 'task.completed'
  | 'chat.message_received'
  | 'chat.message_sent';

const ALL_EVENTS: WebhookEvent[] = [
  'memory.created', 'memory.updated', 'memory.deleted',
  'memory.verified', 'memory.unverified',
  'task.created', 'task.updated', 'task.completed',
  'chat.message_received', 'chat.message_sent',
];

// === Pattern matching ===

/** Check if an event matches a webhook's event pattern list. */
function eventMatches(event: WebhookEvent, patterns: string): boolean {
  if (!patterns || patterns === '*') return true;
  const patternList = patterns.split(',').map((p) => p.trim()).filter(Boolean);
  for (const pattern of patternList) {
    if (pattern === '*') return true;
    if (pattern === event) return true;
    // Glob match: "memory.*" matches "memory.created"
    if (pattern.endsWith('.*') && event.startsWith(pattern.slice(0, -1))) {
      return true;
    }
  }
  return false;
}

// === Webhook dispatch (fire-and-forget) ===

/** Pending webhook calls (processed in background). */
interface PendingCall {
  webhookId: string;
  mindId: string;
  url: string;
  secret: string | null;
  event: WebhookEvent;
  data: unknown;
  timestamp: number;
}

const pendingCalls: PendingCall[] = [];
const MAX_PENDING_CALLS = 5000;
let processorRunning = false;

/** Notify all webhooks for a mind about an event. Called from storeMemory, etc. */
export async function notifyWebhooks(mindId: string, event: WebhookEvent, data: unknown): Promise<void> {
  try {
    const { rows: hooks } = await pool.query(
      'SELECT * FROM webhooks WHERE mind_id = $1 AND enabled = 1',
      [mindId]
    ) as { rows: Array<{ id: string; url: string; events: string; secret: string | null }> };

    for (const hook of hooks) {
      if (!eventMatches(event, hook.events)) continue;
      // Evict oldest calls if cap is reached (backpressure for bulk operations)
      if (pendingCalls.length >= MAX_PENDING_CALLS) {
        console.warn('[webhooks] pending call evicted due to backpressure (max pending: 5000)');
        pendingCalls.shift();
      }
      pendingCalls.push({
        webhookId: hook.id,
        mindId,
        url: hook.url,
        secret: hook.secret,
        event,
        data,
        timestamp: Math.floor(Date.now() / 1000),
      });
    }

    // Start processor if not running
    if (pendingCalls.length > 0 && !processorRunning) {
      processPendingCalls().catch((e) => {
        console.error('[webhooks] processor error:', e);
        processorRunning = false;
      });
    }
  } catch (e) {
    console.error('[webhooks] notifyWebhooks error:', e);
  }
}

/** Background processor: calls each webhook with retry on failure. */
async function processPendingCalls(): Promise<void> {
  processorRunning = true;
  while (pendingCalls.length > 0) {
    const call = pendingCalls.shift()!;
    await callWebhook(call);
  }
  processorRunning = false;
}

/** SSRF-safe fetch for webhook dispatch: blocks redirect chains to internal IPs. */
async function webhookSafeFetch(url: string, init: RequestInit = {}): Promise<Response> {
  // Use redirect: 'manual' to prevent following 302s to internal IPs
  const res = await fetch(url, { ...init, redirect: 'manual' });
  // If the response is a redirect (3xx), check the Location header
  if (res.status >= 300 && res.status < 400) {
    const location = res.headers.get('location');
    if (location) {
      const redirectUrl = new URL(location, url).href;
      if (!isWebhookUrlAllowed(redirectUrl)) {
        throw new Error('SSRF: webhook redirect to disallowed URL blocked');
      }
      // Follow the redirect manually (one level only — no open redirect chains)
      return fetch(redirectUrl, { ...init, redirect: 'manual' });
    }
  }
  return res;
}

/** Call a single webhook URL with the event payload. Retries on transient failures. */
async function callWebhook(call: PendingCall): Promise<void> {
  const body = JSON.stringify({
    event: call.event,
    mind_id: call.mindId,
    timestamp: call.timestamp,
    data: call.data,
  });

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'synapse-webhook/1.0',
  };

  // HMAC-SHA256 signature if secret is set (E3-12: hoisted from dynamic import)
  if (call.secret) {
    const sig = createHmac('sha256', call.secret).update(body).digest('hex');
    headers['X-Synapse-Signature'] = `sha256=${sig}`;
  }

  const MAX_RETRIES = 3;
  const BASE_DELAY_MS = 1000; // 1s, 2s, 4s

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const res = await webhookSafeFetch(call.url, {
        method: 'POST',
        headers,
        body,
        signal: AbortSignal.timeout(10000), // 10s timeout
      });

      await pool.query(
        `UPDATE webhooks
        SET last_call = $1, last_status = $2, last_error = NULL,
            call_count = call_count + 1
        WHERE id = $3`,
        [call.timestamp, res.status, call.webhookId]
      );

      // If webhook returns 410 Gone, disable it automatically
      if (res.status === 410) {
        await pool.query('UPDATE webhooks SET enabled = 0 WHERE id = $1', [call.webhookId]);
        console.log(`[webhooks] auto-disabled webhook ${call.webhookId} (410 Gone)`);
      }

      // 4xx (except 429) = client error, don't retry
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        return;
      }

      // 2xx or 429 = success (or rate-limited, which we don't retry aggressively)
      return;
    } catch (err: any) {
      const isLastAttempt = attempt >= MAX_RETRIES;
      const errorMsg = `${isLastAttempt ? '' : `attempt ${attempt + 1}/${MAX_RETRIES}: `}${err.message?.slice(0, 500)}`;
      if (isLastAttempt) {
        await pool.query(
          `UPDATE webhooks
          SET last_call = $1, last_error = $2,
              call_count = call_count + 1, fail_count = fail_count + 1
          WHERE id = $3`,
          [call.timestamp, errorMsg, call.webhookId]
        );
      } else {
        await pool.query(
          `UPDATE webhooks
          SET last_call = $1, last_error = $2,
              call_count = call_count + 1
          WHERE id = $3`,
          [call.timestamp, errorMsg, call.webhookId]
        );
      }

      if (isLastAttempt) {
        console.error(`[webhooks] call to ${call.url} failed after ${MAX_RETRIES + 1} attempts:`, err.message);
        return;
      }

      // Exponential backoff before retry
      const delay = BASE_DELAY_MS * Math.pow(2, attempt);
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
}

// === HTTP routes ===

const CreateWebhookSchema = z.object({
  url: z.string().url(),
  events: z.string().default('*'),
  secret: z.string().min(8).max(256).optional(),
});

const UpdateWebhookSchema = z.object({
  url: z.string().url().optional(),
  events: z.string().optional(),
  secret: z.string().min(8).max(256).nullable().optional(),
  enabled: z.boolean().optional(),
});

export default async function webhookRoutes(app: FastifyInstance) {
  // POST /webhooks — register a new webhook
  app.post('/webhooks', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const parsed = CreateWebhookSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.flatten() });
    }

    // Security: validate URL is not pointing to internal services (SSRF protection)
    if (!isWebhookUrlAllowed(parsed.data.url)) {
      return reply.code(400).send({ error: 'invalid_url', message: 'Webhook URL must be a public HTTP/HTTPS endpoint. Private/internal IPs are not allowed.' });
    }

    // Rate limit: max 20 webhooks per mind to prevent abuse
    const { rows: countRows } = await pool.query('SELECT COUNT(*) as c FROM webhooks WHERE mind_id = $1', [mind.id]);
    const count = parseInt(countRows[0].c, 10);
    if (count >= 20) {
      return reply.code(429).send({
        error: 'webhook_limit_reached',
        message: `Maximum 20 webhooks per mind. Delete unused ones first. Current: ${count}`,
        count,
      });
    }

    const id = randomUUID();
    const now = Math.floor(Date.now() / 1000);
    await pool.query(
      `INSERT INTO webhooks (id, mind_id, url, events, secret, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, mind.id, parsed.data.url, parsed.data.events, parsed.data.secret || null, now, now]
    );

    return reply.code(201).send({
      id,
      mind_id: mind.id,
      url: parsed.data.url,
      events: parsed.data.events,
      enabled: true,
      created_at: now,
      _meta: {
        hint: '🔔 Webhook registered. You will receive POST requests for matching events.',
        events_available: ALL_EVENTS,
      },
    });
  });

  // GET /webhooks — list all webhooks for the current mind
  app.get('/webhooks', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const { rows: hooks } = await pool.query(
      'SELECT id, url, events, enabled, last_call, last_status, last_error, call_count, fail_count, created_at FROM webhooks WHERE mind_id = $1 ORDER BY created_at DESC',
      [mind.id]
    );

    return {
      webhooks: hooks.map((h: any) => ({
        ...h,
        enabled: !!h.enabled,
      })),
      count: hooks.length,
    };
  });

  // GET /webhooks/:id — get a single webhook
  app.get<{ Params: { id: string } }>('/webhooks/:id', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const { rows } = await pool.query(
      'SELECT id, mind_id, url, events, enabled, created_at, updated_at FROM webhooks WHERE id = $1 AND mind_id = $2',
      [req.params.id, mind.id]
    );
    const hook = rows[0] as any;

    if (!hook) return reply.code(404).send({ error: 'not_found' });
    hook.enabled = !!hook.enabled;
    return hook;
  });

  // PUT /webhooks/:id — update a webhook
  app.put<{ Params: { id: string } }>('/webhooks/:id', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const parsed = UpdateWebhookSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.flatten() });
    }

    const { rows: existingRows } = await pool.query(
      'SELECT id FROM webhooks WHERE id = $1 AND mind_id = $2',
      [req.params.id, mind.id]
    );
    if (existingRows.length === 0) return reply.code(404).send({ error: 'not_found' });

    // Security: validate URL if being updated (SSRF protection)
    if (parsed.data.url !== undefined && !isWebhookUrlAllowed(parsed.data.url)) {
      return reply.code(400).send({ error: 'invalid_url', message: 'Webhook URL must be a public HTTP/HTTPS endpoint. Private/internal IPs are not allowed.' });
    }

    const updates: string[] = [];
    const values: any[] = [];
    let nextParamIdx = 1;
    if (parsed.data.url !== undefined) { updates.push(`url = $${nextParamIdx}`); values.push(parsed.data.url); nextParamIdx++; }
    if (parsed.data.events !== undefined) { updates.push(`events = $${nextParamIdx}`); values.push(parsed.data.events); nextParamIdx++; }
    if (parsed.data.secret !== undefined) { updates.push(`secret = $${nextParamIdx}`); values.push(parsed.data.secret); nextParamIdx++; }
    if (parsed.data.enabled !== undefined) { updates.push(`enabled = $${nextParamIdx}`); values.push(parsed.data.enabled ? 1 : 0); nextParamIdx++; }
    updates.push(`updated_at = $${nextParamIdx}`);
    values.push(Math.floor(Date.now() / 1000));
    nextParamIdx++;
    values.push(req.params.id);

    await pool.query(`UPDATE webhooks SET ${updates.join(', ')} WHERE id = $${nextParamIdx}`, values);

    const { rows: updatedRows } = await pool.query('SELECT id, mind_id, url, events, enabled, created_at, updated_at FROM webhooks WHERE id = $1', [req.params.id]); // D3-3: exclude secret
    const updated = updatedRows[0] as any;
    updated.enabled = !!updated.enabled;
    return updated;
  });

  // DELETE /webhooks/:id — delete a webhook
  app.delete<{ Params: { id: string } }>('/webhooks/:id', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const result = await pool.query('DELETE FROM webhooks WHERE id = $1 AND mind_id = $2', [req.params.id, mind.id]);
    if (result.rowCount === 0) return reply.code(404).send({ error: 'not_found' });
    return { status: 'deleted', id: req.params.id };
  });

  // POST /webhooks/:id/test — send a test event to the webhook
  app.post<{ Params: { id: string } }>('/webhooks/:id/test', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const { rows } = await pool.query('SELECT * FROM webhooks WHERE id = $1 AND mind_id = $2', [req.params.id, mind.id]);
    const hook = rows[0] as any;
    if (!hook) return reply.code(404).send({ error: 'not_found' });

    // Fire test event directly (bypass pattern matching)
    await callWebhook({
      webhookId: hook.id,
      mindId: mind.id,
      url: hook.url,
      secret: hook.secret,
      event: 'memory.created' as WebhookEvent,
      data: { test: true, message: 'This is a test webhook call from Synapse' },
      timestamp: Math.floor(Date.now() / 1000),
    });

    const { rows: updatedRows } = await pool.query('SELECT last_status, last_error, call_count, fail_count FROM webhooks WHERE id = $1', [req.params.id]);
    const updated = updatedRows[0] as any;
    return {
      status: 'test_sent',
      id: req.params.id,
      ...updated,
    };
  });
}
