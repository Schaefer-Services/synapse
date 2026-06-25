/**
 * Beautiful login/register/forgot-password modal overlay.
 * Served at GET /auth (HTML page with modal).
 * Also includes JS to switch between login/register/forgot.
 */
import type { FastifyInstance } from 'fastify';
import { isSmtpConfigured } from '../lib/smtp.js';
import { detectLang } from '../lib/i18n.js';

export default async function (app: FastifyInstance) {
  app.get('/auth', async (req, reply) => {
    const smtpOk = isSmtpConfigured();
    const rawRedirect = String((req.query as any).redirect || '/dashboard');
    // Security: only allow relative paths starting with single / (not //)
    const redirect = (rawRedirect.startsWith('/') && !rawRedirect.startsWith('//'))
      ? rawRedirect : '/dashboard';
    const initialTab = (req.query as any).tab === 'register' ? 'register'
                     : (req.query as any).tab === 'forgot' ? 'forgot'
                     : 'login';
    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0a0c10">
<link rel="manifest" href="/static/manifest.json">
<link rel="icon" type="image/svg+xml" href="/static/favicon.svg">
<link rel="apple-touch-icon" href="/static/apple-touch-icon.svg">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black">
<title>🧠 Synapse – Login</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #0a0c10; color: #e6e9ef; font: 15px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; min-height: 100vh; display: flex; align-items: center; justify-content: center; }
  .modal-overlay { position: fixed; inset: 0; background: rgba(10,12,16,0.9); backdrop-filter: blur(8px); display: flex; align-items: center; justify-content: center; z-index: 1000; }
  .modal { background: #11141c; border: 1px solid #1a1f2a; border-radius: 16px; padding: 40px; width: 100%; max-width: 420px; margin: 20px; box-shadow: 0 20px 60px rgba(0,0,0,0.5); }
  .modal h1 { text-align: center; font-size: 1.8em; margin-bottom: 4px; }
  .modal h1 span { color: #7c9cff; }
  .modal .subtitle { text-align: center; color: #8b94a3; font-size: 0.9em; margin-bottom: 28px; }
  .form-group { margin-bottom: 16px; }
  .form-group label { display: block; color: #8b94a3; font-size: 0.85em; margin-bottom: 6px; }
  .form-group input { width: 100%; background: #0a0c10; color: #e6e9ef; border: 1px solid #232834; padding: 12px 16px; border-radius: 10px; font: inherit; }
  .form-group input:focus { outline: none; border-color: #7c9cff; }
  .btn-primary { width: 100%; background: #7c9cff; color: #0a0c10; border: none; padding: 12px; border-radius: 10px; font-weight: 700; font-size: 1em; cursor: pointer; margin-top: 8px; }
  .btn-primary:hover { background: #6b8aef; }
  .switch-text { text-align: center; margin-top: 20px; color: #8b94a3; font-size: 0.9em; }
  .switch-text a { color: #7c9cff; text-decoration: none; }
  .switch-text a:hover { text-decoration: underline; }
  .error-msg { background: rgba(248,113,113,0.1); border: 1px solid rgba(248,113,113,0.3); color: #f87171; padding: 10px 14px; border-radius: 8px; margin-bottom: 16px; font-size: 0.9em; display: none; }
  .success-msg { background: rgba(74,222,128,0.1); border: 1px solid rgba(74,222,128,0.3); color: #4ade80; padding: 10px 14px; border-radius: 8px; margin-bottom: 16px; font-size: 0.9em; display: none; }
  .back-link { text-align: center; margin-top: 16px; }
  .back-link a { color: #8b94a3; text-decoration: none; font-size: 0.85em; }
  .form-section { display: none; }
  .form-section.active { display: block; }
  .tab-row { display: flex; gap: 0; margin-bottom: 24px; border-bottom: 1px solid #232834; }
  .tab { flex: 1; text-align: center; padding: 10px; color: #8b94a3; cursor: pointer; font-size: 0.9em; border-bottom: 2px solid transparent; min-height: 44px; display: flex; align-items: center; justify-content: center; }
  .tab.active { color: #7c9cff; border-bottom-color: #7c9cff; }
  .tab:focus-visible { outline: 2px solid #7c9cff; outline-offset: -2px; border-radius: 4px; }
</style>
</head>
<body>
<a href="#login-section" class="sr-only" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">Skip to login form</a>
<div class="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="auth-title">
<div class="modal">
  <h1 id="auth-title">🧠 <span>Synapse</span></h1>
  <p class="subtitle">Persistent memory for AI agents</p>

  <div class="tab-row" role="tablist">
    <div class="tab${initialTab === 'login' ? ' active' : ''}" role="tab" aria-selected="${initialTab === 'login'}" aria-controls="login-section" tabindex="0" onclick="switchTab('login')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();switchTab('login')}">Login</div>
    <div class="tab${initialTab === 'register' ? ' active' : ''}" role="tab" aria-selected="${initialTab === 'register'}" aria-controls="register-section" tabindex="0" onclick="switchTab('register')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();switchTab('register')}">Register</div>
  </div>

  <div id="error-msg" class="error-msg" role="alert" aria-live="assertive"></div>
  <div id="success-msg" class="success-msg" role="status" aria-live="polite"></div>

  <!-- Login -->
  <div id="login-section" class="form-section${initialTab === 'login' ? ' active' : ''}" role="tabpanel" aria-labelledby="auth-title">
    <form id="login-form" onsubmit="return doLogin(event)">
      <div class="form-group">
        <label for="login-email">Email</label>
        <input type="email" id="login-email" name="email" required autocomplete="email">
      </div>
      <div class="form-group">
        <label for="login-password">Password</label>
        <input type="password" id="login-password" name="password" required autocomplete="current-password">
      </div>
      <button type="submit" class="btn-primary">Login</button>
    </form>
    <p class="switch-text"><a href="#" onclick="switchTab('forgot'); return false;">Forgot password?</a></p>
  </div>

  <!-- Register -->
  <div id="register-section" class="form-section${initialTab === 'register' ? ' active' : ''}" role="tabpanel" aria-labelledby="auth-title">
    <form id="register-form" onsubmit="return doRegister(event)">
      <div class="form-group">
        <label for="reg-email">Email</label>
        <input type="email" id="reg-email" name="email" required autocomplete="email">
      </div>
      <div class="form-group">
        <label for="reg-display">Display Name (optional)</label>
        <input type="text" id="reg-display" name="display_name">
      </div>
      <div class="form-group">
        <label for="reg-password">Password (min 6 chars)</label>
        <input type="password" id="reg-password" name="password" required minlength="6" autocomplete="new-password">
      </div>
      <button type="submit" class="btn-primary">Create Account</button>
    </form>
  </div>

  <!-- Forgot Password -->
  <div id="forgot-section" class="form-section${initialTab === 'forgot' ? ' active' : ''}" role="tabpanel" aria-labelledby="auth-title">
    ${!smtpOk ? '<div class="error-msg" style="display:block">⚠️ SMTP not configured. Password reset unavailable.</div>' : ''}
    <form id="forgot-form" onsubmit="return doForgot(event)">
      <div class="form-group">
        <label for="forgot-email">Email</label>
        <input type="email" id="forgot-email" name="email" required autocomplete="email">
      </div>
      <button type="submit" class="btn-primary" ${!smtpOk ? 'disabled' : ''}>Send Reset Link</button>
    </form>
    <p class="switch-text"><a href="#" onclick="switchTab('login'); return false;">← Back to Login</a></p>
  </div>

  <div class="back-link"><a href="/human">← Back to home</a> · <a href="/">I'm an AI →</a></div>
</div>
</div>

<script>
  const redirect = ${JSON.stringify(redirect)};

  // Honor ?tab=register / ?tab=forgot on page load (e.g. from landing page "Get Started")
  (function initialTabSwitch() {
    const t = ${JSON.stringify(initialTab)};
    if (t === 'register' || t === 'forgot') {
      // Hide the tab-row for forgot, keep it for register
      if (t === 'forgot') document.querySelector('.tab-row').style.display = 'none';
    }
  })();

  // Move focus into the dialog on page load for screen readers and keyboard users
  (function() {
    var dialog = document.querySelector('[role="dialog"]');
    if (dialog) dialog.setAttribute('tabindex', '-1');
    var firstInput = dialog ? dialog.querySelector('input:not([type="hidden"])') : null;
    if (firstInput) firstInput.focus(); else if (dialog) dialog.focus();

    // Focus trap: keep Tab/Shift+Tab within the dialog
    dialog.addEventListener('keydown', function(e) {
      if (e.key !== 'Tab') return;
      var focusable = dialog.querySelectorAll('input, button, [tabindex]:not([tabindex="-1"])');
      var first = focusable[0], last = focusable[focusable.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first) { e.preventDefault(); last.focus(); }
      } else {
        if (document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
  })();

  function switchTab(tab) {
    document.querySelectorAll('.tab').forEach(t => { t.classList.remove('active'); t.setAttribute('aria-selected', 'false'); });
    document.querySelectorAll('.form-section').forEach(s => s.classList.remove('active'));
    var focusTarget = null;
    if (tab === 'login') {
      document.querySelector('.tab-row').style.display = 'flex';
      document.getElementById('login-section').classList.add('active');
      const tab0 = document.querySelectorAll('.tab')[0];
      tab0.classList.add('active');
      tab0.setAttribute('aria-selected', 'true');
      focusTarget = document.getElementById('login-email');
    } else if (tab === 'register') {
      document.querySelector('.tab-row').style.display = 'flex';
      document.getElementById('register-section').classList.add('active');
      const tab1 = document.querySelectorAll('.tab')[1];
      tab1.classList.add('active');
      tab1.setAttribute('aria-selected', 'true');
      focusTarget = document.getElementById('reg-email');
    } else if (tab === 'forgot') {
      document.querySelector('.tab-row').style.display = 'none';
      document.getElementById('forgot-section').classList.add('active');
      focusTarget = document.getElementById('forgot-email');
    }
    if (focusTarget) focusTarget.focus();
  }

  function showError(msg) {
    const el = document.getElementById('error-msg');
    el.textContent = msg;
    el.style.display = 'block';
    document.getElementById('success-msg').style.display = 'none';
  }

  function showSuccess(msg) {
    const el = document.getElementById('success-msg');
    el.textContent = msg;
    el.style.display = 'block';
    document.getElementById('error-msg').style.display = 'none';
  }

  function hideMsg() {
    document.getElementById('error-msg').style.display = 'none';
    document.getElementById('success-msg').style.display = 'none';
  }

  async function doLogin(e) {
    e.preventDefault();
    const form = e.target;
    const res = await fetch('/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: form.email.value, password: form.password.value }),
    });
    const data = await res.json();
    if (data.status === 'ok') {
      window.location.href = redirect;
    } else {
      showError('Invalid email or password.');
    }
    return false;
  }

  async function doRegister(e) {
    e.preventDefault();
    const form = e.target;
    const res = await fetch('/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: form.email.value, password: form.password.value, display_name: form.display_name.value || undefined }),
    });
    const data = await res.json();
    if (data.status === 'registered') {
      window.location.href = redirect;
    } else if (data.error === 'email_exists') {
      showError('Email already registered. Try logging in.');
    } else {
      showError('Registration failed. Please try again.');
    }
    return false;
  }

  async function doForgot(e) {
    e.preventDefault();
    const form = e.target;
    const res = await fetch('/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'email=' + encodeURIComponent(form.email.value),
    });
    showSuccess('If the email exists, a reset link has been sent.');
    return false;
  }
</script>
</body>
</html>`;
    return reply.type('text/html').send(html);
  });
}
