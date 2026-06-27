/**
 * Shared utilities for the admin panel sub-routes.
 *
 * Every admin panel page imports these helpers so that auth checks, HTML
 * rendering, and message formatting are consistent across all admin modules.
 */
import type { FastifyRequest, FastifyReply } from 'fastify';
import { isAdmin } from '../../db/index.js';
import { shell, buildImpersonationBanner } from '../routes.js';
import { detectLang } from '../../lib/i18n.js';

// ---------------------------------------------------------------------------
// HTML helpers
// ---------------------------------------------------------------------------

/** Escape a string for safe insertion into HTML text/attribute contexts. */
export function escapeHtml(s: string): string {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Truncate a string to `maxLen` characters, appending '…' if truncated. */
export function truncate(s: string, maxLen: number = 80): string {
  if (!s) return '';
  return s.length > maxLen ? s.slice(0, maxLen) + '…' : s;
}

/** Format an epoch-seconds timestamp as a human-readable date string. */
export function formatDate(epoch: number | null | undefined): string {
  if (!epoch) return '—';
  return new Date(epoch * 1000).toISOString().replace('T', ' ').slice(0, 19);
}

/**
 * Render a flash message banner.
 *
 * @param type  'ok' | 'err' | 'warn' | 'info'
 * @param message  Plain-text message (will be HTML-escaped)
 */
export function flashMessage(type: 'ok' | 'err' | 'warn' | 'info', message: string): string {
  const colors: Record<string, string> = {
    ok: 'border-color:#1a3a26;color:var(--acc2)',
    err: 'border-color:#4a1a1a;color:var(--err)',
    warn: 'border-color:#4a3a1a;color:var(--warn)',
    info: 'border-color:#1a2536;color:var(--acc)',
  };
  return `<div class="card ${type === 'ok' ? 'ok' : type === 'err' ? 'err' : type === 'warn' ? 'warn' : ''}" style="${colors[type] || colors.info}">${escapeHtml(message)}</div>`;
}

// ---------------------------------------------------------------------------
// Auth guard
// ---------------------------------------------------------------------------

/**
 * Admin guard. Returns true if the current session belongs to an admin,
 * otherwise redirects to /user/dashboard and returns false. Handlers must
 * `return` immediately when this returns false.
 */
export async function requireAdmin(req: FastifyRequest, reply: FastifyReply): Promise<boolean> {
  const userId = (req as any).userId as string | undefined;
  if (!userId || !(await isAdmin(userId))) {
    return reply.redirect('/user/dashboard', 303) as any as false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Admin shell wrapper
// ---------------------------------------------------------------------------

/**
 * Render the full HTML page using the shared dark-themed shell, with admin
 * panel nav link and impersonation banner automatically included.
 *
 * This is a convenience wrapper so every admin panel handler doesn't have to
 * repeat the `userId`, `detectLang(req)`, `buildImpersonationBanner(req)`,
 * `showAdminLink=true` boilerplate.
 */
export async function adminShell(
  title: string,
  body: string,
  req: FastifyRequest,
): Promise<string> {
  const userId = (req as any).userId as string | undefined;
  const lang = detectLang(req);
  const banner = await buildImpersonationBanner(req);
  return shell(title, body, userId, lang, banner, true);
}
