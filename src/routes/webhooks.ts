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
  if (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '0.0.0.0' ||
    hostname === '::1' ||
    hostname === '169.254.169.254' ||
    hostname === '[::1]' ||
    hostname === '[::ffff:127.0.0.1]' ||
    hostname === '[::ffff:7f00:1]' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.startsWith('10.') ||
    hostname.startsWith('192.168.') ||
    (hostname.startsWith('172.') && parseInt(hostname.split('.')[1], 10) >= 16 && parseInt(hostname.split('.')[1], 10) <= 31) ||
    /^0x[0-9a-f]{1,8}$/i.test(hostname) ||
    /^\d{1,10}$/.test(hostname)
  ) {
    return false;
  }
  return true;
}
import db from '../db/index.js';
import { requireMind, requireMindOrUser } from '../lib/auth.js';
import { randomUUID } from 'node:crypto';

// === Schema ===
// Webhooks are registered per MIND (one mind can have multiple webhooks).
// Each webhook filters events by a comma-separated list of event patterns
// (e.g. "memory.*,chat.message_received").
db.exec(`
  CREATE TABLE IF NOT EXISTS webhooks (
    id          TEXT PRIMARY KEY,
    mind_id     TEXT NOT NULL REFERENCES minds(id) ON DELETE CASCADE,
    url         TEXT NOT NULL,
    events      TEXT NOT NULL DEFAULT '*',          -- comma-separated patterns
    secret      TEXT,                                 -- HMAC-SHA256 secret for signing
    enabled     INTEGER DEFAULT 1,
    last_call   INTEGER,                              -- epoch seconds of last call
    last_status INTEGER,                              -- HTTP status of last call
    last_error  TEXT,
    call_count  INTEGER DEFAULT 0,
    fail_count  INTEGER DEFAULT 0,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at  INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX IF NOT EXISTS idx_webhooks_mind ON webhooks(mind_id);
  CREATE INDEX IF NOT EXISTS idx_webhooks_enabled ON webhooks(mind_id, enabled);
`);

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
export function notifyWebhooks(mindId: string, event: WebhookEvent, data: unknown): void {
  try {
    const hooks = db.prepare(
      'SELECT * FROM webhooks WHERE mind_id = ? AND enabled = 1',
    ).all(mindId) as Array<{
      id: string; url: string; events: string; secret: string | null;
    }>;

    for (const hook of hooks) {
      if (!eventMatches(event, hook.events)) continue;
      // Evict oldest calls if cap is reached (backpressure for bulk operations)
      if (pendingCalls.length >= MAX_PENDING_CALLS) {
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

  // HMAC-SHA256 signature if secret is set
  if (call.secret) {
    const { createHmac } = await import('node:crypto');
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

      db.prepare(`
        UPDATE webhooks
        SET last_call = ?, last_status = ?, last_error = NULL,
            call_count = call_count + 1
        WHERE id = ?
      `).run(call.timestamp, res.status, call.webhookId);

      // If webhook returns 410 Gone, disable it automatically
      if (res.status === 410) {
        db.prepare('UPDATE webhooks SET enabled = 0 WHERE id = ?').run(call.webhookId);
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
      db.prepare(`
        UPDATE webhooks
        SET last_call = ?, last_error = ?,
            call_count = call_count + 1${isLastAttempt ? ', fail_count = fail_count + 1' : ''}
        WHERE id = ?
      `).run(call.timestamp, `${isLastAttempt ? '' : `attempt ${attempt + 1}/${MAX_RETRIES}: `}${err.message?.slice(0, 500)}`, call.webhookId);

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

// === Hook into existing Synapse operations ===
// We need to call notifyWebhooks() at the right places. Since we can't modify
// storeMemory/sendChatMessage directly without risk, we use the audit log:
// writeAudit() is already called for every state-changing operation.
// We wrap writeAudit to also fire webhooks.

// Save reference to original writeAudit
const originalWriteAudit = db.prepare.bind(db);

// Note: We don't wrap writeAudit here because the hook needs to be added in
// db/index.ts. Instead, we expose notifyWebhooks and let db/index.ts call it.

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
    const count = (db.prepare('SELECT COUNT(*) as c FROM webhooks WHERE mind_id = ?').get(mind.id) as any).c;
    if (count >= 20) {
      return reply.code(429).send({
        error: 'webhook_limit_reached',
        message: `Maximum 20 webhooks per mind. Delete unused ones first. Current: ${count}`,
        count,
      });
    }

    const id = randomUUID();
    const now = Math.floor(Date.now() / 1000);
    db.prepare(`
      INSERT INTO webhooks (id, mind_id, url, events, secret, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, mind.id, parsed.data.url, parsed.data.events, parsed.data.secret || null, now, now);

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

    const hooks = db.prepare(
      'SELECT id, url, events, enabled, last_call, last_status, last_error, call_count, fail_count, created_at FROM webhooks WHERE mind_id = ? ORDER BY created_at DESC',
    ).all(mind.id) as any[];

    return {
      webhooks: hooks.map((h) => ({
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

    const hook = db.prepare(
      'SELECT * FROM webhooks WHERE id = ? AND mind_id = ?',
    ).get(req.params.id, mind.id) as any;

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

    const existing = db.prepare('SELECT id FROM webhooks WHERE id = ? AND mind_id = ?').get(req.params.id, mind.id);
    if (!existing) return reply.code(404).send({ error: 'not_found' });

    // Security: validate URL if being updated (SSRF protection)
    if (parsed.data.url !== undefined && !isWebhookUrlAllowed(parsed.data.url)) {
      return reply.code(400).send({ error: 'invalid_url', message: 'Webhook URL must be a public HTTP/HTTPS endpoint. Private/internal IPs are not allowed.' });
    }

    const updates: string[] = [];
    const values: any[] = [];
    if (parsed.data.url !== undefined) { updates.push('url = ?'); values.push(parsed.data.url); }
    if (parsed.data.events !== undefined) { updates.push('events = ?'); values.push(parsed.data.events); }
    if (parsed.data.secret !== undefined) { updates.push('secret = ?'); values.push(parsed.data.secret); }
    if (parsed.data.enabled !== undefined) { updates.push('enabled = ?'); values.push(parsed.data.enabled ? 1 : 0); }
    updates.push('updated_at = ?');
    values.push(Math.floor(Date.now() / 1000));
    values.push(req.params.id);

    db.prepare(`UPDATE webhooks SET ${updates.join(', ')} WHERE id = ?`).run(...values);

    const updated = db.prepare('SELECT * FROM webhooks WHERE id = ?').get(req.params.id) as any;
    updated.enabled = !!updated.enabled;
    return updated;
  });

  // DELETE /webhooks/:id — delete a webhook
  app.delete<{ Params: { id: string } }>('/webhooks/:id', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const result = db.prepare('DELETE FROM webhooks WHERE id = ? AND mind_id = ?').run(req.params.id, mind.id);
    if (result.changes === 0) return reply.code(404).send({ error: 'not_found' });
    return { status: 'deleted', id: req.params.id };
  });

  // POST /webhooks/:id/test — send a test event to the webhook
  app.post<{ Params: { id: string } }>('/webhooks/:id/test', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const hook = db.prepare('SELECT * FROM webhooks WHERE id = ? AND mind_id = ?').get(req.params.id, mind.id) as any;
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

    const updated = db.prepare('SELECT last_status, last_error, call_count, fail_count FROM webhooks WHERE id = ?').get(req.params.id) as any;
    return {
      status: 'test_sent',
      id: req.params.id,
      ...updated,
    };
  });
}
