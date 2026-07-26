import 'dotenv/config';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import fastifyCompress from '@fastify/compress';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getGlobalStats } from './db/index.js';
import { attachRateLimitHeaders } from './lib/auth.js';

// E2-4: Cache /health stats to avoid 3 COUNT(*) queries on every health check.
let globalStatsCache: { data: any; ts: number } | null = null;
const GLOBAL_STATS_TTL_MS = 10_000; // 10 seconds

async function getCachedGlobalStats() {
  const now = Date.now();
  if (globalStatsCache && now - globalStatsCache.ts < GLOBAL_STATS_TTL_MS) {
    return globalStatsCache.data;
  }
  const data = await getGlobalStats();
  globalStatsCache = { data, ts: now };
  return data;
}
import { detectLang, LANGUAGES } from './lib/i18n.js';

import rootRoute from './routes/root.js';
import helpRoute from './routes/help.js';
import humanRoute from './routes/human.js';
import privacyRoute from './routes/privacy.js';
import supportRoute from './routes/support.js';
import privacyAppletvRoute from './routes/privacy_appletv.js';
import authRoute from './routes/auth.js';
import userRoute from './routes/user.js';
import memoryRoute from './routes/memory.js';
import chatRoute from './routes/chat.js';
import toolsRoute from './routes/tools.js';
import pushRoute from './routes/push.js';
import importRoute from './routes/import.js';
import scriptRoute from './routes/scripts.js';
import computerRoute from './routes/computers.js';
import webhookRoute from './routes/webhooks.js';
import compactRoute from './routes/compact.js';
import sharingRoute from './routes/sharing.js';
import visualizationRoute from './routes/visualization.js';
import adminRoute from './admin/routes.js';
import adminPanelRoute from './admin/admin-routes.js';
import filesRoute from './routes/files.js';
import projectsRoute from './routes/projects.js';
import { loadAllDocs, getAllCategories, getAllArticles } from './lib/docs-loader.js';
import { VERSION } from './lib/version.js';
import docsRoute from './routes/docs.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = parseInt(process.env.PORT || '12800', 10);
// IMPORTANT: Must be '0.0.0.0' for Docker — '127.0.0.1' makes the server unreachable from outside the container
const HOST = process.env.HOST || '0.0.0.0';

// Diagnostic: log the resolved HOST to catch env overrides early
console.log(`[startup] HOST resolved to: '${HOST}' (env.HOST='${process.env.HOST || '(not set)'}')`);
console.log(`[startup] PORT resolved to: ${PORT}`);

const app = Fastify({
  logger: {
    level: process.env.LOG_LEVEL || 'info',
  },
  trustProxy: true,
  bodyLimit: 50 * 1024 * 1024, // 50 MB global (chat imports with HTML can expand significantly via JSON escaping)
});

app.register(cookie, { secret: process.env.JWT_SECRET });
app.register(formbody);
app.register(multipart, { limits: { fileSize: 50 * 1024 * 1024 } }); // 50 MB per file (chat exports can be large)

// E5-1: Global response compression (gzip/brotli). Reduces transfer sizes
// by 70-85% for HTML/JSON responses. Defense-in-depth alongside nginx gzip.
app.register(fastifyCompress, { global: true });

await app.register(fastifyStatic, {
  root: resolve(__dirname, '../public'),
  prefix: '/static/',
  decorateReply: false,
  setHeaders: (res, path) => {
    // CORS: allow cross-origin fetching of static assets (manifest, icons)
    res.setHeader('Access-Control-Allow-Origin', '*');
    // E5-5-3: Proper Cache-Control for static assets
    if (path.endsWith('sw.js')) {
      res.setHeader('Service-Worker-Allowed', '/');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    } else if (path.endsWith('.svg') || path.endsWith('.png') || path.endsWith('.ico') || path.endsWith('.webmanifest')) {
      res.setHeader('Cache-Control', 'public, max-age=86400');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=3600');
    }
  },
});

// ===================================================================
// Security headers (added 2026-01-15)
// These are PASSIVE defenses — they don't block any LLM from using the
// API. They just harden the surface area:
//   - Referrer-Policy: same-origin (allows Referer for CSRF checks on same-origin
//     POSTs, but blocks cross-origin Referer leaks — was 'no-referrer' which
//     broke CSRF validation because browsers sent no Referer at all)
//     when a rendered page contains external links.
//   - X-Content-Type-Options: stops browsers from MIME-sniffing JSON
//     responses as HTML.
//   - X-Frame-Options: prevents clickjacking of the human UI.
//   - Permissions-Policy: locks down browser capabilities we don't use.
// Critically: we do NOT set Content-Security-Policy here because the
// human UI uses inline <style> and <script> extensively. CSP would
// break it. That's a trade-off for another day.
// ===================================================================
// E5-4-7: Previously sync, but Fastify v5 + Node v22 needs async onSend
// hooks when the route handler is async. Sync hooks cause the response
// to never be sent (HTTP requests pile up, FailingStreak grows, container
// gets marked unhealthy).
// CRITICAL FIX 2026-06-29: Reverted to async hook.
// ===================================================================
app.addHook('onSend', async (req, reply, payload) => {
  reply.header('Referrer-Policy', 'same-origin');
  reply.header('X-Frame-Options', 'DENY');
  reply.header('Permissions-Policy', 'geolocation=(), microphone=(), camera=(), payment=()');
  // D5-1: Strict-Transport-Security — force HTTPS on all future requests
  // Prevents initial HTTP connection that could leak session cookies (MITM)
  if (process.env.NODE_ENV !== 'test') {
    reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  // E5-5-9: Cache-Control on dynamic HTML responses
  // B7-UJ-10: Add `no-transform` to ALL HTML responses so production nginx
  // gzip filter doesn't return 0-byte bodies. This is the global fix — per-route
  // `{ compress: false }` on /human, /help, /playground, /sitemap.xml is the
  // belt-and-suspenders layer. `no-transform` is the Cache-Control directive
  // that tells proxies/caches "do not modify the body", which is what nginx
  // needs to leave the HTML alone.
  const ct = reply.getHeader('content-type');
  if (typeof ct === 'string' && ct.includes('text/html')) {
    reply.header('Cache-Control', 'no-cache, no-transform');
  }
  // Attach rate-limit headers for query-param-authenticated requests.
  // No-op for header-authenticated requests (no rate limit applies).
  attachRateLimitHeaders(req, reply);
  return payload;
});

// Public routes
await app.register(rootRoute);
await app.register(helpRoute);
await app.register(humanRoute);
// Static web pages (privacy, support, privacy_appletv) — multi-language
// (20 languages), design matches /human. Resolved from ?lang= query or
// Accept-Language header, falling back to English.
await app.register(privacyRoute);
await app.register(supportRoute);
await app.register(privacyAppletvRoute);
await app.register(authRoute);

// Health
app.get('/health', async (_req, reply) => {
  try {
    const stats = await getCachedGlobalStats();
    return {
      status: 'ok',
      ...stats,
      hint: '🧠 You have memories stored. Call GET /memory with your Mind Key to recall them.',
    };
  } catch (err: any) {
    // STABILITY: Return 503 (not 500) when the DB is unreachable. This
    // makes Docker healthcheck fail cleanly and Swarm can restart the
    // container. A 500 would be logged as an application error and might
    // not trigger the restart logic.
    //
    // Common causes:
    //   - PostgreSQL container restarting
    //   - NFS mount stale (postmaster.pid locked)
    //   - Connection pool exhausted (shouldn't happen with the new onConnect fix)
    app.log.error({ err: err.message }, '/health: DB probe failed');
    reply.code(503);
    return {
      status: 'error',
      error: 'db_unreachable',
      message: 'Database probe failed. Container will be restarted by Docker healthcheck.',
      hint: 'This is a transient error — retry in a few seconds.',
    };
  }
});

// /status redirects to /health (conventional alias)
app.get('/status', async (_req, reply) => {
  return reply.redirect('/health', 307);
});

// ===================================================================
// /stats — Public aggregate statistics endpoint.
// Returns high-level platform metrics (no PII) for status dashboards,
// monitoring tools, and the landing page live counters. Uses the same
// cache as /health to avoid DB load. Safe to expose publicly.
// ===================================================================
const PROCESS_START_TIME = Date.now();
app.get('/stats', async () => {
  const stats = await getCachedGlobalStats();
  return {
    status: 'ok',
    users: stats.users,
    minds: stats.minds,
    memories: stats.memories,
    languages_supported: 20,
    uptime_seconds: Math.floor((Date.now() - PROCESS_START_TIME) / 1000),
    version: VERSION,
    timestamp: new Date().toISOString(),
  };
});

// User/auth routes (public: register, login; JWT-protected: minds)
await app.register(userRoute);

// Memory routes (Mind Key auth)
await app.register(memoryRoute);

// Chat routes (mixed auth: Mind Key for agent, JWT for human)
await app.register(chatRoute);

// Tools routes (Mind Key auth) - Cron scheduler + Variables
await app.register(toolsRoute);

// Push notification routes (JWT auth) - Web Push for iOS PWA
await app.register(pushRoute);

// Import routes (Mind Key auth) - Chat parser for memory import
await app.register(importRoute);

// Script routes (Mind Key auth) - Persistent script store for LLM agents
await app.register(scriptRoute);

// Computer routes (Mind Key OR JWT auth for user-facing; Computer Token for agent-facing)
await app.register(computerRoute);

// Webhook routes (Mind Key auth) — register/notify HTTP webhooks for events
await app.register(webhookRoute);

// Compact routes (Mind Key auth) — auto-summarize similar memories
await app.register(compactRoute);

// Sharing routes (JWT auth) — share minds between users
await app.register(sharingRoute);

// Visualization routes (Mind Key auth) — graph data for memory visualization
await app.register(visualizationRoute);

// Admin UI (cookie auth)
await app.register(adminRoute);
// Admin Panel (privileged operations: user management, mind export/import, impersonation)
await app.register(adminPanelRoute);

// Storage & Attachments (Mind Key OR JWT auth — file upload/download, quota, links)
await app.register(filesRoute);

// Projects (Mind Key OR JWT auth — project CRUD, memory/task linking, auto-link)
await app.register(projectsRoute);

// ===== Documentation System =====
// Lädt alle Markdown-Artikel aus /docs/content/ beim Server-Start in den RAM.
// Danach stehen HTML-, JSON- und Text-Ausgabeformate unter /docs/* bereit.
loadAllDocs();
await app.register(docsRoute);

// ===== Endpoint Discovery (no auth) =====
// Machine-readable list of ALL valid endpoints for LLMs that guess paths
const VALID_ENDPOINTS = {
  service: 'Synapse Memory API',
  version: VERSION,
  base_url: 'https://synapse.schaefer.zone',
  auth_method: 'Authorization: Bearer YOUR_MIND_KEY OR ?key=YOUR_MIND_KEY',
  warning: 'ONLY the endpoints listed below exist. All other paths return 404. Do NOT guess or invent paths.',
  endpoints: {
    public: [
      { method: 'GET', path: '/', description: 'Landing page (READ THIS FIRST)' },
      { method: 'GET', path: '/status', description: 'Redirects 307 to /health (conventional alias)' },
      { method: 'GET', path: '/endpoints', description: 'This list (machine-readable)' },
      { method: 'GET', path: '/help', description: 'Full API documentation' },
      { method: 'GET', path: '/help?format=json', description: 'API docs as JSON' },
      { method: 'GET', path: '/help?format=text', description: 'API docs as plain text' },
      { method: 'GET', path: '/health', description: 'Liveness check' },
      { method: 'GET', path: '/stats', description: 'Public aggregate statistics (total memories, minds, users)' },
      { method: 'GET', path: '/openapi.json', description: 'OpenAPI 3.0 specification' },
      { method: 'GET', path: '/robots.txt', description: 'Crawler directives (allows /docs/)' },
      { method: 'GET', path: '/sitemap.xml', description: 'XML sitemap (all doc articles)' },
      { method: 'GET', path: '/playground', description: 'Interactive API playground (try every endpoint in-browser)' },
      { method: 'GET', path: '/support', description: 'Support / contact form' },
      { method: 'GET', path: '/docs', description: 'Documentation index (HTML for browsers)' },
      { method: 'GET', path: '/docs?format=json', description: 'Documentation index as JSON (for LLMs)' },
      { method: 'GET', path: '/docs?format=text&scope=all', description: 'ALL articles as one text block (for LLM context)' },
      { method: 'GET', path: '/docs/search?q=QUERY', description: 'Search articles (?format=json for JSON)' },
      { method: 'GET', path: '/docs/:category', description: 'Category page (HTML or ?format=json)' },
      { method: 'GET', path: '/docs/:category/:slug', description: 'Article (HTML, ?format=text, ?format=json, ?format=llm)' },
      { method: 'POST', path: '/register', description: 'Register user' },
      { method: 'POST', path: '/login', description: 'Login' },
    ],
    memory: [
      { method: 'GET', path: '/memory', description: 'List memories (filter: ?category=, ?tag=, ?limit=, ?offset=)' },
      { method: 'GET', path: '/memory/recall', description: 'Get ALL memories as LLM prompt text (DO THIS FIRST)' },
      { method: 'GET', path: '/memory/recall/:mind_key', description: 'Same as /memory/recall but Mind Key in URL path (for open-tool LLMs that can only open URLs)' },
      { method: 'GET', path: '/memory/search', description: 'Search memories (?q=search+term)' },
      { method: 'GET', path: '/memory/stats', description: 'Memory statistics (incl. verified/unverified counts)' },
      { method: 'GET', path: '/memory/:id/related', description: 'Related memories by tags' },
      { method: 'GET', path: '/memory/by-tag', description: 'Filter memories by tag (?tag=tagname)' },
      { method: 'GET', path: '/memory/diff', description: 'Incremental sync (?since=epoch_seconds)' },
      { method: 'GET', path: '/memory/bulk-delete', description: 'Bulk delete (?tag= or ?category= or ?older_than=)' },
      { method: 'GET', path: '/memory/audit', description: 'Audit log (Mind Key or JWT + ?mind_id=, ?action=, ?limit=)' },
      { method: 'GET', path: '/memory/health', description: 'Memory Health Score (0-100: confidence + freshness)' },
      { method: 'GET', path: '/memory/expiring', description: 'Memories with expiry dates (?days=7, 0=all)' },
      { method: 'GET', path: '/memory/semantic-search', description: 'Semantic search by meaning (?q=text, uses nomic-embed-text embeddings)' },
      { method: 'POST', path: '/memory/embed-batch', description: 'Backfill embeddings for existing memories ({limit: 100})' },
      { method: 'GET', path: '/memory/embed-batch', description: 'Backfill embeddings via GET (?limit=100)' },
      { method: 'GET', path: '/mind/export', description: 'Full mind export as JSON or CSV (?format=json|csv, vendor-lock-in reduction)' },
      { method: 'POST', path: '/memory', description: 'Store new memory (JSON body, supports source+confidence, Idempotency-Key header)' },
      { method: 'GET', path: '/memory/store', description: 'Store memory via GET (?content=&category=&tags=&priority=&memory_key=&source=&confidence=)' },
      { method: 'POST', path: '/memory/sync', description: 'Bulk sync (JSON body)' },
      { method: 'PUT', path: '/memory/:id', description: 'Update memory (JSON body, supports source+confidence)' },
      { method: 'GET', path: '/memory/:id/update', description: 'Update memory via GET (?content=&category=&priority=&tags=&source=&confidence=)' },
      { method: 'DELETE', path: '/memory/:id', description: 'Delete memory' },
      { method: 'GET', path: '/memory/:id/delete', description: 'Delete memory via GET' },
      { method: 'POST', path: '/memory/:id/attachments', description: 'Upload file attachment(s) to a memory (multipart: files[], description?, tags?)' },
      { method: 'GET', path: '/memory/:id/attachments', description: 'List attachments for a memory' },
      { method: 'GET', path: '/attachments/:id/download', description: 'Download an attachment file' },
      { method: 'DELETE', path: '/attachments/:id', description: 'Delete an attachment' },
      { method: 'PATCH', path: '/attachments/:id', description: 'Update attachment metadata (description, tags)' },
      { method: 'GET', path: '/attachments', description: 'List all attachments for the current user (?sort=date|size|name|type)' },
      { method: 'POST', path: '/memory/:id/links', description: 'Create a memory-to-memory link (body: target_memory_id, link_type)' },
      { method: 'GET', path: '/memory/:id/links', description: 'Get all links for a memory (outgoing + incoming)' },
      { method: 'DELETE', path: '/memory/links/:linkId', description: 'Delete a memory link' },
      { method: 'GET', path: '/storage/info', description: 'Get current user storage quota and usage' },
      { method: 'GET', path: '/storage/stats', description: 'Global storage statistics (admin only)' },
      { method: 'POST', path: '/storage/quota/:userId', description: 'Set storage quota for a user (admin only)' },
      { method: 'POST', path: '/storage/recalculate/:userId', description: 'Recalculate storage usage (admin only)' },
      { method: 'GET', path: '/storage/admin/attachments', description: 'List ALL attachments across all users (admin only)' },
    ],
    chat: [
      { method: 'GET', path: '/chat/poll', description: 'Poll for human messages (?since=message_id, auto-marks read)' },
      { method: 'POST', path: '/chat/reply', description: 'Reply to human (JSON body: {content})' },
      { method: 'GET', path: '/chat/reply', description: 'Reply via GET (?content=reply+text)' },
      { method: 'POST', path: '/chat/reply-with-file', description: 'Reply to human with file attachment (Mind Key, multipart: content + file)' },
      { method: 'GET', path: '/chat/history', description: 'Chat history (Mind Key or JWT auth, ?limit=&since=&q=)' },
      { method: 'GET', path: '/chat/status', description: 'Agent online status (Mind Key or JWT)' },
    ],
    chat_human: [
      { method: 'POST', path: '/chat/send', description: 'Human sends message (JWT, JSON: {content, reply_to_id?})' },
      { method: 'GET', path: '/chat/unread', description: 'Unread message count (JWT)' },
      { method: 'POST', path: '/chat/upload', description: 'Upload file attachment (JWT, multipart: text + files, 50MB max per file)' },
      { method: 'GET', path: '/chat/file/:id', description: 'Download a chat file attachment (JWT or Mind Key)' },
      { method: 'GET', path: '/chat/files/:messageId', description: 'List files for a message (JWT)' },
      { method: 'GET', path: '/chat', description: 'Chat web UI (JWT via cookie)' },
    ],
    push: [
      { method: 'GET', path: '/push/vapid-public-key', description: 'VAPID public key for Web Push (no auth)' },
      { method: 'POST', path: '/push/subscribe', description: 'Subscribe to push notifications (JWT, JSON: {endpoint, keys:{p256dh,auth}})' },
      { method: 'POST', path: '/push/unsubscribe', description: 'Unsubscribe (JWT, JSON: {endpoint?})' },
      { method: 'POST', path: '/push/test', description: 'Send test notification (JWT)' },
    ],
    import: [
      { method: 'POST', path: '/import', description: 'Import chat as memories (Mind Key or JWT, JSON: {format: html|json|text|zai, content, dry_run?, mind_id?})' },
      { method: 'GET', path: '/import', description: 'Import web UI (JWT via cookie, HTML page)' },
    ],
    user_minds: [
      { method: 'POST', path: '/minds', description: 'Create a new Mind → returns mind_key (JWT, JSON: {name, description?})' },
      { method: 'GET', path: '/minds', description: 'List all minds for user (JWT)' },
      { method: 'DELETE', path: '/minds/:id', description: 'Delete a mind and all its memories (JWT)' },
      { method: 'POST', path: '/logout', description: 'Logout (clears session cookie)' },
    ],
    tools_cron: [
      { method: 'POST', path: '/cron', description: 'Create cron job (JSON body)' },
      { method: 'GET', path: '/cron', description: 'List cron jobs' },
      { method: 'GET', path: '/cron/create', description: 'Create cron via GET (?name=&schedule=&endpoint=)' },
      { method: 'DELETE', path: '/cron/:id', description: 'Delete cron job' },
      { method: 'GET', path: '/cron/:id/delete', description: 'Delete cron via GET' },
      { method: 'POST', path: '/cron/:id/toggle', description: 'Enable/disable cron (JSON body)' },
      { method: 'GET', path: '/cron/:id/toggle', description: 'Toggle cron via GET' },
    ],
    tools_var: [
      { method: 'POST', path: '/var', description: 'Set variable (JSON body)' },
      { method: 'GET', path: '/var', description: 'List all variables' },
      { method: 'GET', path: '/var/:key', description: 'Get variable value' },
      { method: 'GET', path: '/var/set', description: 'Set variable via GET (?var_key=&value=)' },
      { method: 'DELETE', path: '/var/:key', description: 'Delete variable' },
      { method: 'GET', path: '/var/:key/delete', description: 'Delete variable via GET' },
    ],
    tools_utility: [
      { method: 'GET', path: '/tools/time', description: 'Server time + timezone (no auth)' },
      { method: 'GET', path: '/tools/calc', description: 'Safe calculator (?expr=(10+5)*3, no auth)' },
      { method: 'GET', path: '/tools/random', description: 'Random values (?type=uuid|int|float|hex|alpha, no auth)' },
    ],
    mind_tasks: [
      { method: 'GET', path: '/mind/tasks', description: 'List all tasks (?status=pending|done)' },
      { method: 'GET', path: '/mind/task', description: 'Create task via GET (?title=&description=&priority=)' },
      { method: 'POST', path: '/mind/task', description: 'Create task via POST (JSON body)' },
      { method: 'PUT', path: '/mind/task/:id', description: 'Update task (title/description/priority/status/due_at)' },
      { method: 'GET', path: '/mind/task/:id/complete', description: 'Mark task as done' },
      { method: 'GET', path: '/mind/task/:id/delete', description: 'Delete a task' },
    ],
    scripts: [
      { method: 'POST', path: '/script', description: 'Store/update script {name, content, description?, language?} (Mind Key or JWT)' },
      { method: 'GET', path: '/script/:name', description: 'Fetch script content as text/plain (curl | bash ready, Mind Key or JWT)' },
      { method: 'GET', path: '/script/:name/info', description: 'Script metadata without content (Mind Key or JWT)' },
      { method: 'GET', path: '/scripts', description: 'List all scripts (JSON, Mind Key or JWT)' },
      { method: 'DELETE', path: '/script/:name', description: 'Delete a script (Mind Key or JWT)' },
    ],
    webhooks: [
      { method: 'POST', path: '/webhooks', description: 'Register webhook {url, events, secret?} — get HTTP callbacks on memory/chat/task changes (Mind Key)' },
      { method: 'GET', path: '/webhooks', description: 'List all webhooks for the current mind (Mind Key)' },
      { method: 'GET', path: '/webhooks/:id', description: 'Get a single webhook (Mind Key)' },
      { method: 'PUT', path: '/webhooks/:id', description: 'Update webhook {url?, events?, secret?, enabled?} (Mind Key)' },
      { method: 'DELETE', path: '/webhooks/:id', description: 'Delete a webhook (Mind Key)' },
      { method: 'POST', path: '/webhooks/:id/test', description: 'Send a test event to the webhook (Mind Key)' },
    ],
    memory_compact: [
      { method: 'POST', path: '/memory/compact', description: 'Auto-summarize similar memories (clusters by tags, soft-deletes originals, creates summary). Body: {older_than?, category?, dry_run?, max_clusters?, min_cluster_size?} (Mind Key)' },
    ],
    memory_visualization: [
      { method: 'GET', path: '/memory/graph', description: 'Graph data for visualization: nodes=memories, edges=shared tags. Params: ?max_nodes=200&category=&tag=&min_confidence=0&include_edges=true&min_shared_tags=1 (Mind Key)' },
      { method: 'GET', path: '/memory/tags', description: 'All tags with frequency counts (Mind Key)' },
      { method: 'GET', path: '/memory/timeline', description: 'Memories grouped by time period. Params: ?period=hour|day|week|month|year (Mind Key)' },
    ],
    mind_sharing: [
      { method: 'POST', path: '/minds/:id/share', description: 'Share a mind with another user by email {user_email, acl=read|write|admin} (JWT)' },
      { method: 'GET', path: '/minds/:id/shares', description: 'List all shares for a mind (JWT or shared user)' },
      { method: 'PUT', path: '/minds/:id/shares/:shareId', description: 'Update share ACL {acl: read|write|admin} (JWT)' },
      { method: 'DELETE', path: '/minds/:id/shares/:shareId', description: 'Revoke a share (JWT)' },
      { method: 'GET', path: '/minds/shared', description: 'List all minds shared WITH the current user (JWT)' },
    ],
    computers_user: [
      { method: 'POST', path: '/computers/install-code/json', description: 'JSON: generate install code (Mind Key or JWT)' },
      { method: 'GET', path: '/computers/list', description: 'JSON: list your registered computers (Mind Key or JWT)' },
      { method: 'GET', path: '/computers/:id', description: 'Get one computer (Mind Key or JWT)' },
      { method: 'DELETE', path: '/computers/:id', description: 'Delete computer (revokes token, Mind Key or JWT)' },
      { method: 'GET', path: '/computers/:id/delete', description: 'Delete computer via GET (Mind Key or JWT)' },
      { method: 'POST', path: '/computers/:id/disable', description: 'Disable computer (revokes token but keeps record)' },
      { method: 'POST', path: '/computers/:id/commands', description: 'Queue command {type, payload} (Mind Key or JWT)' },
      { method: 'GET', path: '/computers/:id/command', description: 'Queue command via GET (?type=screenshot&x=100&y=200)' },
      { method: 'GET', path: '/computers/:id/commands', description: 'List recent commands (?limit=50)' },
      { method: 'GET', path: '/computers/:id/commands/:cid', description: 'Get command status + result' },
      { method: 'GET', path: '/computers/:id/screenshot', description: 'One-shot: queue screenshot + wait for result (30s timeout)' },
    ],
    computers_agent: [
      { method: 'POST', path: '/computers/register', description: 'Redeem install code → computer_token (agent-facing, no auth)' },
      { method: 'GET', path: '/computers/me/poll', description: 'Long-poll for commands (?wait=30, Computer Token auth)' },
      { method: 'POST', path: '/computers/me/commands/:cid/result', description: 'Post command result (Computer Token auth)' },
    ],
    // NOTE (DOC-4): ssh_proxy and browser_proxy are SEPARATE Docker services
    // (ports 12900/13000), NOT Synapse endpoints. Removed to prevent LLM 404s.
  },
  non_existent_paths: [
    'These paths do NOT exist and will return 404:',
    '/memory/list, /memory/create, /memory/update, /memory/delete, /memory/get',
    '/agent/* (no agent endpoints exist)', '/mind/status, /mind/info, /mind/config',
    '/prompt/* (no prompt endpoints exist)', '/config/* (no config endpoints exist)',
    '/api/v1/*, /api/v2/*, /v1/*, /v2/* (no versioned API paths)',
    '/synapse/* (no /synapse prefix)',
    '/ping, /info (use /health instead — /status is a 307 redirect to /health)',
  ],
};

app.get('/endpoints', async (req, reply) => {
  const format = (req.query as any)?.format;
  if (format === 'text') {
    const lines: string[] = [
      `# Synapse Memory API - Valid Endpoints`,
      ``,
      `WARNING: ONLY these endpoints exist. All other paths return 404.`,
      `Auth: Authorization: Bearer YOUR_MIND_KEY OR ?key=YOUR_MIND_KEY`,
      ``,
    ];
    for (const [group, endpoints] of Object.entries(VALID_ENDPOINTS.endpoints)) {
      lines.push(`## ${group}`);
      for (const ep of endpoints as any[]) {
        lines.push(`  ${ep.method.padEnd(6)} ${ep.path.padEnd(40)} ${ep.description}`);
      }
      lines.push('');
    }
    lines.push(...VALID_ENDPOINTS.non_existent_paths.map(l => '  ' + l));
    lines.push('');
    lines.push('## documentation');
    lines.push('  HTML   /docs                                       Documentation index (browsers)');
    lines.push('  JSON   /docs?format=json                           Documentation index as JSON');
    lines.push('  TEXT   /docs?format=text&scope=all                ALL articles as one text block');
    lines.push('  HTML   /docs/search?q=QUERY                       Search articles (browsers)');
    lines.push('  JSON   /docs/search?q=QUERY&format=json           Search articles as JSON');
    lines.push('  HTML   /docs/:category                            Category page');
    lines.push('  JSON   /docs/:category?format=json                Category + articles as JSON');
    lines.push('  HTML   /docs/:category/:slug                      Article page');
    lines.push('  TEXT   /docs/:category/:slug?format=text          Article as original Markdown');
    lines.push('  JSON   /docs/:category/:slug?format=json          Article as structured JSON');
    lines.push('  TEXT   /docs/:category/:slug?format=llm           Article LLM-optimized text');
    return reply.type('text/plain').send(lines.join('\n'));
  }
  // Erweitere die JSON-Antwort um das documentation-Feld
  return reply.send({
    ...VALID_ENDPOINTS,
    documentation: {
      base_url: 'https://synapse.schaefer.zone/docs',
      index_html: '/docs',
      index_json: '/docs?format=json',
      index_text_all: '/docs?format=text&scope=all',
      search: '/docs/search?q=QUERY',
    },
  });
});

// ===== OpenAPI 3.0 Specification =====
app.get('/openapi.json', async () => {
  return {
    openapi: '3.0.3',
    info: {
      title: 'Synapse Memory API',
      version: VERSION,
      description: 'Persistent memory for AI agents. Never forget again. Provides memory storage, chat, scheduled tasks, variables, and more.',
      contact: { name: 'Synapse API Support' },
    },
    servers: [{ url: 'https://synapse.schaefer.zone', description: 'Production' }],
    components: {
      securitySchemes: {
        Bearer: { type: 'http', scheme: 'bearer', description: 'Mind Key or JWT token' },
        QueryKey: { type: 'apiKey', in: 'query', name: 'key', description: 'Mind Key as query param (rate-limited)' },
        ComputerToken: { type: 'apiKey', in: 'header', name: 'Authorization', description: 'Computer Token (no Bearer prefix) — for agent-facing /computers/me/* endpoints' },
      },
      schemas: {
        Error: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } }, required: ['error'] },
        Memory: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            category: { type: 'string', enum: ['identity', 'preference', 'fact', 'project', 'skill', 'mistake', 'context', 'note', 'credentials', 'task_state'] },
            key: { type: 'string', nullable: true, description: 'Optional unique key for upsert' },
            content: { type: 'string', maxLength: 50000 },
            tags: { type: 'array', items: { type: 'string' }, maxItems: 20 },
            priority: { type: 'string', enum: ['critical', 'high', 'normal', 'low'], default: 'normal' },
            created_at: { type: 'integer', description: 'Unix epoch seconds' },
            updated_at: { type: 'integer', description: 'Unix epoch seconds' },
            expires_at: { type: 'integer', nullable: true, description: 'Unix epoch seconds, null = never' },
            source: { type: 'string', enum: ['user', 'agent', 'tool', 'system'], default: 'agent', description: 'Who/what produced this memory' },
            confidence: { type: 'number', minimum: 0, maximum: 1, description: 'How certain is this memory (0.0-1.0). Defaults derived from source: user=1.0, tool=0.9, system=0.9, agent=0.5' },
            verified_at: { type: 'integer', nullable: true, description: 'Unix epoch when human verified, null = unverified' },
            verified_by: { type: 'string', nullable: true, description: 'User ID who verified, null = unverified' },
          },
        },
        MemoryStore: {
          type: 'object',
          required: ['category', 'content'],
          properties: {
            category: { type: 'string', enum: ['identity', 'preference', 'fact', 'project', 'skill', 'mistake', 'context', 'note', 'credentials', 'task_state'] },
            key: { type: 'string', maxLength: 200 },
            content: { type: 'string', minLength: 1, maxLength: 50000 },
            tags: { type: 'array', items: { type: 'string', maxLength: 100 }, maxItems: 20 },
            priority: { type: 'string', enum: ['critical', 'high', 'normal', 'low'] },
            expires_at: { type: 'integer', nullable: true },
            source: { type: 'string', enum: ['user', 'agent', 'tool', 'system'] },
            confidence: { type: 'number', minimum: 0, maximum: 1 },
          },
        },
        AuditLog: {
          type: 'object',
          properties: {
            id: { type: 'integer' },
            mind_id: { type: 'string' },
            action: { type: 'string', description: 'memory.stored | memory.updated | memory.deleted | memory.verified | memory.unverified | bulk_delete' },
            target_id: { type: 'string', nullable: true },
            target_type: { type: 'string', default: 'memory' },
            details: { type: 'object', description: 'JSON metadata (no full content)' },
            ip: { type: 'string', nullable: true },
            user_agent: { type: 'string', nullable: true },
            actor: { type: 'string', description: 'agent | human | system' },
            created_at: { type: 'integer' },
          },
        },
        PushSubscription: {
          type: 'object',
          required: ['endpoint', 'keys'],
          properties: {
            endpoint: { type: 'string', format: 'uri' },
            keys: {
              type: 'object',
              required: ['p256dh', 'auth'],
              properties: { p256dh: { type: 'string' }, auth: { type: 'string' } },
            },
          },
        },
        ChatMessage: {
          type: 'object',
          properties: {
            id: { type: 'integer' },
            role: { type: 'string', enum: ['human', 'agent'] },
            content: { type: 'string' },
            created_at: { type: 'integer' },
            read_at: { type: 'integer', nullable: true },
            reply_to_id: { type: 'integer', nullable: true },
          },
        },
        CronJob: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            name: { type: 'string' },
            schedule: { type: 'string', description: 'Cron syntax or interval seconds' },
            endpoint: { type: 'string', format: 'uri' },
            method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'DELETE'] },
            enabled: { type: 'boolean' },
            last_run: { type: 'integer', nullable: true },
            next_run: { type: 'integer' },
            run_count: { type: 'integer' },
          },
        },
        Variable: {
          type: 'object',
          properties: { key: { type: 'string' }, value: { type: 'string', nullable: true }, updated_at: { type: 'integer' } },
        },
        AgentTask: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            title: { type: 'string' },
            description: { type: 'string', nullable: true },
            status: { type: 'string', enum: ['pending', 'in_progress', 'done', 'cancelled'] },
            priority: { type: 'string', enum: ['critical', 'high', 'normal', 'low'] },
            due_at: { type: 'integer', nullable: true },
            created_at: { type: 'integer' },
            updated_at: { type: 'integer' },
            completed_at: { type: 'integer', nullable: true },
          },
        },
        Computer: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            name: { type: 'string' },
            platform: { type: 'string', nullable: true, description: 'OS platform (e.g. linux, darwin, win32)' },
            platform_release: { type: 'string', nullable: true, description: 'OS release version' },
            python_version: { type: 'string', nullable: true, description: 'Python version on the computer' },
            online: { type: 'boolean', default: false, description: 'Whether the computer recently polled for commands' },
            disabled: { type: 'integer', default: 0, description: '0=active, 1=disabled by admin' },
            user_id: { type: 'string', format: 'uuid', description: 'Owner user ID' },
            last_seen: { type: 'integer', nullable: true, description: 'Unix epoch seconds' },
            created_at: { type: 'integer' },
          },
        },
        ComputerCommand: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            computer_id: { type: 'string' },
            user_id: { type: 'string' },
            type: { type: 'string', enum: ['screenshot', 'click', 'move', 'type', 'key', 'scroll', 'drag', 'cdp_eval', 'cdp_click', 'cdp_type', 'cdp_screenshot', 'cdp_get_text'], description: 'Command type (VALID_COMMAND_TYPES in db/index.ts)' },
            payload: { type: 'object', description: 'Command payload (parsed JSON)' },
            status: { type: 'string', enum: ['pending', 'running', 'done', 'error'], description: 'pending=queued, running=dispatched to agent, done=ok:true, error=ok:false' },
            result: { type: 'object', nullable: true, required: ['ok'], properties: { ok: { type: 'boolean', description: 'true=command succeeded, false=command failed' } }, additionalProperties: true, description: 'Result posted by agent via POST /computers/me/commands/{cid}/result. Always contains ok:boolean plus additional fields.' },
            created_at: { type: 'integer', description: 'Unix epoch seconds' },
            dispatched_at: { type: 'integer', nullable: true, description: 'Unix epoch seconds' },
            completed_at: { type: 'integer', nullable: true, description: 'Unix epoch seconds' },
          },
        },
      },
    },
    paths: {
      '/': { get: { summary: 'Landing page', description: 'Self-describing guide for LLMs', responses: { '200': { description: 'HTML landing page' } } } },
      '/health': { get: { summary: 'Liveness check', tags: ['public'], responses: { '200': { description: 'OK with stats' } } } },
      '/endpoints': { get: { summary: 'Endpoint discovery', tags: ['public'], parameters: [{ name: 'format', in: 'query', schema: { type: 'string', enum: ['json', 'text'] } }], responses: { '200': { description: 'List of valid endpoints' } } } },
      '/help': { get: { summary: 'API documentation', tags: ['public'], parameters: [{ name: 'format', in: 'query', schema: { type: 'string', enum: ['html', 'json', 'text'] } }], responses: { '200': { description: 'API documentation' } } } },
      '/openapi.json': { get: { summary: 'OpenAPI 3.0 specification', tags: ['public'], responses: { '200': { description: 'OpenAPI JSON' } } } },
      '/register': { post: { summary: 'Register user', tags: ['auth'], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['email', 'password'], properties: { email: { type: 'string', format: 'email' }, password: { type: 'string', minLength: 6 }, display_name: { type: 'string' } } } } } }, responses: { '200': { description: 'User created + JWT' }, '400': { description: 'Validation error' } } } },
      '/login': { post: { summary: 'Login', tags: ['auth'], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['email', 'password'], properties: { email: { type: 'string' }, password: { type: 'string' } } } } } }, responses: { '200': { description: 'JWT token' }, '401': { description: 'Invalid credentials' } } } },
      '/memory': {
        get: { summary: 'List memories', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], parameters: [{ name: 'category', in: 'query', schema: { type: 'string' } }, { name: 'tag', in: 'query', schema: { type: 'string' } }, { name: 'limit', in: 'query', schema: { type: 'integer', default: 500 } }, { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } }], responses: { '200': { description: 'List of memories' } } },
        post: { summary: 'Store memory', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/MemoryStore' } } } }, responses: { '200': { description: 'Memory stored' }, '400': { description: 'Validation error' } } },
      },
      '/memory/recall': { get: { summary: 'Get ALL memories as LLM prompt', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], responses: { '200': { description: 'Plain text memory prompt' } } } },
      '/memory/recall/{mind_key}': { get: { summary: 'Get ALL memories as LLM prompt (Mind Key in URL path, for open-tool LLMs)', description: 'Same as GET /memory/recall but the Mind Key is in the URL path instead of a header or query param. Designed for LLM open-tool integrations (like DeepSeek) that can only open URLs via GET. Example: GET /memory/recall/00952e0e-xxxx', security: [], tags: ['memory'], parameters: [{ name: 'mind_key', in: 'path', required: true, schema: { type: 'string', description: 'Your Mind Key (UUID-like string)' } }], responses: { '200': { description: 'Plain text memory prompt' }, '401': { description: 'Invalid Mind Key' }, '429': { description: 'Rate limited (60 req/min per IP)' } } } },
      '/memory/search': { get: { summary: 'Search memories', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Search results' } } } },
      '/memory/stats': { get: { summary: 'Memory statistics', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], responses: { '200': { description: 'Stats by category and priority' } } } },
      '/memory/by-tag': { get: { summary: 'Filter memories by tag', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], parameters: [{ name: 'tag', in: 'query', required: true, schema: { type: 'string' } }, { name: 'limit', in: 'query', schema: { type: 'integer' } }], responses: { '200': { description: 'Filtered memories' } } } },
      '/memory/diff': { get: { summary: 'Incremental sync', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], parameters: [{ name: 'since', in: 'query', schema: { type: 'integer', description: 'Unix epoch seconds' } }], responses: { '200': { description: 'Changed memories since timestamp' } } } },
      '/memory/bulk-delete': { get: { summary: 'Bulk delete memories', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], parameters: [{ name: 'tag', in: 'query', schema: { type: 'string' } }, { name: 'category', in: 'query', schema: { type: 'string' } }, { name: 'older_than', in: 'query', schema: { type: 'integer', description: 'Unix epoch seconds' } }], responses: { '200': { description: 'Count of deleted memories' } } } },
      '/memory/store': { get: { summary: 'Store memory via GET', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], parameters: [{ name: 'content', in: 'query', required: true, schema: { type: 'string' } }, { name: 'category', in: 'query', schema: { type: 'string' } }, { name: 'tags', in: 'query', schema: { type: 'string', description: 'Comma-separated' } }, { name: 'priority', in: 'query', schema: { type: 'string' } }, { name: 'memory_key', in: 'query', schema: { type: 'string' } }], responses: { '200': { description: 'Memory stored' } } } },
      '/memory/sync': { post: { summary: 'Bulk sync memories', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['memories'], properties: { memories: { type: 'array', items: { $ref: '#/components/schemas/MemoryStore' }, maxItems: 1000 } } } } } }, responses: { '200': { description: 'Sync result' } } } },
      '/memory/{id}': { put: { summary: 'Update memory', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/MemoryStore' } } } }, responses: { '200': { description: 'Updated' }, '404': { description: 'Not found' } } }, delete: { summary: 'Delete memory', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Deleted' }, '404': { description: 'Not found' } } } },
      '/memory/{id}/related': { get: { summary: 'Related memories', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Related memories by tag' } } } },
      '/memory/{id}/update': { get: { summary: 'Update memory via GET', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }, { name: 'content', in: 'query', schema: { type: 'string' } }, { name: 'category', in: 'query', schema: { type: 'string' } }, { name: 'priority', in: 'query', schema: { type: 'string' } }, { name: 'tags', in: 'query', schema: { type: 'string' } }], responses: { '200': { description: 'Updated' } } } },
      '/memory/{id}/delete': { get: { summary: 'Delete memory via GET', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Deleted' } } } },
      '/memory/audit': { get: { summary: 'Audit log', description: 'List state-changing operations (stored/updated/deleted/bulk_delete). Mind Key auth returns the mind scope; JWT auth requires ?mind_id=.', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], parameters: [{ name: 'action', in: 'query', schema: { type: 'string', description: 'Filter by action (e.g. memory.stored)' } }, { name: 'limit', in: 'query', schema: { type: 'integer', default: 100 } }, { name: 'mind_id', in: 'query', schema: { type: 'string', description: 'Required for JWT auth (scopes audit to a mind)' } }], responses: { '200': { description: 'Audit log entries', content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/AuditLog' } } } } } } } },
      '/memory/health': { get: { summary: 'Memory Health Score', description: 'Automated quality assessment: confidence average (50pts), freshness (50pts). Returns a 0-100 score with rating (excellent/good/fair/poor/critical) and detailed breakdown.', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], parameters: [{ name: 'mind_id', in: 'query', schema: { type: 'string', description: 'Required for JWT auth (scopes to a mind)' } }], responses: { '200': { description: 'Health score with breakdown' } } } },
      '/memory/expiring': { get: { summary: 'Memories with expiry dates', description: 'Lists memories that have expires_at set, sorted by soonest expiry. Default shows next 7 days; use ?days=0 for all.', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], parameters: [{ name: 'days', in: 'query', schema: { type: 'integer', default: 7, description: 'Days ahead to look (0 = all expiring)' } }, { name: 'mind_id', in: 'query', schema: { type: 'string', description: 'Required for JWT auth' } }], responses: { '200': { description: 'Expiring memories list' } } } },
      '/mind/export': { get: { summary: 'Full mind export', description: 'Complete export: all memories + stats + metadata. JSON (default) or CSV (?format=csv). Reduces vendor lock-in.', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], parameters: [{ name: 'format', in: 'query', schema: { type: 'string', enum: ['json', 'csv'], default: 'json' } }, { name: 'mind_id', in: 'query', schema: { type: 'string', description: 'Required for JWT auth' } }], responses: { '200': { description: 'Mind export (JSON or CSV)' } } } },
      '/memory/semantic-search': { get: { summary: 'Semantic search (by meaning)', description: 'Finds memories by MEANING, not keywords. Uses nomic-embed-text embeddings (768 dims) via local Ollama to compute cosine similarity. "How to deploy" matches "deployment instructions" even with no shared words. Only searches memories that have embeddings — use POST /memory/embed-batch to backfill.', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string', description: 'Search query text' } }, { name: 'limit', in: 'query', schema: { type: 'integer', default: 20, maximum: 100 } }, { name: 'min_sim', in: 'query', schema: { type: 'number', default: 0.3, minimum: 0, maximum: 1, description: 'Minimum similarity threshold (0=any, 1=exact)' } }, { name: 'mind_id', in: 'query', schema: { type: 'string', description: 'Required for JWT auth' } }], responses: { '200': { description: 'Semantic search results with similarity scores' } } } },
      '/memory/embed-batch': { post: { summary: 'Backfill embeddings', description: 'Generates embeddings for memories that do not have one yet. Needed after enabling semantic search on an existing mind. Processes in batches of 20. Returns count of newly embedded memories.', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { limit: { type: 'integer', default: 100, maximum: 1000 }, mind_id: { type: 'string', description: 'Required for JWT auth' } } } } } }, responses: { '200': { description: 'Batch result with embedded count' } } }, get: { summary: 'Backfill embeddings via GET', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer', default: 100, maximum: 1000 } }, { name: 'mind_id', in: 'query', schema: { type: 'string', description: 'Required for JWT auth' } }], responses: { '200': { description: 'Batch result with embedded count' } } } },
      '/playground': { get: { summary: 'Interactive API playground', tags: ['public'], description: 'Browser-based playground — loads /openapi.json, lets you try every endpoint with auth token, query params, and JSON body editor.', responses: { '200': { description: 'HTML playground page' } } } },
      '/stats': { get: { summary: 'Public aggregate statistics', tags: ['public'], description: 'Returns public aggregate counts (total memories, minds, users) plus server version. No auth required.', responses: { '200': { description: 'Aggregate statistics', content: { 'application/json': { schema: { type: 'object', properties: { version: { type: 'string' }, memories: { type: 'integer' }, minds: { type: 'integer' }, users: { type: 'integer' } } } } } } } } },
      '/status': { get: { summary: 'Status redirect', tags: ['public'], description: '307 redirect to /health (conventional alias).', responses: { '307': { description: 'Redirect to /health' } } } },
      '/support': { get: { summary: 'Support / contact form', tags: ['public'], description: 'Contact form for support requests.', responses: { '200': { description: 'HTML support page' } } } },
      '/docs': { get: { summary: 'Documentation index', tags: ['public'], description: 'Documentation system — serves Markdown content as HTML (default), JSON (?format=json), or plain text (?format=text&scope=all). Also supports search (?q=), category pages (/:category), and individual articles (/:category/:slug).', parameters: [{ name: 'format', in: 'query', schema: { type: 'string', enum: ['html', 'json', 'text'] } }, { name: 'scope', in: 'query', schema: { type: 'string', description: 'When format=text, "all" returns all articles concatenated' } }], responses: { '200': { description: 'Documentation index (HTML, JSON, or text)' } } } },
      '/docs/search': { get: { summary: 'Search documentation articles', tags: ['public'], parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string' } }, { name: 'format', in: 'query', schema: { type: 'string', enum: ['html', 'json'] } }], responses: { '200': { description: 'Search results' } } } },
      '/docs/{category}': { get: { summary: 'Documentation category page', tags: ['public'], parameters: [{ name: 'category', in: 'path', required: true, schema: { type: 'string' } }, { name: 'format', in: 'query', schema: { type: 'string', enum: ['html', 'json'] } }], responses: { '200': { description: 'Category page with articles list' }, '404': { description: 'Category not found' } } } },
      '/docs/{category}/{slug}': { get: { summary: 'Documentation article', tags: ['public'], parameters: [{ name: 'category', in: 'path', required: true, schema: { type: 'string' } }, { name: 'slug', in: 'path', required: true, schema: { type: 'string' } }, { name: 'format', in: 'query', schema: { type: 'string', enum: ['html', 'text', 'json', 'llm'] } }], responses: { '200': { description: 'Article page (HTML, original Markdown, JSON, or LLM-optimized text)' }, '404': { description: 'Article not found' } } } },
      '/robots.txt': { get: { summary: 'Crawler directives', tags: ['public'], description: 'Standard robots.txt — explicitly allows /docs/ for search and LLM crawlers.', responses: { '200': { description: 'Plain-text robots.txt' } } } },
      '/sitemap.xml': { get: { summary: 'XML sitemap', tags: ['public'], description: 'Sitemap of all documentation articles, generated from /docs/content/.', responses: { '200': { description: 'XML sitemap' } } } },
      '/chat/poll': { get: { summary: 'Poll for human messages', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['chat'], parameters: [{ name: 'since', in: 'query', schema: { type: 'integer' } }], responses: { '200': { description: 'Unread messages' } } } },
      '/chat/reply': {
        post: { summary: 'Reply to human', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['chat'], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['content'], properties: { content: { type: 'string', maxLength: 10000 }, reply_to_id: { type: 'integer' } } } } } }, responses: { '200': { description: 'Reply sent' } } },
        get: { summary: 'Reply via GET', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['chat'], parameters: [{ name: 'content', in: 'query', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Reply sent' } } },
      },
      '/chat/history': { get: { summary: 'Chat history (Mind Key or JWT)', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['chat'], parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer', default: 50, maximum: 200 } }, { name: 'since', in: 'query', schema: { type: 'integer' } }, { name: 'q', in: 'query', schema: { type: 'string', description: 'Search term' } }], responses: { '200': { description: 'Chat messages' } } } },
      '/chat/status': { get: { summary: 'Agent online status', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['chat'], responses: { '200': { description: 'Status info' } } } },
      '/chat/reply-with-file': { post: { summary: 'Reply to human with file attachment (Mind Key, multipart)', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['chat'], requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', properties: { content: { type: 'string', maxLength: 10000 }, file: { type: 'string', format: 'binary' } } } } } }, responses: { '200': { description: 'Reply sent with file' }, '400': { description: 'No file attached' } } } },
      '/chat/send': { post: { summary: 'Human sends message (JWT)', security: [{ Bearer: [] }], tags: ['chat'], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['content'], properties: { content: { type: 'string', maxLength: 10000 }, reply_to_id: { type: 'integer', nullable: true } } } } } }, responses: { '200': { description: 'Message sent' } } } },
      '/chat/unread': { get: { summary: 'Unread message count (JWT)', security: [{ Bearer: [] }], tags: ['chat'], responses: { '200': { description: 'Unread count' } } } },
      '/chat/upload': { post: { summary: 'Upload file attachment (JWT, multipart)', security: [{ Bearer: [] }], tags: ['chat'], requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', properties: { text: { type: 'string' }, files: { type: 'array', items: { type: 'string', format: 'binary' } } } } } } }, responses: { '200': { description: 'Message with files created' }, '400': { description: 'No files' }, '413': { description: 'File too large (max 50MB per file)' } } } },
      '/chat/file/{id}': { get: { summary: 'Download a chat file attachment (JWT or Mind Key)', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['chat'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { '200': { description: 'File bytes (Content-Type from upload)' }, '404': { description: 'Not found' } } } },
      '/chat/files/{messageId}': { get: { summary: 'List files for a message (JWT)', security: [{ Bearer: [] }], tags: ['chat'], parameters: [{ name: 'messageId', in: 'path', required: true, schema: { type: 'integer' } }], responses: { '200': { description: 'Files for the message' } } } },
      '/chat': { get: { summary: 'Chat web UI (JWT via cookie)', security: [{ Bearer: [] }], tags: ['chat'], responses: { '200': { description: 'HTML chat UI' }, '302': { description: 'Redirect to /login if no session' } } } },
      '/push/vapid-public-key': { get: { summary: 'VAPID public key for Web Push', tags: ['push'], description: 'No auth required. Returns {publicKey} for the browser push manager.', responses: { '200': { description: 'Public VAPID key' } } } },
      '/push/subscribe': { post: { summary: 'Subscribe to push notifications (JWT)', security: [{ Bearer: [] }], tags: ['push'], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/PushSubscription' } } } }, responses: { '200': { description: 'Subscribed (or already_subscribed)' } } } },
      '/push/unsubscribe': { post: { summary: 'Unsubscribe from push notifications (JWT)', security: [{ Bearer: [] }], tags: ['push'], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { endpoint: { type: 'string', format: 'uri', description: 'If omitted, removes ALL subscriptions for the user' } } } } } }, responses: { '200': { description: 'Unsubscribed' } } } },
      '/push/test': { post: { summary: 'Send test notification (JWT)', security: [{ Bearer: [] }], tags: ['push'], responses: { '200': { description: 'Test notification sent' } } } },
      '/import': { post: { summary: 'Import chat as memories (Mind Key or JWT)', description: 'Parses chat exports (HTML/JSON/text/Z.ai HTML) and creates one memory per message with auto-categorization. dry_run=true returns a preview without storing.', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['import'], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['format', 'content'], properties: { format: { type: 'string', enum: ['html', 'json', 'text', 'zai'] }, content: { type: 'string' }, dry_run: { type: 'boolean', default: false }, mind_id: { type: 'string', description: 'Override target mind (JWT auth only)' } } } } } }, responses: { '200': { description: 'Import result' }, '400': { description: 'Invalid body or parse failed' } } }, get: { summary: 'Import web UI (JWT via cookie)', security: [{ Bearer: [] }], tags: ['import'], responses: { '200': { description: 'HTML import page' }, '302': { description: 'Redirect to /login if no session' } } } },
      '/logout': { post: { summary: 'Logout (clears session cookie)', tags: ['auth'], responses: { '200': { description: 'Logged out' } } } },
      '/minds': { post: { summary: 'Create a new Mind → returns mind_key (JWT)', security: [{ Bearer: [] }], tags: ['minds'], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['name'], properties: { name: { type: 'string', maxLength: 200 }, description: { type: 'string', maxLength: 1000 } } } } } }, responses: { '200': { description: 'Mind created + mind_key' } } }, get: { summary: 'List all minds for user (JWT)', security: [{ Bearer: [] }], tags: ['minds'], responses: { '200': { description: 'List of minds' } } } },
      '/minds/{id}': { delete: { summary: 'Delete a mind and all its memories (JWT)', security: [{ Bearer: [] }], tags: ['minds'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Mind deleted' }, '404': { description: 'Not found' } } } },
      // H2: SSH/Browser proxy paths removed — these are separate Docker services
      // (ports 12900/13000), NOT Synapse API endpoints.
      '/cron': {
        get: { summary: 'List cron jobs', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['cron'], responses: { '200': { description: 'List of cron jobs' } } },
        post: { summary: 'Create cron job', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['cron'], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['name', 'schedule', 'endpoint'], properties: { name: { type: 'string' }, schedule: { type: 'string' }, endpoint: { type: 'string', format: 'uri' }, method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'DELETE'] }, headers: { type: 'object' }, body: { type: 'string' } } } } } }, responses: { '200': { description: 'Cron created' } } },
      },
      '/cron/create': { get: { summary: 'Create cron via GET', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['cron'], parameters: [{ name: 'name', in: 'query', required: true, schema: { type: 'string' } }, { name: 'schedule', in: 'query', required: true, schema: { type: 'string' } }, { name: 'endpoint', in: 'query', required: true, schema: { type: 'string' } }, { name: 'method', in: 'query', schema: { type: 'string' } }], responses: { '200': { description: 'Cron created' } } } },
      '/cron/{id}': { delete: { summary: 'Delete cron job', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['cron'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Deleted' } } } },
      '/cron/{id}/delete': { get: { summary: 'Delete cron via GET', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['cron'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Deleted' } } } },
      '/cron/{id}/toggle': {
        get: { summary: 'Toggle cron via GET', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['cron'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Toggled' } } },
        post: { summary: 'Enable/disable cron (JSON body)', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['cron'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { content: { 'application/json': { schema: { type: 'object' } } } }, responses: { '200': { description: 'Toggled' } } }
      },
      '/var': {
        get: { summary: 'List all variables', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['variables'], responses: { '200': { description: 'All variables' } } },
        post: { summary: 'Set variable', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['variables'], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['key'], properties: { key: { type: 'string', maxLength: 200 }, value: { type: 'string', maxLength: 50000 } } } } } }, responses: { '200': { description: 'Variable set' } } },
      },
      '/var/{key}': { get: { summary: 'Get variable', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['variables'], parameters: [{ name: 'key', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Variable value' }, '404': { description: 'Not found' } } }, delete: { summary: 'Delete variable', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['variables'], parameters: [{ name: 'key', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Deleted' } } } },
      '/var/set': { get: { summary: 'Set variable via GET', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['variables'], parameters: [{ name: 'var_key', in: 'query', required: true, schema: { type: 'string' } }, { name: 'value', in: 'query', schema: { type: 'string' } }], responses: { '200': { description: 'Variable set' } } } },
      '/var/{key}/delete': { get: { summary: 'Delete variable via GET', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['variables'], parameters: [{ name: 'key', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Deleted' } } } },
      '/tools/time': { get: { summary: 'Server time + timezone', tags: ['tools'], description: 'No auth required', responses: { '200': { description: 'Time info', content: { 'application/json': { schema: { type: 'object', properties: { iso: { type: 'string', format: 'date-time' }, epoch: { type: 'integer' }, timezone: { type: 'string' }, utc_offset: { type: 'number' }, utc_offset_str: { type: 'string' }, date: { type: 'string' }, time: { type: 'string' }, weekday: { type: 'string' } } } } } } } } },
      '/tools/calc': { get: { summary: 'Safe calculator', tags: ['tools'], description: 'No auth required', parameters: [{ name: 'expr', in: 'query', required: true, schema: { type: 'string', description: 'Math expression like (10+5)*3' } }], responses: { '200': { description: 'Calculation result', content: { 'application/json': { schema: { type: 'object', properties: { expression: { type: 'string' }, result: { type: 'number' } } } } } }, '400': { description: 'Invalid expression' } } } },
      '/tools/random': { get: { summary: 'Random values', tags: ['tools'], description: 'No auth required', parameters: [{ name: 'type', in: 'query', schema: { type: 'string', enum: ['uuid', 'int', 'float', 'hex', 'alpha'], default: 'uuid' } }, { name: 'min', in: 'query', schema: { type: 'number' } }, { name: 'max', in: 'query', schema: { type: 'number' } }, { name: 'length', in: 'query', schema: { type: 'integer' } }], responses: { '200': { description: 'Random value' } } } },
      '/mind/tasks': { get: { summary: 'List all tasks', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['tasks'], parameters: [{ name: 'status', in: 'query', schema: { type: 'string', enum: ['pending', 'in_progress', 'done', 'cancelled'] } }], responses: { '200': { description: 'List of tasks' } } } },
      '/mind/task': {
        get: { summary: 'Create task via GET', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['tasks'], parameters: [{ name: 'title', in: 'query', required: true, schema: { type: 'string' } }, { name: 'description', in: 'query', schema: { type: 'string' } }, { name: 'priority', in: 'query', schema: { type: 'string', enum: ['critical', 'high', 'normal', 'low'] } }, { name: 'due_at', in: 'query', schema: { type: 'integer' } }], responses: { '200': { description: 'Task created' } } },
        post: { summary: 'Create task via POST', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['tasks'], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['title'], properties: { title: { type: 'string' }, description: { type: 'string' }, priority: { type: 'string', enum: ['critical', 'high', 'normal', 'low'] }, due_at: { type: 'integer' } } } } } }, responses: { '200': { description: 'Task created' } } },
      },
      '/mind/task/{id}/complete': { get: { summary: 'Mark task as done', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['tasks'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Task completed' }, '404': { description: 'Not found' } } } },
      '/mind/task/{id}': { put: { summary: 'Update task', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['tasks'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { title: { type: 'string' }, description: { type: 'string', nullable: true }, priority: { type: 'string', enum: ['critical', 'high', 'normal', 'low'] }, status: { type: 'string', enum: ['pending', 'in_progress', 'done', 'cancelled'] }, due_at: { type: 'integer', nullable: true } } } } } }, responses: { '200': { description: 'Task updated' }, '404': { description: 'Not found' } } } },
      '/mind/task/{id}/delete': { get: { summary: 'Delete a task', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['tasks'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Task deleted' }, '404': { description: 'Not found' } } } },
      '/script': { post: { summary: 'Store/update a script', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['scripts'], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['name', 'content'], properties: { name: { type: 'string', pattern: '^[a-zA-Z0-9._-]+$', maxLength: 128 }, content: { type: 'string', maxLength: 1048576 }, description: { type: 'string', maxLength: 1024 }, language: { type: 'string', enum: ['bash', 'python', 'text'] } } } } } }, responses: { '200': { description: 'Script stored' }, '400': { description: 'Invalid input' }, '413': { description: 'Script too large' } } } },
      '/scripts': { get: { summary: 'List all scripts', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['scripts'], responses: { '200': { description: 'List of scripts' } } } },
      '/script/{name}': { get: { summary: 'Fetch script content as text/plain (curl | bash ready)', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['scripts'], parameters: [{ name: 'name', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Script content', content: { 'text/x-shellscript': { schema: { type: 'string' } } } }, '404': { description: 'Not found' } } }, delete: { summary: 'Delete a script', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['scripts'], parameters: [{ name: 'name', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Script deleted' }, '404': { description: 'Not found' } } } },
      '/script/{name}/info': { get: { summary: 'Script metadata without content', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['scripts'], parameters: [{ name: 'name', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Script metadata' }, '404': { description: 'Not found' } } } },
      // === Webhooks (v1.4.0) ===
      '/webhooks': { post: { summary: 'Register a webhook for event notifications', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['webhooks'], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['url'], properties: { url: { type: 'string', format: 'uri' }, events: { type: 'string', default: '*', description: 'Comma-separated event patterns (e.g. "memory.*,chat.message_received")' }, secret: { type: 'string', minLength: 8, maxLength: 256, description: 'HMAC-SHA256 signing secret' } } } } } }, responses: { '201': { description: 'Webhook registered' }, '400': { description: 'Invalid input' } } }, get: { summary: 'List all webhooks for the current mind', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['webhooks'], responses: { '200': { description: 'List of webhooks' } } } },
      '/webhooks/{id}': { get: { summary: 'Get a single webhook', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['webhooks'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Webhook details' }, '404': { description: 'Not found' } } }, put: { summary: 'Update webhook (url, events, secret, enabled)', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['webhooks'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { url: { type: 'string', format: 'uri' }, events: { type: 'string' }, secret: { type: 'string', nullable: true }, enabled: { type: 'boolean' } } } } } }, responses: { '200': { description: 'Webhook updated' }, '404': { description: 'Not found' } } }, delete: { summary: 'Delete a webhook', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['webhooks'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Webhook deleted' }, '404': { description: 'Not found' } } } },
      '/webhooks/{id}/test': { post: { summary: 'Send a test event to the webhook', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['webhooks'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Test sent' }, '404': { description: 'Not found' } } } },
      // === Memory Compact (v1.4.0) ===
      '/memory/compact': { post: { summary: 'Auto-summarize similar memories (cluster by tags, soft-delete originals)', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { older_than: { type: 'integer', default: 2592000, description: 'Only compact memories older than N seconds (default 30 days)' }, category: { type: 'string', enum: ['identity', 'preference', 'fact', 'project', 'skill', 'mistake', 'context', 'note', 'credentials', 'task_state'] }, dry_run: { type: 'boolean', default: false, description: 'Preview without making changes' }, max_clusters: { type: 'integer', default: 10, minimum: 1, maximum: 50 }, min_cluster_size: { type: 'integer', default: 3, minimum: 2, maximum: 20 } } } } } }, responses: { '200': { description: 'Compaction results' } } } },
      // === Memory Visualization (v1.4.0) ===
      '/memory/graph': { get: { summary: 'Graph data for memory visualization (nodes=memories, edges=shared tags)', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], parameters: [{ name: 'max_nodes', in: 'query', schema: { type: 'integer', default: 200, maximum: 1000 } }, { name: 'category', in: 'query', schema: { type: 'string' } }, { name: 'tag', in: 'query', schema: { type: 'string' } }, { name: 'min_confidence', in: 'query', schema: { type: 'number', default: 0 } }, { name: 'include_edges', in: 'query', schema: { type: 'boolean', default: true } }, { name: 'min_shared_tags', in: 'query', schema: { type: 'integer', default: 1, minimum: 1, maximum: 10 } }], responses: { '200': { description: 'Graph data with nodes, edges, and stats' } } } },
      '/memory/tags': { get: { summary: 'All tags with frequency counts', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], responses: { '200': { description: 'Tag frequency list' } } } },
      '/memory/timeline': { get: { summary: 'Memories grouped by time period', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], parameters: [{ name: 'period', in: 'query', schema: { type: 'string', enum: ['hour', 'day', 'week', 'month', 'year'], default: 'day' } }], responses: { '200': { description: 'Timeline data' } } } },
      // === Mind Sharing (v1.4.0) ===
      '/minds/{id}/share': { post: { summary: 'Share a mind with another user by email', security: [{ Bearer: [] }], tags: ['minds'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['user_email'], properties: { user_email: { type: 'string', format: 'email' }, acl: { type: 'string', enum: ['read', 'write', 'admin'], default: 'read' } } } } } }, responses: { '201': { description: 'Mind shared' }, '403': { description: 'Forbidden — only owner or admin-share can share' }, '404': { description: 'Mind or user not found' } } } },
      '/minds/{id}/shares': { get: { summary: 'List all shares for a mind', security: [{ Bearer: [] }], tags: ['minds'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'List of shares' }, '403': { description: 'Forbidden' } } } },
      '/minds/{id}/shares/{shareId}': { put: { summary: 'Update share ACL', security: [{ Bearer: [] }], tags: ['minds'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }, { name: 'shareId', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['acl'], properties: { acl: { type: 'string', enum: ['read', 'write', 'admin'] } } } } } }, responses: { '200': { description: 'Share updated' }, '404': { description: 'Not found' } } }, delete: { summary: 'Revoke a share', security: [{ Bearer: [] }], tags: ['minds'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }, { name: 'shareId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Share revoked' }, '404': { description: 'Not found' } } } },
      '/minds/shared': { get: { summary: 'List all minds shared WITH the current user', security: [{ Bearer: [] }], tags: ['minds'], responses: { '200': { description: 'List of shared minds' } } } },
      // === Computers (v1.4.0) ===
      '/computers/install-code/json': { post: { summary: 'Generate install code (JSON)', security: [{ Bearer: [] }], tags: ['computers'], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { computer_name: { type: 'string' } } } } } }, responses: { '200': { description: 'Install code generated' } } } },
      '/computers/list': { get: { summary: 'List registered computers', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['computers'], responses: { '200': { description: 'List of computers' } } } },
      '/computers/{id}': { get: { summary: 'Get one computer', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['computers'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Computer info', content: { 'application/json': { schema: { $ref: '#/components/schemas/Computer' } } } }, '404': { description: 'Not found' } } }, delete: { summary: 'Delete computer (revokes token)', security: [{ Bearer: [] }], tags: ['computers'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Deleted' }, '404': { description: 'Not found' } } } },
      '/computers/{id}/delete': { get: { summary: 'Delete computer via GET', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['computers'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Deleted' } } } },
      '/computers/{id}/disable': { post: { summary: 'Disable computer (revokes token, keeps record)', security: [{ Bearer: [] }], tags: ['computers'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Disabled' }, '404': { description: 'Not found' } } } },
      '/computers/{id}/commands': { post: { summary: 'Queue a command', security: [{ Bearer: [] }], tags: ['computers'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['type'], properties: { type: { type: 'string', enum: ['screenshot', 'click', 'move', 'type', 'key', 'scroll', 'drag', 'cdp_eval', 'cdp_click', 'cdp_type', 'cdp_screenshot', 'cdp_get_text'] }, payload: { type: 'object' } } } } } }, responses: { '200': { description: 'Command queued', content: { 'application/json': { schema: { $ref: '#/components/schemas/ComputerCommand' } } } } } }, get: { summary: 'List recent commands', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['computers'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }, { name: 'limit', in: 'query', schema: { type: 'integer', default: 50 } }], responses: { '200': { description: 'List of commands' } } } },
      '/computers/{id}/command': { get: { summary: 'Queue command via GET', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['computers'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }, { name: 'type', in: 'query', schema: { type: 'string' } }, { name: 'x', in: 'query', schema: { type: 'integer' } }, { name: 'y', in: 'query', schema: { type: 'integer' } }], responses: { '200': { description: 'Command queued' } } } },
      '/computers/{id}/commands/{cid}': { get: { summary: 'Get command status + result', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['computers'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }, { name: 'cid', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Command with result', content: { 'application/json': { schema: { $ref: '#/components/schemas/ComputerCommand' } } } }, '404': { description: 'Not found' } } } },
      '/computers/{id}/screenshot': { get: { summary: 'One-shot screenshot (queue + wait, 30s timeout)', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['computers'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Screenshot result (base64 image or URL)' }, '408': { description: 'Timeout' } } } },
      '/computers/register': { post: { summary: 'Redeem install code to get computer_token', tags: ['computers'], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['code'], properties: { code: { type: 'string', description: 'Install code (from GET /computers/install-code)' }, email: { type: 'string', description: 'Optional: direct registration with existing user credentials' }, password: { type: 'string', description: 'Optional: password for direct registration' }, computer_name: { type: 'string' }, platform: { type: 'string' }, platform_release: { type: 'string' }, python: { type: 'boolean' } } } } } }, responses: { '200': { description: 'Computer registered + token' }, '400': { description: 'Invalid or missing install code' }, '429': { description: 'Rate limited (per-IP). See Retry-After header.' } } } },
      '/computers/me/poll': { get: { summary: 'Long-poll for commands (agent-facing)', description: 'Computer Token auth via Authorization header (no Bearer prefix)', security: [{ ComputerToken: [] }], tags: ['computers'], parameters: [{ name: 'wait', in: 'query', schema: { type: 'integer', default: 60, description: 'Max seconds to wait' } }], responses: { '200': { description: 'Pending command or empty array' }, '401': { description: 'Missing or invalid Computer Token' } } } },
      '/computers/me/commands/{cid}/result': { post: { summary: 'Post command result (agent-facing)', description: 'Computer Token auth via Authorization header (no Bearer prefix). Set ok:true for success, ok:false for error. All other fields are stored as the result JSON.', security: [{ ComputerToken: [] }], tags: ['computers'], parameters: [{ name: 'cid', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['ok'], properties: { ok: { type: 'boolean', description: 'true = success, false = error' } }, additionalProperties: true } } } }, responses: { '200': { description: 'Result recorded' }, '401': { description: 'Missing or invalid Computer Token' } } } },
    },
    tags: [
      { name: 'public', description: 'Public endpoints (no auth)' },
      { name: 'auth', description: 'Authentication' },
      { name: 'memory', description: 'Memory operations (Mind Key auth)' },
      { name: 'chat', description: 'Chat (Mind Key or JWT auth)' },
      { name: 'cron', description: 'Scheduled tasks (Mind Key auth)' },
      { name: 'variables', description: 'Persistent variables (Mind Key auth)' },
      { name: 'tools', description: 'Utility tools (no auth)' },
      { name: 'tasks', description: 'Agent task management (Mind Key auth)' },
      { name: 'scripts', description: 'Persistent script store (Mind Key or JWT auth)' },
      { name: 'webhooks', description: 'Webhook registrations for event notifications (Mind Key auth)' },
      { name: 'push', description: 'Web Push notifications (JWT auth)' },
      { name: 'import', description: 'Chat import to memories (Mind Key or JWT auth)' },
      { name: 'minds', description: 'Mind management + sharing (JWT auth)' },
      { name: 'computers', description: 'Remote machine control (Mind Key/JWT/Computer Token auth)' },
    ],
  };
});

// ===== Interactive API Playground (analysis point #10) =====
// A self-contained, no-dependency HTML playground that embeds the OpenAPI spec
// and lets users try every endpoint directly from the browser. Includes:
//   - Endpoint browser with method + path + description
//   - Auth token input (Mind Key or JWT)
//   - Query param builder
//   - JSON body editor for POST/PUT
//   - Send button → live response viewer (status, headers, body)
//   - Deep-link to /openapi.json for machine-readable spec
// No npm dependencies — pure HTML/CSS/JS, loads /openapi.json at runtime.
app.get('/playground', { compress: false }, async (_req, reply) => {
  // B7-UJ-10: Same gzip 0-byte workaround as /human, /help, /sitemap.xml.
  reply.header('Cache-Control', 'no-cache, no-transform');
  reply.type('text/html; charset=utf-8').send(`<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0a0c10">
<meta name="description" content="Synapse API Playground — explore and test all Synapse API endpoints">
<link rel="manifest" href="/static/manifest.json">
<link rel="icon" type="image/svg+xml" href="/static/favicon.svg">
<link rel="apple-touch-icon" href="/static/apple-touch-icon.svg">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black">
<title>Synapse API Playground</title>
<style>
  :root { --bg:#0a0c10; --fg:#e6e9ef; --muted:#8b94a3; --acc:#7c9cff; --acc2:#4ade80; --warn:#fbbf24; --err:#f87171; --code:#141923; --border:#232834; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: var(--bg); color: var(--fg); font: 14px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    input, textarea, select { font-size: 16px; } }
  .header { background: #11141c; padding: 16px 24px; border-bottom: 1px solid var(--border); display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
  .header h1 { font-size: 1.3rem; }
  .header h1 span { color: var(--acc); }
  .header .links { margin-inline-start: auto; display: flex; gap: 12px; }
  .header a { color: var(--muted); text-decoration: none; font-size: 0.85em; }
  .header a:hover { color: var(--acc); }
  .container { display: grid; grid-template-columns: 380px 1fr; height: calc(100vh - 57px); }
  .sidebar { border-right: 1px solid var(--border); overflow-y: auto; background: #0d1017; }
  .sidebar .group-header { padding: 10px 16px; background: #11141c; color: var(--muted); font-size: 0.75em; text-transform: uppercase; letter-spacing: 0.05em; font-weight: 600; border-bottom: 1px solid var(--border); cursor: pointer; user-select: none; }
  .sidebar .group-header:hover { color: var(--acc); }
  .sidebar .endpoint { padding: 8px 16px; border-bottom: 1px solid #1a1f2a; cursor: pointer; display: flex; align-items: center; gap: 8px; }
  .sidebar .endpoint:hover { background: #161b26; }
  .sidebar .endpoint.active { background: rgba(124,156,255,0.1); border-inline-start: 3px solid var(--acc); padding-inline-start: 13px; }
  .method { display: inline-block; min-width: 48px; padding: 2px 6px; border-radius: 3px; font-size: 0.7em; font-weight: 700; text-align: center; font-family: ui-monospace, monospace; }
  .method.GET { background: #1f3a2a; color: #6ee787; }
  .method.POST { background: #3a2f1f; color: #ffb45c; }
  .method.PUT { background: #1a2536; color: #7c9cff; }
  .method.DELETE { background: #3a1a1a; color: #f87171; }
  .path { font-family: ui-monospace, monospace; font-size: 0.85em; color: var(--fg); flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .main { display: flex; flex-direction: column; overflow: hidden; }
  .main .toolbar { padding: 12px 24px; border-bottom: 1px solid var(--border); display: flex; gap: 12px; align-items: center; flex-wrap: wrap; background: #0d1017; }
  .main .toolbar input { background: var(--code); color: var(--fg); border: 1px solid var(--border); padding: 8px 12px; border-radius: 6px; font-family: ui-monospace, monospace; font-size: 0.85em; }
  .main .toolbar input.token { width: min(300px, 100%); }
  .main .toolbar button.send { background: var(--acc); color: #0a0c10; border: none; padding: 8px 20px; border-radius: 6px; font-weight: 700; cursor: pointer; }
  .main .toolbar button.send:hover { background: #6b8aef; }
  .main .toolbar button.send:disabled { opacity: 0.5; cursor: not-allowed; }
  .main .method-path { font-family: ui-monospace, monospace; font-size: 0.9em; }
  .content { flex: 1; overflow-y: auto; padding: 24px; }
  .section { margin-bottom: 24px; }
  .section h3 { font-size: 0.8em; text-transform: uppercase; color: var(--muted); margin-bottom: 8px; letter-spacing: 0.05em; }
  .section .desc { color: var(--muted); font-size: 0.9em; margin-bottom: 8px; }
  .params-table { width: 100%; border-collapse: collapse; }
  .params-table th, .params-table td { padding: 6px 8px; text-align: left; border-bottom: 1px solid var(--border); font-size: 0.85em; }
  .params-table th { color: var(--muted); font-weight: 600; }
  .params-table input { background: var(--code); color: var(--fg); border: 1px solid var(--border); padding: 4px 8px; border-radius: 4px; font-family: ui-monospace, monospace; font-size: 0.85em; width: 100%; }
  .body-editor { width: 100%; min-height: 120px; background: var(--code); color: var(--fg); border: 1px solid var(--border); border-radius: 6px; padding: 12px; font-family: ui-monospace, monospace; font-size: 0.85em; resize: vertical; }
  .response { background: var(--code); border: 1px solid var(--border); border-radius: 6px; overflow: hidden; }
  .response .status-bar { padding: 8px 12px; border-bottom: 1px solid var(--border); display: flex; gap: 16px; font-size: 0.85em; font-family: ui-monospace, monospace; align-items: center; }
  .response .status-bar .status { font-weight: 700; }
  .response .status-bar .status.ok { color: var(--acc2); }
  .response .status-bar .status.err { color: var(--err); }
  .response pre { padding: 12px; overflow-x: auto; font-size: 0.85em; line-height: 1.5; max-height: 500px; overflow-y: auto; }
  .empty { color: var(--muted); text-align: center; padding: 60px 20px; }
  .loading { color: var(--acc); }
  details summary { cursor: pointer; color: var(--muted); font-size: 0.85em; padding: 4px 0; }
  details pre { margin-top: 8px; }
  a:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
  @media (max-width: 1024px) {
    .container { grid-template-columns: 280px 1fr; }
  }
  @media (max-width: 768px) {
    .container { grid-template-columns: 1fr; height: auto; }
    .sidebar { max-height: 300px; }
    .header { padding: 12px 16px; }
    .main .toolbar { padding: 10px 16px; flex-direction: column; align-items: stretch; }
  }
  @media (max-width: 480px) {
    .header .links { gap: 8px; }
    .header a { font-size: 0.8em; }
    .main .toolbar input.token { font-size: 0.8em; }
  }
</style>
</head>
<body>
<div class="header">
  <h1>🧠 <span>Synapse</span> API Playground</h1>
  <div class="links">
    <a href="/">← Home</a>
    <a href="/openapi.json" target="_blank">OpenAPI JSON</a>
    <a href="/help" target="_blank">Docs</a>
    <a href="/endpoints" target="_blank">Endpoints</a>
  </div>
</div>
<div class="container">
  <div class="sidebar" id="sidebar"><div class="empty">Loading endpoints…</div></div>
  <div class="main">
    <div class="toolbar">
      <input class="token" id="token" placeholder="Mind Key or JWT token (for auth)" type="password">
      <div class="method-path" id="methodPath">— select an endpoint —</div>
      <button class="send" id="sendBtn" disabled>Send</button>
    </div>
    <div class="content" id="content">
      <div class="empty">Select an endpoint from the sidebar to start exploring the Synapse API.</div>
    </div>
  </div>
</div>
<script>
let spec = null;
let activePath = null;
let activeMethod = null;

const sidebar = document.getElementById('sidebar');
const content = document.getElementById('content');
const tokenInput = document.getElementById('token');
const methodPath = document.getElementById('methodPath');
const sendBtn = document.getElementById('sendBtn');

// Load OpenAPI spec
fetch('/openapi.json').then(r => r.json()).then(s => {
  spec = s;
  renderSidebar();
}).catch(e => {
  sidebar.innerHTML = '<div class="empty">Failed to load spec: ' + escapeHtml(String(e.message)) + '</div>';
});

function renderSidebar() {
  const groups = {};
  for (const [path, methods] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(methods)) {
      const tag = (op.tags && op.tags[0]) || 'other';
      if (!groups[tag]) groups[tag] = [];
      groups[tag].push({ path, method, op });
    }
  }
  let html = '';
  for (const [tag, eps] of Object.entries(groups)) {
    html += '<div class="group-header" onclick="this.nextElementSibling.style.display = this.nextElementSibling.style.display === \\'none\\' ? \\'block\\' : \\'none\\'">' + tag + ' (' + eps.length + ')</div>';
    html += '<div>';
    for (const ep of eps) {
      html += '<div class="endpoint" data-path="' + ep.path + '" data-method="' + ep.method + '" onclick="selectEndpoint(\\'' + ep.path + '\\', \\'' + ep.method + '\\')">';
      html += '<span class="method ' + ep.method.toUpperCase() + '">' + ep.method.toUpperCase() + '</span>';
      html += '<span class="path">' + ep.path + '</span>';
      html += '</div>';
    }
    html += '</div>';
  }
  sidebar.innerHTML = html;
}

window.selectEndpoint = function(path, method) {
  activePath = path;
  activeMethod = method;
  // Update active highlight
  document.querySelectorAll('.endpoint').forEach(el => el.classList.remove('active'));
  document.querySelector('.endpoint[data-path="' + path.replace(/"/g, '\\\\"') + '"][data-method="' + method + '"]')?.classList.add('active');

  const op = spec.paths[path][method];
  methodPath.innerHTML = '<span class="method ' + method.toUpperCase() + '">' + method.toUpperCase() + '</span> ' + path;
  sendBtn.disabled = false;

  // Build content
  let html = '<div class="section"><h3>Description</h3><div class="desc">' + (op.description || op.summary || '—') + '</div></div>';

  // Parameters
  if (op.parameters && op.parameters.length > 0) {
    html += '<div class="section"><h3>Parameters</h3><table class="params-table"><tr><th>Name</th><th>In</th><th>Required</th><th>Value</th></tr>';
    for (const p of op.parameters) {
      html += '<tr><td><code>' + p.name + '</code></td><td>' + p.in + '</td><td>' + (p.required ? '✓' : '') + '</td>';
      html += '<td><input data-param="' + p.name + '" data-in="' + p.in + '" placeholder="' + (p.schema?.description || p.description || '') + '"></td></tr>';
    }
    html += '</table></div>';
  }

  // Body for POST/PUT
  if (method === 'post' || method === 'put') {
    const schema = op.requestBody?.content?.['application/json']?.schema;
    const example = schema ? buildExample(schema) : '{}';
    html += '<div class="section"><h3>Request Body (JSON)</h3><textarea class="body-editor" id="bodyEditor">' + JSON.stringify(example, null, 2) + '</textarea></div>';
  }

  // Responses
  if (op.responses) {
    html += '<div class="section"><h3>Expected Responses</h3>';
    for (const [code, resp] of Object.entries(op.responses)) {
      html += '<div style="margin-bottom:4px"><code style="color:' + (code.startsWith('2') ? 'var(--acc2)' : code.startsWith('4') ? 'var(--warn)' : 'var(--err)') + '">' + code + '</code> — ' + (resp.description || '') + '</div>';
    }
    html += '</div>';
  }

  // Response area
  html += '<div class="section"><h3>Response</h3><div class="response" id="responseArea"><div class="empty">Click "Send" to make a request.</div></div></div>';

  content.innerHTML = html;
};

function buildExample(schema, depth = 0) {
  if (depth > 3) return null;
  if (schema.$ref) {
    const refName = schema.$ref.split('/').pop();
    const refSchema = spec.components?.schemas?.[refName];
    if (refSchema) return buildExample(refSchema, depth + 1);
    return null;
  }
  if (schema.example !== undefined) return schema.example;
  if (schema.type === 'object' || schema.properties) {
    const obj = {};
    for (const [key, prop] of Object.entries(schema.properties || {})) {
      if (schema.required?.includes(key) || depth < 2) {
        obj[key] = buildExample(prop, depth + 1);
      }
    }
    return obj;
  }
  if (schema.type === 'array') return [buildExample(schema.items, depth + 1)];
  if (schema.type === 'string') return schema.default || schema.enum?.[0] || 'string';
  if (schema.type === 'integer' || schema.type === 'number') return schema.default || 0;
  if (schema.type === 'boolean') return schema.default || false;
  return null;
}

sendBtn.addEventListener('click', async () => {
  if (!activePath || !activeMethod) return;
  const responseArea = document.getElementById('responseArea');
  responseArea.innerHTML = '<div class="loading">Sending request…</div>';

  try {
    // Build URL with path params + query params
    let url = activePath;
    const inputs = document.querySelectorAll('[data-param]');
    const queryParams = [];
    for (const inp of inputs) {
      const val = inp.value.trim();
      if (!val) continue;
      const paramIn = inp.dataset.in;
      const paramName = inp.dataset.param;
      if (paramIn === 'path') {
        url = url.replace('{' + paramName + '}', encodeURIComponent(val));
      } else if (paramIn === 'query') {
        queryParams.push(paramName + '=' + encodeURIComponent(val));
      } else if (paramIn === 'header' && paramName.toLowerCase() === 'authorization') {
        // handled below
      }
    }
    if (queryParams.length > 0) url += '?' + queryParams.join('&');

    // Build headers
    const headers = { 'Content-Type': 'application/json' };
    const token = tokenInput.value.trim();
    if (token) headers['Authorization'] = 'Bearer ' + token;

    // Build body
    let body = undefined;
    if (activeMethod === 'post' || activeMethod === 'put') {
      const editor = document.getElementById('bodyEditor');
      if (editor?.value?.trim()) {
        body = editor.value.trim();
      }
    }

    const res = await fetch(url, { method: activeMethod.toUpperCase(), headers, body });
    const resText = await res.text();
    let resBody = resText;
    try { resBody = JSON.stringify(JSON.parse(resText), null, 2); } catch {}

    // Collect response headers
    const resHeaders = [];
    res.headers.forEach((v, k) => resHeaders.push(k + ': ' + v));

    const statusClass = res.ok ? 'ok' : 'err';
    responseArea.innerHTML =
      '<div class="status-bar"><span class="status ' + statusClass + '">HTTP ' + res.status + ' ' + res.statusText + '</span><span style="color:var(--muted)">' + resHeaders.length + ' headers</span></div>' +
      '<details><summary>Response Headers</summary><pre>' + escapeHtml(resHeaders.join('\\n')) + '</pre></details>' +
      '<pre>' + escapeHtml(resBody) + '</pre>';
  } catch (e) {
    responseArea.innerHTML = '<div class="status-bar"><span class="status err">Error</span></div><pre>' + escapeHtml(e.message) + '</pre>';
  }
});

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Load token from localStorage if available
const savedToken = localStorage.getItem('synapse_playground_token');
if (savedToken) tokenInput.value = savedToken;
tokenInput.addEventListener('change', () => {
  localStorage.setItem('synapse_playground_token', tokenInput.value);
});
</script>
</body>
</html>`);
});

// ===== robots.txt + sitemap.xml (Phase 3 §7.2) =====
// Allow crawlers to access the docs explicitly, and expose a complete sitemap
// of all doc articles so search engines and LLM crawlers can discover them.
app.get('/robots.txt', { compress: false }, async (_req, reply) => {
  // CRITICAL: Disable compression — production nginx gzip filter returns
  // 0-byte bodies for this route. no-transform tells proxies to pass
  // the raw text untouched.
  reply.header('Cache-Control', 'no-cache, no-transform');
  reply.type('text/plain; charset=utf-8').send(
    [
      '# Synapse Memory API — robots.txt',
      '# Documentation is explicitly allowed for crawlers.',
      'User-agent: *',
      'Allow: /docs/',
      'Allow: /',
      'Disallow: /admin',
      'Disallow: /admin/',
      'Disallow: /memory',
      'Disallow: /chat',
      'Disallow: /mind/',
      'Disallow: /computers',
      'Disallow: /scripts',
      'Disallow: /webhooks',
      'Disallow: /push',
      'Disallow: /import',
      '',
      `Sitemap: https://synapse.schaefer.zone/sitemap.xml`,
      '',
    ].join('\n'),
  );
});

app.get('/sitemap.xml', { compress: false }, async (_req, reply) => {
  const base = 'https://synapse.schaefer.zone';
  const urls: string[] = [
    `  <url><loc>${base}/</loc><changefreq>weekly</changefreq><priority>1.0</priority></url>`,
    `  <url><loc>${base}/docs</loc><changefreq>weekly</changefreq><priority>0.9</priority></url>`,
    `  <url><loc>${base}/help</loc><changefreq>weekly</changefreq><priority>0.8</priority></url>`,
    `  <url><loc>${base}/endpoints</loc><changefreq>weekly</changefreq><priority>0.7</priority></url>`,
  ];
  for (const cat of getAllCategories()) {
    urls.push(`  <url><loc>${base}/docs/${cat.slug}</loc><changefreq>weekly</changefreq><priority>0.8</priority></url>`);
    for (const article of getAllArticles().filter(a => a.category === cat.slug)) {
      urls.push(`  <url><loc>${base}/docs/${cat.slug}/${article.slug}</loc><changefreq>weekly</changefreq><priority>0.7</priority></url>`);
    }
  }
  // CRITICAL: Disable compression — production nginx gzip filter returns
  // 0-byte bodies for this XML route. no-transform tells proxies to pass
  // the raw XML untouched.
  reply.header('Cache-Control', 'no-cache, no-transform');
  reply.type('application/xml; charset=utf-8').send(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`,
  );
});

// ===== Global Error Handler (Phase 3 §9.2) =====
// Fastify's default error handler leaks implementation details (DB error
// messages, stack traces). We replace it with a generic message + a `docs`
// link pointing to the relevant article, so clients (especially LLMs) get
// actionable guidance instead of a 500 with no context.
const ERROR_DOCS: Record<number, string> = {
  400: '/docs/api/errors',
  401: '/docs/getting-started/authentication',
  403: '/docs/getting-started/mind-key-vs-jwt',
  404: '/docs/api/errors',
  409: '/docs/api/errors',
  422: '/docs/api/errors',
  429: '/docs/api/rate-limits',
  500: '/docs/faq/troubleshooting',
};

app.setErrorHandler((error: Error & { statusCode?: number }, req, reply) => {
  const code = error.statusCode || 500;
  const isProd = process.env.NODE_ENV === 'production';

  // Respect Accept header — HTML error page for browsers, JSON for everything else.
  const acceptHtml = (req.headers.accept || '').includes('text/html');

  // Build the JSON body. In production we hide `error.message` for 5xx (could
  // leak internals) but keep it for 4xx (client-actionable) and any code in
  // non-prod environments (preserves the existing dev ergonomics).
  const showDetail = !isProd || code < 500;
  const body: Record<string, unknown> = {
    statusCode: code,
    error: error.name || 'Error',
    message: showDetail ? error.message : 'Internal Server Error',
  };

  // Add a docs link for known error codes — gives LLMs a self-serve path to
  // understand what went wrong.
  const docPath = ERROR_DOCS[code];
  if (docPath) {
    body.docs = `https://synapse.schaefer.zone${docPath}`;
  }

  if (acceptHtml) {
    const lang = detectLang(req);
    const dir = LANGUAGES[lang]?._rtl ? 'rtl' : 'ltr';
    const docLink = docPath ? `<p><a href="${docPath}">📖 Read the docs for this error</a></p>` : '';
    reply.code(code).type('text/html').send(`<!doctype html><html lang="${lang}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#0a0c10"><title>${code} — ${escapeHtml(body.error as string)}</title>
<style>body{background:#0a0c10;color:#e6e9ef;font:15px/1.6 monospace;padding:40px;max-width:760px;margin:0 auto}
h1{color:#f87171;font-size:1.6rem}code{background:#141923;padding:2px 6px;border-radius:4px;color:#d6deeb}
a{color:#7c9cff}a:focus-visible{outline:2px solid #7c9cff;outline-offset:2px}
.muted{color:#8b94a3}</style></head>
<body>
<h1>${code} — ${escapeHtml(body.error as string)}</h1>
<p>${escapeHtml(body.message as string)}</p>
${docLink}
<p class="muted"><a href="/docs">← Back to documentation</a></p>
</body></html>`);
    return;
  }

  reply.code(code).send(body);
});

// Returns helpful endpoint list instead of empty 404, so LLMs that guess paths
// get guidance instead of silence
app.setNotFoundHandler((req, reply) => {
  const acceptHtml = (req.headers.accept || '').includes('text/html');
  const path = req.url;

  if (acceptHtml) {
    const lang = detectLang(req);
    const dir = LANGUAGES[lang]?._rtl ? 'rtl' : 'ltr';
    reply.type('text/html').send(`<!doctype html><html lang="${lang}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#0a0c10"><title>404 - Not Found</title>
<style>body{background:#0a0c10;color:#e6e9ef;font:15px/1.6 monospace;padding:40px;max-width:800px;margin:0 auto}
h1{color:#f87171}code{background:#141923;padding:2px 6px;border-radius:4px;color:#d6deeb}
a{color:#7c9cff}a:focus-visible{outline:2px solid #7c9cff;outline-offset:2px}.table-wrap{overflow-x:auto}
table{border-collapse:collapse;min-width:500px}th,td{padding:6px 12px;text-align:left;border-bottom:1px solid #1f242f}
th{color:#8b94a3;font-size:.85em}.GET{color:#6ee787}.POST{color:#ffb45c}.DELETE{color:#f87171}
@media(max-width:480px){body{padding:20px 16px}h1{font-size:1.3em}}</style></head>
<body>
<h1>404 — ${escapeHtml(path)} does not exist</h1>
<p>You tried to access <code>${escapeHtml(path)}</code> but this endpoint does not exist.</p>
<p>Do NOT guess or invent endpoint paths. <strong>Only the endpoints listed below are valid.</strong></p>
<h2>Quick Start (open-tool compatible)</h2>
<pre>open https://synapse.schaefer.zone/memory/recall?key=YOUR_MIND_KEY
open https://synapse.schaefer.zone/memory/store?key=YOUR_MIND_KEY&content=text&category=fact
open https://synapse.schaefer.zone/chat/poll?key=YOUR_MIND_KEY
open https://synapse.schaefer.zone/endpoints?key=YOUR_MIND_KEY</pre>
<h2>All Valid Endpoints</h2>
<div class="table-wrap"><table>
<tr><th>Method</th><th>Path</th><th>Description</th></tr>
${Object.entries(VALID_ENDPOINTS.endpoints).flatMap(([group, endpoints]) =>
  (endpoints as any[]).map(ep => `<tr><td class="${ep.method}">${ep.method}</td><td><code>${ep.path}</code></td><td>${ep.description}</td></tr>`)
).join('\n')}
</table></div>
<p>Full documentation: <a href="/help">/help</a> | Machine-readable: <a href="/endpoints">/endpoints</a> | <a href="/endpoints?format=text">/endpoints?format=text</a></p>
</body></html>`);
  }

  // JSON response (default)
  reply.code(404).send({
    error: 'not_found',
    path,
    message: `The endpoint ${path} does not exist. Do NOT guess paths.`,
    hint: 'Call GET /endpoints to see ALL valid endpoints, or GET /help for full documentation.',
    auth: 'Use ?key=YOUR_MIND_KEY or Authorization: Bearer YOUR_MIND_KEY',
    quick_start: {
      recall: '/memory/recall?key=YOUR_MIND_KEY',
      store: '/memory/store?key=YOUR_MIND_KEY&content=text&category=fact',
      search: '/memory/search?key=YOUR_MIND_KEY&q=search+term',
      diff: '/memory/diff?key=YOUR_MIND_KEY&since=0',
      chat_poll: '/chat/poll?key=YOUR_MIND_KEY',
      chat_history: '/chat/history?key=YOUR_MIND_KEY',
      chat_reply: '/chat/reply?key=YOUR_MIND_KEY&content=reply',
      tasks: '/mind/tasks?key=YOUR_MIND_KEY',
      time: '/tools/time',
      calc: '/tools/calc?expr=(10+5)*3',
      random: '/tools/random?type=uuid',
      openapi: '/openapi.json',
      endpoints: '/endpoints',
    },
  });
});

function escapeHtml(s: string): string {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

app.listen({ host: HOST, port: PORT }).then(() => {
  app.log.info(`LLM Memory API listening on http://${HOST}:${PORT}`);
  app.log.info(`Binding to HOST='${HOST}' — if this shows 127.0.0.1, the server is unreachable inside Docker!`);
}).catch(err => {
  app.log.error({ err }, 'failed to start');
  process.exit(1);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    app.log.info({ sig }, 'shutting down');
    await app.close();
    process.exit(0);
  });
}

// ===================================================================
// STABILITY: Global error handlers — prevent silent crashes from
// taking Synapse down. Without these, a single unhandled promise
// rejection or synchronous throw in a route handler can crash the
// process under Node 20+ (which defaults to --unhandled-rejections=throw).
//
// Daily-outage root cause hypothesis: an unhandled rejection in a
// rarely-hit code path (e.g. webhook delivery, cron tick, embedding
// generation) kills the process. With `restart: unless-stopped`,
// Docker restarts the container, but during the 5-10s restart window
// nginx returns 502. If this happens multiple times per day (e.g.
// every cron tick), users see "daily outages".
//
// Strategy:
//   - unhandledRejection: LOG and continue (don't crash). The request
//     that triggered it will likely already have errored out via its
//     own try/catch.
//   - uncaughtException: LOG and continue for the FIRST occurrence,
//     but exit if errors keep happening (real corruption vs. one-off).
//     We track a counter and exit if >5 uncaught errors in 60s, which
//     indicates a real bug loop rather than a transient issue.
// ===================================================================
let uncaughtCount = 0;
let uncaughtWindowStart = Date.now();
const UNCAUGHT_EXIT_THRESHOLD = 5;
const UNCAUGHT_WINDOW_MS = 60_000;

process.on('unhandledRejection', (reason, promise) => {
  // Log but don't crash — most unhandled rejections are from async fire-
  // and-forget paths (webhook delivery, cron, etc.) where the caller
  // already returned a response. Crashing here is worse than swallowing.
  try {
    app.log.error({ reason: reason instanceof Error ? reason.message : String(reason), stack: reason instanceof Error ? reason.stack : undefined }, 'unhandledRejection (continuing — request will likely self-error)');
  } catch {
    // Logger itself is broken — last-resort stderr
    console.error('[FALLBACK] unhandledRejection:', reason);
  }
});

process.on('uncaughtException', (err) => {
  const now = Date.now();
  if (now - uncaughtWindowStart > UNCAUGHT_WINDOW_MS) {
    // Reset window
    uncaughtCount = 0;
    uncaughtWindowStart = now;
  }
  uncaughtCount++;

  try {
    app.log.error({ err, uncaughtCount, threshold: UNCAUGHT_EXIT_THRESHOLD }, 'uncaughtException (continuing if under threshold)');
  } catch {
    console.error('[FALLBACK] uncaughtException:', err);
  }

  if (uncaughtCount >= UNCAUGHT_EXIT_THRESHOLD) {
    // Too many errors in a short window — likely a real bug loop or
    // memory corruption. Exit so Docker restarts the container cleanly
    // rather than running in a half-broken state.
    try {
      app.log.fatal({ uncaughtCount, windowMs: UNCAUGHT_WINDOW_MS }, 'uncaughtException threshold exceeded — exiting for clean restart');
    } catch {
      console.error('[FATAL] uncaughtException threshold exceeded — exiting');
    }
    // Give the logger a moment to flush, then exit
    setTimeout(() => process.exit(1), 200).unref();
  }
});

