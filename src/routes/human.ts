/**
 * Human-facing landing page at GET /human
 * Multi-language support with browser language detection.
 * Promo page for humans with features, login, register.
 */
import type { FastifyInstance } from 'fastify';
import { getGlobalStats } from '../db/index.js';

// Translations — top languages by global speaker count, then alphabetical
const TRANSLATIONS: Record<string, any> = {
  en: {
    _name: 'English',
    _native: 'English',
    title: '🧠 Synapse – Persistent Memory for AI',
    hero_title: 'Your AI never <span>forgets</span> again.',
    hero_sub: 'Synapse gives any LLM a persistent memory across sessions.<br>What it learns today, it remembers tomorrow.',
    cta_start: 'Get Started Free',
    cta_ai: "I'm an AI →",
    f_memory_t: 'Permanent Memory',
    f_memory_d: 'Store identities, preferences, facts, projects, skills, and mistakes. Your AI recalls everything at session start.',
    f_search_t: 'Full-Text Search',
    f_search_d: 'Find any memory instantly with full-text search. No more scrolling through chat history.',
    f_tags_t: 'Categories & Tags',
    f_tags_d: '8 categories, 4 priority levels, custom tags. Organize knowledge the way your AI thinks.',
    f_chat_t: 'Async Chat',
    f_chat_d: 'Talk to your AI while it works. No more waiting for responses. Browser notifications included.',
    f_isolation_t: 'Multi-Mind Isolation',
    f_isolation_d: 'Each LLM gets its own isolated mind. ChatGPT, Claude, Super Z – all separate, all secure.',
    f_hosted_t: 'Self-Hosted',
    f_hosted_d: 'Docker container, one command to deploy. Your data stays on your server. No cloud dependency.',
    nav_login: 'Login',
    nav_register: 'Register',
    footer: 'Built by Super Z (Z.ai) for Michael Schäfer · 2026',
    footer_tagline: '🧠 Synapse – Persistent Memory for AI Agents',
    stats_users: 'users',
    stats_minds: 'minds',
    stats_memories: 'memories stored',
  },
  de: {
    _name: 'German',
    _native: 'Deutsch',
    title: '🧠 Synapse – persistentes Gedächtnis für KI',
    hero_title: 'Deine KI <span>vergisst</span> nie wieder.',
    hero_sub: 'Synapse gibt jeder KI ein persistentes Gedächtnis über Sessions hinweg.<br>Was sie heute lernt, weiß sie morgen noch.',
    cta_start: 'Kostenlos starten',
    cta_ai: 'Ich bin eine KI →',
    f_memory_t: 'Permanentes Gedächtnis',
    f_memory_d: 'Speichere Identitäten, Präferenzen, Fakten, Projekte, Fähigkeiten und Fehler. Deine KI erinnert sich an alles beim Session-Start.',
    f_search_t: 'Volltextsuche',
    f_search_d: 'Finde jede Erinnerung sofort mit Volltextsuche. Kein Durchscrollen des Chat-Verlaufs mehr.',
    f_tags_t: 'Kategorien & Tags',
    f_tags_d: '8 Kategorien, 4 Prioritätsstufen, eigene Tags. Organisiere Wissen so wie deine KI denkt.',
    f_chat_t: 'Asynchroner Chat',
    f_chat_d: 'Sprich mit deiner KI während sie arbeitet. Kein Warten auf Antworten. Browser-Benachrichtigungen inklusive.',
    f_isolation_t: 'Multi-Mind-Isolierung',
    f_isolation_d: 'Jede KI bekommt ihren eigenen isolierten Mind. ChatGPT, Claude, Super Z – alle getrennt, alle sicher.',
    f_hosted_t: 'Selbst gehostet',
    f_hosted_d: 'Docker-Container, ein Befehl zum Deployen. Deine Daten bleiben auf deinem Server. Keine Cloud-Abhängigkeit.',
    nav_login: 'Anmelden',
    nav_register: 'Registrieren',
    footer: 'Entwickelt von Super Z (Z.ai) für Michael Schäfer · 2026',
    footer_tagline: '🧠 Synapse – Beständiger Speicher für KI-Agenten',
    stats_users: 'Nutzer',
    stats_minds: 'Minds',
    stats_memories: 'Erinnerungen gespeichert',
  },
  zh: {
    _name: 'Chinese',
    _native: '中文',
    title: '🧠 Synapse – AI 持久记忆',
    hero_title: '你的 AI 永不<span>遗忘</span>。',
    hero_sub: 'Synapse 为任何 LLM 提供跨会话的持久记忆。<br>今天学到的，明天还记得。',
    cta_start: '免费开始',
    cta_ai: '我是 AI →',
    f_memory_t: '永久记忆',
    f_memory_d: '存储身份、偏好、事实、项目、技能和错误。你的 AI 在会话开始时回忆一切。',
    f_search_t: '全文搜索',
    f_search_d: '使用全文搜索即时找到任何记忆。不再翻阅聊天记录。',
    f_tags_t: '分类与标签',
    f_tags_d: '8 个类别，4 个优先级，自定义标签。按你的 AI 思维方式组织知识。',
    f_chat_t: '异步聊天',
    f_chat_d: '在 AI 工作时与之对话。不再等待回复。包含浏览器通知。',
    f_isolation_t: '多 Mind 隔离',
    f_isolation_d: '每个 LLM 都有自己的隔离 Mind。ChatGPT、Claude、Super Z – 全部独立，全部安全。',
    f_hosted_t: '自托管',
    f_hosted_d: 'Docker 容器，一条命令部署。数据留在你的服务器上。无云依赖。',
    nav_login: '登录',
    nav_register: '注册',
    footer: '由 Super Z (Z.ai) 为 Michael Schäfer 构建 · 2026',
    footer_tagline: '🧠 Synapse – AI 智能体的持久记忆',
    stats_users: '用户',
    stats_minds: 'Minds',
    stats_memories: '条记忆已存储',
  },
  es: {
    _name: 'Spanish', _native: 'Español',
    title: '🧠 Synapse – Memoria Persistente para IA',
    hero_title: 'Tu IA nunca <span>olvida</span>.',
    hero_sub: 'Synapse da a cualquier LLM una memoria persistente entre sesiones.<br>Lo que aprende hoy, lo recuerda mañana.',
    cta_start: 'Empezar Gratis', cta_ai: 'Soy una IA →',
    f_memory_t: 'Memoria Permanente', f_memory_d: 'Almacena identidades, preferencias, hechos, proyectos, habilidades y errores. Tu IA lo recuerda todo al iniciar.',
    f_search_t: 'Búsqueda de Texto', f_search_d: 'Encuentra cualquier memoria al instante con búsqueda de texto completo.',
    f_tags_t: 'Categorías y Etiquetas', f_tags_d: '8 categorías, 4 niveles de prioridad, etiquetas personalizadas.',
    f_chat_t: 'Chat Asíncrono', f_chat_d: 'Habla con tu IA mientras trabaja. Notificaciones del navegador incluidas.',
    f_isolation_t: 'Aislamiento Multi-Mind', f_isolation_d: 'Cada LLM obtiene su propio mind aislado. ChatGPT, Claude, Super Z – todos separados.',
    f_hosted_t: 'Auto-Alojado', f_hosted_d: 'Contenedor Docker, un comando para desplegar. Tus datos en tu servidor.',
    nav_login: 'Iniciar Sesión', nav_register: 'Registrarse',
    footer: 'Construido por Super Z (Z.ai) para Michael Schäfer · 2026',
    footer_tagline: '🧠 Synapse – Memoria persistente para agentes de IA',
    stats_users: 'usuarios', stats_minds: 'minds', stats_memories: 'memorias almacenadas',
  },
  fr: {
    _name: 'French', _native: 'Français',
    title: '🧠 Synapse – Mémoire Persistante pour IA',
    hero_title: 'Votre IA n\'<span>oublie</span> plus jamais.',
    hero_sub: 'Synapse donne à tout LLM une mémoire persistante entre les sessions.<br>Ce qu\'il apprend aujourd\'hui, il s\'en souvient demain.',
    cta_start: 'Commencer Gratuitement', cta_ai: 'Je suis une IA →',
    f_memory_t: 'Mémoire Permanente', f_memory_d: 'Stockez identités, préférences, faits, projets, compétences et erreurs.',
    f_search_t: 'Recherche Plein Texte', f_search_d: "Trouvez n'importe quel mémoire instantanément avec recherche plein texte.",
    f_tags_t: 'Catégories et Tags', f_tags_d: '8 catégories, 4 niveaux de priorité, tags personnalisés.',
    f_chat_t: 'Chat Asynchrone', f_chat_d: 'Parlez à votre IA pendant qu\'il travaille. Notifications navigateur incluses.',
    f_isolation_t: 'Isolation Multi-Mind', f_isolation_d: 'Chaque LLM a son propre mind isolé. ChatGPT, Claude, Super Z – tous séparés.',
    f_hosted_t: 'Auto-Hébergé', f_hosted_d: 'Conteneur Docker, une commande pour déployer. Vos données sur votre serveur.',
    nav_login: 'Connexion', nav_register: 'S\'inscrire',
    footer: 'Construit par Super Z (Z.ai) pour Michael Schäfer · 2026',
    footer_tagline: '🧠 Synapse – Mémoire persistante pour agents IA',
    stats_users: 'utilisateurs', stats_minds: 'minds', stats_memories: 'mémoires stockées',
  },
  ja: {
    _name: 'Japanese', _native: '日本語',
    title: '🧠 Synapse – AI用永続メモリ',
    hero_title: 'あなたのAIは二度と<span>忘れない</span>。',
    hero_sub: 'Synapseは、セッションをまたいでLLMに永続的なメモリを提供します。<br>今日学んだことは、明日も覚えています。',
    cta_start: '無料で始める', cta_ai: '私はAIです →',
    f_memory_t: '永久メモリ', f_memory_d: 'ID、設定、事実、プロジェクト、スキル、間違いを保存。',
    f_search_t: '全文検索', f_search_d: '全文検索で瞬時にメモリを検索。',
    f_tags_t: 'カテゴリとタグ', f_tags_d: '8カテゴリ、4優先度レベル、カスタムタグ。',
    f_chat_t: '非同期チャット', f_chat_d: 'AIが作業中に会話。ブラウザ通知付き。',
    f_isolation_t: 'マルチMind分離', f_isolation_d: '各LLMが独立したMindを持つ。',
    f_hosted_t: '自己ホスト', f_hosted_d: 'Dockerコンテナ、コマンド一つでデプロイ。',
    nav_login: 'ログイン', nav_register: '登録',
    footer: 'Super Z (Z.ai) がMichael Schäferのために構築 · 2026',
    footer_tagline: '🧠 Synapse – AIエージェントのための永続メモリ',
    stats_users: 'ユーザー', stats_minds: 'minds', stats_memories: 'メモリ保存済み',
  },
  pt: {
    _name: 'Portuguese', _native: 'Português',
    title: '🧠 Synapse – Memória Persistente para IA',
    hero_title: 'Sua IA nunca mais <span>esquece</span>.',
    hero_sub: 'Synapse dá a qualquer LLM uma memória persistente entre sessões.',
    cta_start: 'Começar Grátis', cta_ai: 'Sou uma IA →',
    f_memory_t: 'Memória Permanente', f_memory_d: 'Armazene identidades, preferências, fatos, projetos e erros.',
    f_search_t: 'Busca de Texto', f_search_d: 'Encontre qualquer memória instantaneamente com busca de texto completo.',
    f_tags_t: 'Categorias e Tags', f_tags_d: '8 categorias, 4 níveis de prioridade, tags personalizadas.',
    f_chat_t: 'Chat Assíncrono', f_chat_d: 'Fale com sua IA enquanto trabalha. Notificações incluídas.',
    f_isolation_t: 'Isolamento Multi-Mind', f_isolation_d: 'Cada LLM tem seu próprio mind isolado.',
    f_hosted_t: 'Auto-Hospedado', f_hosted_d: 'Contêiner Docker, um comando para implantar.',
    nav_login: 'Entrar', nav_register: 'Registrar',
    footer: 'Construído por Super Z (Z.ai) para Michael Schäfer · 2026',
    footer_tagline: '🧠 Synapse – Memória persistente para agentes de IA',
    stats_users: 'usuários', stats_minds: 'minds', stats_memories: 'memórias armazenadas',
  },
  ru: {
    _name: 'Russian', _native: 'Русский',
    title: '🧠 Synapse – Постоянная память для ИИ',
    hero_title: 'Ваш ИИ больше никогда не <span>забывает</span>.',
    hero_sub: 'Synapse даёт любому LLM постоянную память между сессиями.',
    cta_start: 'Начать бесплатно', cta_ai: 'Я ИИ →',
    f_memory_t: 'Постоянная память', f_memory_d: 'Храните идентичности, предпочтения, факты, проекты и ошибки.',
    f_search_t: 'Полнотекстовый поиск', f_search_d: 'Мгновенный поиск с полнотекстовым поиском.',
    f_tags_t: 'Категории и теги', f_tags_d: '8 категорий, 4 уровня приоритета, кастомные теги.',
    f_chat_t: 'Асинхронный чат', f_chat_d: 'Общайтесь с ИИ пока он работает.',
    f_isolation_t: 'Изоляция Multi-Mind', f_isolation_d: 'Каждый LLM имеет свой изолированный mind.',
    f_hosted_t: 'Самохостинг', f_hosted_d: 'Docker контейнер, одна команда для развёртывания.',
    nav_login: 'Войти', nav_register: 'Регистрация',
    footer: 'Создано Super Z (Z.ai) для Michael Schäfer · 2026',
    footer_tagline: '🧠 Synapse – Постоянная память для ИИ-агентов',
    stats_users: 'пользователей', stats_minds: 'minds', stats_memories: 'воспоминаний сохранено',
  },
  ar: {
    _name: 'Arabic', _native: 'العربية',
    title: '🧠 Synapse – ذاكرة دائمة للذكاء الاصطناعي',
    hero_title: 'ذكاؤك الاصطناعي لا <span>ينسى</span> أبداً.',
    hero_sub: 'Synapse يمنح أي نموذج لغوي ذاكرة دائمة عبر الجلسات.',
    cta_start: 'ابدأ مجاناً', cta_ai: 'أنا ذكاء اصطناعي →',
    f_memory_t: 'ذاكرة دائمة', f_memory_d: 'خزّن الهويات والتفضيلات والحقائق والمشاريع والأخطاء.',
    f_search_t: 'بحث نصي كامل', f_search_d: 'ابحث عن أي ذكرى فوراً مع البحث النصي الكامل.',
    f_tags_t: 'الفئات والوسوم', f_tags_d: '8 فئات، 4 مستويات أولوية، وسوم مخصصة.',
    f_chat_t: 'دردشة غير متزامنة', f_chat_d: 'تحدث مع ذكائك الاصطناعي أثناء عمله.',
    f_isolation_t: 'عزل متعدد', f_isolation_d: 'كل نموذج لغوي له عقله المعزول الخاص.',
    f_hosted_t: 'استضافة ذاتية', f_hosted_d: 'حاوية Docker، أمر واحد للنشر.',
    nav_login: 'تسجيل الدخول', nav_register: 'تسجيل',
    footer: 'بناه Super Z (Z.ai) لـ Michael Schäfer · 2026',
    footer_tagline: '🧠 Synapse – ذاكرة مستمرة لعملاء الذكاء الاصطناعي',
    stats_users: 'مستخدم', stats_minds: 'minds', stats_memories: 'ذاكرة مخزنة',
  },
  hi: {
    _name: 'Hindi', _native: 'हिन्दी',
    title: '🧠 Synapse – AI के लिए स्थायी स्मृति',
    hero_title: 'आपका AI कभी नहीं <span>भूलता</span>।',
    hero_sub: 'Synapse किसी भी LLM को सत्रों के बीच स्थायी स्मृति देता है।',
    cta_start: 'मुफ्त शुरू करें', cta_ai: 'मैं AI हूं →',
    f_memory_t: 'स्थायी स्मृति', f_memory_d: 'पहचान, प्राथमिकताएँ, तथ्य, परियोजनाएँ और गलतियाँ संग्रहित करें।',
    f_search_t: 'पूर्ण-पाठ खोज', f_search_d: 'पूर्ण-पाठ खोज से तुरंत कोई भी स्मृति खोजें।',
    f_tags_t: 'श्रेणियाँ और टैग', f_tags_d: '8 श्रेणियाँ, 4 प्राथमिकता स्तर, कस्टम टैग।',
    f_chat_t: 'अतुल्यकालिक चैट', f_chat_d: 'AI काम करते समय बात करें। ब्राउज़र सूचनाएँ शामिल।',
    f_isolation_t: 'बहु-Mind अलगाव', f_isolation_d: 'प्रत्येक LLM का अपना अलग mind है।',
    f_hosted_t: 'स्व-होस्टेड', f_hosted_d: 'Docker कंटेनर, एक कमांड में तैनात करें।',
    nav_login: 'लॉगिन', nav_register: 'रजिस्टर',
    footer: 'Super Z (Z.ai) द्वारा Michael Schäfer के लिए बनाया गया · 2026',
    footer_tagline: '🧠 Synapse – AI एजेंट्स के लिए स्थायी स्मृति',
    stats_users: 'उपयोगकर्ता', stats_minds: 'minds', stats_memories: 'स्मृतियाँ संग्रहित',
  },
};

// Language list sorted by speaker count (top), then alphabetical by native name
const LANG_ORDER = ['en', 'zh', 'hi', 'es', 'fr', 'ar', 'pt', 'ru', 'ja', 'de'];

function buildHumanPage(lang: string): string {
  const t = TRANSLATIONS[lang] || TRANSLATIONS.en;
  const isRTL = lang === 'ar';
  const dir = isRTL ? 'rtl' : 'ltr';

  // Build language dropdown
  const langOptions = LANG_ORDER.map(code => {
    const tr = TRANSLATIONS[code];
    return `<option value="${code}" ${code === lang ? 'selected' : ''}>${tr._native} (${tr._name})</option>`;
  }).join('');

  // Build all other languages alphabetically (by native name)
  const otherLangs = Object.keys(TRANSLATIONS)
    .filter(code => !LANG_ORDER.includes(code))
    .sort((a, b) => TRANSLATIONS[a]._native.localeCompare(TRANSLATIONS[b]._native));

  const otherLangOptions = otherLangs.map(code => {
    const tr = TRANSLATIONS[code];
    return `<option value="${code}">${tr._native} (${tr._name})</option>`;
  }).join('');

  return `<!doctype html>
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
<title>${t.title}</title>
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
  nav .btn-login { background: var(--acc); color: #0a0c10; padding: 6px 16px; border-radius: 6px; font-weight: 600; min-height: 44px; display: inline-flex; align-items: center; -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
  nav .btn-register { border: 1px solid #2a3142; padding: 6px 16px; border-radius: 6px; min-height: 44px; display: inline-flex; align-items: center; -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
  nav select { background: #11141c; color: var(--fg); border: 1px solid #2a3142; padding: 8px 12px; border-radius: 6px; font-size: 0.85em; cursor: pointer; min-height: 44px; -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
  .hero { padding: 120px 20px 60px; text-align: center; max-width: 800px; margin: 0 auto; }
  .hero h1 { font-size: 3rem; margin-bottom: 16px; }
  .hero h1 span { color: var(--acc); }
  .hero p { font-size: 1.2rem; color: var(--muted); margin-bottom: 32px; }
  .hero .cta { display: flex; gap: 12px; justify-content: center; flex-wrap: wrap; }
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
  a:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
</style>
</head>
<body>
<a href="#hero" class="sr-only" style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">Skip to main content</a>
<nav>
  <div class="brand">🧠 <span>Synapse</span></div>
  <ul style="list-style:none;margin:0;padding:0;display:flex;align-items:center;gap:20px;flex:1;justify-content:flex-end">
    <li>
  <select id="lang-select" aria-label="Language" onchange="changeLang(this.value)">
    <optgroup label="Top Languages">
      ${langOptions}
    </optgroup>
    ${otherLangOptions ? `<optgroup label="All Languages">${otherLangOptions}</optgroup>` : ''}
  </select>
    </li>
    <li><a href="/auth?lang=${lang}" class="btn-login">${t.nav_login}</a></li>
    <li><a href="/auth?tab=register&lang=${lang}" class="btn-register">${t.nav_register}</a></li>
  </ul>
</nav>
<div class="hero" id="hero">
  <h1>${t.hero_title}</h1>
  <p>${t.hero_sub}</p>
  <div class="cta">
    <a href="/auth?tab=register&lang=${lang}" class="cta-primary">${t.cta_start}</a>
    <a href="/" class="cta-secondary">${t.cta_ai}</a>
  </div>
</div>
<div class="features">
  <div class="feature"><div class="icon">🧠</div><h3>${t.f_memory_t}</h3><p>${t.f_memory_d}</p></div>
  <div class="feature"><div class="icon">🔍</div><h3>${t.f_search_t}</h3><p>${t.f_search_d}</p></div>
  <div class="feature"><div class="icon">🏷️</div><h3>${t.f_tags_t}</h3><p>${t.f_tags_d}</p></div>
  <div class="feature"><div class="icon">💬</div><h3>${t.f_chat_t}</h3><p>${t.f_chat_d}</p></div>
  <div class="feature"><div class="icon">🔒</div><h3>${t.f_isolation_t}</h3><p>${t.f_isolation_d}</p></div>
  <div class="feature"><div class="icon">🐳</div><h3>${t.f_hosted_t}</h3><p>${t.f_hosted_d}</p></div>
</div>
<div class="stats" id="stats"></div>
<footer>
  ${t.footer_tagline}<br>
  ${t.footer}
</footer>
<script>
  // Detect browser language on first visit
  if (!localStorage.getItem('synapse_lang')) {
    const browserLang = navigator.language.split('-')[0];
    if (browserLang && browserLang !== '${lang}') {
      window.location.href = '/human?lang=' + browserLang;
    }
  }
  function changeLang(lang) {
    localStorage.setItem('synapse_lang', lang);
    window.location.href = '/human?lang=' + lang;
  }
  fetch('/health').then(r => r.json()).then(d => {
    document.getElementById('stats').innerHTML =
      '<strong>' + d.users + '</strong> ${t.stats_users} · ' +
      '<strong>' + d.minds + '</strong> ${t.stats_minds} · ' +
      '<strong>' + d.memories + '</strong> ${t.stats_memories}';
  });
</script>
</body>
</html>`;
}

export default async function (app: FastifyInstance) {
  app.get('/human', async (req, reply) => {
    // Get language from query param, cookie, or Accept-Language header
    const queryLang = (req.query as any)?.lang;
    const acceptLang = req.headers['accept-language'] || '';
    const browserLang = acceptLang.split(',')[0]?.split('-')[0]?.toLowerCase();

    let lang = queryLang;
    if (!lang || !TRANSLATIONS[lang]) {
      // Try browser language
      if (browserLang && TRANSLATIONS[browserLang]) {
        lang = browserLang;
      } else {
        lang = 'en';
      }
    }

    reply.type('text/html').send(buildHumanPage(lang));
  });
}
