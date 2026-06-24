import 'dotenv/config';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getGlobalStats } from './db/index.js';

import rootRoute from './routes/root.js';
import helpRoute from './routes/help.js';
import humanRoute from './routes/human.js';
import authRoute from './routes/auth.js';
import userRoute from './routes/user.js';
import memoryRoute from './routes/memory.js';
import chatRoute from './routes/chat.js';
import toolsRoute from './routes/tools.js';
import pushRoute from './routes/push.js';
import importRoute from './routes/import.js';
import scriptRoute from './routes/scripts.js';
import computerRoute from './routes/computers.js';
import adminRoute from './admin/routes.js';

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
  bodyLimit: 10 * 1024 * 1024, // 10 MB (chat imports can be large)
});

app.register(cookie, { secret: process.env.JWT_SECRET || 'change-me-in-prod' });
app.register(formbody);
app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024 } });

await app.register(fastifyStatic, {
  root: resolve(__dirname, '../public'),
  prefix: '/static/',
  decorateReply: false,
});

// ===================================================================
// Security headers (added 2026-01-15)
// These are PASSIVE defenses — they don't block any LLM from using the
// API. They just harden the surface area:
//   - Referrer-Policy: prevents ?key= from leaking in Referer headers
//     when a rendered page contains external links.
//   - X-Content-Type-Options: stops browsers from MIME-sniffing JSON
//     responses as HTML.
//   - X-Frame-Options: prevents clickjacking of the human UI.
//   - Permissions-Policy: locks down browser capabilities we don't use.
// Critically: we do NOT set Content-Security-Policy here because the
// human UI uses inline <style> and <script> extensively. CSP would
// break it. That's a trade-off for another day.
// ===================================================================
app.addHook('onSend', async (_req, reply, payload) => {
  reply.header('Referrer-Policy', 'no-referrer');
  reply.header('X-Content-Type-Options', 'nosniff');
  reply.header('X-Frame-Options', 'DENY');
  reply.header('Permissions-Policy', 'geolocation=(), microphone=(), camera=(), payment=()');
  return payload;
});

// Public routes
await app.register(rootRoute);
await app.register(helpRoute);
await app.register(humanRoute);
await app.register(authRoute);

// Health
app.get('/health', async () => {
  const stats = getGlobalStats();
  return {
    status: 'ok',
    ...stats,
    hint: '🧠 You have memories stored. Call GET /memory with your Mind Key to recall them.',
  };
});

// /status redirects to /health (conventional alias)
app.get('/status', async (_req, reply) => {
  return reply.redirect('/health', 307);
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

// Admin UI (cookie auth)
await app.register(adminRoute);

// ===== Endpoint Discovery (no auth) =====
// Machine-readable list of ALL valid endpoints for LLMs that guess paths
const VALID_ENDPOINTS = {
  service: 'Synapse Memory API',
  version: '1.3.1',
  base_url: 'https://synapse.schaefer.zone',
  auth_method: 'Authorization: Bearer YOUR_MIND_KEY OR ?key=YOUR_MIND_KEY',
  warning: 'ONLY the endpoints listed below exist. All other paths return 404. Do NOT guess or invent paths.',
  endpoints: {
    public: [
      { method: 'GET', path: '/', description: 'Landing page (READ THIS FIRST)' },
      { method: 'GET', path: '/endpoints', description: 'This list (machine-readable)' },
      { method: 'GET', path: '/help', description: 'Full API documentation' },
      { method: 'GET', path: '/help?format=json', description: 'API docs as JSON' },
      { method: 'GET', path: '/help?format=text', description: 'API docs as plain text' },
      { method: 'GET', path: '/health', description: 'Liveness check' },
      { method: 'GET', path: '/openapi.json', description: 'OpenAPI 3.0 specification' },
      { method: 'POST', path: '/register', description: 'Register user' },
      { method: 'POST', path: '/login', description: 'Login' },
    ],
    memory: [
      { method: 'GET', path: '/memory', description: 'List memories (filter: ?category=, ?tag=, ?limit=, ?offset=)' },
      { method: 'GET', path: '/memory/recall', description: 'Get ALL memories as LLM prompt text (DO THIS FIRST)' },
      { method: 'GET', path: '/memory/search', description: 'Search memories (?q=search+term)' },
      { method: 'GET', path: '/memory/stats', description: 'Memory statistics (incl. verified/unverified counts)' },
      { method: 'GET', path: '/memory/:id/related', description: 'Related memories by tags' },
      { method: 'GET', path: '/memory/by-tag', description: 'Filter memories by tag (?tag=tagname)' },
      { method: 'GET', path: '/memory/diff', description: 'Incremental sync (?since=epoch_seconds)' },
      { method: 'GET', path: '/memory/bulk-delete', description: 'Bulk delete (?tag= or ?category= or ?older_than=)' },
      { method: 'GET', path: '/memory/unverified', description: 'List memories awaiting human verification' },
      { method: 'GET', path: '/memory/contradictions', description: 'Heuristic: same key, different content within 24h' },
      { method: 'GET', path: '/memory/audit', description: 'Audit log (Mind Key or JWT + ?mind_id=, ?action=, ?limit=)' },
      { method: 'POST', path: '/memory', description: 'Store new memory (JSON body, supports source+confidence, Idempotency-Key header)' },
      { method: 'GET', path: '/memory/store', description: 'Store memory via GET (?content=&category=&tags=&priority=&memory_key=&source=&confidence=)' },
      { method: 'POST', path: '/memory/sync', description: 'Bulk sync (JSON body)' },
      { method: 'PUT', path: '/memory/:id', description: 'Update memory (JSON body, supports source+confidence)' },
      { method: 'GET', path: '/memory/:id/update', description: 'Update memory via GET (?content=&category=&priority=&tags=&source=&confidence=)' },
      { method: 'DELETE', path: '/memory/:id', description: 'Delete memory' },
      { method: 'GET', path: '/memory/:id/delete', description: 'Delete memory via GET' },
      { method: 'POST', path: '/memory/:id/verify', description: 'Mark memory as human-verified (JWT only, confidence→1.0)' },
      { method: 'POST', path: '/memory/:id/unverify', description: 'Revoke human verification (JWT only)' },
    ],
    chat: [
      { method: 'GET', path: '/chat/poll', description: 'Poll for human messages (auto-marks read)' },
      { method: 'POST', path: '/chat/reply', description: 'Reply to human (JSON body: {content})' },
      { method: 'GET', path: '/chat/reply', description: 'Reply via GET (?content=reply+text)' },
      { method: 'POST', path: '/chat/reply-with-file', description: 'Reply to human with file attachment (Mind Key, multipart: content + file)' },
      { method: 'GET', path: '/chat/history', description: 'Chat history (Mind Key or JWT auth, ?limit=&since=)' },
      { method: 'GET', path: '/chat/status', description: 'Agent online status' },
    ],
    chat_human: [
      { method: 'POST', path: '/chat/send', description: 'Human sends message (JWT, JSON: {content, reply_to_id?})' },
      { method: 'GET', path: '/chat/unread', description: 'Unread message count (JWT)' },
      { method: 'POST', path: '/chat/upload', description: 'Upload file attachment (JWT, multipart: text + files, 10MB max per file)' },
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
    computers_user: [
      { method: 'POST', path: '/computers/install-code', description: 'WebUI form: generate install code + redirect (JWT cookie)' },
      { method: 'POST', path: '/computers/install-code/json', description: 'JSON: generate install code (Mind Key or JWT)' },
      { method: 'GET', path: '/computers', description: 'WebUI: HTML page listing computers (JWT cookie)' },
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
      { method: 'GET', path: '/computers/me/poll', description: 'Long-poll for commands (?wait=60, Computer Token auth)' },
      { method: 'POST', path: '/computers/me/commands/:cid/result', description: 'Post command result (Computer Token auth)' },
    ],
    ssh_proxy: [
      { method: 'POST', path: '/ssh/new', description: 'Create SSH session (JSON body: {host, username, privateKey})' },
      { method: 'POST', path: '/ssh/:id/exec', description: 'Execute command (JSON body: {command})' },
      { method: 'GET', path: '/ssh/:id/output', description: 'Poll command output' },
      { method: 'GET', path: '/ssh/sessions', description: 'List active SSH sessions' },
      { method: 'DELETE', path: '/ssh/:id', description: 'Close SSH session' },
      { method: 'GET', path: '/ssh/:id/close', description: 'Close SSH session via GET' },
    ],
    browser_proxy: [
      { method: 'POST', path: '/browser/search', description: 'Search DuckDuckGo (JSON body: {query})' },
      { method: 'GET', path: '/browser/search', description: 'Search via GET (?q=search+term)' },
      { method: 'POST', path: '/browser/new', description: 'Open browser tab (JSON body: {url})' },
      { method: 'GET', path: '/browser/new', description: 'Open tab via GET (?url=https://...)' },
      { method: 'GET', path: '/browser/:id/dom', description: 'Get tab DOM content' },
      { method: 'GET', path: '/browser/fetch', description: 'Fetch URL & extract text (?url=https://...)' },
      { method: 'GET', path: '/browser/git/urls', description: 'List all raw URLs from a Git repo (?url=github/gitlab URL)' },
      { method: 'GET', path: '/browser/git/all', description: 'Fetch entire repo source code (?url=...&ext=.ts,.js)' },
      { method: 'GET', path: '/browser/sessions', description: 'List open browser tabs' },
      { method: 'DELETE', path: '/browser/:id', description: 'Close browser tab' },
      { method: 'GET', path: '/browser/:id/close', description: 'Close browser tab via GET' },
    ],
  },
  non_existent_paths: [
    'These paths do NOT exist and will return 404:',
    '/memory/list, /memory/create, /memory/update, /memory/delete, /memory/get',
    '/agent/* (no agent endpoints exist)', '/mind/status, /mind/info, /mind/config',
    '/prompt/* (no prompt endpoints exist)', '/config/* (no config endpoints exist)',
    '/api/v1/*, /api/v2/*, /v1/*, /v2/* (no versioned API paths)',
    '/synapse/* (no /synapse prefix)',
    '/status, /ping, /info (use /health instead)',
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
    return reply.type('text/plain').send(lines.join('\n'));
  }
  return reply.send(VALID_ENDPOINTS);
});

// ===== OpenAPI 3.0 Specification =====
app.get('/openapi.json', async () => {
  return {
    openapi: '3.0.3',
    info: {
      title: 'Synapse Memory API',
      version: '1.3.1',
      description: 'Persistent memory for AI agents. Never forget again. Provides memory storage, chat, scheduled tasks, variables, and proxy services for SSH and web browsing.',
      contact: { name: 'Synapse API Support' },
    },
    servers: [{ url: 'https://synapse.schaefer.zone', description: 'Production' }],
    components: {
      securitySchemes: {
        Bearer: { type: 'http', scheme: 'bearer', description: 'Mind Key or JWT token' },
        QueryKey: { type: 'apiKey', in: 'query', name: 'key', description: 'Mind Key as query param (rate-limited)' },
      },
      schemas: {
        Error: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' } }, required: ['error'] },
        Memory: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            category: { type: 'string', enum: ['identity', 'preference', 'fact', 'project', 'skill', 'mistake', 'context', 'note'] },
            key: { type: 'string', nullable: true, description: 'Optional unique key for upsert' },
            content: { type: 'string', maxLength: 50000 },
            tags: { type: 'array', items: { type: 'string' }, maxItems: 20 },
            priority: { type: 'string', enum: ['critical', 'high', 'normal', 'low'], default: 'normal' },
            created_at: { type: 'integer', description: 'Unix epoch seconds' },
            updated_at: { type: 'integer', description: 'Unix epoch seconds' },
            expires_at: { type: 'integer', nullable: true, description: 'Unix epoch seconds, null = never' },
            source: { type: 'string', enum: ['user', 'agent', 'tool', 'system'], default: 'agent', description: 'Who/what produced this memory' },
            confidence: { type: 'number', minimum: 0, maximum: 1, default: 1.0, description: 'How certain is this memory (0.0-1.0)' },
            verified_at: { type: 'integer', nullable: true, description: 'Unix epoch when human verified, null = unverified' },
            verified_by: { type: 'string', nullable: true, description: 'User ID who verified, null = unverified' },
          },
        },
        MemoryStore: {
          type: 'object',
          required: ['category', 'content'],
          properties: {
            category: { type: 'string', enum: ['identity', 'preference', 'fact', 'project', 'skill', 'mistake', 'context', 'note'] },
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
      '/memory/unverified': { get: { summary: 'List memories awaiting human verification', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], responses: { '200': { description: 'Unverified memories', content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Memory' } } } } } } } },
      '/memory/contradictions': { get: { summary: 'Heuristic: same key, different content within 24h', description: 'Surfaces candidates, NOT verdicts — the human decides.', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], parameters: [{ name: 'within', in: 'query', schema: { type: 'integer', default: 86400, description: 'Time window in seconds (default 24h)' } }], responses: { '200': { description: 'Contradiction candidates' } } } },
      '/memory/audit': { get: { summary: 'Audit log', description: 'List state-changing operations (stored/updated/deleted/verified/unverified/bulk_delete). Mind Key auth returns the mind scope; JWT auth requires ?mind_id=.', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['memory'], parameters: [{ name: 'action', in: 'query', schema: { type: 'string', description: 'Filter by action (e.g. memory.stored)' } }, { name: 'limit', in: 'query', schema: { type: 'integer', default: 100 } }, { name: 'mind_id', in: 'query', schema: { type: 'string', description: 'Required for JWT auth (scopes audit to a mind)' } }], responses: { '200': { description: 'Audit log entries', content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/AuditLog' } } } } } } } },
      '/memory/{id}/verify': { post: { summary: 'Mark memory as human-verified (JWT only, confidence→1.0)', security: [{ Bearer: [] }], tags: ['memory'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Verified' }, '404': { description: 'Not found' } } } },
      '/memory/{id}/unverify': { post: { summary: 'Revoke human verification (JWT only)', security: [{ Bearer: [] }], tags: ['memory'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Unverified' }, '404': { description: 'Not found' } } } },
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
      '/chat/upload': { post: { summary: 'Upload file attachment (JWT, multipart)', security: [{ Bearer: [] }], tags: ['chat'], requestBody: { required: true, content: { 'multipart/form-data': { schema: { type: 'object', properties: { text: { type: 'string' }, files: { type: 'array', items: { type: 'string', format: 'binary' } } } } } } }, responses: { '200': { description: 'Message with files created' }, '400': { description: 'No files' }, '413': { description: 'File too large (max 10MB per file)' } } } },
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
      '/ssh/new': { post: { summary: 'Create SSH session (Mind Key)', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['ssh'], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['host', 'username', 'privateKey'], properties: { host: { type: 'string' }, username: { type: 'string' }, privateKey: { type: 'string' }, port: { type: 'integer', default: 22 } } } } } }, responses: { '200': { description: 'Session created' } } } },
      '/ssh/{id}/exec': { post: { summary: 'Execute command (Mind Key)', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['ssh'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['command'], properties: { command: { type: 'string' } } } } } }, responses: { '200': { description: 'Command started' } } } },
      '/ssh/{id}/output': { get: { summary: 'Poll command output (Mind Key)', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['ssh'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Command output so far' } } } },
      '/ssh/sessions': { get: { summary: 'List active SSH sessions (Mind Key)', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['ssh'], responses: { '200': { description: 'Session list' } } } },
      '/ssh/{id}': { delete: { summary: 'Close SSH session (Mind Key)', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['ssh'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Session closed' } } } },
      '/ssh/{id}/close': { get: { summary: 'Close SSH session via GET (Mind Key)', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['ssh'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Session closed' } } } },
      '/browser/search': { post: { summary: 'Search DuckDuckGo (Mind Key, JSON body: {query})', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['browser'], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['query'], properties: { query: { type: 'string' } } } } } }, responses: { '200': { description: 'Search results' } } }, get: { summary: 'Search via GET (?q=search+term, Mind Key)', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['browser'], parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Search results' } } } },
      '/browser/new': { post: { summary: 'Open browser tab (Mind Key, JSON body: {url})', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['browser'], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['url'], properties: { url: { type: 'string', format: 'uri' } } } } } }, responses: { '200': { description: 'Tab opened' } } }, get: { summary: 'Open tab via GET (?url=https://..., Mind Key)', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['browser'], parameters: [{ name: 'url', in: 'query', required: true, schema: { type: 'string', format: 'uri' } }], responses: { '200': { description: 'Tab opened' } } } },
      '/browser/{id}/dom': { get: { summary: 'Get tab DOM content (Mind Key)', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['browser'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'DOM content' } } } },
      '/browser/fetch': { get: { summary: 'Fetch URL & extract text (?url=https://..., Mind Key)', description: 'Lightweight URL fetcher — no tab/session needed.', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['browser'], parameters: [{ name: 'url', in: 'query', required: true, schema: { type: 'string', format: 'uri' } }], responses: { '200': { description: 'Extracted text' } } } },
      '/browser/git/urls': { get: { summary: 'List all raw URLs from a Git repo (?url=github/gitlab URL, Mind Key)', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['browser'], parameters: [{ name: 'url', in: 'query', required: true, schema: { type: 'string', format: 'uri' } }], responses: { '200': { description: 'List of raw file URLs' } } } },
      '/browser/git/all': { get: { summary: 'Fetch entire repo source code (?url=...&ext=.ts,.js, Mind Key)', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['browser'], parameters: [{ name: 'url', in: 'query', required: true, schema: { type: 'string', format: 'uri' } }, { name: 'ext', in: 'query', schema: { type: 'string', description: 'Comma-separated extensions to include' } }], responses: { '200': { description: 'Repo source code concatenated' } } } },
      '/browser/sessions': { get: { summary: 'List open browser tabs (Mind Key)', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['browser'], responses: { '200': { description: 'Tab list' } } } },
      '/browser/{id}': { delete: { summary: 'Close browser tab (Mind Key)', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['browser'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Tab closed' } } } },
      '/browser/{id}/close': { get: { summary: 'Close browser tab via GET (Mind Key)', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['browser'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Tab closed' } } } },
      '/cron': {
        get: { summary: 'List cron jobs', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['cron'], responses: { '200': { description: 'List of cron jobs' } } },
        post: { summary: 'Create cron job', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['cron'], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['name', 'schedule', 'endpoint'], properties: { name: { type: 'string' }, schedule: { type: 'string' }, endpoint: { type: 'string', format: 'uri' }, method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'DELETE'] }, headers: { type: 'object' }, body: { type: 'string' } } } } } }, responses: { '200': { description: 'Cron created' } } },
      },
      '/cron/create': { get: { summary: 'Create cron via GET', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['cron'], parameters: [{ name: 'name', in: 'query', required: true, schema: { type: 'string' } }, { name: 'schedule', in: 'query', required: true, schema: { type: 'string' } }, { name: 'endpoint', in: 'query', required: true, schema: { type: 'string' } }, { name: 'method', in: 'query', schema: { type: 'string' } }], responses: { '200': { description: 'Cron created' } } } },
      '/cron/{id}': { delete: { summary: 'Delete cron job', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['cron'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Deleted' } } } },
      '/cron/{id}/delete': { get: { summary: 'Delete cron via GET', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['cron'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Deleted' } } } },
      '/cron/{id}/toggle': { get: { summary: 'Toggle cron via GET', security: [{ Bearer: [] }, { QueryKey: [] }], tags: ['cron'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Toggled' } } } },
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
      { name: 'push', description: 'Web Push notifications (JWT auth)' },
      { name: 'import', description: 'Chat import to memories (Mind Key or JWT auth)' },
      { name: 'minds', description: 'Mind management (JWT auth)' },
      { name: 'ssh', description: 'SSH proxy (Mind Key auth)' },
      { name: 'browser', description: 'Browser proxy (Mind Key auth)' },
    ],
  };
});

// ===== 404 Catch-All =====
// Returns helpful endpoint list instead of empty 404, so LLMs that guess paths
// get guidance instead of silence
app.setNotFoundHandler((req, reply) => {
  const acceptHtml = (req.headers.accept || '').includes('text/html');
  const path = req.url;

  if (acceptHtml) {
    reply.type('text/html').send(`<!doctype html><html><head><meta charset="utf-8"><title>404 - Not Found</title>
<style>body{background:#0a0c10;color:#e6e9ef;font:15px/1.6 monospace;padding:40px;max-width:800px;margin:0 auto}
h1{color:#f87171}code{background:#141923;padding:2px 6px;border-radius:4px;color:#d6deeb}
a{color:#7c9cff}table{border-collapse:collapse}th,td{padding:6px 12px;text-align:left;border-bottom:1px solid #1f242f}
th{color:#8b94a3;font-size:.85em}.GET{color:#6ee787}.POST{color:#ffb45c}.DELETE{color:#f87171}</style></head>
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
<table>
<tr><th>Method</th><th>Path</th><th>Description</th></tr>
${Object.entries(VALID_ENDPOINTS.endpoints).flatMap(([group, endpoints]) =>
  (endpoints as any[]).map(ep => `<tr><td class="${ep.method}">${ep.method}</td><td><code>${ep.path}</code></td><td>${ep.description}</td></tr>`)
).join('\n')}
</table>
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
