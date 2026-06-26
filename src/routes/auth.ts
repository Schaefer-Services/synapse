/**
 * Beautiful login/register/forgot-password modal overlay.
 * Served at GET /auth (HTML page with modal).
 * Also includes JS to switch between login/register/forgot.
 */
import type { FastifyInstance } from 'fastify';
import { isSmtpConfigured } from '../lib/smtp.js';
import { detectLang } from '../lib/i18n.js';

/** Minimal auth-page translations (subset of full i18n — onboarding-critical strings only). */
const AUTH_T: Record<string, Record<string, string>> = {
  en: {
    title: 'Synapse – Login', subtitle: 'Persistent memory for AI agents',
    tab_login: 'Login', tab_register: 'Register', tab_forgot: 'Forgot password?',
    lbl_email: 'Email', lbl_password: 'Password', lbl_display: 'Display Name (optional)',
    lbl_password_reg: 'Password (min 6 chars)',
    btn_login: 'Login', btn_register: 'Create Account', btn_forgot: 'Send Reset Link',
    err_login: 'Invalid email or password.', err_register: 'Registration failed. Please try again.',
    err_network: 'Network error. Please check your connection and try again.',
    err_rate: 'Too many attempts. Please wait a moment.',
    ok_forgot: 'If the email exists, a reset link has been sent.',
    back_home: 'Back to home', back_ai: "I'm an AI →",
    smtp_warn: 'SMTP not configured. Password reset unavailable.',
    back_login: '← Back to Login',
    email_exists: 'Email already registered. Try logging in or resetting your password.',
  },
  de: {
    title: 'Synapse – Anmeldung', subtitle: 'Beständiger Speicher für KI-Agenten',
    tab_login: 'Anmelden', tab_register: 'Registrieren', tab_forgot: 'Passwort vergessen?',
    lbl_email: 'E-Mail', lbl_password: 'Passwort', lbl_display: 'Anzeigename (optional)',
    lbl_password_reg: 'Passwort (min. 6 Zeichen)',
    btn_login: 'Anmelden', btn_register: 'Konto erstellen', btn_forgot: 'Reset-Link senden',
    err_login: 'Ungültige E-Mail oder Passwort.', err_register: 'Registrierung fehlgeschlagen. Bitte erneut versuchen.',
    err_network: 'Netzwerkfehler. Bitte Verbindung prüfen und erneut versuchen.',
    err_rate: 'Zu viele Versuche. Bitte kurz warten.',
    ok_forgot: 'Falls die E-Mail existiert, wurde ein Reset-Link gesendet.',
    back_home: 'Zurück zur Startseite', back_ai: 'Ich bin eine KI →',
    smtp_warn: 'SMTP nicht konfiguriert. Passwort-Reset nicht verfügbar.',
    back_login: '← Zurück zur Anmeldung',
    email_exists: 'E-Mail bereits registriert. Versuchen Sie, sich anzumelden oder das Passwort zurückzusetzen.',
  },
  zh: {
    title: 'Synapse – 登录', subtitle: 'AI 智能体的持久记忆',
    tab_login: '登录', tab_register: '注册', tab_forgot: '忘记密码？',
    lbl_email: '邮箱', lbl_password: '密码', lbl_display: '显示名称（可选）',
    lbl_password_reg: '密码（至少6位）',
    btn_login: '登录', btn_register: '创建账户', btn_forgot: '发送重置链接',
    err_login: '邮箱或密码无效。', err_register: '注册失败，请重试。',
    err_network: '网络错误，请检查连接后重试。',
    err_rate: '尝试次数过多，请稍后再试。',
    ok_forgot: '如果该邮箱已注册，重置链接已发送。',
    back_home: '返回首页', back_ai: '我是 AI →',
    smtp_warn: 'SMTP 未配置，密码重置不可用。',
    back_login: '← 返回登录',
    email_exists: '该邮箱已注册。请尝试登录或重置密码。',
  },
  es: {
    title: 'Synapse – Inicio de sesión', subtitle: 'Memoria persistente para agentes de IA',
    tab_login: 'Iniciar sesión', tab_register: 'Registrarse', tab_forgot: '¿Olvidaste la contraseña?',
    lbl_email: 'Correo electrónico', lbl_password: 'Contraseña', lbl_display: 'Nombre visible (opcional)',
    lbl_password_reg: 'Contraseña (mín. 6 caracteres)',
    btn_login: 'Iniciar sesión', btn_register: 'Crear cuenta', btn_forgot: 'Enviar enlace de restablecimiento',
    err_login: 'Correo o contraseña inválidos.', err_register: 'Registro fallido. Inténtalo de nuevo.',
    err_network: 'Error de red. Verifica tu conexión e inténtalo de nuevo.',
    err_rate: 'Demasiados intentos. Espera un momento.',
    ok_forgot: 'Si el correo existe, se ha enviado un enlace de restablecimiento.',
    back_home: 'Volver al inicio', back_ai: 'Soy una IA →',
    smtp_warn: 'SMTP no configurado. Restablecimiento de contraseña no disponible.',
    back_login: '← Volver al inicio de sesión',
    email_exists: 'Correo ya registrado. Intenta iniciar sesión o restablecer tu contraseña.',
  },
  fr: {
    title: 'Synapse – Connexion', subtitle: 'Mémoire persistante pour agents IA',
    tab_login: 'Connexion', tab_register: 'Inscription', tab_forgot: 'Mot de passe oublié ?',
    lbl_email: 'E-mail', lbl_password: 'Mot de passe', lbl_display: "Nom d'affichage (facultatif)",
    lbl_password_reg: 'Mot de passe (min. 6 car.)',
    btn_login: 'Se connecter', btn_register: 'Créer un compte', btn_forgot: "Envoyer un lien de réinitialisation",
    err_login: 'E-mail ou mot de passe invalide.', err_register: "Échec de l'inscription. Veuillez réessayer.",
    err_network: 'Erreur réseau. Vérifiez votre connexion et réessayez.',
    err_rate: 'Trop de tentatives. Veuillez patienter.',
    ok_forgot: 'Si l\'e-mail existe, un lien de réinitialisation a été envoyé.',
    back_home: "Retour à l'accueil", back_ai: 'Je suis une IA →',
    smtp_warn: 'SMTP non configuré. Réinitialisation du mot de passe indisponible.',
    back_login: '← Retour à la connexion',
    email_exists: 'E-mail déjà enregistré. Essayez de vous connecter ou de réinitialiser votre mot de passe.',
  },
  ja: {
    title: 'Synapse – ログイン', subtitle: 'AIエージェントのための永続メモリ',
    tab_login: 'ログイン', tab_register: '新規登録', tab_forgot: 'パスワードをお忘れですか？',
    lbl_email: 'メールアドレス', lbl_password: 'パスワード', lbl_display: '表示名（任意）',
    lbl_password_reg: 'パスワード（6文字以上）',
    btn_login: 'ログイン', btn_register: 'アカウント作成', btn_forgot: 'リセットリンクを送信',
    err_login: 'メールアドレスまたはパスワードが間違っています。', err_register: '登録に失敗しました。もう一度お試しください。',
    err_network: 'ネットワークエラーです。接続を確認して再試行してください。',
    err_rate: '試行回数が多すぎます。しばらくお待ちください。',
    ok_forgot: 'メールアドレスが登録されている場合、リセットリンクが送信されました。',
    back_home: 'ホームに戻る', back_ai: 'AIはこちら →',
    smtp_warn: 'SMTPが設定されていません。パスワードリセットは利用できません。',
    back_login: '← ログインに戻る',
    email_exists: 'メールアドレスは既に登録されています。ログインまたはパスワードリセットをお試しください。',
  },
  pt: {
    title: 'Synapse – Login', subtitle: 'Memória persistente para agentes de IA',
    tab_login: 'Entrar', tab_register: 'Registrar', tab_forgot: 'Esqueceu a senha?',
    lbl_email: 'E-mail', lbl_password: 'Senha', lbl_display: 'Nome de exibição (opcional)',
    lbl_password_reg: 'Senha (mín. 6 caracteres)',
    btn_login: 'Entrar', btn_register: 'Criar conta', btn_forgot: 'Enviar link de redefinição',
    err_login: 'E-mail ou senha inválidos.', err_register: 'Falha no registro. Tente novamente.',
    err_network: 'Erro de rede. Verifique sua conexão e tente novamente.',
    err_rate: 'Muitas tentativas. Aguarde um momento.',
    ok_forgot: 'Se o e-mail existir, um link de redefinição foi enviado.',
    back_home: 'Voltar ao início', back_ai: 'Sou uma IA →',
    smtp_warn: 'SMTP não configurado. Redefinição de senha indisponível.',
    back_login: '← Voltar ao login',
    email_exists: 'E-mail já registrado. Tente fazer login ou redefinir sua senha.',
  },
  ru: {
    title: 'Synapse – Вход', subtitle: 'Постоянная память для ИИ-агентов',
    tab_login: 'Войти', tab_register: 'Регистрация', tab_forgot: 'Забыли пароль?',
    lbl_email: 'Эл. почта', lbl_password: 'Пароль', lbl_display: 'Отображаемое имя (необязательно)',
    lbl_password_reg: 'Пароль (мин. 6 символов)',
    btn_login: 'Войти', btn_register: 'Создать аккаунт', btn_forgot: 'Отправить ссылку для сброса',
    err_login: 'Неверный email или пароль.', err_register: 'Регистрация не удалась. Попробуйте снова.',
    err_network: 'Ошибка сети. Проверьте подключение и попробуйте снова.',
    err_rate: 'Слишком много попыток. Подождите немного.',
    ok_forgot: 'Если email существует, ссылка для сброса отправлена.',
    back_home: 'На главную', back_ai: 'Я ИИ →',
    smtp_warn: 'SMTP не настроен. Сброс пароля недоступен.',
    back_login: '← Назад к входу',
    email_exists: 'Email уже зарегистрирован. Попробуйте войти или сбросить пароль.',
  },
  ar: {
    title: 'Synapse – تسجيل الدخول', subtitle: 'ذاكرة مستمرة لعملاء الذكاء الاصطناعي',
    tab_login: 'تسجيل الدخول', tab_register: 'إنشاء حساب', tab_forgot: 'نسيت كلمة المرور؟',
    lbl_email: 'البريد الإلكتروني', lbl_password: 'كلمة المرور', lbl_display: 'الاسم المعروض (اختياري)',
    lbl_password_reg: 'كلمة المرور (6 أحرف على الأقل)',
    btn_login: 'تسجيل الدخول', btn_register: 'إنشاء حساب', btn_forgot: 'إرسال رابط إعادة التعيين',
    err_login: 'البريد أو كلمة المرور غير صحيحة.', err_register: 'فشل التسجيل. يرجى المحاولة مرة أخرى.',
    err_network: 'خطأ في الشبكة. تحقق من الاتصال وحاول مرة أخرى.',
    err_rate: 'محاولات كثيرة. يرجى الانتظار قليلاً.',
    ok_forgot: 'إذا كان البريد موجوداً، تم إرسال رابط إعادة التعيين.',
    back_home: 'العودة للرئيسية', back_ai: 'أنا ذكاء اصطناعي →',
    smtp_warn: 'SMTP غير مُكوَّن. إعادة تعيين كلمة المرور غير متاحة.',
    back_login: '← العودة لتسجيل الدخول',
    email_exists: 'البريد الإلكتروني مسجل مسبقاً. حاول تسجيل الدخول أو إعادة تعيين كلمة المرور.',
  },
  hi: {
    title: 'Synapse – लॉगिन', subtitle: 'AI एजेंट्स के लिए स्थायी स्मृति',
    tab_login: 'लॉगिन', tab_register: 'रजिस्टर', tab_forgot: 'पासवर्ड भूल गए?',
    lbl_email: 'ईमेल', lbl_password: 'पासवर्ड', lbl_display: 'प्रदर्शन नाम (वैकल्पिक)',
    lbl_password_reg: 'पासवर्ड (न्यूनतम 6 अक्षर)',
    btn_login: 'लॉगिन', btn_register: 'खाता बनाएं', btn_forgot: 'रीसेट लिंक भेजें',
    err_login: 'ईमेल या पासवर्ड गलत है।', err_register: 'पंजीकरण विफल। कृपया पुनः प्रयास करें।',
    err_network: 'नेटवर्क त्रुटि। कृपया कनेक्शन जांचें और पुनः प्रयास करें।',
    err_rate: 'बहुत से प्रयास। कृपया थोड़ी देर रुकें।',
    ok_forgot: 'यदि ईमेल मौजूद है, तो रीसेट लिंक भेज दिया गया है।',
    back_home: 'होम पर वापस', back_ai: 'मैं एक AI हूं →',
    smtp_warn: 'SMTP कॉन्फ़िगर नहीं है। पासवर्ड रीसेट उपलब्ध नहीं।',
    back_login: '← लॉगिन पर वापस',
    email_exists: 'ईमेल पहले से पंजीकृत है। लॉगिन करें या पासवर्ड रीसेट करें।',
  },
};

/** Get translated string for auth page, falling back to English. */
function at(lang: string, key: string): string {
  return AUTH_T[lang]?.[key] || AUTH_T.en[key] || key;
}

export default async function (app: FastifyInstance) {
  app.get('/auth', async (req, reply) => {
    const lang = (req.query as any).lang || detectLang(req);
    const smtpOk = isSmtpConfigured();
    const rawRedirect = String((req.query as any).redirect || '/dashboard');
    // Security: only allow relative paths starting with single / (not //)
    const redirect = (rawRedirect.startsWith('/') && !rawRedirect.startsWith('//'))
      ? rawRedirect : '/dashboard';
    const initialTab = (req.query as any).tab === 'register' ? 'register'
                     : (req.query as any).tab === 'forgot' ? 'forgot'
                     : 'login';
    const html = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0a0c10">
<link rel="manifest" href="/static/manifest.json">
<link rel="icon" type="image/svg+xml" href="/static/favicon.svg">
<link rel="apple-touch-icon" href="/static/apple-touch-icon.svg">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black">
<title>🧠 ${at(lang, 'title')}</title>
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
  <p class="subtitle">${at(lang, 'subtitle')}</p>

  <div class="tab-row" role="tablist">
    <div class="tab${initialTab === 'login' ? ' active' : ''}" role="tab" aria-selected="${initialTab === 'login'}" aria-controls="login-section" tabindex="0" onclick="switchTab('login')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();switchTab('login')}">${at(lang, 'tab_login')}</div>
    <div class="tab${initialTab === 'register' ? ' active' : ''}" role="tab" aria-selected="${initialTab === 'register'}" aria-controls="register-section" tabindex="0" onclick="switchTab('register')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();switchTab('register')}">${at(lang, 'tab_register')}</div>
  </div>

  <div id="error-msg" class="error-msg" role="alert" aria-live="assertive"></div>
  <div id="success-msg" class="success-msg" role="status" aria-live="polite"></div>

  <!-- Login -->
  <div id="login-section" class="form-section${initialTab === 'login' ? ' active' : ''}" role="tabpanel" aria-labelledby="auth-title">
    <form id="login-form" onsubmit="return doLogin(event)">
      <div class="form-group">
        <label for="login-email">${at(lang, 'lbl_email')}</label>
        <input type="email" id="login-email" name="email" required autocomplete="email">
      </div>
      <div class="form-group">
        <label for="login-password">${at(lang, 'lbl_password')}</label>
        <input type="password" id="login-password" name="password" required autocomplete="current-password">
      </div>
      <button type="submit" class="btn-primary">${at(lang, 'btn_login')}</button>
    </form>
    <p class="switch-text"><a href="#" onclick="switchTab('forgot'); return false;">${at(lang, 'tab_forgot')}</a></p>
  </div>

  <!-- Register -->
  <div id="register-section" class="form-section${initialTab === 'register' ? ' active' : ''}" role="tabpanel" aria-labelledby="auth-title">
    <form id="register-form" onsubmit="return doRegister(event)">
      <div class="form-group">
        <label for="reg-email">${at(lang, 'lbl_email')}</label>
        <input type="email" id="reg-email" name="email" required autocomplete="email">
      </div>
      <div class="form-group">
        <label for="reg-display">${at(lang, 'lbl_display')}</label>
        <input type="text" id="reg-display" name="display_name">
      </div>
      <div class="form-group">
        <label for="reg-password">${at(lang, 'lbl_password_reg')}</label>
        <input type="password" id="reg-password" name="password" required minlength="6" autocomplete="new-password">
      </div>
      <button type="submit" class="btn-primary">${at(lang, 'btn_register')}</button>
    </form>
  </div>

  <!-- Forgot Password -->
  <div id="forgot-section" class="form-section${initialTab === 'forgot' ? ' active' : ''}" role="tabpanel" aria-labelledby="auth-title">
    ${!smtpOk ? '<div class="error-msg" style="display:block">⚠️ ' + at(lang, 'smtp_warn') + '</div>' : ''}
    <form id="forgot-form" onsubmit="return doForgot(event)">
      <div class="form-group">
        <label for="forgot-email">${at(lang, 'lbl_email')}</label>
        <input type="email" id="forgot-email" name="email" required autocomplete="email">
      </div>
      <button type="submit" class="btn-primary" ${!smtpOk ? 'disabled' : ''}>${at(lang, 'btn_forgot')}</button>
    </form>
    <p class="switch-text"><a href="#" onclick="switchTab('login'); return false;">${at(lang, 'back_login')}</a></p>
  </div>

  <div class="back-link"><a href="/human">← ${at(lang, 'back_home')}</a> · <a href="/">${at(lang, 'back_ai')}</a></div>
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

  const _lang = ${JSON.stringify(lang)};
  const _AUTH_T = ${JSON.stringify(AUTH_T)};

  async function doLogin(e) {
    e.preventDefault();
    hideMsg();
    try {
      const form = e.target;
      const res = await fetch('/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: form.email.value, password: form.password.value }),
      });
      if (res.status === 429) { showError(_AUTH_T[_lang]?.err_rate || 'Too many attempts. Please wait a moment.'); return false; }
      const data = await res.json();
      if (data.status === 'ok') {
        window.location.href = redirect;
      } else {
        showError(_AUTH_T[_lang]?.err_login || 'Invalid email or password.');
      }
    } catch (_) {
      showError(_AUTH_T[_lang]?.err_network || 'Network error. Please check your connection and try again.');
    }
    return false;
  }

  async function doRegister(e) {
    e.preventDefault();
    hideMsg();
    try {
      const form = e.target;
      const res = await fetch('/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: form.email.value, password: form.password.value, display_name: form.display_name.value || undefined }),
      });
      if (res.status === 429) { showError(_AUTH_T[_lang]?.err_rate || 'Too many attempts. Please wait a moment.'); return false; }
      const data = await res.json();
      if (data.status === 'registered') {
        window.location.href = redirect;
      } else if (data.error === 'email_exists') {
        showError(_AUTH_T[_lang]?.email_exists || 'Email already registered. Try logging in or resetting your password.');
      } else {
        showError(_AUTH_T[_lang]?.err_register || 'Registration failed. Please try again.');
      }
    } catch (_) {
      showError(_AUTH_T[_lang]?.err_network || 'Network error. Please check your connection and try again.');
    }
    return false;
  }

  async function doForgot(e) {
    e.preventDefault();
    hideMsg();
    try {
      const form = e.target;
      const res = await fetch('/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'email=' + encodeURIComponent(form.email.value),
      });
      showSuccess(_AUTH_T[_lang]?.ok_forgot || 'If the email exists, a reset link has been sent.');
    } catch (_) {
      showError(_AUTH_T[_lang]?.err_network || 'Network error. Please check your connection and try again.');
    }
    return false;
  }
</script>
</body>
</html>`;
    return reply.type('text/html').send(html);
  });
}
