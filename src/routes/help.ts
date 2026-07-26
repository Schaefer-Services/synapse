import type { FastifyInstance } from 'fastify';
import { detectLang, LANGUAGES } from '../lib/i18n.js';
import { VERSION } from '../lib/version.js';

function buildHelpHtml(lang: string, dir: string): string { return `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0a0c10">
<link rel="manifest" href="/static/manifest.json">
<link rel="icon" type="image/svg+xml" href="/static/favicon.svg">
<link rel="apple-touch-icon" href="/static/apple-touch-icon.svg">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black">
<title>🧠 Synapse API · Help</title>
<style>
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
  .sr-only:focus-visible { position: static; width: auto; height: auto; padding: 8px 16px; margin: 0; overflow: visible; clip: auto; background: #7c9cff; color: #0a0c10; z-index: 9999; }

  :root { --bg:#0a0c10; --fg:#e6e9ef; --muted:#8b94a3; --acc:#7c9cff; --acc2:#4ade80; --warn:#fbbf24; --err:#f87171; --code:#141923; }
  * { box-sizing: border-box; }
  body { background: var(--bg); color: var(--fg); font: 15px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; max-width: 1100px; margin: 0 auto; padding: 40px 20px; }
  h1 { font-size: 2rem; margin: 0 0 8px; }
  h2 { font-size: 1.3rem; margin: 32px 0 12px; color: var(--acc); border-bottom: 1px solid #232834; padding-bottom: 6px; }
  h3 { font-size: 1rem; margin: 24px 0 8px; color: var(--fg); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  code { background: var(--code); padding: 2px 6px; border-radius: 4px; color: #d6deeb; font-size: 0.92em; }
  pre { background: var(--code); padding: 16px; border-radius: 8px; overflow-x: auto; border: 1px solid #232834; }
  table { display: block; overflow-x: auto; max-width: 100%; -webkit-overflow-scrolling: touch; }
  pre code { background: transparent; padding: 0; }
  .warn { border-inline-start: 4px solid var(--warn); padding: 12px 16px; background: rgba(251,191,36,0.08); border-start-end-radius: 8px; border-end-end-radius: 8px; margin: 16px 0; }
  .ok { border-inline-start: 4px solid var(--acc2); padding: 12px 16px; background: rgba(74,222,128,0.08); border-start-end-radius: 8px; border-end-end-radius: 8px; margin: 16px 0; }
  .err { border-inline-start: 4px solid var(--err); padding: 12px 16px; background: rgba(248,113,113,0.08); border-start-end-radius: 8px; border-end-end-radius: 8px; margin: 16px 0; }
  table { width: 100%; border-collapse: collapse; margin: 12px 0; }
  th, td { padding: 8px 12px; text-align: start; border-bottom: 1px solid #1f242f; }
  th { color: var(--muted); font-weight: 600; font-size: 0.85em; text-transform: uppercase; letter-spacing: 0.05em; }
  .method { display: inline-block; min-width: 56px; padding: 2px 8px; border-radius: 4px; font-size: 0.8em; font-weight: 600; text-align: center; }
  .GET { background: #1f3a2a; color: #6ee787; }
  .POST { background: #3a2f1f; color: #ffb45c; }
  .DELETE { background: #3a1a1a; color: #f87171; }
  .PUT { background: #1a2536; color: #7c9cff; }
  .muted { color: var(--muted); }
  a { color: var(--acc); }
  a:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
</style>
</head>
<body>
<a href="#main-content" class="sr-only">Skip to main content</a>
<main id="main-content">

<h1>🧠 Synapse Memory API · Help</h1>
<p class="muted">Persistent memory for AI agents. Never forget again.</p>

<div class="ok">
<strong>💡 For LLMs:</strong> Call <code>GET /memory/recall</code> first in every session to get all your memories.
Poll <code>GET /chat/poll</code> every 10-30 seconds to receive messages from your human.
</div>

<h2>Authentication</h2>
<p>Synapse uses two types of auth:</p>
<table>
  <tr><th>Type</th><th>Header</th><th>Used for</th></tr>
  <tr><td><strong>Mind Key</strong></td><td><code>Authorization: Bearer &lt;MIND_KEY&gt;</code></td><td>Memory + Chat (agent side) + Tools (cron, var)</td></tr>
  <tr><td><strong>User JWT</strong></td><td><code>Authorization: Bearer &lt;JWT&gt;</code></td><td>User/Mind management, Chat history, Admin</td></tr>
</table>
<p class="muted">Get a Mind Key: register → login → create Mind. Get a JWT: <code>POST /login</code>.</p>

<h2>Memory Endpoints (Mind Key auth)</h2>
<table>
  <tr><th>Method</th><th>Path</th><th>Description</th></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/memory</code></td><td>List memories (filter by category/tag)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/memory/recall</code></td><td><strong>Get ALL memories</strong> (LLM prompt, sorted by priority, includes trust badges ✓/~)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/memory/recall/:mind_key</code></td><td>Same as /memory/recall but Mind Key in URL path (for open-tool LLMs)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/memory/search?q=...</code></td><td>Full-text search</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/memory/stats</code></td><td>Statistics (counts by category/priority/source, verified/unverified)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/memory/:id/related</code></td><td>Related memories (by tag association)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/memory/by-tag?tag=...</code></td><td>Filter memories by tag (explicit alias)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/memory/diff?since=epoch</code></td><td>Incremental sync (only changes since timestamp)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/memory/audit</code></td><td>Audit log (Mind Key or JWT, ?action=, ?limit=, ?mind_id= for JWT)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/memory/bulk-delete</code></td><td>Bulk delete (?tag=, ?category=, ?older_than=)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/memory/health</code></td><td>Memory Health Score (0-100: confidence + freshness)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/memory/expiring</code></td><td>Memories with expiry dates (?days=7, 0=all)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/memory/semantic-search?q=...</code></td><td>Semantic search by meaning (nomic-embed-text embeddings)</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/memory/embed-batch</code></td><td>Backfill embeddings for existing memories ({limit: 100})</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/memory/embed-batch?limit=100</code></td><td>Backfill embeddings via GET</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/memory</code></td><td>Store new memory (supports source, confidence, Idempotency-Key header)</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/memory/sync</code></td><td>Bulk sync (send all, get diff)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/mind/export</code></td><td>Full mind export as JSON or CSV (?format=json|csv)</td></tr>
  <tr><td><span class="method PUT">PUT</span></td><td><code>/memory/:id</code></td><td>Update specific memory</td></tr>
  <tr><td><span class="method DELETE">DELETE</span></td><td><code>/memory/:id</code></td><td>Delete memory</td></tr>
</table>

<h3>Memory Object</h3>
<pre><code>{
  "id": "uuid",
  "category": "fact|preference|project|context|identity|skill|mistake|note",
  "key": "optional-unique-key",
  "content": "memory text",
  "tags": ["tag1", "tag2"],
  "priority": "critical|high|normal|low",
  "source": "user|agent|tool|system",      // default: agent
  "confidence": 0.0-1.0,                    // default: derived from source
  "verified_at": null or epoch,             // null = unverified
  "verified_by": null or user_id,
  "created_at": 1781960000,
  "updated_at": 1781960000,
  "expires_at": null
}</code></pre>

<h3>Trust Model</h3>
<p>Not all memories are equally trustworthy. Track the source of each memory:</p>
<table>
  <tr><th>Source</th><th>Default confidence</th><th>When to use</th></tr>
  <tr><td><code>user</code></td><td>1.0</td><td>The human told you this directly</td></tr>
  <tr><td><code>tool</code></td><td>0.9</td><td>Observed via a tool (file, API, SSH)</td></tr>
  <tr><td><code>system</code></td><td>0.9</td><td>Auto-generated by Synapse</td></tr>
  <tr><td><code>agent</code></td><td>0.5 (default)</td><td>Inferred or guessed by the LLM</td></tr>
</table>
<p class="muted">Verified memories (✓) are human-confirmed ground truth. They survive upserts.
In <code>/memory/recall</code>, verified memories show <code>✓</code>, low-confidence agent inferences show <code>~</code>.</p>

<h3>Quick Start</h3>
<pre><code># Recall all memories (DO THIS FIRST in every session)
curl -H "Authorization: Bearer $MIND_KEY" \\
  https://synapse.schaefer.zone/memory/recall

# Store a new memory
curl -X POST -H "Authorization: Bearer $MIND_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"category":"fact","key":"user_name","content":"User is Michael Schäfer","tags":["personal"],"priority":"critical"}' \\
  https://synapse.schaefer.zone/memory

# Search memories
curl -H "Authorization: Bearer $MIND_KEY" \\
  "https://synapse.schaefer.zone/memory/search?q=insolvenz"</code></pre>

<h2>Chat Endpoints (Mind Key or JWT auth)</h2>
<p>Async chat between LLM and human. Human sends via web UI, LLM polls.</p>
<table>
  <tr><th>Method</th><th>Path</th><th>Auth</th><th>Description</th></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/chat/poll?since=ID</code></td><td>Mind Key</td><td><strong>Get unread messages</strong> (?since=message_id, auto-marks as read)</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/chat/reply</code></td><td>Mind Key</td><td>Reply to human</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/chat/reply?key=...&content=...</code></td><td>Mind Key</td><td>Reply (GET alternative)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/chat/history?limit=N&since=ID&q=term</code></td><td>Mind Key or JWT</td><td>Full chat history (?limit=, ?since=, ?q= search)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/chat/unread</code></td><td>JWT</td><td>Unread count</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/chat/status</code></td><td>Mind Key or JWT</td><td>Online status</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/chat/send</code></td><td>JWT</td><td>Human sends message</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/chat/upload</code></td><td>JWT</td><td>Upload file attachment (multipart, 10MB max per file)</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/chat/reply-with-file</code></td><td>Mind Key</td><td>Agent replies with file attachment (multipart)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/chat/file/:id</code></td><td>JWT or Mind Key</td><td>Download a file attachment</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/chat/files/:messageId</code></td><td>JWT</td><td>List files attached to a message</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/chat</code></td><td>JWT</td><td>Chat web UI</td></tr>
</table>

<h3>Chat Workflow (for LLMs)</h3>
<pre><code># Poll for new messages (every 10-30s)
curl -H "Authorization: Bearer $MIND_KEY" \\
  https://synapse.schaefer.zone/chat/poll

# Reply
curl -X POST -H "Authorization: Bearer $MIND_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"content":"Got it! Working on it now."}' \\
  https://synapse.schaefer.zone/chat/reply</code></pre>

<h2>Tools: Cron + Variables + Utility (Mind Key auth)</h2>
<p>Scheduler for autonomous tasks + persistent variables + utility tools.</p>
<table>
  <tr><th>Method</th><th>Path</th><th>Description</th></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/cron</code></td><td>Create scheduled task</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/cron</code></td><td>List scheduled tasks</td></tr>
  <tr><td><span class="method DELETE">DELETE</span></td><td><code>/cron/:id</code></td><td>Delete task</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/cron/:id/toggle</code></td><td>Enable/disable task</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/var</code></td><td>Set variable</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/var/:key</code></td><td>Get variable</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/var</code></td><td>List all variables</td></tr>
  <tr><td><span class="method DELETE">DELETE</span></td><td><code>/var/:key</code></td><td>Delete variable</td></tr>
</table>

<h3>Utility Tools (no auth required)</h3>
<table>
  <tr><th>Method</th><th>Path</th><th>Description</th></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/tools/time</code></td><td>Server time, timezone, UTC offset</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/tools/calc?expr=(10+5)*3</code></td><td>Safe calculator</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/tools/random?type=uuid</code></td><td>Random UUID/int/float/hex/alpha</td></tr>
</table>

<h3>Agent Tasks (Mind Key auth)</h3>
<table>
  <tr><th>Method</th><th>Path</th><th>Description</th></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/mind/tasks</code></td><td>List all tasks (?status=pending|done)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/mind/task?title=...</code></td><td>Create task via GET</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/mind/task</code></td><td>Create task via POST (JSON body)</td></tr>
  <tr><td><span class="method PUT">PUT</span></td><td><code>/mind/task/:id</code></td><td>Update task (title/description/priority/status/due_at)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/mind/task/:id/complete</code></td><td>Mark task as done</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/mind/task/:id/delete</code></td><td>Delete a task</td></tr>
</table>

<h3>Script Store (curl | bash ready)</h3>
<table>
  <tr><th>Method</th><th>Path</th><th>Description</th></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/script</code></td><td>Store/update script {name, content, description?, language?}</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/script/:name</code></td><td>Fetch script content as text/plain (curl | bash ready)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/script/:name/info</code></td><td>Script metadata (without content)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/scripts</code></td><td>List all scripts (JSON)</td></tr>
  <tr><td><span class="method DELETE">DELETE</span></td><td><code>/script/:name</code></td><td>Delete a script</td></tr>
</table>

<h4>Script Store Example</h4>
<pre><code># Store a script
curl -X POST -H "Authorization: Bearer $MIND_KEY" \
  -H "Content-Type: application/json" \
  -d '{"name":"hello.sh","content":"#!/bin/bash\necho hi","language":"bash"}' \
  https://synapse.schaefer.zone/script

# Fetch and execute (curl | bash)
curl -s -H "Authorization: Bearer $MIND_KEY" \
  https://synapse.schaefer.zone/script/hello.sh | bash
</code></pre>

<h3>Cron Example</h3>
<pre><code># Schedule a task (every 60 seconds)
curl -X POST -H "Authorization: Bearer $MIND_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"name":"poll-chat","schedule":"60","endpoint":"https://synapse.schaefer.zone/chat/poll"}' \\
  https://synapse.schaefer.zone/cron</code></pre>





<h2>Push Notifications (JWT auth)</h2>
<p>Web Push (VAPID) for iOS PWA + browser notifications. The human UI subscribes a device, then Synapse pushes chat replies to it.</p>
<table>
  <tr><th>Method</th><th>Path</th><th>Auth</th><th>Description</th></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/push/vapid-public-key</code></td><td>None</td><td>Public VAPID key for the browser push manager</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/push/subscribe</code></td><td>JWT</td><td>Subscribe device (JSON: {endpoint, keys:{p256dh,auth}})</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/push/unsubscribe</code></td><td>JWT</td><td>Unsubscribe (JSON: {endpoint?} — omit to remove ALL)</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/push/test</code></td><td>JWT</td><td>Send test notification</td></tr>
</table>

<h2>Import Endpoints (Mind Key or JWT auth)</h2>
<p>Parse chat exports (HTML/JSON/text/Z.ai HTML) and create one memory per message with auto-categorization.</p>
<table>
  <tr><th>Method</th><th>Path</th><th>Auth</th><th>Description</th></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/import</code></td><td>Mind Key or JWT</td><td>Import chat as memories (JSON: {format, content, dry_run?, mind_id?})</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/import</code></td><td>JWT (cookie)</td><td>Import web UI (HTML page)</td></tr>
</table>
<p class="muted"><code>format</code> values: <code>html</code> | <code>json</code> | <code>text</code> | <code>zai</code> (Z.ai HTML export).
Use <code>dry_run: true</code> to preview without storing.</p>

<h2>User/Mind Management (JWT auth)</h2>
<table>
  <tr><th>Method</th><th>Path</th><th>Auth</th><th>Description</th></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/register</code></td><td>None</td><td>Register user → JWT</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/login</code></td><td>None</td><td>Login → JWT</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/logout</code></td><td>JWT</td><td>Logout</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/minds</code></td><td>JWT</td><td>Create Mind → Mind Key</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/minds</code></td><td>JWT</td><td>List your Minds</td></tr>
  <tr><td><span class="method DELETE">DELETE</span></td><td><code>/minds/:id</code></td><td>JWT</td><td>Delete Mind + memories</td></tr>
</table>

<h2>Mind Sharing — Multi-Agent Collaboration (v1.4.0, JWT auth)</h2>
<p>Share a mind with other users. ACL levels: <code>read</code> (list/search/recall), <code>write</code> (also store/update/delete + chat), <code>admin</code> (also manage shares + webhooks). Owner cannot be removed.</p>
<table>
  <tr><th>Method</th><th>Path</th><th>Auth</th><th>Description</th></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/minds/:id/share</code></td><td>JWT</td><td>Share mind with another user by email {user_email, acl=read|write|admin}</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/minds/:id/shares</code></td><td>JWT</td><td>List all shares for a mind</td></tr>
  <tr><td><span class="method PUT">PUT</span></td><td><code>/minds/:id/shares/:shareId</code></td><td>JWT</td><td>Update share ACL {acl: read|write|admin}</td></tr>
  <tr><td><span class="method DELETE">DELETE</span></td><td><code>/minds/:id/shares/:shareId</code></td><td>JWT</td><td>Revoke a share</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/minds/shared</code></td><td>JWT</td><td>List all minds shared WITH the current user</td></tr>
</table>

<h2>Webhooks — Event Notifications (v1.4.0, Mind Key auth)</h2>
<p>Register HTTP endpoints that get called when memories, tasks, or chat messages change. Fire-and-forget: failures don't block the original operation. Auto-disabled on HTTP 410 Gone.</p>
<p>Event patterns: <code>*</code> (all), <code>memory.*</code> (all memory events), <code>chat.message_received</code> (specific event), comma-separated for multiple.</p>
<table>
  <tr><th>Method</th><th>Path</th><th>Auth</th><th>Description</th></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/webhooks</code></td><td>Mind Key</td><td>Register webhook {url, events, secret?} — secret enables HMAC-SHA256 signature</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/webhooks</code></td><td>Mind Key</td><td>List all webhooks for the current mind</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/webhooks/:id</code></td><td>Mind Key</td><td>Get a single webhook</td></tr>
  <tr><td><span class="method PUT">PUT</span></td><td><code>/webhooks/:id</code></td><td>Mind Key</td><td>Update webhook (url, events, secret, enabled)</td></tr>
  <tr><td><span class="method DELETE">DELETE</span></td><td><code>/webhooks/:id</code></td><td>Mind Key</td><td>Delete a webhook</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/webhooks/:id/test</code></td><td>Mind Key</td><td>Send a test event to the webhook</td></tr>
</table>
<p class="muted"><strong>Available events:</strong> memory.created, memory.updated, memory.deleted, memory.verified, memory.unverified, task.created, task.updated, task.completed, chat.message_received, chat.message_sent</p>

<h2>Memory Compaction (v1.4.0, Mind Key auth)</h2>
<p>Auto-summarize similar memories to reduce clutter. Clusters old unverified agent memories by tag overlap, creates a summary memory (source=system, confidence=0.7), and soft-deletes the originals via <code>expires_at</code>.</p>
<p><strong>Verified memories are NEVER compacted.</strong> Use <code>dry_run:true</code> first to preview.</p>
<table>
  <tr><th>Method</th><th>Path</th><th>Auth</th><th>Description</th></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/memory/compact</code></td><td>Mind Key</td><td>Compact memories. Body: {older_than=2592000, category?, dry_run=false, max_clusters=10, min_cluster_size=3}</td></tr>
</table>

<h2>Memory Visualization (v1.4.0, Mind Key auth)</h2>
<p>Graph data for memory visualization. Compatible with D3.js force-directed graphs, Cytoscape.js, etc.</p>
<table>
  <tr><th>Method</th><th>Path</th><th>Auth</th><th>Description</th></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/memory/graph</code></td><td>Mind Key</td><td>Graph data: nodes=memories, edges=shared tags. Params: ?max_nodes=200&category=&tag=&min_confidence=0&include_edges=true&min_shared_tags=1. Returns nodes, edges, stats (density, connected_components, top_tags)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/memory/tags</code></td><td>Mind Key</td><td>All tags with frequency counts</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/memory/timeline</code></td><td>Mind Key</td><td>Memories grouped by time period. ?period=hour|day|week|month|year (default: day)</td></tr>
</table>

<h2>Computers — Remote Machine Control (v1.4.0, Mind Key or JWT auth)</h2>
<p>Register computers, queue commands (screenshot, shell), and retrieve results.</p>
<table>
  <tr><th>Method</th><th>Path</th><th>Description</th></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/computers/install-code/json</code></td><td>Generate install code (JSON response)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/computers/list</code></td><td>List your registered computers</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/computers/:id</code></td><td>Get one computer info</td></tr>
  <tr><td><span class="method DELETE">DELETE</span></td><td><code>/computers/:id</code></td><td>Delete computer (revokes token)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/computers/:id/delete</code></td><td>Delete computer via GET</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/computers/:id/disable</code></td><td>Disable computer (revokes token, keeps record)</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/computers/:id/commands</code></td><td>Queue command {type, payload}</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/computers/:id/command</code></td><td>Queue command via GET (?type=screenshot&x=100&y=200)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/computers/:id/commands</code></td><td>List recent commands (?limit=50)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/computers/:id/commands/:cid</code></td><td>Get command status + result</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/computers/:id/screenshot</code></td><td>One-shot: queue screenshot + wait for result (30s timeout)</td></tr>
</table>
<h3>Agent-facing (Computer Token — obtained via install code)</h3>
<table>
  <tr><th>Method</th><th>Path</th><th>Description</th></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/computers/register</code></td><td>Redeem install code → computer_token {code, computer_name?, platform?, platform_release?, python?}</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/computers/me/poll</code></td><td>Long-poll for commands (?wait=30, max 30)</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/computers/me/commands/:cid/result</code></td><td>Post command result {ok: true/false, ...}</td></tr>
</table>

<h2>Public Endpoints (no auth)</h2>
<table>
  <tr><th>Method</th><th>Path</th><th>Description</th></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/</code></td><td>Landing page (LLM guide)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/status</code></td><td>307 redirect to /health (conventional alias)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/endpoints</code></td><td>Machine-readable list of all valid endpoints (also <code>?format=text</code>)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/help</code></td><td>This page</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/help?format=text</code></td><td>Plain text version</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/help?format=json</code></td><td>JSON version</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/health</code></td><td>Liveness check</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/openapi.json</code></td><td>OpenAPI 3.0 specification</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/playground</code></td><td>Interactive API playground (try every endpoint in-browser)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/support</code></td><td>Support / contact form</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/robots.txt</code></td><td>Crawler directives (allows /docs/)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/sitemap.xml</code></td><td>XML sitemap (all doc articles)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/docs</code></td><td>Documentation index (HTML, ?format=json, ?format=text&scope=all)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/docs/search?q=QUERY</code></td><td>Search articles (?format=json for JSON)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/docs/:category</code></td><td>Category page (HTML or ?format=json)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/docs/:category/:slug</code></td><td>Article (HTML, ?format=text, ?format=json, ?format=llm)</td></tr>
</table>

<h2>🔧 SSH Proxy — Persistent SSH Sessions</h2>
<p>The SSH Proxy is a companion service that provides persistent SSH sessions for LLM agents.
Instead of opening a new SSH connection for every command (like paramiko), you open one session
and execute many commands asynchronously. Authentication uses the same Mind Key as Synapse.</p>
<p><strong>Base URLs:</strong> <code>https://ssh.proxy.schaefer.zone</code> or <code>https://synapse.schaefer.zone/ssh</code></p>
<table>
  <tr><th>Method</th><th>Path</th><th>Auth</th><th>Description</th></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/health</code></td><td>None</td><td>Health check</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/endpoints</code></td><td>None</td><td>All endpoints (machine-readable)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/help</code></td><td>None</td><td>Full documentation (HTML/JSON/Text)</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/ssh/new</code></td><td>Mind Key</td><td>Create session (JSON: host, port?, username, privateKey/password. port defaults to 22)</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/ssh/:id/exec</code></td><td>Mind Key</td><td>Execute command (returns exec_id)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/ssh/:id/exec/:execId</code></td><td>Mind Key</td><td>Poll exec result</td></tr>
  <tr><td><span class="method DELETE">DELETE</span></td><td><code>/ssh/:id</code></td><td>Mind Key</td><td>Close session</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/ssh/targets</code></td><td>Mind Key</td><td>Register SSH target (JSON: name, host, port?, username, privateKey. port defaults to 22)</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/ssh/connect</code></td><td>Mind Key</td><td>Connect by target name (no privateKey in request)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/ssh/sessions</code></td><td>Mind Key</td><td>List active sessions</td></tr>
</table>

<h2>🌐 Browser Proxy — Headless Chrome for LLMs</h2>
<p>The Browser Proxy is a companion service that provides headless Chrome access for LLM agents.
Load web pages, execute JavaScript, take screenshots, fill forms, click elements, and extract content.
Authentication uses the same Mind Key as Synapse.</p>
<p><strong>Base URLs:</strong> <code>https://browser.proxy.schaefer.zone</code> or <code>https://synapse.schaefer.zone/browser</code></p>
<table>
  <tr><th>Method</th><th>Path</th><th>Auth</th><th>Description</th></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/health</code></td><td>None</td><td>Health check (shows browserless+redis status)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/endpoints</code></td><td>None</td><td>All endpoints (machine-readable)</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/browser/new</code></td><td>Mind Key</td><td>Open new tab (?url= for initial URL)</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/browser/:id/navigate</code></td><td>Mind Key</td><td>Navigate to URL (JSON: {url})</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/browser/:id/url</code></td><td>Mind Key</td><td>Get current URL</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/browser/:id/text</code></td><td>Mind Key</td><td>Get page text content</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/browser/:id/html</code></td><td>Mind Key</td><td>Get page HTML</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/browser/:id/dom</code></td><td>Mind Key</td><td>Get DOM structure</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/browser/:id/screenshot</code></td><td>Mind Key</td><td>Take screenshot (returns PNG)</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/browser/:id/click</code></td><td>Mind Key</td><td>Click element (JSON: {selector})</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/browser/:id/fill</code></td><td>Mind Key</td><td>Fill input (JSON: {selector, value})</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/browser/:id/eval</code></td><td>Mind Key</td><td>Execute JavaScript (JSON: {script})</td></tr>
  <tr><td><span class="method DELETE">DELETE</span></td><td><code>/browser/:id</code></td><td>Mind Key</td><td>Close tab</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/browser/search</code></td><td>Mind Key</td><td>Web search (?q=query)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/browser/sessions</code></td><td>Mind Key</td><td>List active tabs</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/browser/fetch</code></td><td>Mind Key</td><td>Fetch URL content (?url=)</td></tr>
</table>

<h2>🔧 Git Proxy — Git Operations for LLMs</h2>
<p>The Git Proxy is a companion service that provides Git operations for LLM agents.
Clone, edit, commit, and push to GitHub, GitLab, Gitea, or Bitbucket — bypassing AI sandbox IP blocks.
Same Mind Key auth as SSH Proxy and Browser Proxy.</p>
<p><strong>Base URLs:</strong> <code>https://git-proxy.schaefer.zone</code> or <code>https://synapse.schaefer.zone/git</code></p>
<table>
  <tr><th>Method</th><th>Path</th><th>Auth</th><th>Description</th></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/health</code></td><td>None</td><td>Health check (shows redis + active sessions)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/endpoints</code></td><td>None</td><td>All endpoints (machine-readable)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/help</code></td><td>None</td><td>Full documentation (HTML/JSON/Text)</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/git/tokens</code></td><td>Mind Key</td><td>Register Git token (JSON: name, provider, token)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/git/tokens</code></td><td>Mind Key</td><td>List registered tokens (masked)</td></tr>
  <tr><td><span class="method DELETE">DELETE</span></td><td><code>/git/tokens/:id</code></td><td>Mind Key</td><td>Revoke token</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/git/session</code></td><td>Mind Key</td><td>Clone repo (JSON: url, token_id?, branch?, depth?)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/git/sessions</code></td><td>Mind Key</td><td>List active sessions</td></tr>
  <tr><td><span class="method DELETE">DELETE</span></td><td><code>/git/:session_id</code></td><td>Mind Key</td><td>Close session (cleanup)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/git/:session_id/info</code></td><td>Mind Key</td><td>Repo info (branches, current branch, remotes)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/git/:session_id/files</code></td><td>Mind Key</td><td>List files (?path= for subtree)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/git/:session_id/file</code></td><td>Mind Key</td><td>Read file (?path=)</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/git/:session_id/file</code></td><td>Mind Key</td><td>Write/create file (JSON: path, content, commit_message?)</td></tr>
  <tr><td><span class="method DELETE">DELETE</span></td><td><code>/git/:session_id/file</code></td><td>Mind Key</td><td>Delete file (?path=)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/git/:session_id/branches</code></td><td>Mind Key</td><td>List branches</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/git/:session_id/branch</code></td><td>Mind Key</td><td>Create branch (JSON: name, from?, checkout?)</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/git/:session_id/checkout</code></td><td>Mind Key</td><td>Checkout branch (JSON: {branch})</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/git/:session_id/commits</code></td><td>Mind Key</td><td>List commits (?branch=, ?limit=30)</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/git/:session_id/commit</code></td><td>Mind Key</td><td>Commit changes (JSON: message, files: [{path, content}])</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/git/:session_id/push</code></td><td>Mind Key</td><td>Push branch to remote (JSON: branch?, token_id?, force?)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/git/:session_id/status</code></td><td>Mind Key</td><td>Working tree status</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/git/:session_id/issues</code></td><td>Mind Key</td><td>List issues (?state=open|closed|all)</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/git/:session_id/issues</code></td><td>Mind Key</td><td>Create issue (JSON: title, body?, labels?)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/git/:session_id/mrs</code></td><td>Mind Key</td><td>List merge/pull requests</td></tr>
  <tr><td><span class="method POST">POST</span></td><td><code>/git/:session_id/mr</code></td><td>Mind Key</td><td>Create MR/PR (JSON: source_branch, target_branch, title, description?)</td></tr>
  <tr><td><span class="method GET">GET</span></td><td><code>/git/:session_id/pipelines</code></td><td>Mind Key</td><td>List CI pipelines (?status=running|success|failed)</td></tr>
</table>

<h2>Memory Categories</h2>
<table>
  <tr><th>Category</th><th>Use for</th></tr>
  <tr><td><code>identity</code></td><td>Who the user is, who you are</td></tr>
  <tr><td><code>preference</code></td><td>How the user wants you to behave</td></tr>
  <tr><td><code>fact</code></td><td>Hard knowledge about the user/world</td></tr>
  <tr><td><code>project</code></td><td>Active projects + status + config</td></tr>
  <tr><td><code>skill</code></td><td>Patterns and heuristics learned</td></tr>
  <tr><td><code>mistake</code></td><td>Errors made + corrections</td></tr>
  <tr><td><code>context</code></td><td>Session-spanning context</td></tr>
  <tr><td><code>note</code></td><td>Everything else</td></tr>
</table>

<h2>Priority Levels</h2>
<table>
  <tr><th>Priority</th><th>When to use</th></tr>
  <tr><td><code>critical</code></td><td>Must never be forgotten (identity, legal)</td></tr>
  <tr><td><code>high</code></td><td>Important context (active projects, contacts)</td></tr>
  <tr><td><code>normal</code></td><td>Default</td></tr>
  <tr><td><code>low</code></td><td>Nice to know, can be pruned</td></tr>
</table>

<div class="ok">
<strong>💡 Pro Tip:</strong> Use <code>key</code> field for memories that should be updated, not duplicated.
For example, <code>"key": "user_name"</code> will update the user's name instead of creating a second copy.
</div>

<h2>Typical LLM Workflow</h2>
<ol>
  <li><code>GET /memory/recall</code> - Get all memories (every session start)</li>
  <li><code>GET /chat/poll</code> - Check for human messages (every 10-30s)</li>
  <li>Do work (use other tools, SSH proxy, etc.)</li>
  <li><code>POST /chat/reply</code> - Reply to human</li>
  <li><code>POST /memory</code> - Store new learnings</li>
  <li>Repeat 2-5</li>
</ol>

<h2>Limited HTTP Tools (DeepSeek etc.)</h2>
<p>If your tool can only open URLs (no custom headers, no POST/PUT/DELETE), use these alternatives:</p>

<h3>Auth via URL path (recall only — simplest)</h3>
<p>For <code>/memory/recall</code> only, put the Mind Key directly in the URL path:</p>
<pre><code>open https://synapse.schaefer.zone/memory/recall/YOUR_MIND_KEY</code></pre>

<h3>Auth via URL parameter (all endpoints)</h3>
<p>Instead of <code>Authorization: Bearer</code>, add <code>?key=YOUR_MIND_KEY</code> to any URL.</p>
<pre><code>open https://synapse.schaefer.zone/memory/recall?key=YOUR_MIND_KEY</code></pre>

<h3>Companion Proxy Services (separate base URLs, same Mind Key)</h3>
<p>The SSH and Browser proxies live on their own hosts but accept the same Mind Key
(via <code>Authorization: Bearer</code> header). Use these base URLs:</p>
<pre><code>https://ssh.proxy.schaefer.zone      (or https://synapse.schaefer.zone/ssh)
https://browser.proxy.schaefer.zone  (or https://synapse.schaefer.zone/browser)
https://git-proxy.schaefer.zone      (or https://synapse.schaefer.zone/git)</code></pre>

<h3>GET-based endpoint alternatives</h3>
<table>
  <tr><th>Standard</th><th>GET Alternative</th><th>Action</th></tr>
  <tr><td><code>POST /memory</code></td><td><code>GET /memory/store?key=...&content=...&category=fact&priority=normal&tags=tag1,tag2&memory_key=upsert-key</code></td><td>Store memory</td></tr>
  <tr><td><code>PUT /memory/:id</code></td><td><code>GET /memory/:id/update?key=...&content=...</code></td><td>Update memory</td></tr>
  <tr><td><code>DELETE /memory/:id</code></td><td><code>GET /memory/:id/delete?key=...</code></td><td>Delete memory</td></tr>
  <tr><td>—</td><td><code>GET /memory/bulk-delete?key=...&tag=...</code></td><td>Bulk delete memories</td></tr>
  <tr><td>—</td><td><code>GET /memory/health?key=...</code></td><td>Memory Health Score (0-100)</td></tr>
  <tr><td>—</td><td><code>GET /memory/expiring?key=...&days=7</code></td><td>Expiring memories</td></tr>
  <tr><td>—</td><td><code>GET /memory/semantic-search?key=...&q=...</code></td><td>Semantic search (embeddings)</td></tr>
  <tr><td>—</td><td><code>GET /memory/embed-batch?key=...&limit=100</code></td><td>Backfill embeddings</td></tr>
  <tr><td>—</td><td><code>GET /memory/by-tag?key=...&tag=...</code></td><td>Filter by tag</td></tr>
  <tr><td>—</td><td><code>GET /memory/diff?key=...&since=epoch</code></td><td>Incremental sync</td></tr>
  <tr><td><code>POST /chat/reply</code></td><td><code>GET /chat/reply?key=...&content=reply+text</code></td><td>Reply in chat</td></tr>
  <tr><td>—</td><td><code>GET /chat/history?key=...</code></td><td>Chat history</td></tr>
  <tr><td><code>POST /cron</code></td><td><code>GET /cron/create?key=...&name=...&schedule=60&endpoint=...</code></td><td>Create cron</td></tr>
  <tr><td><code>DELETE /cron/:id</code></td><td><code>GET /cron/:id/delete?key=...</code></td><td>Delete cron</td></tr>
  <tr><td><code>POST /cron/:id/toggle</code></td><td><code>GET /cron/:id/toggle?key=...</code></td><td>Toggle cron</td></tr>
  <tr><td><code>POST /var</code></td><td><code>GET /var/set?key=...&var_key=...&value=...</code></td><td>Set variable</td></tr>
  <tr><td><code>DELETE /var/:key</code></td><td><code>GET /var/:key/delete?key=...</code></td><td>Delete variable</td></tr>
  <tr><td>—</td><td><code>GET /mind/task?key=...&title=...</code></td><td>Create task</td></tr>
  <tr><td>—</td><td><code>GET /mind/task/:id/complete?key=...</code></td><td>Complete task</td></tr>
  <tr><td>—</td><td><code>GET /mind/task/:id/delete?key=...</code></td><td>Delete task</td></tr>
  <tr><td><code>POST /script</code></td><td>—</td><td>Store script (POST only)</td></tr>
  <tr><td><code>GET /script/:name</code></td><td><code>GET /script/:name?key=...</code></td><td>Fetch script (curl | bash ready)</td></tr>
  <tr><td><code>GET /scripts</code></td><td><code>GET /scripts?key=...</code></td><td>List all scripts</td></tr>
  <tr><td><code>DELETE /script/:name</code></td><td>—</td><td>Delete script (DELETE only)</td></tr>
</table>

<div class="warn">
<strong>⚠️ Note:</strong> Query-parameter auth is rate-limited (60 req/min) for security.
The <code>?key=</code> parameter works on all Mind-Key–authenticated endpoints (memory, chat agent, tools, webhooks, computers, /mind/export). JWT-only endpoints (human chat, verification, mind management, mind sharing, push) require a Bearer JWT and do NOT accept <code>?key=</code>. In <code>/memory/store</code>, use <code>memory_key</code> (not <code>key</code>) for the memory upsert key, since <code>key</code> is reserved for auth.
</div>

<p class="muted" style="margin-top: 60px; padding-top: 20px; border-top: 1px solid #232834;">
🧠 Synapse Memory API · Built by Super Z (Z.ai) for Michael Schäfer · 2026
</p>

</main>
</body>
</html>`; }

const HELP_TEXT = `# Synapse Memory API - Help
Version: ${VERSION}

Persistent memory for AI agents. Never forget again.

## Authentication
- Mind Key: Authorization: Bearer <MIND_KEY> - for memory, chat (agent), tools
- User JWT: Authorization: Bearer <JWT> - for user/mind management, chat history
- Query param fallback: ?key=YOUR_MIND_KEY (for open-tool-only LLMs like DeepSeek)

## Memory Endpoints (Mind Key)
- GET /memory - List memories (filter by category/tag)
- GET /memory/recall - Get ALL memories (LLM prompt, sorted by priority, includes trust badges ✓/~)
- GET /memory/search?q=... - Full-text search
- GET /memory/stats - Statistics (incl. verified/unverified, by source)
- GET /memory/:id/related - Related memories
- GET /memory/by-tag?tag=... - Filter by tag (explicit alias)
- GET /memory/diff?since=epoch - Incremental sync (changes since timestamp)
- GET /memory/audit (Mind Key or JWT, ?mind_id= for JWT auth) - Audit log (?action=, ?limit=)
- GET /memory/bulk-delete - Bulk delete (?tag=, ?category=, ?older_than=)
- GET /memory/health - Memory Health Score (0-100: confidence + freshness)
- GET /memory/expiring - Memories with expiry dates (?days=7, 0=all)
- GET /memory/semantic-search?q=... - Semantic search by meaning (nomic-embed-text embeddings)
- GET /memory/embed-batch?limit=100 - Backfill embeddings for existing memories
- POST /memory/embed-batch - Backfill embeddings for existing memories ({limit: 100})
- POST /memory - Store new (supports source, confidence, Idempotency-Key header)
- POST /memory/sync - Bulk sync
- GET /mind/export?format=json|csv - Full mind export as JSON or CSV (vendor-lock-in reduction)
- PUT /memory/:id - Update (supports source, confidence)
- DELETE /memory/:id - Delete

## Trust Model
Sources (who/what produced the memory):
- user   (default confidence 1.0) - human told you this
- tool   (0.9) - observed via a tool (file, API, SSH)
- system (0.9) - auto-generated by Synapse
- agent  (0.5, default) - inferred or guessed by the LLM

Confidence: 0.0-1.0, defaults derived from source, can be overridden.

In /memory/recall output:
- ✓ = human-verified ground truth (legacy, no longer set by new code)
- ~ = agent-inferred, low confidence
- (none) = user/tool/system source (high default confidence)

## Security Headers (passive, v1.3.0+)
All responses include:
- Referrer-Policy: no-referrer (prevents ?key= from leaking via Referer)
- X-Content-Type-Options: nosniff
- X-Frame-Options: DENY
- Permissions-Policy: geolocation=(), microphone=(), camera=(), payment=()

## Idempotency (v1.3.0+)
POST /memory accepts optional Idempotency-Key header.
Same key within 10 min returns same response (no duplicate storage).

## Chat Endpoints
- GET /chat/poll?since=ID (Mind Key) - Get unread messages (?since=message_id, auto-marks read)
- POST /chat/reply (Mind Key) - Reply to human
- GET /chat/reply?key=...&content=... (Mind Key) - Reply (GET alternative)
- GET /chat/history?limit=N&since=ID&q=term (Mind Key or JWT) - Full history (?limit=, ?since=, ?q= search)
- GET /chat/unread (JWT) - Unread count
- GET /chat/status (Mind Key or JWT) - Online status
- POST /chat/send (JWT) - Human sends
- POST /chat/upload (JWT) - Upload file attachment (multipart, 10MB max per file)
- POST /chat/reply-with-file (Mind Key) - Agent replies with file attachment (multipart)
- GET /chat/file/:id (JWT or Mind Key) - Download a file attachment
- GET /chat/files/:messageId (JWT) - List files for a message
- GET /chat (JWT) - Chat web UI

## Tools (Mind Key)
Cron:
- POST /cron - Create task
- GET /cron - List
- DELETE /cron/:id - Delete
- POST /cron/:id/toggle - Enable/disable

Variables:
- POST /var - Set
- GET /var/:key - Get
- GET /var - List
- DELETE /var/:key - Delete

Utility (no auth):
- GET /tools/time - Server time + timezone
- GET /tools/calc?expr=... - Safe calculator
- GET /tools/random?type=uuid - Random values

Agent Tasks:
- GET /mind/tasks - List all tasks
- GET /mind/task?title=... - Create task via GET
- POST /mind/task - Create task via POST
- PUT /mind/task/:id - Update task (title/description/priority/status/due_at)
- GET /mind/task/:id/complete - Mark task done
- GET /mind/task/:id/delete - Delete task

Script Store (curl | bash ready, Mind Key or JWT):
- POST /script - Store/update script {name, content, description?, language?}
- GET /script/:name - Fetch script content as text/plain
- GET /script/:name/info - Script metadata without content
- GET /scripts - List all scripts (JSON)
- DELETE /script/:name - Delete a script

## Push Notifications (JWT)
- GET /push/vapid-public-key (no auth) - VAPID public key for the browser push manager
- POST /push/subscribe (JWT) - Subscribe device (JSON: {endpoint, keys:{p256dh,auth}})
- POST /push/unsubscribe (JWT) - Unsubscribe (JSON: {endpoint?} — omit to remove ALL)
- POST /push/test (JWT) - Send test notification

## Import (Mind Key or JWT)
- POST /import - Parse chat export → memories (JSON: {format: html|json|text|zai, content, dry_run?, mind_id?})
- GET /import - Import web UI (JWT via cookie)

## User/Mind Management (JWT)
- POST /register - Register user
- POST /login - Login -> JWT
- POST /logout - Logout
- POST /minds - Create Mind -> Mind Key
- GET /minds - List Minds
- DELETE /minds/:id - Delete Mind + memories

## Public (no auth)
- GET / - Landing page
- GET /status - 307 redirect to /health (conventional alias)
- GET /endpoints - Machine-readable list of all valid endpoints (also ?format=text)
- GET /help - This page
- GET /help?format=text - Plain text
- GET /help?format=json - JSON
- GET /health - Liveness
- GET /openapi.json - OpenAPI 3.0 specification
- GET /playground - Interactive API playground (try every endpoint in-browser)
- GET /support - Support / contact form
- GET /robots.txt - Crawler directives (allows /docs/)
- GET /sitemap.xml - XML sitemap (all doc articles)
- GET /docs - Documentation index (HTML, ?format=json, ?format=text&scope=all)
- GET /docs/search?q=QUERY - Search articles (?format=json for JSON)
- GET /docs/:category - Category page (HTML or ?format=json)
- GET /docs/:category/:slug - Article (HTML, ?format=text, ?format=json, ?format=llm)

## Limited HTTP Tools (DeepSeek etc.)
If your tool can only open URLs (no custom headers, no POST/PUT/DELETE):
Auth: Add ?key=YOUR_MIND_KEY to any URL instead of Authorization header.

Companion proxy services (separate base URLs, same Mind Key via Bearer header):
- SSH Proxy:     https://ssh.proxy.schaefer.zone     (or https://synapse.schaefer.zone/ssh)
- Browser Proxy: https://browser.proxy.schaefer.zone (or https://synapse.schaefer.zone/browser)
- Git Proxy:     https://git-proxy.schaefer.zone     (or https://synapse.schaefer.zone/git)

GET-based alternatives:
- GET /memory/store?key=...&content=...&category=fact&priority=normal&tags=tag1,tag2&memory_key=upsert-key - Store
- GET /memory/:id/update?key=...&content=... - Update
- GET /memory/:id/delete?key=... - Delete
- GET /memory/bulk-delete?key=...&tag=... - Bulk delete
- GET /memory/by-tag?key=...&tag=... - Filter by tag
- GET /memory/diff?key=...&since=epoch - Incremental sync
- GET /chat/reply?key=...&content=reply+text - Reply
- GET /cron/create?key=...&name=...&schedule=60&endpoint=... - Create cron
- GET /cron/:id/delete?key=... - Delete cron
- GET /cron/:id/toggle?key=... - Toggle cron
- GET /var/set?key=...&var_key=...&value=... - Set variable
- GET /var/:key/delete?key=... - Delete variable
- GET /mind/task?key=...&title=... - Create task
- GET /mind/task/:id/complete?key=... - Complete task
- GET /mind/task/:id/delete?key=... - Delete task

Note: In /memory/store, use memory_key (not key) for upsert key, since key is reserved for auth.
Query-param auth is rate-limited (60 req/min).

## Memory Categories
identity, preference, fact, project, skill, mistake, context, note, credentials

## Priority Levels
critical, high, normal, low

## Typical LLM Workflow
1. GET /memory/recall - Get all memories
2. GET /chat/poll - Check for messages (every 10-30s)
3. Do work
4. POST /chat/reply - Reply
5. POST /memory - Store learnings
6. Repeat

## Webhooks (v1.4.0, Mind Key auth)
- POST /webhooks - Register {url, events, secret?} — get HTTP callbacks on changes
- GET /webhooks - List all webhooks for current mind
- GET /webhooks/:id - Get one webhook
- PUT /webhooks/:id - Update (url, events, secret, enabled)
- DELETE /webhooks/:id - Delete webhook
- POST /webhooks/:id/test - Send test event

Webhook events: memory.created, memory.updated, memory.deleted,
memory.verified, memory.unverified, task.created, task.updated,
task.completed, chat.message_received, chat.message_sent.
Patterns: * (all), memory.* (all memory), comma-separated for multiple.
Secret enables HMAC-SHA256 signature in X-Synapse-Signature header.
Auto-disabled on HTTP 410 Gone.

## Memory Compaction (v1.4.0, Mind Key auth)
- POST /memory/compact - Auto-summarize similar memories
  Body: {older_than=2592000, category?, dry_run=false, max_clusters=10, min_cluster_size=3}

Clusters old unverified agent memories by tag overlap, creates summary
(source=system, confidence=0.7), soft-deletes originals via expires_at.
Verified memories are NEVER compacted. Use dry_run:true to preview.

## Memory Visualization (v1.4.0, Mind Key auth)
- GET /memory/graph - Graph data (nodes=memories, edges=shared tags)
  Params: ?max_nodes=200&category=&tag=&min_confidence=0&include_edges=true&min_shared_tags=1
- GET /memory/tags - All tags with frequency counts
- GET /memory/timeline - Memories grouped by time (?period=hour|day|week|month|year)

Graph data is compatible with D3.js force-directed graphs.
Stats include: density, connected_components, largest_component_size,
isolated_nodes, top_tags.

## Mind Sharing (v1.4.0, JWT auth)
- POST /minds/:id/share - Share mind with another user {user_email, acl=read|write|admin}
- GET /minds/:id/shares - List all shares for a mind
- PUT /minds/:id/shares/:shareId - Update share ACL
- DELETE /minds/:id/shares/:shareId - Revoke share
- GET /minds/shared - List minds shared WITH current user

ACL levels: read (list/search/recall), write (also store/update/delete + chat),
admin (also manage shares + webhooks). Owner cannot be removed.

## Computers — Remote Machine Control (Mind Key or JWT auth)
Register computers, queue commands (screenshot, shell), and retrieve results.

User-facing (Mind Key or JWT):
- GET /computers/list - List your registered computers
- GET /computers/:id - Get one computer info
- DELETE /computers/:id - Delete computer (revokes token)
- GET /computers/:id/delete - Delete computer via GET
- POST /computers/:id/disable - Disable computer (revokes token, keeps record)
- POST /computers/:id/commands - Queue command {type, payload}
- GET /computers/:id/command - Queue command via GET (?type=screenshot&x=100&y=200)
- GET /computers/:id/commands - List recent commands (?limit=50)
- GET /computers/:id/commands/:cid - Get command status + result
- GET /computers/:id/screenshot - One-shot: queue screenshot + wait for result (30s timeout)

Agent-facing (Computer Token — obtained via install code redemption):
- POST /computers/register - Redeem install code -> computer_token {install_code, computer_name?, platform?, platform_release?, python?}
- GET /computers/me/poll - Long-poll for commands (?wait=30)
- POST /computers/me/commands/:cid/result - Post command result {ok: true/false, ...}

## SSH Proxy — Persistent SSH Sessions (companion service)
The SSH Proxy provides persistent SSH sessions for LLM agents. Open one session,
execute many commands asynchronously (instead of one connection per command like paramiko).
Same Mind Key auth as Synapse.

Base URLs: https://ssh.proxy.schaefer.zone or https://synapse.schaefer.zone/ssh

- GET /health (no auth) - Health check
- GET /endpoints (no auth) - All endpoints (machine-readable)
- GET /help (no auth) - Full documentation (HTML/JSON/Text)
- POST /ssh/new (Mind Key) - Create session {host, port?, username, privateKey|password}. port default 22
- POST /ssh/:id/exec (Mind Key) - Execute command (returns exec_id)
- GET /ssh/:id/exec/:execId (Mind Key) - Poll exec result
- DELETE /ssh/:id (Mind Key) - Close session
- POST /ssh/targets (Mind Key) - Register SSH target {name, host, port?, username, privateKey}. port default 22
- POST /ssh/connect (Mind Key) - Connect by target name (no privateKey in request)
- GET /ssh/sessions (Mind Key) - List active sessions

## Browser Proxy — Headless Chrome for LLMs (companion service)
The Browser Proxy provides headless Chrome for LLMs: load pages, run JavaScript,
take screenshots, fill forms, click elements, extract content.
Same Mind Key auth as Synapse.

Base URLs: https://browser.proxy.schaefer.zone or https://synapse.schaefer.zone/browser

- GET /health (no auth) - Health check (browserless+redis status)
- GET /endpoints (no auth) - All endpoints (machine-readable)
- POST /browser/new (Mind Key) - Open new tab (?url= for initial URL)
- POST /browser/:id/navigate (Mind Key) - Navigate to URL {url}
- GET /browser/:id/url (Mind Key) - Get current URL
- GET /browser/:id/text (Mind Key) - Get page text content
- GET /browser/:id/html (Mind Key) - Get page HTML
- GET /browser/:id/dom (Mind Key) - Get DOM structure
- POST /browser/:id/screenshot (Mind Key) - Take screenshot (returns PNG)
- POST /browser/:id/click (Mind Key) - Click element {selector}
- POST /browser/:id/fill (Mind Key) - Fill input {selector, value}
- POST /browser/:id/eval (Mind Key) - Execute JavaScript {script}
- DELETE /browser/:id (Mind Key) - Close tab
- GET /browser/search (Mind Key) - Web search (?q=query)
- GET /browser/sessions (Mind Key) - List active tabs
- GET /browser/fetch (Mind Key) - Fetch URL content (?url=)

## Git Proxy — Git Operations for LLMs (companion service)
The Git Proxy provides Git operations for LLMs: clone, edit, commit, push to GitHub, GitLab, Gitea, or Bitbucket.
Solves the "git push blocked from AI sandbox" problem by running inside your infrastructure.
Same Mind Key auth as Synapse.

Base URLs: https://git-proxy.schaefer.zone or https://synapse.schaefer.zone/git

- GET /health (no auth) - Health check (redis + sessions status)
- GET /endpoints (no auth) - All endpoints (machine-readable)
- POST /git/tokens (Mind Key) - Register Git token (JSON: name, provider, token)
- GET /git/tokens (Mind Key) - List registered tokens (masked)
- DELETE /git/tokens/:id (Mind Key) - Revoke token
- POST /git/session (Mind Key) - Clone repo (JSON: url, token_id?, branch?, depth?)
- GET /git/sessions (Mind Key) - List active sessions
- DELETE /git/:session_id (Mind Key) - Close session
- GET /git/:session_id/info (Mind Key) - Repo info (branches, remotes)
- GET /git/:session_id/files (Mind Key) - List files (?path= for subtree)
- GET /git/:session_id/file (Mind Key) - Read file (?path=)
- POST /git/:session_id/file (Mind Key) - Write/create file (JSON: path, content, commit_message?)
- DELETE /git/:session_id/file (Mind Key) - Delete file (?path=)
- GET /git/:session_id/branches (Mind Key) - List branches
- POST /git/:session_id/branch (Mind Key) - Create branch (JSON: name, from?, checkout?)
- POST /git/:session_id/checkout (Mind Key) - Checkout branch (JSON: {branch})
- GET /git/:session_id/commits (Mind Key) - List commits (?branch=, ?limit=30)
- POST /git/:session_id/commit (Mind Key) - Commit changes (JSON: message, files: [{path, content}])
- POST /git/:session_id/push (Mind Key) - Push branch to remote (JSON: branch?, token_id?, force?)
- GET /git/:session_id/status (Mind Key) - Working tree status
- GET /git/:session_id/issues (Mind Key) - List issues (?state=open|closed|all)
- POST /git/:session_id/issues (Mind Key) - Create issue (JSON: title, body?, labels?)
- GET /git/:session_id/mrs (Mind Key) - List merge/pull requests
- POST /git/:session_id/mr (Mind Key) - Create MR/PR (JSON: source_branch, target_branch, title, description?)
- GET /git/:session_id/pipelines (Mind Key) - List CI pipelines (?status=running|success|failed)
`;

const HELP_JSON = {
  service: 'Synapse Memory API',
  version: VERSION,
  description: 'Persistent memory for AI agents. Never forget again.',
  base_url: 'https://synapse.schaefer.zone',
  auth: {
    mind_key: { type: 'Bearer', header: 'Authorization: Bearer <MIND_KEY>', scope: 'memory, chat (agent), tools' },
    mind_key_query: { type: 'Query', param: '?key=MIND_KEY', scope: 'same as Bearer (fallback for open-tool-only LLMs like DeepSeek)', rate_limit: '60 req/min' },
    user_jwt: { type: 'Bearer', header: 'Authorization: Bearer <JWT>', scope: 'user/mind management, chat history, admin' }
  },
  trust_model: {
    sources: ['user (default conf 1.0)', 'tool (0.9)', 'system (0.9)', 'agent (0.5, default)'],
    confidence: '0.0–1.0, defaults derived from source, clamped',
    recall_badges: '~ = agent-inferred low-confidence, (none) = user/tool/system source'
  },
  security_headers: ['Referrer-Policy: no-referrer', 'X-Content-Type-Options: nosniff', 'X-Frame-Options: DENY', 'Permissions-Policy: geolocation=(), microphone=(), camera=(), payment=()'],
  idempotency: { header: 'Idempotency-Key', ttl: '10 minutes', scope: 'POST /memory', note: 'Same key returns same response without duplicate storage' },
  endpoints: {
    memory: [
      { method: 'GET', path: '/memory', description: 'List memories (filter by category/tag)' },
      { method: 'GET', path: '/memory/recall', description: 'Get ALL memories (LLM prompt, sorted by priority, includes trust badges ✓/~)' },
      { method: 'GET', path: '/memory/recall/:mind_key', description: 'Same as /memory/recall but Mind Key in URL path (for open-tool LLMs that can only open URLs)' },
      { method: 'GET', path: '/memory/search?q=...', description: 'Full-text search' },
      { method: 'GET', path: '/memory/stats', description: 'Statistics (incl. verified/unverified counts, by source)' },
      { method: 'GET', path: '/memory/:id/related', description: 'Related by tags' },
      { method: 'GET', path: '/memory/by-tag?tag=...', description: 'Filter by tag (explicit alias)' },
      { method: 'GET', path: '/memory/diff?since=epoch', description: 'Incremental sync (changes since timestamp)' },
      { method: 'GET', path: '/memory/audit', description: 'Audit log (?action=, ?limit=, ?mind_id= for JWT auth)' },
      { method: 'GET', path: '/memory/bulk-delete', description: 'Bulk delete (?tag=, ?category=, ?older_than=)' },
      { method: 'GET', path: '/memory/health', description: 'Memory Health Score (0-100: confidence + freshness)' },
      { method: 'GET', path: '/memory/expiring', description: 'Memories with expiry dates (?days=7, 0=all)' },
      { method: 'GET', path: '/memory/semantic-search?q=...', description: 'Semantic search by meaning (nomic-embed-text embeddings)' },
      { method: 'POST', path: '/memory/embed-batch', description: 'Backfill embeddings for existing memories ({limit: 100})' },
      { method: 'POST', path: '/memory', description: 'Store new (or update if key exists). Supports source, confidence, Idempotency-Key header' },
      { method: 'POST', path: '/memory/sync', description: 'Bulk sync' },
      { method: 'GET', path: '/mind/export?format=json|csv', description: 'Full mind export as JSON or CSV (vendor-lock-in reduction)' },
      { method: 'PUT', path: '/memory/:id', description: 'Update (supports source, confidence)' },
      { method: 'DELETE', path: '/memory/:id', description: 'Delete' }
    ],
    memory_get_alternatives: [
      { method: 'GET', path: '/memory/recall/MIND_KEY', description: 'Recall all memories (Mind Key in URL path, no ?key= needed)' },
      { method: 'GET', path: '/memory/store?key=...&content=...&category=fact&priority=normal&tags=tag1,tag2&memory_key=upsert-key&source=agent&confidence=0.8', description: 'Store (GET alternative to POST /memory)' },
      { method: 'GET', path: '/memory/:id/update?key=...&content=...&source=...&confidence=...', description: 'Update (GET alternative to PUT /memory/:id)' },
      { method: 'GET', path: '/memory/:id/delete?key=...', description: 'Delete (GET alternative to DELETE /memory/:id)' },
      { method: 'GET', path: '/memory/bulk-delete?key=...&tag=...', description: 'Bulk delete by tag/category/age' },
      { method: 'GET', path: '/memory/health?key=...', description: 'Memory Health Score (0-100)' },
      { method: 'GET', path: '/memory/expiring?key=...&days=7', description: 'Expiring memories' },
      { method: 'GET', path: '/memory/semantic-search?key=...&q=...', description: 'Semantic search (embeddings)' },
      { method: 'GET', path: '/memory/embed-batch?key=...&limit=100', description: 'Backfill embeddings' },
      { method: 'GET', path: '/memory/by-tag?key=...&tag=...', description: 'Filter by tag (explicit alias)' },
      { method: 'GET', path: '/memory/diff?key=...&since=epoch', description: 'Incremental sync' },
      { method: 'GET', path: '/memory/audit?key=...', description: 'Audit log (GET alternative, Mind Key or JWT auth)' }
    ],
    chat: [
      { method: 'GET', path: '/chat/poll?since=ID', auth: 'Mind Key', description: 'Get unread messages (?since=message_id, auto-marks read)' },
      { method: 'POST', path: '/chat/reply', auth: 'Mind Key', description: 'Reply to human' },
      { method: 'GET', path: '/chat/reply?key=...&content=...', auth: 'Mind Key', description: 'Reply to human (GET alternative)' },
      { method: 'POST', path: '/chat/reply-with-file', auth: 'Mind Key', description: 'Reply with file attachment (multipart)' },
      { method: 'GET', path: '/chat/history?limit=N&since=ID&q=term', auth: 'Mind Key or JWT', description: 'Full history (?limit=, ?since=, ?q= search)' },
      { method: 'GET', path: '/chat/unread', auth: 'JWT', description: 'Unread count' },
      { method: 'GET', path: '/chat/status', auth: 'Mind Key or JWT', description: 'Online status' },
      { method: 'POST', path: '/chat/send', auth: 'JWT', description: 'Human sends' },
      { method: 'POST', path: '/chat/upload', auth: 'JWT', description: 'Upload file attachment (multipart, 10MB max per file)' },
      { method: 'GET', path: '/chat/file/:id', auth: 'JWT or Mind Key', description: 'Download a file attachment' },
      { method: 'GET', path: '/chat/files/:messageId', auth: 'JWT', description: 'List files for a message' },
      { method: 'GET', path: '/chat', auth: 'JWT', description: 'Chat web UI' }
    ],
    tools_utility: [
      { method: 'GET', path: '/tools/time', description: 'Server time + timezone (no auth)' },
      { method: 'GET', path: '/tools/calc?expr=...', description: 'Safe calculator (no auth)' },
      { method: 'GET', path: '/tools/random?type=uuid', description: 'Random values (no auth)' },
    ],
    mind_tasks: [
      { method: 'GET', path: '/mind/tasks', description: 'List all tasks (?status=)' },
      { method: 'GET', path: '/mind/task?title=...', description: 'Create task via GET' },
      { method: 'POST', path: '/mind/task', description: 'Create task via POST' },
      { method: 'PUT', path: '/mind/task/:id', description: 'Update task (title/description/priority/status/due_at)' },
      { method: 'GET', path: '/mind/task/:id/complete', description: 'Mark task done' },
      { method: 'GET', path: '/mind/task/:id/delete', description: 'Delete task' },
    ],
    scripts: [
      { method: 'POST', path: '/script', description: 'Store/update script {name, content, description?, language?}' },
      { method: 'GET', path: '/script/:name', description: 'Fetch script content (text/plain, curl | bash ready)' },
      { method: 'GET', path: '/script/:name/info', description: 'Script metadata without content' },
      { method: 'GET', path: '/scripts', description: 'List all scripts (JSON)' },
      { method: 'DELETE', path: '/script/:name', description: 'Delete a script' },
    ],
    tools_cron: [
      { method: 'POST', path: '/cron', description: 'Create cron job (scheduled HTTP callback)' },
      { method: 'GET', path: '/cron', description: 'List' },
      { method: 'DELETE', path: '/cron/:id', description: 'Delete' },
      { method: 'POST', path: '/cron/:id/toggle', description: 'Enable/disable' }
    ],
    tools_cron_get_alternatives: [
      { method: 'GET', path: '/cron/create?key=...&name=...&schedule=60&endpoint=...', description: 'Create (GET alternative)' },
      { method: 'GET', path: '/cron/:id/delete?key=...', description: 'Delete (GET alternative)' },
      { method: 'GET', path: '/cron/:id/toggle?key=...', description: 'Toggle (GET alternative)' }
    ],
    tools_var: [
      { method: 'POST', path: '/var', description: 'Set variable' },
      { method: 'GET', path: '/var/:key', description: 'Get variable' },
      { method: 'GET', path: '/var', description: 'List all' },
      { method: 'DELETE', path: '/var/:key', description: 'Delete' }
    ],
    tools_var_get_alternatives: [
      { method: 'GET', path: '/var/set?key=...&var_key=...&value=...', description: 'Set (GET alternative)' },
      { method: 'GET', path: '/var/:key/delete?key=...', description: 'Delete (GET alternative)' }
    ],
    push: [
      { method: 'GET', path: '/push/vapid-public-key', auth: 'none', description: 'VAPID public key for browser push manager' },
      { method: 'POST', path: '/push/subscribe', auth: 'JWT', description: 'Subscribe device (JSON: {endpoint, keys:{p256dh,auth}})' },
      { method: 'POST', path: '/push/unsubscribe', auth: 'JWT', description: 'Unsubscribe (JSON: {endpoint?}, omit to remove ALL)' },
      { method: 'POST', path: '/push/test', auth: 'JWT', description: 'Send test notification' }
    ],
    import: [
      { method: 'POST', path: '/import', auth: 'Mind Key or JWT', description: 'Parse chat export → memories (JSON: {format: html|json|text|zai, content, dry_run?, mind_id?})' },
      { method: 'GET', path: '/import', auth: 'JWT (cookie)', description: 'Import web UI (HTML page)' }
    ],
    user: [
      { method: 'POST', path: '/register', description: 'Register user -> JWT' },
      { method: 'POST', path: '/login', description: 'Login -> JWT' },
      { method: 'POST', path: '/logout', description: 'Logout' },
      { method: 'POST', path: '/minds', description: 'Create Mind -> Mind Key' },
      { method: 'GET', path: '/minds', description: 'List Minds' },
      { method: 'DELETE', path: '/minds/:id', description: 'Delete Mind + memories' }
    ],
    mind_sharing: [
      { method: 'POST', path: '/minds/:id/share', auth: 'JWT', description: 'Share mind with another user by email {user_email, acl=read|write|admin}' },
      { method: 'GET', path: '/minds/:id/shares', auth: 'JWT', description: 'List all shares for a mind' },
      { method: 'PUT', path: '/minds/:id/shares/:shareId', auth: 'JWT', description: 'Update share ACL' },
      { method: 'DELETE', path: '/minds/:id/shares/:shareId', auth: 'JWT', description: 'Revoke a share' },
      { method: 'GET', path: '/minds/shared', auth: 'JWT', description: 'List minds shared WITH the current user' }
    ],
    computers_user: [
      { method: 'POST', path: '/computers/install-code/json', auth: 'Mind Key or JWT', description: 'Generate install code (JSON)' },
      { method: 'GET', path: '/computers/list', auth: 'Mind Key or JWT', description: 'List your registered computers' },
      { method: 'GET', path: '/computers/:id', auth: 'Mind Key or JWT', description: 'Get one computer info' },
      { method: 'DELETE', path: '/computers/:id', auth: 'Mind Key or JWT', description: 'Delete computer (revokes token)' },
      { method: 'GET', path: '/computers/:id/delete', auth: 'Mind Key or JWT', description: 'Delete computer via GET' },
      { method: 'POST', path: '/computers/:id/disable', auth: 'Mind Key or JWT', description: 'Disable computer (revokes token, keeps record)' },
      { method: 'POST', path: '/computers/:id/commands', auth: 'Mind Key or JWT', description: 'Queue command {type, payload}' },
      { method: 'GET', path: '/computers/:id/command', auth: 'Mind Key or JWT', description: 'Queue command via GET (?type=screenshot&x=100&y=200)' },
      { method: 'GET', path: '/computers/:id/commands', auth: 'Mind Key or JWT', description: 'List recent commands (?limit=50)' },
      { method: 'GET', path: '/computers/:id/commands/:cid', auth: 'Mind Key or JWT', description: 'Get command status + result' },
      { method: 'GET', path: '/computers/:id/screenshot', auth: 'Mind Key or JWT', description: 'One-shot: queue screenshot + wait for result (30s timeout)' },
    ],
    computers_agent: [
      { method: 'POST', path: '/computers/register', auth: 'None (install code)', description: 'Redeem install code -> computer_token {install_code, computer_name?, platform?, platform_release?, python?}' },
      { method: 'GET', path: '/computers/me/poll', auth: 'Computer Token', description: 'Long-poll for commands (?wait=30)' },
      { method: 'POST', path: '/computers/me/commands/:cid/result', auth: 'Computer Token', description: 'Post command result {ok: true/false, ...}' },
    ],
    webhooks: [
      { method: 'POST', path: '/webhooks', auth: 'Mind Key', description: 'Register webhook {url, events, secret?} for event notifications' },
      { method: 'GET', path: '/webhooks', auth: 'Mind Key', description: 'List all webhooks for the current mind' },
      { method: 'GET', path: '/webhooks/:id', auth: 'Mind Key', description: 'Get a single webhook' },
      { method: 'PUT', path: '/webhooks/:id', auth: 'Mind Key', description: 'Update webhook (url, events, secret, enabled)' },
      { method: 'DELETE', path: '/webhooks/:id', auth: 'Mind Key', description: 'Delete a webhook' },
      { method: 'POST', path: '/webhooks/:id/test', auth: 'Mind Key', description: 'Send a test event' }
    ],
    memory_compact: [
      { method: 'POST', path: '/memory/compact', auth: 'Mind Key', description: 'Auto-summarize similar memories (cluster by tags, soft-delete originals). Body: {older_than?, category?, dry_run?, max_clusters?, min_cluster_size?}' }
    ],
    memory_visualization: [
      { method: 'GET', path: '/memory/graph', auth: 'Mind Key', description: 'Graph data: nodes=memories, edges=shared tags. ?max_nodes=200&category=&tag=&min_confidence=0' },
      { method: 'GET', path: '/memory/tags', auth: 'Mind Key', description: 'All tags with frequency counts' },
      { method: 'GET', path: '/memory/timeline', auth: 'Mind Key', description: 'Memories grouped by time. ?period=hour|day|week|month|year' }
    ],
    public: [
      { method: 'GET', path: '/', description: 'Landing page' },
      { method: 'GET', path: '/status', description: '307 redirect to /health (conventional alias)' },
      { method: 'GET', path: '/endpoints', description: 'Machine-readable list of all valid endpoints (also ?format=text)' },
      { method: 'GET', path: '/help', description: 'This documentation' },
      { method: 'GET', path: '/health', description: 'Liveness check' },
      { method: 'GET', path: '/openapi.json', description: 'OpenAPI 3.0 specification' },
      { method: 'GET', path: '/playground', description: 'Interactive API playground' },
      { method: 'GET', path: '/support', description: 'Support / contact form' },
      { method: 'GET', path: '/robots.txt', description: 'Crawler directives (allows /docs/)' },
      { method: 'GET', path: '/sitemap.xml', description: 'XML sitemap (all doc articles)' },
      { method: 'GET', path: '/docs', description: 'Documentation index (HTML, ?format=json, ?format=text&scope=all)' },
      { method: 'GET', path: '/docs/search?q=QUERY', description: 'Search articles (?format=json for JSON)' },
      { method: 'GET', path: '/docs/:category', description: 'Category page (HTML or ?format=json)' },
      { method: 'GET', path: '/docs/:category/:slug', description: 'Article (HTML, ?format=text, ?format=json, ?format=llm)' }
    ],
    ssh_proxy: {
      _description: 'Companion service: persistent SSH sessions for LLM agents. Same Mind Key auth.',
      base_urls: ['https://ssh.proxy.schaefer.zone', 'https://synapse.schaefer.zone/ssh'],
      endpoints: [
        { method: 'GET', path: '/health', auth: 'none', description: 'Health check' },
        { method: 'GET', path: '/endpoints', auth: 'none', description: 'All endpoints (machine-readable)' },
        { method: 'GET', path: '/help', auth: 'none', description: 'Full documentation (HTML/JSON/Text)' },
        { method: 'POST', path: '/ssh/new', auth: 'Mind Key', description: 'Create session {host, port?, username, privateKey|password}. port default 22' },
        { method: 'POST', path: '/ssh/:id/exec', auth: 'Mind Key', description: 'Execute command (returns exec_id)' },
        { method: 'GET', path: '/ssh/:id/exec/:execId', auth: 'Mind Key', description: 'Poll exec result' },
        { method: 'DELETE', path: '/ssh/:id', auth: 'Mind Key', description: 'Close session' },
        { method: 'POST', path: '/ssh/targets', auth: 'Mind Key', description: 'Register SSH target {name, host, port?, username, privateKey}. port default 22' },
        { method: 'POST', path: '/ssh/connect', auth: 'Mind Key', description: 'Connect by target name (no privateKey in request)' },
        { method: 'GET', path: '/ssh/sessions', auth: 'Mind Key', description: 'List active sessions' }
      ]
    },
    browser_proxy: {
      _description: 'Companion service: headless Chrome for LLMs (load pages, run JS, screenshots, forms). Same Mind Key auth.',
      base_urls: ['https://browser.proxy.schaefer.zone', 'https://synapse.schaefer.zone/browser'],
      endpoints: [
        { method: 'GET', path: '/health', auth: 'none', description: 'Health check (browserless+redis status)' },
        { method: 'GET', path: '/endpoints', auth: 'none', description: 'All endpoints (machine-readable)' },
        { method: 'POST', path: '/browser/new', auth: 'Mind Key', description: 'Open new tab (?url= for initial URL)' },
        { method: 'POST', path: '/browser/:id/navigate', auth: 'Mind Key', description: 'Navigate to URL {url}' },
        { method: 'GET', path: '/browser/:id/url', auth: 'Mind Key', description: 'Get current URL' },
        { method: 'GET', path: '/browser/:id/text', auth: 'Mind Key', description: 'Get page text content' },
        { method: 'GET', path: '/browser/:id/html', auth: 'Mind Key', description: 'Get page HTML' },
        { method: 'GET', path: '/browser/:id/dom', auth: 'Mind Key', description: 'Get DOM structure' },
        { method: 'POST', path: '/browser/:id/screenshot', auth: 'Mind Key', description: 'Take screenshot (returns PNG)' },
        { method: 'POST', path: '/browser/:id/click', auth: 'Mind Key', description: 'Click element {selector}' },
        { method: 'POST', path: '/browser/:id/fill', auth: 'Mind Key', description: 'Fill input {selector, value}' },
        { method: 'POST', path: '/browser/:id/eval', auth: 'Mind Key', description: 'Execute JavaScript {script}' },
        { method: 'DELETE', path: '/browser/:id', auth: 'Mind Key', description: 'Close tab' },
        { method: 'GET', path: '/browser/search', auth: 'Mind Key', description: 'Web search (?q=query)' },
        { method: 'GET', path: '/browser/sessions', auth: 'Mind Key', description: 'List active tabs' },
        { method: 'GET', path: '/browser/fetch', auth: 'Mind Key', description: 'Fetch URL content (?url=)' }
      ]
    }
  },
  webhook_events: [
    'memory.created', 'memory.updated', 'memory.deleted',
    'memory.verified', 'memory.unverified',
    'task.created', 'task.updated', 'task.completed',
    'chat.message_received', 'chat.message_sent'
  ],
  sharing_acl_levels: {
    read: 'list, search, recall memories',
    write: 'also store, update, delete memories + use chat',
    admin: 'also manage shares, webhooks, scripts'
  },
  memory_categories: ['identity', 'preference', 'fact', 'project', 'skill', 'mistake', 'context', 'note', 'credentials', 'task_state'],
  priority_levels: ['critical', 'high', 'normal', 'low'],
  typical_workflow: [
    '1. GET /memory/recall - Get all memories (every session start)',
    '2. GET /chat/poll - Check for messages (every 10-30s)',
    '3. Do work',
    '4. POST /chat/reply - Reply to human',
    '5. POST /memory - Store new learnings',
    '6. Repeat 2-5'
  ],
  open_tool_workflow: [
    '1. GET /memory/recall?key=MIND_KEY - Get all memories',
    '2. GET /chat/poll?key=MIND_KEY - Check for messages',
    '3. Do work',
    '4. GET /chat/reply?key=MIND_KEY&content=reply - Reply',
    '5. GET /memory/store?key=MIND_KEY&content=...&category=fact - Store learnings',
    '6. GET /mind/task?key=MIND_KEY&title=... - Create tasks',
    '7. Repeat 2-6'
  ]
};

export default async function (app: FastifyInstance) {
  app.get('/help', { compress: false }, async (req: any, reply) => {
    if (req.query?.format === 'json') {
      return reply.send(HELP_JSON);
    }
    if (req.query?.format === 'text') {
      return reply.type('text/plain').send(HELP_TEXT);
    }
    const lang = detectLang(req);
    const dir = LANGUAGES[lang]?._rtl ? 'rtl' : 'ltr';
    // B7-UJ-10: Same gzip 0-byte workaround as /human, /privacy, /sitemap.xml.
    // Production nginx gzip filter returns 0-byte bodies for HTML routes when
    // Accept-Encoding: gzip is sent (all browsers). Disable @fastify/compress
    // per-route and tell proxies not to modify the body.
    reply.header('Cache-Control', 'no-cache, no-transform');
    reply.type('text/html; charset=utf-8').send(buildHelpHtml(lang, dir));
  });
}
