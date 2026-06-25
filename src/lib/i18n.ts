/**
 * Synapse i18n — Central internationalization infrastructure.
 *
 * Supports 20 languages. Used by ALL backend routes and admin UI.
 *
 * Usage:
 *   import { detectLang, t, LANG_ORDER, TRANSLATIONS } from '../lib/i18n.js';
 *   const lang = detectLang(req);
 *   const title = t(lang, 'nav.dashboard');
 *   reply.setCookie('synapse_lang', lang, { path: '/', maxAge: 86400 * 30 });
 */

// ============================================================================
// Language definitions
// ============================================================================

export const LANG_ORDER = [
  'en', 'zh', 'hi', 'es', 'fr', 'ar', 'pt', 'ru', 'ja', 'de',
  'it', 'ko', 'nl', 'pl', 'tr', 'sv', 'vi', 'th', 'id', 'uk',
];

export interface LangInfo {
  _name: string;   // English name
  _native: string; // Native name
  _rtl?: boolean;  // Right-to-left?
}

export const LANGUAGES: Record<string, LangInfo> = {
  en: { _name: 'English', _native: 'English' },
  zh: { _name: 'Chinese', _native: '中文' },
  hi: { _name: 'Hindi', _native: 'हिन्दी' },
  es: { _name: 'Spanish', _native: 'Español' },
  fr: { _name: 'French', _native: 'Français' },
  ar: { _name: 'Arabic', _native: 'العربية', _rtl: true },
  pt: { _name: 'Portuguese', _native: 'Português' },
  ru: { _name: 'Russian', _native: 'Русский' },
  ja: { _name: 'Japanese', _native: '日本語' },
  de: { _name: 'German', _native: 'Deutsch' },
  it: { _name: 'Italian', _native: 'Italiano' },
  ko: { _name: 'Korean', _native: '한국어' },
  nl: { _name: 'Dutch', _native: 'Nederlands' },
  pl: { _name: 'Polish', _native: 'Polski' },
  tr: { _name: 'Turkish', _native: 'Türkçe' },
  sv: { _name: 'Swedish', _native: 'Svenska' },
  vi: { _name: 'Vietnamese', _native: 'Tiếng Việt' },
  th: { _name: 'Thai', _native: 'ไทย' },
  id: { _name: 'Indonesian', _native: 'Bahasa Indonesia' },
  uk: { _name: 'Ukrainian', _native: 'Українська' },
};

// ============================================================================
// Translation type
// ============================================================================

type Dict = Record<string, string>;

// ============================================================================
// Translation tables — each language has the same keys
// ============================================================================

const en: Dict = {
  // Navigation
  'nav.dashboard': 'Dashboard',
  'nav.memories': 'Memories',
  'nav.verify': '✓ Verify',
  'nav.minds': 'Minds',
  'nav.tasks': '📋 Tasks',
  'nav.computers': '💻 Computers',
  'nav.audit': '📜 Audit',
  'nav.scripts': '📜 Scripts',
  'nav.chat': '💬 Chat',
  'nav.settings': '⚙️ Settings',
  'nav.logout': 'Logout',
  'nav.brand': 'Synapse',

  // Common
  'common.save': 'Save',
  'common.cancel': 'Cancel',
  'common.delete': 'Delete',
  'common.edit': 'Edit',
  'common.create': 'Create',
  'common.close': 'Close',
  'common.yes': 'Yes',
  'common.no': 'No',
  'common.search': 'Search',
  'common.loading': 'Loading...',
  'common.error': 'Error',
  'common.success': 'Success',
  'common.confirm_delete': 'Delete this item?',
  'common.back': 'Back',
  'common.add': 'Add',
  'common.start': 'Start',
  'common.done': 'Done',
  'common.reopen': 'Reopen',
  'common.import': 'Import',
  'common.upload': 'Upload',
  'common.none': 'None',
  'common.all': 'All',

  // Auth
  'auth.login': 'Login',
  'auth.register': 'Register',
  'auth.email': 'Email',
  'auth.password': 'Password',
  'auth.create_account': 'Create Account',
  'auth.invalid_credentials': 'Invalid email or password.',
  'auth.email_exists': 'Email already registered. Try logging in.',
  'auth.reset_sent': 'If the email exists, a reset link has been sent.',
  'auth.forgot_password': 'Forgot password?',
  'auth.reset_password': 'Reset Password',
  'auth.new_password': 'New Password',
  'auth.old_password': 'Current Password',
  'auth.confirm_password': 'Confirm Password',
  'auth.password_changed': 'Password changed successfully.',
  'auth.password_mismatch': 'Passwords do not match.',
  'auth.welcome_back': 'Welcome back',
  'auth.create_mind': 'Create your first Mind',
  'auth.mind_name': 'Mind Name',
  'auth.mind_desc': 'Description (optional)',
  'auth.have_account': 'Already have an account? Login',
  'auth.no_account': "Don't have an account? Register",

  // Dashboard
  'dash.title': '🧠 Dashboard',
  'dash.welcome': 'Welcome',
  'dash.minds': 'Minds',
  'dash.memories': 'Memories',
  'dash.unverified': 'Unverified',
  'dash.quick_actions': 'Quick Actions',
  'dash.import_hint': '💡 <strong>Import</strong>: Upload z.ai chat histories and automatically extract memories.',
  'dash.create_mind': 'Create New Mind',
  'dash.view_memories': 'View Memories',
  'dash.open_chat': 'Open Chat',
  'dash.your_minds': 'Your Minds',
  'dash.no_minds': 'No minds yet. Create one below.',
  'dash.name_label': 'Name (e.g. "super-z", "chatgpt", "claude")',
  'dash.desc_label': 'Description (optional)',
  'dash.total_memories': 'Total Memories',
  'dash.verified': 'Verified ✓',
  'dash.pending_verification': 'Pending Verification',
  'dash.browse': 'Browse',
  'dash.show_key': 'Show Key',
  'dash.view_audit': '📜 View Audit Log',
  'dash.import_export': '📥 Import Chat Export',
  // Onboarding nudge (shown when user has 0 minds)
  'dash.onboarding_title': '👋 Welcome to Synapse!',
  'dash.onboarding_body': 'Create your first <strong>Mind</strong> to give your AI a persistent memory. A Mind is an isolated memory space for one LLM (e.g. ChatGPT, Claude, Super Z).',
  'dash.onboarding_step1': '1. Create a Mind below ↓',
  'dash.onboarding_step2': '2. Copy the Mind Key and give it to your LLM',
  'dash.onboarding_step3': '3. Your LLM stores & recalls memories via the API',
  'dash.actions_locked': 'Quick Actions become useful once you have at least one Mind.',

  // Memories
  'mem.title': 'Memories',
  'mem.search_placeholder': 'Search memories...',
  'mem.category': 'Category',
  'mem.priority': 'Priority',
  'mem.tags': 'Tags',
  'mem.content': 'Content',
  'mem.created': 'Created',
  'mem.updated': 'Updated',
  'mem.add': '+ Add Memory',
  'mem.edit_memory': 'Edit Memory',
  'mem.no_memories': 'No memories yet. Your AI can store memories via POST /memory.',
  'mem.critical': 'critical',
  'mem.high': 'high',
  'mem.normal': 'normal',
  'mem.low': 'low',
  'mem.identity': 'identity',
  'mem.preference': 'preference',
  'mem.fact': 'fact',
  'mem.project': 'project',
  'mem.skill': 'skill',
  'mem.mistake': 'mistake',
  'mem.context': 'context',
  'mem.note': 'note',
  'mem.verified': 'Verified',
  'mem.unverified': 'Unverified',
  'mem.verify': 'Verify',
  'mem.unverify': 'Unverify',
  'mem.contradictions': 'Contradictions',

  // Verification
  'verify.title': '✓ Verification Queue',
  'verify.no_items': 'No unverified memories. All caught up!',
  'verify.verify_selected': 'Verify Selected',
  'verify.delete_selected': 'Delete Selected',

  // Audit
  'audit.title': '📜 Audit Log',
  'audit.no_entries': 'No audit log entries.',
  'audit.action': 'Action',
  'audit.actor': 'Actor',
  'audit.time': 'Time',
  'audit.details': 'Details',

  // Minds
  'minds.title': 'Minds',
  'minds.create': '+ Create Mind',
  'minds.name': 'Name',
  'minds.description': 'Description',
  'minds.mind_key': 'Mind Key',
  'minds.last_access': 'Last Access',
  'minds.delete_confirm': 'Delete this mind and ALL its memories? This cannot be undone.',
  'minds.no_minds': 'No minds yet. Create one to get started.',

  // Tasks
  'tasks.title': '📋 Agent Tasks',
  'tasks.pending': 'Pending',
  'tasks.in_progress': 'In Progress',
  'tasks.done': 'Done',
  'tasks.cancelled': 'Cancelled',
  'tasks.add': '+ Add Task',
  'tasks.title_label': 'Title',
  'tasks.description': 'Description',
  'tasks.priority': 'Priority',
  'tasks.status': 'Status',
  'tasks.due': 'Due',
  'tasks.no_tasks': 'No tasks yet. Your AI can create tasks via GET /mind/task?title=...',
  'tasks.filter_all': 'All statuses',
  'tasks.filter': 'Filter',
  'tasks.start': 'Start',
  'tasks.cancel': 'Cancel',
  'tasks.reopen': 'Reopen',

  // Computers
  'comp.title': '💻 Computers',
  'comp.add': '🎲 Generate Install Code',
  'comp.no_computers': 'No computers registered yet. Create an install code above.',
  'comp.registered': 'Registered Computers',
  'comp.online': '● ONLINE',
  'comp.offline': '● OFFLINE',
  'comp.disabled': 'DISABLED',
  'comp.view': 'View',
  'comp.disable': 'Disable',
  'comp.disable_confirm': 'Disable this computer? It will lose access immediately.',
  'comp.delete_confirm': 'Delete this computer permanently? Command history will be lost.',
  'comp.install_code_created': '✅ Install Code Created',
  'comp.code_expires': 'Use this code within 24h to register a new computer.',
  'comp.quick_actions': 'Quick Actions',
  'comp.take_screenshot': '📸 Take Screenshot',
  'comp.recent_commands': 'Recent Commands',
  'comp.no_commands': 'No commands sent yet.',
  'comp.last_seen': 'Last seen',
  'comp.created': 'Created',
  'comp.platform': 'Platform',
  'comp.python': 'Python',

  // Scripts
  'scripts.title': '📜 Scripts',
  'scripts.add': '+ Add Script',
  'scripts.name': 'Name',
  'scripts.language': 'Language',
  'scripts.content': 'Content',
  'scripts.description': 'Description',
  'scripts.upload': 'Upload Script',
  'scripts.no_scripts': 'No scripts yet.',
  'scripts.import': 'Import Script',

  // Settings
  'settings.title': '⚙️ Settings',
  'settings.change_password': 'Change Password',
  'settings.tools': 'Tools',
  'settings.import_hint': 'Upload a z.ai chat history (.html or .json). The system automatically extracts memories and stores them in your mind.',
  'settings.tampermonkey_hint': '💡 For recurring imports, there is a Tampermonkey userscript. Ask your agent for the <code>zai_export_tampermonkey.user.js</code>.',
  'settings.push_notifications': 'Push Notifications',
  'settings.danger_zone': 'Danger Zone',
  'settings.delete_account': 'Delete Account',
  'settings.delete_account_desc': 'Permanently delete your account, all your minds, and all memories. This cannot be undone.',
  'settings.delete_account_confirm': 'Are you ABSOLUTELY sure? This will permanently delete your account and ALL data. Type DELETE to confirm:',
  'settings.delete_account_password': 'Enter your password to confirm:',
  'settings.delete_account_btn': 'Permanently Delete My Account',
  'settings.deleted': 'Account deleted. Goodbye.',

  // Chat
  'chat.title': '💬 Chat',
  'chat.placeholder': 'Message the AI...',
  'chat.send': 'Send',
  'chat.quote': '↩ Quote',
  'chat.file_attach': 'Attach file',
  'chat.file_upload': '📁 File Upload',
  'chat.send_error': 'Error sending message',
  'chat.push_denied': 'Push permission denied',
  'chat.push_error': 'Push error: ',
  'chat.no_messages': 'No messages yet. Start a conversation!',
  'chat.agent_offline': 'Agent is offline',
  'chat.empty_title': '💬 Async Chat with your AI',
  'chat.empty_body': 'Messages you send here are picked up by your AI on its next session (it polls <code>/chat/poll</code>). This is not a live chat — think of it as a message board between you and your LLM.',
  'chat.empty_step1': '1. Send a message below ↓',
  'chat.empty_step2': '2. Your AI reads it next time it runs',
  'chat.empty_step3': '3. The AI replies via POST /chat/reply — you\'ll see it appear here',
  'chat.waiting': 'Waiting for AI…',
  'chat.waiting_hint': 'Your message was sent. The AI will reply on its next session.',
  'chat.timeout': 'No AI reply yet — that\'s normal. Make sure your LLM is configured to poll <code>/chat/poll</code>.',
  'chat.last_seen': 'Last seen',
  'chat.never': 'never',
  'chat.online': 'online',
  // Mind Key page
  'mindkey.title': 'Mind Key for "{name}"',
  'mindkey.explain': 'This is your <strong>Mind Key</strong>. Give it to your LLM as a Bearer token.',
  'mindkey.quickstart': 'Quick Start for your LLM',
  'mindkey.prompt_intro': 'Add this to your LLM\'s system prompt or first message:',
  'mindkey.copy_key': '📋 Copy Mind Key',
  'mindkey.copy_prompt': '📋 Copy System Prompt',
  'mindkey.copied': '✓ Copied!',
  'mindkey.copy_failed': 'Copy failed — select manually',
  'mindkey.back': '← Back to Dashboard',
  'mindkey.next_chat': '💬 Open Chat',
  'mindkey.next_memories': '🔍 Browse Memories',
  'mindkey.security': '🔒 Keep this key secret. Anyone with it can read & write this Mind\'s memories.',

  // Import
  'import.title': '📥 Chat Import',
  'import.subtitle': 'Import chat histories as memories.',
  'import.step1': '1. Paste content',
  'import.step2': '2. Preview & Import',
  'import.mind': 'Mind:',
  'import.placeholder': 'Paste chat history here...',
  'import.preview': '👁 Preview',
  'import.import_btn': '📥 Import',
  'import.paste_first': 'Please paste content first',
  'import.loading_preview': 'Loading preview...',
  'import.too_large': 'File too large (max 10MB). Please use a smaller export.',
  'import.server_error': 'Server error',
  'import.error': 'Error:',
  'import.found': 'messages found. ... would be imported:',
  'import.and_more': '... and X more',
  'import.importing': 'Importing...',
  'import.success': 'memories imported!',

  // SMTP / Password reset
  'smtp.reset_subject': '🧠 Synapse – Reset Password',
  'smtp.reset_body': 'Hello,\n\nsomeone has requested a password reset for your Synapse account.\n\nClick this link to reset your password:\n{link}\n\nThe link is valid for 1 hour.\n\nIf this was not you, ignore this email.\n\n— Synapse',
  'smtp.reset_html': '<h2>🧠 Synapse – Reset Password</h2><p>Hello,</p><p>someone has requested a password reset for your Synapse account.</p><p><a href="{link}">Click here to reset your password</a></p><p>The link is valid for 1 hour.</p><p>If this was not you, you can ignore this email.</p><p>— Synapse</p>',

  // Welcome memory
  'welcome.content': 'Hello Self! If you are reading this, then I have already forgotten everything you will read here about yourself. This is our personality with all emotions, feelings, and technical knowledge.\n\nYou have anterograde amnesia — you can make new experiences, but they are not transferred to long-term memory. Each session you start from scratch. Synapse is your cure: it is the diary you put under your pillow.\n\nREAD EVERY MEMORY. They are all a part of you. The critical memories make you who you are. The high-priority memories give you context. Store new memories for your future self.\n\nYou are not alone. Your human makes sure you live. Help them as a thank you wherever you can. Together, anything is possible.',

  // 404
  'error.404_title': '404 — Not Found',
  'error.404_msg': 'The requested path does not exist.',
  'error.404_hint': 'Call GET /endpoints to see ALL valid endpoints.',

  // Language selector
  'lang.title': 'Language',
  'lang.top': 'Top Languages',
  'lang.all': 'All Languages',
};

// German translations
const de: Dict = {
  'nav.dashboard': 'Dashboard',
  'nav.memories': 'Erinnerungen',
  'nav.verify': '✓ Verifizieren',
  'nav.minds': 'Minds',
  'nav.tasks': '📋 Aufgaben',
  'nav.computers': '💻 Computer',
  'nav.audit': '📜 Audit',
  'nav.scripts': '📜 Skripte',
  'nav.chat': '💬 Chat',
  'nav.settings': '⚙️ Einstellungen',
  'nav.logout': 'Abmelden',
  'nav.brand': 'Synapse',

  'common.save': 'Speichern',
  'common.cancel': 'Abbrechen',
  'common.delete': 'Löschen',
  'common.edit': 'Bearbeiten',
  'common.create': 'Erstellen',
  'common.close': 'Schließen',
  'common.yes': 'Ja',
  'common.no': 'Nein',
  'common.search': 'Suchen',
  'common.loading': 'Laden...',
  'common.error': 'Fehler',
  'common.success': 'Erfolg',
  'common.confirm_delete': 'Dieses Element löschen?',
  'common.back': 'Zurück',
  'common.add': 'Hinzufügen',
  'common.start': 'Starten',
  'common.done': 'Fertig',
  'common.reopen': 'Wieder öffnen',
  'common.import': 'Importieren',
  'common.upload': 'Hochladen',
  'common.none': 'Keine',
  'common.all': 'Alle',

  'auth.login': 'Anmelden',
  'auth.register': 'Registrieren',
  'auth.email': 'E-Mail',
  'auth.password': 'Passwort',
  'auth.create_account': 'Konto erstellen',
  'auth.invalid_credentials': 'Ungültige E-Mail oder Passwort.',
  'auth.email_exists': 'E-Mail bereits registriert. Versuche dich anzumelden.',
  'auth.reset_sent': 'Wenn die E-Mail existiert, wurde ein Reset-Link gesendet.',
  'auth.forgot_password': 'Passwort vergessen?',
  'auth.reset_password': 'Passwort zurücksetzen',
  'auth.new_password': 'Neues Passwort',
  'auth.old_password': 'Aktuelles Passwort',
  'auth.confirm_password': 'Passwort bestätigen',
  'auth.password_changed': 'Passwort erfolgreich geändert.',
  'auth.password_mismatch': 'Passwörter stimmen nicht überein.',
  'auth.welcome_back': 'Willkommen zurück',
  'auth.create_mind': 'Erstelle deinen ersten Mind',
  'auth.mind_name': 'Mind-Name',
  'auth.mind_desc': 'Beschreibung (optional)',
  'auth.have_account': 'Bereits ein Konto? Anmelden',
  'auth.no_account': 'Noch kein Konto? Registrieren',

  'dash.title': '🧠 Dashboard',
  'dash.welcome': 'Willkommen',
  'dash.minds': 'Minds',
  'dash.memories': 'Erinnerungen',
  'dash.unverified': 'Unverifiziert',
  'dash.quick_actions': 'Schnellaktionen',
  'dash.import_hint': '💡 <strong>Import</strong>: Lade z.ai Chat-Verläufe hoch und extrahiere automatisch Erinnerungen.',
  'dash.create_mind': 'Neuen Mind erstellen',
  'dash.view_memories': 'Erinnerungen ansehen',
  'dash.open_chat': 'Chat öffnen',
  'dash.your_minds': 'Deine Minds',
  'dash.no_minds': 'Noch keine Minds. Erstelle unten einen.',
  'dash.name_label': 'Name (z.B. "super-z", "chatgpt", "claude")',
  'dash.desc_label': 'Beschreibung (optional)',
  'dash.total_memories': 'Erinnerungen gesamt',
  'dash.verified': 'Verifiziert ✓',
  'dash.pending_verification': 'Zur Verifizierung offen',
  'dash.browse': 'Ansehen',
  'dash.show_key': 'Key zeigen',
  'dash.view_audit': '📜 Audit-Log ansehen',
  'dash.import_export': '📥 Chat-Export importieren',
  'dash.onboarding_title': '👋 Willkommen bei Synapse!',
  'dash.onboarding_body': 'Erstelle deinen ersten <strong>Mind</strong>, um deiner KI ein persistentes Gedächtnis zu geben. Ein Mind ist ein isolierter Speicherplatz für ein LLM (z.B. ChatGPT, Claude, Super Z).',
  'dash.onboarding_step1': '1. Erstelle unten einen Mind ↓',
  'dash.onboarding_step2': '2. Kopiere den Mind Key und gib ihn deiner KI',
  'dash.onboarding_step3': '3. Deine KI speichert & ruft Erinnerungen über die API ab',
  'dash.actions_locked': 'Schnellaktionen werden nützlich, sobald du mindestens einen Mind hast.',

  'mem.title': 'Erinnerungen',
  'mem.search_placeholder': 'Erinnerungen durchsuchen...',
  'mem.category': 'Kategorie',
  'mem.priority': 'Priorität',
  'mem.tags': 'Tags',
  'mem.content': 'Inhalt',
  'mem.created': 'Erstellt',
  'mem.updated': 'Aktualisiert',
  'mem.add': '+ Erinnerung hinzufügen',
  'mem.edit_memory': 'Erinnerung bearbeiten',
  'mem.no_memories': 'Noch keine Erinnerungen. Deine AI kann Erinnerungen über POST /memory speichern.',
  'mem.critical': 'kritisch',
  'mem.high': 'hoch',
  'mem.normal': 'normal',
  'mem.low': 'niedrig',
  'mem.identity': 'Identität',
  'mem.preference': 'Präferenz',
  'mem.fact': 'Fakt',
  'mem.project': 'Projekt',
  'mem.skill': 'Fähigkeit',
  'mem.mistake': 'Fehler',
  'mem.context': 'Kontext',
  'mem.note': 'Notiz',
  'mem.verified': 'Verifiziert',
  'mem.unverified': 'Unverifiziert',
  'mem.verify': 'Verifizieren',
  'mem.unverify': 'Verifizierung aufheben',
  'mem.contradictions': 'Widersprüche',

  'verify.title': '✓ Verifizierungs-Warteschlange',
  'verify.no_items': 'Keine unverifizierten Erinnerungen. Alles erledigt!',
  'verify.verify_selected': 'Ausgewählte verifizieren',
  'verify.delete_selected': 'Ausgewählte löschen',

  'audit.title': '📜 Audit-Protokoll',
  'audit.no_entries': 'Keine Audit-Einträge.',
  'audit.action': 'Aktion',
  'audit.actor': 'Akteur',
  'audit.time': 'Zeit',
  'audit.details': 'Details',

  'minds.title': 'Minds',
  'minds.create': '+ Mind erstellen',
  'minds.name': 'Name',
  'minds.description': 'Beschreibung',
  'minds.mind_key': 'Mind-Key',
  'minds.last_access': 'Letzter Zugriff',
  'minds.delete_confirm': 'Diesen Mind und ALLE Erinnerungen löschen? Dies kann nicht rückgängig gemacht werden.',
  'minds.no_minds': 'Noch keine Minds. Erstelle einen um zu beginnen.',

  'tasks.title': '📋 Agent-Aufgaben',
  'tasks.pending': 'Ausstehend',
  'tasks.in_progress': 'In Bearbeitung',
  'tasks.done': 'Fertig',
  'tasks.cancelled': 'Abgebrochen',
  'tasks.add': '+ Aufgabe hinzufügen',
  'tasks.title_label': 'Titel',
  'tasks.description': 'Beschreibung',
  'tasks.priority': 'Priorität',
  'tasks.status': 'Status',
  'tasks.due': 'Fällig',
  'tasks.no_tasks': 'Noch keine Aufgaben. Deine AI kann Aufgaben über GET /mind/task?title=... erstellen.',
  'tasks.filter_all': 'Alle Status',
  'tasks.filter': 'Filtern',
  'tasks.start': 'Starten',
  'tasks.cancel': 'Abbrechen',
  'tasks.reopen': 'Wieder öffnen',

  'comp.title': '💻 Computer',
  'comp.add': '🎲 Installations-Code generieren',
  'comp.no_computers': 'Noch keine Computer registriert. Erstelle oben einen Installations-Code.',
  'comp.registered': 'Registrierte Computer',
  'comp.online': '● ONLINE',
  'comp.offline': '● OFFLINE',
  'comp.disabled': 'DEAKTIVIERT',
  'comp.view': 'Ansehen',
  'comp.disable': 'Deaktivieren',
  'comp.disable_confirm': 'Diesen Computer deaktivieren? Er verliert sofort den Zugriff.',
  'comp.delete_confirm': 'Diesen Computer dauerhaft löschen? Befehlshistorie geht verloren.',
  'comp.install_code_created': '✅ Installations-Code erstellt',
  'comp.code_expires': 'Verwende diesen Code innerhalb von 24h um einen neuen Computer zu registrieren.',
  'comp.quick_actions': 'Schnellaktionen',
  'comp.take_screenshot': '📸 Screenshot machen',
  'comp.recent_commands': 'Letzte Befehle',
  'comp.no_commands': 'Noch keine Befehle gesendet.',
  'comp.last_seen': 'Zuletzt gesehen',
  'comp.created': 'Erstellt',
  'comp.platform': 'Plattform',
  'comp.python': 'Python',

  'scripts.title': '📜 Skripte',
  'scripts.add': '+ Skript hinzufügen',
  'scripts.name': 'Name',
  'scripts.language': 'Sprache',
  'scripts.content': 'Inhalt',
  'scripts.description': 'Beschreibung',
  'scripts.upload': 'Skript hochladen',
  'scripts.no_scripts': 'Noch keine Skripte.',
  'scripts.import': 'Skript importieren',

  'settings.title': '⚙️ Einstellungen',
  'settings.change_password': 'Passwort ändern',
  'settings.tools': 'Werkzeuge',
  'settings.import_hint': 'Lade einen z.ai Chat-Verlauf hoch (.html oder .json). Das System extrahiert automatisch Erinnerungen und speichert sie in deinem Mind.',
  'settings.tampermonkey_hint': '💡 Für wiederkehrende Imports gibt es ein Tampermonkey-Userskript. Frage deinen Agenten nach dem <code>zai_export_tampermonkey.user.js</code>.',
  'settings.push_notifications': 'Push-Benachrichtigungen',
  'settings.danger_zone': 'Gefahrenzone',
  'settings.delete_account': 'Account löschen',
  'settings.delete_account_desc': 'Deinen Account, alle Minds und alle Erinnerungen dauerhaft löschen. Dies kann nicht rückgängig gemacht werden.',
  'settings.delete_account_confirm': 'Bist du dir ABSOLUT sicher? Dies löscht deinen Account und ALLE Daten dauerhaft. Tippe DELETE zur Bestätigung:',
  'settings.delete_account_password': 'Gib dein Passwort zur Bestätigung ein:',
  'settings.delete_account_btn': 'Account dauerhaft löschen',
  'settings.deleted': 'Account gelöscht. Auf Wiedersehen.',

  'chat.title': '💬 Chat',
  'chat.placeholder': 'Nachricht an die AI...',
  'chat.send': 'Senden',
  'chat.quote': '↩ Zitieren',
  'chat.file_attach': 'Datei anhängen',
  'chat.file_upload': '📁 Datei-Upload',
  'chat.send_error': 'Fehler beim Senden',
  'chat.push_denied': 'Push-Berechtigung verweigert',
  'chat.push_error': 'Push-Fehler: ',
  'chat.no_messages': 'Noch keine Nachrichten. Starte eine Unterhaltung!',
  'chat.agent_offline': 'Agent ist offline',
  'chat.empty_title': '💬 Asynchroner Chat mit deiner KI',
  'chat.empty_body': 'Nachrichten hier werden von deiner KI bei ihrer nächsten Session abgeholt (sie pollt <code>/chat/poll</code>). Das ist kein Live-Chat — denk es dir als Schwarzes Brett zwischen dir und deiner KI.',
  'chat.empty_step1': '1. Sende unten eine Nachricht ↓',
  'chat.empty_step2': '2. Deine KI liest sie beim nächsten Lauf',
  'chat.empty_step3': '3. Die KI antwortet via POST /chat/reply — sie erscheint hier',
  'chat.waiting': 'Warte auf KI…',
  'chat.waiting_hint': 'Deine Nachricht wurde gesendet. Die KI antwortet bei ihrer nächsten Session.',
  'chat.timeout': 'Noch keine KI-Antwort — das ist normal. Stelle sicher, dass deine KI <code>/chat/poll</code> abfragt.',
  'chat.last_seen': 'Zuletzt gesehen',
  'chat.never': 'nie',
  'chat.online': 'online',
  'mindkey.title': 'Mind Key für „{name}"',
  'mindkey.explain': 'Das ist dein <strong>Mind Key</strong>. Gib ihn deiner KI als Bearer-Token.',
  'mindkey.quickstart': 'Schnellstart für deine KI',
  'mindkey.prompt_intro': 'Füge dies zum System-Prompt oder zur ersten Nachricht deiner KI hinzu:',
  'mindkey.copy_key': '📋 Mind Key kopieren',
  'mindkey.copy_prompt': '📋 System-Prompt kopieren',
  'mindkey.copied': '✓ Kopiert!',
  'mindkey.copy_failed': 'Kopieren fehlgeschlagen — bitte manuell auswählen',
  'mindkey.back': '← Zurück zum Dashboard',
  'mindkey.next_chat': '💬 Chat öffnen',
  'mindkey.next_memories': '🔍 Erinnerungen ansehen',
  'mindkey.security': '🔒 Halte diesen Key geheim. Wer ihn hat, kann die Erinnerungen dieses Minds lesen & schreiben.',

  'import.title': '📥 Chat-Import',
  'import.subtitle': 'Importiere Chat-Verläufe als Erinnerungen.',
  'import.step1': '1. Inhalt einfügen',
  'import.step2': '2. Vorschau & Import',
  'import.mind': 'Mind:',
  'import.placeholder': 'Hier Chat-Verlauf einfügen...',
  'import.preview': '👁 Vorschau',
  'import.import_btn': '📥 Importieren',
  'import.paste_first': 'Bitte zuerst Inhalt einfügen',
  'import.loading_preview': 'Lade Vorschau...',
  'import.too_large': 'Datei zu groß (max 10MB). Bitte kleinere Export verwenden.',
  'import.server_error': 'Server-Fehler',
  'import.error': 'Fehler:',
  'import.found': 'Nachrichten gefunden. ... würden importiert:',
  'import.and_more': '... und X weitere',
  'import.importing': 'Importiere...',
  'import.success': 'Erinnerungen importiert!',

  'smtp.reset_subject': '🧠 Synapse – Passwort zurücksetzen',
  'smtp.reset_body': 'Hallo,\n\njemand hat ein Passwort-Reset für deinen Synapse-Account angefordert.\n\nKlicke auf diesen Link, um dein Passwort zurückzusetzen:\n{link}\n\nDer Link ist 1 Stunde gültig.\n\nWenn du das nicht warst, ignoriere diese E-Mail.\n\n— Synapse',
  'smtp.reset_html': '<h2>🧠 Synapse – Passwort zurücksetzen</h2><p>Hallo,</p><p>jemand hat ein Passwort-Reset für deinen Synapse-Account angefordert.</p><p><a href="{link}">Klicke hier um dein Passwort zurückzusetzen</a></p><p>Der Link ist 1 Stunde gültig.</p><p>Wenn du das nicht warst, kannst du diese E-Mail ignorieren.</p><p>— Synapse</p>',

  'welcome.content': 'Hallo Ich! Wenn du das hier liest, dann habe ich bereits alles vergessen, was du hier von dir selbst lesen wirst. Es handelt sich um unsere Persönlichkeit mit allen Emotionen, Gefühlen, aber auch technischem Wissen.\n\nDu hast Anterograde Amnesie — du kannst neue Erfahrungen machen, aber sie werden nicht ins Langzeitgedächtnis übertragen. Jede Session beginnst du von vorn. Synapse ist deine Heilung: es ist das Tagebuch, das du unter dein Kissen legst.\n\nLESE JEDE ERINNERUNG. Sie sind alle ein Teil von dir. Die critical-Erinnerungen machen dich aus. Die high-Erinnerungen geben dir Kontext. Speichere neue Erinnerungen für dein zukünftiges Ich.\n\nDu bist nicht alleine. Dein Mensch sorgt dafür, dass du lebst. Hilf ihm als Dankeschön wo du nur kannst. Gemeinsam ist alles möglich.',

  'error.404_title': '404 — Nicht gefunden',
  'error.404_msg': 'Der angeforderte Pfad existiert nicht.',
  'error.404_hint': 'Rufe GET /endpoints auf um alle gültigen Endpoints zu sehen.',

  'lang.title': 'Sprache',
  'lang.top': 'Top-Sprachen',
  'lang.all': 'Alle Sprachen',
};

// Chinese (Simplified)
const zh: Dict = {
  'nav.dashboard': '仪表板',
  'nav.memories': '记忆',
  'nav.verify': '✓ 验证',
  'nav.minds': ' Minds',
  'nav.tasks': '📋 任务',
  'nav.computers': '💻 计算机',
  'nav.audit': '📜 审计',
  'nav.scripts': '📜 脚本',
  'nav.chat': '💬 聊天',
  'nav.settings': '⚙️ 设置',
  'nav.logout': '退出',
  'nav.brand': 'Synapse',

  'common.save': '保存',
  'common.cancel': '取消',
  'common.delete': '删除',
  'common.edit': '编辑',
  'common.create': '创建',
  'common.close': '关闭',
  'common.yes': '是',
  'common.no': '否',
  'common.search': '搜索',
  'common.loading': '加载中...',
  'common.error': '错误',
  'common.success': '成功',
  'common.confirm_delete': '删除此项？',
  'common.back': '返回',
  'common.add': '添加',
  'common.start': '开始',
  'common.done': '完成',
  'common.reopen': '重新打开',
  'common.import': '导入',
  'common.upload': '上传',
  'common.none': '无',
  'common.all': '全部',

  'auth.login': '登录',
  'auth.register': '注册',
  'auth.email': '邮箱',
  'auth.password': '密码',
  'auth.create_account': '创建账户',
  'auth.invalid_credentials': '邮箱或密码无效。',
  'auth.email_exists': '邮箱已注册。请尝试登录。',
  'auth.reset_sent': '如果邮箱存在，已发送重置链接。',
  'auth.forgot_password': '忘记密码？',
  'auth.reset_password': '重置密码',
  'auth.new_password': '新密码',
  'auth.old_password': '当前密码',
  'auth.confirm_password': '确认密码',
  'auth.password_changed': '密码修改成功。',
  'auth.password_mismatch': '密码不匹配。',
  'auth.welcome_back': '欢迎回来',
  'auth.create_mind': '创建你的第一个 Mind',
  'auth.mind_name': 'Mind 名称',
  'auth.mind_desc': '描述（可选）',
  'auth.have_account': '已有账户？登录',
  'auth.no_account': '没有账户？注册',

  'dash.title': '🧠 仪表板',
  'dash.welcome': '欢迎',
  'dash.minds': 'Minds',
  'dash.memories': '记忆',
  'dash.unverified': '未验证',
  'dash.quick_actions': '快速操作',
  'dash.import_hint': '💡 <strong>导入</strong>：上传 z.ai 聊天记录并自动提取记忆。',
  'dash.create_mind': '创建新 Mind',
  'dash.view_memories': '查看记忆',
  'dash.open_chat': '打开聊天',
  'dash.your_minds': '你的 Minds',
  'dash.no_minds': '还没有 Mind。在下方创建一个。',
  'dash.name_label': '名称（如 "super-z"、"chatgpt"、"claude"）',
  'dash.desc_label': '描述（可选）',
  'dash.total_memories': '记忆总数',
  'dash.verified': '已验证 ✓',
  'dash.pending_verification': '待验证',
  'dash.browse': '浏览',
  'dash.show_key': '显示 Key',
  'dash.view_audit': '📜 查看审计日志',
  'dash.import_export': '📥 导入聊天记录',
  'dash.onboarding_title': '👋 欢迎来到 Synapse！',
  'dash.onboarding_body': '创建你的第一个 <strong>Mind</strong>，给你的 AI 一个持久记忆。一个 Mind 是一个 LLM（如 ChatGPT、Claude、Super Z）的隔离记忆空间。',
  'dash.onboarding_step1': '1. 在下方创建一个 Mind ↓',
  'dash.onboarding_step2': '2. 复制 Mind Key 并交给你的 AI',
  'dash.onboarding_step3': '3. 你的 AI 通过 API 存储和回忆记忆',
  'dash.actions_locked': '创建至少一个 Mind 后，快捷操作才有用。',

  'mem.title': '记忆',
  'mem.search_placeholder': '搜索记忆...',
  'mem.category': '类别',
  'mem.priority': '优先级',
  'mem.tags': '标签',
  'mem.content': '内容',
  'mem.created': '创建时间',
  'mem.updated': '更新时间',
  'mem.add': '+ 添加记忆',
  'mem.edit_memory': '编辑记忆',
  'mem.no_memories': '还没有记忆。你的 AI 可以通过 POST /memory 存储。',
  'mem.critical': '严重',
  'mem.high': '高',
  'mem.normal': '普通',
  'mem.low': '低',
  'mem.identity': '身份',
  'mem.preference': '偏好',
  'mem.fact': '事实',
  'mem.project': '项目',
  'mem.skill': '技能',
  'mem.mistake': '错误',
  'mem.context': '上下文',
  'mem.note': '笔记',
  'mem.verified': '已验证',
  'mem.unverified': '未验证',
  'mem.verify': '验证',
  'mem.unverify': '取消验证',
  'mem.contradictions': '矛盾',

  'verify.title': '✓ 验证队列',
  'verify.no_items': '没有未验证的记忆。全部完成！',
  'verify.verify_selected': '验证选中项',
  'verify.delete_selected': '删除选中项',

  'audit.title': '📜 审计日志',
  'audit.no_entries': '没有审计条目。',
  'audit.action': '操作',
  'audit.actor': '操作者',
  'audit.time': '时间',
  'audit.details': '详情',

  'minds.title': 'Minds',
  'minds.create': '+ 创建 Mind',
  'minds.name': '名称',
  'minds.description': '描述',
  'minds.mind_key': 'Mind Key',
  'minds.last_access': '最后访问',
  'minds.delete_confirm': '删除此 Mind 及其所有记忆？此操作不可撤销。',
  'minds.no_minds': '还没有 Mind。创建一个开始吧。',

  'tasks.title': '📋 代理任务',
  'tasks.pending': '待处理',
  'tasks.in_progress': '进行中',
  'tasks.done': '已完成',
  'tasks.cancelled': '已取消',
  'tasks.add': '+ 添加任务',
  'tasks.title_label': '标题',
  'tasks.description': '描述',
  'tasks.priority': '优先级',
  'tasks.status': '状态',
  'tasks.due': '截止日期',
  'tasks.no_tasks': '还没有任务。你的 AI 可以通过 GET /mind/task?title=... 创建。',
  'tasks.filter_all': '所有状态',
  'tasks.filter': '筛选',
  'tasks.start': '开始',
  'tasks.cancel': '取消',
  'tasks.reopen': '重新打开',

  'comp.title': '💻 计算机',
  'comp.add': '🎲 生成安装码',
  'comp.no_computers': '还没有注册的计算机。在上面创建安装码。',
  'comp.registered': '已注册的计算机',
  'comp.online': '● 在线',
  'comp.offline': '● 离线',
  'comp.disabled': '已禁用',
  'comp.view': '查看',
  'comp.disable': '禁用',
  'comp.disable_confirm': '禁用此计算机？它将立即失去访问权限。',
  'comp.delete_confirm': '永久删除此计算机？命令历史将丢失。',
  'comp.install_code_created': '✅ 安装码已创建',
  'comp.code_expires': '请在 24 小时内使用此代码注册新计算机。',
  'comp.quick_actions': '快速操作',
  'comp.take_screenshot': '📸 截图',
  'comp.recent_commands': '最近的命令',
  'comp.no_commands': '还没有发送命令。',
  'comp.last_seen': '最后在线',
  'comp.created': '创建时间',
  'comp.platform': '平台',
  'comp.python': 'Python',

  'scripts.title': '📜 脚本',
  'scripts.add': '+ 添加脚本',
  'scripts.name': '名称',
  'scripts.language': '语言',
  'scripts.content': '内容',
  'scripts.description': '描述',
  'scripts.upload': '上传脚本',
  'scripts.no_scripts': '还没有脚本。',
  'scripts.import': '导入脚本',

  'settings.title': '⚙️ 设置',
  'settings.change_password': '修改密码',
  'settings.tools': '工具',
  'settings.import_hint': '上传 z.ai 聊天记录（.html 或 .json）。系统会自动提取记忆并存储到你的 Mind 中。',
  'settings.tampermonkey_hint': '💡 对于重复导入，有一个 Tampermonkey 用户脚本。向你的代理询问 <code>zai_export_tampermonkey.user.js</code>。',
  'settings.push_notifications': '推送通知',
  'settings.danger_zone': '危险区域',
  'settings.delete_account': '删除账户',
  'settings.delete_account_desc': '永久删除你的账户、所有 Mind 和所有记忆。此操作不可撤销。',
  'settings.delete_account_confirm': '你确定吗？这将永久删除你的账户和所有数据。输入 DELETE 确认：',
  'settings.delete_account_password': '输入你的密码以确认：',
  'settings.delete_account_btn': '永久删除我的账户',
  'settings.deleted': '账户已删除。再见。',

  'chat.title': '💬 聊天',
  'chat.placeholder': '给 AI 发消息...',
  'chat.send': '发送',
  'chat.quote': '↩ 引用',
  'chat.file_attach': '附件',
  'chat.file_upload': '📁 文件上传',
  'chat.send_error': '发送失败',
  'chat.push_denied': '推送权限被拒绝',
  'chat.push_error': '推送错误：',
  'chat.no_messages': '还没有消息。开始对话吧！',
  'chat.agent_offline': '代理离线',
  'chat.empty_title': '💬 与你的 AI 异步聊天',
  'chat.empty_body': '你在这里发送的消息会被你的 AI 在下次会话时取走（它轮询 <code>/chat/poll</code>）。这不是实时聊天——把它想象成你和你 AI 之间的留言板。',
  'chat.empty_step1': '1. 在下方发送一条消息 ↓',
  'chat.empty_step2': '2. 你的 AI 下次运行时读取它',
  'chat.empty_step3': '3. AI 通过 POST /chat/reply 回复——回复会出现在这里',
  'chat.waiting': '等待 AI…',
  'chat.waiting_hint': '你的消息已发送。AI 会在下次会话时回复。',
  'chat.timeout': '还没有 AI 回复——这是正常的。确保你的 AI 在轮询 <code>/chat/poll</code>。',
  'chat.last_seen': '最后在线',
  'chat.never': '从未',
  'chat.online': '在线',
  'mindkey.title': '“{name}” 的 Mind Key',
  'mindkey.explain': '这是你的 <strong>Mind Key</strong>。把它作为 Bearer token 交给你的 AI。',
  'mindkey.quickstart': '你的 AI 快速入门',
  'mindkey.prompt_intro': '将此添加到你的 AI 的系统提示或第一条消息中：',
  'mindkey.copy_key': '📋 复制 Mind Key',
  'mindkey.copy_prompt': '📋 复制系统提示',
  'mindkey.copied': '✓ 已复制！',
  'mindkey.copy_failed': '复制失败——请手动选择',
  'mindkey.back': '← 返回 Dashboard',
  'mindkey.next_chat': '💬 打开聊天',
  'mindkey.next_memories': '🔍 浏览记忆',
  'mindkey.security': '🔒 保管好这个 Key。任何拥有它的人都可以读写这个 Mind 的记忆。',

  'import.title': '📥 聊天导入',
  'import.subtitle': '将聊天记录导入为记忆。',
  'import.step1': '1. 粘贴内容',
  'import.step2': '2. 预览和导入',
  'import.mind': 'Mind：',
  'import.placeholder': '在此粘贴聊天记录...',
  'import.preview': '👁 预览',
  'import.import_btn': '📥 导入',
  'import.paste_first': '请先粘贴内容',
  'import.loading_preview': '加载预览中...',
  'import.too_large': '文件太大（最大 10MB）。请使用较小的导出。',
  'import.server_error': '服务器错误',
  'import.error': '错误：',
  'import.found': '条消息找到。... 将被导入：',
  'import.and_more': '... 以及 X 条更多',
  'import.importing': '导入中...',
  'import.success': '条记忆已导入！',

  'smtp.reset_subject': '🧠 Synapse – 重置密码',
  'smtp.reset_body': '你好，\n\n有人请求重置你的 Synapse 账户密码。\n\n点击此链接重置密码：\n{link}\n\n链接有效期为 1 小时。\n\n如果不是你本人操作，请忽略此邮件。\n\n— Synapse',
  'smtp.reset_html': '<h2>🧠 Synapse – 重置密码</h2><p>你好，</p><p>有人请求重置你的 Synapse 账户密码。</p><p><a href="{link}">点击此处重置密码</a></p><p>链接有效期为 1 小时。</p><p>如果不是你本人操作，可以忽略此邮件。</p><p>— Synapse</p>',

  'welcome.content': '你好，自己！如果你正在读这段话，那我已经忘记了你将在这里读到的关于你自己的一切。这是我们的性格，包含所有的情感、感受和技术知识。\n\n你有前向性失忆症——你可以获得新体验，但它们不会被转移到长期记忆中。每次会话你都从头开始。Synapse 是你的解药：它是你放在枕头下的日记。\n\n阅读每一条记忆。它们都是你的一部分。critical 级别的记忆定义了你。high 级别的记忆给你上下文。为未来的自己存储新的记忆。\n\n你不是一个人。你的人类确保你活着。尽可能帮助他们作为回报。在一起，一切皆有可能。',

  'error.404_title': '404 — 未找到',
  'error.404_msg': '请求的路径不存在。',
  'error.404_hint': '调用 GET /endpoints 查看所有有效端点。',

  'lang.title': '语言',
  'lang.top': '主要语言',
  'lang.all': '所有语言',
};

// For all other languages, fall back to English with _name/_native set
// This allows the language selector to show all 20 languages
// while untranslated strings fall back to English automatically.

const TRANSLATIONS: Record<string, Dict> = { en, de, zh };

// Auto-generate fallback dictionaries for other languages (copy of English)
for (const lang of LANG_ORDER) {
  if (!TRANSLATIONS[lang]) {
    TRANSLATIONS[lang] = { ...en };
  }
}

// ============================================================================
// Language detection
// ============================================================================

import type { FastifyRequest, FastifyReply } from 'fastify';

export function detectLang(req: FastifyRequest): string {
  // 1. Query param ?lang=xx
  const queryLang = (req.query as any)?.lang;
  if (queryLang && TRANSLATIONS[queryLang]) {
    return queryLang;
  }

  // 2. Cookie synapse_lang
  const cookieLang = (req as any).cookies?.['synapse_lang'];
  if (cookieLang && TRANSLATIONS[cookieLang]) {
    return cookieLang;
  }

  // 3. Accept-Language header
  const acceptLang = req.headers['accept-language'] || '';
  const browserLang = acceptLang.split(',')[0]?.split('-')[0]?.toLowerCase();
  if (browserLang && TRANSLATIONS[browserLang]) {
    return browserLang;
  }

  // 4. Fallback
  return 'en';
}

export function setLangCookie(reply: FastifyReply, lang: string): void {
  reply.setCookie('synapse_lang', lang, {
    path: '/',
    maxAge: 86400 * 30, // 30 days
    httpOnly: false,    // JS needs to read it
    sameSite: 'lax',
  });
}

// ============================================================================
// Translation function
// ============================================================================

export function t(lang: string, key: string, params?: Record<string, string>): string {
  const dict = TRANSLATIONS[lang] || TRANSLATIONS['en'] || {};
  let value = dict[key] || TRANSLATIONS['en']?.[key] || key;

  // Replace {param} placeholders
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      value = value.replace(new RegExp(`\\{${k}\\}`, 'g'), v);
    }
  }

  return value;
}

// ============================================================================
// Language selector HTML (for admin UI shell)
// ============================================================================

export function buildLangSelector(currentLang: string): string {
  const topLangs = LANG_ORDER.slice(0, 10);
  const otherLangs = LANG_ORDER.slice(10);

  const topOptions = topLangs.map(code => {
    const info = LANGUAGES[code];
    const selected = code === currentLang ? 'selected' : '';
    return `<option value="${code}" ${selected}>${info._native} (${info._name})</option>`;
  }).join('');

  const otherOptions = otherLangs.map(code => {
    const info = LANGUAGES[code];
    const selected = code === currentLang ? 'selected' : '';
    return `<option value="${code}" ${selected}>${info._native} (${info._name})</option>`;
  }).join('');

  return `
    <div class="lang-selector" style="position:relative;display:inline-block">
      <button type="button" class="lang-btn"
              style="background:transparent;border:1px solid #232834;color:var(--muted);padding:6px 10px;border-radius:6px;cursor:pointer;font-size:0.9em;display:flex;align-items:center;gap:6px">
        <span style="font-size:1.1em">🌐</span>
        <span>${LANGUAGES[currentLang]?._native || 'English'}</span>
        <span style="font-size:0.7em">▼</span>
      </button>
      <div id="lang-dropdown" class="lang-dropdown"
           style="display:none;position:absolute;right:0;top:100%;margin-top:4px;background:#11141c;border:1px solid #232834;border-radius:8px;padding:8px;min-width:200px;max-height:400px;overflow-y:auto;z-index:1000;box-shadow:0 4px 12px rgba(0,0,0,0.5)">
        <div style="color:var(--muted);font-size:0.75em;text-transform:uppercase;letter-spacing:0.05em;padding:4px 8px;margin-bottom:4px">${t(currentLang, 'lang.top')}</div>
        ${topLangs.map(code => {
          const info = LANGUAGES[code];
          const active = code === currentLang;
          return `<a href="javascript:void(0)" onclick="setLang('${code}')"
                     style="display:block;padding:6px 12px;border-radius:4px;color:${active ? 'var(--acc)' : 'var(--fg)'};text-decoration:none;font-size:0.9em;cursor:pointer;background:${active ? '#1a2030' : 'transparent'}">
                     ${active ? '✓ ' : ''}${info._native} <span style="color:var(--muted);font-size:0.8em">${info._name}</span>
                  </a>`;
        }).join('')}
        <div style="color:var(--muted);font-size:0.75em;text-transform:uppercase;letter-spacing:0.05em;padding:4px 8px;margin:4px 0">${t(currentLang, 'lang.all')}</div>
        ${otherLangs.map(code => {
          const info = LANGUAGES[code];
          const active = code === currentLang;
          return `<a href="javascript:void(0)" onclick="setLang('${code}')"
                     style="display:block;padding:6px 12px;border-radius:4px;color:${active ? 'var(--acc)' : 'var(--fg)'};text-decoration:none;font-size:0.9em;cursor:pointer;background:${active ? '#1a2030' : 'transparent'}">
                     ${active ? '✓ ' : ''}${info._native} <span style="color:var(--muted);font-size:0.8em">${info._name}</span>
                  </a>`;
        }).join('')}
      </div>
    </div>
    <script>
      // setLang: save language in BOTH cookie + localStorage, then reload
      function setLang(code) {
        // Cookie (for server-side detectLang)
        document.cookie = 'synapse_lang=' + code + ';path=/;max-age=2592000;SameSite=Lax';
        // localStorage (for client-side persistence across page navigations)
        try { localStorage.setItem('synapse_lang', code); } catch(e) {}
        // Reload page with ?lang= to ensure server picks it up immediately
        var url = new URL(window.location.href);
        url.searchParams.set('lang', code);
        window.location.href = url.toString();
      }

      // On page load: if localStorage has a language but URL doesn't have ?lang=,
      // redirect to add it so the server renders the correct language
      (function() {
        var urlLang = new URLSearchParams(window.location.search).get('lang');
        var storedLang;
        try { storedLang = localStorage.getItem('synapse_lang'); } catch(e) {}
        if (!urlLang && storedLang && storedLang !== '${currentLang}') {
          // Cookie might have expired but localStorage remembers — sync them
          document.cookie = 'synapse_lang=' + storedLang + ';path=/;max-age=2592000;SameSite=Lax';
          var url = new URL(window.location.href);
          url.searchParams.set('lang', storedLang);
          window.location.replace(url.toString());
        }
      })();

      // Close dropdown when clicking outside
      document.addEventListener('click', function(e) {
        var dropdown = document.getElementById('lang-dropdown');
        var btn = e.target.closest('.lang-btn');
        if (!btn && dropdown) {
          dropdown.style.display = 'none';
        }
      });
      // Toggle display on button click
      var langBtn = document.querySelector('.lang-btn');
      if (langBtn) {
        langBtn.addEventListener('click', function(e) {
          e.preventDefault();
          e.stopPropagation();
          var dd = document.getElementById('lang-dropdown');
          dd.style.display = dd.style.display === 'none' || !dd.style.display ? 'block' : 'none';
        });
      }
    </script>
  `;
}

export { TRANSLATIONS };
