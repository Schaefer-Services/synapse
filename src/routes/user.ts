import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import rateLimit from '@fastify/rate-limit';
import { SESSION_TTL } from '../lib/config.js';
import {
  createUser, verifyUser, createToken,
  createMind, listMinds, deleteMind, updateMind,
} from '../db/index.js';
import { requireUser } from '../lib/auth.js';
import { detectLang } from '../lib/i18n.js';

const RegisterSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6).max(100),
  display_name: z.string().max(100).optional(),
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(100), // F5-CB-1-14: prevent bcrypt DoS; F5-Iter3: .min(1) reject empty
});

const CreateMindSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional(),
});

const UpdateMindSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  description: z.string().max(500).optional(),
});

export default async function (app: FastifyInstance) {

  // Security: rate-limit authentication endpoints to prevent brute-force
  if (process.env.NODE_ENV !== 'test') {
    await app.register(rateLimit, {
      max: 10,
      timeWindow: '60 seconds',
      addHeaders: { 'x-ratelimit-limit': false, 'x-ratelimit-remaining': false, 'x-ratelimit-reset': false, 'retry-after': false } as any,
      errorResponseBuilder: () => ({ error: 'rate_limited', message: 'Too many requests. Try again later.' }),
    });
  }

  // POST /register (rate-limited in production)
  app.post('/register', async (req, reply) => {
    const parsed = RegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.flatten() });
    }
    try {
      const user = await createUser(parsed.data.email, parsed.data.password, parsed.data.display_name);
      const token = createToken(user.id, user.token_version);
      reply.setCookie('memory_session', token, {
        httpOnly: true, secure: process.env.NODE_ENV !== 'test',
        sameSite: 'strict', path: '/', maxAge: SESSION_TTL,
      });
      return reply.send({ status: 'registered', user: { id: user.id, email: user.email }, token });
    } catch (e: any) {
      // Detect duplicate-email constraint violations.
      // SQLite error: "UNIQUE constraint failed: users.email" (contains "UNIQUE")
      // PostgreSQL error: code '23505' (unique_violation), message "duplicate key
      //   value violates unique constraint \"users_email_key\"" (lowercase "unique")
      // We check the PG error code first (most reliable), then fall back to a
      // case-insensitive message check for SQLite compatibility / defense in depth.
      const isUniqueViolation =
        e?.code === '23505' ||
        (typeof e?.message === 'string' && e.message.toLowerCase().includes('unique'));
      if (isUniqueViolation) {
        // Security: return same generic success response as a real registration
        // to prevent user enumeration (Cycle D, M-5 fix).
        return reply.code(200).send({ status: 'registered', message: 'If the email was not registered, an account has been created. Please check your email.' });
      }
      return reply.code(500).send({ error: 'register_failed', message: 'Registration failed. Please try again.' });
    }
  });

  // POST /login
  app.post('/login', async (req, reply) => {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body' });
    }
    const user = await verifyUser(parsed.data.email, parsed.data.password);
    if (!user) {
      return reply.code(401).send({ error: 'invalid_credentials' });
    }
    const token = createToken(user.id, user.token_version);
    reply.setCookie('memory_session', token, {
      httpOnly: true, secure: process.env.NODE_ENV !== 'test',
      sameSite: 'strict', path: '/', maxAge: SESSION_TTL,
    });
    return reply.send({ status: 'ok', user: { id: user.id, email: user.email, display_name: user.display_name }, token });
  });

  // POST /logout
  app.post('/logout', async (_req, reply) => {
    // D5-2: clearCookie must mirror setCookie flags (secure, sameSite) or
    // browsers may refuse to delete the cookie, leaving stale sessions.
    reply.clearCookie('memory_session', { path: '/', secure: process.env.NODE_ENV !== 'test', sameSite: 'strict' });
    return reply.send({ status: 'logged_out' });
  });

  // POST /minds – create a new mind
  app.post('/minds', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = req.userId!;

    const parsed = CreateMindSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.flatten() });
    }

    const mind = await createMind(userId, parsed.data.name, parsed.data.description, detectLang(req));
    return reply.send({
      status: 'created',
      mind: {
        id: mind.id,
        name: mind.name,
        description: mind.description,
        mind_key: mind.mind_key,
      },
      message: 'Use the mind_key as Bearer token for /memory endpoints.',
    });
  });

  // GET /minds – list minds
  app.get('/minds', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = req.userId!;
    const minds = await listMinds(userId);
    // Security: truncate mind keys in list response (full key only on dedicated endpoint)
    return {
      minds: minds.map((m: any) => ({
        ...m,
        mind_key: m.mind_key ? m.mind_key.slice(0, 12) + '...' : null,
      })),
      count: minds.length,
    };
  });

  // PUT /minds/:id – update mind name/description
  app.put<{ Params: { id: string } }>('/minds/:id', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = req.userId!;

    const parsed = UpdateMindSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.flatten() });
    }

    const updated = await updateMind(userId, req.params.id, parsed.data.name, parsed.data.description);
    if (!updated) return reply.code(404).send({ error: 'not_found' });
    return reply.send({
      status: 'updated',
      mind: {
        id: updated.id,
        name: updated.name,
        description: updated.description,
      },
    });
  });

  // DELETE /minds/:id
  app.delete<{ Params: { id: string } }>('/minds/:id', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = req.userId!;
    const deleted = await deleteMind(userId, req.params.id);
    if (!deleted) return reply.code(404).send({ error: 'not_found' });
    return reply.send({ status: 'deleted', id: req.params.id });
  });

}
