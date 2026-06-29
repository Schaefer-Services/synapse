/**
 * Fastify request augmentation — adds `userId` to the request object.
 * Set by requireUser() in src/lib/auth.ts after JWT verification.
 * A7-TYPE-1: Replaces (req as any).userId casts across the codebase.
 */
import 'fastify';

declare module 'fastify' {
  interface FastifyRequest {
    userId?: string;
  }
}
