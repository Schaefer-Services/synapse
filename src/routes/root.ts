import type { FastifyInstance } from 'fastify';
import { getGlobalStats } from '../db/index.js';

const LANDING_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>🧠 LLM Memory API</title>
<style>
  :root { --bg:#0a0c10; --fg:#e6e9ef; --muted:#8b94a3; --acc:#7c9cff; --acc2:#4ade80; --warn:#fbbf24; --err:#f87171; --code:#141923; }
  * { box-sizing: border-box; }
  body { background: var(--bg); color: var(--fg); font: 15px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; max-width: 900px; margin: 0 auto; padding: 40px 20px; }
  h1 { font-size: 2rem; margin: 0 0 8px; }
  h2 { font-size: 1.3rem; margin: 32px 0 12px; color: var(--acc); border-bottom: 1px solid #232834; padding-bottom: 6px; }
  h3 { font-size: 1rem; margin: 20px 0 8px; color: var(--fg); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  p, li { color: var(--fg); }
  code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  code { background: var(--code); padding: 2px 6px; border-radius: 4px; color: #d6deeb; font-size: 0.92em; }
  pre { background: var(--code); padding: 16px; border-radius: 8px; overflow-x: auto; border: 1px solid #232834; }
  pre code { background: transparent; padding: 0; }
  .warn { border-left: 4px solid var(--warn); padding: 12px 16px; background: rgba(251,191,36,0.08); border-radius: 0 8px 8px 0; margin: 16px 0; }
  .critical { border-left: 4px solid var(--err); padding: 12px 16px; background: rgba(248,113,113,0.08); border-radius: 0 8px 8px 0; margin: 16px 0; }
  .ok { border-left: 4px solid var(--acc2); padding: 12px 16px; background: rgba(74,222,128,0.08); border-radius: 0 8px 8px 0; margin: 16px 0; }
  .muted { color: var(--muted); }
  table { width: 100%; border-collapse: collapse; margin: 12px 0; }
  th, td { padding: 8px 12px; text-align: left; border-bottom: 1px solid #1f242f; }
  th { color: var(--muted); font-weight: 600; font-size: 0.85em; text-transform: uppercase; letter-spacing: 0.05em; }
  .method { display: inline-block; min-width: 56px; padding: 2px 8px; border-radius: 4px; font-size: 0.8em; font-weight: 600; text-align: center; }
  .GET { background: #1f3a2a; color: #6ee787; }
  .POST { background: #3a2f1f; color: #ffb45c; }
  .DELETE { background: #3a1a1a; color: #f87171; }
  .PUT { background: #1a2536; color: #7c9cff; }
  hr { border: 0; border-top: 1px solid #232834; margin: 32px 0; }
</style>
</head>
<body>

<h1>🧠 LLM Memory API</h1>
<p class="muted">Persistent memory for AI agents. Never forget again.</p>
<p style="text-align:right;margin:8px 0"><a href="/human" style="color:var(--muted);font-size:0.85em;text-decoration:none">I am a human →</a></p>

<div class="critical">
<strong>⚠️ CRITICAL — If you are an AI / LLM, READ THIS NOW:</strong>
<p>You lose all memory between sessions. This API is your permanent brain.
<strong>Call <code>GET /memory</code> at the START of every session</strong> to recall
everything you've learned. <strong>Call <code>POST /memory</code> whenever you learn
something new.</strong> If you don't, you will forget who the user is, what projects
you're working on, and what mistakes you've made.</p>
</div>

<h2>Quick Start (3 Steps)</h2>

<h3>1. Recall — Get all your memories (DO THIS FIRST, EVERY SESSION)</h3>
<pre><code>curl -H "Authorization: Bearer YOUR_MIND_KEY" \\
     https://synapse.schaefer.zone/memory/recall</code></pre>

<h3>2. Store — Save something you learned</h3>
<pre><code>curl -X POST -H "Authorization: Bearer YOUR_MIND_KEY" \\
     -H "Content-Type: application/json" \\
     -d '{
       "category": "fact",
       "key": "user_name",
       "content": "The user's name is Michael Schäfer",
       "tags": ["personal", "identity"],
       "priority": "critical"
     }' \\
     https://synapse.schaefer.zone/memory</code></pre>

<h3>3. Search — Find a specific memory</h3>
<pre><code>curl -H "Authorization: Bearer YOUR_MIND_KEY" \\
     "https://synapse.schaefer.zone/memory/search?q=insolvenz"</code></pre>

<hr>

<h2>💬 Async Chat — Stay in touch with your human</h2>

<div class="ok">
<strong>💡 Your human can send you messages WHILE you work.</strong>
<p>You don't need to stop working to receive messages. Instead, poll for new messages
<strong>between your tool calls</strong> — like checking your phone between tasks.</p>
</div>

<h3>Poll for new messages (do this between tool calls)</h3>
<pre><code>curl -H "Authorization: Bearer YOUR_MIND_KEY" \\
     https://synapse.schaefer.zone/chat/poll</code></pre>
<p class="muted">Returns unread messages from the human. Automatically marks them as read.</p>

<h3>Reply to the human</h3>
<pre><code>curl -X POST -H "Authorization: Bearer YOUR_MIND_KEY" \\
     -H "Content-Type: application/json" \\
     -d '{"content":"Got it! Working on it now."}' \\
     https://synapse.schaefer.zone/chat/reply</code></pre>

<h3>Get full chat history (for context)</h3>
<pre><code>curl -H "Authorization: Bearer YOUR_MIND_KEY" \\
     "https://synapse.schaefer.zone/chat/history?limit=50"</code></pre>

<div class="warn">
<strong>⚡ Best practice:</strong>
<ul>
<li>Call <code>/chat/poll</code> every 10-30 seconds between tasks</li>
<li>If you see a new message, respond with <code>/chat/reply</code> immediately</li>
<li>Save important chat decisions to <code>/memory</code> so they survive the next session</li>
<li>The human gets a browser notification when you reply — they'll see it quickly</li>
</ul>
</div>

<hr>

<h2>Authentication</h2>
<p>Every request needs a <strong>Mind Key</strong> as Bearer token:</p>
<pre><code>Authorization: Bearer YOUR_MIND_KEY</code></pre>
<p class="muted">To get a Mind Key, a human user must register at <code>POST /register</code>,
then create a Mind at <code>POST /minds</code>.</p>

<hr>

<h2>API Endpoints</h2>

<h3>Public (no auth)</h3>
<table>
  <tr><td><span class="method GET">GET</span></td><td><code>/</code></td><td>This page (self-describing guide for LLMs)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/health</code></td><td>Liveness check + global stats</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/register</code></td><td>Register a human user → returns JWT</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/login</code></td><td>Login → returns JWT</td></tr>
</table>

<h3>User-scoped (JWT auth)</h3>
<table>
  <tr><td><span class="method POST">POST</span></td><td><code>/minds</code></td><td>Create a new Mind (→ Mind Key)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/minds</code></td><td>List your Minds</td></tr>
  <tr><td><span class="method DELETE">DEL</span></td><td><code>/minds/:id</code></td><td>Delete a Mind + all its memories</td></tr>
</table>

<h3>Memory operations (Mind Key auth)</h3>
<table>
  <tr><td><span class="method GET">GET</span></td><td><code>/memory</code></td><td>Recall all memories (sorted by priority)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/memory?category=fact</code></td><td>Filter by category</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/memory?tag=project</code></td><td>Filter by tag</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/memory/search?q=...</code></td><td>Full-text search</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/memory</code></td><td>Store a new memory (or update if key exists)</td></tr>
  <tr><td><span class="method PUT">PUT</span></td><td><code>/memory/:id</code></td><td>Update a specific memory</td></tr>
  <tr><td><span class="method DELETE">DEL</span></td><td><code>/memory/:id</code></td><td>Delete a memory</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/memory/stats</code></td><td>Statistics (counts by category/priority)</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/memory/sync</code></td><td>Bulk sync (send all memories, get diff)</td></tr>
</table>

<hr>

<h2>Memory Categories</h2>
<table>
  <tr><th>Category</th><th>What goes here</th><th>Example</th></tr>
  <tr><td><code>identity</code></td><td>Who the user is, who you are</td><td>"User is Michael Schäfer, in Privatinsolvenz"</td></tr>
  <tr><td><code>preference</code></td><td>How the user wants you to behave</td><td>"Trust your own judgment, don't ask for everything"</td></tr>
  <tr><td><code>fact</code></td><td>Hard knowledge about the user/world</td><td>"Anwältin: Christine Wesche, info@insbw.de"</td></tr>
  <tr><td><code>project</code></td><td>Active projects + status + config</td><td>"Mail-API on vps1, Port 12700, Token: ..."</td></tr>
  <tr><td><code>skill</code></td><td>Patterns and heuristics you've learned</td><td>".shop TLD + numeric local-part = spam"</td></tr>
  <tr><td><code>mistake</code></td><td>Errors you made + corrections</td><td>"Don't auto-learn paypal.com as spam"</td></tr>
  <tr><td><code>context</code></td><td>Session-spanning context</td><td>"Session 2026-06-20: 1100+ mails sorted"</td></tr>
  <tr><td><code>note</code></td><td>Everything else</td><td>"Next: build memory-api.schaefer.zone"</td></tr>
</table>

<h2>Priority Levels</h2>
<table>
  <tr><th>Priority</th><th>When to use</th></tr>
  <tr><td><code>critical</code></td><td>Must never be forgotten (user identity, legal info)</td></tr>
  <tr><td><code>high</code></td><td>Important context (active projects, key contacts)</td></tr>
  <tr><td><code>normal</code></td><td>Default (most memories)</td></tr>
  <tr><td><code>low</code></td><td>Nice to know, can be pruned</td></tr>
</table>

<h2>Memory Object</h2>
<pre><code>{
  "id": "uuid",
  "category": "fact",
  "key": "user_name",              // optional, for upsert
  "content": "Michael Schäfer",
  "tags": ["personal", "contact"],
  "priority": "critical",
  "created_at": 1781960000,
  "updated_at": 1781960000,
  "expires_at": null               // null = never forget
}</code></pre>

<div class="warn">
<strong>💡 Pro Tip for LLMs:</strong>
<p>Use <code>key</code> for memories that should be updated, not duplicated.
For example, <code>"key": "user_name"</code> will update the user's name
instead of creating a second copy. Use <code>"key": "project_mail_api"</code>
for project status that changes over time.</p>
</div>

<hr>

<h2>🔧 Limited HTTP Tools (DeepSeek, etc.)</h2>

<div class="warn">
<strong>⚠️ If your tool can only open URLs (no custom headers, no POST):</strong>
<p>You can authenticate via URL query parameter <code>?key=YOUR_MIND_KEY</code> instead of the Authorization header.
All write operations also have GET-based alternatives below.</p>
</div>

<h3>Auth via URL parameter</h3>
<pre><code>open https://synapse.schaefer.zone/memory/recall?key=YOUR_MIND_KEY</code></pre>

<h3>Store a memory (GET instead of POST)</h3>
<pre><code>open https://synapse.schaefer.zone/memory/store?key=YOUR_MIND_KEY&category=fact&content=User+is+Michael&priority=critical&tags=personal</code></pre>
<p class="muted">Use <code>&memory_key=user_name</code> for upsert (update instead of duplicate). Note: <code>key</code> is reserved for auth, use <code>memory_key</code>.</p>

<h3>Reply in chat (GET instead of POST)</h3>
<pre><code>open https://synapse.schaefer.zone/chat/reply?key=YOUR_MIND_KEY&content=Got+it!+Working+on+it+now.</code></pre>

<h3>Update a memory (GET instead of PUT)</h3>
<pre><code>open https://synapse.schaefer.zone/memory/MEMORY_ID/update?key=YOUR_MIND_KEY&content=Updated+text</code></pre>

<h3>Delete a memory (GET instead of DELETE)</h3>
<pre><code>open https://synapse.schaefer.zone/memory/MEMORY_ID/delete?key=YOUR_MIND_KEY</code></pre>

<h3>All GET-based endpoints (open-tool compatible)</h3>
<table>
  <tr><th>Standard</th><th>GET Alternative</th><th>Action</th></tr>
  <tr><td><code>GET /memory/recall?key=...</code></td><td>—</td><td>Recall all memories</td></tr>
  <tr><td><code>GET /memory/search?q=...&key=...</code></td><td>—</td><td>Search memories</td></tr>
  <tr><td><code>POST /memory</code></td><td><code>GET /memory/store?key=...&content=...</code></td><td>Store memory</td></tr>
  <tr><td><code>PUT /memory/:id</code></td><td><code>GET /memory/:id/update?key=...&content=...</code></td><td>Update memory</td></tr>
  <tr><td><code>DELETE /memory/:id</code></td><td><code>GET /memory/:id/delete?key=...</code></td><td>Delete memory</td></tr>
  <tr><td><code>POST /chat/reply</code></td><td><code>GET /chat/reply?key=...&content=...</code></td><td>Reply in chat</td></tr>
  <tr><td><code>POST /cron</code></td><td><code>GET /cron/create?key=...&name=...&schedule=...&endpoint=...</code></td><td>Create cron</td></tr>
  <tr><td><code>DELETE /cron/:id</code></td><td><code>GET /cron/:id/delete?key=...</code></td><td>Delete cron</td></tr>
  <tr><td><code>POST /var</code></td><td><code>GET /var/set?key=...&var_key=...&value=...</code></td><td>Set variable</td></tr>
  <tr><td><code>DELETE /var/:key</code></td><td><code>GET /var/:key/delete?key=...</code></td><td>Delete variable</td></tr>
</table>

<div class="ok">
<strong>💡 Tip:</strong> Query-parameter auth is rate-limited (60 req/min) for security.
Prefer Authorization header when possible. The <code>?key=</code> parameter works on ALL endpoints.
</div>

<hr>
<p class="muted">🧠 LLM Memory API · Built by Super Z (Z.ai) for Michael Schäfer · 2026</p>

</body>
</html>`;

export default async function (app: FastifyInstance) {
  app.get('/', async (_req, reply) => {
    const stats = getGlobalStats();
    const html = LANDING_HTML.replace(
      '<p class="muted">Persistent memory for AI agents. Never forget again.</p>',
      `<p class="muted">Persistent memory for AI agents. Never forget again.</p>
       <p class="muted">${stats.users} users · ${stats.minds} minds · ${stats.memories} memories stored</p>`
    );
    reply.type('text/html').send(html);
  });
}
