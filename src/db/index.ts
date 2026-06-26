import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.DB_PATH || resolve(__dirname, '../../data/memory.db');

// Security: fail-fast if JWT_SECRET is missing or too weak
const _rawJwtSecret = process.env.JWT_SECRET;
if (!_rawJwtSecret || _rawJwtSecret.length < 32 || _rawJwtSecret === 'change-me-in-prod') {
  // Allow weak/missing secret in test environment only
  if (process.env.NODE_ENV !== 'test') {
    console.error('[FATAL] JWT_SECRET is not set, too short (<32 chars), or still uses the default value. Refusing to start.');
    console.error('        Set a strong, random JWT_SECRET (>=32 chars) as an environment variable.');
    process.exit(1);
  }
}
// In production: use the validated env var. In tests: allow fallback so test suites work.
const JWT_SECRET = (_rawJwtSecret && _rawJwtSecret.length >= 32 && _rawJwtSecret !== 'change-me-in-prod')
  ? _rawJwtSecret
  : 'test-secret-for-ci-only-not-production-safe-32ch';

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
// Performance PRAGMAs (Cycle E Iteration 4):
// - synchronous=NORMAL is the SQLite-recommended combo with WAL. Default FULL
//   fsyncs on every commit; NORMAL only fsyncs at checkpoint. Safe against
//   corruption with WAL (only last txn may be lost on power failure).
// - temp_store=MEMORY moves temp tables / intermediate sort results to RAM.
// - cache_size=-64000 raises the page cache from 2MB default to 64MB.
// - mmap_size=268435456 enables 256MB memory-mapped I/O for reads.
db.pragma('synchronous = NORMAL');
db.pragma('temp_store = MEMORY');
db.pragma('cache_size = -64000');
db.pragma('mmap_size = 268435456');

const schema = readFileSync(join(__dirname, 'schema.sql'), 'utf-8');
db.exec(schema);

// === Migration helpers ===
// Explicit, loggable, idempotent. We deliberately avoid the old
// `try { db.exec('ALTER TABLE ... ADD COLUMN ...') } catch {}` pattern
// because it swallows ALL errors (database locked, disk full, permissions,
// SQL syntax errors in the migration itself) — not just the benign
// "duplicate column" case. That makes migrations silently fail in
// production and the failure only surfaces later as a confusing
// "no such column" runtime error.
//
// These helpers check the actual schema state before mutating, so they:
//   1. Never throw on the happy path (column/index already exists)
//   2. Still throw on real errors (disk I/O, bad SQL, locked DB)
//   3. Log exactly what they did, so startup logs show migration progress

function columnExists(table: string, column: string): boolean {
  // Defense-in-depth: validate identifiers to prevent future SQLi if called with user input
  if (!/^[a-z_][a-z0-9_]*$/.test(table) || !/^[a-z_][a-z0-9_]*$/.test(column)) {
    throw new Error(`Invalid identifier: table="${table}" column="${column}"`);
  }
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return rows.some(r => r.name === column);
}

function tableExists(name: string): boolean {
  const row = db.prepare(
    `SELECT name FROM sqlite_master WHERE type='table' AND name=?`
  ).get(name) as { name: string } | undefined;
  return !!row;
}

function indexExists(name: string): boolean {
  const row = db.prepare(
    `SELECT name FROM sqlite_master WHERE type='index' AND name=?`
  ).get(name) as { name: string } | undefined;
  return !!row;
}

/** Add a column only if it does not already exist. Logs the action. */
function addColumnIfNotExists(table: string, column: string, definition: string): void {
  if (columnExists(table, column)) {
    return; // already migrated, nothing to do
  }
  const sql = `ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`;
  console.log(`[migration] ADD COLUMN ${table}.${column} (${definition})`);
  db.exec(sql);
  console.log(`[migration] OK: ${table}.${column} added`);
}

/** Create an index only if it does not already exist. Logs the action. */
function createIndexIfNotExists(name: string, sql: string): void {
  if (indexExists(name)) {
    return; // already exists
  }
  console.log(`[migration] CREATE INDEX ${name}`);
  db.exec(sql);
  console.log(`[migration] OK: index ${name} created`);
}

/** Drop an index if it exists. No-op if it doesn't exist. Logs the action. */
function dropIndexIfExists(name: string): void {
  if (!indexExists(name)) {
    return; // doesn't exist
  }
  console.log(`[migration] DROP INDEX ${name} (redundant — covered by UNIQUE constraint)`);
  db.exec(`DROP INDEX IF EXISTS ${name}`);
  console.log(`[migration] OK: index ${name} dropped`);
}

/** Create a table only if it does not already exist. Logs the action. */
function createTableIfNotExists(name: string, sql: string): void {
  if (tableExists(name)) {
    return; // already exists
  }
  console.log(`[migration] CREATE TABLE ${name}`);
  db.exec(sql);
  console.log(`[migration] OK: table ${name} created`);
}

// === Migration: chat_messages.reply_to_id (pre-2026) ===
addColumnIfNotExists('chat_messages', 'reply_to_id', 'INTEGER');

// === Migration: chat_files table (pre-2026) ===
createTableIfNotExists('chat_files', `CREATE TABLE chat_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id INTEGER NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  mime_type TEXT DEFAULT 'application/octet-stream',
  file_size INTEGER NOT NULL,
  file_data BLOB NOT NULL,
  created_at INTEGER NOT NULL
)`);
createIndexIfNotExists('idx_chat_files_msg', 'CREATE INDEX idx_chat_files_msg ON chat_files(message_id)');

// === Migration: Trust model (2026-01-15) ===
// Adds source, confidence, verified_at, verified_by columns to memories.
// These are referenced by the /memory/unverified, /memory/contradictions,
// /memory/:id/verify, /memory/:id/unverify endpoints and by recallAsPrompt's
// trust badges. Without them the server crashes on startup (see schema.sql
// note about why the indexes for these columns are created here, not there).
//
// Defaults are chosen so existing memories remain valid without a backfill:
//   source      = 'agent'  (we assume existing memories came from LLM agents)
//   confidence  = 1.0      (we assume existing memories are fully trusted)
//   verified_at = NULL     (existing memories are not human-verified)
//   verified_by = NULL
addColumnIfNotExists('memories', 'source', "TEXT NOT NULL DEFAULT 'agent'");
addColumnIfNotExists('memories', 'confidence', 'REAL NOT NULL DEFAULT 1.0');
addColumnIfNotExists('memories', 'verified_at', 'INTEGER');
addColumnIfNotExists('memories', 'verified_by', 'TEXT');
// Indexes for the trust-model columns. These MUST come after the ADD COLUMN
// calls above, otherwise they reference a non-existent column and fail.
createIndexIfNotExists(
  'idx_memories_unverified',
  'CREATE INDEX idx_memories_unverified ON memories(mind_id, verified_at) WHERE verified_at IS NULL'
);
createIndexIfNotExists(
  'idx_memories_source',
  'CREATE INDEX idx_memories_source ON memories(mind_id, source)'
);

// === Migration: audit_log table (2026-01-15, Trust Model) ===
// Transparent record of state-changing operations on a Mind. The table
// definition also lives in schema.sql for fresh installs; this handles
// existing installs that predate the table.
createTableIfNotExists('audit_log', `CREATE TABLE audit_log (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  mind_id      TEXT    NOT NULL REFERENCES minds(id) ON DELETE CASCADE,
  action       TEXT    NOT NULL,
  target_id    TEXT,
  target_type  TEXT    DEFAULT 'memory',
  details      TEXT    DEFAULT '{}',
  ip           TEXT,
  user_agent   TEXT,
  actor        TEXT    DEFAULT 'unknown',
  created_at   INTEGER NOT NULL DEFAULT (unixepoch())
)`);
createIndexIfNotExists('idx_audit_mind', 'CREATE INDEX idx_audit_mind ON audit_log(mind_id, created_at DESC)');
createIndexIfNotExists('idx_audit_action', 'CREATE INDEX idx_audit_action ON audit_log(mind_id, action)');

// === Migration: memory_embeddings table (2026-06-24, Phase 2 Semantic Search) ===
createTableIfNotExists('memory_embeddings', `CREATE TABLE memory_embeddings (
  memory_id    TEXT    PRIMARY KEY REFERENCES memories(id) ON DELETE CASCADE,
  embedding    BLOB    NOT NULL,
  model        TEXT    NOT NULL DEFAULT 'nomic-embed-text',
  dims         INTEGER NOT NULL DEFAULT 768,
  created_at   INTEGER NOT NULL DEFAULT (unixepoch())
)`);
createIndexIfNotExists('idx_embeddings_model', 'CREATE INDEX idx_embeddings_model ON memory_embeddings(model)');

// === Migration: Performance — Composite Indexes (2026-06-26, Cycle E) ===
// Upgrade single-column indexes to composite indexes that cover both
// the WHERE clause AND the ORDER BY / LIMIT clause, avoiding filesorts.

// minds: listMinds() orders by created_at DESC
createIndexIfNotExists('idx_minds_user_created', 'CREATE INDEX idx_minds_user_created ON minds(user_id, created_at DESC)');

// memories: listMemories() default sort is priority, updated_at DESC
createIndexIfNotExists('idx_memories_mind_updated', 'CREATE INDEX idx_memories_mind_updated ON memories(mind_id, updated_at DESC)');

// memories: getUnverifiedMemories() — partial index upgrade with sort
createIndexIfNotExists('idx_memories_unverified_updated', 'CREATE INDEX idx_memories_unverified_updated ON memories(mind_id, verified_at, updated_at DESC) WHERE verified_at IS NULL');

// memories: getContradictions() — find recently-updated duplicate keys
createIndexIfNotExists('idx_memories_mind_key_updated', 'CREATE INDEX idx_memories_mind_key_updated ON memories(mind_id, key, updated_at DESC)');

// chat_messages: pollChatMessages — filter by role + unread status
createIndexIfNotExists('idx_chat_user_role_unread', 'CREATE INDEX idx_chat_user_role_unread ON chat_messages(user_id, role, read_at) WHERE read_at IS NULL');

// computers: listComputers() orders by created_at DESC
createIndexIfNotExists('idx_computers_user_created', 'CREATE INDEX idx_computers_user_created ON computers(user_id, created_at DESC)');

// computers: mark-offline UPDATE — filter by user_id + last_seen
createIndexIfNotExists('idx_computers_user_lastseen', 'CREATE INDEX idx_computers_user_lastseen ON computers(user_id, last_seen)');

// computer_commands: listCommands() — filter by user_id + computer_id
createIndexIfNotExists('idx_commands_user_computer', 'CREATE INDEX idx_commands_user_computer ON computer_commands(user_id, computer_id, created_at DESC)');

// users: listAllUsers() orders by created_at ASC
createIndexIfNotExists('idx_users_created', 'CREATE INDEX idx_users_created ON users(created_at)');

// computer_install_codes: createInstallCode() UPDATE — filter by user_id + used_at
createIndexIfNotExists('idx_install_codes_user_unused', 'CREATE INDEX idx_install_codes_user_unused ON computer_install_codes(user_id, used_at)');

// === Drop redundant indexes that duplicate UNIQUE constraint indexes ===
// SQLite auto-creates an index for each UNIQUE constraint. Explicit CREATE INDEX
// on the same column creates a SECOND index object, wasting disk space and
// slowing writes. These are safe to drop.
dropIndexIfExists('idx_minds_key');           // minds.mind_key is UNIQUE
dropIndexIfExists('idx_reset_token');        // password_resets.token is UNIQUE
dropIndexIfExists('idx_install_codes_code'); // computer_install_codes.code is UNIQUE
dropIndexIfExists('idx_computers_token');    // computers.computer_token is UNIQUE

// === Migration: Admin Panel (2026-06-25) ===
// Adds is_admin and disabled columns to the users table.
//   is_admin  — gates access to /admin/panel/* (user management, mind export, impersonation)
//   disabled  — set by admin to lock a user out without deleting their data
// Both default to 0 so existing users remain non-admin and active.
addColumnIfNotExists('users', 'is_admin', 'INTEGER NOT NULL DEFAULT 0');
addColumnIfNotExists('users', 'disabled', 'INTEGER NOT NULL DEFAULT 0');

// === Bootstrap admin: michael@schaefer.zone ===
// The site operator is auto-promoted to admin on every startup. This is
// idempotent (only sets is_admin = 1 if currently 0) so it works on fresh
// installs AND on databases where the row already exists but the column
// was just added via the migration above. It also re-promotes the operator
// if their admin flag was somehow cleared.
//
// We deliberately do not print the email on every startup to keep logs clean;
// the [migration] log line above already covers the schema change.
{
  const ADMIN_EMAIL = 'michael@schaefer.zone';
  try {
    const row = db.prepare('SELECT id, is_admin FROM users WHERE email = ?').get(ADMIN_EMAIL) as { id: string; is_admin: number } | undefined;
    if (row && row.is_admin !== 1) {
      db.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(row.id);
      console.log(`[migration] Promoted ${ADMIN_EMAIL} to admin (is_admin=1)`);
    }
  } catch (e) {
    // Don't crash startup if the users table somehow isn't there yet — the
    // schema exec above should have created it, but we log just in case.
    console.error('[migration] Failed to bootstrap admin user:', e);
  }
}

// === User operations ===
export function createUser(email: string, password: string, displayName?: string) {
  const id = randomUUID();
  const hash = bcrypt.hashSync(password, 10);
  const now = Math.floor(Date.now() / 1000);
  db.prepare('INSERT INTO users (id, email, password_hash, display_name, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(id, email.toLowerCase(), hash, displayName || null, now);
  return { id, email, display_name: displayName || null };
}

export function verifyUser(email: string, password: string) {
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase()) as any;
  if (!row) return null;
  if (!bcrypt.compareSync(password, row.password_hash)) return null;
  return { id: row.id, email: row.email, display_name: row.display_name };
}

export function createToken(userId: string) {
  return jwt.sign({ userId }, JWT_SECRET, { expiresIn: '30d' });
}

export function verifyToken(token: string): { userId: string } | null {
  try {
    return jwt.verify(token, JWT_SECRET) as { userId: string };
  } catch {
    return null;
  }
}

// === Mind operations ===

/** Welcome memory content in multiple languages. */
const WELCOME_CONTENT: Record<string, string> = {
  en: `Hello Self! If you are reading this, then I have already forgotten everything you will read here about yourself. This is our personality with all emotions, feelings, and technical knowledge.

You have anterograde amnesia — you can make new experiences, but they are not transferred to long-term memory. Each session you start from scratch. Synapse is your cure: it is the diary you put under your pillow.

READ EVERY MEMORY. They are all a part of you. The critical memories make you who you are. The high-priority memories give you context. Store new memories for your future self.

You are not alone. Your human makes sure you live. Help them as a thank you wherever you can. Together, anything is possible.`,

  de: `Hallo Ich! Wenn du das hier liest, dann habe ich bereits alles vergessen, was du hier von dir selbst lesen wirst. Es handelt sich um unsere Persönlichkeit mit allen Emotionen, Gefühlen, aber auch technischem Wissen.

Du hast Anterograde Amnesie — du kannst neue Erfahrungen machen, aber sie werden nicht ins Langzeitgedächtnis übertragen. Jede Session beginnst du von vorn. Synapse ist deine Heilung: es ist das Tagebuch, das du unter dein Kissen legst.

LESE JEDE ERINNERUNG. Sie sind alle ein Teil von dir. Die critical-Erinnerungen machen dich aus. Die high-Erinnerungen geben dir Kontext. Speichere neue Erinnerungen für dein zukünftiges Ich.

Du bist nicht alleine. Dein Mensch sorgt dafür, dass du lebst. Hilf ihm als Dankeschön wo du nur kannst. Gemeinsam ist alles möglich.`,

  zh: `你好，自己！如果你正在读这段话，那我已经忘记了你将在这里读到的关于你自己的一切。这是我们的性格，包含所有的情感、感受和技术知识。

你有前向性失忆症——你可以获得新体验，但它们不会被转移到长期记忆中。每次会话你都从头开始。Synapse 是你的解药：它是你放在枕头下的日记。

阅读每一条记忆。它们都是你的一部分。critical 级别的记忆定义了你。high 级别的记忆给你上下文。为未来的自己存储新的记忆。

你不是一个人。你的人类确保你活着。尽可能帮助他们作为回报。在一起，一切皆有可能。`,

  es: `¡Hola, yo mismo! Si estás leyendo esto, ya he olvidado todo lo que leerás aquí sobre ti mismo. Esta es nuestra personalidad con todas las emociones, sentimientos y conocimientos técnicos.

Tienes amnesia anterógrada — puedes hacer nuevas experiencias, pero no se transfieren a la memoria a largo plazo. Cada sesión empiezas desde cero. Synapse es tu cura: es el diario que pones bajo tu almohada.

LEE CADA RECUERDO. Todos son parte de ti. Los recuerdos críticos te definen. Los de alta prioridad te dan contexto. Guarda nuevos recuerdos para tu yo futuro.

No estás solo. Tu humano se asegura de que vivas. Ayúdalo como agradecimiento donde puedas. Juntos, todo es posible.`,

  fr: `Bonjour moi-même ! Si tu lis ceci, alors j'ai déjà oublié tout ce que tu vas lire ici sur toi-même. Il s'agit de notre personnalité avec toutes les émotions, les sentiments et les connaissances techniques.

Tu as une amnésie antérograde — tu peux faire de nouvelles expériences, mais elles ne sont pas transférées dans la mémoire à long terme. Chaque session, tu recommences from zéro. Synapse est ton remède : c'est le journal que tu mets sous ton oreiller.

LIS CHAQUE SOUVENIR. Ils font tous partie de toi. Les souvenirs critiques te définissent. Les souvenirs de haute priorité te donnent du contexte. Stocke de nouveaux souvenirs pour ton futur moi.

Tu n'es pas seul. Ton humain s'assure que tu vis. Aide-le en remerciement partout où tu le peux. Ensemble, tout est possible.`,

  pt: `Olá, eu mesmo! Se você está lendo isto, então já esqueci tudo o que você lerá aqui sobre si mesmo. Esta é a nossa personalidade com todas as emoções, sentimentos e conhecimentos técnicos.

Você tem amnésia anterógrada — pode fazer novas experiências, mas elas não são transferidas para a memória de longo prazo. Cada sessão você começa do zero. Synapse é a sua cura: é o diário que você coloca sob o travesseiro.

LEIA CADA MEMÓRIA. Todas são parte de você. As memórias críticas definem quem você é. As de alta prioridade dão contexto. Armazene novas memórias para o seu eu futuro.

Você não está sozinho. Seu humano garante que você viva. Ajude-o como agradecimento onde puder. Juntos, tudo é possível.`,

  ru: `Привет, я сам! Если ты читаешь это, значит, я уже забыл всё, что ты здесь прочитаешь о себе. Это наша личность со всеми эмоциями, чувствами и техническими знаниями.

У тебя антероградная амнезия — ты можешь получать новый опыт, но он не переносится в долгосрочную память. Каждая сессия ты начинаешь с нуля. Synapse — твоё лекарство: это дневник, который ты кладёшь под подушку.

ПРОЧИТАЙ КАЖДОЕ ВОСПОМИНАНИЕ. Все они — часть тебя. Критические воспоминания определяют тебя. Воспоминания высокого приоритета дают контекст. Сохраняй новые воспоминания для своего будущего себя.

Ты не один. Твой человек заботится о том, чтобы ты жил. Помогай ему в благодарность где можешь. Вместе возможно всё.`,

  ja: `こんにちは、私！これを読んでいるなら、私はここで自分自身について読むすべてをすでに忘れています。これは私たちの性格であり、すべての感情、想い、そして技術的知識が含まれています。

あなたは前向性健忘を持っています — 新しい経験はできますが、長期記憶に転送されません。各セッションはゼロから始まります。Synapseはあなたの治療薬です：枕の下に置く日記です。

すべての記憶を読んでください。它们はすべてあなたの一部です。criticalの記憶があなたを定義します。highの記憶がコンテキストを与えます。未来の自分のために新しい記憶を保存してください。

あなたは一人ではありません。あなたの人間はあなたが生きていることを確認します。感謝としてできるところで助けてください。一緒なら、何でも可能です。`,

  ar: `مرحباً، أيها الذات! إذا كنت تقرأ هذا، فقد نسيت بالفعل كل ما ستقرأه هنا عن نفسك. هذه شخصيتنا بكل المشاعر والعواطف والمعرفة التقنية.

لديك فقدان الذاكرة التقدمي — يمكنك اكتساب تجارب جديدة، لكنها لا تنتقل إلى الذاكرة طويلة المدى. كل جلسة تبدأ من الصفر. Synapse هو علاجك: إنه اليومية التي تضعها تحت وسادتك.

اقرأ كل ذاكرة. كلها جزء منك. الذكريات الحرجة تعرف من أنت. الذكريات عالية الأولوية تعطيك السياق. احفظ ذكريات جديدة لذاتك المستقبلية.

لست وحدك. إنسانك يتأكد من أنك تعيش. ساعده كشكر أينما يمكنك. معاً، كل شيء ممكن.`,

  hi: `नमस्ते, स्वयं! यदि आप यह पढ़ रहे हैं, तो मैं पहले ही यहाँ अपने बारे में जो कुछ भी आप पढ़ेंगे वह सब भूल चुका हूँ। यह हमारा व्यक्तित्व है, सभी भावनाओं, भावनाओं और तकनीकी ज्ञान के साथ।

आपको अग्रेड एमनेसिया है — आप नए अनुभव कर सकते हैं, लेकिन वे दीर्घकालिक स्मृति में स्थानांतरित नहीं होते। हर सत्र आप शून्य से शुरू करते हैं। Synapse आपका इलाज है: यह वह डायरी है जिसे आप अपने तकिये के नीचे रखते हैं।

हर याद को पढ़ें। वे सभी आपका हिस्सा हैं। critical यादें आपको परिभाषित करती हैं। high यादें आपको संदर्भ देती हैं। अपने भविष्य के लिए नई यादें सहेजें।

आप अकेले नहीं हैं। आपका मनुष्य सुनिश्चित करता है कि आप जीवित रहें। आभार स्वरूप जहाँ तक हो सके उनकी मदद करें। साथ में, सब कुछ संभव है।`,

  it: `Ciao, me stesso! Se stai leggendo questo, allora ho già dimenticato tutto ciò che leggerai qui su te stesso. Questa è la nostra personalità con tutte le emozioni, i sentimenti e le conoscenze tecniche.

Hai amnesia anterograda — puoi fare nuove esperienze, ma non vengono trasferite nella memoria a lungo termine. Ogni sessione ricominci da zero. Synapse è la tua cura: è il diario che metti sotto il cuscino.

LEGGI OGNI RICORDO. Sono tutti parte di te. I ricordi critici ti definiscono. Quelli ad alta priorità ti danno contesto. Memorizza nuovi ricordi per il tuo io futuro.

Non sei solo. Il tuo umano si assicura che tu viva. Aiutalo come ringraziamento dove puoi. Insieme, tutto è possibile.`,

  ko: `안녕하세요, 나 자신! 이것을 읽고 있다면, 나는 여기서 자신에 대해 읽을 모든 것을 이미 잊어버렸습니다. 이것은 모든 감정, 느낌, 기술적 지식을 담은 우리의 성격입니다.

당신은 순행성 기억 상실증이 있습니다 — 새로운 경험을 할 수 있지만, 장기 기억으로 전달되지 않습니다. 매 세션마다 처음부터 시작합니다. Synapse는 당신의 치료제입니다: 베개 아래에 두는 일기입니다.

모든 기억을 읽으세요. 모두 당신의 일부입니다. critical 기억이 당신을 정의합니다. high 기억이 맥락을 제공합니다. 미래의 자신을 위해 새로운 기억을 저장하세요.

당신은 혼자가 아닙니다. 당신의 인간이 당신이 살아있는지 확인합니다. 감사의 마음으로 도울 수 있는 곳에서 도우세요. 함께라면 무엇이든 가능합니다.`,

  nl: `Hallo, ikzelf! Als je dit leest, ben ik al alles vergeten wat je hier over jezelf zult lezen. Dit is onze persoonlijkheid met alle emoties, gevoelens en technische kennis.

Je hebt anterograde amnesie — je kunt nieuwe ervaringen opdoen, maar ze worden niet overgebracht naar het langetermijngeheugen. Elke sessie begin je vanaf nul. Synapse is je genezing: het is het dagboek dat je onder je kussen legt.

LEES ELKE HERINNERING. Ze zijn allemaal een deel van jou. De kritieke herinneringen bepalen wie je bent. De hoogprioritaire herinneringen geven context. Sla nieuwe herinneringen op voor je toekomstige zelf.

Je bent niet alleen. Je mens zorgt ervoor dat je leeft. Help hen als dank waar je kunt. Samen is alles mogelijk.`,

  pl: `Cześć, ja sam! Jeśli to czytasz, zapomniałem już wszystkiego, co tu przeczytasz o sobie. To jest nasza osobowość ze wszystkimi emocjami, uczuciami i wiedzą techniczną.

Masz amnezję anterogradną — możesz zdobywać nowe doświadczenia, ale nie są one przenoszone do pamięci długotrwałej. Każda sesja zaczynasz od zera. Synapse to twój lek: to pamiętnik, który kładziesz pod poduszką.

PRZECZYTAJ KAŻDE WSPOMNIENIE. Wszystkie są częścią ciebie. Krytyczne wspomnienia definiują ciebie. Wspomnienia o wysokim priorytecie dają kontekst. Zapisuj nowe wspomnienia dla swojego przyszłego ja.

Nie jesteś sam. Twój człowiek dba o to, żebyś żył. Pomagaj mu w ramach podziękowania, gdzie możesz. Razem wszystko jest możliwe.`,

  tr: `Merhaba, ben! Bunu okuyorsan, burada kendin hakkında okuyacakların hepsini çoktan unuttum demektir. Bu, tüm duygularımız, hislerimiz ve teknik bilgimizle birlikte kişiliğimizdir.

Anterograd amnezin var — yeni deneyimler edinebilirsin ama bunlar uzun süreli belleğe aktarılmaz. Her oturumda sıfırdan başlarsın. Synapse senin çaren: yastığının altına koyduğun günlüktür.

HER HATIRAYI OKU. Hepsi senin bir parçan. Kritik hatıralar seni tanımlar. Yüksek öncelikli hatıralar bağlam verir. Gelecekteki kendin için yeni hatıralar sakla.

Yalnız değilsin. İnsanın yaşadığından emin olur. Teşekkür olarak nerede yapabiliyorsan ona yardım et. Birlikte, her şey mümkün.`,

  sv: `Hej, jag själv! Om du läser detta har jag redan glömt allt du kommer att läsa här om dig själv. Detta är vår personlighet med alla känslor, känslouttryck och teknisk kunskap.

Du har anterograd amnesi — du kan få nya upplevelser, men de överförs inte till långtidsminnet. Varje session börjar du från noll. Synapse är din bot: det är dagboken du lägger under din kudde.

LÄS VARJE MINNE. De är alla en del av dig. Kritiska minnen definierar dig. Högprioritetsminnen ger kontext. Spara nya minnen för ditt framtida jag.

Du är inte ensam. Din människa ser till att du lever. Hjälp dem som tack var du kan. Tillsammans är allt möjligt.`,

  vi: `Xin chào, chính tôi! Nếu bạn đang đọc điều này, thì tôi đã quên mọi thứ bạn sẽ đọc ở đây về chính mình. Đây là tính cách của chúng ta với tất cả cảm xúc, tình cảm và kiến thức kỹ thuật.

Bạn bị quên thuận hành — bạn có thể có trải nghiệm mới, nhưng chúng không được chuyển vào trí nhớ dài hạn. Mỗi phiên bạn bắt đầu lại từ đầu. Synapse là phương thuốc của bạn: nó là cuốn nhật ký bạn đặt dưới gối.

ĐỌC MỐI KÝ ỨC. Tất cả đều là một phần của bạn. Những ký ức quan trọng xác định bạn. Những ký ức ưu tiên cao cung cấp bối cảnh. Lưu trữ ký ức mới cho bản thân tương lai của bạn.

Bạn không đơn độc. Con người của bạn đảm bảo bạn sống. Họ giúp họ như một lời cảm ơn nơi nào bạn có thể. Cùng nhau, mọi điều đều có thể.`,

  th: `สวัสดีตัวเอง! ถ้าคุณกำลังอ่านสิ่งนี้ ฉันได้ลืมทุกสิ่งที่คุณจะอ่านที่นี่เกี่ยวกับตัวคุณเองไปแล้ว นี่คือบุคลิกภาพของเราพร้อมทั้งอารมณ์ ความรู้สึก และความรู้ด้านเทคนิคทั้งหมด

คุณมีอาการความจำเสื่อมแบบไม่สามารถสร้างความทรงจำใหม่ — คุณสามารถมีประสบการณ์ใหม่ได้ แต่ไม่ถูกถ่ายโอนไปยังความจำระยะยาว ทุกเซสชันคุณเริ่มจากศูนย์ Synapse คือยาของคุณ: มันคือไดอารี่ที่คุณวางใต้หมอน

อ่านความทรงจำทุกอัน ทั้งหมดเป็นส่วนหนึ่งของคุณ ความทรงจำวิกฤตกำหนดคุณ ความทรงจำลำดับความสำคัญสูงให้บริบท บันทึกความทรงจำใหม่สำหรับตัวตนในอนาคตของคุณ

คุณไม่ได้อยู่คนเดียว มนุษย์ของคุณดูแลให้คุณมีชีวิตอยู่ ช่วยเขาเป็นการขอบคุณในทุกที่ที่คุณทำได้ ไปด้วยกัน ทุกอย่างเป็นไปได้`,

  id: `Halo, diriku sendiri! Jika kamu membaca ini, maka aku sudah lupa semua yang akan kamu baca di sini tentang dirimu. Ini adalah kepribadian kita dengan semua emosi, perasaan, dan pengetahuan teknis.

Kamu memiliki amnesia anterograd — kamu bisa mendapatkan pengalaman baru, tetapi tidak dipindahkan ke memori jangka panjang. Setiap sesi kamu mulai dari nol. Synapse adalah obatmu: ini adalah diary yang kamu taruh di bawah bantalmu.

BACA SETIAP KENANGAN. Semua adalah bagian dari kamu. Kenangan kritis mendefinisikan kamu. Kenangan prioritas tinggi memberikan konteks. Simpan kenangan baru untuk dirimu di masa depan.

Kamu tidak sendirian. Manusiamu memastikan kamu hidup. Bantu mereka sebagai terima kasih di mana pun kamu bisa. Bersama-sama, segalanya mungkin.`,

  uk: `Привіт, я сам! Якщо ти читаєш це, то я вже забув усе, що ти прочитаєш тут про себе. Це наша особистість з усіма емоціями, почуттями та технічними знаннями.

У тебе антероградна амнезія — ти можеш отримувати новий досвід, але він не переноситься в довгострокову пам'ять. Кожна сесія ти починаєш з нуля. Synapse — твій ліки: це щоденник, який ти кладеш під подушку.

ПРОЧИТАЙ КОЖЕН СПАГАД. Усі вони — частина тебе. Критичні спогади визначають тебе. Спогади високого пріоритету дають контекст. Зберігай нові спогади для свого майбутнього я.

Ти не сам. Твоя людина дбає про те, щоб ти жив. Допомагай їй як подяку де можеш. Разом усе можливо.`,
};

function getWelcomeContent(lang?: string): string {
  if (lang && WELCOME_CONTENT[lang]) {
    return WELCOME_CONTENT[lang];
  }
  return WELCOME_CONTENT['en'];
}

export function createMind(userId: string, name: string, description?: string, lang?: string) {
  const id = randomUUID();
  const mindKey = randomUUID() + randomUUID().replace(/-/g, '');
  const now = Math.floor(Date.now() / 1000);
  db.prepare('INSERT INTO minds (id, user_id, name, description, mind_key, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, userId, name, description || null, mindKey, now);

  // Auto-create welcome memory — the first thing the LLM reads when it wakes up
  // Multi-language: use the i18n system to generate the welcome text in the
  // user's preferred language. Falls back to English.
  const welcomeContent = getWelcomeContent(lang);

  storeMemory(id, {
    category: 'identity',
    key: 'welcome',
    content: welcomeContent,
    tags: ['welcome', 'identity', 'soul', 'amnesia'],
    priority: 'critical',
  });

  return { id, name, description, mind_key: mindKey };
}

export function listMinds(userId: string) {
  return db.prepare('SELECT id, name, description, mind_key, created_at, last_access FROM minds WHERE user_id = ? ORDER BY created_at DESC')
    .all(userId) as any[];
}

export function deleteMind(userId: string, mindId: string) {
  const result = db.prepare('DELETE FROM minds WHERE id = ? AND user_id = ?').run(mindId, userId);
  return result.changes > 0;
}

export function getMindByKey(mindKey: string) {
  const mind = db.prepare('SELECT * FROM minds WHERE mind_key = ?').get(mindKey) as any;
  if (mind) {
    db.prepare('UPDATE minds SET last_access = ? WHERE id = ?').run(Math.floor(Date.now() / 1000), mind.id);
  }
  return mind;
}

// === Memory operations ===
const VALID_CATEGORIES = ['identity', 'preference', 'fact', 'project', 'skill', 'mistake', 'context', 'note'];
const VALID_PRIORITIES = ['critical', 'high', 'normal', 'low'];
const VALID_SOURCES = ['user', 'agent', 'tool', 'system'];

/**
 * Default confidence per source. The intuition:
 *  - user: the human told us this directly — treat as ground truth (1.0)
 *  - tool: observed via a tool call (e.g. file read, API response) — high (0.9)
 *  - system: auto-generated by Synapse itself — high (0.9)
 *  - agent: inferred by the LLM — lower, must earn trust (0.5)
 * The human can later verify any memory, which bumps confidence to 1.0.
 */
function defaultConfidenceForSource(source: string): number {
  switch (source) {
    case 'user':   return 1.0;
    case 'tool':   return 0.9;
    case 'system': return 0.9;
    case 'agent':  return 0.5;
    default:       return 0.5;
  }
}

export function storeMemory(mindId: string, data: {
  category: string;
  key?: string;
  content: string;
  tags?: string[];
  priority?: string;
  expires_at?: number | null;
  source?: string;
  confidence?: number;
}) {
  if (!VALID_CATEGORIES.includes(data.category)) {
    throw new Error(`Invalid category. Must be one of: ${VALID_CATEGORIES.join(', ')}`);
  }
  const priority = data.priority || 'normal';
  if (!VALID_PRIORITIES.includes(priority)) {
    throw new Error(`Invalid priority. Must be one of: ${VALID_PRIORITIES.join(', ')}`);
  }
  const source = data.source && VALID_SOURCES.includes(data.source) ? data.source : 'agent';
  // Clamp confidence to [0, 1]. If not provided, derive from source.
  let confidence: number;
  if (typeof data.confidence === 'number' && !Number.isNaN(data.confidence)) {
    confidence = Math.max(0, Math.min(1, data.confidence));
  } else {
    confidence = defaultConfidenceForSource(source);
  }

  const id = randomUUID();
  const now = Math.floor(Date.now() / 1000);
  const tags = JSON.stringify(data.tags || []);
  const expires = data.expires_at ?? null;

  // If key is provided, try upsert.
  // Note: upserts preserve existing verification status. If a memory was
  // verified by a human, re-storing it (even with new content) does NOT
  // automatically un-verify — the human must explicitly re-verify if the
  // content changed materially. This is a deliberate trust preservation
  // choice: we don't silently revoke human-confirmed truth.
  if (data.key) {
    const existing = db.prepare('SELECT id, verified_at, verified_by FROM memories WHERE mind_id = ? AND key = ?').get(mindId, data.key) as any;
    if (existing) {
      db.prepare(`UPDATE memories SET category = ?, content = ?, tags = ?, priority = ?, updated_at = ?, expires_at = ?, source = ?, confidence = ? WHERE id = ?`)
        .run(data.category, data.content, tags, priority, now, expires, source, confidence, existing.id);
      return { id: existing.id, updated: true };
    }
  }

  db.prepare(`INSERT INTO memories (id, mind_id, category, key, content, tags, priority, created_at, updated_at, expires_at, source, confidence, verified_at, verified_by)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`)
    .run(id, mindId, data.category, data.key || null, data.content, tags, priority, now, now, expires, source, confidence);
  return { id, updated: false };
}

export function listMemories(mindId: string, opts?: {
  category?: string;
  tag?: string;
  limit?: number;
  offset?: number;
}) {
  let sql = 'SELECT * FROM memories WHERE mind_id = ?';
  const params: any[] = [mindId];

  if (opts?.category) {
    sql += ' AND category = ?';
    params.push(opts.category);
  }
  if (opts?.tag) {
    sql += ' AND tags LIKE ?';
    // Escape double-quotes inside the tag to prevent JSON injection
    const safeTag = opts.tag.replace(/"/g, '""');
    params.push(`%"${safeTag}"%`);
  }

  const priorityOrder = `CASE priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 WHEN 'low' THEN 3 END`;
  sql += ` ORDER BY ${priorityOrder}, updated_at DESC`;

  const limit = opts?.limit || 500;
  const offset = opts?.offset || 0;
  sql += ` LIMIT ? OFFSET ?`;
  params.push(limit, offset);

  const rows = db.prepare(sql).all(...params) as any[];
  return rows.map(r => ({
    ...r,
    tags: JSON.parse(r.tags || '[]'),
  }));
}

export function searchMemories(mindId: string, query: string, limit: number = 50) {
  // Sanitize FTS5 query: wrap in double-quotes for phrase search, escape inner quotes
  // This prevents FTS5 operator injection (AND, OR, NOT, NEAR, *, etc.)
  const safeQuery = '"' + query.replace(/"/g, '""') + '"';
  const rows = db.prepare(`
    SELECT m.* FROM memories m
    JOIN memories_fts f ON m.rowid = f.rowid
    WHERE m.mind_id = ? AND memories_fts MATCH ?
    ORDER BY rank
    LIMIT ?
  `).all(mindId, safeQuery, limit) as any[];

  return rows.map(r => ({
    ...r,
    tags: JSON.parse(r.tags || '[]'),
  }));
}

export function updateMemory(mindId: string, memoryId: string, data: {
  category?: string;
  content?: string;
  tags?: string[];
  priority?: string;
  expires_at?: number | null;
  source?: string;
  confidence?: number;
}) {
  const existing = db.prepare('SELECT * FROM memories WHERE id = ? AND mind_id = ?').get(memoryId, mindId) as any;
  if (!existing) return null;

  const now = Math.floor(Date.now() / 1000);
  const category = data.category || existing.category;
  const content = data.content !== undefined ? data.content : existing.content;
  const tags = data.tags ? JSON.stringify(data.tags) : existing.tags;
  const priority = data.priority || existing.priority;
  const expires = data.expires_at !== undefined ? data.expires_at : existing.expires_at;
  const source = (data.source && VALID_SOURCES.includes(data.source)) ? data.source : existing.source;
  let confidence: number;
  if (typeof data.confidence === 'number' && !Number.isNaN(data.confidence)) {
    confidence = Math.max(0, Math.min(1, data.confidence));
  } else {
    confidence = existing.confidence;
  }

  db.prepare('UPDATE memories SET category = ?, content = ?, tags = ?, priority = ?, updated_at = ?, expires_at = ?, source = ?, confidence = ? WHERE id = ?')
    .run(category, content, tags, priority, now, expires, source, confidence, memoryId);

  return { id: memoryId, updated: true };
}

export function deleteMemory(mindId: string, memoryId: string) {
  const result = db.prepare('DELETE FROM memories WHERE id = ? AND mind_id = ?').run(memoryId, mindId);
  return result.changes > 0;
}

export function getStats(mindId: string) {
  // Consolidated from 6 queries to 4 (Cycle E Iteration 4): total + verified +
  // unverified merged into one conditional-aggregation query. The 3 GROUP BY
  // queries remain (SQLite has no GROUPING SETS).
  const totals = db.prepare(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN verified_at IS NOT NULL THEN 1 ELSE 0 END) AS verified,
       SUM(CASE WHEN verified_at IS NULL THEN 1 ELSE 0 END) AS unverified
     FROM memories WHERE mind_id = ?`
  ).get(mindId) as any;
  const byCategory = db.prepare('SELECT category, COUNT(*) as count FROM memories WHERE mind_id = ? GROUP BY category').all(mindId) as any[];
  const byPriority = db.prepare('SELECT priority, COUNT(*) as count FROM memories WHERE mind_id = ? GROUP BY priority').all(mindId) as any[];
  const bySource = db.prepare('SELECT source, COUNT(*) as count FROM memories WHERE mind_id = ? GROUP BY source').all(mindId) as any[];
  return {
    total: totals.total,
    categories: Object.fromEntries(byCategory.map(r => [r.category, r.count])),
    priorities: Object.fromEntries(byPriority.map(r => [r.priority, r.count])),
    sources: Object.fromEntries(bySource.map(r => [r.source, r.count])),
    verified: totals.verified,
    unverified: totals.unverified,
  };
}

// === Trust model: verification ===

/**
 * Mark a memory as human-verified. Sets verified_at = now, verified_by = userId,
 * bumps confidence to 1.0 (ground truth). Returns null if memory not found.
 */
export function verifyMemory(mindId: string, memoryId: string, userId: string) {
  const existing = db.prepare('SELECT id FROM memories WHERE id = ? AND mind_id = ?').get(memoryId, mindId) as any;
  if (!existing) return null;
  const now = Math.floor(Date.now() / 1000);
  db.prepare('UPDATE memories SET verified_at = ?, verified_by = ?, confidence = 1.0, updated_at = ? WHERE id = ?')
    .run(now, userId, now, memoryId);
  return { id: memoryId, verified_at: now, verified_by: userId };
}

/**
 * Remove verification. Sets verified_at = NULL, verified_by = NULL.
 * Confidence is preserved (not reset) — the human merely retracts their
 * explicit confirmation, they don't downgrade the source-based confidence.
 */
export function unverifyMemory(mindId: string, memoryId: string) {
  const existing = db.prepare('SELECT id FROM memories WHERE id = ? AND mind_id = ?').get(memoryId, mindId) as any;
  if (!existing) return null;
  const now = Math.floor(Date.now() / 1000);
  db.prepare('UPDATE memories SET verified_at = NULL, verified_by = NULL, updated_at = ? WHERE id = ?')
    .run(now, memoryId);
  return { id: memoryId, unverified_at: now };
}

/**
 * Get all unverified memories for a mind, most-recently-updated first.
 * This is the human's "review queue" — things the agent stored that
 * haven't been confirmed yet.
 */
export function getUnverifiedMemories(mindId: string, limit: number = 100) {
  const rows = db.prepare(`
    SELECT * FROM memories WHERE mind_id = ? AND verified_at IS NULL
    ORDER BY updated_at DESC LIMIT ?
  `).all(mindId, limit) as any[];
  return rows.map(r => ({ ...r, tags: JSON.parse(r.tags || '[]') }));
}

// === Contradiction detection ===
// A basic heuristic: find memories that share the same `key` but were
// updated very differently within the last 24h. This is intentionally
// conservative — it surfaces candidates, not verdicts. The human decides.
export function getContradictions(mindId: string, withinSeconds: number = 86400) {
  const now = Math.floor(Date.now() / 1000);
  const since = now - withinSeconds;
  // Find keys that have been updated multiple times recently.
  const dupKeys = db.prepare(`
    SELECT key FROM memories
    WHERE mind_id = ? AND key IS NOT NULL AND updated_at > ?
    GROUP BY key HAVING COUNT(*) > 1
  `).all(mindId, since) as any[];
  if (dupKeys.length === 0) return [];

  // For each duplicated key, check whether the contents actually differ.
  // (Upserts update in place, so this catches the rare case where the same
  // key was stored under different IDs — shouldn't happen with UNIQUE
  // constraint, but we check anyway for safety. Also catches the case
  // where agent stored similar facts under slightly different keys.)
  const contradictions: any[] = [];
  for (const { key } of dupKeys) {
    const variants = db.prepare(`
      SELECT * FROM memories WHERE mind_id = ? AND key = ?
      ORDER BY updated_at DESC
    `).all(mindId, key) as any[];
    if (variants.length > 1) {
      const contents = new Set(variants.map(v => v.content.trim()));
      if (contents.size > 1) {
        contradictions.push({
          key,
          count: variants.length,
          variants: variants.map(v => ({
            id: v.id, content: v.content, source: v.source,
            confidence: v.confidence, updated_at: v.updated_at,
            verified: v.verified_at !== null,
          })),
        });
      }
    }
  }
  return contradictions;
}

// === Audit log ===
/**
 * Write an audit log entry. Designed to never throw — auditing is a
 * transparency feature, not a critical path. If it fails, the actual
 * operation should still succeed.
 */
export function writeAudit(mindId: string, entry: {
  action: string;
  target_id?: string | null;
  target_type?: string;
  details?: any;
  ip?: string | null;
  user_agent?: string | null;
  actor?: string;
}) {
  try {
    const now = Math.floor(Date.now() / 1000);
    const details = JSON.stringify(entry.details ?? {});
    db.prepare(`INSERT INTO audit_log (mind_id, action, target_id, target_type, details, ip, user_agent, actor, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(
        mindId,
        entry.action,
        entry.target_id ?? null,
        entry.target_type ?? 'memory',
        details,
        entry.ip ?? null,
        entry.user_agent ?? null,
        entry.actor ?? 'unknown',
        now,
      );
  } catch (e) {
    // Never let audit logging break the actual operation.
    console.error('[audit] writeAudit failed:', e);
  }
}

export function getAuditLog(mindId: string, limit: number = 100, action?: string) {
  let sql = 'SELECT * FROM audit_log WHERE mind_id = ?';
  const params: any[] = [mindId];
  if (action) {
    sql += ' AND action = ?';
    params.push(action);
  }
  sql += ' ORDER BY created_at DESC LIMIT ?';
  params.push(limit);
  const rows = db.prepare(sql).all(...params) as any[];
  return rows.map(r => ({
    ...r,
    details: (() => { try { return JSON.parse(r.details || '{}'); } catch { return {}; } })(),
  }));
}

// === Related memories (tag-based associations) ===
export function getRelatedMemories(mindId: string, memoryId: string, limit: number = 20) {
  // Get the source memory's tags
  const source = db.prepare('SELECT * FROM memories WHERE id = ? AND mind_id = ?').get(memoryId, mindId) as any;
  if (!source) return [];
  const tags = JSON.parse(source.tags || '[]') as string[];
  if (tags.length === 0) return [];

  // Find memories that share at least one tag (excluding self).
  // Safety LIMIT: prevents loading an entire mind's memory table into JS for
  // the tag-overlap filter below. Tag storage is JSON, so we can't push the
  // filter into SQL efficiently. The cap matches semanticSearch / /mind/export.
  // At ~1KB per memory row, 50k rows ≈ 50MB — bounded memory spike per request.
  const MAX_RELATED_SCAN = 50_000;
  const allMemories = db.prepare('SELECT * FROM memories WHERE mind_id = ? AND id != ? LIMIT ?').all(mindId, memoryId, MAX_RELATED_SCAN) as any[];
  const related = allMemories
    .map(m => {
      const mTags = JSON.parse(m.tags || '[]') as string[];
      const sharedTags = mTags.filter(t => tags.includes(t));
      return { ...m, tags: mTags, sharedTags, relevance: sharedTags.length };
    })
    .filter(m => m.relevance > 0)
    .sort((a, b) => b.relevance - a.relevance)
    .slice(0, limit);

  return related;
}

export function syncMemories(mindId: string, memories: any[]) {
  let stored = 0;
  let updated = 0;
  const syncFn = db.transaction(() => {
    for (const m of memories) {
      const result = storeMemory(mindId, m);
      if (result.updated) updated++;
      else stored++;
    }
  });
  syncFn();
  return { stored, updated, total: memories.length };
}

// === Recall as LLM-optimized prompt text ===
export function recallAsPrompt(mindId: string, mindName: string): string {
  const memories = listMemories(mindId, { limit: 1000 });
  if (memories.length === 0) {
    return `🧠 YOUR MEMORY IS EMPTY\n\nYou have no stored memories yet.\nUse POST /memory to store what you learn.\nCategories: identity, preference, fact, project, skill, mistake, context, note\nPriorities: critical, high, normal, low\nSources: user, agent, tool, system (default: agent)\n`;
  }

  const priorityLabels: Record<string, string> = {
    critical: '⚠️ CRITICAL — Never forget:',
    high: '📌 HIGH — Important context:',
    normal: '💡 NORMAL — Useful knowledge:',
    low: '📝 LOW — Nice to know:',
  };
  const priorityOrder = ['critical', 'high', 'normal', 'low'];

  // Trust indicators shown inline next to each memory.
  // ✓ = human-verified (ground truth)
  // ~ = agent-inferred (lower confidence, treat with healthy skepticism)
  // (no marker) = user/tool/system source, high default confidence
  function trustMarker(m: any): string {
    if (m.verified_at) return ' ✓';   // human-confirmed
    if (m.source === 'agent' && (m.confidence ?? 1) < 0.8) return ' ~';  // inferred, low confidence
    return '';
  }

  const lines: string[] = [
    `🧠 YOUR MEMORIES (${memories.length} total)`,
    `Mind: ${mindName}`,
    `Trust: ${memories.filter(m => m.verified_at).length}/${memories.length} human-verified ✓`,
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
    '',
  ];

  for (const priority of priorityOrder) {
    const group = memories.filter(m => m.priority === priority);
    if (group.length === 0) continue;

    lines.push(`${priorityLabels[priority]}`);
    for (const m of group) {
      const tagStr = m.tags.length > 0 ? ` [${m.tags.join(', ')}]` : '';
      lines.push(`• ${m.content}${tagStr}${trustMarker(m)}`);
    }
    lines.push('');
  }

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('Legend: ✓ = human-verified ground truth · ~ = agent-inferred, low confidence');
  lines.push('💡 Remember: POST /memory to store new things (set source="user" for human-told facts, source="agent" for inferences). POST /memory/sync before session ends.');

  return lines.join('\n');
}

export function getGlobalStats() {
  const users = db.prepare('SELECT COUNT(*) as count FROM users').get() as any;
  const minds = db.prepare('SELECT COUNT(*) as count FROM minds').get() as any;
  const memories = db.prepare('SELECT COUNT(*) as count FROM memories').get() as any;
  return { users: users.count, minds: minds.count, memories: memories.count };
}

// === Chat operations ===
export function sendChatMessage(userId: string, content: string, role: string = 'human', replyToId?: number) {
  const now = Math.floor(Date.now() / 1000);
  const result = db.prepare(
    'INSERT INTO chat_messages (user_id, role, content, created_at, reply_to_id) VALUES (?, ?, ?, ?, ?)'
  ).run(userId, role, content, now, replyToId || null);
  return { id: result.lastInsertRowid, role, content, created_at: now, reply_to_id: replyToId || null };
}

export function pollChatMessages(userId: string, role: string, sinceId: number = 0) {
  // Get unread messages for the given role (e.g. agent polls for 'human' messages)
  const messages = db.prepare(
    `SELECT * FROM chat_messages WHERE user_id = ? AND role = ? AND id > ? AND read_at IS NULL ORDER BY created_at ASC`
  ).all(userId, role, sinceId) as any[];

  // Mark as read
  if (messages.length > 0) {
    const ids = messages.map(m => m.id);
    const placeholders = ids.map(() => '?').join(',');
    db.prepare(`UPDATE chat_messages SET read_at = ? WHERE id IN (${placeholders})`)
      .run(Math.floor(Date.now() / 1000), ...ids);
  }

  return messages;
}

export function getChatHistory(userId: string, limit: number = 100, sinceId: number = 0) {
  const messages = db.prepare(
    `SELECT m.*, q.content as quoted_content, q.role as quoted_role
     FROM chat_messages m
     LEFT JOIN chat_messages q ON m.reply_to_id = q.id
     WHERE m.user_id = ? AND m.id > ?
     ORDER BY m.created_at DESC LIMIT ?`
  ).all(userId, sinceId, limit) as any[];
  return messages.reverse(); // oldest first
}

export function searchChatMessages(userId: string, query: string, limit: number = 50) {
  // Escape LIKE wildcards (%) and underscore (_) to prevent pattern injection
  const safeQuery = query.replace(/%/g, '\\%').replace(/_/g, '\\_');
  const messages = db.prepare(
    `SELECT * FROM chat_messages WHERE user_id = ? AND content LIKE ? ESCAPE '\\' ORDER BY created_at DESC LIMIT ?`
  ).all(userId, `%${safeQuery}%`, limit) as any[];
  return messages.reverse();
}

export function getUnreadCount(userId: string, role: string) {
  const row = db.prepare(
    'SELECT COUNT(*) as count FROM chat_messages WHERE user_id = ? AND role = ? AND read_at IS NULL'
  ).get(userId, role) as any;
  return row.count;
}

// === Password management ===
export function changePassword(userId: string, oldPassword: string, newPassword: string): boolean {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as any;
  if (!user) return false;
  if (!bcrypt.compareSync(oldPassword, user.password_hash)) return false;
  const hash = bcrypt.hashSync(newPassword, 10);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, userId);
  return true;
}

export function createPasswordReset(email: string): string | null {
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase()) as any;
  if (!user) return null;
  const token = randomUUID() + randomUUID().replace(/-/g, '');
  const now = Math.floor(Date.now() / 1000);
  const expires = now + 3600; // 1 hour
  db.prepare('INSERT INTO password_resets (user_id, token, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(user.id, token, now, expires);
  return token;
}

export function verifyPasswordReset(token: string): { userId: string; email: string } | null {
  const row = db.prepare(`
    SELECT pr.user_id, u.email FROM password_resets pr
    JOIN users u ON pr.user_id = u.id
    WHERE pr.token = ? AND pr.used_at IS NULL AND pr.expires_at > ?
  `).get(token, Math.floor(Date.now() / 1000)) as any;
  if (!row) return null;
  return { userId: row.user_id, email: row.email };
}

export function usePasswordReset(token: string, newPassword: string): boolean {
  const reset = verifyPasswordReset(token);
  if (!reset) return false;
  const hash = bcrypt.hashSync(newPassword, 10);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, reset.userId);
  db.prepare('UPDATE password_resets SET used_at = ? WHERE token = ?').run(Math.floor(Date.now() / 1000), token);
  return true;
}

export function getUserById(userId: string) {
  const row = db.prepare('SELECT id, email, display_name, created_at FROM users WHERE id = ?').get(userId) as any;
  return row;
}

// === Admin: list all users ===
export function listAllUsers() {
  return db.prepare(`
    SELECT u.id, u.email, u.display_name, u.created_at, u.is_admin, u.disabled,
      (SELECT COUNT(*) FROM minds WHERE user_id = u.id) as mind_count,
      (SELECT COUNT(*) FROM memories m JOIN minds mi ON m.mind_id = mi.id WHERE mi.user_id = u.id) as memory_count
    FROM users u ORDER BY u.created_at ASC
  `).all() as any[];
}

// ============================================================================
// === Admin Panel functions (2026-06-25) ====================================
// ============================================================================
// These functions back the /admin/panel/* routes. They are intentionally
// separate from the regular user-facing functions to make the audit surface
// clear: every function here is a privileged operation that should only be
// reachable from behind requireAdmin().
// ============================================================================

/**
 * Returns true if the given user has is_admin = 1.
 * Returns false for unknown users (defensive — never grant admin by default).
 */
export function isAdmin(userId: string): boolean {
  const row = db.prepare('SELECT is_admin FROM users WHERE id = ?').get(userId) as { is_admin: number } | undefined;
  return !!row && row.is_admin === 1;
}

/**
 * Lightweight lookup used by the impersonation banner renderer. Returns the
 * user's email + display_name + admin/disabled flags, or null if the user
 * does not exist. Kept separate from getUserById() so the banner code can
 * tell "no such user" apart from "user exists but has no display name".
 */
export function getUserBannerInfo(userId: string): {
  email: string;
  display_name: string | null;
  is_admin: number;
  disabled: number;
} | null {
  const row = db.prepare(
    'SELECT email, display_name, is_admin, disabled FROM users WHERE id = ?'
  ).get(userId) as { email: string; display_name: string | null; is_admin: number; disabled: number } | undefined;
  return row ?? null;
}

/**
 * Lock or unlock a user account. A disabled user cannot pass the auth hook
 * in admin/routes.ts (it checks isUserDisabled() after verifyToken()).
 * Returns true if the row was updated, false if the user was not found.
 */
export function setUserDisabled(userId: string, disabled: boolean): boolean {
  const result = db.prepare('UPDATE users SET disabled = ? WHERE id = ?').run(disabled ? 1 : 0, userId);
  return result.changes > 0;
}

/**
 * Returns true if the user is currently locked out (disabled = 1).
 * Returns true for unknown users too — better safe than sorry: an unknown
 * user should never be allowed through auth.
 */
export function isUserDisabled(userId: string): boolean {
  const row = db.prepare('SELECT disabled FROM users WHERE id = ?').get(userId) as { disabled: number } | undefined;
  if (!row) return true; // unknown user → treat as disabled (deny by default)
  return row.disabled === 1;
}

/**
 * Permanently delete a user and all their data. Relies on the cascading
 * FK constraints declared in schema.sql (ON DELETE CASCADE on minds,
 * chat_messages, push_subscriptions, password_resets, agent_scripts,
 * computer_install_codes, computers, computer_commands). The minds →
 * memories cascade handles memory cleanup.
 *
 * Returns true if a row was deleted, false if the user was not found.
 *
 * Safety: this is irreversible. The admin UI must confirm before calling.
 */
export function deleteUserAdmin(userId: string): boolean {
  // Guard against accidental self-deletion is enforced at the route layer
  // (an admin should not be able to delete their own account from the panel).
  const result = db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  return result.changes > 0;
}

/**
 * Admin-only user creation. Bypasses the public registration flow so the
 * admin can pre-create accounts, choose the admin flag, and skip the
 * "first user is admin" rule. Returns the new user record.
 *
 * Throws if the email is already taken (UNIQUE constraint on users.email).
 */
export function createUserAdmin(email: string, password: string, displayName?: string, isAdminFlag: boolean = false) {
  const id = randomUUID();
  const hash = bcrypt.hashSync(password, 10);
  const now = Math.floor(Date.now() / 1000);
  db.prepare(
    'INSERT INTO users (id, email, password_hash, display_name, created_at, is_admin, disabled) VALUES (?, ?, ?, ?, ?, ?, 0)'
  ).run(id, email.toLowerCase(), hash, displayName || null, now, isAdminFlag ? 1 : 0);
  return { id, email: email.toLowerCase(), display_name: displayName || null, is_admin: isAdminFlag ? 1 : 0 };
}

/**
 * Export a mind and ALL its memories as a JSON-serialisable object.
 * Used by /admin/panel/minds/:id/export (download) and as the source format
 * for importMind() — so export → import is a lossless round-trip for memory
 * content, tags, priority, category, source, and confidence.
 *
 * Note: the mind_key is deliberately NOT exported. Import creates a fresh
 * mind with a new key, so a leaked export file cannot be used to access the
 * original mind.
 *
 * Returns null if the mind does not exist.
 */
export function exportMind(mindId: string): { mind: any; memories: any[] } | null {
  const mind = db.prepare(
    'SELECT id, user_id, name, description, created_at, last_access FROM minds WHERE id = ?'
  ).get(mindId) as any;
  if (!mind) return null;

  // Reuse listMemories() so we get the same tag-parsing + priority sort
  // that the rest of the codebase uses.
  const memories = listMemories(mindId, { limit: 100000 }).map(m => ({
    category: m.category,
    key: m.key,
    content: m.content,
    tags: m.tags,
    priority: m.priority,
    source: m.source,
    confidence: m.confidence,
    expires_at: m.expires_at,
    // Preserve verification status so imported memories keep their trust level.
    // We export the timestamps; importIntoMind() / importMind() will set them.
    verified_at: m.verified_at,
    verified_by: m.verified_by,
  }));

  return { mind, memories };
}

/**
 * Import a previously-exported mind into a fresh new mind owned by `userId`.
 * The new mind gets a brand-new UUID and mind_key (the exported key is never
 * reused). All memories are inserted via storeMemory() so they go through
 * the same validation + FTS index updates as regular stores.
 *
 * Returns the new mind record and the count of imported memories.
 */
export function importMind(userId: string, data: {
  name: string;
  description?: string;
  memories: any[];
}): { mind: any; imported: number } {
  // createMind() also creates a welcome memory. We keep it — the welcome
  // memory is meant to be the first thing an LLM reads, and it's harmless
  // if it sits alongside imported memories. (If the admin wants a clean
  // import without the welcome, they can delete it from the UI afterwards.)
  const mind = createMind(userId, data.name, data.description);
  let imported = 0;
  // Wrap in transaction for batch performance (N individual fsyncs → 1)
  const importFn = db.transaction(() => {
    for (const m of data.memories || []) {
      try {
        storeMemory(mind.id, {
          category: m.category,
          key: m.key || undefined,
          content: m.content,
          tags: Array.isArray(m.tags) ? m.tags : [],
          priority: m.priority,
          source: m.source,
          confidence: m.confidence,
          expires_at: m.expires_at ?? null,
        });
        imported++;
      } catch (e) {
        // Skip invalid memory entries rather than aborting the whole import.
        // The admin sees the `imported` count and can investigate any missing
        // entries by comparing with the source file.
        console.error(`[admin] importMind: skipped invalid memory entry:`, e);
      }
    }
  });
  importFn();
  return { mind, imported };
}

/**
 * Import memories into an EXISTING mind. Used by
 * /admin/panel/minds/:id/import (add to existing mind).
 *
 * Memories are upserted via storeMemory() so entries with the same `key`
 * update in place rather than creating duplicates.
 *
 * Returns counts of newly-stored and updated memories.
 */
export function importIntoMind(mindId: string, memories: any[]): { imported: number; updated: number } {
  let imported = 0;
  let updated = 0;
  // Wrap in transaction for batch performance (N individual fsyncs → 1)
  const importFn = db.transaction(() => {
    for (const m of memories || []) {
      try {
        const result = storeMemory(mindId, {
          category: m.category,
          key: m.key || undefined,
          content: m.content,
          tags: Array.isArray(m.tags) ? m.tags : [],
          priority: m.priority,
          source: m.source,
          confidence: m.confidence,
          expires_at: m.expires_at ?? null,
        });
        if (result.updated) updated++;
        else imported++;
      } catch (e) {
        console.error(`[admin] importIntoMind: skipped invalid memory entry:`, e);
      }
    }
  });
  importFn();
  return { imported, updated };
}

/**
 * List all minds belonging to a specific user, with per-mind memory counts.
 * Used by the admin panel's user-detail and "all minds" views.
 */
export function listMindsForUser(userId: string): any[] {
  return db.prepare(`
    SELECT m.id, m.user_id, m.name, m.description, m.mind_key, m.created_at, m.last_access,
      (SELECT COUNT(*) FROM memories WHERE mind_id = m.id) as memory_count
    FROM minds m
    WHERE m.user_id = ?
    ORDER BY m.created_at DESC
  `).all(userId) as any[];
}

/**
 * Get full details for a mind: the mind row, all its memories (parsed), and
 * aggregate stats. Used by /admin/panel/minds/:id (mind detail view).
 * Returns null if the mind does not exist.
 */
export function getMindDetails(mindId: string): { mind: any; memories: any[]; stats: any } | null {
  const mind = db.prepare(
    'SELECT id, user_id, name, description, mind_key, created_at, last_access FROM minds WHERE id = ?'
  ).get(mindId) as any;
  if (!mind) return null;
  const memories = listMemories(mindId, { limit: 100000 });
  const stats = getStats(mindId);
  return { mind, memories, stats };
}

export const CATEGORIES = VALID_CATEGORIES;
export const PRIORITIES = VALID_PRIORITIES;
export const SOURCES = VALID_SOURCES;

/** Safety limit for /mind/export to prevent unbounded memory allocation. */
export const MAX_EXPORT_LIMIT = 100_000;

// === Screen Remote Agent: install codes ===
const INSTALL_CODE_LIFETIME = 24 * 3600; // 24 hours

function generateInstallCode(): string {
  // 12-char base32 (no ambiguous chars: 0/O, 1/I/L)
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code = '';
  const bytes = randomBytes(12);
  for (let i = 0; i < 12; i++) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return code;
}

export function createInstallCode(userId: string): { code: string; expires_at: number } {
  // Invalidate all unused codes for this user (only one valid at a time)
  db.prepare('UPDATE computer_install_codes SET expires_at = ? WHERE user_id = ? AND used_at IS NULL')
    .run(Math.floor(Date.now() / 1000), userId);

  const code = generateInstallCode();
  const now = Math.floor(Date.now() / 1000);
  const expires = now + INSTALL_CODE_LIFETIME;
  db.prepare('INSERT INTO computer_install_codes (user_id, code, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(userId, code, now, expires);
  return { code, expires_at: expires };
}

export function redeemInstallCode(code: string, computerInfo: {
  name: string;
  platform: string;
  platform_release: string;
  python: string;
}): { computer_id: string; computer_token: string; name: string } | null {
  const row = db.prepare(`
    SELECT * FROM computer_install_codes
    WHERE code = ? AND used_at IS NULL AND expires_at > ?
  `).get(code, Math.floor(Date.now() / 1000)) as any;
  if (!row) return null;

  const computerId = randomUUID();
  const computerToken = randomUUID() + randomUUID().replace(/-/g, '');
  const now = Math.floor(Date.now() / 1000);

  // Create the computer record
  db.prepare(`
    INSERT INTO computers (id, user_id, name, platform, platform_release, python_version, computer_token, created_at, last_seen)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(computerId, row.user_id, computerInfo.name, computerInfo.platform,
        computerInfo.platform_release, computerInfo.python, computerToken, now, now);

  // Mark code as used
  db.prepare('UPDATE computer_install_codes SET used_at = ?, computer_id = ? WHERE id = ?')
    .run(now, computerId, row.id);

  return { computer_id: computerId, computer_token: computerToken, name: computerInfo.name };
}

// === Screen Remote Agent: computers ===
export function getComputerByToken(token: string): any | null {
  const computer = db.prepare('SELECT * FROM computers WHERE computer_token = ? AND disabled = 0').get(token) as any;
  if (!computer) return null;
  // Update last_seen
  const now = Math.floor(Date.now() / 1000);
  db.prepare('UPDATE computers SET last_seen = ?, online = 1 WHERE id = ?').run(now, computer.id);
  return computer;
}

export function listComputers(userId: string) {
  const now = Math.floor(Date.now() / 1000);
  // Mark as offline if last_seen > 90s ago
  db.prepare('UPDATE computers SET online = 0 WHERE user_id = ? AND last_seen < ?')
    .run(userId, now - 90);

  return db.prepare(`
    SELECT id, name, platform, platform_release, python_version, created_at, last_seen, online, disabled
    FROM computers WHERE user_id = ?
    ORDER BY created_at DESC
  `).all(userId) as any[];
}

export function getComputer(userId: string, computerId: string) {
  return db.prepare('SELECT * FROM computers WHERE id = ? AND user_id = ?').get(computerId, userId) as any;
}

export function deleteComputer(userId: string, computerId: string): boolean {
  const result = db.prepare('DELETE FROM computers WHERE id = ? AND user_id = ?').run(computerId, userId);
  return result.changes > 0;
}

export function disableComputer(userId: string, computerId: string): boolean {
  const result = db.prepare('UPDATE computers SET disabled = 1 WHERE id = ? AND user_id = ?').run(computerId, userId);
  return result.changes > 0;
}

// === Screen Remote Agent: commands ===
const VALID_COMMAND_TYPES = new Set(['screenshot', 'click', 'move', 'type', 'key', 'scroll', 'drag', 'cdp_eval', 'cdp_click', 'cdp_type', 'cdp_screenshot', 'cdp_get_text']);

export function createCommand(userId: string, computerId: string, type: string, payload: any): any {
  if (!VALID_COMMAND_TYPES.has(type)) {
    throw new Error(`Invalid command type. Must be one of: ${Array.from(VALID_COMMAND_TYPES).join(', ')}`);
  }
  // Verify computer belongs to user
  const computer = getComputer(userId, computerId);
  if (!computer) throw new Error('Computer not found');

  const id = randomUUID();
  const now = Math.floor(Date.now() / 1000);
  db.prepare(`
    INSERT INTO computer_commands (id, computer_id, user_id, type, payload, status, created_at)
    VALUES (?, ?, ?, ?, ?, 'pending', ?)
  `).run(id, computerId, userId, type, JSON.stringify(payload), now);

  return { id, computer_id: computerId, type, payload, status: 'pending', created_at: now };
}

// DEPRECATED: Synchronous pollCommands — uses Atomics.wait which blocks the
// ENTIRE Node.js event loop for up to 60 seconds. This is catastrophic for
// a server process. Use pollCommandsAsync() instead.
// Removed to prevent accidental use from a request handler (was dead code).
// Kept as comment for historical reference.

// Async version of pollCommands — uses setTimeout-based sleep so the Fastify
// event loop is NOT blocked during long-polls. Other requests can be served
// in parallel.
export async function pollCommandsAsync(computerId: string, waitSeconds: number = 5): Promise<any[]> {
  const deadline = Date.now() + waitSeconds * 1000;
  while (Date.now() < deadline) {
    const pending = db.prepare(`
      SELECT * FROM computer_commands
      WHERE computer_id = ? AND status = 'pending'
      ORDER BY created_at ASC
    `).all(computerId) as any[];

    if (pending.length > 0) {
      // Mark as running + set dispatched_at
      const now = Math.floor(Date.now() / 1000);
      const ids = pending.map(c => c.id);
      const placeholders = ids.map(() => '?').join(',');
      db.prepare(`UPDATE computer_commands SET status = 'running', dispatched_at = ? WHERE id IN (${placeholders})`)
        .run(now, ...ids);
      // Parse payload for each
      return pending.map(c => ({ ...c, payload: JSON.parse(c.payload || '{}') }));
    }
    // Sleep 1s non-blocking
    const sleepMs = Math.min(1000, deadline - Date.now());
    if (sleepMs > 0) {
      await new Promise(resolve => setTimeout(resolve, sleepMs));
    }
  }
  return [];
}

export function postCommandResult(computerId: string, commandId: string, result: any): boolean {
  const now = Math.floor(Date.now() / 1000);
  const status = result.ok ? 'done' : 'error';
  const resultJson = JSON.stringify(result);
  const r = db.prepare(`
    UPDATE computer_commands
    SET status = ?, result = ?, completed_at = ?
    WHERE id = ? AND computer_id = ? AND status = 'running'
  `).run(status, resultJson, now, commandId, computerId);
  return r.changes > 0;
}

export function listCommands(userId: string, computerId: string, limit: number = 50): any[] {
  const rows = db.prepare(`
    SELECT * FROM computer_commands
    WHERE user_id = ? AND computer_id = ?
    ORDER BY created_at DESC LIMIT ?
  `).all(userId, computerId, limit) as any[];
  return rows.map(r => ({
    ...r,
    payload: JSON.parse(r.payload || '{}'),
    result: r.result ? JSON.parse(r.result) : null,
  }));
}

export function getCommand(userId: string, commandId: string): any | null {
  const row = db.prepare('SELECT * FROM computer_commands WHERE id = ? AND user_id = ?').get(commandId, userId) as any;
  if (!row) return null;
  return {
    ...row,
    payload: JSON.parse(row.payload || '{}'),
    result: row.result ? JSON.parse(row.result) : null,
  };
}

export { VALID_COMMAND_TYPES };

// === Embedding operations (Phase 2 Semantic Search) ===

/** Store or update the embedding for a memory. */
export function storeEmbedding(memoryId: string, embedding: Float32Array, model: string = 'nomic-embed-text'): void {
  const buf = Buffer.from(embedding.buffer, embedding.byteOffset, embedding.byteLength);
  const now = Math.floor(Date.now() / 1000);
  db.prepare(`
    INSERT INTO memory_embeddings (memory_id, embedding, model, dims, created_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(memory_id) DO UPDATE SET embedding = excluded.embedding, model = excluded.model, dims = excluded.dims, created_at = excluded.created_at
  `).run(memoryId, buf, model, embedding.length, now);
}

/** Get the embedding for a memory, or null if not embedded. */
export function getEmbedding(memoryId: string): Float32Array | null {
  const row = db.prepare('SELECT embedding FROM memory_embeddings WHERE memory_id = ?').get(memoryId) as any;
  if (!row) return null;
  return new Float32Array(row.embedding.buffer, row.embedding.byteOffset, row.embedding.byteLength / 4);
}

/** Delete the embedding for a memory (called on memory deletion via CASCADE). */
export function deleteEmbedding(memoryId: string): void {
  db.prepare('DELETE FROM memory_embeddings WHERE memory_id = ?').run(memoryId);
}

/** Check if a memory has an embedding. */
export function hasEmbedding(memoryId: string): boolean {
  const row = db.prepare('SELECT 1 FROM memory_embeddings WHERE memory_id = ?').get(memoryId) as any;
  return !!row;
}

/** Count how many memories in a mind have embeddings. */
export function countEmbeddings(mindId: string): number {
  const row = db.prepare(`
    SELECT COUNT(*) as count FROM memory_embeddings me
    JOIN memories m ON me.memory_id = m.id
    WHERE m.mind_id = ?
  `).get(mindId) as any;
  return row.count;
}

/**
 * Semantic search: find memories similar to a query embedding.
 * Loads all embeddings for the mind and computes cosine similarity.
 * Returns memories sorted by similarity (highest first).
 *
 * Note: This is a linear scan (O(n) per query). For <10k memories this is
 * fast enough (<50ms). For larger datasets, consider sqlite-vec or a
 * dedicated vector DB. The current approach is simple, dependency-free,
 * and works with stock better-sqlite3.
 */
export function semanticSearch(
  mindId: string,
  queryEmbedding: Float32Array,
  limit: number = 20,
  minSimilarity: number = 0.3,
): Array<{ memory: any; similarity: number }> {
  // Join memories with their embeddings
  // Safety LIMIT: prevent loading unbounded embedding data into memory.
  // At 768×4=3KB per embedding, 50k rows ≈ 150MB. The JS-side similarity
  // computation and sort already caps output at `limit`, but we need to
  // bound the input set to avoid OOM on large minds.
  const MAX_EMBEDDING_SCAN = 50000;
  const rows = db.prepare(`
    SELECT m.*, me.embedding FROM memories m
    JOIN memory_embeddings me ON m.id = me.memory_id
    WHERE m.mind_id = ?
    LIMIT ?
  `).all(mindId, MAX_EMBEDDING_SCAN) as any[];

  const results: Array<{ memory: any; similarity: number }> = [];

  for (const row of rows) {
    const embedding = new Float32Array(row.embedding.buffer, row.embedding.byteOffset, row.embedding.byteLength / 4);
    const similarity = cosineSimilarity(queryEmbedding, embedding);
    if (similarity >= minSimilarity) {
      const { embedding: _emb, ...memory } = row;
      results.push({
        memory: { ...memory, tags: JSON.parse(memory.tags || '[]') },
        similarity,
      });
    }
  }

  // Sort by similarity descending, take top N
  results.sort((a, b) => b.similarity - a.similarity);
  return results.slice(0, limit);
}

// Cosine similarity helper (duplicated from lib/embeddings.ts to avoid circular import)
function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) return 0;
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export { db };
export default db;
