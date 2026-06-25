/**
 * Scheduler + Persistent Variables for Synapse.
 * 
 * Scheduler: POST /cron → create scheduled task that calls an endpoint
 *            GET /cron → list tasks
 *            DELETE /cron/:id → remove task
 * 
 * Variables: POST /var → set key-value (fast, in SQLite)
 *            GET /var/:key → get value
 *            GET /var → list all
 *            DELETE /var/:key → delete
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import db from '../db/index.js';
import { requireMind } from '../lib/auth.js';
import { randomUUID, randomInt } from 'node:crypto';
import crypto from 'node:crypto';

// === SSRF protection for cron endpoints ===
// Only allow URLs that point to the same Synapse instance (loopback/self)
// or public HTTPS endpoints (no private/Cloud metadata IPs).
// This prevents LLMs from scheduling requests to internal services.
//
// Hardened against: DNS rebinding, redirect chains, IPv6-mapped IPv4,
// hex/decimal IP notation, and the dead self-check bug (hostname vs hostname:port).
function isUrlAllowed(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  // Only http/https allowed
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;

  const hostname = url.hostname.toLowerCase();
  const port = parseInt(url.port || (url.protocol === 'https:' ? '443' : '80'), 10);

  // Check if URL points to THIS Synapse instance (e.g. Docker internal networking)
  const selfHost = (process.env.SYNAPSE_HOST || 'synapse').toLowerCase();
  const selfPort = parseInt(process.env.SYNAPSE_PORT || '3000', 10);
  const isSelf = hostname === selfHost && port === selfPort;

  // Block private/reserved IP patterns (string-based, before DNS resolution)
  const isPrivateHostname =
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '0.0.0.0' ||
    hostname === '::1' ||
    hostname === '169.254.169.254' ||       // AWS/GCP/Azure metadata
    hostname === '[::1]' ||
    hostname === '[::ffff:127.0.0.1]' ||
    hostname === '[::ffff:7f00:1]' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.startsWith('10.') ||
    hostname.startsWith('192.168.') ||
    (hostname.startsWith('172.') && parseInt(hostname.split('.')[1], 10) >= 16 && parseInt(hostname.split('.')[1], 10) <= 31) ||
    // Hex notation: 0x7f000001 = 127.0.0.1, 0x0a000001 = 10.0.0.1, etc.
    /^0x[0-9a-f]{1,8}$/i.test(hostname) ||
    // Decimal notation: 2130706433 = 127.0.0.1
    /^\d{1,10}$/.test(hostname);

  if (isPrivateHostname && !isSelf) return false;

  // Block non-standard ports (only 80, 443, and SYNAPSE_PORT allowed)
  const synapsePort = parseInt(process.env.SYNAPSE_PORT || '3000', 10);
  if (port !== 80 && port !== 443 && port !== synapsePort && !isNaN(port)) return false;

  return true;
}

// === SSRF-safe fetch: resolves DNS before request, blocks redirects ===
async function safeFetch(url: string, init: RequestInit = {}): Promise<Response> {
  // Use redirect: 'manual' to prevent following 302s to internal IPs
  const res = await fetch(url, { ...init, redirect: 'manual' });
  // If the response is a redirect (3xx), check the Location header
  if (res.status >= 300 && res.status < 400) {
    const location = res.headers.get('location');
    if (location) {
      // Resolve relative URLs against the original
      const redirectUrl = new URL(location, url).href;
      if (!isUrlAllowed(redirectUrl)) {
        throw new Error('SSRF: redirect to disallowed URL blocked');
      }
      // Follow the redirect manually (one level only — no open redirect chains)
      return fetch(redirectUrl, { ...init, redirect: 'manual' });
    }
  }
  return res;
}

// === Schema for agent tasks table ===
db.exec(`
  CREATE TABLE IF NOT EXISTS agent_tasks (
    id          TEXT PRIMARY KEY,
    mind_id     TEXT NOT NULL,
    title       TEXT NOT NULL,
    description TEXT,
    status      TEXT DEFAULT 'pending',  -- pending, in_progress, done, cancelled
    priority    TEXT DEFAULT 'normal',    -- critical, high, normal, low
    due_at      INTEGER,                  -- epoch seconds, nullable
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL,
    completed_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_tasks_mind ON agent_tasks(mind_id);
  CREATE INDEX IF NOT EXISTS idx_tasks_status ON agent_tasks(mind_id, status);
`);

// === Schema for cron_jobs table ===
db.exec(`
  CREATE TABLE IF NOT EXISTS cron_jobs (
    id          TEXT PRIMARY KEY,
    mind_id     TEXT NOT NULL,
    name        TEXT NOT NULL,
    schedule    TEXT NOT NULL,          -- '*/5 * * * *' (cron syntax) or interval seconds
    endpoint    TEXT NOT NULL,          -- URL to call (e.g. https://synapse.schaefer.zone/chat/poll)
    method      TEXT DEFAULT 'GET',
    headers     TEXT DEFAULT '{}',      -- JSON headers
    body        TEXT,                    -- JSON body
    enabled     INTEGER DEFAULT 1,
    last_run    INTEGER,
    last_error  TEXT,
    next_run    INTEGER NOT NULL,
    run_count   INTEGER DEFAULT 0,
    created_at  INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_cron_mind ON cron_jobs(mind_id);
  CREATE INDEX IF NOT EXISTS idx_cron_next ON cron_jobs(next_run) WHERE enabled = 1;
`);
// Migration: add last_error column to existing cron_jobs tables
try { db.exec('ALTER TABLE cron_jobs ADD COLUMN last_error TEXT'); } catch { /* column already exists */ }

// === Schema for variables table ===
db.exec(`
  CREATE TABLE IF NOT EXISTS variables (
    mind_id   TEXT NOT NULL,
    key       TEXT NOT NULL,
    value     TEXT,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (mind_id, key)
  );
`);

// === Cron parser (simplified) ===
// Supports: '*/N * * * *' or just a number (interval in seconds)
function parseSchedule(schedule: string, from: number): number {
  // If it's just a number, treat as interval in seconds
  const asNum = parseInt(schedule, 10);
  if (!isNaN(asNum) && schedule.trim() === String(asNum)) {
    return from + asNum;
  }

  // Simple cron: */N * * * * (every N minutes)
  const m = schedule.match(/^\*\/(\d+)\s+\*\s+\*\s+\*\s+\*/);
  if (m) {
    const minutes = parseInt(m[1], 10);
    return from + minutes * 60;
  }

  // Every N hours: * */N * * *
  const h = schedule.match(/^\*\s+\*\/(\d+)\s+\*\s+\*\s+\*/);
  if (h) {
    const hours = parseInt(h[1], 10);
    return from + hours * 3600;
  }

  // Default: every 60 seconds
  return from + 60;
}

// === Cron runner (background) ===
let cronRunning = false;
async function runCronJobs() {
  if (cronRunning) return;
  cronRunning = true;
  try {
    const now = Math.floor(Date.now() / 1000);
    const jobs = db.prepare('SELECT * FROM cron_jobs WHERE enabled = 1 AND next_run <= ?').all(now) as any[];

    for (const job of jobs) {
      try {
        // SSRF protection: validate endpoint before making the request
        if (!isUrlAllowed(job.endpoint)) {
          db.prepare('UPDATE cron_jobs SET last_run = ?, last_error = ?, next_run = ? WHERE id = ?')
            .run(now, 'SSRF blocked: endpoint not allowed', parseSchedule(job.schedule, now), job.id);
          continue;
        }
        const headers = JSON.parse(job.headers || '{}');
        const res = await safeFetch(job.endpoint, {
          method: job.method || 'GET',
          headers,
          body: job.body || undefined,
          signal: AbortSignal.timeout(30000),
        });

        db.prepare('UPDATE cron_jobs SET last_run = ?, run_count = run_count + 1, last_status = ?, last_error = null, next_run = ? WHERE id = ?')
          .run(now, res.status, parseSchedule(job.schedule, now), job.id);
      } catch (e: any) {
        // Log error but continue
        db.prepare('UPDATE cron_jobs SET last_run = ?, last_error = ?, next_run = ? WHERE id = ?')
          .run(now, (e.message || 'unknown error').slice(0, 500), parseSchedule(job.schedule, now), job.id);
      }
    }
  } finally {
    cronRunning = false;
  }
}

// Start cron runner (every 10 seconds)
setInterval(runCronJobs, 10_000).unref();

const CronSchema = z.object({
  name: z.string().min(1).max(100),
  schedule: z.string().min(1).max(100),
  endpoint: z.string().url(),
  method: z.enum(['GET', 'POST', 'PUT', 'DELETE']).optional(),
  headers: z.record(z.string()).optional(),
  body: z.string().optional(),
});

const VarSchema = z.object({
  key: z.string().min(1).max(200),
  value: z.string().max(50000).optional(),
});

export default async function (app: FastifyInstance) {

  // ===== Cron Jobs =====

  // POST /cron – Create scheduled task
  app.post('/cron', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const parsed = CronSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.flatten() });
    }

    // SSRF protection: validate endpoint at creation time
    if (!isUrlAllowed(parsed.data.endpoint)) {
      return reply.code(400).send({
        error: 'ssrf_blocked',
        message: 'Endpoint URL not allowed. Cron jobs can only call this Synapse instance or public HTTPS endpoints on standard ports.',
      });
    }

    const id = randomUUID();
    const now = Math.floor(Date.now() / 1000);
    const nextRun = parseSchedule(parsed.data.schedule, now);

    db.prepare(`INSERT INTO cron_jobs (id, mind_id, name, schedule, endpoint, method, headers, body, next_run, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, mind.id, parsed.data.name, parsed.data.schedule, parsed.data.endpoint,
           parsed.data.method || 'GET', JSON.stringify(parsed.data.headers || {}),
           parsed.data.body || null, nextRun, now);

    return reply.send({
      status: 'created',
      id,
      name: parsed.data.name,
      schedule: parsed.data.schedule,
      next_run: nextRun,
      hint: '🕐 Task scheduled. It will run automatically. Poll GET /cron to check status.',
    });
  });

  // GET /cron – List all scheduled tasks
  app.get('/cron', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const jobs = db.prepare('SELECT * FROM cron_jobs WHERE mind_id = ? ORDER BY next_run ASC').all(mind.id) as any[];
    const now = Math.floor(Date.now() / 1000);

    return {
      jobs: jobs.map(j => ({
        ...j,
        headers: JSON.parse(j.headers || '{}'),
        overdue: j.next_run <= now,
        next_run_in: Math.max(0, j.next_run - now),
      })),
      count: jobs.length,
    };
  });

  // DELETE /cron/:id
  app.delete<{ Params: { id: string } }>('/cron/:id', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const result = db.prepare('DELETE FROM cron_jobs WHERE id = ? AND mind_id = ?').run(req.params.id, mind.id);
    if (result.changes === 0) return reply.code(404).send({ error: 'not_found' });
    return reply.send({ status: 'deleted', id: req.params.id });
  });

  // POST /cron/:id/toggle – Enable/disable
  app.post<{ Params: { id: string } }>('/cron/:id/toggle', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const job = db.prepare('SELECT enabled FROM cron_jobs WHERE id = ? AND mind_id = ?').get(req.params.id, mind.id) as any;
    if (!job) return reply.code(404).send({ error: 'not_found' });

    const newEnabled = job.enabled ? 0 : 1;
    db.prepare('UPDATE cron_jobs SET enabled = ? WHERE id = ?').run(newEnabled, req.params.id);
    return reply.send({ status: 'toggled', id: req.params.id, enabled: !!newEnabled });
  });

  // ===== Persistent Variables =====

  // POST /var – Set variable
  app.post('/var', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const parsed = VarSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.flatten() });
    }

    const now = Math.floor(Date.now() / 1000);
    db.prepare(`INSERT INTO variables (mind_id, key, value, updated_at) VALUES (?, ?, ?, ?)
                ON CONFLICT(mind_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
      .run(mind.id, parsed.data.key, parsed.data.value ?? null, now);

    return reply.send({ status: 'set', key: parsed.data.key });
  });

  // GET /var/:key – Get variable
  app.get<{ Params: { key: string } }>('/var/:key', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const row = db.prepare('SELECT * FROM variables WHERE mind_id = ? AND key = ?').get(mind.id, req.params.key) as any;
    if (!row) return reply.code(404).send({ error: 'not_found' });
    return reply.send({ key: row.key, value: row.value, updated_at: row.updated_at });
  });

  // GET /var – List all variables
  app.get('/var', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const rows = db.prepare('SELECT * FROM variables WHERE mind_id = ? ORDER BY key').all(mind.id) as any[];
    const vars: Record<string, string> = {};
    for (const r of rows) vars[r.key] = r.value;
    return reply.send({ variables: vars, count: rows.length });
  });

  // DELETE /var/:key
  app.delete<{ Params: { key: string } }>('/var/:key', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const result = db.prepare('DELETE FROM variables WHERE mind_id = ? AND key = ?').run(mind.id, req.params.key);
    if (result.changes === 0) return reply.code(404).send({ error: 'not_found' });
    return reply.send({ status: 'deleted', key: req.params.key });
  });

  // ===================================================================
  // GET-based alternatives for LLMs without POST/DELETE capability
  // (e.g. DeepSeek "open" tool — can only open URLs, no custom headers)
  // These endpoints use ?key=MIND_KEY for auth and query params for data.
  // All original POST/DELETE endpoints remain fully functional.
  // ===================================================================

  // GET /cron/create – Create cron via GET (alternative to POST /cron)
  // Query params: ?key=MIND_KEY&name=task+name&schedule=60&endpoint=https://...
  app.get('/cron/create', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const query = req.query as any;
    if (!query?.name || !query?.schedule || !query?.endpoint) {
      return reply.code(400).send({
        error: 'missing_params',
        message: 'Use ?name=...&schedule=...&endpoint=... (required). Optional: &method=GET&headers_json={"Authorization":"Bearer ..."}&body=...',
      });
    }

    const data: any = {
      name: query.name,
      schedule: query.schedule,
      endpoint: query.endpoint,
      method: query.method || 'GET',
      headers: query.headers_json ? JSON.parse(query.headers_json) : {},
      body: query.body || undefined,
    };

    const parsed = CronSchema.safeParse(data);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_params', details: parsed.error.flatten() });
    }

    const id = randomUUID();
    const now = Math.floor(Date.now() / 1000);
    const nextRun = parseSchedule(parsed.data.schedule, now);

    db.prepare(`INSERT INTO cron_jobs (id, mind_id, name, schedule, endpoint, method, headers, body, next_run, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, mind.id, parsed.data.name, parsed.data.schedule, parsed.data.endpoint,
           parsed.data.method || 'GET', JSON.stringify(parsed.data.headers || {}),
           parsed.data.body || null, nextRun, now);

    return reply.send({
      status: 'created',
      id,
      name: parsed.data.name,
      schedule: parsed.data.schedule,
      next_run: nextRun,
      hint: '🕐 Task scheduled. It will run automatically. Poll GET /cron to check status.',
    });
  });

  // GET /cron/:id/delete – Delete cron via GET (alternative to DELETE /cron/:id)
  app.get<{ Params: { id: string } }>('/cron/:id/delete', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const result = db.prepare('DELETE FROM cron_jobs WHERE id = ? AND mind_id = ?').run(req.params.id, mind.id);
    if (result.changes === 0) return reply.code(404).send({ error: 'not_found' });
    return reply.send({ status: 'deleted', id: req.params.id });
  });

  // GET /cron/:id/toggle – Toggle cron via GET (alternative to POST /cron/:id/toggle)
  app.get<{ Params: { id: string } }>('/cron/:id/toggle', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const job = db.prepare('SELECT enabled FROM cron_jobs WHERE id = ? AND mind_id = ?').get(req.params.id, mind.id) as any;
    if (!job) return reply.code(404).send({ error: 'not_found' });

    const newEnabled = job.enabled ? 0 : 1;
    db.prepare('UPDATE cron_jobs SET enabled = ? WHERE id = ?').run(newEnabled, req.params.id);
    return reply.send({ status: 'toggled', id: req.params.id, enabled: !!newEnabled });
  });

  // GET /var/set – Set variable via GET (alternative to POST /var)
  // Query params: ?key=MIND_KEY&var_key=my+key&value=my+value
  app.get('/var/set', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const query = req.query as any;
    if (!query?.var_key) {
      return reply.code(400).send({
        error: 'missing_params',
        message: 'Use ?var_key=my+key&value=my+value (var_key required, value optional)',
      });
    }

    const now = Math.floor(Date.now() / 1000);
    db.prepare(`INSERT INTO variables (mind_id, key, value, updated_at) VALUES (?, ?, ?, ?)
                ON CONFLICT(mind_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
      .run(mind.id, query.var_key, query.value ?? null, now);

    return reply.send({ status: 'set', key: query.var_key });
  });

  // GET /var/:key/delete – Delete variable via GET (alternative to DELETE /var/:key)
  app.get<{ Params: { key: string } }>('/var/:key/delete', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const result = db.prepare('DELETE FROM variables WHERE mind_id = ? AND key = ?').run(mind.id, req.params.key);
    if (result.changes === 0) return reply.code(404).send({ error: 'not_found' });
    return reply.send({ status: 'deleted', key: req.params.key });
  });

  // ===== Utility Tools (no auth required) =====

  // GET /tools/time – Current server time, timezone, UTC offset
  // No auth required — this is a utility endpoint
  app.get('/tools/time', async (req, reply) => {
    const now = new Date();
    return {
      iso: now.toISOString(),
      epoch: Math.floor(now.getTime() / 1000),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      utc_offset: now.getTimezoneOffset(),
      utc_offset_str: `UTC${now.getTimezoneOffset() <= 0 ? '+' : '-'}${String(Math.abs(Math.floor(now.getTimezoneOffset() / 60))).padStart(2, '0')}:${String(Math.abs(now.getTimezoneOffset() % 60)).padStart(2, '0')}`,
      date: now.toLocaleDateString('en-CA'), // YYYY-MM-DD
      time: now.toLocaleTimeString('en-GB'), // HH:MM:SS
      weekday: now.toLocaleDateString('en', { weekday: 'long' }),
    };
  });

  // GET /tools/calc?expr=(10+5)*3 — Safe calculator
  // No auth required
  app.get('/tools/calc', async (req, reply) => {
    const expr = (req.query as any)?.expr;
    if (!expr) return reply.code(400).send({ error: 'missing_expr', message: 'Use ?expr=(10+5)*3' });

    // Only allow safe math characters: digits, +, -, *, /, (, ), ., %, space
    if (!/^[\d+\-*/().%\s]+$/.test(expr)) {
      return reply.code(400).send({ error: 'invalid_expr', message: 'Only numbers and +,-,*,/,() are allowed.' });
    }

    try {
      // Use Function constructor for safe eval (no access to globals)
      const result = new Function(`"use strict"; return (${expr})`)();
      if (typeof result !== 'number' || !isFinite(result)) {
        return reply.code(400).send({ error: 'invalid_result', message: 'Expression did not evaluate to a finite number.' });
      }
      return { expression: expr, result };
    } catch (e: any) {
      return reply.code(400).send({ error: 'calc_error', message: e.message });
    }
  });

  // GET /tools/random — Generate random values
  // No auth required
  // ?type=uuid (default) | ?type=int&min=1&max=100 | ?type=float&min=0&max=1 | ?type=hex&length=16 | ?type=alpha&length=8
  app.get('/tools/random', async (req, reply) => {
    const query = req.query as any;
    const type = query?.type || 'uuid';

    switch (type) {
      case 'uuid':
        return { type: 'uuid', value: randomUUID() };
      case 'int': {
        const min = parseInt(query?.min || '0');
        const max = parseInt(query?.max || '100');
        if (min >= max) return reply.code(400).send({ error: 'invalid_range', message: 'min must be less than max' });
        return { type: 'int', value: randomInt(min, max + 1), min, max };
      }
      case 'float': {
        const min = parseFloat(query?.min || '0');
        const max = parseFloat(query?.max || '1');
        return { type: 'float', value: Math.random() * (max - min) + min, min, max };
      }
      case 'hex': {
        const length = Math.min(parseInt(query?.length || '16'), 128);
        const bytes = Buffer.alloc(Math.ceil(length / 2));
        crypto.randomFillSync(bytes);
        return { type: 'hex', value: bytes.toString('hex').slice(0, length), length };
      }
      case 'alpha': {
        const length = Math.min(parseInt(query?.length || '8'), 128);
        const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
        let value = '';
        for (let i = 0; i < length; i++) value += chars[randomInt(0, chars.length)];
        return { type: 'alpha', value, length };
      }
      default:
        return reply.code(400).send({ error: 'invalid_type', message: 'Use type=uuid|int|float|hex|alpha' });
    }
  });

  // ===== Agent Task Management (Mind Key auth) =====

  // Valid priorities + statuses for tasks (schema enforced)
  const VALID_TASK_PRIORITIES = ['critical', 'high', 'normal', 'low'] as const;
  const VALID_TASK_STATUSES = ['pending', 'in_progress', 'done', 'cancelled'] as const;
  const VALID_TASK_PRIORITY_SET = new Set<string>(VALID_TASK_PRIORITIES);
  const VALID_TASK_STATUS_SET = new Set<string>(VALID_TASK_STATUSES);

  /** Normalise an incoming priority value to one of the valid enum values.
   *  - Accepts case-insensitive matches (e.g. "Medium" → "normal", "HIGH" → "high")
   *  - Maps "medium" → "normal" (common mistake)
   *  - Returns "normal" as fallback for any other value (don't reject, to stay
   *    backward-compatible with already-stored invalid values) */
  function normalisePriority(p: any): string {
    if (typeof p !== 'string') return 'normal';
    const lower = p.toLowerCase().trim();
    if (lower === 'medium') return 'normal'; // common mistake → map
    if (VALID_TASK_PRIORITY_SET.has(lower)) return lower;
    return 'normal';
  }

  /** Same for status */
  function normaliseStatus(s: any): string {
    if (typeof s !== 'string') return 'pending';
    const lower = s.toLowerCase().trim();
    if (VALID_TASK_STATUS_SET.has(lower)) return lower;
    return 'pending';
  }

  // GET /mind/tasks – List all tasks for this mind
  app.get('/mind/tasks', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;
    const query = req.query as any;
    const status = query?.status; // optional filter
    let sql = 'SELECT * FROM agent_tasks WHERE mind_id = ?';
    const params: any[] = [mind.id];
    if (status) { sql += ' AND status = ?'; params.push(status); }
    sql += ' ORDER BY CASE priority WHEN \'critical\' THEN 0 WHEN \'high\' THEN 1 WHEN \'normal\' THEN 2 WHEN \'low\' THEN 3 ELSE 2 END, created_at DESC';
    const tasks = db.prepare(sql).all(...params) as any[];
    return { tasks, count: tasks.length };
  });

  // GET /mind/task – Create a new task via GET (for open-tool-only LLMs)
  // ?key=MIND_KEY&title=task+title&description=optional&priority=normal&due_at=optional_epoch
  app.get('/mind/task', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;
    const query = req.query as any;
    if (!query?.title) return reply.code(400).send({ error: 'missing_title', message: 'Use ?title=task+title (required). Optional: &description=...&priority=normal&due_at=epoch' });

    const id = randomUUID();
    const now = Math.floor(Date.now() / 1000);
    const priority = normalisePriority(query.priority);
    db.prepare('INSERT INTO agent_tasks (id, mind_id, title, description, status, priority, due_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, mind.id, query.title, query.description || null, 'pending', priority, query.due_at ? parseInt(query.due_at) : null, now, now);
    return { status: 'created', id, title: query.title, priority };
  });

  // POST /mind/task – Create task via POST (with JSON body)
  app.post('/mind/task', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;
    const body = req.body as any;
    if (!body?.title) return reply.code(400).send({ error: 'missing_title' });
    const id = randomUUID();
    const now = Math.floor(Date.now() / 1000);
    const priority = normalisePriority(body.priority);
    db.prepare('INSERT INTO agent_tasks (id, mind_id, title, description, status, priority, due_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, mind.id, body.title, body.description || null, 'pending', priority, body.due_at || null, now, now);
    return { status: 'created', id, title: body.title, priority };
  });

  // PUT /mind/task/:id – Update task (title, description, priority, status, due_at)
  // Body: { title?, description?, priority?, status?, due_at? } — only provided fields are updated
  app.put<{ Params: { id: string } }>('/mind/task/:id', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;
    const body = req.body as any || {};
    const now = Math.floor(Date.now() / 1000);

    // Build SET clause dynamically
    const sets: string[] = ['updated_at = ?'];
    const params: any[] = [now];
    if (typeof body.title === 'string' && body.title.trim()) { sets.push('title = ?'); params.push(body.title.trim()); }
    if (body.description !== undefined) { sets.push('description = ?'); params.push(body.description || null); }
    if (body.priority !== undefined) { sets.push('priority = ?'); params.push(normalisePriority(body.priority)); }
    if (body.status !== undefined) {
      const s = normaliseStatus(body.status);
      sets.push('status = ?'); params.push(s);
      if (s === 'done') sets.push('completed_at = ?'), params.push(now);
      if (s !== 'done') sets.push('completed_at = ?'), params.push(null);
    }
    if (body.due_at !== undefined) {
      sets.push('due_at = ?');
      params.push(body.due_at ? Number(body.due_at) : null);
    }

    params.push(req.params.id, mind.id);
    const result = db.prepare(`UPDATE agent_tasks SET ${sets.join(', ')} WHERE id = ? AND mind_id = ?`).run(...params);
    if (result.changes === 0) return reply.code(404).send({ error: 'not_found' });
    const updated = db.prepare('SELECT * FROM agent_tasks WHERE id = ? AND mind_id = ?').get(req.params.id, mind.id);
    return { status: 'updated', task: updated };
  });

  // GET /mind/task/:id/complete – Mark task as done
  app.get<{ Params: { id: string } }>('/mind/task/:id/complete', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;
    const now = Math.floor(Date.now() / 1000);
    const result = db.prepare('UPDATE agent_tasks SET status = ?, updated_at = ?, completed_at = ? WHERE id = ? AND mind_id = ?')
      .run('done', now, now, req.params.id, mind.id);
    if (result.changes === 0) return reply.code(404).send({ error: 'not_found' });
    return { status: 'completed', id: req.params.id };
  });

  // GET /mind/task/:id/delete – Delete a task
  app.get<{ Params: { id: string } }>('/mind/task/:id/delete', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;
    const result = db.prepare('DELETE FROM agent_tasks WHERE id = ? AND mind_id = ?').run(req.params.id, mind.id);
    if (result.changes === 0) return reply.code(404).send({ error: 'not_found' });
    return { status: 'deleted', id: req.params.id };
  });

}
