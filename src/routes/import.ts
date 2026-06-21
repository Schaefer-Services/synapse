import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser, requireMind } from '../lib/auth.js';
import { db, listMinds } from '../db/index.js';

const ImportSchema = z.object({
  format: z.enum(['html', 'json', 'text', 'zai']).default('text'),
  content: z.string().min(1).max(2000000),
  dry_run: z.boolean().default(false),
  mind_id: z.string().optional(),
});

// Escape for HTML attribute context
function escapeHtmlAttr(s: string): string {
  return String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// z.ai HTML parser: extracts chat messages from z.ai chat export
// Pattern: <div class="user-message" id="message-UUID">...<div class="chat-user">...<div ...>CONTENT</div>
// Agent messages use different class structure
function parseZaiHtml(html: string): { role: string; content: string }[] {
  const messages: { role: string; content: string }[] = [];

  // Strategy: Find all message blocks by id="message-UUID"
  // User messages: class="user-message" + class="chat-user"
  // Agent messages: class="assistant-message" or just after user, class="chat-assistant" or "markdown-prose" without "chat-user"

  // Method: Split by message-UUID markers
  const msgRegex = /id="message-([a-f0-9-]+)"[^>]*>/gi;
  let match;
  const positions: { uuid: string; index: number }[] = [];
  while ((match = msgRegex.exec(html)) !== null) {
    positions.push({ uuid: match[1], index: match.index });
  }

  for (let i = 0; i < positions.length; i++) {
    const start = positions[i].index;
    const end = i + 1 < positions.length ? positions[i + 1].index : html.length;
    const block = html.slice(start, end);

    // Determine role: check if block contains "user-message" or "chat-user"
    const isUser = block.includes('user-message') || block.includes('chat-user');
    const role = isUser ? 'human' : 'agent';

    // Extract content: find the text container
    // z.ai puts message text in: <div class="relative overflow-hidden rounded-xl p-3 ...">TEXT</div>
    // Or in <div class="markdown-prose"> for agent messages
    let text = '';

    // Try pattern 1: rounded-xl p-3 container (user messages)
    const contentMatch = block.match(/class="[^"]*rounded-xl[^"]*p-3[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/i);
    if (contentMatch) {
      text = contentMatch[1];
    }

    // Try pattern 2: markdown-prose (agent messages)
    if (!text) {
      const proseMatch = block.match(/class="[^"]*markdown-prose[^"]*"[^>]*>([\s\S]*?)<\/div>\s*(?:<\/div>|<div)/i);
      if (proseMatch) {
        text = proseMatch[1];
      }
    }

    // Try pattern 3: any div with substantial text content
    if (!text) {
      // Get all text between the message div and the next message
      const stripped = block
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<svg[\s\S]*?<\/svg>/gi, '')
        .replace(/<path[\s\S]*?<\/path>/gi, '')
        .replace(/<[^>]+>/g, '\n')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/\n{3,}/g, '\n\n')
        .trim();

      // Filter out UI text (buttons, labels)
      const lines = stripped.split('\n').filter(l => {
        const t = l.trim();
        if (!t) return false;
        if (t.length < 2) return false;
        if (/^(Copy|Retry|Edit|Share|Loading|Regenerate|Like|Dislike)$/i.test(t)) return false;
        if (/^(💾|📋|👁|📥|🔔|✕|✓|↩)$/i.test(t)) return false;
        return true;
      });
      text = lines.join('\n');
    }

    if (!text) {
      // Fallback: strip all tags from block
      text = block
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<svg[\s\S]*?<\/svg>/gi, '')
        .replace(/<[^>]+>/g, '\n')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    }

    // Clean HTML entities and excessive whitespace
    text = text
      .replace(/<!---->/g, '')
      .replace(/<!--[^>]*-->/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    // Skip if too short or just UI elements
    if (text.length > 5 && !/^(Copy|Retry|Edit|Share|Loading)$/i.test(text)) {
      messages.push({ role, content: text });
    }
  }

  // Fallback: if no message-UUID pattern found, try user-message class
  if (messages.length === 0) {
    const userMsgs = html.matchAll(/class="[^"]*user-message[^"]*"[^>]*>([\s\S]*?)(?=class="[^"]*(?:user-message|assistant-message)[^"]*"|<\/main|$)/gi);
    for (const m of userMsgs) {
      const text = m[1].replace(/<[^>]+>/g, '\n').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim();
      if (text.length > 5) messages.push({ role: 'human', content: text });
    }
  }

  return messages;
}

// Simple HTML parser: extract text from <div>, <p>, <span> etc.
function parseHtml(html: string): { role: string; content: string }[] {
  const messages: { role: string; content: string }[] = [];
  // Try to find message blocks (common patterns in chat exports)
  // Pattern 1: data-role attributes
  const roleMatches = html.matchAll(/data-role=["']?(human|agent|user|assistant)["']?[^>]*>([\s\S]*?)<\/(?:div|p|span)>/gi);
  for (const m of roleMatches) {
    const role = m[1].toLowerCase() === 'user' || m[1].toLowerCase() === 'human' ? 'human' : 'agent';
    const text = m[2].replace(/<[^>]+>/g, '').trim();
    if (text) messages.push({ role, content: text });
  }
  // Pattern 2: class="msg human" or class="msg agent"
  if (messages.length === 0) {
    const classMatches = html.matchAll(/class=["']?msg\s+(human|agent)["']?[^>]*>([\s\S]*?)<\/div>/gi);
    for (const m of classMatches) {
      const text = m[2].replace(/<[^>]+>/g, '').trim();
      if (text) messages.push({ role: m[1], content: text });
    }
  }
  // Pattern 3: just extract all text blocks separated by line breaks
  if (messages.length === 0) {
    const text = html.replace(/<[^>]+>/g, '\n').trim();
    const lines = text.split('\n').filter(l => l.trim().length > 10);
    for (const line of lines) {
      messages.push({ role: 'unknown', content: line.trim() });
    }
  }
  return messages;
}

// JSON parser: expects array of {role, content} or {role, message, text}
function parseJson(jsonStr: string): { role: string; content: string }[] {
  const data = JSON.parse(jsonStr);
  const messages: { role: string; content: string }[] = [];
  const arr = Array.isArray(data) ? data : (data.messages || data.data || [data]);
  for (const m of arr) {
    const role = (m.role || m.from || m.sender || 'unknown').toLowerCase();
    const content = m.content || m.message || m.text || m.body || '';
    if (content) messages.push({ role, content });
  }
  return messages;
}

// Text parser: split by lines, detect role prefixes
function parseText(text: string): { role: string; content: string }[] {
  const messages: { role: string; content: string }[] = [];
  const lines = text.split('\n');
  let currentRole = 'unknown';
  let currentContent = '';
  for (const line of lines) {
    // Detect role patterns: "Human:", "Agent:", "User:", "AI:", "[human]", etc.
    const roleMatch = line.match(/^(?:\[?(?:human|user|agent|ai|assistant|you)\]?)\s*[:\-]\s*(.*)/i);
    if (roleMatch) {
      if (currentContent.trim()) {
        messages.push({ role: currentRole, content: currentContent.trim() });
      }
      currentRole = roleMatch[1].toLowerCase().includes('human') || roleMatch[1].toLowerCase().includes('user') ? 'human' : 'agent';
      currentContent = roleMatch[2] || '';
    } else if (line.trim()) {
      currentContent += (currentContent ? '\n' : '') + line;
    }
  }
  if (currentContent.trim()) {
    messages.push({ role: currentRole, content: currentContent.trim() });
  }
  return messages;
}

// Categorize content for memory
function categorizeContent(content: string): { category: string; tags: string[]; priority: string } {
  const lower = content.toLowerCase();
  let category = 'note';
  let priority = 'normal';
  const tags: string[] = ['imported'];

  if (lower.match(/todo|aufgabe|muss|soll|nächst/)) { category = 'project'; tags.push('todo'); priority = 'high'; }
  else if (lower.match(/fehler|bug|kaputt|funktionierte nicht|broken/)) { category = 'mistake'; tags.push('bug'); }
  else if (lower.match(/ich bin|ich heiße|my name|identität/)) { category = 'identity'; priority = 'critical'; }
  else if (lower.match(/mag nicht|bevorzugt|will nicht|soll immer/)) { category = 'preference'; priority = 'high'; }
  else if (lower.match(/server|docker|api|ssh|nginx|port|config/)) { category = 'project'; tags.push('infra'); }
  else if (lower.match(/gelernt|erkenntnis|wichtig|merke/)) { category = 'skill'; tags.push('learning'); }
  else if (lower.match(/fühle|emotion|stolz|frustriert|angst|freue/)) { category = 'context'; tags.push('emotion'); }

  return { category, tags, priority };
}

export default async function (app: FastifyInstance) {
  // POST /import - Parse chat export and create memories
  // Supports both: Cookie auth (JWT, for web UI) and Mind Key (for API/LLM)
  app.post('/import', async (req: any, reply) => {
    let userId: string;
    let mindId: string;

    // Try cookie auth first (web UI)
    const cookie = req.cookies?.['memory_session'];
    if (cookie) {
      const { verifyToken } = await import('../db/index.js');
      const payload = verifyToken(cookie);
      if (!payload) return reply.code(401).send({ error: 'unauthorized' });
      userId = payload.userId;
      // Get user's first mind
      const minds = listMinds(userId);
      if (!minds || minds.length === 0) return reply.code(400).send({ error: 'no_mind' });
      mindId = minds[0].id;
    } else {
      // Try Mind Key auth (API/LLM)
      const ok = await requireMind(req, reply);
      if (!ok) return;
      const mind = req.mind;
      userId = mind.user_id;
      mindId = mind.mind_id;
    }

    const parsed = ImportSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.issues });
    }

    // Use mind_id from request if provided, else use first mind
    if (parsed.data.mind_id) {
      mindId = parsed.data.mind_id;
    }

    const { format, content, dry_run } = parsed.data;

    // Parse based on format
    let messages: { role: string; content: string }[] = [];
    try {
      if (format === 'zai') messages = parseZaiHtml(content);
      else if (format === 'html') messages = parseHtml(content);
      else if (format === 'json') messages = parseJson(content);
      else messages = parseText(content);
    } catch (err: any) {
      return reply.code(400).send({ error: 'parse_failed', message: err.message });
    }

    if (messages.length === 0) {
      return reply.code(400).send({ error: 'no_messages_found' });
    }

    // If dry_run, return what would be imported
    if (dry_run) {
      const preview = messages.map(m => {
        const cat = categorizeContent(m.content);
        return { role: m.role, content: m.content.slice(0, 100), ...cat };
      });
      return { status: 'dry_run', message_count: messages.length, preview };
    }

    // Create memories from messages
    const now = Math.floor(Date.now() / 1000);
    const imported: any[] = [];
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      const cat = categorizeContent(msg.content);
      const id = crypto.randomUUID();
      try {
        db.prepare(
          'INSERT INTO memories (id, mind_id, category, key, content, tags, priority, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(
          id, mindId, cat.category, `import_${now}_${i}`,
          `[${msg.role}] ${msg.content}`, JSON.stringify(cat.tags), cat.priority, now, now
        );
        imported.push({ id, role: msg.role, category: cat.category, priority: cat.priority, content_preview: msg.content.slice(0, 80) });
      } catch (err: any) {
        // Skip duplicates or errors
      }
    }

    return {
      status: 'imported',
      message_count: messages.length,
      memories_created: imported.length,
      imported,
    };
  });

  // GET /import - Import UI (cookie auth, like /chat)
  app.get('/import', async (req: any, reply) => {
    const cookie = req.cookies?.['memory_session'];
    if (!cookie) return reply.redirect('/login?redirect=/import', 303);
    const { verifyToken } = await import('../db/index.js');
    const payload = verifyToken(cookie);
    if (!payload) return reply.redirect('/login?redirect=/import', 303);

    // Get user's minds for the dropdown
    const minds = listMinds(payload.userId);
    const mindOptions = minds.map((m: any) => `<option value="${m.id}">${escapeHtmlAttr(m.name)}</option>`).join('');

    const html = `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#0a0c10">
<link rel="manifest" href="/static/manifest.json">
<link rel="icon" type="image/svg+xml" href="/static/favicon.svg">
<link rel="apple-touch-icon" href="/static/apple-touch-icon.svg">
<title>📥 Import - Synapse</title>
<style>
  :root { --bg:#0a0c10; --fg:#e6e9ef; --muted:#8b94a3; --acc:#7c9cff; --acc2:#4ade80; --warn:#fbbf24; --err:#f87171; --code:#141923; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: var(--bg); color: var(--fg); font: 15px/1.5 -apple-system, BlinkMacSystemFont, sans-serif; max-width: 800px; margin: 0 auto; padding: 20px; }
  h1 { font-size: 1.5rem; margin-bottom: 8px; }
  h2 { font-size: 1.1rem; margin: 20px 0 8px; color: var(--acc); }
  .muted { color: var(--muted); font-size: 0.85em; }
  a { color: var(--acc); text-decoration: none; }
  textarea { width: 100%; height: 200px; background: var(--code); color: var(--fg); border: 1px solid #232834; border-radius: 8px; padding: 12px; font: 13px/1.4 monospace; resize: vertical; }
  input[type=file] { width: 100%; padding: 10px; background: var(--code); border: 1px solid #232834; border-radius: 8px; color: var(--fg); margin-bottom: 10px; }
  select { background: var(--code); color: var(--fg); border: 1px solid #232834; border-radius: 8px; padding: 8px 12px; font: inherit; }
  button { background: var(--acc); color: #0a0c10; border: none; padding: 10px 20px; border-radius: 8px; font-weight: 600; cursor: pointer; font-size: 1em; margin-right: 8px; }
  button.secondary { background: #232834; color: var(--fg); }
  button:disabled { opacity: 0.5; }
  .row { display: flex; gap: 10px; align-items: center; margin: 10px 0; flex-wrap: wrap; }
  #preview { background: var(--code); border: 1px solid #232834; border-radius: 8px; padding: 12px; margin-top: 12px; max-height: 400px; overflow-y: auto; display: none; }
  #preview.show { display: block; }
  .msg-preview { padding: 8px; margin-bottom: 4px; border-radius: 6px; font-size: 0.85em; }
  .msg-preview.human { background: rgba(124,156,255,0.1); }
  .msg-preview.agent { background: rgba(74,222,128,0.1); }
  .msg-preview .role { font-weight: 600; }
  .msg-preview .cat { font-size: 0.75em; color: var(--muted); margin-left: 8px; }
  #result { margin-top: 12px; padding: 12px; border-radius: 8px; display: none; }
  #result.success { background: rgba(74,222,128,0.1); border: 1px solid var(--acc2); }
  #result.error { background: rgba(248,113,113,0.1); border: 1px solid var(--err); }
  header { margin-bottom: 20px; }
  header a { font-size: 0.85em; }
</style>
</head>
<body>
<header>
  <h1>📥 Chat Import</h1>
  <p class="muted">Importiere Chat-Verläufe als Erinnerungen. <a href="/dashboard">← Dashboard</a> · <a href="/chat">Chat</a></p>
</header>

<h2>1. Inhalt einfügen</h2>
<div class="row">
  <label>Mind:</label>
  <select id="mind-select">
    ${mindOptions}
  </select>
  <select id="format">
    <option value="zai">z.ai (HTML Export)</option>
    <option value="text">Text (Human:/Agent:)</option>
    <option value="html">HTML (generic)</option>
    <option value="json">JSON</option>
  </select>
</div>

<textarea id="content" placeholder="Hier Chat-Verlauf einfügen...&#10;&#10;Human: Hallo&#10;Agent: Hi!&#10;Human: Was gibt es neues?&#10;Agent: ..."></textarea>

<div class="row" style="margin-top:10px">
  <input type="file" id="file-input" accept=".html,.htm,.json,.txt,.md">
</div>

<h2>2. Vorschau & Import</h2>
<div class="row">
  <button id="preview-btn" onclick="doPreview()">👁 Vorschau</button>
  <button id="import-btn" onclick="doImport()" disabled class="secondary">📥 Importieren</button>
</div>

<div id="preview"></div>
<div id="result"></div>

<script>
  var fileInput = document.getElementById('file-input');
  var contentEl = document.getElementById('content');
  var formatEl = document.getElementById('format');
  var mindSelect = document.getElementById('mind-select');
  var previewEl = document.getElementById('preview');
  var resultEl = document.getElementById('result');
  var importBtn = document.getElementById('import-btn');

  fileInput.addEventListener('change', function(e) {
    var file = e.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function(ev) {
      contentEl.value = ev.target.result;
      var ext = file.name.split('.').pop().toLowerCase();
      if (ext === 'html' || ext === 'htm') {
        // Auto-detect z.ai by checking for message-UUID pattern
        if (ev.target.result.includes('message-') && ev.target.result.includes('user-message')) {
          formatEl.value = 'zai';
        } else {
          formatEl.value = 'html';
        }
      }
      else if (ext === 'json') formatEl.value = 'json';
      else formatEl.value = 'text';
    };
    reader.readAsText(file);
  });

  function doPreview() {
    var content = contentEl.value.trim();
    if (!content) { alert('Bitte Inhalt einfügen'); return; }
    resultEl.style.display = 'none';
    previewEl.classList.add('show');
    previewEl.innerHTML = '<p class="muted">Lade Vorschau...</p>';

    fetch('/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: formatEl.value, content: content, dry_run: true, mind_id: mindSelect.value })
    }).then(function(r) { return r.json(); }).then(function(data) {
      if (data.error) {
        previewEl.innerHTML = '<p style="color:var(--err)">Fehler: ' + data.error + '</p>';
        return;
      }
      var html = '<p class="muted">' + data.message_count + ' Nachrichten gefunden. ' + data.preview.length + ' würden importiert:</p>';
      for (var i = 0; i < Math.min(data.preview.length, 50); i++) {
        var m = data.preview[i];
        html += '<div class="msg-preview ' + m.role + '"><span class="role">' + m.role + '</span><span class="cat">[' + m.category + ' / ' + m.priority + ']</span><br>' + escapeHtml(m.content) + '</div>';
      }
      if (data.preview.length > 50) html += '<p class="muted">... und ' + (data.preview.length - 50) + ' weitere</p>';
      previewEl.innerHTML = html;
      importBtn.disabled = false;
    }).catch(function(e) { previewEl.innerHTML = '<p style="color:var(--err)">Fehler: ' + e + '</p>'; });
  }

  function doImport() {
    var content = contentEl.value.trim();
    if (!content) return;
    importBtn.disabled = true;
    importBtn.textContent = 'Importiere...';

    fetch('/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: formatEl.value, content: content, dry_run: false, mind_id: mindSelect.value })
    }).then(function(r) { return r.json(); }).then(function(data) {
      if (data.error) {
        resultEl.className = 'error';
        resultEl.textContent = 'Fehler: ' + data.error;
      } else {
        resultEl.className = 'success';
        resultEl.innerHTML = '✅ ' + data.memories_created + ' Erinnerungen importiert!';
        previewEl.classList.remove('show');
      }
      resultEl.style.display = 'block';
      importBtn.textContent = '📥 Importieren';
    }).catch(function(e) {
      resultEl.className = 'error';
      resultEl.textContent = 'Fehler: ' + e;
      resultEl.style.display = 'block';
      importBtn.disabled = false;
      importBtn.textContent = '📥 Importieren';
    });
  }

  function escapeHtml(s) {
    var d = document.createElement('div');
    d.textContent = s;
    return d.innerHTML;
  }
</script>
</body>
</html>`;
    return reply.type('text/html').send(html);
  });
}
