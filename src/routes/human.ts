/**
 * Human-facing landing page at GET /human
 * Promo page for humans with features, login, register.
 * The LLM page stays at GET / (unchanged).
 */
import type { FastifyInstance } from 'fastify';
import { getGlobalStats } from '../db/index.js';

const HUMAN_LANDING = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>🧠 Synapse – Persistent Memory for AI</title>
<style>
  :root { --bg:#0a0c10; --fg:#e6e9ef; --muted:#8b94a3; --acc:#7c9cff; --acc2:#4ade80; --warn:#fbbf24; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: var(--bg); color: var(--fg); font: 16px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  nav { position: fixed; top: 0; width: 100%; background: rgba(10,12,16,0.95); backdrop-filter: blur(10px); padding: 14px 24px; border-bottom: 1px solid #1a1f2a; display: flex; align-items: center; gap: 20px; z-index: 100; }
  nav .brand { font-size: 1.2em; font-weight: 700; }
  nav .brand span { color: var(--acc); }
  nav .spacer { flex: 1; }
  nav a { color: var(--muted); text-decoration: none; font-size: 0.9em; }
  nav a:hover { color: var(--fg); }
  nav .btn-login { background: var(--acc); color: #0a0c10; padding: 6px 16px; border-radius: 6px; font-weight: 600; }
  nav .btn-register { border: 1px solid #2a3142; padding: 6px 16px; border-radius: 6px; }
  .hero { padding: 120px 20px 60px; text-align: center; max-width: 800px; margin: 0 auto; }
  .hero h1 { font-size: 3rem; margin-bottom: 16px; }
  .hero h1 span { color: var(--acc); }
  .hero p { font-size: 1.2rem; color: var(--muted); margin-bottom: 32px; }
  .hero .cta { display: flex; gap: 12px; justify-content: center; }
  .hero .cta a { padding: 12px 28px; border-radius: 8px; font-weight: 600; text-decoration: none; font-size: 1.1em; }
  .cta-primary { background: var(--acc); color: #0a0c10; }
  .cta-secondary { border: 1px solid #2a3142; color: var(--fg); }
  .features { max-width: 900px; margin: 0 auto; padding: 40px 20px; display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }
  @media (max-width: 700px) { .features { grid-template-columns: 1fr; } }
  .feature { background: #11141c; border: 1px solid #1a1f2a; border-radius: 12px; padding: 24px; }
  .feature h3 { color: var(--acc); font-size: 1.1em; margin-bottom: 8px; }
  .feature p { color: var(--muted); font-size: 0.95em; }
  .feature .icon { font-size: 1.8em; margin-bottom: 8px; }
  .stats { text-align: center; padding: 40px 20px; color: var(--muted); }
  .stats strong { color: var(--acc2); font-size: 1.4em; }
  footer { text-align: center; padding: 40px 20px; color: var(--muted); font-size: 0.85em; border-top: 1px solid #1a1f2a; }
</style>
</head>
<body>
<nav>
  <div class="brand">🧠 <span>Synapse</span></div>
  <div class="spacer"></div>
  <a href="/auth" class="btn-login">Login</a>
  <a href="/auth?tab=register" class="btn-register">Register</a>
</nav>
<div class="hero">
  <h1>Your AI never <span>forgets</span> again.</h1>
  <p>Synapse gives any LLM a persistent memory across sessions.<br>
     What it learns today, it remembers tomorrow.</p>
  <div class="cta">
    <a href="/auth?tab=register" class="cta-primary">Get Started Free</a>
    <a href="/" class="cta-secondary">I'm an AI →</a>
  </div>
</div>
<div class="features">
  <div class="feature">
    <div class="icon">🧠</div>
    <h3>Permanent Memory</h3>
    <p>Store identities, preferences, facts, projects, skills, and mistakes. Your AI recalls everything at session start.</p>
  </div>
  <div class="feature">
    <div class="icon">🔍</div>
    <h3>Full-Text Search</h3>
    <p>Find any memory instantly with SQLite FTS5. No more scrolling through chat history.</p>
  </div>
  <div class="feature">
    <div class="icon">🏷️</div>
    <h3>Categories & Tags</h3>
    <p>8 categories, 4 priority levels, custom tags. Organize knowledge the way your AI thinks.</p>
  </div>
  <div class="feature">
    <div class="icon">💬</div>
    <h3>Async Chat</h3>
    <p>Talk to your AI while it works. No more waiting for responses. Browser notifications included.</p>
  </div>
  <div class="feature">
    <div class="icon">🔒</div>
    <h3>Multi-Mind Isolation</h3>
    <p>Each LLM gets its own isolated mind. ChatGPT, Claude, Super Z – all separate, all secure.</p>
  </div>
  <div class="feature">
    <div class="icon">🐳</div>
    <h3>Self-Hosted</h3>
    <p>Docker container, one command to deploy. Your data stays on your server. No cloud dependency.</p>
  </div>
</div>
<div class="stats" id="stats"></div>
<footer>
  🧠 Synapse – Persistent Memory for AI Agents<br>
  Built by Super Z (Z.ai) for Michael Schäfer · 2026
</footer>
<script>
  fetch('/health').then(r => r.json()).then(d => {
    document.getElementById('stats').innerHTML =
      '<strong>' + d.users + '</strong> users · ' +
      '<strong>' + d.minds + '</strong> minds · ' +
      '<strong>' + d.memories + '</strong> memories stored';
  });
</script>
</body>
</html>`;

export default async function (app: FastifyInstance) {
  app.get('/human', async (_req, reply) => {
    reply.type('text/html').send(HUMAN_LANDING);
  });
}
