import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireUser, requireMind } from '../lib/auth.js';
import { listMinds, storeMemory, writeAudit } from '../db/index.js';
import { detectLang, LANGUAGES } from '../lib/i18n.js';

const ImportSchema = z.object({
  format: z.enum(['html', 'json', 'text', 'zai']).default('text'),
  content: z.string().min(1).max(10000000),
  dry_run: z.boolean().default(false),
  mind_id: z.string().optional(),
});

// Escape for HTML attribute context
function escapeHtmlAttr(s: string): string {
  return String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// z.ai HTML parser: extracts chat messages from z.ai chat export
// z.ai structure has two layouts:
//   Layout 1 (older): <div class="flex w-full user-message" id="message-UUID"> with chat-user/chat-assistant
//   Layout 2 (newer): Messages are in markdown-prose divs, alternating user/agent
// Strategy: Find all chat-user and chat-assistant class positions
function parseZaiHtml(html: string): { role: string; content: string }[] {
  const messages: { role: string; content: string }[] = [];

  // Remove scripts, styles, SVGs to reduce noise
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<svg[\s\S]*?<\/svg>/gi, '')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, '')
    .replace(/<path[\s\S]*?<\/path>/gi, '');

  // Strategy: Split by message-UUID markers (most reliable)
  // Each message has id="message-UUID", role determined by user-message class nearby
  const msgRegex = /id="message-[a-f0-9-]+"/gi;
  const positions: { index: number; isUser: boolean }[] = [];
  let m;
  while ((m = msgRegex.exec(cleaned)) !== null) {
    // Check context around the UUID for user-message class
    const context = cleaned.slice(Math.max(0, m.index - 300), m.index + 100);
    const isUser = context.includes('user-message');
    positions.push({ index: m.index, isUser });
  }

  for (let i = 0; i < positions.length; i++) {
    const start = positions[i].index;
    const end = i + 1 < positions.length ? positions[i + 1].index : cleaned.length;
    const block = cleaned.slice(start, end);
    const role = positions[i].isUser ? 'human' : 'agent';

    let text = extractZaiContent(block, role);
    if (text && text.length > 10) {
      messages.push({ role, content: text });
    }
  }

  // Fallback: if no message-UUIDs, use chat-user/chat-assistant
  if (messages.length === 0) {
    const markers: { role: string; index: number }[] = [];
    const userRegex = /class="[^"]*chat-user[^"]*"/gi;
    while ((m = userRegex.exec(cleaned)) !== null) {
      markers.push({ role: 'human', index: m.index });
    }
    const agentRegex = /class="[^"]*chat-assistant[^"]*"/gi;
    while ((m = agentRegex.exec(cleaned)) !== null) {
      markers.push({ role: 'agent', index: m.index });
    }
    markers.sort((a, b) => a.index - b.index);

    for (let i = 0; i < markers.length; i++) {
      const start = markers[i].index;
      const end = i + 1 < markers.length ? markers[i + 1].index : cleaned.length;
      const block = cleaned.slice(start, end);
      let text = extractZaiContent(block, markers[i].role);
      if (text && text.length > 10) {
        messages.push({ role: markers[i].role, content: text });
      }
    }
  }

  return messages;
}

function extractZaiContent(block: string, role: string): string {
  let text = '';

  // For user messages: find rounded-xl p-3 container and capture EVERYTHING until its closing div
  if (role === 'human') {
    // Match the content div and capture everything inside (non-greedy won't work for nested divs)
    // Use a more aggressive approach: find the p-3 div, then take everything until the next major boundary
    const p3Match = block.match(/class="[^"]*rounded-xl[^"]*p-3[^"]*"[^>]*>([\s\S]*?)(?:<\/div>\s*<\/div>\s*<\/div>|<\/div>\s*<div\s+class="flex)/i);
    if (p3Match) {
      text = p3Match[1];
    } else {
      // Fallback: take everything between p-3 div and the next action buttons
      const p3Start = block.indexOf('rounded-xl');
      if (p3Start >= 0) {
        const afterP3 = block.slice(p3Start);
        const contentStart = afterP3.indexOf('>') + 1;
        // Find the end: look for the actions/buttons area
        const endMarkers = ['class="flex gap-1.5', 'class=" flex gap-1.5', 'data-tooltip-trigger', 'aria-label="Copy"'];
        let endIdx = afterP3.length;
        for (const marker of endMarkers) {
          const idx = afterP3.indexOf(marker, contentStart);
          if (idx > 0 && idx < endIdx) endIdx = idx;
        }
        text = afterP3.slice(contentStart, endIdx);
      }
    }
  }

  // For agent messages: find ALL markdown-prose content and collect everything
  if (role === 'agent' || !text) {
    // Agent messages can have multiple markdown-prose sections (headings, lists, code blocks)
    // Collect all text between chat-assistant (or message start) and the next message
    const proseMatches = block.matchAll(/class="[^"]*markdown-prose[^"]*"[^>]*>([\s\S]*?)<\/div>/gi);
    const parts: string[] = [];
    for (const pm of proseMatches) {
      // Skip chat-user's markdown-prose for agent messages
      if (role === 'agent') {
        const beforeProse = block.slice(0, pm.index);
        if (beforeProse.includes('chat-user') && !beforeProse.includes('chat-assistant')) continue;
      }
      parts.push(pm[1]);
    }
    if (parts.length > 0) {
      text = parts.join('\n\n');
    }
  }

  // Fallback: use entire block but stop at action buttons
  if (!text) {
    // Cut off at common UI element boundaries
    const cutMarkers = ['class="flex gap-1.5', 'data-tooltip-trigger', 'aria-label="Copy"', 'class=" flex gap-1.5'];
    let cutIdx = block.length;
    for (const marker of cutMarkers) {
      const idx = block.indexOf(marker);
      if (idx > 0 && idx < cutIdx) cutIdx = idx;
    }
    text = block.slice(0, cutIdx);
  }

  return cleanZaiText(text);
}

function cleanZaiText(text: string): string {
  return text
    .replace(/<[^>]+>/g, '\n')
    .replace(/<!---->/g, '')
    .replace(/<!--[^>]*-->/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&[a-z]+;/gi, '')
    .split('\n')
    .filter(l => {
      const t = l.trim();
      if (!t) return false;
      if (t.length < 2) return false;
      if (/^(Copy|Retry|Edit|Share|Loading|Regenerate|Like|Dislike)$/i.test(t)) return false;
      return true;
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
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
      // Determine role from the line prefix, not from the captured content
      const lineLower = line.toLowerCase();
      currentRole = (lineLower.startsWith('human') || lineLower.startsWith('user')) ? 'human' : 'agent';
      currentContent = roleMatch[1] || '';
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
// Pattern-matching uses both English and German keywords for broad coverage.
// This is intentionally simple heuristics — not NLP — to avoid external dependencies.
function categorizeContent(content: string): { category: string; tags: string[]; priority: string } {
  const lower = content.toLowerCase();
  let category = 'note';
  let priority = 'normal';
  const tags: string[] = ['imported'];

  if (lower.match(/todo|to.do|aufgabe|muss|soll|nächst|next.step|task|action.item/)) { category = 'project'; tags.push('todo'); priority = 'high'; }
  else if (lower.match(/fehler|bug|kaputt|funktionierte nicht|broken|error|crash|fail/)) { category = 'mistake'; tags.push('bug'); }
  else if (lower.match(/ich bin|ich heiße|my name|i am|i'm|identität|identity/)) { category = 'identity'; priority = 'critical'; }
  else if (lower.match(/mag nicht|bevorzugt|will nicht|soll immer|prefer|don't.like|always|never/)) { category = 'preference'; priority = 'high'; }
  else if (lower.match(/server|docker|api|ssh|nginx|port|config|deploy|kubernetes|terraform/)) { category = 'project'; tags.push('infra'); }
  else if (lower.match(/gelernt|erkenntnis|wichtig|merke|learned|insight|important|remember|note.to.self/)) { category = 'skill'; tags.push('learning'); }
  else if (lower.match(/fühle|emotion|stolz|frustriert|angst|freue|feel|proud|frustrated|anxious|happy|excited/)) { category = 'context'; tags.push('emotion'); }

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
      const minds = await listMinds(userId);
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

    // Create memories from messages using storeMemory() for proper validation,
    // audit logging, webhook notifications, and embedding generation.
    // Batched in transactions of 50 for performance (reduces fsync calls ~50x).
    const BATCH_SIZE = 50;
    const now = Math.floor(Date.now() / 1000);
    const imported: any[] = [];
<<<<<<< HEAD
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      const cat = categorizeContent(msg.content);
      try {
        // storeMemory validates category, priority, source, confidence
        const result = await storeMemory(mindId, {
          category: cat.category,
          key: `import_${now}_${i}`,
          content: `[${msg.role}] ${msg.content}`,
          tags: cat.tags,
          priority: cat.priority as any,
          source: 'import',
        });

        // Audit logging (consistent with POST /memory)
        await writeAudit(mindId, {
          action: result.updated ? 'memory.updated' : 'memory.stored',
          target_id: result.id,
          details: {
            category: cat.category,
            key: `import_${now}_${i}`,
            source: 'import',
            priority: cat.priority,
          },
          actor: 'human',
        });
=======

    for (let batchStart = 0; batchStart < messages.length; batchStart += BATCH_SIZE) {
      const batch = messages.slice(batchStart, batchStart + BATCH_SIZE);
      const insertBatch = db.transaction(() => {
        for (let i = 0; i < batch.length; i++) {
          const msg = batch[i];
          const globalIdx = batchStart + i;
          const cat = categorizeContent(msg.content);
          try {
            // storeMemory validates category, priority, source, confidence
            const result = storeMemory(mindId, {
              category: cat.category,
              key: `import_${now}_${globalIdx}`,
              content: `[${msg.role}] ${msg.content}`,
              tags: cat.tags,
              priority: cat.priority as any,
              source: 'import',
            });
>>>>>>> a97fde903f4f4935205a950e71a00b22e547cc4d

            // Audit logging (consistent with POST /memory)
            writeAudit(mindId, {
              action: result.updated ? 'memory.updated' : 'memory.stored',
              target_id: result.id,
              details: {
                category: cat.category,
                key: `import_${now}_${globalIdx}`,
                source: 'import',
                priority: cat.priority,
              },
              actor: 'human',
            });

            imported.push({ id: result.id, role: msg.role, category: cat.category, priority: cat.priority, content_preview: msg.content.slice(0, 80) });
          } catch (err: any) {
            // Skip duplicates or validation errors — transaction continues
          }
        }
      });
      insertBatch();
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
    const lang = detectLang(req);
    const dir = LANGUAGES[lang]?._rtl ? 'rtl' : 'ltr';
    const minds = await listMinds(payload.userId);
    const mindOptions = minds.map((m: any) => `<option value="${m.id}">${escapeHtmlAttr(m.name)}</option>`).join('');

    const html = `<!doctype html>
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
  a:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
</style>
</head>
<body>
<a href="#content" class="sr-only" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">Skip to import form</a>
<header>
  <h1>📥 Chat Import</h1>
  <p class="muted">Import chat histories as memories. <a href="/dashboard">← Dashboard</a> · <a href="/chat">Chat</a></p>
</header>

<h2 id="content">1. Paste content</h2>
<div class="row">
  <label for="mind-select">Mind:</label>
  <select id="mind-select" aria-label="Select mind">
    ${mindOptions}
  </select>
  <label for="format-select" class="sr-only" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">Format</label>
  <select id="format-select" aria-label="Import format">
    <option value="zai">z.ai (HTML Export)</option>
    <option value="text">Text (Human:/Agent:)</option>
    <option value="html">HTML (generic)</option>
    <option value="json">JSON</option>
  </select>
</div>

<textarea id="content" placeholder="Paste chat history here...&#10;&#10;Human: Hallo&#10;Agent: Hi!&#10;Human: Was gibt es neues?&#10;Agent: ..."></textarea>

<div class="row" style="margin-top:10px">
  <input type="file" id="file-input" accept=".html,.htm,.json,.txt,.md">
</div>

<h2>2. Preview & Import</h2>
<div class="row">
  <button id="preview-btn" onclick="doPreview()">👁 Preview</button>
  <button id="import-btn" onclick="doImport()" disabled class="secondary">📥 Import</button>
</div>

<div id="preview"></div>
<div id="result"></div>

<script>
  var fileInput = document.getElementById('file-input');
  var contentEl = document.getElementById('content');
  var formatEl = document.getElementById('format-select');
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
      var text = ev.target.result;
      var ext = file.name.split('.').pop().toLowerCase();
      // Auto-detect format based on content
      if (text.includes('user-message') || text.includes('chat-assistant') || text.includes('chat-user') || text.includes('message-[a-f0-9')) {
        formatEl.value = 'zai';
      } else if (ext === 'json' || text.trim().startsWith('{') || text.trim().startsWith('[')) {
        formatEl.value = 'json';
      } else if (text.includes('<html') || text.includes('<!DOCTYPE') || text.includes('<div')) {
        formatEl.value = 'html';
      } else {
        formatEl.value = 'text';
      }
    };
    reader.readAsText(file);
  });

  function doPreview() {
    var content = contentEl.value.trim();
    if (!content) { alert('Please paste content first'); return; }
    resultEl.style.display = 'none';
    previewEl.classList.add('show');
    previewEl.innerHTML = '<p class="muted">Loading preview...</p>';

    fetch('/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: formatEl.value, content: content, dry_run: true, mind_id: mindSelect.value })
    }).then(function(r) {
      if (!r.ok) {
        return r.text().then(function(t) {
          if (t.includes('413') || t.includes('Request Entity Too Large')) {
            throw new Error('File too large (max 10MB). Please use a smaller export.');
          }
          throw new Error('Server error ' + r.status + ': ' + t.substring(0, 200));
        });
      }
      return r.json();
    }).then(function(data) {
      if (data.error) {
        previewEl.innerHTML = '<p style="color:var(--err)">Error: ' + escapeHtml(String(data.error)) + '</p>';
        return;
      }
      var html = '<p class="muted">' + data.message_count + ' messages found. ' + data.preview.length + ' would be imported:</p>';
      for (var i = 0; i < Math.min(data.preview.length, 50); i++) {
        var m = data.preview[i];
        html += '<div class="msg-preview ' + m.role + '"><span class="role">' + m.role + '</span><span class="cat">[' + m.category + ' / ' + m.priority + ']</span><br>' + escapeHtml(m.content) + '</div>';
      }
      if (data.preview.length > 50) html += '<p class="muted">... and ' + (data.preview.length - 50) + ' more</p>';
      previewEl.innerHTML = html;
      importBtn.disabled = false;
    }).catch(function(e) { previewEl.innerHTML = '<p style="color:var(--err)">Error: ' + escapeHtml(String(e)) + '</p>'; });
  }

  function doImport() {
    var content = contentEl.value.trim();
    if (!content) return;
    importBtn.disabled = true;
    importBtn.textContent = 'Importing...';

    fetch('/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: formatEl.value, content: content, dry_run: false, mind_id: mindSelect.value })
    }).then(function(r) {
      if (!r.ok) {
        return r.text().then(function(t) {
          if (t.includes('413') || t.includes('Request Entity Too Large')) {
            throw new Error('Datei zu groß (max 10MB).');
          }
          throw new Error('Server error ' + r.status);
        });
      }
      return r.json();
    }).then(function(data) {
      if (data.error) {
        resultEl.className = 'error';
        resultEl.textContent = 'Error: ' + data.error;
      } else {
        resultEl.className = 'success';
        resultEl.innerHTML = '✅ ' + escapeHtml(String(data.memories_created)) + ' memories imported!';
        previewEl.classList.remove('show');
      }
      resultEl.style.display = 'block';
      importBtn.textContent = '📥 Import';
    }).catch(function(e) {
      resultEl.className = 'error';
      resultEl.textContent = 'Error: ' + e;
      resultEl.style.display = 'block';
      importBtn.disabled = false;
      importBtn.textContent = '📥 Import';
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
