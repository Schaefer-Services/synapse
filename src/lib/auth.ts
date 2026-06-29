import type { FastifyRequest, FastifyReply } from 'fastify';
import { verifyToken, getMindByKey, isUserDisabled, isTokenVersionValid } from '../db/index.js';

// Rate limiter for query-param auth (in-memory, per IP)
const qpRateLimit = new Map<string, { count: number; resetAt: number }>();
const QP_RATE_LIMIT = 60;        // max requests per window
const QP_RATE_WINDOW = 60_000;   // 1 minute window

// Rate limiter for Bearer-token (header) auth (in-memory, per identity)
// This prevents API flooding via compromised/leaked Mind Keys or JWT tokens.
// Keyed by mind_id or user_id rather than IP, since multiple agents may share an IP.
const bearerRateLimit = new Map<string, { count: number; resetAt: number }>();
const BEARER_RATE_LIMIT = 120;     // max requests per window per identity
const BEARER_RATE_WINDOW = 60_000; // 1 minute window

interface RateLimitInfo {
  allowed: boolean;
  remaining: number;
  limit: number;
  resetAt: number; // epoch ms
}

/**
 * Check if an IP address belongs to an internal/trusted network.
 * Internal IPs (Docker overlay, bridge, loopback) are exempt from
 * Bearer rate limiting because they represent trusted services
 * (MCP server, AutoSync, etc.) that need high-frequency access.
 *
 * Trusted ranges:
 *   - 10.x.x.x       (Docker overlay network, WireGuard VPN)
 *   - 172.16-31.x.x  (Docker bridge networks)
 *   - 127.x.x.x       (loopback)
 *   - ::1             (IPv6 loopback)
 *   - fc00::/7        (IPv6 unique local addresses)
 */
function isInternalIp(ip: string): boolean {
  if (!ip || ip === 'unknown') return false; // A3-9: unknown IP → apply rate limits (was: return true = bypass)
  if (ip.startsWith('10.')) return true;
  if (ip.startsWith('127.')) return true;
  if (ip === '::1' || ip === '[::1]') return true; // F5-CB-1-5: exact match, not startsWith
  // IPv6 ULA fc00::/7 — fc and fd only (fb is NOT in fc00::/7; would false-positive fbcdn.net)
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true;
  // Docker bridge: 172.16.0.0 – 172.31.255.255
  if (ip.startsWith('172.')) {
    const second = parseInt(ip.split('.')[1], 10);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function checkQpRateLimit(ip: string): boolean {
  return checkQpRateLimitDetailed(ip).allowed;
}

/**
 * Returns detailed rate-limit info so we can expose it via X-RateLimit-*
 * response headers. This makes the 60 req/min limit transparent to clients
 * (analysis point #6) instead of a hidden 429 surprise.
 */
function checkQpRateLimitDetailed(ip: string): RateLimitInfo {
  // Disable in test mode to avoid flaky tests.
  // The qpRateLimit Map is module-level and accumulates across all test
  // files in a single-threaded vitest run. With a 60 req/min limit and
  // hundreds of ?key= requests across the full suite, later test files
  // (e.g. memory-api.test.ts) get rate-limited and fail with 429.
  if (process.env.NODE_ENV === 'test') {
    return { allowed: true, remaining: 999999, limit: 999999, resetAt: Date.now() + 60_000 };
  }
  const now = Date.now();
  const entry = qpRateLimit.get(ip);
  if (!entry || now > entry.resetAt) {
    const resetAt = now + QP_RATE_WINDOW;
    qpRateLimit.set(ip, { count: 1, resetAt });
    return { allowed: true, remaining: QP_RATE_LIMIT - 1, limit: QP_RATE_LIMIT, resetAt };
  }
  entry.count++;
  const remaining = Math.max(0, QP_RATE_LIMIT - entry.count);
  return {
    allowed: entry.count <= QP_RATE_LIMIT,
    remaining,
    limit: QP_RATE_LIMIT,
    resetAt: entry.resetAt,
  };
}

/**
 * Attach X-RateLimit-* headers to the reply for query-param-authenticated
 * requests. No-op for header-authenticated requests (no rate limit applies).
 * Uses the rate-limit info stored on the request by requireMind/requireMindOrUser
 * to avoid double-counting.
 */
export function attachRateLimitHeaders(req: FastifyRequest, reply: FastifyReply): void {
  const info = (req as any).rateLimitInfo as RateLimitInfo | undefined;
  if (!info) return; // not a query-param-auth request, or info not stored
  reply.header('X-RateLimit-Limit', String(info.limit));
  reply.header('X-RateLimit-Remaining', String(info.remaining));
  reply.header('X-RateLimit-Reset', String(Math.ceil(info.resetAt / 1000))); // epoch seconds
}

/**
 * Check and enforce rate limit for Bearer-token (header) authenticated requests.
 * Returns rate-limit info for header attachment, or null if not limited.
 *
 * Internal Docker network IPs (10.x, 172.16-31.x, 127.x, ::1) are exempt
 * from rate limiting. These represent trusted services (MCP server, AutoSync,
 * etc.) that need high-frequency access to the Synapse API.
 *
 * @param identity - The authenticated identity (mind_id or user_id)
 * @param ip - The request IP address (for internal/external check)
 * @returns RateLimitInfo if limit was checked, or null if in test mode (disabled)
 */
export function checkBearerRateLimit(identity: string, ip?: string): RateLimitInfo | null {
  // Disable in test mode to avoid flaky tests
  if (process.env.NODE_ENV === 'test') return null;

  // Exempt internal Docker network IPs (overlay, bridge, loopback)
  // These are trusted services (MCP server, AutoSync, etc.) that need
  // high-frequency access without rate limiting.
  if (ip && isInternalIp(ip)) {
    return { allowed: true, remaining: 999999, limit: 999999, resetAt: Date.now() + 60_000 };
  }

  const now = Date.now();
  const entry = bearerRateLimit.get(identity);
  if (!entry || now > entry.resetAt) {
    const resetAt = now + BEARER_RATE_WINDOW;
    bearerRateLimit.set(identity, { count: 1, resetAt });
    return { allowed: true, remaining: BEARER_RATE_LIMIT - 1, limit: BEARER_RATE_LIMIT, resetAt };
  }
  entry.count++;
  const remaining = Math.max(0, BEARER_RATE_LIMIT - entry.count);
  return {
    allowed: entry.count <= BEARER_RATE_LIMIT,
    remaining,
    limit: BEARER_RATE_LIMIT,
    resetAt: entry.resetAt,
  };
}

// Clean up rate limiters every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of qpRateLimit) {
    if (now > entry.resetAt) qpRateLimit.delete(ip);
  }
  for (const [id, entry] of bearerRateLimit) {
    if (now > entry.resetAt) bearerRateLimit.delete(id);
  }
}, 300_000).unref();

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
  // F5-Iter2: check token_version — if password was changed after this
  // token was issued, reject it (401) to force re-login.
  if (!(await isTokenVersionValid(payload.userId, payload.tv))) {
    reply.code(401).send({ error: 'token_revoked', message: 'Password was changed. Please log in again.' });
    return false;
  }
  // D5-3: Rate-limit JWT-authenticated requests (same as mind-key auth).
  // A compromised or stolen JWT can make unlimited requests without this.
  if (token !== cookie) {
    // Bearer-header JWT (not cookie) — apply per-identity rate limit
    const ip = req.ip || req.socket?.remoteAddress;
    const rl = checkBearerRateLimit(payload.userId, ip);
    if (rl && !rl.allowed) {
      reply.header('X-RateLimit-Limit', String(rl.limit));
      reply.header('X-RateLimit-Remaining', '0');
      reply.header('X-RateLimit-Reset', String(Math.ceil(rl.resetAt / 1000)));
      reply.header('Retry-After', String(Math.ceil((rl.resetAt - Date.now()) / 1000)));
      reply.code(429).send({ error: 'rate_limited', message: 'Too many requests.' });
      return false;
    }
  }
  // Check if user account is disabled
  const disabled = await isUserDisabled(payload.userId);
  if (disabled) {
    reply.code(403).send({ error: 'account_disabled' });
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
  let isQueryParamAuth = false;
  const auth = req.headers.authorization || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (m) rawKey = m[1];

  if (!rawKey) {
    const query = req.query as any;
    if (query?.key) {
      const ip = req.ip || 'unknown';
      const rl = checkQpRateLimitDetailed(ip);
      (req as any).rateLimitInfo = rl; // store for attachRateLimitHeaders
      if (!rl.allowed) {
        reply.header('X-RateLimit-Limit', String(rl.limit));
        reply.header('X-RateLimit-Remaining', '0');
        reply.header('X-RateLimit-Reset', String(Math.ceil(rl.resetAt / 1000)));
        reply.header('Retry-After', String(Math.ceil((rl.resetAt - Date.now()) / 1000)));
        reply.code(429).send({ error: 'rate_limited', message: 'Too many requests with query-param auth.' });
        return null;
      }
      rawKey = query.key;
      isQueryParamAuth = true;
    }
  }

  // 2. Try cookie (JWT) — human users from admin UI
  const cookie = (req as any).cookies?.['memory_session'];
  if (cookie) {
    const payload = verifyToken(cookie);
    if (payload) {
      // F5-Iter2: check token_version for cookie-based JWT
      if (!(await isTokenVersionValid(payload.userId, payload.tv))) {
        reply.code(401).send({ error: 'token_revoked', message: 'Password was changed. Please log in again.' });
        return null;
      }
      // F5-CB-1-2: Check if user account is disabled (matches Bearer-JWT path at step 4)
      const disabled = await isUserDisabled(payload.userId);
      if (disabled) {
        reply.code(403).send({ error: 'account_disabled' });
        return null;
      }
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
  const mind = await getMindByKey(rawKey);
  if (mind) {
    // Rate limit Bearer-token (header) authenticated requests per identity.
    // Internal Docker network IPs are exempt (MCP server, AutoSync, etc.).
    if (!isQueryParamAuth) {
      const rl = checkBearerRateLimit(mind.id, req.ip || req.socket?.remoteAddress);
      if (rl && !rl.allowed) {
        reply.header('X-RateLimit-Limit', String(rl.limit));
        reply.header('X-RateLimit-Remaining', '0');
        reply.header('X-RateLimit-Reset', String(Math.ceil(rl.resetAt / 1000)));
        reply.header('Retry-After', String(Math.ceil((rl.resetAt - Date.now()) / 1000)));
        reply.code(429).send({ error: 'rate_limited', message: 'Too many requests.' });
        return null;
      }
    }
    (req as any).mind = mind;
    return { type: 'mind', userId: mind.user_id };
  }

  // 4. Try as JWT token
  const payload = verifyToken(rawKey);
  if (payload) {
    // F5-Iter2: check token_version for Bearer-JWT
    if (!(await isTokenVersionValid(payload.userId, payload.tv))) {
      reply.code(401).send({ error: 'token_revoked', message: 'Password was changed. Please log in again.' });
      return null;
    }
    // Rate limit Bearer-token (header) authenticated requests per identity.
    // Internal Docker network IPs are exempt (MCP server, AutoSync, etc.).
    if (!isQueryParamAuth) {
      const rl = checkBearerRateLimit(payload.userId, req.ip || req.socket?.remoteAddress);
      if (rl && !rl.allowed) {
        reply.header('X-RateLimit-Limit', String(rl.limit));
        reply.header('X-RateLimit-Remaining', '0');
        reply.header('X-RateLimit-Reset', String(Math.ceil(rl.resetAt / 1000)));
        reply.header('Retry-After', String(Math.ceil((rl.resetAt - Date.now()) / 1000)));
        reply.code(429).send({ error: 'rate_limited', message: 'Too many requests.' });
        return null;
      }
    }
    // Check if user account is disabled
    const disabled = await isUserDisabled(payload.userId);
    if (disabled) {
      reply.code(403).send({ error: 'account_disabled' });
      return null;
    }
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
  let isQueryParamAuth = false;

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
      const rl = checkQpRateLimitDetailed(ip);
      (req as any).rateLimitInfo = rl; // store for attachRateLimitHeaders
      if (!rl.allowed) {
        reply.header('X-RateLimit-Limit', String(rl.limit));
        reply.header('X-RateLimit-Remaining', '0');
        reply.header('X-RateLimit-Reset', String(Math.ceil(rl.resetAt / 1000)));
        reply.header('Retry-After', String(Math.ceil((rl.resetAt - Date.now()) / 1000)));
        reply.code(429).send({ error: 'rate_limited', message: 'Too many requests with query-param auth. Slow down or use Authorization header.' });
        return false;
      }
      mindKey = query.key;
      isQueryParamAuth = true;
    }
  }

  if (!mindKey) {
    reply.code(401).send({
      error: 'unauthorized',
      message: 'Missing Bearer token. Use Authorization header or ?key=YOUR_MIND_KEY as URL parameter.',
    });
    return false;
  }

  const mind = await getMindByKey(mindKey);
  if (!mind) {
    reply.code(401).send({ error: 'invalid_mind_key', message: 'The provided Mind Key was not found.' });
    return false;
  }

  // Rate limit Bearer-token (header) authenticated requests per identity.
  // Query-param auth is already rate-limited above (60/min per IP), so skip.
  // Internal Docker network IPs are exempt (MCP server, AutoSync, etc.).
  if (!isQueryParamAuth) {
    const rl = checkBearerRateLimit(mind.id, req.ip || req.socket?.remoteAddress);
    if (rl && !rl.allowed) {
      reply.header('X-RateLimit-Limit', String(rl.limit));
      reply.header('X-RateLimit-Remaining', '0');
      reply.header('X-RateLimit-Reset', String(Math.ceil(rl.resetAt / 1000)));
      reply.header('Retry-After', String(Math.ceil((rl.resetAt - Date.now()) / 1000)));
      reply.code(429).send({ error: 'rate_limited', message: 'Too many requests. Slow down or contact admin.' });
      return false;
    }
  }

  (req as any).mind = mind;
  return true;
}
