/**
 * Screen Remote Agent — Computer management + command queue.
 *
 * User-facing endpoints (Mind Key OR JWT auth):
 *   POST   /computers/install-code          — generate one-time install code
 *   GET    /computers                        — list user's computers
 *   GET    /computers/:id                    — get one computer
 *   DELETE /computers/:id                    — delete computer (revokes token)
 *   POST   /computers/:id/disable            — disable computer (keeps record, revokes token)
 *   POST   /computers/:id/commands           — queue a command {type, payload}
 *   GET    /computers/:id/commands           — list recent commands
 *   GET    /computers/:id/commands/:cid      — get command status + result
 *   GET    /computers/:id/screenshot          — convenience: queue screenshot + wait for result
 *
 * Agent-facing endpoints (Computer Token auth, NOT user JWT):
 *   POST   /computers/register               — redeem install code → computer_token
 *   GET    /computers/me/poll                — long-poll for commands (?wait=60)
 *   POST   /computers/me/commands/:cid/result — post result for a command
 */
import type { FastifyInstance } from 'fastify';
import { requireMindOrUser } from '../lib/auth.js';
import {
  pool,
  createInstallCode,
  redeemInstallCode,
  getComputerByToken,
  listComputers,
  getComputer,
  deleteComputer,
  disableComputer,
  createCommand,
  pollCommandsAsync,
  postCommandResult,
  listCommands,
  getCommand,
  VALID_COMMAND_TYPES,
} from '../db/index.js';

// Helper: extract computer token from request
function getComputerToken(req: any): string | null {
  // Try Authorization: Bearer ...
  const auth = req.headers.authorization || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (m) return m[1];
  // Try X-Computer-Token header
  const xHeader = req.headers['x-computer-token'];
  if (xHeader) return String(xHeader);
  // Try ?computer_token= query param
  const q = req.query as any;
  if (q?.computer_token) return String(q.computer_token);
  return null;
}

const COMMAND_TIMEOUT_MS = 30_000; // wait max 30s for command result

// Rate limiter for computer registration (per IP, prevents brute-force on install codes)
const computerRegRateLimit = new Map<string, { count: number; resetAt: number }>();
const COMPUTER_REG_LIMIT = 5;       // max registrations per window
const COMPUTER_REG_WINDOW = 60_000; // 1 minute window

// Evict expired rate-limit entries every 5 minutes (prevent unbounded growth)
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of computerRegRateLimit) {
    if (now >= entry.resetAt) computerRegRateLimit.delete(key);
  }
}, 300_000).unref();

export default async function computerRoutes(app: FastifyInstance) {
  // ---------------------------------------------------------------------------
  // User-facing: create install code (JSON API)
  // NOTE: WebUI form-action POST /computers/install-code is in admin/routes.ts.
  // To avoid Fastify duplicate-route error, this JSON endpoint lives at
  // /computers/install-code/json and returns JSON instead of redirecting.
  // ---------------------------------------------------------------------------
  app.post('/computers/install-code/json', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const result = await createInstallCode(auth.userId);
    return {
      code: result.code,
      expires_at: result.expires_at,
      expires_in_hours: 24,
      instructions: [
        `1. On the target computer, install Python 3.10+`,
        `2. Clone: git clone https://gitlab.com/schaefer-services/screen-remote-agent.git`,
        `3. cd screen-remote-agent && pip install -r requirements.txt`,
        `4. Run: python install.py --synapse ${req.protocol}://${req.hostname} --code ${result.code}`,
        ``,
        `The code expires in 24h. Only one install can use this code.`,
      ],
    };
  });

  // ---------------------------------------------------------------------------
  // Agent-facing: register a new computer (redeem install code)
  // ---------------------------------------------------------------------------
  app.post('/computers/register', async (req, reply) => {
    // Rate limit computer registration per IP to prevent brute-force on install codes
    if (process.env.NODE_ENV !== 'test') {
      const ip = req.ip || 'unknown';
      const now = Date.now();
      const entry = computerRegRateLimit.get(ip);
      if (!entry || now > entry.resetAt) {
        computerRegRateLimit.set(ip, { count: 1, resetAt: now + COMPUTER_REG_WINDOW });
      } else {
        entry.count++;
        if (entry.count > COMPUTER_REG_LIMIT) {
          reply.header('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
          return reply.code(429).send({ error: 'rate_limited', message: 'Too many registration attempts. Try again later.' });
        }
      }
    }

    const body = req.body as any;
    if (!body?.code) {
      return reply.code(400).send({ error: 'missing_code', message: 'Install code is required' });
    }
    // Optional: support email+password auth as alternative (without install code)
    let userId: string | null = null;
    if (body.email && body.password) {
      // Try login
      const { verifyUser } = await import('../db/index.js');
      const user = await verifyUser(body.email, body.password);
      if (!user) {
        return reply.code(401).send({ error: 'invalid_credentials' });
      }
      userId = user.id;
    }

    let result;
    if (body.email && body.password && !body.code) {
      // Rate limit direct registration per IP (same as code-based path)
      if (process.env.NODE_ENV !== 'test') {
        const ip = req.ip || 'unknown';
        const now = Date.now();
        const entry = computerRegRateLimit.get(ip);
        if (!entry || now > entry.resetAt) {
          computerRegRateLimit.set(ip, { count: 1, resetAt: now + COMPUTER_REG_WINDOW });
        } else {
          entry.count++;
          if (entry.count > COMPUTER_REG_LIMIT) {
            reply.header('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
            return reply.code(429).send({ error: 'rate_limited', message: 'Too many registration attempts. Try again later.' });
          }
        }
      }
      // Direct registration (no code) — but we still need a computer record
      const { randomUUID } = await import('node:crypto');
      const computerId = randomUUID();
      const computerToken = randomUUID() + randomUUID().replace(/-/g, '');
      const now = Math.floor(Date.now() / 1000);
      await pool.query(
        `INSERT INTO computers (id, user_id, name, platform, platform_release, python_version, computer_token, created_at, last_seen)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [computerId, userId, body.computer_name || 'unnamed', body.platform || 'unknown',
          body.platform_release || '', body.python || '', computerToken, now, now]
      );
      result = { computer_id: computerId, computer_token: computerToken, name: body.computer_name || 'unnamed' };
    } else {
      result = await redeemInstallCode(body.code, {
        name: body.computer_name || 'unnamed',
        platform: body.platform || 'unknown',
        platform_release: body.platform_release || '',
        python: body.python || '',
      });
      if (!result) {
        return reply.code(400).send({ error: 'invalid_code', message: 'Code is invalid, expired, or already used.' });
      }
    }

    return {
      computer_id: result.computer_id,
      computer_token: result.computer_token,
      name: result.name,
      message: 'Registration successful. Save the token — it is stored in ~/.screen-remote-agent/config.json by install.py.',
    };
  });

  // ---------------------------------------------------------------------------
  // User-facing: list computers (JSON API — NOTE: GET /computers is registered
  // by admin/routes.ts for the HTML WebUI. Here we provide /computers/list as
  // the JSON alternative for LLM access).
  // ---------------------------------------------------------------------------
  app.get('/computers/list', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const computers = await listComputers(auth.userId);
    return { computers, count: computers.length };
  });

  // ---------------------------------------------------------------------------
  // User-facing: get one computer
  // ---------------------------------------------------------------------------
  app.get<{ Params: { id: string } }>('/computers/:id', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const c = await getComputer(auth.userId, req.params.id);
    if (!c) return reply.code(404).send({ error: 'not_found' });
    // Don't return the token
    delete c.computer_token;
    return c;
  });

  // ---------------------------------------------------------------------------
  // User-facing: delete computer
  // ---------------------------------------------------------------------------
  app.delete<{ Params: { id: string } }>('/computers/:id', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const ok = await deleteComputer(auth.userId, req.params.id);
    if (!ok) return reply.code(404).send({ error: 'not_found' });
    return { status: 'deleted' };
  });

  app.get<{ Params: { id: string } }>('/computers/:id/delete', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const ok = await deleteComputer(auth.userId, req.params.id);
    if (!ok) return reply.code(404).send({ error: 'not_found' });
    return { status: 'deleted' };
  });

  // ---------------------------------------------------------------------------
  // User-facing: disable computer (revoke token, keep record)
  // ---------------------------------------------------------------------------
  app.post<{ Params: { id: string } }>('/computers/:id/disable', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const ok = await disableComputer(auth.userId, req.params.id);
    if (!ok) return reply.code(404).send({ error: 'not_found' });
    return { status: 'disabled' };
  });

  // ---------------------------------------------------------------------------
  // User-facing: queue a command
  // ---------------------------------------------------------------------------
  app.post<{ Params: { id: string } }>('/computers/:id/commands', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const body = req.body as any;
    if (!body?.type) {
      return reply.code(400).send({ error: 'missing_type', message: 'Command type is required' });
    }
    if (!VALID_COMMAND_TYPES.has(body.type)) {
      return reply.code(400).send({
        error: 'invalid_type',
        message: `Type must be one of: ${Array.from(VALID_COMMAND_TYPES).join(', ')}`,
      });
    }
    try {
      const cmd = await createCommand(auth.userId, req.params.id, body.type, body.payload || {});
      return cmd;
    } catch (e: any) {
      return reply.code(400).send({ error: 'create_failed', message: e.message });
    }
  });

  // Convenience: GET-based command creation (for open-tool-only LLMs)
  app.get<{ Params: { id: string } }>('/computers/:id/command', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const q = req.query as any;
    if (!q.type) {
      return reply.code(400).send({ error: 'missing_type', message: 'Use ?type=screenshot&x=100&y=200' });
    }
    if (!VALID_COMMAND_TYPES.has(q.type)) {
      return reply.code(400).send({ error: 'invalid_type' });
    }
    try {
      // Build payload from remaining query params (excluding type, key)
      const payload: any = {};
      for (const [k, v] of Object.entries(q)) {
        if (k === 'type' || k === 'key') continue;
        payload[k] = isNaN(Number(v)) ? v : Number(v);
      }
      const cmd = await createCommand(auth.userId, req.params.id, q.type, payload);
      return cmd;
    } catch (e: any) {
      return reply.code(400).send({ error: 'create_failed', message: e.message });
    }
  });

  // ---------------------------------------------------------------------------
  // User-facing: list commands for a computer
  // ---------------------------------------------------------------------------
  app.get<{ Params: { id: string } }>('/computers/:id/commands', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const limit = parseInt((req.query as any)?.limit || '50', 10);
    const commands = await listCommands(auth.userId, req.params.id, limit);
    return { commands, count: commands.length };
  });

  // ---------------------------------------------------------------------------
  // User-facing: get one command
  // ---------------------------------------------------------------------------
  app.get<{ Params: { id: string; cid: string } }>('/computers/:id/commands/:cid', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    const cmd = await getCommand(auth.userId, req.params.cid);
    if (!cmd) return reply.code(404).send({ error: 'not_found' });
    return cmd;
  });

  // ---------------------------------------------------------------------------
  // Convenience: queue screenshot + wait for result (one-shot endpoint, async)
  // ---------------------------------------------------------------------------
  app.get<{ Params: { id: string } }>('/computers/:id/screenshot', async (req, reply) => {
    const auth = await requireMindOrUser(req, reply);
    if (!auth) return;
    try {
      const cmd = await createCommand(auth.userId, req.params.id, 'screenshot', { monitor: 1 });
      // Poll for result (async, non-blocking)
      const deadline = Date.now() + COMMAND_TIMEOUT_MS;
      while (Date.now() < deadline) {
        const updated = await getCommand(auth.userId, cmd.id);
        if (updated && (updated.status === 'done' || updated.status === 'error')) {
          return updated;
        }
        // Sleep 500ms (non-blocking)
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      return reply.code(504).send({ error: 'timeout', message: 'Command did not complete in 30s', command_id: cmd.id });
    } catch (e: any) {
      return reply.code(400).send({ error: 'failed', message: e.message });
    }
  });

  // ---------------------------------------------------------------------------
  // Agent-facing: long-poll for commands
  // Uses non-blocking polling — checks every 1s for new commands up to waitSeconds.
  // This avoids blocking the Fastify event loop (which would prevent other
  // requests from being served during the long-poll).
  // ---------------------------------------------------------------------------
  app.get('/computers/me/poll', async (req, reply) => {
    const token = getComputerToken(req);
    if (!token) {
      return reply.code(401).send({ error: 'unauthorized', message: 'Provide computer_token via Bearer header or ?computer_token=' });
    }
    const computer = await getComputerByToken(token);
    if (!computer) {
      return reply.code(401).send({ error: 'invalid_token', message: 'Computer token is invalid or disabled.' });
    }
    const waitSeconds = Math.min(parseInt((req.query as any)?.wait || '5', 10), 30);
    const commands = await pollCommandsAsync(computer.id, waitSeconds);
    return { computer_id: computer.id, commands };
  });

  // ---------------------------------------------------------------------------
  // Agent-facing: post command result
  // ---------------------------------------------------------------------------
  app.post<{ Params: { cid: string } }>('/computers/me/commands/:cid/result', async (req, reply) => {
    const token = getComputerToken(req);
    if (!token) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
    const computer = await getComputerByToken(token);
    if (!computer) {
      return reply.code(401).send({ error: 'invalid_token' });
    }
    const body = req.body as any;
    const ok = await postCommandResult(computer.id, req.params.cid, body || {});
    if (!ok) {
      return reply.code(404).send({ error: 'not_found', message: 'Command not found or not in running state.' });
    }
    return { status: 'ok' };
  });
}
