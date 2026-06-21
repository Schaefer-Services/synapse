/**
 * Chat API routes.
 *
 * For LLMs (Mind Key auth):
 *   GET  /chat/poll?since=ID    – Poll for new human messages
 *   POST /chat/reply             – Agent sends a reply
 *
 * For Humans (JWT/cookie auth, via admin UI):
 *   GET  /chat/history           – Full chat history
 *   GET  /chat/unread            – Unread count
 *   POST /chat/send              – Human sends a message
 *
 * The chat page itself is served at GET /chat (HTML).
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  sendChatMessage, pollChatMessages, getChatHistory, getUnreadCount,
  searchChatMessages,
} from '../db/index.js';
import { sendPushNotification } from './push.js';
import { requireMind, requireUser } from '../lib/auth.js';

// In-memory heartbeat tracker (last poll time per mind)
const heartbeats = new Map<string, number>(); // mind_id → epoch seconds

const SendSchema = z.object({
  content: z.string().min(1).max(10000),
  reply_to_id: z.number().int().positive().optional(),
  since_id: z.number().int().positive().optional(),
});

const ReplySchema = z.object({
  content: z.string().min(1).max(10000),
  reply_to_id: z.number().int().positive().optional(),
});

function escapeHtml(s: string): string {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export default async function (app: FastifyInstance) {

  // ===== LLM endpoints (Mind Key auth) =====

  // GET /chat/poll?since=ID – Agent polls for new human messages
  app.get('/chat/poll', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    // Update heartbeat
    heartbeats.set(mind.id, Math.floor(Date.now() / 1000));

    const sinceId = parseInt((req.query as any).since || '0', 10);
    const messages = pollChatMessages(mind.user_id, 'human', sinceId);

    return {
      messages,
      count: messages.length,
      hint: messages.length > 0
        ? '📬 You have new messages from the user. Read and respond to them.'
        : 'No new messages.',
    };
  });

  // GET /chat/status – Human checks if agent is online (based on heartbeat)
  // Returns: online (green < 60s), idle (yellow < 180s), offline (red > 180s)
  app.get('/chat/status', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = (req as any).userId;

    // Find minds for this user and check their heartbeats
    const { listMinds } = await import('../db/index.js');
    const minds = listMinds(userId);
    let lastSeen = 0;
    for (const m of minds) {
      const hb = heartbeats.get(m.id) || 0;
      if (hb > lastSeen) lastSeen = hb;
    }

    const now = Math.floor(Date.now() / 1000);
    const ago = lastSeen > 0 ? now - lastSeen : -1;
    let status = 'offline';
    let color = '#f87171'; // red
    if (ago >= 0 && ago < 60) { status = 'online'; color = '#4ade80'; } // green
    else if (ago >= 0 && ago < 180) { status = 'idle'; color = '#fbbf24'; } // yellow

    return {
      status,
      color,
      last_seen: lastSeen,
      seconds_ago: ago,
      text: ago < 0 ? 'never' : (ago < 60 ? `${ago}s ago` : `${Math.floor(ago/60)}m ago`),
    };
  });

  // POST /chat/reply – Agent sends a reply
  app.post('/chat/reply', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const parsed = ReplySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body' });
    }

    const msg = sendChatMessage(mind.user_id, parsed.data.content, 'agent', parsed.data.reply_to_id);
    // Send push notification to human (if subscribed)
    sendPushNotification(mind.user_id, '🧠 Synapse Chat', parsed.data.content.slice(0, 100));
    return reply.send({ status: 'sent', message: msg });
  });

  // ===== Human endpoints (JWT/cookie auth) =====

  // GET /chat – Chat page (HTML, PWA-ready)
  app.get('/chat', async (req, reply) => {
    const cookie = (req as any).cookies?.['memory_session'];
    if (!cookie) return reply.redirect('/login?redirect=/chat', 303);
    const { verifyToken } = await import('../db/index.js');
    const payload = verifyToken(cookie);
    if (!payload) return reply.redirect('/login?redirect=/chat', 303);
    (req as any).userId = payload.userId;

    const history = getChatHistory(payload.userId, 200);
    const unread = getUnreadCount(payload.userId, 'agent');

    const messagesHtml = history.map((m: any) => {
      const isHuman = m.role === 'human';
      const time = new Date(m.created_at * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
      const quotedHtml = m.reply_to_id && m.quoted_content
        ? `<div class="quoted-msg"><b>${m.quoted_role === 'human' ? 'You' : 'AI'}:</b> ${escapeHtml(m.quoted_content.slice(0, 100))}</div>`
        : '';
      const safeContent = escapeHtml(m.content.slice(0, 80)).replace(/'/g, '&#39;');
      return `<div class="msg ${isHuman ? 'human' : 'agent'}" data-id="${m.id}" data-content="${safeContent}" data-role="${m.role}">
        ${quotedHtml}
        <div class="bubble">${escapeHtml(m.content)}</div>
        <div class="meta">${isHuman ? 'You' : 'AI'} · ${time} <button class="quote-btn" onclick="quoteMessage(this)">↩ zitieren</button></div>
      </div>`;
    }).join('');

    const html = `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<meta name="theme-color" content="#0a0c10">
<link rel="manifest" href="/static/manifest.json">
<link rel="icon" type="image/svg+xml" href="/static/favicon.svg">
<link rel="apple-touch-icon" href="/static/apple-touch-icon.svg">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black">
<title>🧠 Synapse Chat</title>
<style>
  :root { --bg:#0a0c10; --fg:#e6e9ef; --muted:#8b94a3; --acc:#7c9cff; --acc2:#4ade80; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: var(--bg); color: var(--fg); font: 15px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; height: 100vh; display: flex; flex-direction: column; }
  header { background: #11141c; padding: 12px 20px; border-bottom: 1px solid #232834; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  header .brand { font-weight: 700; font-size: 1.1em; }
  header .brand span { color: var(--acc); }
  header .badge { background: var(--err); color: #fff; border-radius: 10px; padding: 1px 8px; font-size: 0.75em; display: none; }
  header .badge.show { display: inline-block; }
  header .status-led { width: 10px; height: 10px; border-radius: 50%; background: #f87171; display: inline-block; margin-left: 8px; transition: background 0.3s; }
  header .status-led.online { background: #4ade80; box-shadow: 0 0 6px #4ade80; }
  header .status-led.idle { background: #fbbf24; }
  header .status-text { font-size: 0.75em; color: var(--muted); }
  header a { color: var(--muted); text-decoration: none; font-size: 0.85em; margin-left: auto; min-height: 44px; display: inline-flex; align-items: center; }
  #push-btn { background: none; border: 1px solid #232834; color: var(--muted); padding: 8px 12px; border-radius: 8px; cursor: pointer; font-size: 0.85em; min-height: 44px; min-width: 44px; display: inline-flex; align-items: center; justify-content: center; -webkit-tap-highlight-color: transparent; touch-action: manipulation; position: relative; z-index: 100; }
  #messages { flex: 1; overflow-y: auto; padding: 16px 20px; display: flex; flex-direction: column; gap: 8px; }
  .msg { max-width: 80%; display: flex; flex-direction: column; }
  .msg.human { align-self: flex-end; align-items: flex-end; }
  .msg.agent { align-self: flex-start; }
  .bubble { padding: 10px 14px; border-radius: 14px; word-wrap: break-word; white-space: pre-wrap; }
  .msg.human .bubble { background: var(--acc); color: #0a0c10; border-bottom-right-radius: 4px; }
  .msg.agent .bubble { background: #1a2030; color: var(--fg); border-bottom-left-radius: 4px; }
  .meta { font-size: 0.72em; color: var(--muted); margin-top: 3px; }
  #input-bar { background: #11141c; padding: 12px 20px; border-top: 1px solid #232834; display: flex; gap: 10px; }
  #msg-input { flex: 1; background: var(--bg); color: var(--fg); border: 1px solid #232834; padding: 10px 14px; border-radius: 10px; font: inherit; resize: none; max-height: 120px; }
  #send-btn { background: var(--acc); color: #0a0c10; border: none; padding: 0 20px; border-radius: 10px; font-weight: 600; cursor: pointer; font-size: 1em; }
  #send-btn:disabled { opacity: 0.5; }
  .quote-btn { background: none; border: none; color: var(--muted); cursor: pointer; font-size: 0.7em; padding: 2px 6px; opacity: 0; transition: opacity 0.2s; }
  .msg:hover .quote-btn { opacity: 1; }
  .quote-preview { background: #11141c; padding: 8px 14px; border-left: 3px solid var(--acc); margin-bottom: 4px; font-size: 0.85em; color: var(--muted); display: none; position: relative; }
  .quote-preview.show { display: block; }
  .quote-preview .cancel { position: absolute; right: 8px; top: 8px; cursor: pointer; color: var(--err); font-size: 1.2em; }
  .quoted-msg { border-left: 3px solid var(--muted); padding: 4px 8px; margin-bottom: 4px; font-size: 0.85em; color: var(--muted); background: rgba(255,255,255,0.03); border-radius: 4px; max-height: 60px; overflow: hidden; }
</style>
</head>
<body>
<header>
  <div class="brand">🧠 <span>Synapse</span> Chat</div>
  <span class="status-led" id="status-led"></span>
  <span class="status-text" id="status-text">offline</span>
  <span class="badge" id="unread-badge">0</span>
  <button id="push-btn">🔔 Push</button>
  <a href="/dashboard">← Dashboard</a>
</header>
<div id="messages">${messagesHtml}</div>
<div id="quote-preview" class="quote-preview"><span id="quote-text"></span><span class="cancel" onclick="cancelQuote()">✕</span></div>
<div id="input-bar">
  <textarea id="msg-input" rows="1" placeholder="Nachricht an die AI..." autofocus></textarea>
  <button id="send-btn" onclick="sendMessage()">Senden</button>
</div>
<script>
  const messagesEl = document.getElementById('messages');
  const inputEl = document.getElementById('msg-input');
  const sendBtn = document.getElementById('send-btn');
  const badgeEl = document.getElementById('unread-badge');
  let lastId = ${history.length > 0 ? history[history.length - 1].id : 0};
  let replyToId = null;

  // Quote functions
  function quoteMessage(btn) {
    var msgEl = btn.closest('.msg');
    if (!msgEl) return;
    replyToId = parseInt(msgEl.dataset.id, 10);
    var content = msgEl.dataset.content || '';
    var role = msgEl.dataset.role || 'agent';
    var preview = document.getElementById('quote-preview');
    var text = document.getElementById('quote-text');
    text.textContent = (role === 'human' ? 'You' : 'AI') + ': ' + content;
    preview.classList.add('show');
    inputEl.focus();
  }

  function cancelQuote() {
    replyToId = null;
    document.getElementById('quote-preview').classList.remove('show');
  }

  // Auto-scroll to bottom
  messagesEl.scrollTop = messagesEl.scrollHeight;

  // Send on Enter (without Shift)
  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  // Auto-resize textarea
  inputEl.addEventListener('input', () => {
    inputEl.style.height = 'auto';
    inputEl.style.height = Math.min(inputEl.scrollHeight, 120) + 'px';
  });

  async function sendMessage() {
    const content = inputEl.value.trim();
    if (!content) return;
    inputEl.value = '';
    inputEl.style.height = 'auto';
    sendBtn.disabled = true;
    const currentReplyTo = replyToId;
    cancelQuote();

    // Optimistic UI: show message immediately
    const msgEl = document.createElement('div');
    msgEl.className = 'msg human';
    msgEl.innerHTML = '<div class="bubble">' + escapeHtml(content) + '</div><div class="meta">You · jetzt</div>';
    messagesEl.appendChild(msgEl);
    messagesEl.scrollTop = messagesEl.scrollHeight;

    try {
      const body = { content };
      if (currentReplyTo) body.reply_to_id = currentReplyTo;
      const res = await fetch('/chat/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (data.id) lastId = Math.max(lastId, data.id);
    } catch (e) {
      msgEl.querySelector('.bubble').style.opacity = '0.5';
      msgEl.querySelector('.meta').textContent = 'Fehler beim Senden';
    }
    sendBtn.disabled = false;
    inputEl.focus();
  }

  // Poll for new agent messages every 3 seconds
  async function poll() {
    try {
      const res = await fetch('/chat/history?since=' + lastId + '&limit=50', {
        headers: { 'Accept': 'application/json' },
      });
      const data = await res.json();
      if (data.messages && data.messages.length > 0) {
        for (const msg of data.messages) {
          if (msg.role === 'agent' && msg.id > lastId) {
            const msgEl = document.createElement('div');
            msgEl.className = 'msg agent';
            msgEl.dataset.id = msg.id;
            msgEl.dataset.content = escapeHtml(msg.content.slice(0, 80));
            msgEl.dataset.role = 'agent';
            const time = new Date(msg.created_at * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
            const quotedHtml = msg.reply_to_id && msg.quoted_content
              ? '<div class="quoted-msg"><b>You:</b> ' + escapeHtml(msg.quoted_content.slice(0, 100)) + '</div>'
              : '';
            msgEl.innerHTML = quotedHtml + '<div class="bubble">' + escapeHtml(msg.content) + '</div><div class="meta">AI · ' + time + ' <button class="quote-btn" onclick="quoteMessage(this)">↩ zitieren</button></div>';
            messagesEl.appendChild(msgEl);
            lastId = Math.max(lastId, msg.id);

            // Browser notification
            if (Notification.permission === 'granted') {
              new Notification('🧠 Synapse Chat', { body: msg.content.slice(0, 100) });
            }
          }
        }
        messagesEl.scrollTop = messagesEl.scrollHeight;
        updateBadge();
      }
    } catch (e) {}
  }

  async function updateBadge() {
    try {
      const res = await fetch('/chat/unread');
      const data = await res.json();
      const count = data.agent || 0;
      if (count > 0) {
        badgeEl.textContent = count;
        badgeEl.classList.add('show');
      } else {
        badgeEl.classList.remove('show');
      }
    } catch (e) {}
  }

  function escapeHtml(s) {
    const div = document.createElement('div');
    div.textContent = s;
    return div.innerHTML;
  }

  // Request notification permission
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission();
  }

  // Check agent online status every 10 seconds
  async function checkStatus() {
    try {
      const res = await fetch('/chat/status');
      const data = await res.json();
      const led = document.getElementById('status-led');
      const text = document.getElementById('status-text');
      led.className = 'status-led ' + data.status;
      text.textContent = data.status === 'online' ? 'online' : data.text;
    } catch (e) {}
  }

  // Start polling
  setInterval(poll, 3000);
  setInterval(checkStatus, 10000);
  poll(); // initial
  checkStatus();
  updateBadge();

  // ===== PWA + Push Notifications =====
  var pushSubscribed = false;

  // Register Service Worker (for PWA + Push)
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/static/sw.js').then(function(reg) {
      return reg.pushManager.getSubscription();
    }).then(function(sub) {
      if (sub) { pushSubscribed = true; updatePushBtn(); }
    }).catch(function(err) { console.log('SW reg failed', err); });
  }

  function updatePushBtn() {
    var btn = document.getElementById('push-btn');
    if (!btn) return;
    if (pushSubscribed) {
      btn.textContent = '🔔 Push ✓';
      btn.style.color = '#4ade80';
      btn.style.borderColor = '#4ade80';
    } else {
      btn.textContent = '🔔 Push';
      btn.style.color = '';
      btn.style.borderColor = '';
    }
  }

  function togglePush() {
    if (pushSubscribed) {
      navigator.serviceWorker.ready.then(function(reg) {
        return reg.pushManager.getSubscription();
      }).then(function(sub) {
        if (sub) { sub.unsubscribe(); return fetch('/push/unsubscribe', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({endpoint:sub.endpoint})}); }
      }).then(function() {
        pushSubscribed = false;
        updatePushBtn();
      }).catch(function(e) { console.error('unsub error', e); });
      return;
    }
    Notification.requestPermission().then(function(perm) {
      if (perm !== 'granted') { alert('Push-Berechtigung verweigert'); return; }
      fetch('/push/vapid-public-key').then(function(r) { return r.json(); }).then(function(data) {
        var key = urlBase64ToUint8Array(data.publicKey);
        return navigator.serviceWorker.ready;
      }).then(function(reg) {
        return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      }).then(function(sub) {
        return fetch('/push/subscribe', {
          method: 'POST', headers: {'Content-Type':'application/json'},
          body: JSON.stringify({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } })
        });
      }).then(function() {
        pushSubscribed = true;
        updatePushBtn();
        return fetch('/push/test', { method: 'POST' });
      }).catch(function(e) { console.error('sub error', e); alert('Push Fehler: ' + e.message); });
    });
  }

  function urlBase64ToUint8Array(base64String) {
    var padding = '='.repeat((4 - base64String.length % 4) % 4);
    var base64 = (base64String + padding).replace(/\\-/g, '+').replace(/_/g, '/');
    var raw = atob(base64);
    var arr = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
    return arr;
  }

  // Push button click handler (addEventListener for iOS compatibility)
  var pushBtn = document.getElementById('push-btn');
  if (pushBtn) {
    pushBtn.addEventListener('click', function(e) {
      e.preventDefault();
      togglePush();
    });
  }
</script>
</body>
</html>`;
    return reply.type('text/html').send(html);
  });

  // POST /chat/send – Human sends a message (JSON API)
  // Returns the sent message + any new agent messages since the given since_id
  app.post('/chat/send', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = (req as any).userId;

    const parsed = SendSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body' });
    }

    const msg = sendChatMessage(userId, parsed.data.content, 'human', parsed.data.reply_to_id);
    
    // Also return any new agent messages since since_id (if provided)
    const sinceId = parseInt((req.body as any)?.since_id || '0', 10);
    let newAgentMessages: any[] = [];
    if (sinceId > 0) {
      newAgentMessages = getChatHistory(userId, 50, sinceId).filter((m: any) => m.role === 'agent');
    }
    
    return reply.send({ status: 'sent', ...msg, new_agent_messages: newAgentMessages });
  });

  // GET /chat/history?since=ID&limit=N&q=searchterm
  app.get('/chat/history', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = (req as any).userId;
    const q = (req.query as any).q;
    if (q) {
      const messages = searchChatMessages(userId, q, 100);
      return { messages, count: messages.length, query: q };
    }
    const sinceId = parseInt((req.query as any).since || '0', 10);
    const limit = parseInt((req.query as any).limit || '100', 10);
    const messages = getChatHistory(userId, limit, sinceId);
    return { messages, count: messages.length };
  });

  // GET /chat/unread
  app.get('/chat/unread', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = (req as any).userId;
    const agentUnread = getUnreadCount(userId, 'agent');
    const humanUnread = getUnreadCount(userId, 'human');
    return { agent: agentUnread, human: humanUnread };
  });

  // ===== File Upload/Download =====

  // POST /chat/upload - Human uploads files (multipart/form-data)
  // Creates a message with files attached
  app.post('/chat/upload', async (req: any, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = (req as any).userId;

    const data = await req.file();
    if (!data) {
      // Try multiple files
      const files = await req.saveRequestFiles({ limits: { fileSize: 10 * 1024 * 1024 } });
      if (!files || files.length === 0) {
        return reply.code(400).send({ error: 'no_files' });
      }

      // Create message with text if provided
      const text = (req.body as any)?.text || '📁 Datei-Upload';
      const msg = sendChatMessage(userId, text, 'human');

      // Save each file
      const fileInfos: any[] = [];
      const { db } = await import('../db/index.js');
      for (const f of files) {
        const fileBuffer = await import('fs').then(fs => fs.promises.readFile(f.filepath));
        const now = Math.floor(Date.now() / 1000);
        const result = db.prepare(
          'INSERT INTO chat_files (message_id, filename, mime_type, file_size, file_data, created_at) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(msg.id, f.filename, f.mimetype, f.filesize, fileBuffer, now);
        fileInfos.push({ id: result.lastInsertRowid, filename: f.filename, size: f.filesize, mime: f.mimetype });
        // Clean up temp file
        await import('fs').then(fs => fs.promises.unlink(f.filepath).catch(() => {}));
      }

      return reply.send({ status: 'sent', ...msg, files: fileInfos });
    }

    // Single file
    const fileBuffer = await data.toBuffer();
    if (fileBuffer.length > 10 * 1024 * 1024) {
      return reply.code(413).send({ error: 'file_too_large', max: '10MB' });
    }

    const text = (req.body as any)?.text || '📁 ' + data.filename;
    const msg = sendChatMessage(userId, text, 'human');

    const now = Math.floor(Date.now() / 1000);
    const { db } = await import('../db/index.js');
    const result = db.prepare(
      'INSERT INTO chat_files (message_id, filename, mime_type, file_size, file_data, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(msg.id, data.filename, data.mimetype, fileBuffer.length, fileBuffer, now);

    return reply.send({ status: 'sent', ...msg, files: [{ id: result.lastInsertRowid, filename: data.filename, size: fileBuffer.length, mime: data.mimetype }] });
  });

  // POST /chat/reply-with-file - Agent sends reply with file attachment (Mind Key)
  app.post('/chat/reply-with-file', async (req: any, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = (req as any).mind;

    const data = await req.file();
    if (!data) return reply.code(400).send({ error: 'no_file' });

    const fileBuffer = await data.toBuffer();
    const text = (req.body as any)?.content || '📁 ' + data.filename;
    const msg = sendChatMessage(mind.user_id, text, 'agent');

    const now = Math.floor(Date.now() / 1000);
    const { db } = await import('../db/index.js');
    const result = db.prepare(
      'INSERT INTO chat_files (message_id, filename, mime_type, file_size, file_data, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(msg.id, data.filename, data.mimetype, fileBuffer.length, fileBuffer, now);

    return reply.send({ status: 'sent', ...msg, files: [{ id: result.lastInsertRowid, filename: data.filename, size: fileBuffer.length }] });
  });

  // GET /chat/file/:id - Download a file
  app.get<{ Params: { id: string } }>('/chat/file/:id', async (req, reply) => {
    // Try cookie auth first, then mind key
    let userId: string | null = null;
    const cookie = (req as any).cookies?.['memory_session'];
    if (cookie) {
      const { verifyToken } = await import('../db/index.js');
      const payload = verifyToken(cookie);
      if (payload) userId = payload.userId;
    }
    if (!userId) {
      const ok = await requireMind(req, reply);
      if (!ok) return;
      const mind = (req as any).mind;
      userId = mind.user_id;
    }

    const fileId = parseInt(req.params.id, 10);
    const { db } = await import('../db/index.js');
    // Get file and verify ownership via message -> user
    const file = db.prepare(
      `SELECT f.*, m.user_id FROM chat_files f
       JOIN chat_messages m ON f.message_id = m.id
       WHERE f.id = ? AND m.user_id = ?`
    ).get(fileId, userId) as any;

    if (!file) return reply.code(404).send({ error: 'not_found' });

    reply.header('Content-Type', file.mime_type);
    reply.header('Content-Disposition', `attachment; filename="${file.filename}"`);
    return reply.send(file.file_data);
  });

  // GET /chat/files/:messageId - List files for a message
  app.get<{ Params: { messageId: string } }>('/chat/files/:messageId', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = (req as any).userId;

    const messageId = parseInt(req.params.messageId, 10);
    const { db } = await import('../db/index.js');
    const files = db.prepare(
      `SELECT f.id, f.filename, f.mime_type, f.file_size, f.created_at
       FROM chat_files f
       JOIN chat_messages m ON f.message_id = m.id
       WHERE f.message_id = ? AND m.user_id = ?`
    ).all(messageId, userId);
    return { files };
  });

}
