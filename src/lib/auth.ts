import type { FastifyRequest, FastifyReply } from 'fastify';
import { verifyToken, getMindByKey } from '../db/index.js';

// Rate limiter for query-param auth (in-memory, per IP)
const qpRateLimit = new Map<string, { count: number; resetAt: number }>();
const QP_RATE_LIMIT = 60;        // max requests per window
const QP_RATE_WINDOW = 60_000;   // 1 minute window

function checkQpRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = qpRateLimit.get(ip);
  if (!entry || now > entry.resetAt) {
    qpRateLimit.set(ip, { count: 1, resetAt: now + QP_RATE_WINDOW });
    return true;
  }
  entry.count++;
  return entry.count <= QP_RATE_LIMIT;
}

// Clean up rate limiter every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of qpRateLimit) {
    if (now > entry.resetAt) qpRateLimit.delete(ip);
  }
}, 300_000);

// Auth via JWT (for human users / admin)
export async function requireUser(req: FastifyRequest, reply: FastifyReply): Promise<boolean> {
  // Try cookie first
  const cookie = (req as any).cookies?.['memory_session'];
  let token = cookie;
  // Then try Authorization header
  if (!token) {
    const auth = req.headers.authorization || '';
    const m = auth.match(/^Bearer\s+(.+)$/i);
    if (m) token = m[1];
  }
  if (!token) {
    reply.code(401).send({ error: 'unauthorized' });
    return false;
  }
  const payload = verifyToken(token);
  if (!payload) {
    reply.code(401).send({ error: 'invalid_token' });
    return false;
  }
  (req as any).userId = payload.userId;
  return true;
}

// Dual auth: accepts Mind Key OR JWT token (for endpoints that serve both LLMs and humans)
// Tries Mind Key first, then JWT. Only sends 401 if both fail.
// Does NOT send a premature response — safe to call and then try another auth method.
export async function requireMindOrUser(
  req: FastifyRequest,
  reply: FastifyReply
): Promise<{ type: 'mind' | 'user'; userId: string } | null> {
  // 1. Extract potential key from header or query param (without sending any response)
  let rawKey: string | null = null;
  const auth = req.headers.authorization || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (m) rawKey = m[1];

  if (!rawKey) {
    const query = req.query as any;
    if (query?.key) {
      const ip = req.ip || 'unknown';
      if (!checkQpRateLimit(ip)) {
        reply.code(429).send({ error: 'rate_limited', message: 'Too many requests with query-param auth.' });
        return null;
      }
      rawKey = query.key;
    }
  }

  // 2. Try cookie (JWT) — human users from admin UI
  const cookie = (req as any).cookies?.['memory_session'];
  if (cookie) {
    const payload = verifyToken(cookie);
    if (payload) {
      (req as any).userId = payload.userId;
      return { type: 'user', userId: payload.userId };
    }
  }

  if (!rawKey) {
    reply.code(401).send({
      error: 'unauthorized',
      message: 'Use ?key=MIND_KEY, Authorization header, or log in via /login.',
    });
    return null;
  }

  // 3. Try as Mind Key
  const mind = getMindByKey(rawKey);
  if (mind) {
    (req as any).mind = mind;
    return { type: 'mind', userId: mind.user_id };
  }

  // 4. Try as JWT token
  const payload = verifyToken(rawKey);
  if (payload) {
    (req as any).userId = payload.userId;
    return { type: 'user', userId: payload.userId };
  }

  // 5. Neither worked
  reply.code(401).send({
    error: 'unauthorized',
    message: 'Invalid Mind Key or token. Use ?key=MIND_KEY, Authorization header, or log in via /login.',
  });
  return null;
}

// Auth via Mind Key (for LLMs)
// Supports: Authorization header (Bearer token) OR query parameter (?key=MIND_KEY)
// Query parameter auth is a fallback for AI tools like DeepSeek that can only
// open URLs without setting custom headers (no curl/fetch, only "open" tool).
export async function requireMind(req: FastifyRequest, reply: FastifyReply): Promise<boolean> {
  let mindKey: string | null = null;

  // 1. Try Authorization header (preferred, standard method)
  const auth = req.headers.authorization || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (m) mindKey = m[1];

  // 2. Fallback: query parameter ?key=MIND_KEY (for open-tool-only LLMs like DeepSeek)
  if (!mindKey) {
    const query = req.query as any;
    if (query?.key) {
      // Rate limit query-param auth to prevent token exposure abuse
      const ip = req.ip || 'unknown';
      if (!checkQpRateLimit(ip)) {
        reply.code(429).send({ error: 'rate_limited', message: 'Too many requests with query-param auth. Slow down or use Authorization header.' });
        return false;
      }
      mindKey = query.key;
    }
  }

  if (!mindKey) {
    reply.code(401).send({
      error: 'unauthorized',
      message: 'Missing Bearer token. Use Authorization header or ?key=YOUR_MIND_KEY as URL parameter.',
    });
    return false;
  }

  const mind = getMindByKey(mindKey);
  if (!mind) {
    reply.code(401).send({ error: 'invalid_mind_key', message: 'The provided Mind Key was not found.' });
    return false;
  }
  (req as any).mind = mind;
  return true;
}
