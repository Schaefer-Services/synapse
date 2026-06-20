import type { FastifyRequest, FastifyReply } from 'fastify';
import { verifyToken, getMindByKey } from '../db/index.js';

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

// Auth via Mind Key (for LLMs)
export async function requireMind(req: FastifyRequest, reply: FastifyReply): Promise<boolean> {
  const auth = req.headers.authorization || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (!m) {
    reply.code(401).send({ error: 'unauthorized', message: 'Missing Bearer token. Use your Mind Key as Bearer token.' });
    return false;
  }
  const mind = getMindByKey(m[1]);
  if (!mind) {
    reply.code(401).send({ error: 'invalid_mind_key', message: 'The provided Mind Key was not found.' });
    return false;
  }
  (req as any).mind = mind;
  return true;
}
