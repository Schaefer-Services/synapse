/**
 * Shared configuration constants.
 * L-2: Centralized session TTL — previously defined as `30 * 86400` in 4 separate locations.
 * Configurable via SESSION_TTL_SECONDS env var; default: 2592000 (30 days).
 */
export const SESSION_TTL = parseInt(process.env.SESSION_TTL_SECONDS || '2592000', 10);