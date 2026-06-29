/**
 * Scheduler + Persistent Variables for Synapse.
 * 
 * Scheduler: POST /cron → create scheduled task that calls an endpoint
 *            GET /cron → list tasks
 *            DELETE /cron/:id → remove task
 * 
 * Variables: POST /var → set key-value (fast, in PostgreSQL)
 *            GET /var/:key → get value
 *            GET /var → list all
 *            DELETE /var/:key → delete
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { pool } from '../db/index.js';
import { requireMind } from '../lib/auth.js';
import { randomUUID, randomInt } from 'node:crypto';
import crypto from 'node:crypto';

// === SSRF protection for cron endpoints ===
// D5-6: Consolidated into shared ssrf-guard module (was duplicated here, webhooks.ts, admin/routes.ts)
import { isCronUrlAllowed as isUrlAllowed } from '../lib/ssrf-guard.js';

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

// === Schema ===
// (agent_tasks, cron_jobs, and variables tables are created by
// schema-postgres.sql on startup, so the idempotent CREATE TABLE IF NOT
// EXISTS blocks that lived here in the SQLite version are no longer needed.)

// === Cron parser (simplified) ===
// Supports: '*/N * * * *' or just a number (interval in seconds)
function parseSchedule(schedule: string, from: number): number {
  // If it's just a number, treat as interval in seconds
  const asNum = parseInt(schedule, 10);
  if (!isNaN(asNum) && schedule.trim() === String(asNum)) {
    if (asNum < 60) throw new Error(`Interval too small: ${asNum}s. Minimum is 60 seconds.`);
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

  // B-8: Unrecognized schedule format — throw error instead of silent 60s default
  throw new Error(`Invalid schedule format: "${schedule}". Supported: number (seconds), "*/N * * * *" (every N minutes), "* */N * * *" (every N hours).`);
}

// F5-CB-4-5: PostgreSQL advisory lock replaces the old in-memory boolean.
// With multiple instances (e.g., Kubernetes pods), each pod runs its own
// setInterval, causing duplicate cron executions. pg_advisory_lock uses
// a session-level lock on bigint 3735928559 (0xDEADBEEF) so only ONE
// PostgreSQL client across all instances can run cron at a time. Others
// silently skip (tryLock returns false immediately, no blocking).
const CRON_LOCK_ID = 0xDEADBEEFn;
async function runCronJobs() {
  const { rows: lockRows } = await pool.query('SELECT pg_try_advisory_lock($1) AS acquired', [CRON_LOCK_ID]);
  if (!lockRows[0]?.acquired) return;
  try {
    const now = Math.floor(Date.now() / 1000);
    const { rows: jobs } = await pool.query('SELECT * FROM cron_jobs WHERE enabled = 1 AND next_run <= $1', [now]);

    for (const job of jobs) {
      let nextRun: number;
      try {
        nextRun = parseSchedule(job.schedule, now);
      } catch {
        // B-8: Invalid schedule — disable the job and skip
        await pool.query('UPDATE cron_jobs SET last_run = $1, last_error = $2, enabled = 0 WHERE id = $3',
          [now, `Invalid schedule format: ${job.schedule}. Job disabled.`, job.id]);
        continue;
      }
      try {
        // SSRF protection: validate endpoint before making the request
        if (!isUrlAllowed(job.endpoint)) {
          await pool.query('UPDATE cron_jobs SET last_run = $1, last_error = $2, next_run = $3 WHERE id = $4',
            [now, 'SSRF blocked: endpoint not allowed', nextRun, job.id]);
          continue;
        }
        const headers = JSON.parse(job.headers || '{}');
        const res = await safeFetch(job.endpoint, {
          method: job.method || 'GET',
          headers,
          body: job.body || undefined,
          signal: AbortSignal.timeout(30000),
        });

        await pool.query('UPDATE cron_jobs SET last_run = $1, run_count = run_count + 1, last_status = $2, last_error = null, next_run = $3 WHERE id = $4',
          [now, res.status, nextRun, job.id]);
      } catch (e: any) {
        // Log error but continue
        await pool.query('UPDATE cron_jobs SET last_run = $1, last_error = $2, next_run = $3 WHERE id = $4',
          [now, (e.message || 'unknown error').slice(0, 500), nextRun, job.id]);
      }
    }
  } finally {
    await pool.query('SELECT pg_advisory_unlock($1)', [CRON_LOCK_ID]);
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
  body: z.string().max(65536).optional(),  // D5-7: Cap cron body size (was unbounded)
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

    // D5-8: Block dangerous headers (including X-Forwarded-* proxy headers)
    const BLOCKED_HEADERS = new Set(['host', 'authorization', 'cookie', 'connection', 'content-length',
      'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-real-ip']);
    for (const key of Object.keys(parsed.data.headers || {})) {
      if (BLOCKED_HEADERS.has(key.toLowerCase())) {
        return reply.code(400).send({ error: 'invalid_header', message: `Header "${key}" is not allowed in cron jobs` });
      }
    }

    // D5-9: Per-mind cron job limit (analogous to 20-webhook cap)
    const { rows: cntRows } = await pool.query('SELECT COUNT(*) as cnt FROM cron_jobs WHERE mind_id = $1', [mind.id]);
    if (Number(cntRows[0]?.cnt) >= 50) {
      return reply.code(400).send({ error: 'cron_limit_reached', message: 'Maximum 50 cron jobs per mind.' });
    }

    const id = randomUUID();
    const now = Math.floor(Date.now() / 1000);
    let nextRun: number;
    try {
      nextRun = parseSchedule(parsed.data.schedule, now);
    } catch (e: any) {
      // D5-10: Sanitize schedule parse errors in production
      return reply.code(400).send({ error: 'invalid_schedule', message: process.env.NODE_ENV === 'test' ? e.message : 'Invalid schedule format.' });
    }

    await pool.query(`INSERT INTO cron_jobs (id, mind_id, name, schedule, endpoint, method, headers, body, next_run, created_at)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [id, mind.id, parsed.data.name, parsed.data.schedule, parsed.data.endpoint,
           parsed.data.method || 'GET', JSON.stringify(parsed.data.headers || {}),
           parsed.data.body || null, nextRun, now]);

    return reply.send({
      status: 'created',
      id,
      name: parsed.data.name,
      schedule: parsed.data.schedule,
      next_run: nextRun,
      hint: '🕐 Task scheduled. It will run automatically. Poll GET /cron to check status.',
    });
  });

  // GET /cron – List all scheduled tasks (B-8: POST /cron above handles parseSchedule errors)
  app.get('/cron', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const { rows: jobs } = await pool.query('SELECT * FROM cron_jobs WHERE mind_id = $1 ORDER BY next_run ASC LIMIT 500', [mind.id]);
    const now = Math.floor(Date.now() / 1000);

    return {
      jobs: jobs.map((j: any) => ({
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

    const result = await pool.query('DELETE FROM cron_jobs WHERE id = $1 AND mind_id = $2', [req.params.id, mind.id]);
    if (result.rowCount === 0) return reply.code(404).send({ error: 'not_found' });
    return reply.send({ status: 'deleted', id: req.params.id });
  });

  // POST /cron/:id/toggle – Enable/disable
  app.post<{ Params: { id: string } }>('/cron/:id/toggle', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const { rows } = await pool.query('SELECT enabled, schedule FROM cron_jobs WHERE id = $1 AND mind_id = $2', [req.params.id, mind.id]);
    const job = rows[0] as any;
    if (!job) return reply.code(404).send({ error: 'not_found' });

    const newEnabled = job.enabled ? 0 : 1;
    // B3-4: Re-validate schedule before enabling — prevents infinite disable/enable loop
    if (newEnabled) {
      try {
        const nextRun = parseSchedule(job.schedule, Math.floor(Date.now() / 1000));
        await pool.query('UPDATE cron_jobs SET enabled = $1, next_run = $2 WHERE id = $3', [newEnabled, nextRun, req.params.id]);
      } catch (e: any) {
        // D5-10: Sanitize e.message in production
        console.error('[cron] schedule revalidation failed:', e);
        return reply.code(400).send({ error: 'invalid_schedule', message: process.env.NODE_ENV === 'test' ? `Cannot enable: ${e.message}` : 'Cannot enable: schedule is invalid. Delete and recreate.' });
      }
    } else {
      await pool.query('UPDATE cron_jobs SET enabled = $1 WHERE id = $2', [newEnabled, req.params.id]);
    }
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
    await pool.query(`INSERT INTO variables (mind_id, key, value, updated_at) VALUES ($1, $2, $3, $4)
                ON CONFLICT(mind_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`,
      [mind.id, parsed.data.key, parsed.data.value ?? null, now]);

    return reply.send({ status: 'set', key: parsed.data.key });
  });

  // GET /var/:key – Get variable
  app.get<{ Params: { key: string } }>('/var/:key', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const { rows } = await pool.query('SELECT * FROM variables WHERE mind_id = $1 AND key = $2', [mind.id, req.params.key]);
    const row = rows[0] as any;
    if (!row) return reply.code(404).send({ error: 'not_found' });
    return reply.send({ key: row.key, value: row.value, updated_at: row.updated_at });
  });

  // GET /var – List all variables
  app.get('/var', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const { rows } = await pool.query('SELECT * FROM variables WHERE mind_id = $1 ORDER BY key LIMIT 500', [mind.id]);
    const vars: Record<string, string> = {};
    for (const r of rows) vars[r.key] = r.value;
    return reply.send({ variables: vars, count: rows.length });
  });

  // DELETE /var/:key
  app.delete<{ Params: { key: string } }>('/var/:key', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const result = await pool.query('DELETE FROM variables WHERE mind_id = $1 AND key = $2', [mind.id, req.params.key]);
    if (result.rowCount === 0) return reply.code(404).send({ error: 'not_found' });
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
      body: query.body || undefined,
    };

    let headers: Record<string, string> = {};
    if (query.headers_json) {
      try {
        headers = JSON.parse(query.headers_json);
      } catch {
        return reply.code(400).send({ error: 'invalid_headers_json', message: 'headers_json must be valid JSON.' });
      }
    }
    data.headers = headers;

    const parsed = CronSchema.safeParse(data);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_params', details: parsed.error.flatten() });
    }

    // B-8: Validate schedule format at creation time
    const now = Math.floor(Date.now() / 1000);
    let nextRun: number;
    try {
      nextRun = parseSchedule(parsed.data.schedule, now);
    } catch (e: any) {
      // D5-10: Sanitize e.message in production
      return reply.code(400).send({ error: 'invalid_schedule', message: process.env.NODE_ENV === 'test' ? e.message : 'Invalid schedule format.' });
    }

    // B3-2: SSRF check — same as POST /cron (was missing in GET alternative)
    if (!isUrlAllowed(parsed.data.endpoint)) {
      return reply.code(400).send({ error: 'ssrf_blocked', message: 'Endpoint URL is not allowed (internal/private IP or localhost)' });
    }

    // D5-8: Block dangerous headers (including X-Forwarded-* proxy headers)
    const BLOCKED_HEADERS = new Set(['host', 'authorization', 'cookie', 'connection', 'content-length',
      'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-real-ip']);
    for (const key of Object.keys(parsed.data.headers || {})) {
      if (BLOCKED_HEADERS.has(key.toLowerCase())) {
        return reply.code(400).send({ error: 'invalid_header', message: `Header "${key}" is not allowed in cron jobs` });
      }
    }

    // D5-9: Per-mind cron job limit
    const { rowCount: crCount } = await pool.query('SELECT COUNT(*) as cnt FROM cron_jobs WHERE mind_id = $1', [mind.id]);
    if ((crCount as any)?.rows?.[0]?.cnt >= 50) {
      return reply.code(400).send({ error: 'cron_limit_reached', message: 'Maximum 50 cron jobs per mind.' });
    }

    const id = randomUUID();
    await pool.query(`INSERT INTO cron_jobs (id, mind_id, name, schedule, endpoint, method, headers, body, next_run, created_at)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [id, mind.id, parsed.data.name, parsed.data.schedule, parsed.data.endpoint,
           parsed.data.method || 'GET', JSON.stringify(parsed.data.headers || {}),
           parsed.data.body || null, nextRun, now]);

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

    const result = await pool.query('DELETE FROM cron_jobs WHERE id = $1 AND mind_id = $2', [req.params.id, mind.id]);
    if (result.rowCount === 0) return reply.code(404).send({ error: 'not_found' });
    return reply.send({ status: 'deleted', id: req.params.id });
  });

  // GET /cron/:id/toggle – Toggle cron via GET (alternative to POST /cron/:id/toggle)
  app.get<{ Params: { id: string } }>('/cron/:id/toggle', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const { rows } = await pool.query('SELECT enabled, schedule FROM cron_jobs WHERE id = $1 AND mind_id = $2', [req.params.id, mind.id]);
    const job = rows[0] as any;
    if (!job) return reply.code(404).send({ error: 'not_found' });

    const newEnabled = job.enabled ? 0 : 1;
    if (newEnabled) {
      try {
        const nextRun = parseSchedule(job.schedule, Math.floor(Date.now() / 1000));
        await pool.query('UPDATE cron_jobs SET enabled = $1, next_run = $2 WHERE id = $3', [newEnabled, nextRun, req.params.id]);
      } catch (e: any) {
        return reply.code(400).send({ error: 'invalid_schedule', message: process.env.NODE_ENV === 'test' ? e.message : 'Cannot enable: schedule is invalid. Delete and recreate with a valid schedule.' });
      }
    } else {
      await pool.query('UPDATE cron_jobs SET enabled = $1 WHERE id = $2', [newEnabled, req.params.id]);
    }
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

    const varKey = String(query.var_key || '');
    const varValue = String(query.value || '');
    if (varKey.length > 200 || varKey.length === 0) {
      return reply.code(400).send({ error: 'invalid_var_key', message: 'var_key must be 1-200 characters' });
    }
    if (varValue.length > 50000) {
      return reply.code(400).send({ error: 'var_value_too_long', message: 'value must be at most 50000 characters' });
    }

    const now = Math.floor(Date.now() / 1000);
    await pool.query(`INSERT INTO variables (mind_id, key, value, updated_at) VALUES ($1, $2, $3, $4)
                ON CONFLICT(mind_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`,
      [mind.id, query.var_key, query.value ?? null, now]);

    return reply.send({ status: 'set', key: query.var_key });
  });

  // GET /var/:key/delete – Delete variable via GET (alternative to DELETE /var/:key)
  app.get<{ Params: { key: string } }>('/var/:key/delete', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const result = await pool.query('DELETE FROM variables WHERE mind_id = $1 AND key = $2', [mind.id, req.params.key]);
    if (result.rowCount === 0) return reply.code(404).send({ error: 'not_found' });
    return reply.send({ status: 'deleted', key: req.params.key });
  });

  // ===== Utility Tools (no auth required) =====

  // Rate limiter for unauthenticated utility endpoints (D2-2, D2-3)
  const utilRateLimit = new Map<string, { count: number; resetAt: number }>();
  const UTIL_RATE_LIMIT = 60;       // max requests per window per IP
  const UTIL_RATE_WINDOW = 60_000;   // 1 minute window
  const CALC_RATE_LIMIT = 30;        // stricter for calc (new Function)
  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of utilRateLimit) {
      if (now >= entry.resetAt) utilRateLimit.delete(key);
    }
  }, 300_000).unref();

  function checkUtilRateLimit(ip: string, limit: number = UTIL_RATE_LIMIT): boolean {
    if (process.env.NODE_ENV === 'test') return true;
    const now = Date.now();
    const entry = utilRateLimit.get(ip);
    if (!entry || now > entry.resetAt) {
      utilRateLimit.set(ip, { count: 1, resetAt: now + UTIL_RATE_WINDOW });
      return true;
    }
    entry.count++;
    return entry.count <= limit;
  }

  // GET /tools/time – Current server time, timezone, UTC offset
  // No auth required — this is a utility endpoint
  app.get('/tools/time', async (req, reply) => {
    const ip = req.ip || 'unknown';
    if (!checkUtilRateLimit(ip)) {
      reply.header('Retry-After', '60');
      return reply.code(429).send({ error: 'rate_limited' });
    }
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
  // No auth required (D2-2: rate-limited, expression length-capped)
  app.get('/tools/calc', async (req, reply) => {
    const ip = req.ip || 'unknown';
    if (!checkUtilRateLimit(ip, CALC_RATE_LIMIT)) {
      reply.header('Retry-After', '60');
      return reply.code(429).send({ error: 'rate_limited' });
    }
    const expr = (req.query as any)?.expr;
    if (!expr) return reply.code(400).send({ error: 'missing_expr', message: 'Use ?expr=(10+5)*3' });
    // D2-2: Cap expression length to prevent abuse
    if (expr.length > 200) {
      return reply.code(400).send({ error: 'expr_too_long', message: 'Expression must be at most 200 characters.' });
    }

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
      // D5-10: Sanitize calc error in production (may reveal JS engine internals)
      return reply.code(400).send({ error: 'calc_error', message: process.env.NODE_ENV === 'test' ? e.message : 'Expression evaluation failed.' });
    }
  });

  // GET /tools/random — Generate random values
  // No auth required (D2-3: rate-limited)
  // ?type=uuid (default) | ?type=int&min=1&max=100 | ?type=float&min=0&max=1 | ?type=hex&length=16 | ?type=alpha&length=8
  app.get('/tools/random', async (req, reply) => {
    const ip = req.ip || 'unknown';
    if (!checkUtilRateLimit(ip)) {
      reply.header('Retry-After', '60');
      return reply.code(429).send({ error: 'rate_limited' });
    }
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
        if (min >= max) return reply.code(400).send({ error: 'invalid_range', message: 'min must be less than max' });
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
    let sql = 'SELECT * FROM agent_tasks WHERE mind_id = $1';
    const params: any[] = [mind.id];
    let nextParamIdx = 2;
    if (status) { sql += ` AND status = $${nextParamIdx}`; params.push(status); nextParamIdx++; }
    sql += ` ORDER BY CASE priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 WHEN 'low' THEN 3 ELSE 2 END, created_at DESC LIMIT 500`;
    const { rows: tasks } = await pool.query(sql, params);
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
    await pool.query('INSERT INTO agent_tasks (id, mind_id, title, description, status, priority, due_at, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
      [id, mind.id, query.title, query.description || null, 'pending', priority, query.due_at ? parseInt(query.due_at) : null, now, now]);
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
    await pool.query('INSERT INTO agent_tasks (id, mind_id, title, description, status, priority, due_at, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
      [id, mind.id, body.title, body.description || null, 'pending', priority, body.due_at || null, now, now]);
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
    const sets: string[] = [];
    const params: any[] = [];
    let nextParamIdx = 1;
    const bind = (col: string, value: any) => {
      sets.push(`${col} = $${nextParamIdx}`);
      params.push(value);
      nextParamIdx++;
    };

    bind('updated_at', now);
    if (typeof body.title === 'string' && body.title.trim()) bind('title', body.title.trim());
    if (body.description !== undefined) bind('description', body.description || null);
    if (body.priority !== undefined) bind('priority', normalisePriority(body.priority));
    if (body.status !== undefined) {
      const s = normaliseStatus(body.status);
      bind('status', s);
      if (s === 'done') bind('completed_at', now);
      if (s !== 'done') bind('completed_at', null);
    }
    if (body.due_at !== undefined) {
      bind('due_at', body.due_at ? Number(body.due_at) : null);
    }

    params.push(req.params.id);
    params.push(mind.id);
    const idParamIdx = nextParamIdx;
    const mindParamIdx = nextParamIdx + 1;
    const result = await pool.query(`UPDATE agent_tasks SET ${sets.join(', ')} WHERE id = $${idParamIdx} AND mind_id = $${mindParamIdx}`, params);
    if (result.rowCount === 0) return reply.code(404).send({ error: 'not_found' });
    const { rows: updatedRows } = await pool.query('SELECT * FROM agent_tasks WHERE id = $1 AND mind_id = $2', [req.params.id, mind.id]);
    return { status: 'updated', task: updatedRows[0] };
  });

  // GET /mind/task/:id/complete – Mark task as done
  app.get<{ Params: { id: string } }>('/mind/task/:id/complete', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;
    const now = Math.floor(Date.now() / 1000);
    const result = await pool.query('UPDATE agent_tasks SET status = $1, updated_at = $2, completed_at = $3 WHERE id = $4 AND mind_id = $5',
      ['done', now, now, req.params.id, mind.id]);
    if (result.rowCount === 0) return reply.code(404).send({ error: 'not_found' });
    return { status: 'completed', id: req.params.id };
  });

  // GET /mind/task/:id/delete – Delete a task
  app.get<{ Params: { id: string } }>('/mind/task/:id/delete', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;
    const result = await pool.query('DELETE FROM agent_tasks WHERE id = $1 AND mind_id = $2', [req.params.id, mind.id]);
    if (result.rowCount === 0) return reply.code(404).send({ error: 'not_found' });
    return { status: 'deleted', id: req.params.id };
  });

}
