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
import adminRoute from './admin/routes.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = parseInt(process.env.PORT || '12800', 10);
const HOST = process.env.HOST || '0.0.0.0';  // 0.0.0.0 because Docker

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

// Admin UI (cookie auth)
await app.register(adminRoute);

// ===== Endpoint Discovery (no auth) =====
// Machine-readable list of ALL valid endpoints for LLMs that guess paths
const VALID_ENDPOINTS = {
  service: 'Synapse Memory API',
  version: '1.1.0',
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
      { method: 'POST', path: '/register', description: 'Register user' },
      { method: 'POST', path: '/login', description: 'Login' },
    ],
    memory: [
      { method: 'GET', path: '/memory', description: 'List memories (filter: ?category=, ?tag=, ?limit=, ?offset=)' },
      { method: 'GET', path: '/memory/recall', description: 'Get ALL memories as LLM prompt text (DO THIS FIRST)' },
      { method: 'GET', path: '/memory/search', description: 'Search memories (?q=search+term)' },
      { method: 'GET', path: '/memory/stats', description: 'Memory statistics' },
      { method: 'GET', path: '/memory/:id/related', description: 'Related memories by tags' },
      { method: 'POST', path: '/memory', description: 'Store new memory (JSON body)' },
      { method: 'GET', path: '/memory/store', description: 'Store memory via GET (?content=&category=&tags=&priority=&memory_key=)' },
      { method: 'POST', path: '/memory/sync', description: 'Bulk sync (JSON body)' },
      { method: 'PUT', path: '/memory/:id', description: 'Update memory (JSON body)' },
      { method: 'GET', path: '/memory/:id/update', description: 'Update memory via GET (?content=&category=&priority=&tags=)' },
      { method: 'DELETE', path: '/memory/:id', description: 'Delete memory' },
      { method: 'GET', path: '/memory/:id/delete', description: 'Delete memory via GET' },
    ],
    chat: [
      { method: 'GET', path: '/chat/poll', description: 'Poll for human messages (auto-marks read)' },
      { method: 'POST', path: '/chat/reply', description: 'Reply to human (JSON body: {content})' },
      { method: 'GET', path: '/chat/reply', description: 'Reply via GET (?content=reply+text)' },
      { method: 'GET', path: '/chat/status', description: 'Agent online status' },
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
      chat_poll: '/chat/poll?key=YOUR_MIND_KEY',
      chat_reply: '/chat/reply?key=YOUR_MIND_KEY&content=reply',
      endpoints: '/endpoints',
    },
  });
});

function escapeHtml(s: string): string {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

app.listen({ host: HOST, port: PORT }).then(() => {
  app.log.info(`🧠 LLM Memory API listening on ${HOST}:${PORT}`);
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
