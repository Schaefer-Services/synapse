import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireMind } from '../lib/auth.js';
import { db } from '../db/index.js';

const ImportSchema = z.object({
  format: z.enum(['html', 'json', 'text']).default('text'),
  content: z.string().min(1).max(500000),
  dry_run: z.boolean().default(false),
});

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
  app.post('/import', async (req: any, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind;

    const parsed = ImportSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.issues });
    }

    const { format, content, dry_run } = parsed.data;

    // Parse based on format
    let messages: { role: string; content: string }[] = [];
    try {
      if (format === 'html') messages = parseHtml(content);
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
          id, mind.mind_id, cat.category, `import_${now}_${i}`,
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

  // GET /import - Help page
  app.get('/import', async (req, reply) => {
    reply.type('text/html').send(`<!doctype html>
<html><head><title>Import - Synapse</title>
<style>body{background:#0a0c10;color:#e6e9ef;font:15px/1.6 sans-serif;padding:40px;max-width:800px;margin:auto}</style>
</head><body>
<h1>📥 Chat Import</h1>
<p>Import chat exports as memories.</p>
<h2>POST /import</h2>
<pre>curl -X POST -H "Authorization: Bearer $MIND_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"format":"text","content":"Human: Hallo\\nAgent: Hi!","dry_run":false}' \\
  https://synapse.schaefer.zone/import</pre>
<h3>Formats</h3>
<ul>
<li><code>html</code> - Parses HTML chat export (extracts div/p/span blocks)</li>
<li><code>json</code> - JSON array of {role, content} objects</li>
<li><code>text</code> - Plain text with "Human:" / "Agent:" prefixes</li>
</ul>
<h3>Options</h3>
<ul>
<li><code>dry_run: true</code> - Preview what would be imported without creating memories</li>
<li><code>dry_run: false</code> (default) - Create memories</li>
</ul>
<p>Memories are auto-categorized: project, identity, preference, mistake, skill, context, note.</p>
</body></html>`);
  });
}
