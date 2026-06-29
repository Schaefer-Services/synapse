/**
 * Fastify request augmentation — adds `userId` and `mind` to the request object.
 * - `userId` is set by requireUser() in src/lib/auth.ts after JWT verification.
 * - `mind` is set by requireMind() in src/lib/auth.ts after Mind Key verification.
 * A7-TYPE-1: Replaces (req as any).userId casts across the codebase.
 * B7-TYPE-2: Replaces (req as any).mind casts across the codebase.
 */
import 'fastify';

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by requireUser() after JWT cookie verification. */
    userId?: string;
    /** Set by requireMind() after Mind Key (X-Mind-Key header or ?key= param) verification. */
    mind?: { id: string; user_id: string; name: string; key: string; [key: string]: any };
    /** Parsed cookies (Fastify exposes this via @fastify/cookie). */
    cookies?: Record<string, string>;
    /** Set by requireMind/requireMindOrUser for rate-limit header attachment. */
    rateLimitInfo?: { allowed: boolean; limit: number; remaining: number; resetAt: number };
  }
}
