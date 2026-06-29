/**
 * Admin Panel — Master plugin that registers all admin sub-modules.
 *
 * This file serves as the single entry point for the admin panel. It:
 *   1. Registers an onRequest auth hook (JWT + disabled-user check)
 *   2. Registers a CSRF guard on all mutating requests (POST/PUT/DELETE)
 *   3. Registers the dashboard with impersonation
 *   4. Delegates to sub-modules for users, minds, memories, computers,
 *      audit/cron/webhooks, tasks/scripts, and import/export
 *
 * All routes are under `/admin/panel/*`.
 *
 * Auth model:
 *   - onRequest hook verifies `memory_session` JWT cookie
 *   - Disabled users are bounced to /login
 *   - Every handler calls `requireAdmin()` from shared.js
 *   - Non-admins are redirected to /user/dashboard
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  verifyToken, isAdmin, isUserDisabled, createToken,
} from '../db/index.js';
import { SESSION_TTL } from '../lib/config.js';
import { verifySameOrigin } from './panel/shared.js';
import rateLimit from '@fastify/rate-limit';

import adminDashboardRoutes from './panel/dashboard.js';
import adminUsersRoutes from './panel/users.js';
import adminMindsRoutes from './panel/minds.js';
import adminMemoriesRoutes from './panel/memories.js';
import adminComputersRoutes from './panel/computers.js';
import adminAuditCronWebhooksRoutes from './panel/audit-cron-webhooks.js';
import adminTasksScriptsRoutes from './panel/tasks-scripts.js';
import adminImportExportRoutes from './panel/import-export.js';

const SESSION_COOKIE = 'memory_session';

const adminPanelPlugin: FastifyPluginAsync = async (app) => {
  // ===================================================================
  // Auth + disabled-user guard
  // ===================================================================
  // We register our own onRequest hook because Fastify plugins are
  // encapsulated by default — the parent adminRoute's onRequest hook does
  // not propagate into this sibling plugin.
  app.addHook('onRequest', async (req, reply) => {
    const cookie = (req as any).cookies?.[SESSION_COOKIE];
    if (!cookie) return reply.redirect('/user/login', 303);
    const payload = verifyToken(cookie);
    if (!payload) return reply.redirect('/user/login', 303);
    // Disabled-user lockout.
    if (await isUserDisabled(payload.userId)) {
      // D5-2: clearCookie must mirror setCookie flags
      reply.clearCookie(SESSION_COOKIE, { path: '/', secure: process.env.NODE_ENV !== 'test', sameSite: 'strict' });
      return reply.redirect('/auth?tab=login&error=disabled', 303);
    }
    (req as any).userId = payload.userId;
  });

  // ===================================================================
  // CSRF guard for mutating requests (D2-1)
  // ===================================================================
  // All POST/PUT/DELETE/PATCH requests to the admin panel must originate
  // from the same site. This prevents CSRF attacks where a malicious page
  // submits forms to the admin panel while the victim is logged in.
  // GET requests are unaffected (they are idempotent and don't modify state).
  app.addHook('onRequest', async (req, reply) => {
    if (req.method === 'POST' || req.method === 'PUT' || req.method === 'DELETE' || req.method === 'PATCH') {
      if (!verifySameOrigin(req, reply)) return;
    }
  });

  // ===================================================================
  // D5-15: Rate limiting for admin panel
  // ===================================================================
  // Prevents compromised admin sessions from exfiltrating data at unlimited speed.
  // 2026-06-29: TEMPORARILY DISABLED for debugging the event-loop deadlock.
  // The /health endpoint is served by the root app (not this plugin), so it
  // shouldn't be affected by this rate limiter. But we're disabling all
  // non-essential plugins to isolate the bug.
  // if (process.env.NODE_ENV !== 'test') {
  //   await app.register(rateLimit, {
  //     max: 300,
  //     timeWindow: '60 seconds',
  //     addHeaders: {} as any,
  //     errorResponseBuilder: () => ({ error: 'rate_limited', message: 'Too many requests. Try again later.' }),
  //   });
  // }

  // ===================================================================
  // Register all admin panel sub-modules
  // ===================================================================

  // Dashboard (GET /admin/panel, GET /admin/panel/stats, etc.) and Impersonation
  app.register(adminDashboardRoutes);

  // User management (CRUD, toggle admin, reset password, etc.)
  app.register(adminUsersRoutes);

  // Mind management (list all, detail, edit, export, import, regenerate key, delete)
  app.register(adminMindsRoutes);

  // Memory management (list all, search, bulk delete, bulk verify)
  app.register(adminMemoriesRoutes);

  // Computer management (list all, detail, toggle disabled, delete)
  app.register(adminComputersRoutes);

  // Audit log, cron jobs, webhooks
  app.register(adminAuditCronWebhooksRoutes);

  // Tasks & Scripts management
  app.register(adminTasksScriptsRoutes);

  // Bulk import/export
  app.register(adminImportExportRoutes);
};

export default adminPanelPlugin;