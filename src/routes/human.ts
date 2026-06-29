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
  it: {
    _name: 'Italian', _native: 'Italiano',
    title: '🧠 Synapse – Memoria Persistente per AI',
    hero_title: 'Il tuo AI non <span>dimentica</span> mai.',
    hero_sub: 'Synapse fornisce memoria persistente a qualsiasi LLM tra le sessioni.',
    cta_start: 'Inizia Gratis', cta_ai: 'Sono un AI →',
    f_memory_t: 'Memoria Persistente', f_memory_d: 'Conserva identità, preferenze, fatti, progetti e errori.',
    f_search_t: 'Ricerca Full-Text', f_search_d: 'Trova istantaneamente qualsiasi ricordo con la ricerca full-text.',
    f_tags_t: 'Categorie e Tag', f_tags_d: '8 categorie, 4 livelli di priorità, tag personalizzati.',
    f_chat_t: 'Chat Asincrona', f_chat_d: 'Chatta mentre l\'AI lavora. Con notifiche del browser.',
    f_isolation_t: 'Isolamento Multi-Mind', f_isolation_d: 'Ogni LLM ha il proprio mind isolato.',
    f_hosted_t: 'Self-Hosted', f_hosted_d: 'Container Docker, distribuzione con un solo comando.',
    nav_login: 'Accedi', nav_register: 'Registrati',
    footer: 'Creato per Michael Schäfer da Super Z (Z.ai) · 2026',
    footer_tagline: '🧠 Synapse – Memoria Persistente per Agenti AI',
    stats_users: 'utenti', stats_minds: 'minds', stats_memories: 'ricordi memorizzati',
  },
  ko: {
    _name: 'Korean', _native: '한국어',
    title: '🧠 Synapse – AI용 영구 메모리',
    hero_title: '당신의 AI는 절대 <span>잊지</span> 않습니다.',
    hero_sub: 'Synapse는 모든 LLM에 세션 간 영구 메모리를 제공합니다.',
    cta_start: '무료로 시작', cta_ai: '저는 AI입니다 →',
    f_memory_t: '영구 메모리', f_memory_d: '신원, 선호도, 사실, 프로젝트, 실수를 저장합니다.',
    f_search_t: '전체 텍스트 검색', f_search_d: '전체 텍스트 검색으로 모든 기억을 즉시 찾습니다.',
    f_tags_t: '카테고리 및 태그', f_tags_d: '8개 카테고리, 4단계 우선순위, 사용자 정의 태그.',
    f_chat_t: '비동기 채팅', f_chat_d: 'AI가 작동하는 동안 대화하세요. 브라우저 알림 포함.',
    f_isolation_t: '다중 Mind 격리', f_isolation_d: '각 LLM은 자체적으로 격리된 mind를 가집니다.',
    f_hosted_t: 'Self-Hosted', f_hosted_d: 'Docker 컨테이너, 명령어 하나로 배포.',
    nav_login: '로그인', nav_register: '회원가입',
    footer: 'Michael Schäfer를 위해 Super Z (Z.ai)가 제작 · 2026',
    footer_tagline: '🧠 Synapse – AI 에이전트용 영구 메모리',
    stats_users: '사용자', stats_minds: 'minds', stats_memories: '저장된 기억',
  },
  nl: {
    _name: 'Dutch', _native: 'Nederlands',
    title: '🧠 Synapse – Blijvend Geheugen voor AI',
    hero_title: 'Jouw AI <span>vergeet</span> nooit.',
    hero_sub: 'Synapse geeft elk LLM blijvend geheugen tussen sessies.',
    cta_start: 'Gratis Starten', cta_ai: 'Ik ben een AI →',
    f_memory_t: 'Blijvend Geheugen', f_memory_d: 'Bewaar identiteit, voorkeuren, feiten, projecten en fouten.',
    f_search_t: 'Full-Text Zoeken', f_search_d: 'Vind direct elke herinnering met full-text zoekfunctie.',
    f_tags_t: 'Categorieën en Tags', f_tags_d: '8 categorieën, 4 prioriteitsniveaus, aangepaste tags.',
    f_chat_t: 'Asynchrone Chat', f_chat_d: 'Chat terwijl de AI werkt. Met browsermeldingen.',
    f_isolation_t: 'Multi-Mind Isolatie', f_isolation_d: 'Elk LLM heeft zijn eigen geïsoleerde mind.',
    f_hosted_t: 'Self-Hosted', f_hosted_d: 'Docker container, deploy met één commando.',
    nav_login: 'Inloggen', nav_register: 'Registreren',
    footer: 'Gemaakt voor Michael Schäfer door Super Z (Z.ai) · 2026',
    footer_tagline: '🧠 Synapse – Blijvend Geheugen voor AI Agenten',
    stats_users: 'gebruikers', stats_minds: 'minds', stats_memories: 'opgeslagen herinneringen',
  },
  pl: {
    _name: 'Polish', _native: 'Polski',
    title: '🧠 Synapse – Trwała Pamięć dla AI',
    hero_title: 'Twój AI nigdy nie <span>zapomina</span>.',
    hero_sub: 'Synapse zapewnia trwałą pamięć każdemu LLM między sesjami.',
    cta_start: 'Zacznij Za Darmo', cta_ai: 'Jestem AI →',
    f_memory_t: 'Trwała Pamięć', f_memory_d: 'Przechowuj tożsamość, preferencje, fakty, projekty i błędy.',
    f_search_t: 'Wyszukiwanie Full-Text', f_search_d: 'Natychmiast znajdź każdą pamięć dzięki wyszukiwaniu pełnotekstowemu.',
    f_tags_t: 'Kategorie i Tagi', f_tags_d: '8 kategorii, 4 poziomy priorytetu, niestandardowe tagi.',
    f_chat_t: 'Asynchroniczny Czat', f_chat_d: 'Czatuj, gdy AI pracuje. Z powiadomieniami przeglądarki.',
    f_isolation_t: 'Izolacja Multi-Mind', f_isolation_d: 'Każdy LLM ma swój odizolowany mind.',
    f_hosted_t: 'Self-Hosted', f_hosted_d: 'Kontener Docker, wdrożenie jedną komendą.',
    nav_login: 'Zaloguj się', nav_register: 'Zarejestruj się',
    footer: 'Stworzone dla Michaela Schäfera przez Super Z (Z.ai) · 2026',
    footer_tagline: '🧠 Synapse – Trwała Pamięć dla Agentów AI',
    stats_users: 'użytkowników', stats_minds: 'minds', stats_memories: 'zapisane pamięci',
  },
  tr: {
    _name: 'Turkish', _native: 'Türkçe',
    title: '🧠 Synapse – AI için Kalıcı Bellek',
    hero_title: 'AI\'nız asla <span>unutmaz</span>.',
    hero_sub: 'Synapse, herhangi bir LLM\'e oturumlar arasında kalıcı bellek sağlar.',
    cta_start: 'Ücretsiz Başla', cta_ai: 'Ben bir AI\'ım →',
    f_memory_t: 'Kalıcı Bellek', f_memory_d: 'Kimlik, tercihler, gerçekler, projeler ve hataları saklayın.',
    f_search_t: 'Tam Metin Arama', f_search_d: 'Tam metin aramasıyla anında herhangi bir anı bulun.',
    f_tags_t: 'Kategoriler ve Etiketler', f_tags_d: '8 kategori, 4 öncelik seviyesi, özel etiketler.',
    f_chat_t: 'Asenkron Sohbet', f_chat_d: 'AI çalışırken sohbet edin. Tarayıcı bildirimleri dahil.',
    f_isolation_t: 'Çoklu Mind Yalıtımı', f_isolation_d: 'Her LLM\'in kendi yalıtılmış mind\'i vardır.',
    f_hosted_t: 'Self-Hosted', f_hosted_d: 'Docker konteyner, tek komutla dağıtım.',
    nav_login: 'Giriş', nav_register: 'Kayıt Ol',
    footer: 'Michael Schäfer için Super Z (Z.ai) tarafından oluşturuldu · 2026',
    footer_tagline: '🧠 Synapse – AI Ajanları için Kalıcı Bellek',
    stats_users: 'kullanıcı', stats_minds: 'minds', stats_memories: 'kaydedilmiş anılar',
  },
  sv: {
    _name: 'Swedish', _native: 'Svenska',
    title: '🧠 Synapse – Beständig Minne för AI',
    hero_title: 'Din AI <span>glömmer</span> aldrig.',
    hero_sub: 'Synapse ger bestående minne till alla LLM mellan sessioner.',
    cta_start: 'Börja Gratis', cta_ai: 'Jag är en AI →',
    f_memory_t: 'Beständigt Minne', f_memory_d: 'Spara identitet, preferenser, fakta, projekt och fel.',
    f_search_t: 'Fulltext-sökning', f_search_d: 'Hitta omedelbart vilket minne som helst med fulltext-sökning.',
    f_tags_t: 'Kategorier och Taggar', f_tags_d: '8 kategorier, 4 prioriteringsnivåer, anpassade taggar.',
    f_chat_t: 'Asynkron Chat', f_chat_d: 'Chatta medan AI arbetar. Med webbläsaraviseringar.',
    f_isolation_t: 'Multi-Mind Isolering', f_isolation_d: 'Varje LLM har sitt eget isolerade mind.',
    f_hosted_t: 'Self-Hosted', f_hosted_d: 'Docker-container, distribution med ett kommando.',
    nav_login: 'Logga in', nav_register: 'Registrera dig',
    footer: 'Skapat för Michael Schäfer av Super Z (Z.ai) · 2026',
    footer_tagline: '🧠 Synapse – Beständigt Minne för AI-agenter',
    stats_users: 'användare', stats_minds: 'minds', stats_memories: 'lagrade minnen',
  },
  vi: {
    _name: 'Vietnamese', _native: 'Tiếng Việt',
    title: '🧠 Synapse – Bộ Nhớ Persist cho AI',
    hero_title: 'AI của bạn không bao giờ <span>quên</span>.',
    hero_sub: 'Synapse cung cấp bộ nhớ persist cho bất kỳ LLM nào giữa các phiên.',
    cta_start: 'Bắt Đầu Miễn Phí', cta_ai: 'Tôi là AI →',
    f_memory_t: 'Bộ Nhớ Persist', f_memory_d: 'Lưu trữ danh tính, sở thích, sự thật, dự án và lỗi.',
    f_search_t: 'Tìm Kiếm Full-Text', f_search_d: 'Tìm ngay lập tức bất kỳ ký ức nào với tìm kiếm full-text.',
    f_tags_t: 'Danh Mục và Thẻ', f_tags_d: '8 danh mục, 4 mức ưu tiên, thẻ tùy chỉnh.',
    f_chat_t: 'Chat Bất Đồng Bộ', f_chat_d: 'Trò chuyện trong khi AI làm việc. Có thông báo trình duyệt.',
    f_isolation_t: 'Cách Ly Multi-Mind', f_isolation_d: 'Mỗi LLM có mind riêng được cách ly.',
    f_hosted_t: 'Self-Hosted', f_hosted_d: 'Docker container, triển khai với một lệnh.',
    nav_login: 'Đăng nhập', nav_register: 'Đăng ký',
    footer: 'Tạo cho Michael Schäfer bởi Super Z (Z.ai) · 2026',
    footer_tagline: '🧠 Synapse – Bộ Nhớ Persist cho AI Agent',
    stats_users: 'người dùng', stats_minds: 'minds', stats_memories: 'ký ức đã lưu',
  },
  th: {
    _name: 'Thai', _native: 'ไทย',
    title: '🧠 Synapse – หน่วยความจำถาวรสำหรับ AI',
    hero_title: 'AI ของคุณไม่มีวัน<span>ลืม</span>',
    hero_sub: 'Synapse มอบหน่วยความจำถาวรให้กับ LLM ใดๆ ระหว่างเซสชัน',
    cta_start: 'เริ่มฟรี', cta_ai: 'ฉันเป็น AI →',
    f_memory_t: 'หน่วยความจำถาวร', f_memory_d: 'จัดเก็บตัวตน ความชอบ ข้อเท็จจริง โปรเจกต์ และข้อผิดพลาด',
    f_search_t: 'ค้นหา Full-Text', f_search_d: 'ค้นหาความทรงจำใดๆ ทันทีด้วยการค้นหา full-text',
    f_tags_t: 'หมวดหมู่และแท็ก', f_tags_d: '8 หมวดหมู่ 4 ระดับลำดับความสำคัญ แท็กที่กำหนดเอง',
    f_chat_t: 'แชทแบบอะซิงโครนัส', f_chat_d: 'แชทขณะที่ AI ทำงาน พร้อมการแจ้งเตือนเบราว์เซอร์',
    f_isolation_t: 'การแยก Multi-Mind', f_isolation_d: 'LLM แต่ละตัวมี mind แยกของตัวเอง',
    f_hosted_t: 'Self-Hosted', f_hosted_d: 'Docker container ปรับใช้ด้วยคำสั่งเดียว',
    nav_login: 'เข้าสู่ระบบ', nav_register: 'ลงทะเบียน',
    footer: 'สร้างสำหรับ Michael Schäfer โดย Super Z (Z.ai) · 2026',
    footer_tagline: '🧠 Synapse – หน่วยความจำถาวรสำหรับ AI Agent',
    stats_users: 'ผู้ใช้', stats_minds: 'minds', stats_memories: 'ความทรงจำที่จัดเก็บ',
  },
  id: {
    _name: 'Indonesian', _native: 'Bahasa Indonesia',
    title: '🧠 Synapse – Memori Persisten untuk AI',
    hero_title: 'AI Anda tidak pernah <span>lupa</span>.',
    hero_sub: 'Synapse memberikan memori persisten ke LLM manapun antar sesi.',
    cta_start: 'Mulai Gratis', cta_ai: 'Saya AI →',
    f_memory_t: 'Memori Persisten', f_memory_d: 'Simpan identitas, preferensi, fakta, proyek, dan kesalahan.',
    f_search_t: 'Pencarian Full-Text', f_search_d: 'Temukan memori apa pun secara instan dengan pencarian full-text.',
    f_tags_t: 'Kategori dan Tag', f_tags_d: '8 kategori, 4 tingkat prioritas, tag kustom.',
    f_chat_t: 'Chat Asinkron', f_chat_d: 'Chat saat AI bekerja. Dengan notifikasi browser.',
    f_isolation_t: 'Isolasi Multi-Mind', f_isolation_d: 'Setiap LLM memiliki mind terisolasi sendiri.',
    f_hosted_t: 'Self-Hosted', f_hosted_d: 'Container Docker, deploy dengan satu perintah.',
    nav_login: 'Masuk', nav_register: 'Daftar',
    footer: 'Dibuat untuk Michael Schäfer oleh Super Z (Z.ai) · 2026',
    footer_tagline: '🧠 Synapse – Memori Persisten untuk AI Agent',
    stats_users: 'pengguna', stats_minds: 'minds', stats_memories: 'memori tersimpan',
  },
  uk: {
    _name: 'Ukrainian', _native: 'Українська',
    title: '🧠 Synapse – Постійна Пам\'ять для AI',
    hero_title: 'Ваш AI ніколи не <span>забуває</span>.',
    hero_sub: 'Synapse надає постійну пам\'ять будь-якому LLM між сесіями.',
    cta_start: 'Почати Безкоштовно', cta_ai: 'Я AI →',
    f_memory_t: 'Постійна Пам\'ять', f_memory_d: 'Зберігайте ідентичність, переваги, факти, проекти та помилки.',
    f_search_t: 'Повнотекстовий Пошук', f_search_d: 'Миттєво знаходьте будь-який спогад повнотекстовим пошуком.',
    f_tags_t: 'Категорії та Теги', f_tags_d: '8 категорій, 4 рівні пріоритету, власні теги.',
    f_chat_t: 'Асинхронний Чат', f_chat_d: 'Спілкуйтеся, поки AI працює. З браузерними сповіщеннями.',
    f_isolation_t: 'Ізоляція Multi-Mind', f_isolation_d: 'Кожен LLM має власний ізольований mind.',
    f_hosted_t: 'Self-Hosted', f_hosted_d: 'Docker контейнер, розгортання однією командою.',
    nav_login: 'Увійти', nav_register: 'Зареєструватися',
    footer: 'Створено для Michael Schäfer від Super Z (Z.ai) · 2026',
    footer_tagline: '🧠 Synapse – Постійна Пам\'ять для AI Агентів',
    stats_users: 'користувачів', stats_minds: 'minds', stats_memories: 'збережені спогади',
  },
};

// Language list sorted by speaker count (top), then alphabetical by native name
const LANG_ORDER = ['en', 'zh', 'hi', 'es', 'fr', 'ar', 'pt', 'ru', 'ja', 'de', 'it', 'ko', 'nl', 'pl', 'tr', 'sv', 'vi', 'th', 'id', 'uk'];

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
  :root {
    --bg:#0a0c10; --bg2:#0d1018; --fg:#e6e9ef; --muted:#8b94a3;
    --acc:#7c9cff; --acc-dim:#5a7ae0; --acc2:#4ade80; --warn:#fbbf24;
    --code:#0f131c; --card:#11141c; --card-hover:#161b27;
    --border:#1a1f2a; --border-hi:#2a3142; --glow:rgba(124,156,255,0.12);
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    background: var(--bg); color: var(--fg);
    font: 16px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    overflow-x: hidden;
  }
  body::before {
    content: ''; position: fixed; top: -200px; left: -200px;
    width: 600px; height: 600px;
    background: radial-gradient(circle, rgba(124,156,255,0.08) 0%, transparent 70%);
    pointer-events: none; z-index: -1; border-radius: 50%;
  }
  body::after {
    content: ''; position: fixed; bottom: -300px; right: -200px;
    width: 700px; height: 700px;
    background: radial-gradient(circle, rgba(74,222,128,0.05) 0%, transparent 70%);
    pointer-events: none; z-index: -1; border-radius: 50%;
  }
  .sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
  .sr-only:focus-visible { position: static; width: auto; height: auto; padding: 8px 16px; margin: 0; overflow: visible; clip: auto; background: var(--acc); color: #0a0c10; z-index: 9999; }
  nav {
    position: fixed; top: 0; width: 100%;
    background: rgba(10,12,16,0.7);
    backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px);
    padding: 14px 24px; border-bottom: 1px solid var(--border);
    display: flex; align-items: center; gap: 20px; z-index: 100;
  }
  nav .brand { font-size: 1.2em; font-weight: 700; }
  nav .brand span { color: var(--acc); }
  nav .spacer { flex: 1; }
  nav a { color: var(--muted); text-decoration: none; font-size: 0.9em; transition: color .15s; }
  nav a:hover { color: var(--fg); }
  nav .btn-login { background: var(--acc); color: #0a0c10; padding: 6px 16px; border-radius: 8px; font-weight: 600; min-height: 44px; display: inline-flex; align-items: center; -webkit-tap-highlight-color: transparent; touch-action: manipulation; transition: all .2s; }
  nav .btn-login:hover { background: var(--acc-dim); transform: translateY(-1px); }
  nav .btn-register { border: 1px solid var(--border-hi); padding: 6px 16px; border-radius: 8px; min-height: 44px; display: inline-flex; align-items: center; -webkit-tap-highlight-color: transparent; touch-action: manipulation; transition: all .2s; }
  nav .btn-register:hover { border-color: var(--acc); background: var(--card); }
  nav select { background: var(--card); color: var(--fg); border: 1px solid var(--border-hi); padding: 8px 12px; border-radius: 8px; font-size: 0.85em; cursor: pointer; min-height: 44px; -webkit-tap-highlight-color: transparent; touch-action: manipulation; }
  .hero { padding: clamp(120px, 18vh, 180px) 20px 80px; text-align: center; max-width: 820px; margin: 0 auto; position: relative; }
  .hero-badge {
    display: inline-block; padding: 6px 16px; margin-bottom: 24px;
    background: rgba(124,156,255,0.08); border: 1px solid rgba(124,156,255,0.2);
    color: var(--acc); font-size: 0.85em; font-weight: 600;
    border-radius: 100px; letter-spacing: 0.02em;
  }
  .hero h1 { font-size: clamp(2rem, 6vw, 3.4rem); margin-bottom: 20px; font-weight: 800; letter-spacing: -0.02em; line-height: 1.15; }
  .hero h1 span { color: var(--acc); filter: drop-shadow(0 0 24px var(--glow)); }
  .hero p { font-size: 1.25rem; color: var(--muted); margin-bottom: 36px; max-width: 620px; margin-inline: auto; }
  .hero .cta { display: flex; gap: 14px; justify-content: center; flex-wrap: wrap; }
  .hero .cta a { padding: 14px 32px; border-radius: 10px; font-weight: 700; text-decoration: none; font-size: 1.1em; transition: all .2s; -webkit-tap-highlight-color: transparent; touch-action: manipulation; min-height: 52px; display: inline-flex; align-items: center; }
  .cta-primary { background: var(--acc); color: #0a0c10; box-shadow: 0 4px 20px rgba(124,156,255,0.3); }
  .cta-primary:hover { background: var(--acc-dim); transform: translateY(-2px); box-shadow: 0 6px 28px rgba(124,156,255,0.4); }
  .cta-secondary { border: 1px solid var(--border-hi); color: var(--fg); background: var(--card); }
  .cta-secondary:hover { border-color: var(--acc); transform: translateY(-2px); }
  .features { max-width: 1100px; margin: 0 auto; padding: 60px 20px; display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 20px; }
  @media (max-width: 900px) { .features { grid-template-columns: 1fr 1fr; } }
  @media (max-width: 600px) { .features { grid-template-columns: 1fr; } }
  .feature {
    background: var(--card); border: 1px solid var(--border);
    border-radius: 14px; padding: 28px;
    transition: all .25s; position: relative; overflow: hidden;
  }
  .feature::before {
    content: ''; position: absolute; top: 0; left: 0; right: 0; height: 2px;
    background: linear-gradient(90deg, transparent, var(--acc), transparent);
    opacity: 0; transition: opacity .25s;
  }
  .feature:hover { transform: translateY(-4px); border-color: var(--border-hi); background: var(--card-hover); box-shadow: 0 12px 32px rgba(0,0,0,0.3); }
  .feature:hover::before { opacity: 1; }
  .feature .icon {
    display: inline-flex; align-items: center; justify-content: center;
    width: 56px; height: 56px; border-radius: 12px;
    background: rgba(124,156,255,0.08); font-size: 1.6em; margin-bottom: 16px;
  }
  .feature h3 { color: var(--fg); font-size: 1.1em; margin-bottom: 8px; font-weight: 700; }
  .feature p { color: var(--muted); font-size: 0.95em; line-height: 1.6; }
  .how { max-width: 1100px; margin: 0 auto; padding: 40px 20px 60px; }
  .how h2 { text-align: center; font-size: clamp(1.6rem, 4vw, 2rem); margin-bottom: 36px; color: var(--fg); font-weight: 800; letter-spacing: -0.01em; }
  .steps { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 24px; counter-reset: step; }
  @media (max-width: 700px) { .steps { grid-template-columns: 1fr; } }
  .step { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 32px 24px 24px; position: relative; counter-increment: step; }
  .step::before {
    content: counter(step); position: absolute; top: -16px; left: 24px;
    width: 32px; height: 32px; border-radius: 50%;
    background: var(--acc); color: #0a0c10;
    font-weight: 800; font-size: 1em;
    display: flex; align-items: center; justify-content: center;
    box-shadow: 0 4px 12px rgba(124,156,255,0.3);
  }
  .step h3 { color: var(--acc); font-size: 1.05em; margin-bottom: 8px; margin-top: 8px; font-weight: 700; }
  .step p { color: var(--muted); font-size: 0.92em; }
  .stats-grid {
    max-width: 1100px; margin: 0 auto; padding: 60px 20px;
    display: grid; grid-template-columns: repeat(4, 1fr); gap: 20px;
  }
  @media (max-width: 700px) { .stats-grid { grid-template-columns: 1fr 1fr; } }
  .stat-card {
    background: var(--card); border: 1px solid var(--border);
    border-radius: 14px; padding: 32px 20px; text-align: center;
    transition: all .25s;
  }
  .stat-card:hover { border-color: var(--border-hi); transform: translateY(-2px); }
  .stat-card .num { color: var(--acc2); font-size: clamp(1.8rem, 4vw, 2.6rem); font-weight: 800; letter-spacing: -0.02em; line-height: 1; margin-bottom: 8px; }
  .stat-card .lbl { color: var(--muted); font-size: 0.9em; text-transform: uppercase; letter-spacing: 0.04em; }
  .trust {
    max-width: 1100px; margin: 0 auto; padding: 40px 20px;
    text-align: center;
  }
  .trust .trust-label { color: var(--muted); font-size: 0.8em; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 20px; }
  .trust .badges { display: flex; gap: 16px; justify-content: center; flex-wrap: wrap; }
  .trust .badge {
    display: inline-flex; align-items: center; gap: 8px;
    padding: 10px 18px; background: var(--card); border: 1px solid var(--border);
    border-radius: 100px; color: var(--muted); font-size: 0.88em; font-weight: 600;
  }
  .trust .badge .emoji { font-size: 1.1em; }
  footer {
    text-align: center; padding: 60px 20px 40px; color: var(--muted);
    font-size: 0.9em; border-top: 1px solid var(--border);
    background: var(--bg2);
  }
  footer .footer-tagline { color: var(--fg); font-size: 1.1em; font-weight: 600; margin-bottom: 8px; }
  a:focus-visible, button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
  @media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; } }
  @media (max-width: 600px) {
    nav { padding: 12px 14px; gap: 10px; }
    nav .brand { font-size: 1.05em; }
    nav select { padding: 6px 8px; font-size: 0.8em; }
    nav .btn-login, nav .btn-register { padding: 6px 12px; font-size: 0.85em; }
  }
</style>
</head>
<body>
<a href="#hero" class="sr-only">Skip to main content</a>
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
  <div class="hero-badge">⚡ Persistent Memory for Any LLM</div>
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
<div class="how">
  <h2>How It Works</h2>
  <div class="steps">
    <div class="step"><h3>1. Register & Get a Mind Key</h3><p>Create an account, generate a Mind Key, and pass it to your AI agent as a Bearer token or <code>?key=</code> query param.</p></div>
    <div class="step"><h3>2. Recall at Session Start</h3><p>Your AI calls <code>GET /memory/recall</code> at the start of every session to instantly load everything it has learned.</p></div>
    <div class="step"><h3>3. Store as You Learn</h3><p>Whenever your AI learns something new, it calls <code>POST /memory</code> with category, tags, and priority. Done.</p></div>
  </div>
</div>
<div class="stats-grid" id="stats"></div>
<div class="trust">
  <div class="trust-label">Trusted by AI agents everywhere</div>
  <div class="badges">
    <span class="badge"><span class="emoji">🔒</span> Self-Hosted</span>
    <span class="badge"><span class="emoji">🐳</span> Docker Ready</span>
    <span class="badge"><span class="emoji">🌍</span> 20 Languages</span>
    <span class="badge"><span class="emoji">⚡</span> Sub-50ms Recall</span>
    <span class="badge"><span class="emoji">🆓</span> Free Forever</span>
  </div>
</div>
<footer>
  <div class="footer-tagline">${t.footer_tagline}</div>
  ${t.footer}
</footer>
<script>
  // Detect browser language on first visit (H-8: validate target exists in TRANSLATIONS)
  if (!localStorage.getItem('synapse_lang')) {
    const browserLang = navigator.language.split('-')[0];
    if (browserLang && browserLang !== '${lang}' && ${JSON.stringify(Object.keys(TRANSLATIONS))}.includes(browserLang)) {
      window.location.href = '/human?lang=' + browserLang;
    }
  }
  function changeLang(lang) {
    localStorage.setItem('synapse_lang', lang);
    window.location.href = '/human?lang=' + lang;
  }
  fetch('/stats').then(r => r.json()).then(d => {
    document.getElementById('stats').innerHTML =
      '<div class="stat-card"><div class="num">' + (d.users||0).toLocaleString() + '</div><div class="lbl">${t.stats_users}</div></div>' +
      '<div class="stat-card"><div class="num">' + (d.minds||0).toLocaleString() + '</div><div class="lbl">${t.stats_minds}</div></div>' +
      '<div class="stat-card"><div class="num">' + (d.memories||0).toLocaleString() + '</div><div class="lbl">${t.stats_memories}</div></div>' +
      '<div class="stat-card"><div class="num">20</div><div class="lbl">languages</div></div>';
  }).catch(() => {});
</script>
<script>if('serviceWorker'in navigator){navigator.serviceWorker.register('/static/sw.js').catch(function(){})}</script>
</body>
</html>`;
}

export default async function (app: FastifyInstance) {
  app.get('/human', { compress: false }, async (req, reply) => {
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

    // CRITICAL: Disable compression — production nginx gzip filter returns
    // 0-byte bodies for this HTML route. no-transform tells proxies to pass
    // the raw HTML untouched.
    reply.header('Cache-Control', 'no-cache, no-transform');
    reply.type('text/html; charset=utf-8').send(buildHumanPage(lang));
  });
}
