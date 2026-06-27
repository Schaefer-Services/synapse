/**
 * Admin Panel — Master plugin that registers all admin sub-modules.
 *
 * This file serves as the single entry point for the admin panel. It:
 *   1. Registers an onRequest auth hook (JWT + disabled-user check)
 *   2. Registers the dashboard with impersonation
 *   3. Delegates to sub-modules for users, minds, memories, computers,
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
      reply.clearCookie(SESSION_COOKIE, { path: '/' });
      return reply.redirect('/auth?tab=login&error=disabled', 303);
    }
    (req as any).userId = payload.userId;
  });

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
