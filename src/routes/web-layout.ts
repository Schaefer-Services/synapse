/**
 * Shared layout helpers for the static web pages (privacy, support,
 * privacy_appletv). Produces HTML matching the design language of the
 * `/human` landing page: dark background (#0a0c10), accent #7c9cff,
 * sticky translucent header, max-width container, footer.
 *
 * The route-specific content is injected via the `bodyHTML` parameter.
 * The language selector and RTL handling are handled here so the
 * individual route files stay focused on their content.
 */
import { getLanguageOptions, isRTL, isSupportedLang } from './i18n/index.js';

export interface PageOptions {
  lang: string;
  title: string;
  metaDescription: string;
  bodyHTML: string;
  /** Active nav item: 'home' | 'docs' | 'support' | 'privacy' | 'appletv' */
  activeNav: 'home' | 'docs' | 'support' | 'privacy' | 'appletv';
  /** Footer copyright line (already translated, including ©) */
  footerCopyright: string;
}

/**
 * Builds the full HTML page by wrapping `bodyHTML` in the standard
 * layout (header with brand + nav + language selector, main, footer).
 */
export function buildPage(opts: PageOptions): string {
  const { lang, title, metaDescription, bodyHTML, activeNav, footerCopyright } = opts;
  const dir = isRTL(lang) ? 'rtl' : 'ltr';
  const langOptions = getLanguageOptions(lang);

  const navItem = (key: 'home' | 'docs' | 'support' | 'privacy', href: string, label: string) =>
    `<a href="${href}" class="${activeNav === key ? 'nav-link active' : 'nav-link'}">${label}</a>`;

  // Get localized nav labels from the privacy translation of the current lang.
  // All 3 pages share the same nav labels, so we can read from any of them.
  // We import lazily to avoid circular dependency issues.

  const langOptionsHTML = langOptions.map(opt =>
    `<option value="${opt.code}" ${opt.selected ? 'selected' : ''}>${opt.native} (${opt.name})</option>`
  ).join('');

  return `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0a0c10">
<meta name="description" content="${metaDescription}">
<link rel="manifest" href="/static/manifest.json">
<link rel="icon" type="image/svg+xml" href="/static/favicon.svg">
<link rel="apple-touch-icon" href="/static/apple-touch-icon.svg">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black">
<title>${title}</title>
<style>
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
  .sr-only:focus-visible { position: static; width: auto; height: auto; padding: 8px 16px; margin: 0; overflow: visible; clip: auto; background: #7c9cff; color: #0a0c10; z-index: 9999; }

  :root {
    --bg: #0a0c10;
    --bg-elevated: #11141c;
    --bg-card: #161a24;
    --border: #1a1f2a;
    --border-strong: #2a3142;
    --text: #e6e9ef;
    --text-muted: #8b94a3;
    --acc: #7c9cff;
    --acc2: #4ade80;
    --warn: #fbbf24;
    --danger: #f87171;
    --radius: 12px;
    --max-width: 820px;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html { -webkit-text-size-adjust: 100%; }
  body {
    background: var(--bg);
    color: var(--text);
    font: 16px/1.65 -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    min-height: 100vh;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
    display: flex;
    flex-direction: column;
  }
  body::before {
    content: "";
    position: fixed;
    inset: 0;
    background: radial-gradient(50% 40% at 50% 0%, rgba(124, 156, 255, 0.10) 0%, transparent 70%);
    pointer-events: none;
    z-index: 0;
  }
  header {
    padding: 18px 0;
    border-bottom: 1px solid var(--border);
    position: sticky;
    top: 0;
    background: rgba(10, 12, 16, 0.88);
    backdrop-filter: saturate(180%) blur(20px);
    -webkit-backdrop-filter: saturate(180%) blur(20px);
    z-index: 100;
  }
  .container {
    max-width: var(--max-width);
    margin: 0 auto;
    padding: 0 20px;
    width: 100%;
    position: relative;
    z-index: 1;
  }
  .nav {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    text-decoration: none;
    color: var(--text);
    font-weight: 700;
    font-size: 17px;
  }
  .brand .logo {
    font-size: 22px;
    line-height: 1;
  }
  .brand .accent { color: var(--acc); }
  .nav-right {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .nav-link {
    color: var(--text-muted);
    text-decoration: none;
    font-size: 14px;
    transition: color 0.15s ease;
  }
  .nav-link:hover { color: var(--text); }
  .nav-link.active { color: var(--acc); }
  .lang-select {
    background: var(--bg-elevated);
    color: var(--text);
    border: 1px solid var(--border-strong);
    padding: 5px 10px;
    border-radius: 6px;
    font-size: 13px;
    cursor: pointer;
    font-family: inherit;
  }
  @media (max-width: 600px) {
    .nav-link { display: none; }
    .nav-link.active { display: inline; }
  }
  main {
    flex: 1 1 auto;
    padding: 50px 0 70px;
  }
  h1 {
    font-size: clamp(26px, 5vw, 36px);
    font-weight: 700;
    letter-spacing: -0.02em;
    margin-bottom: 10px;
  }
  .lead {
    color: var(--text-muted);
    font-size: 16px;
    margin-bottom: 32px;
  }
  h2 {
    font-size: 20px;
    font-weight: 600;
    margin-top: 36px;
    margin-bottom: 12px;
    letter-spacing: -0.01em;
  }
  h3 {
    font-size: 16px;
    font-weight: 600;
    margin-top: 20px;
    margin-bottom: 8px;
  }
  p { margin-bottom: 12px; }
  ul { margin: 0 0 14px 0; padding-inline-start: 22px; }
  li { margin-bottom: 6px; }
  a { color: var(--acc); }
  strong { color: var(--text); font-weight: 600; }
  .card {
    background: var(--bg-card);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 20px 22px;
    margin: 14px 0;
  }
  .card.success { border-color: rgba(74, 222, 128, 0.3); background: rgba(74, 222, 128, 0.06); }
  .card.danger { border-color: rgba(248, 113, 113, 0.3); background: rgba(248, 113, 113, 0.06); }
  .card.success h3 { color: var(--acc2); margin-top: 0; }
  .card.danger h3 { color: var(--danger); margin-top: 0; }
  .card h3 { margin-top: 0; }
  .contact {
    margin-top: 32px;
    padding: 22px;
    background: var(--bg-elevated);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  .contact a { color: var(--acc); text-decoration: none; font-weight: 500; }
  .updated {
    color: var(--text-muted);
    font-size: 13px;
    margin-top: 36px;
    padding-top: 18px;
    border-top: 1px solid var(--border);
  }
  /* FAQ accordion (used by /support) */
  .faq-item {
    background: var(--bg-card);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    margin: 10px 0;
    overflow: hidden;
  }
  .faq-item summary {
    padding: 16px 22px;
    cursor: pointer;
    font-weight: 600;
    font-size: 15px;
    list-style: none;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }
  .faq-item summary::-webkit-details-marker { display: none; }
  .faq-item summary::after {
    content: "+";
    font-size: 20px;
    color: var(--text-muted);
    transition: transform 0.2s ease;
  }
  .faq-item[open] summary::after { content: "\\2212"; }
  .faq-answer {
    padding: 0 22px 18px;
    color: var(--text-muted);
    font-size: 14px;
    line-height: 1.6;
  }
  .faq-answer a { color: var(--acc); }
  /* Resource cards (used by /support) */
  .resources {
    margin-top: 28px;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 12px;
  }
  .resource {
    background: var(--bg-card);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 20px;
    text-decoration: none;
    color: var(--text);
    transition: border-color 0.15s ease, transform 0.15s ease;
    display: block;
  }
  .resource:hover {
    border-color: var(--border-strong);
    transform: translateY(-2px);
  }
  .resource .title { font-weight: 600; font-size: 15px; margin-bottom: 4px; }
  .resource .desc { color: var(--text-muted); font-size: 13px; }
  /* Contact methods grid (used by /support) */
  .contact-methods {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 14px;
    margin-top: 16px;
  }
  .contact-method {
    background: var(--bg-card);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 14px 16px;
  }
  .contact-method .label {
    color: var(--text-muted);
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    margin-bottom: 4px;
  }
  .contact-method .value { font-weight: 500; }
  .contact-method .value a { color: var(--acc); text-decoration: none; }
  /* Apple TV platform tag (used by /privacy_appletv) */
  .platform-tag {
    background: var(--acc);
    color: var(--bg);
    padding: 2px 8px;
    border-radius: 4px;
    font-size: 12px;
    font-weight: 600;
    margin-inline-start: 6px;
  }
  .tv-note {
    background: rgba(124, 156, 255, 0.08);
    border-inline-start: 3px solid var(--acc);
    border-start-end-radius: var(--radius); border-end-end-radius: var(--radius);
    padding: 14px 18px;
    margin: 16px 0 24px;
  }
  footer {
    border-top: 1px solid var(--border);
    padding: 28px 0;
    margin-top: auto;
  }
  .footer-content {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 14px;
    align-items: center;
    color: var(--text-muted);
    font-size: 13px;
  }
  .footer-links { display: flex; gap: 18px; flex-wrap: wrap; }
  .footer-links a { color: var(--text-muted); text-decoration: none; }
  .footer-links a:hover { color: var(--text); }
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; } .faq-item summary::after { transition: none; } }
  @media (max-width: 600px) {
    main { padding: 30px 0 50px; }
    .container { padding: 0 16px; }
  }

  /* ─── Docs-spezifische Styles ─────────────────────────────── */

  /* Breadcrumb */
  .doc-breadcrumb { color: var(--text-muted); font-size: 0.875rem; margin-bottom: 24px; }
  .doc-breadcrumb a { color: var(--acc); text-decoration: none; }
  .doc-breadcrumb a:hover { text-decoration: underline; }

  /* LLM-Hinweis-Box */
  .doc-llm-hint {
    background: rgba(124, 156, 255, 0.07);
    border: 1px solid rgba(124, 156, 255, 0.25);
    border-radius: 10px;
    padding: 12px 16px;
    margin: 20px 0;
    font-size: 0.9rem;
  }
  .doc-llm-hint code { background: rgba(124, 156, 255, 0.15); padding: 2px 6px; border-radius: 4px; }

  /* Suchleiste */
  .doc-search-bar { margin: 24px 0; display: flex; gap: 8px; }
  .doc-search-input {
    flex: 1;
    background: var(--bg-elevated);
    border: 1px solid var(--border-strong);
    border-radius: 8px;
    padding: 10px 16px;
    color: var(--text);
    font-size: 1rem;
    font-family: inherit;
  }
  .doc-search-input:focus { outline: none; border-color: var(--acc); }
  .doc-search-btn {
    background: var(--acc);
    color: #0a0c10;
    border: none;
    border-radius: 8px;
    padding: 10px 20px;
    font-weight: 700;
    cursor: pointer;
  }

  /* Kategorie-Karten-Grid */
  .doc-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
    gap: 16px;
    margin-top: 24px;
  }

  .doc-card {
    background: var(--bg-elevated);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 20px;
    transition: border-color .2s;
  }
  .doc-card:hover { border-color: var(--border-strong); }
  .doc-card-header { display: flex; gap: 16px; align-items: flex-start; margin-bottom: 12px; }
  .doc-icon { font-size: 1.8rem; flex-shrink: 0; }
  .doc-card-title { font-size: 1.1rem; margin: 0 0 4px; }
  .doc-card-title a { color: var(--text); text-decoration: none; }
  .doc-card-title a:hover { color: var(--acc); }
  .doc-card-desc { color: var(--text-muted); font-size: 0.875rem; margin: 0; }

  /* Artikel-Listen */
  .doc-article-list { list-style: none; padding: 0; margin: 0; }
  .doc-article-list li { padding: 3px 0; }
  .doc-article-list li a { color: var(--acc); text-decoration: none; font-size: 0.9rem; }
  .doc-article-list li a:hover { text-decoration: underline; }
  .doc-article-list .muted a { color: var(--text-muted); }

  /* Artikel-Liste (Kategorie-Seite) */
  .doc-article-list-full { margin-top: 20px; }
  .doc-article-item {
    border-bottom: 1px solid var(--border);
    padding: 20px 0;
  }
  .doc-article-item:last-child { border-bottom: none; }
  .doc-article-item h3 { margin: 4px 0 6px; }
  .doc-article-item h3 a { color: var(--text); text-decoration: none; }
  .doc-article-item h3 a:hover { color: var(--acc); }
  .doc-article-meta { display: flex; gap: 8px; align-items: center; margin-bottom: 4px; }
  .doc-excerpt { font-size: 0.875rem; color: var(--text-muted); font-style: italic; margin-top: 8px; }

  /* Format-Links */
  .doc-format-links { display: flex; gap: 8px; align-items: center; margin-top: 8px; flex-wrap: wrap; }
  .doc-format-links a { color: var(--acc); text-decoration: none; font-size: 0.85rem; }
  .doc-format-links a:hover { text-decoration: underline; }
  .format-link {
    font-size: 0.78rem;
    padding: 2px 8px;
    border: 1px solid var(--border-strong);
    border-radius: 4px;
    color: var(--text-muted);
    text-decoration: none;
    font-family: ui-monospace, monospace;
  }
  .format-link:hover { border-color: var(--acc); color: var(--acc); }

  /* Badges */
  .badge {
    display: inline-block;
    padding: 2px 8px;
    border-radius: 4px;
    font-size: 0.75rem;
    font-weight: 600;
  }
  .badge-beginner { background: #1f3a2a; color: #6ee787; }
  .badge-intermediate { background: #3a2f1f; color: #ffb45c; }
  .badge-advanced { background: #3a1a1a; color: #f87171; }
  .badge-llm { background: rgba(124,156,255,.15); color: var(--acc); }

  /* Artikel-Header */
  .doc-article-header { margin-bottom: 24px; }
  .doc-summary {
    font-size: 1.1rem;
    color: var(--text-muted);
    margin: 16px 0;
    padding: 12px 16px;
    background: var(--bg-elevated);
    border-inline-start: 3px solid var(--acc);
    border-start-end-radius: 8px; border-end-end-radius: 8px;
  }

  /* Callouts */
  .callout {
    padding: 12px 16px;
    border-start-end-radius: 8px; border-end-end-radius: 8px;
    margin: 16px 0;
  }
  .callout-note { border-inline-start: 4px solid var(--acc); background: rgba(124,156,255,.08); }
  .callout-ok { border-inline-start: 4px solid var(--acc2); background: rgba(74,222,128,.08); }
  .callout-warn { border-inline-start: 4px solid var(--warn); background: rgba(251,191,36,.08); }
  .callout-critical { border-inline-start: 4px solid var(--danger); background: rgba(248,113,113,.08); }

  /* Artikel-Inhalt-Styling */
  .doc-content h1 { font-size: 1.8rem; margin: 24px 0 12px; }
  .doc-content h2 { color: var(--acc); border-bottom: 1px solid var(--border); padding-bottom: 6px; margin: 32px 0 12px; }
  .doc-content h3 { margin: 24px 0 8px; }
  .doc-content p { margin: 12px 0; line-height: 1.7; }
  .doc-content ul, .doc-content ol { margin: 12px 0; padding-inline-start: 28px; }
  .doc-content li { margin: 6px 0; }
  .doc-content code { background: var(--bg-elevated); padding: 2px 6px; border-radius: 4px; font-size: 0.92em; color: #d6deeb; }
  .doc-content pre { background: var(--bg-elevated); padding: 16px; border-radius: 8px; overflow-x: auto; border: 1px solid var(--border); margin: 16px 0; }
  .doc-content pre code { background: transparent; padding: 0; }
  .doc-content table { width: 100%; border-collapse: collapse; margin: 16px 0; display: block; overflow-x: auto; max-width: 100%; }
  .doc-content th, .doc-content td { padding: 8px 12px; border-bottom: 1px solid var(--border); text-align: start; }
  .doc-content th { color: var(--text-muted); font-size: 0.85em; text-transform: uppercase; }
  .doc-content a { color: var(--acc); }
  .doc-content blockquote { border-inline-start: 3px solid var(--border); padding-inline-start: 16px; color: var(--text-muted); margin: 16px 0; }

  /* Inline nav */
  .doc-nav-footer { margin-top: 40px; padding-top: 20px; border-top: 1px solid var(--border); }
  .btn-secondary {
    display: inline-block;
    padding: 8px 16px;
    border: 1px solid var(--border-strong);
    border-radius: 8px;
    color: var(--text-muted);
    text-decoration: none;
    font-size: 0.9rem;
  }
  .btn-secondary:hover { border-color: var(--acc); color: var(--acc); }

  /* Highlight.js Theme (passend zum Dark-Theme) */
  .hljs { background: var(--bg-elevated); color: #d6deeb; }
  .hljs-comment, .hljs-meta { color: #637777; }
  .hljs-string { color: #addb67; }
  .hljs-keyword, .hljs-selector-tag { color: #c792ea; }
  .hljs-number, .hljs-literal { color: #f78c6c; }
  .hljs-function .hljs-title, .hljs-title.function_ { color: #82aaff; }
  .hljs-type, .hljs-class { color: #ffcb8b; }
  .hljs-variable { color: #d6deeb; }
  .hljs-attr { color: #7fdbca; }

  /* Responsive Docs */
  @media (max-width: 640px) {
    .doc-grid { grid-template-columns: 1fr; }
    .doc-card-header { flex-direction: column; }
  }
</style>
</head>
<body>
<a href="#main-content" class="sr-only">Skip to main content</a>
<header>
  <div class="container">
    <nav class="nav">
      <a href="/human" class="brand">
        <span class="logo">&#129504;</span>
        <span><span class="accent">Synapse</span> Chat</span>
      </a>
      <div class="nav-right">
        ${navItem('home', '/human', 'Home')}
        ${navItem('docs', '/docs', '📚 Docs')}
        ${navItem('support', '/support', 'Support')}
        ${navItem('privacy', '/privacy', 'Privacy')}
        <select class="lang-select" id="lang-select" aria-label="Language" onchange="changeLang(this.value)">
          ${langOptionsHTML}
        </select>
      </div>
    </nav>
  </div>
</header>

<main id="main-content">
  <div class="container">
    ${bodyHTML}
  </div>
</main>

<footer>
  <div class="container">
    <div class="footer-content">
      <span>${footerCopyright}</span>
      <div class="footer-links">
        <a href="/human">Home</a>
        <a href="/docs">Docs</a>
        <a href="/support">Support</a>
        <a href="/privacy">Privacy</a>
        <a href="/privacy_appletv">Apple TV Privacy</a>
        <a href="https://gitlab.com/schaefer-services/synapse-chat">GitLab</a>
      </div>
    </div>
  </div>
</footer>

<script>
  // Detect browser language on first visit (mirrors /human behaviour).
  if (!localStorage.getItem('synapse_lang')) {
    const browserLang = navigator.language.split('-')[0];
    if (browserLang && browserLang !== '${lang}' && ['ar','de','en','es','fr','hi','id','it','ja','ko','nl','pl','pt','ru','sv','th','tr','uk','vi','zh'].includes(browserLang)) {
      window.location.href = window.location.pathname + '?lang=' + browserLang;
    }
  }
  function changeLang(lang) {
    localStorage.setItem('synapse_lang', lang);
    window.location.href = window.location.pathname + '?lang=' + lang;
  }
</script>
</body>
</html>`;
}

/**
 * Resolves the language for the current request.
 *
 * Priority: ?lang= query param > Accept-Language header > 'en'.
 * Falls back to English if the resolved language is not supported.
 *
 * Note: translation strings are NOT HTML-escaped before insertion
 * because they intentionally contain HTML entities (e.g. German
 * `&auml;` for ä) and structural tags (`<a>`, `<strong>`, `<br>`).
 * The strings come from our own i18n subagents, not user input, so
 * XSS is not a concern here. If user-generated content ever needs to
 * be inserted into these templates, it MUST be escaped first.
 */
export function resolveLang(queryLang: string | undefined, acceptLanguage: string): string {
  // 1. Explicit query param
  if (queryLang && isSupportedLang(queryLang)) {
    return queryLang;
  }

  // 2. Accept-Language header (take the first preferred language)
  if (acceptLanguage) {
    const browserLang = acceptLanguage
      .split(',')[0]
      ?.split(';')[0]
      ?.split('-')[0]
      ?.toLowerCase()
      ?.trim();
    if (browserLang && isSupportedLang(browserLang)) {
      return browserLang;
    }
  }

  // 3. Default
  return 'en';
}
