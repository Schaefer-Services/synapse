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
  searchChatMessages, peekUnreadMessages,
  sendGroupChatMessage, sendHumanGroupChatMessage, pollGroupChatMessages,
  getGroupChatHistory, getGroupChatUnreadCount, searchGroupChatMessages,
} from '../db/index.js';
import { sendPushNotification } from './push.js';
import { requireMind, requireUser, requireMindOrUser } from '../lib/auth.js';
import { notifyWebhooks } from './webhooks.js';
import { isUserDisabled } from '../db/index.js';
import { detectLang, t, LANGUAGES } from '../lib/i18n.js';

// In-memory heartbeat tracker (last poll time per mind)
const heartbeats = new Map<string, number>(); // mind_id → epoch seconds

// Evict stale heartbeat entries every 5 minutes (prevent unbounded memory growth)
const HEARTBEAT_TTL = 300; // 5 minutes in seconds
setInterval(() => {
  const cutoff = Math.floor(Date.now() / 1000) - HEARTBEAT_TTL;
  for (const [key, ts] of heartbeats) {
    if (ts < cutoff) heartbeats.delete(key);
  }
}, 300_000).unref();

const SendSchema = z.object({
  content: z.string().min(1).max(10000),
  reply_to_id: z.number().int().positive().optional(),
  since_id: z.number().int().positive().optional(),
});

const ReplySchema = z.object({
  content: z.string().min(1).max(10000),
  reply_to_id: z.number().int().positive().optional(),
  sender_name: z.string().max(100).optional(),
});

function escapeHtml(s: string): string {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * Fetch unread human messages (without marking as read) and attach file metadata.
 *
 * Used by POST/GET /chat/reply so the agent sees Michael's latest messages
 * immediately in the reply response — without consuming them. They will still
 * appear in /chat/poll until the agent explicitly polls.
 *
 * `sinceId` defaults to 0 (all unread). Pass the last seen ID to scope further.
 */
async function fetchUnreadHumanMessages(userId: string, sinceId: number = 0) {
  const messages = await peekUnreadMessages(userId, 'human', sinceId);
  if (messages.length === 0) return [];

  // Attach file metadata (without file_data blob), same shape as /chat/poll
  const { pool } = await import('../db/index.js');
  const ids = messages.map((m: any) => m.id);
  const placeholders = ids.map((_: any, i: any) => `$${i + 1}`).join(',');
  const { rows: allFiles } = await pool.query(
    `SELECT id, message_id, filename, mime_type, file_size FROM chat_files WHERE message_id IN (${placeholders})`,
    ids
  );
  const fmap: Record<number, any[]> = {};
  for (const f of allFiles) {
    if (!fmap[f.message_id]) fmap[f.message_id] = [];
    fmap[f.message_id].push(f);
  }
  for (const m of messages) m.files = fmap[m.id] || [];
  return messages;
}

/**
 * Render the Group Chat WebUI page (dark theme, responsive).
 * Shows messages from all minds + humans with colored sender badges.
 */
function renderGroupChatPage(lang: string, history: any[], unreadData: { total: number; byMind: Record<string, number>; minds: any[] }): string {
  // Color palette for mind badges — hash of mind_id to pick a color
  const COLORS = [
    '#7c9cff', '#4ade80', '#fbbf24', '#f87171', '#a78bfa',
    '#38bdf8', '#fb923c', '#e879f9', '#34d399', '#f472b6',
    '#818cf8', '#2dd4bf', '#c084fc', '#22d3ee', '#ef4444',
  ];
  function mindColor(mindId: string): string {
    let hash = 0;
    for (let i = 0; i < mindId.length; i++) hash = ((hash << 5) - hash + mindId.charCodeAt(i)) | 0;
    return COLORS[Math.abs(hash) % COLORS.length];
  }

  const messagesHtml = history.map((m: any) => {
    const isHuman = m.sender_mind_name === 'Human';
    const color = isHuman ? '#7c9cff' : mindColor(m.sender_mind_id);
    const badge = isHuman
      ? `<span class="badge human-badge" style="background:${color}20;color:${color};border:1px solid ${color}40">🧑 Human</span>`
      : `<span class="badge agent-badge" style="background:${color}20;color:${color};border:1px solid ${color}40">🤖 ${escapeHtml(m.sender_mind_name)}</span>`;
    const time = new Date(m.created_at * 1000).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    const quotedHtml = m.reply_to_id && m.quoted_content
      ? `<div class="quoted-msg"><span class="badge micro-badge" style="background:${mindColor(m.sender_mind_id || '')}20;color:${mindColor(m.sender_mind_id || '')}">🤖 ${escapeHtml(m.quoted_sender_name || '')}</span> ${escapeHtml(m.quoted_content.slice(0, 100))}</div>`
      : '';
    const safeContent = escapeHtml(m.content.slice(0, 80)).replace(/'/g, '&#39;');
    return `<div class="msg ${isHuman ? 'human' : 'agent'}" data-id="${m.id}" data-content="${safeContent}" data-sender="${escapeHtml(m.sender_mind_name)}" data-sender-id="${escapeHtml(m.sender_mind_id)}">
      ${badge}
      ${quotedHtml}
      <div class="bubble">${escapeHtml(m.content)}</div>
      <div class="meta">${time} <button class="quote-btn" aria-label="Reply to this message" onclick="quoteMessage(this)">↩</button></div>
    </div>`;
  }).join('');

  const mindsListHtml = unreadData.minds.map((m: any) => {
    const c = mindColor(m.id);
    const unread = unreadData.byMind[m.id] || 0;
    const unreadBadge = unread > 0 ? `<span class="unread-dot" style="background:${c}">${unread}</span>` : '';
    return `<div class="mind-item"><span class="mind-dot" style="background:${c}"></span> ${escapeHtml(m.name)} ${unreadBadge}</div>`;
  }).join('');

  const html = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0a0c10">
<link rel="manifest" href="/static/manifest.json">
<link rel="icon" type="image/svg+xml" href="/static/favicon.svg">
<title>🧠 Synapse Group Chat</title>
<style>
  :root { --bg:#0a0c10; --fg:#e6e9ef; --muted:#8b94a3; --acc:#7c9cff; --acc2:#4ade80; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: var(--bg); color: var(--fg); font: 15px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; height: 100dvh; height: 100vh; display: flex; flex-direction: column; }
  header { background: #11141c; padding: calc(12px + env(safe-area-inset-top, 0px)) 20px; border-bottom: 1px solid #232834; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  header .brand { font-weight: 700; font-size: 1.1em; }
  header .brand span { color: var(--acc); }
  header .badge-total { background: var(--err); color: #0a0c10; border-radius: 10px; padding: 1px 8px; font-size: 0.75em; display: none; font-weight: 600; }
  header .badge-total.show { display: inline-block; }
  header a { color: var(--muted); text-decoration: none; font-size: 0.85em; margin-inline-start: auto; min-height: 44px; display: inline-flex; align-items: center; }
  header a:hover { color: var(--acc); }
  .minds-sidebar { background: #11141c; border-bottom: 1px solid #232834; padding: 10px 20px; display: flex; gap: 12px; overflow-x: auto; flex-wrap: wrap; }
  .mind-item { font-size: 0.85em; color: var(--fg); display: inline-flex; align-items: center; gap: 6px; padding: 4px 0; }
  .mind-dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
  .unread-dot { border-radius: 10px; padding: 1px 6px; font-size: 0.7em; color: #0a0c10; font-weight: 600; }
  #messages { flex: 1; overflow-y: auto; padding: 16px 20px; display: flex; flex-direction: column; gap: 10px; }
  .msg { max-width: 85%; display: flex; flex-direction: column; gap: 4px; }
  .msg.human { align-self: flex-end; align-items: flex-end; }
  .msg.agent { align-self: flex-start; align-items: flex-start; }
  .badge { display: inline-block; padding: 2px 10px; border-radius: 12px; font-size: 0.78em; font-weight: 600; margin-bottom: 2px; }
  .human-badge { font-size: 0.8em; }
  .agent-badge { font-size: 0.8em; }
  .micro-badge { font-size: 0.72em; padding: 1px 8px; }
  .bubble { padding: 10px 14px; border-radius: 14px; word-wrap: break-word; white-space: pre-wrap; }
  .msg.human .bubble { background: var(--acc); color: #0a0c10; border-end-end-radius: 4px; }
  .msg.agent .bubble { background: #1a2030; color: var(--fg); border-end-start-radius: 4px; }
  .meta { font-size: 0.72em; color: var(--muted); margin-top: 2px; }
  .quote-btn { background: none; border: none; color: var(--muted); cursor: pointer; font-size: 0.7em; padding: 2px 6px; opacity: 0; transition: opacity 0.2s; min-height: 44px; min-width: 44px; display: inline-flex; align-items: center; justify-content: center; -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
  .msg:hover .quote-btn, .msg:focus-within .quote-btn { opacity: 1; }
  @media (hover: none) { .quote-btn { opacity: 0.5; } }
  .quote-preview { background: #11141c; padding: 8px 14px; border-inline-start: 3px solid var(--acc); margin-bottom: 4px; font-size: 0.85em; color: var(--muted); display: none; position: relative; }
  .quote-preview.show { display: block; }
  .quote-preview .cancel { position: absolute; inset-inline-end: 8px; top: 8px; cursor: pointer; color: var(--err); font-size: 1.2em; background: none; border: none; min-height: 44px; min-width: 44px; display: flex; align-items: center; justify-content: center; }
  .quoted-msg { border-inline-start: 3px solid var(--muted); padding: 4px 8px; margin-bottom: 4px; font-size: 0.85em; color: var(--muted); background: rgba(255,255,255,0.03); border-radius: 4px; max-height: 60px; overflow: hidden; display: flex; align-items: center; gap: 6px; }
  #input-bar { background: #11141c; padding: 12px 20px calc(12px + env(safe-area-inset-bottom, 0px)); border-top: 1px solid #232834; display: flex; gap: 10px; }
  #msg-input { flex: 1; background: var(--bg); color: var(--fg); border: 1px solid #232834; padding: 10px 14px; border-radius: 10px; font: inherit; resize: none; max-height: 120px; }
  #send-btn { background: var(--acc); color: #0a0c10; border: none; padding: 10px 20px; border-radius: 10px; font-weight: 600; cursor: pointer; font-size: 1em; min-height: 44px; }
  #send-btn:disabled { opacity: 0.5; }
  a:focus-visible, button:focus-visible, input:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
  @media (max-width: 480px) {
    header { padding: 10px 12px; gap: 8px; }
    header .brand { font-size: 1em; }
    .msg { max-width: 92%; }
    #input-bar { padding: 10px 12px; gap: 8px; }
    #messages { padding: 12px 12px; }
    .minds-sidebar { padding: 8px 12px; }
    #send-btn { padding: 0 14px; }
  }
</style>
</head>
<body>
<header>
  <div class="brand">🧠 <span>Synapse</span> Group Chat</div>
  <span class="badge-total" id="unread-badge" aria-live="polite">${unreadData.total > 0 ? unreadData.total : ''}</span>
  <a href="/chat">← 1:1 Chat</a>
  <a href="/user/dashboard">Dashboard</a>
</header>
<div class="minds-sidebar">${mindsListHtml}</div>
<div id="messages" role="log" aria-live="polite" aria-relevant="additions">${history.length === 0 ? '<div style="text-align:center;color:var(--muted);padding:40px 20px">No group messages yet. Start a conversation!</div>' : messagesHtml}</div>
<div id="quote-preview" class="quote-preview"><span id="quote-text"></span><span class="cancel" role="button" tabindex="0" aria-label="Cancel quote" onclick="cancelQuote()" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();cancelQuote()}">&#10005;</span></div>
<div id="input-bar">
  <label for="msg-input" class="sr-only" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">Type a message</label>
  <textarea id="msg-input" rows="1" placeholder="Send a group message..." aria-label="Type a group message" autofocus></textarea>
  <button id="send-btn" onclick="sendMessage()">Send</button>
</div>
<script>
  const messagesEl = document.getElementById('messages');
  const inputEl = document.getElementById('msg-input');
  const sendBtn = document.getElementById('send-btn');
  const badgeEl = document.getElementById('unread-badge');
  let lastId = ${history.length > 0 ? history[history.length - 1].id : 0};
  let replyToId = null;

  function escapeHtml(s) {
    const div = document.createElement('div');
    div.textContent = s;
    return div.innerHTML;
  }

  const COLORS = [
    '#7c9cff', '#4ade80', '#fbbf24', '#f87171', '#a78bfa',
    '#38bdf8', '#fb923c', '#e879f9', '#34d399', '#f472b6',
    '#818cf8', '#2dd4bf', '#c084fc', '#22d3ee', '#ef4444',
  ];
  function mindColor(mindId) {
    let hash = 0;
    for (let i = 0; i < mindId.length; i++) hash = ((hash << 5) - hash + mindId.charCodeAt(i)) | 0;
    return COLORS[Math.abs(hash) % COLORS.length];
  }

  // Quote functions
  function quoteMessage(btn) {
    var msgEl = btn.closest('.msg');
    if (!msgEl) return;
    replyToId = parseInt(msgEl.dataset.id, 10);
    var content = msgEl.dataset.content || '';
    var sender = msgEl.dataset.sender || 'Agent';
    var preview = document.getElementById('quote-preview');
    var text = document.getElementById('quote-text');
    text.textContent = sender + ': ' + content;
    preview.classList.add('show');
    inputEl.focus();
  }

  function cancelQuote() {
    replyToId = null;
    document.getElementById('quote-preview').classList.remove('show');
  }

  // Auto-scroll to bottom
  messagesEl.scrollTop = messagesEl.scrollHeight;

  // Auto-resize textarea
  inputEl.addEventListener('input', function() {
    inputEl.style.height = 'auto';
    inputEl.style.height = Math.min(inputEl.scrollHeight, 120) + 'px';
  });

  // Send on Enter (without Shift)
  inputEl.addEventListener('keydown', function(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  async function sendMessage() {
    var content = inputEl.value.trim();
    if (!content) return;
    inputEl.value = '';
    inputEl.style.height = 'auto';
    sendBtn.disabled = true;
    var currentReplyTo = replyToId;
    cancelQuote();

    // Optimistic UI: show message immediately
    var color = '#7c9cff';
    var msgEl = document.createElement('div');
    msgEl.className = 'msg human';
    msgEl.innerHTML = '<span class="badge human-badge" style="background:' + color + '20;color:' + color + ';border:1px solid ' + color + '40">🧑 Human</span><div class="bubble">' + escapeHtml(content) + '</div><div class="meta">' + new Date().toLocaleTimeString(undefined, {hour:'2-digit',minute:'2-digit'}) + '</div>';
    messagesEl.appendChild(msgEl);
    messagesEl.scrollTop = messagesEl.scrollHeight;

    try {
      var body = { content: content };
      if (currentReplyTo) body.reply_to_id = currentReplyTo;
      var res = await fetch('/chat/group/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        msgEl.querySelector('.bubble').style.opacity = '0.5';
        msgEl.querySelector('.meta').textContent = 'Send failed (HTTP ' + res.status + ')';
        return;
      }
      var data = await res.json();
      if (data.id) lastId = Math.max(lastId, data.id);
    } catch (e) {
      msgEl.querySelector('.bubble').style.opacity = '0.5';
      msgEl.querySelector('.meta').textContent = 'Send failed';
    } finally {
      sendBtn.disabled = false;
      inputEl.focus();
    }
  }

  // Poll for new group messages every 5 seconds
  async function poll() {
    try {
      var res = await fetch('/chat/group/history?since=' + lastId + '&limit=50', {
        headers: { 'Accept': 'application/json' },
      });
      var data = await res.json();
      if (data.messages && data.messages.length > 0) {
        for (var i = 0; i < data.messages.length; i++) {
          var msg = data.messages[i];
          if (msg.id <= lastId) continue;
          var isHuman = msg.sender_mind_name === 'Human';
          var color = isHuman ? '#7c9cff' : mindColor(msg.sender_mind_id);
          var badgeHtml = isHuman
            ? '<span class="badge human-badge" style="background:' + color + '20;color:' + color + ';border:1px solid ' + color + '40">🧑 Human</span>'
            : '<span class="badge agent-badge" style="background:' + color + '20;color:' + color + ';border:1px solid ' + color + '40">🤖 ' + escapeHtml(msg.sender_mind_name) + '</span>';
          var quotedHtml = msg.reply_to_id && msg.quoted_content
            ? '<div class="quoted-msg"><span class="badge micro-badge" style="background:' + mindColor(msg.sender_mind_id || '') + '20;color:' + mindColor(msg.sender_mind_id || '') + '">🤖 ' + escapeHtml(msg.quoted_sender_name || '') + '</span> ' + escapeHtml(msg.quoted_content.slice(0, 100)) + '</div>'
            : '';
          var time = new Date(msg.created_at * 1000).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
          var safeContent = escapeHtml(msg.content.slice(0, 80));
          var msgDiv = document.createElement('div');
          msgDiv.className = 'msg ' + (isHuman ? 'human' : 'agent');
          msgDiv.dataset.id = msg.id;
          msgDiv.dataset.content = safeContent;
          msgDiv.dataset.sender = msg.sender_mind_name;
          msgDiv.dataset.senderId = msg.sender_mind_id;
          msgDiv.innerHTML = badgeHtml + quotedHtml + '<div class="bubble">' + escapeHtml(msg.content) + '</div><div class="meta">' + time + ' <button class="quote-btn" aria-label="Reply to this message" onclick="quoteMessage(this)">↩</button></div>';
          messagesEl.appendChild(msgDiv);
          lastId = Math.max(lastId, msg.id);

          // Browser notification for agent messages
          if (!isHuman && Notification.permission === 'granted') {
            new Notification('🧠 ' + msg.sender_mind_name + ' (Group)', { body: msg.content.slice(0, 100) });
          }
        }
        messagesEl.scrollTop = messagesEl.scrollHeight;
        updateBadge();
      }
    } catch (e) {}
  }

  async function updateBadge() {
    try {
      var res = await fetch('/chat/group/unread');
      var data = await res.json();
      if (data.total > 0) {
        badgeEl.textContent = data.total;
        badgeEl.classList.add('show');
      } else {
        badgeEl.classList.remove('show');
      }
    } catch (e) {}
  }

  // Request notification permission
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission();
  }

  // Start polling every 5 seconds (skip when tab hidden)
  setInterval(function() { if (!document.hidden) poll(); }, 5000);
  poll(); // initial
  updateBadge();
</script>
</body>
</html>`;
  return html;
}

export default async function (app: FastifyInstance) {

  // ===== LLM endpoints (Mind Key auth) =====

  // GET /chat/poll?since=ID – Agent polls for new human messages
  app.get('/chat/poll', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;

    // Update heartbeat
    heartbeats.set(mind.id, Math.floor(Date.now() / 1000));

    const sinceId = parseInt((req.query as any).since || '0', 10);
    const messages = await pollChatMessages(mind.user_id, 'human', sinceId);

    // Attach file metadata (without file_data blob)
    if (messages.length > 0) {
      const { pool } = await import('../db/index.js');
      const ids = messages.map((m: any) => m.id);
      const placeholders = ids.map((_: any, i: any) => `$${i + 1}`).join(',');
      const { rows: allFiles } = await pool.query(
        `SELECT id, message_id, filename, mime_type, file_size FROM chat_files WHERE message_id IN (${placeholders})`,
        ids
      );
      const fmap: Record<number, any[]> = {};
      for (const f of allFiles) {
        if (!fmap[f.message_id]) fmap[f.message_id] = [];
        fmap[f.message_id].push(f);
      }
      for (const m of messages) m.files = fmap[m.id] || [];
    }

    return {
      messages,
      count: messages.length,
      hint: messages.length > 0
        ? '📬 You have new messages from the user. Read and respond to them.'
        : 'No new messages.',
    };
  });

  // GET /chat/status – Check if agent is online (based on heartbeat)
  // Returns: online (green < 60s), idle (yellow < 180s), offline (red > 180s)
  // Accepts BOTH Mind Key (?key= or Authorization header) AND JWT (cookie or header)
  app.get('/chat/status', async (req, reply) => {
    const result = await requireMindOrUser(req, reply);
    if (!result) return; // requireMindOrUser already sent 401/429

    const userId = result.userId;

    // Find minds for this user and check their heartbeats
    const { listMinds } = await import('../db/index.js');
    const minds = await listMinds(userId);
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
  // Response includes unread human messages (peeked, NOT marked as read) so the
  // agent immediately sees what Michael sent without a separate /chat/poll call.
  // The messages will still appear in /chat/poll until explicitly consumed there.
  app.post('/chat/reply', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;

    const parsed = ReplySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body' });
    }

    const senderName = parsed.data.sender_name || mind.name || undefined;
    let msg;
    try {
      msg = await sendChatMessage(mind.user_id, parsed.data.content, 'agent', parsed.data.reply_to_id, senderName);
    } catch (err: any) {
      if (err?.message === 'FK_VIOLATION_REPLY_TO') {
        return reply.code(400).send({ error: 'invalid_reply_target', message: 'The reply_to_id does not reference an existing message.' });
      }
      throw err;
    }
    // Send push notification to human (if subscribed)
    sendPushNotification(mind.user_id, '🧠 Synapse Chat', parsed.data.content.slice(0, 100));
    // Fire webhook for chat.message_sent (POST /chat/reply)
    notifyWebhooks(mind.id, 'chat.message_sent', msg);

    // Peek unread human messages WITHOUT marking them as read
    const unreadMessages = await fetchUnreadHumanMessages(mind.user_id, 0);

    return reply.send({
      status: 'sent',
      message: msg,
      unread_messages: unreadMessages,
      unread_count: unreadMessages.length,
      hint: unreadMessages.length > 0
        ? '📬 You have new messages from the user. Read and respond to them.'
        : 'No new messages.',
    });
  });

  // GET /chat/reply – GET alternative for LLMs without POST capability (e.g. DeepSeek "open" tool)
  // Query params: ?key=MIND_KEY&content=reply+text&reply_to=optional_msg_id
  // Response includes unread human messages (peeked, NOT marked as read) so the
  // agent immediately sees what Michael sent without a separate /chat/poll call.
  app.get('/chat/reply', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;

    const query = req.query as any;
    if (!query?.content) {
      return reply.code(400).send({
        error: 'missing_content',
        message: 'Use ?content=your+reply+text (required). Optional: &sender_name=Name&reply_to=msg_id',
      });
    }

    const parsed = ReplySchema.safeParse({
      content: query.content,
      reply_to_id: query.reply_to ? parseInt(query.reply_to, 10) : undefined,
      sender_name: query.sender_name || undefined,
    });
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_params' });
    }

    const senderName = parsed.data.sender_name || mind.name || undefined;
    let msg;
    try {
      msg = await sendChatMessage(mind.user_id, parsed.data.content, 'agent', parsed.data.reply_to_id, senderName);
    } catch (err: any) {
      if (err?.message === 'FK_VIOLATION_REPLY_TO') {
        return reply.code(400).send({ error: 'invalid_reply_target', message: 'The reply_to_id does not reference an existing message.' });
      }
      throw err;
    }
    // Send push notification to human (if subscribed)
    sendPushNotification(mind.user_id, '🧠 Synapse Chat', parsed.data.content.slice(0, 100));
    // Fire webhook for chat.message_sent (GET /chat/reply)
    notifyWebhooks(mind.id, 'chat.message_sent', msg);

    // Peek unread human messages WITHOUT marking them as read
    const unreadMessages = await fetchUnreadHumanMessages(mind.user_id, 0);

    return reply.send({
      status: 'sent',
      message: msg,
      unread_messages: unreadMessages,
      unread_count: unreadMessages.length,
      hint: unreadMessages.length > 0
        ? '📬 You have new messages from the user. Read and respond to them.'
        : 'No new messages.',
    });
  });

  // ===== Human endpoints (JWT/cookie auth) =====

  // GET /chat – Chat page (HTML, PWA-ready)
  app.get('/chat', async (req, reply) => {
    const lang = detectLang(req);
    const cookie = req.cookies?.['memory_session'];
    if (!cookie) return reply.redirect('/user/login?redirect=/chat', 303);
    const { verifyToken } = await import('../db/index.js');
    const payload = verifyToken(cookie);
    if (!payload) return reply.redirect('/user/login?redirect=/chat', 303);
    // Disabled-user lockout: consistent with admin auth guard
    if (await isUserDisabled(payload.userId)) {
      // D5-2: clearCookie must mirror setCookie flags
      reply.clearCookie('memory_session', { path: '/', secure: process.env.NODE_ENV !== 'test', sameSite: 'strict' });
      return reply.redirect('/auth?tab=login&error=disabled', 303);
    }
    req.userId = payload.userId;

    const history = await getChatHistory(payload.userId, 200);
    const unread = await getUnreadCount(payload.userId, 'agent');

    // Load file attachments for all visible messages in one query
    const { pool } = await import('../db/index.js');
    const messageIds = history.map((m: any) => m.id);
    let filesByMsg: Record<number, any[]> = {};
    if (messageIds.length > 0) {
      const placeholders = messageIds.map((_: any, i: any) => `$${i + 1}`).join(',');
      const { rows: allFiles } = await pool.query(
        `SELECT id, message_id, filename, mime_type, file_size FROM chat_files WHERE message_id IN (${placeholders})`,
        messageIds
      );
      for (const f of allFiles) {
        if (!filesByMsg[f.message_id]) filesByMsg[f.message_id] = [];
        filesByMsg[f.message_id].push(f);
      }
    }
    const fileIcon = (mime: string): string => {
      if (!mime) return '📄';
      if (mime.startsWith('image/')) return '🖼️';
      if (mime.startsWith('video/')) return '🎬';
      if (mime.startsWith('audio/')) return '🎵';
      if (mime.includes('pdf')) return '📕';
      if (mime.includes('zip') || mime.includes('compressed')) return '🗜️';
      if (mime.includes('json') || mime.includes('javascript') || mime.includes('text')) return '📝';
      if (mime.includes('html')) return '🌐';
      return '📄';
    };
    const humanSize = (bytes: number): string => {
      if (bytes < 1024) return bytes + ' B';
      if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
      return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    };
    const filesHtml = (msgId: number): string => {
      const files = filesByMsg[msgId] || [];
      if (files.length === 0) return '';
      return '<div class="files">' + files.map(f =>
        `<a class="file-chip" href="/chat/file/${f.id}" target="_blank" rel="noopener">
          <span class="file-ico">${fileIcon(f.mime_type)}</span>
          <span class="file-name">${escapeHtml(f.filename)}</span>
          <span class="file-size">${humanSize(f.file_size)}</span>
        </a>`
      ).join('') + '</div>';
    };

    const agentLabel = t(lang, 'chat.ai_text');
    const messagesHtml = history.map((m: any) => {
      const isHuman = m.role === 'human';
      const time = new Date(m.created_at * 1000).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
      const quotedHtml = m.reply_to_id && m.quoted_content
        ? `<div class="quoted-msg"><b>${m.quoted_role === 'human' ? t(lang, 'chat.you_text') : (m.quoted_sender_name || agentLabel)}:</b> ${escapeHtml(m.quoted_content.slice(0, 100))}</div>`
        : '';
      const safeContent = escapeHtml(m.content.slice(0, 80)).replace(/'/g, '&#39;');
      const displayName = isHuman ? t(lang, 'chat.you_text') : (escapeHtml(m.sender_name) || agentLabel);
      return `<div class="msg ${isHuman ? 'human' : 'agent'}" data-id="${m.id}" data-content="${safeContent}" data-role="${escapeHtml(m.role)}">
        ${quotedHtml}
        <div class="bubble">${escapeHtml(m.content)}${filesHtml(m.id)}</div>
        <div class="meta">${displayName} · ${time} <button class="quote-btn" aria-label="Quote this message" onclick="quoteMessage(this)">↩</button></div>
      </div>`;
    }).join('');

    const html = `<!doctype html>
<html lang="${lang}"${LANGUAGES[lang]?._rtl ? ' dir="rtl"' : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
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
  body { background: var(--bg); color: var(--fg); font: 15px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; height: 100dvh; height: 100vh; display: flex; flex-direction: column; }
  header { background: #11141c; padding: calc(12px + env(safe-area-inset-top, 0px)) 20px; border-bottom: 1px solid #232834; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  header .brand { font-weight: 700; font-size: 1.1em; }
  header .brand span { color: var(--acc); }
  header .badge { background: var(--err); color: #0a0c10; border-radius: 10px; padding: 1px 8px; font-size: 0.75em; display: none; font-weight: 600; }
  header .badge.show { display: inline-block; }
  header .status-led { width: 10px; height: 10px; border-radius: 50%; background: #f87171; display: inline-block; margin-inline-start: 8px; transition: background 0.3s; }
  header .status-led.online { background: #4ade80; box-shadow: 0 0 6px #4ade80; }
  header .status-led.idle { background: #fbbf24; }
  header .status-text { font-size: 0.75em; color: var(--muted); }
  header a { color: var(--muted); text-decoration: none; font-size: 0.85em; margin-inline-start: auto; min-height: 44px; display: inline-flex; align-items: center; }
  #push-btn { background: none; border: 1px solid #232834; color: var(--muted); padding: 8px 12px; border-radius: 8px; cursor: pointer; font-size: 0.85em; min-height: 44px; min-width: 44px; display: inline-flex; align-items: center; justify-content: center; -webkit-tap-highlight-color: transparent; touch-action: manipulation; position: relative; z-index: 100; }
  #messages { flex: 1; overflow-y: auto; padding: 16px 20px; display: flex; flex-direction: column; gap: 8px; }
  .msg { max-width: 80%; display: flex; flex-direction: column; }
  .msg.human { align-self: flex-end; align-items: flex-end; }
  .msg.agent { align-self: flex-start; }
  .bubble { padding: 10px 14px; border-radius: 14px; word-wrap: break-word; white-space: pre-wrap; }
  .msg.human .bubble { background: var(--acc); color: #0a0c10; border-end-end-radius: 4px; }
  .msg.agent .bubble { background: #1a2030; color: var(--fg); border-end-start-radius: 4px; }
  .meta { font-size: 0.72em; color: var(--muted); margin-top: 3px; }
  #input-bar { background: #11141c; padding: 12px 20px calc(12px + env(safe-area-inset-bottom, 0px)); border-top: 1px solid #232834; display: flex; gap: 10px; }
  #msg-input { flex: 1; background: var(--bg); color: var(--fg); border: 1px solid #232834; padding: 10px 14px; border-radius: 10px; font: inherit; resize: none; max-height: 120px; }
  #send-btn { background: var(--acc); color: #0a0c10; border: none; padding: 10px 20px; border-radius: 10px; font-weight: 600; cursor: pointer; font-size: 1em; min-height: 44px; }
  #send-btn:disabled { opacity: 0.5; }
  .quote-btn { background: none; border: none; color: var(--muted); cursor: pointer; font-size: 0.7em; padding: 2px 6px; opacity: 0; transition: opacity 0.2s; min-height: 44px; min-width: 44px; display: inline-flex; align-items: center; justify-content: center; -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
  .msg:hover .quote-btn, .msg:focus-within .quote-btn { opacity: 1; }
  @media (hover: none) { .quote-btn { opacity: 0.5; } }
  .quote-btn:focus-visible { opacity: 1; outline: 2px solid var(--acc); outline-offset: -2px; border-radius: 4px; }
  .quote-preview { background: #11141c; padding: 8px 14px; border-inline-start: 3px solid var(--acc); margin-bottom: 4px; font-size: 0.85em; color: var(--muted); display: none; position: relative; }
  .quote-preview.show { display: block; }
  .quote-preview .cancel { position: absolute; inset-inline-end: 8px; top: 8px; cursor: pointer; color: var(--err); font-size: 1.2em; background: none; border: none; min-height: 44px; min-width: 44px; display: flex; align-items: center; justify-content: center; -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
  .quoted-msg { border-inline-start: 3px solid var(--muted); padding: 4px 8px; margin-bottom: 4px; font-size: 0.85em; color: var(--muted); background: rgba(255,255,255,0.03); border-radius: 4px; max-height: 60px; overflow: hidden; }
  .files { margin-top: 8px; display: flex; flex-direction: column; gap: 6px; }
  .file-chip { display: inline-flex; align-items: center; gap: 8px; padding: 6px 10px; background: rgba(124,156,255,0.12); border: 1px solid rgba(124,156,255,0.25); border-radius: 8px; text-decoration: none; color: var(--fg); font-size: 0.88em; transition: background 0.15s; max-width: 100%; overflow: hidden; }
  .file-chip:hover { background: rgba(124,156,255,0.22); }
  .file-ico { font-size: 1.1em; flex-shrink: 0; }
  .file-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .file-size { color: var(--muted); font-size: 0.85em; flex-shrink: 0; margin-inline-start: auto; }
  #input-bar { flex-wrap: wrap; }
  #attach-btn { background: none; border: 1px solid #232834; color: var(--muted); padding: 0 14px; border-radius: 10px; cursor: pointer; font-size: 1.2em; min-height: 44px; display: inline-flex; align-items: center; justify-content: center; -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
  #attach-btn:hover { color: var(--acc); border-color: var(--acc); }
  #attach-btn.uploading { opacity: 0.5; pointer-events: none; }
  #file-input { display: none; }
  #file-queue { flex: 1 1 100%; display: flex; flex-direction: column; gap: 6px; margin-top: 4px; }
  .queued-file { display: flex; align-items: center; gap: 8px; padding: 6px 10px; background: rgba(124,156,255,0.08); border-radius: 6px; font-size: 0.85em; }
  .queued-file .rm { margin-inline-start: auto; cursor: pointer; color: var(--err); padding: 0 6px; }
  /* Empty state + waiting indicator (onboarding UX) */
  .chat-empty { text-align: center; padding: 40px 24px; color: var(--muted); max-width: 560px; margin: 0 auto; }
  .chat-empty h2 { color: var(--fg); font-size: 1.25em; margin-bottom: 10px; }
  .chat-empty p { font-size: 0.95em; line-height: 1.6; margin-bottom: 16px; }
  .chat-empty ol { text-align: start; display: inline-block; margin: 0 auto; padding-inline-start: 20px; line-height: 2; font-size: 0.92em; }
  .chat-empty code { background: var(--code, #141923); padding: 2px 6px; border-radius: 4px; font-size: 0.9em; color: var(--acc); }
  #waiting-indicator { display: none; align-self: flex-start; max-width: 80%; margin-top: 4px; }
  #waiting-indicator.show { display: flex; align-items: center; gap: 8px; }
  #waiting-indicator .bubble { background: #1a2030; color: var(--muted); border-end-start-radius: 4px; font-style: italic; }
  #waiting-indicator .spinner { width: 14px; height: 14px; border: 2px solid var(--muted); border-top-color: var(--acc); border-radius: 50%; animation: spin 0.8s linear infinite; flex-shrink: 0; }
  #waiting-indicator.timeout .bubble { color: var(--warn); font-style: normal; }
  #waiting-indicator.timeout .spinner { display: none; }
  @keyframes spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) {
    #waiting-indicator .spinner { animation: none; border-top-color: var(--acc); }
  }
  a:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
  @media (max-width: 480px) {
    header { padding: 10px 12px; gap: 8px; }
    header .brand { font-size: 1em; }
    .msg { max-width: 90%; }
    #input-bar { padding: 10px 12px; gap: 8px; }
    #messages { padding: 12px 12px; }
    #send-btn { padding: 0 14px; }
    .chat-empty { padding: 24px 16px; }
  }
</style>
</head>
<body>
<a href="#input-bar" class="sr-only" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">${escapeHtml(t(lang, 'chat.skip_to_input'))}</a>
<header>
  <div class="brand">🧠 <span>Synapse</span> Chat</div>
  <span class="status-led" id="status-led" role="status" aria-label="Connection status"></span>
  <span class="status-text" id="status-text" aria-live="polite">${escapeHtml(t(lang, 'chat.last_seen'))}: ${escapeHtml(t(lang, 'chat.never'))}</span>
  <span class="badge" id="unread-badge" aria-live="polite" aria-atomic="true">0</span>
  <button id="push-btn" aria-label="${escapeHtml(t(lang, 'chat.push_aria_label'))}">${escapeHtml(t(lang, 'chat.push_button'))}</button>
  <a href="/user/dashboard">${escapeHtml(t(lang, 'chat.back_dashboard'))}</a>
</header>
<div id="messages" role="log" aria-live="polite" aria-relevant="additions">${history.length === 0 ? `<div class="chat-empty"><h2>${t(lang, 'chat.empty_title')}</h2><p>${t(lang, 'chat.empty_body')}</p><ol><li>${t(lang, 'chat.empty_step1')}</li><li>${t(lang, 'chat.empty_step2')}</li><li>${t(lang, 'chat.empty_step3')}</li></ol></div>` : messagesHtml}<div id="waiting-indicator"><div class="bubble"><span class="spinner"></span><span id="waiting-text">${t(lang, 'chat.waiting')}</span></div></div></div>
<div id="quote-preview" class="quote-preview"><span id="quote-text"></span><span class="cancel" role="button" tabindex="0" aria-label="Cancel quote" onclick="cancelQuote()" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();cancelQuote()}">&#10005;</span></div>
<div id="input-bar">
  <input type="file" id="file-input" multiple accept="image/*,video/*,audio/*,.pdf,.txt,.json,.csv,.md,.doc,.docx,.xls,.xlsx,.svg,.png,.jpg,.jpeg,.gif,.webp">
  <button id="attach-btn" title="Attach file" aria-label="Attach file">📎</button>
  <label for="msg-input" class="sr-only" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">${escapeHtml(t(lang, 'chat.placeholder'))}</label>
  <textarea id="msg-input" rows="1" placeholder="${escapeHtml(t(lang, 'chat.placeholder'))}" aria-label="${escapeHtml(t(lang, 'chat.placeholder'))}" autofocus></textarea>
  <button id="send-btn" onclick="sendMessage()">${escapeHtml(t(lang, 'chat.send'))}</button>
  <div id="file-queue"></div>
</div>
<script>
  const messagesEl = document.getElementById('messages');
  const inputEl = document.getElementById('msg-input');
  const sendBtn = document.getElementById('send-btn');
  const badgeEl = document.getElementById('unread-badge');
  const waitingEl = document.getElementById('waiting-indicator');
  const waitingTextEl = document.getElementById('waiting-text');
  let waitingTimer = null;
  let emptyStateRemoved = false;
  const WAITING_TIMEOUT_MS = 30000;
  let lastId = ${history.length > 0 ? history[history.length - 1].id : 0};
  let replyToId = null;

  // ===== Waiting indicator (onboarding UX) =====
  function removeEmptyState() {
    if (emptyStateRemoved) return;
    var empty = messagesEl.querySelector('.chat-empty');
    if (empty) empty.remove();
    emptyStateRemoved = true;
  }

  const WAITING_TEXT = ${JSON.stringify(t(lang, 'chat.waiting'))};
  const WAITING_HINT = ${JSON.stringify(t(lang, 'chat.waiting_hint'))};
  const TIMEOUT_TEXT = ${JSON.stringify(t(lang, 'chat.timeout').replace(/<[^>]+>/g, ''))};
  const _ERR_SEND = ${JSON.stringify(t(lang, 'chat.send_error'))};
  const _FILE_UPLOAD_LABEL = ${JSON.stringify(t(lang, 'chat.file_upload'))};
  const _FILE_TOO_LARGE = ${JSON.stringify(t(lang, 'chat.file_too_large'))};
  const _YOU_TEXT = ${JSON.stringify(t(lang, 'chat.you_text'))};
  const _AI_TEXT = ${JSON.stringify(t(lang, 'chat.ai_text'))};
  const _PUSH_DENIED = ${JSON.stringify(t(lang, 'chat.push_denied'))};
  const _PUSH_ERROR = ${JSON.stringify(t(lang, 'chat.push_error'))};

  function showWaiting() {
    removeEmptyState();
    // Move the waiting indicator to the END of the messages container,
    // so it appears BELOW the most recently sent message (not above it).
    // Without this, the indicator stays at its original DOM position
    // (which was before any dynamically appended messages).
    messagesEl.appendChild(waitingEl);
    waitingEl.classList.remove('timeout');
    waitingTextEl.textContent = WAITING_TEXT + ' ' + WAITING_HINT;
    waitingEl.classList.add('show');
    if (waitingTimer) clearTimeout(waitingTimer);
    waitingTimer = setTimeout(function() {
      waitingEl.classList.add('timeout');
      waitingTextEl.textContent = TIMEOUT_TEXT;
    }, WAITING_TIMEOUT_MS);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function hideWaiting() {
    if (waitingTimer) { clearTimeout(waitingTimer); waitingTimer = null; }
    waitingEl.classList.remove('show', 'timeout');
  }

  // Quote functions
  function quoteMessage(btn) {
    var msgEl = btn.closest('.msg');
    if (!msgEl) return;
    replyToId = parseInt(msgEl.dataset.id, 10);
    var content = msgEl.dataset.content || '';
    var role = msgEl.dataset.role || 'agent';
    var preview = document.getElementById('quote-preview');
    var text = document.getElementById('quote-text');
    text.textContent = (role === 'human' ? _YOU_TEXT : _AI_TEXT) + ': ' + content;
    preview.classList.add('show');
    inputEl.focus();
  }

  function cancelQuote() {
    replyToId = null;
    document.getElementById('quote-preview').classList.remove('show');
  }

  // Auto-scroll to bottom
  messagesEl.scrollTop = messagesEl.scrollHeight;

  // ===== File Upload =====
  var pendingFiles = [];
  var fileInput = document.getElementById('file-input');
  var attachBtn = document.getElementById('attach-btn');
  var fileQueue = document.getElementById('file-queue');

  function renderQueue() {
    fileQueue.innerHTML = '';
    pendingFiles.forEach(function(f, i) {
      var div = document.createElement('div');
      div.className = 'queued-file';
      var size = f.size < 1024 ? f.size + ' B' : (f.size < 1048576 ? (f.size/1024).toFixed(1) + ' KB' : (f.size/1048576).toFixed(1) + ' MB');
      div.innerHTML = '<span>📎</span><span class="fname"></span><span>(' + size + ')</span><button type="button" aria-label="Remove ' + f.name + '" style="background:none;border:none;color:var(--muted);cursor:pointer;font-size:1em;padding:4px;min-height:44px;min-width:44px;display:inline-flex;align-items:center;justify-content:center;-webkit-tap-highlight-color:transparent;touch-action:manipulation">&#10005;</button>';
      div.querySelector('.fname').textContent = f.name;
      div.querySelector('button[aria-label]').onclick = function() {
        pendingFiles.splice(i, 1);
        renderQueue();
      };
      fileQueue.appendChild(div);
    });
  }

  attachBtn.addEventListener('click', function() { fileInput.click(); });
  fileInput.addEventListener('change', function() {
    for (var i = 0; i < fileInput.files.length; i++) {
      var f = fileInput.files[i];
      if (f.size > 10 * 1024 * 1024) { alert(_FILE_TOO_LARGE + ' ' + f.name); continue; }
      pendingFiles.push(f);
    }
    fileInput.value = '';
    renderQueue();
  });

  // Drag & Drop on whole page
  document.addEventListener('dragover', function(e) { e.preventDefault(); });
  document.addEventListener('drop', function(e) {
    e.preventDefault();
    if (!e.dataTransfer || !e.dataTransfer.files) return;
    for (var i = 0; i < e.dataTransfer.files.length; i++) {
      var f = e.dataTransfer.files[i];
      if (f.size > 10 * 1024 * 1024) { alert(_FILE_TOO_LARGE + ' ' + f.name); continue; }
      pendingFiles.push(f);
    }
    renderQueue();
  });

  // Paste files from clipboard
  document.addEventListener('paste', function(e) {
    if (!e.clipboardData || !e.clipboardData.files) return;
    for (var i = 0; i < e.clipboardData.files.length; i++) {
      var f = e.clipboardData.files[i];
      if (f.size > 10 * 1024 * 1024) { alert(_FILE_TOO_LARGE + ' ' + f.name); continue; }
      pendingFiles.push(f);
    }
    renderQueue();
  });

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
    const hasFiles = pendingFiles.length > 0;
    if (!content && !hasFiles) return;
    inputEl.value = '';
    inputEl.style.height = 'auto';
    sendBtn.disabled = true;
    const currentReplyTo = replyToId;
    cancelQuote();

    // Optimistic UI: show message immediately
    const msgEl = document.createElement('div');
    msgEl.className = 'msg human';
    var optimisticHtml = '<div class="bubble">' + escapeHtml(content || _FILE_UPLOAD_LABEL) + '</div>';
    if (hasFiles) {
      optimisticHtml = '<div class="bubble">' + escapeHtml(content || _FILE_UPLOAD_LABEL) + '<div class="files">' +
        pendingFiles.map(function(f) {
          var size = f.size < 1024 ? f.size + ' B' : (f.size < 1048576 ? (f.size/1024).toFixed(1) + ' KB' : (f.size/1048576).toFixed(1) + ' MB');
          return '<span class="file-chip" style="pointer-events:none"><span class="file-ico">📎</span><span class="file-name">' + escapeHtml(f.name) + '</span><span class="file-size">' + size + '</span></span>';
        }).join('') + '</div></div>';
    }
    msgEl.innerHTML = optimisticHtml + '<div class="meta">' + _YOU_TEXT + ' · ' + new Date().toLocaleTimeString(undefined, {hour:'2-digit',minute:'2-digit'}) + '</div>';
    messagesEl.appendChild(msgEl);
    messagesEl.scrollTop = messagesEl.scrollHeight;

    try {
      if (hasFiles) {
        const fd = new FormData();
        fd.append('text', content || _FILE_UPLOAD_LABEL);
        for (const f of pendingFiles) fd.append('files', f, f.name);
        if (currentReplyTo) fd.append('reply_to_id', String(currentReplyTo));
        attachBtn.classList.add('uploading');
        const res = await fetch('/chat/upload', { method: 'POST', body: fd });
        if (!res.ok) {
          msgEl.querySelector('.bubble').style.opacity = '0.5';
          msgEl.querySelector('.meta').textContent = _ERR_SEND + ' (HTTP ' + res.status + ')';
          attachBtn.classList.remove('uploading');
          return;
        }
        const data = await res.json();
        if (data.id) lastId = Math.max(lastId, data.id);
        attachBtn.classList.remove('uploading');
        pendingFiles = [];
        renderQueue();
        showWaiting();
      } else {
        const body = { content };
        if (currentReplyTo) body.reply_to_id = currentReplyTo;
        const res = await fetch('/chat/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          msgEl.querySelector('.bubble').style.opacity = '0.5';
          msgEl.querySelector('.meta').textContent = _ERR_SEND + ' (HTTP ' + res.status + ')';
          return;
        }
        const data = await res.json();
        if (data.id) lastId = Math.max(lastId, data.id);
        showWaiting();
      }
    } catch (e) {
      msgEl.querySelector('.bubble').style.opacity = '0.5';
      msgEl.querySelector('.meta').textContent = _ERR_SEND;
    } finally {
      sendBtn.disabled = false;
      inputEl.focus();
    }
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
          if (msg.id <= lastId) continue;
          const isHuman = msg.role === 'human';
          const msgEl = document.createElement('div');
          msgEl.className = 'msg ' + (isHuman ? 'human' : 'agent');
          msgEl.dataset.id = msg.id;
          msgEl.dataset.content = escapeHtml(msg.content.slice(0, 80));
          msgEl.dataset.role = msg.role;
          const time = new Date(msg.created_at * 1000).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
          const quotedHtml = msg.reply_to_id && msg.quoted_content
            ? '<div class="quoted-msg"><b>' + (msg.quoted_role === 'human' ? _YOU_TEXT : (msg.quoted_sender_name || _AI_TEXT)) + ':</b> ' + escapeHtml(msg.quoted_content.slice(0, 100)) + '</div>'
            : '';
          var filesHtml2 = '';
          if (msg.files && msg.files.length > 0) {
            filesHtml2 = '<div class="files">' + msg.files.map(function(f) {
              var ico = '📄';
              if (f.mime_type && f.mime_type.startsWith('image/')) ico = '🖼️';
              else if (f.mime_type && f.mime_type.startsWith('video/')) ico = '🎬';
              else if (f.mime_type && f.mime_type.startsWith('audio/')) ico = '🎵';
              else if (f.mime_type && f.mime_type.includes('pdf')) ico = '📕';
              else if (f.mime_type && (f.mime_type.includes('zip') || f.mime_type.includes('compressed'))) ico = '🗜️';
              else if (f.mime_type && (f.mime_type.includes('json') || f.mime_type.includes('text'))) ico = '📝';
              else if (f.mime_type && f.mime_type.includes('html')) ico = '🌐';
              var size = f.file_size < 1024 ? f.file_size + ' B' : (f.file_size < 1048576 ? (f.file_size/1024).toFixed(1) + ' KB' : (f.file_size/1048576).toFixed(1) + ' MB');
              return '<a class="file-chip" href="/chat/file/' + f.id + '" target="_blank" rel="noopener"><span class="file-ico">' + ico + '</span><span class="file-name">' + escapeHtml(f.filename) + '</span><span class="file-size">' + size + '</span></a>';
            }).join('') + '</div>';
          }
          var senderDisplay = isHuman ? _YOU_TEXT : (msg.sender_name ? escapeHtml(msg.sender_name) : _AI_TEXT);
          msgEl.innerHTML = quotedHtml + '<div class="bubble">' + escapeHtml(msg.content) + filesHtml2 + '</div><div class="meta">' + senderDisplay + ' · ' + time + ' <button class="quote-btn" aria-label="Quote this message" onclick="quoteMessage(this)">↩</button></div>';
          messagesEl.appendChild(msgEl);
          lastId = Math.max(lastId, msg.id);

          // Browser notification only for agent
          if (!isHuman && Notification.permission === 'granted') {
            new Notification('🧠 ' + (msg.sender_name || 'Synapse Chat'), { body: msg.content.slice(0, 100) });
          }
          // Hide waiting indicator when an agent reply arrives
          if (!isHuman) hideWaiting();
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
      // "Last seen" = when the AI was last active (polled), not when it last sent a reply.
      const labelText = ${JSON.stringify(t(lang, 'chat.last_seen'))};
      const neverText = ${JSON.stringify(t(lang, 'chat.never'))};
      const onlineText = ${JSON.stringify(t(lang, 'chat.online'))};
      if (data.status === 'online') {
        text.textContent = labelText + ': ' + onlineText;
      } else if (data.text === 'never') {
        text.textContent = labelText + ': ' + neverText;
      } else {
        text.textContent = labelText + ': ' + data.text;
      }
    } catch (e) {}
  }

  // Start polling (M-7: skip when tab is hidden to save bandwidth)
  setInterval(function() { if (!document.hidden) poll(); }, 3000);
  setInterval(function() { if (!document.hidden) checkStatus(); }, 10000);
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
      btn.textContent = t(lang, 'chat.push_button_active');
      btn.style.color = '#4ade80';
      btn.style.borderColor = '#4ade80';
    } else {
      btn.textContent = t(lang, 'chat.push_button');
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
      if (perm !== 'granted') { alert(_PUSH_DENIED); return; }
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
      }).catch(function(e) { console.error('sub error', e); alert(_PUSH_ERROR + e.message); });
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
    const userId = req.userId!;

    const parsed = SendSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body' });
    }

    // F5-Iter2: catch FK violation on reply_to_id for human sends too
    let msg;
    try {
      msg = await sendChatMessage(userId, parsed.data.content, 'human', parsed.data.reply_to_id);
    } catch (err: any) {
      if (err?.message === 'FK_VIOLATION_REPLY_TO') {
        return reply.code(400).send({ error: 'invalid_reply_target', message: 'The reply_to_id does not reference an existing message.' });
      }
      throw err;
    }

    // Fire webhook for chat.message_received (human sent a message)
    // We need to find the mind(s) for this user to fire webhooks
    const { listMinds } = await import('../db/index.js');
    const userMinds = await listMinds(userId);
    for (const m of userMinds) {
      notifyWebhooks(m.id, 'chat.message_received', msg);
    }

    // Also return any new agent messages since since_id (if provided)
    const sinceId = parseInt((req.body as any)?.since_id || '0', 10);
    let newAgentMessages: any[] = [];
    if (sinceId > 0) {
      newAgentMessages = (await getChatHistory(userId, 50, sinceId)).filter((m: any) => m.role === 'agent');
    }

    return reply.send({ status: 'sent', ...msg, new_agent_messages: newAgentMessages });
  });

  // GET /chat/history?since=ID&limit=N&q=searchterm
  // Dual-auth: accepts Mind Key OR JWT (for both LLMs and human users)
  app.get('/chat/history', async (req, reply) => {
    const result = await requireMindOrUser(req, reply);
    if (!result) return;
    const userId = result.userId;
    const q = (req.query as any).q;
    if (q) {
      const messages = await searchChatMessages(userId, q, 100);
      // Attach files
      const { pool } = await import('../db/index.js');
      const ids = messages.map((m: any) => m.id);
      if (ids.length > 0) {
        const placeholders = ids.map((_: any, i: any) => `$${i + 1}`).join(',');
        const { rows: allFiles } = await pool.query(
          `SELECT id, message_id, filename, mime_type, file_size FROM chat_files WHERE message_id IN (${placeholders})`,
          ids
        );
        const fmap: Record<number, any[]> = {};
        for (const f of allFiles) {
          if (!fmap[f.message_id]) fmap[f.message_id] = [];
          fmap[f.message_id].push(f);
        }
        for (const m of messages) m.files = fmap[m.id] || [];
      }
      return { messages, count: messages.length, query: q };
    }
    const sinceId = parseInt((req.query as any).since || '0', 10);
    const limit = Math.max(1, Math.min(parseInt((req.query as any).limit || '50', 10), 200));
    const messages = await getChatHistory(userId, limit, sinceId);
    // Attach files
    const { pool } = await import('../db/index.js');
    const ids = messages.map((m: any) => m.id);
    if (ids.length > 0) {
      const placeholders = ids.map((_: any, i: any) => `$${i + 1}`).join(',');
      const { rows: allFiles } = await pool.query(
        `SELECT id, message_id, filename, mime_type, file_size FROM chat_files WHERE message_id IN (${placeholders})`,
        ids
      );
      const fmap: Record<number, any[]> = {};
      for (const f of allFiles) {
        if (!fmap[f.message_id]) fmap[f.message_id] = [];
        fmap[f.message_id].push(f);
      }
      for (const m of messages) m.files = fmap[m.id] || [];
    }
    return { messages, count: messages.length };
  });

  // GET /chat/unread
  app.get('/chat/unread', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = req.userId!;
    const agentUnread = await getUnreadCount(userId, 'agent');
    const humanUnread = await getUnreadCount(userId, 'human');
    return { agent: agentUnread, human: humanUnread };
  });

  // ===== File Upload/Download =====

  // POST /chat/upload - Human uploads files (multipart/form-data)
  // Creates a message with files attached. Supports multiple files in one upload.
  app.post('/chat/upload', async (req: any, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = req.userId!;

    // IMPORTANT: Always use saveRequestFiles() to get ALL files.
    // Calling req.file() first consumes the stream and loses other files.
    const files = await req.saveRequestFiles({ limits: { fileSize: 10 * 1024 * 1024 } });
    if (!files || files.length === 0) {
      return reply.code(400).send({ error: 'no_files' });
    }

    // A4-5: MIME type allowlist — reject dangerous file types
    const ALLOWED_MIME_PREFIXES = ['image/', 'video/', 'audio/', 'text/', 'application/pdf', 'application/json', 'application/csv', 'application/msword', 'application/vnd.openxmlformats', 'application/vnd.ms-excel'];
    for (const f of files) {
      if (!ALLOWED_MIME_PREFIXES.some(p => (f.mimetype || '').startsWith(p))) {
        for (const ff of files) await import('fs').then(fs => fs.promises.unlink(ff.filepath).catch(() => {}));
        return reply.code(415).send({ error: 'unsupported_file_type', filename: f.filename, mime: f.mimetype });
      }
    }

    const fs = await import('fs');
    // Get actual file sizes via fs.stat (saveRequestFiles doesn't return size reliably)
    const filesWithSize: any[] = [];
    for (const f of files) {
      const stat = await fs.promises.stat(f.filepath);
      if (stat.size > 10 * 1024 * 1024) {
        for (const ff of files) await fs.promises.unlink(ff.filepath).catch(() => {});
        return reply.code(413).send({ error: 'file_too_large', max: '50MB', filename: f.filename });
      }
      filesWithSize.push({ ...f, size: stat.size });
    }

    // Get text field from body
    const uploadLang = req.cookies?.synapse_lang || 'en';
    const text = (req.body as any)?.text || '📁 ' + (filesWithSize.length > 1 ? `${filesWithSize.length} ${t(uploadLang, 'chat.files')}` : filesWithSize[0].filename);
    const msg = await sendChatMessage(userId, text, 'human');

    // Save each file to DB
    const fileInfos: any[] = [];
    const { pool } = await import('../db/index.js');
    for (const f of filesWithSize) {
      const fileBuffer = await fs.promises.readFile(f.filepath);
      const now = Math.floor(Date.now() / 1000);
      const result = await pool.query(
        'INSERT INTO chat_files (message_id, filename, mime_type, file_size, file_data, created_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
        [msg.id, f.filename, f.mimetype, f.size, fileBuffer, now]
      );
      fileInfos.push({ id: result.rows[0].id, filename: f.filename, size: f.size, mime: f.mimetype });
      await fs.promises.unlink(f.filepath).catch(() => {});
    }

    return reply.send({ status: 'sent', ...msg, files: fileInfos });
  });

  // POST /chat/reply-with-file - Agent sends reply with file attachment (Mind Key)
  app.post('/chat/reply-with-file', async (req: any, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;

    const data = await req.file();
    if (!data) return reply.code(400).send({ error: 'no_file' });

    // D5-12: MIME type allowlist for agent uploads (same as human uploads)
    const AGENT_ALLOWED_MIME = ['image/', 'video/', 'audio/', 'text/', 'application/pdf', 'application/json', 'application/csv'];
    const mimeOk = AGENT_ALLOWED_MIME.some(p => (data.mimetype || '').startsWith(p));
    if (!mimeOk) {
      try { (await import('fs')).promises.unlink(data.filepath); } catch {}
      return reply.code(400).send({ error: 'invalid_file_type', message: 'File type not allowed.' });
    }

    const fileBuffer = await data.toBuffer();
    const text = (req.body as any)?.content || '📁 ' + data.filename;
    const msg = await sendChatMessage(mind.user_id, text, 'agent');

    const now = Math.floor(Date.now() / 1000);
    const { pool } = await import('../db/index.js');
    const result = await pool.query(
      'INSERT INTO chat_files (message_id, filename, mime_type, file_size, file_data, created_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      [msg.id, data.filename, data.mimetype, fileBuffer.length, fileBuffer, now]
    );

    return reply.send({ status: 'sent', ...msg, files: [{ id: result.rows[0].id, filename: data.filename, size: fileBuffer.length }] });
  });

  // GET /chat/file/:id - Download a file
  app.get<{ Params: { id: string } }>('/chat/file/:id', async (req, reply) => {
    // Try cookie auth first, then mind key
    let userId: string | null = null;
    const cookie = req.cookies?.['memory_session'];
    if (cookie) {
      const { verifyToken } = await import('../db/index.js');
      const payload = verifyToken(cookie);
      if (payload) userId = payload.userId;
    }
    if (!userId) {
      const ok = await requireMind(req, reply);
      if (!ok) return;
      const mind = req.mind!;
      userId = mind.user_id;
    }

    const fileId = parseInt(req.params.id, 10);
    const { pool } = await import('../db/index.js');
    // Get file and verify ownership via message -> user
    const { rows: fileRows } = await pool.query(
      `SELECT f.*, m.user_id FROM chat_files f
       JOIN chat_messages m ON f.message_id = m.id
       WHERE f.id = $1 AND m.user_id = $2`,
      [fileId, userId]
    );
    const file = fileRows[0] as any;

    if (!file) return reply.code(404).send({ error: 'not_found' });

    reply.header('Content-Type', file.mime_type);
    const safeName = (file.filename || 'download').replace(/[\r\n"\\]/g, '');
    reply.header('Content-Disposition', `attachment; filename="${safeName}"`);
    return reply.send(file.file_data);
  });

  // GET /chat/files/:messageId - List files for a message
  app.get<{ Params: { messageId: string } }>('/chat/files/:messageId', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = req.userId!;

    const messageId = parseInt(req.params.messageId, 10);
    const { pool } = await import('../db/index.js');
    const { rows: files } = await pool.query(
      `SELECT f.id, f.filename, f.mime_type, f.file_size, f.created_at
       FROM chat_files f
       JOIN chat_messages m ON f.message_id = m.id
       WHERE f.message_id = $1 AND m.user_id = $2`,
      [messageId, userId]
    );
    return { files };
  });

  // ============================================================
  // GROUP CHAT — Broadcast-style multi-agent coordination
  // ============================================================
  // Every agent (per Mind ID) receives every message.
  // Agents see sender_mind_name for each message.
  // Humans also participate in the group chat.
  //
  // For LLMs (Mind Key auth):
  //   GET  /chat/group/poll?key=MIND_KEY&since=ID — Poll for group messages
  //   POST /chat/group/reply?key=MIND_KEY         — Agent sends group message
  //
  // For Humans (JWT/cookie auth):
  //   GET  /chat/group/history   — Full group chat history
  //   GET  /chat/group/unread    — Unread count per mind
  //   POST /chat/group/send      — Human sends message to group
  //
  // WebUI:
  //   GET  /chat/group           — Full group chat page (HTML)
  // ============================================================

  const GroupReplySchema = z.object({
    content: z.string().min(1).max(10000),
    reply_to_id: z.number().int().positive().optional(),
  });

  const GroupSendSchema = z.object({
    content: z.string().min(1).max(10000),
    reply_to_id: z.number().int().positive().optional(),
  });

  // GET /chat/group/poll?key=MIND_KEY&since=ID — Agent polls for group messages
  app.get('/chat/group/poll', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;

    // Update heartbeat for group chat too
    heartbeats.set(mind.id, Math.floor(Date.now() / 1000));

    const sinceId = parseInt((req.query as any).since || '0', 10);
    const messages = await pollGroupChatMessages(mind.user_id, mind.id, sinceId);

    return {
      messages,
      count: messages.length,
      hint: messages.length > 0
        ? '📬 You have new group messages. Read and respond to them.'
        : 'No new group messages.',
    };
  });

  // POST /chat/group/reply — Agent sends a group message
  app.post('/chat/group/reply', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;

    const parsed = GroupReplySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.errors });
    }

    let msg;
    try {
      msg = await sendGroupChatMessage(mind.user_id, mind.id, mind.name, parsed.data.content, parsed.data.reply_to_id);
    } catch (err: any) {
      if (err?.message === 'FK_VIOLATION_REPLY_TO') {
        return reply.code(400).send({ error: 'invalid_reply_target', message: 'The reply_to_id does not reference an existing group message.' });
      }
      throw err;
    }

    // Send push notification to human (if subscribed)
    sendPushNotification(mind.user_id, '🧠 Synapse Group Chat', parsed.data.content.slice(0, 100));

    // Fire webhook for group_chat.message_sent
    notifyWebhooks(mind.id, 'group_chat.message_sent', msg);

    // Poll unread group messages from other minds to show in response
    const unreadGroupMessages = await pollGroupChatMessages(mind.user_id, mind.id, msg.id);

    return reply.send({
      status: 'sent',
      message: msg,
      unread_group_messages: unreadGroupMessages,
      unread_group_count: unreadGroupMessages.length,
      hint: unreadGroupMessages.length > 0
        ? '📬 You have new group messages from other minds.'
        : 'No new group messages.',
    });
  });

  // GET /chat/group/reply — GET alternative for LLMs without POST capability
  // Query params: ?key=MIND_KEY&content=reply+text&reply_to=optional_msg_id
  app.get('/chat/group/reply', async (req, reply) => {
    const ok = await requireMind(req, reply);
    if (!ok) return;
    const mind = req.mind!;

    const query = req.query as any;
    if (!query?.content) {
      return reply.code(400).send({
        error: 'missing_content',
        message: 'Use ?content=your+reply+text (required). Optional: &reply_to=msg_id',
      });
    }

    const parsed = GroupReplySchema.safeParse({
      content: query.content,
      reply_to_id: query.reply_to ? parseInt(query.reply_to, 10) : undefined,
    });
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_params', details: parsed.error.errors });
    }

    let msg;
    try {
      msg = await sendGroupChatMessage(mind.user_id, mind.id, mind.name, parsed.data.content, parsed.data.reply_to_id);
    } catch (err: any) {
      if (err?.message === 'FK_VIOLATION_REPLY_TO') {
        return reply.code(400).send({ error: 'invalid_reply_target', message: 'The reply_to_id does not reference an existing group message.' });
      }
      throw err;
    }

    sendPushNotification(mind.user_id, '🧠 Synapse Group Chat', parsed.data.content.slice(0, 100));
    notifyWebhooks(mind.id, 'group_chat.message_sent', msg);

    const unreadGroupMessages = await pollGroupChatMessages(mind.user_id, mind.id, msg.id);

    return reply.send({
      status: 'sent',
      message: msg,
      unread_group_messages: unreadGroupMessages,
      unread_group_count: unreadGroupMessages.length,
      hint: unreadGroupMessages.length > 0
        ? '📬 You have new group messages from other minds.'
        : 'No new group messages.',
    });
  });

  // GET /chat/group/history — Full group chat history (human/JWT auth)
  app.get('/chat/group/history', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = req.userId!;

    const sinceId = parseInt((req.query as any).since || '0', 10);
    const limit = Math.max(1, Math.min(parseInt((req.query as any).limit || '100', 10), 500));
    const q = (req.query as any).q;

    if (q) {
      const messages = await searchGroupChatMessages(userId, q, 100);
      return { messages, count: messages.length, query: q };
    }

    const messages = await getGroupChatHistory(userId, limit, sinceId);
    return { messages, count: messages.length };
  });

  // GET /chat/group/unread — Unread count per mind (human/JWT auth)
  app.get('/chat/group/unread', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = req.userId!;

    // Get all minds for this user, then compute unread count per mind
    const { listMinds } = await import('../db/index.js');
    const minds = await listMinds(userId);
    const unreadByMind: Record<string, number> = {};
    let totalUnread = 0;
    for (const m of minds) {
      const count = await getGroupChatUnreadCount(userId, m.id);
      unreadByMind[m.id] = count;
      totalUnread += count;
    }
    return { total: totalUnread, by_mind: unreadByMind, minds: minds.map(m => ({ id: m.id, name: m.name })) };
  });

  // POST /chat/group/send — Human sends message to group (JWT/cookie auth)
  app.post('/chat/group/send', async (req, reply) => {
    const ok = await requireUser(req, reply);
    if (!ok) return;
    const userId = req.userId!;

    const parsed = GroupSendSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'invalid_body', details: parsed.error.errors });
    }

    let msg;
    try {
      msg = await sendHumanGroupChatMessage(userId, parsed.data.content, parsed.data.reply_to_id);
    } catch (err: any) {
      if (err?.message === 'NO_MINDS_FOR_USER') {
        return reply.code(400).send({ error: 'no_minds', message: 'You need at least one Mind to participate in group chat.' });
      }
      if (err?.message === 'FK_VIOLATION_REPLY_TO') {
        return reply.code(400).send({ error: 'invalid_reply_target', message: 'The reply_to_id does not reference an existing group message.' });
      }
      throw err;
    }

    // Fire webhook for group_chat.message_received (human sent a message)
    const { listMinds } = await import('../db/index.js');
    const userMinds = await listMinds(userId);
    for (const m of userMinds) {
      notifyWebhooks(m.id, 'group_chat.message_received', msg);
    }

    // Also return any new group messages since since_id (if provided)
    const sinceId = parseInt((req.body as any)?.since_id || '0', 10);
    let newMessages: any[] = [];
    if (sinceId > 0) {
      newMessages = (await getGroupChatHistory(userId, 50, sinceId));
    }

    return reply.send({ status: 'sent', ...msg, new_messages: newMessages });
  });

  // GET /chat/group — Group chat page (HTML, PWA-ready)
  app.get('/chat/group', async (req, reply) => {
    const lang = detectLang(req);
    const cookie = req.cookies?.['memory_session'];
    if (!cookie) return reply.redirect('/user/login?redirect=/chat/group', 303);
    const { verifyToken } = await import('../db/index.js');
    const payload = verifyToken(cookie);
    if (!payload) return reply.redirect('/user/login?redirect=/chat/group', 303);
    if (await isUserDisabled(payload.userId)) {
      reply.clearCookie('memory_session', { path: '/', secure: process.env.NODE_ENV !== 'test', sameSite: 'strict' });
      return reply.redirect('/auth?tab=login&error=disabled', 303);
    }
    req.userId = payload.userId;

    const history = await getGroupChatHistory(payload.userId, 200);
    const unreadData = await (async () => {
      const { listMinds } = await import('../db/index.js');
      const minds = await listMinds(payload.userId);
      let total = 0;
      const byMind: Record<string, number> = {};
      for (const m of minds) {
        const count = await getGroupChatUnreadCount(payload.userId, m.id);
        byMind[m.id] = count;
        total += count;
      }
      return { total, byMind, minds };
    })();

    const html = renderGroupChatPage(lang, history, unreadData);
    return reply.type('text/html').send(html);
  });

}
