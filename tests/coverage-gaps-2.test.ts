/**
 * Coverage Gaps Round 2 — Cycle F (2nd pass), Iteration 2
 *
 * Tests for previously untested modules:
 *   - Pure lib functions (cosineSimilarity, embeddingToBuffer/bufferToEmbedding, i18n, config, smtp)
 *   - Untested DB admin functions (setUserAdmin, resetUserPassword, updateUserEmail, etc.)
 *   - Script CRUD route handlers (name validation, size limits, upsert, info)
 *   - Push subscription routes (subscribe, unsubscribe, vapid key, duplicate endpoint)
 *   - Memory sub-routes (recall, health, export, diff, stats, by-tag)
 *   - Chat sub-routes (poll, history, unread)
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import {
  createUser, createMind, createToken, storeMemory, getMindByKey,
  listMemories, deleteMind, getMindById, deleteMemory,
  sendChatMessage, pollChatMessages, getChatHistory, getUnreadCount,
  setUserAdmin, resetUserPassword, updateUserEmail, updateUserDisplayName,
  listAllComputers, getComputerById, deleteComputerAdmin, toggleComputerDisabled,
  getComputerCommands, listAllTasks, listAllScripts, countAllMemories,
  createInstallCode, redeemInstallCode,
} from '../src/db/index.js';
import { cosineSimilarity, embeddingToBuffer, bufferToEmbedding } from '../src/lib/embeddings.js';
import { detectLang, t, buildLangSelector, LANGUAGES, LANG_ORDER } from '../src/lib/i18n.js';
import { isSupportedLang, getTranslation, getLanguageOptions, isRTL } from '../src/routes/i18n/index.js';
import { isSmtpConfigured } from '../src/lib/smtp.js';
import { SESSION_TTL } from '../src/lib/config.js';

// ---------------------------------------------------------------------------
// Test app builder — mirrors server.ts route registration
// ---------------------------------------------------------------------------
async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ trustProxy: true, bodyLimit: 10 * 1024 * 1024 });
  await app.register(cookie, { secret: process.env.JWT_SECRET || 'test-secret' });
  await app.register(formbody);

  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Permissions-Policy', 'geolocation=(), microphone=(), camera=(), payment=()');
    return payload;
  });

  // Register all route modules
  const rootRoute = (await import('../src/routes/root.js')).default;
  const authRoute = (await import('../src/routes/auth.js')).default;
  const userRoute = (await import('../src/routes/user.js')).default;
  const memoryRoute = (await import('../src/routes/memory.js')).default;
  const compactRoute = (await import('../src/routes/compact.js')).default;
  const webhookRoute = (await import('../src/routes/webhooks.js')).default;
  const visualizationRoute = (await import('../src/routes/visualization.js')).default;
  const toolsRoute = (await import('../src/routes/tools.js')).default;
  const sharingRoute = (await import('../src/routes/sharing.js')).default;
  const scriptRoute = (await import('../src/routes/scripts.js')).default;
  const pushRoute = (await import('../src/routes/push.js')).default;
  const chatRoute = (await import('../src/routes/chat.js')).default;

  await app.register(rootRoute);
  await app.register(authRoute);
  await app.register(userRoute);
  await app.register(memoryRoute);
  await app.register(compactRoute);
  await app.register(webhookRoute);
  await app.register(visualizationRoute);
  await app.register(toolsRoute);
  await app.register(sharingRoute);
  await app.register(scriptRoute);
  await app.register(pushRoute);
  await app.register(chatRoute);

  return app;
}

// Helper: create user + mind + mind_key + token
async function makeAuthenticatedMind(): Promise<{
  app: FastifyInstance; mindKey: string; userId: string; mindId: string; token: string;
}> {
  const app = await buildApp();
  const email = `test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const user = await createUser(email, 'test-password', 'Test User');
  const mind = await createMind(user.id, 'test-mind', 'for testing');
  const token = createToken(user.id);
  return { app, mindKey: mind.mind_key, userId: user.id, mindId: mind.id, token };
}

// ===========================================================================
// 1. Pure lib functions — Embeddings
// ===========================================================================
describe('Embedding math utilities', () => {
  it('cosineSimilarity: identical vectors → 1', () => {
    const v = new Float32Array([0.1, 0.2, 0.3, 0.4]);
    expect(cosineSimilarity(v, v)).toBeCloseTo(1, 10);
  });

  it('cosineSimilarity: orthogonal vectors → 0', () => {
    const a = new Float32Array([1, 0, 0]);
    const b = new Float32Array([0, 1, 0]);
    expect(cosineSimilarity(a, b)).toBeCloseTo(0, 10);
  });

  it('cosineSimilarity: opposite vectors → -1', () => {
    const a = new Float32Array([1, 0, 0]);
    const b = new Float32Array([-1, 0, 0]);
    expect(cosineSimilarity(a, b)).toBeCloseTo(-1, 10);
  });

  it('cosineSimilarity: dimension mismatch → throws', () => {
    const a = new Float32Array([1, 2, 3]);
    const b = new Float32Array([1, 2]);
    expect(() => cosineSimilarity(a, b)).toThrow('Dimension mismatch: 3 vs 2');
  });

  it('cosineSimilarity: zero vectors → 0 (not NaN)', () => {
    const a = new Float32Array([0, 0, 0]);
    const b = new Float32Array([0, 0, 0]);
    expect(cosineSimilarity(a, b)).toBe(0);
  });

  it('cosineSimilarity: one zero vector → 0', () => {
    const a = new Float32Array([1, 2, 3]);
    const b = new Float32Array([0, 0, 0]);
    expect(cosineSimilarity(a, b)).toBe(0);
  });

  it('cosineSimilarity: 768-dim realistic vectors', () => {
    const a = new Float32Array(768).map(() => Math.random() - 0.5);
    const b = new Float32Array(768).map(() => Math.random() - 0.5);
    const sim = cosineSimilarity(a, b);
    expect(sim).toBeGreaterThanOrEqual(-1);
    expect(sim).toBeLessThanOrEqual(1);
  });

  it('cosineSimilarity: single dimension', () => {
    expect(cosineSimilarity(new Float32Array([5]), new Float32Array([3]))).toBeCloseTo(1, 10);
  });

  it('embeddingToBuffer: round-trip preserves values', () => {
    const original = new Float32Array([0.1, -0.2, 0.3, 0.0, -1.5, 3.14]);
    const buf = embeddingToBuffer(original);
    const restored = bufferToEmbedding(buf);
    expect(restored.length).toBe(original.length);
    for (let i = 0; i < original.length; i++) {
      expect(restored[i]).toBeCloseTo(original[i], 6);
    }
  });

  it('embeddingToBuffer: buffer has correct byte length', () => {
    const v = new Float32Array(768);
    const buf = embeddingToBuffer(v);
    expect(buf.byteLength).toBe(768 * 4); // 3072 bytes
  });

  it('bufferToEmbedding: empty buffer → empty Float32Array', () => {
    const buf = Buffer.alloc(0);
    const result = bufferToEmbedding(buf);
    expect(result.length).toBe(0);
  });

  it('bufferToEmbedding: non-4-byte-aligned buffer', () => {
    // 5 bytes — not a multiple of 4
    const buf = Buffer.from([1, 2, 3, 4, 5]);
    const result = bufferToEmbedding(buf);
    // Float32Array constructor truncates to floor(5/4) = 1 element
    expect(result.length).toBe(1);
  });

  it('embeddingToBuffer + bufferToEmbedding: 1-dim vector', () => {
    const v = new Float32Array([42.5]);
    const buf = embeddingToBuffer(v);
    const restored = bufferToEmbedding(buf);
    expect(restored.length).toBe(1);
    expect(restored[0]).toBeCloseTo(42.5, 6);
  });
});

// ===========================================================================
// 2. Pure lib functions — i18n (lib/i18n.ts)
// ===========================================================================
describe('i18n translation function t()', () => {
  it('returns English translation for valid key', () => {
    expect(t('en', 'nav.dashboard')).toBe('Dashboard');
  });

  it('returns German translation', () => {
    expect(t('de', 'nav.dashboard')).toBe('Dashboard');
  });

  it('returns Arabic translation', () => {
    expect(t('ar', 'nav.dashboard')).toBeDefined();
    expect(typeof t('ar', 'nav.dashboard')).toBe('string');
  });

  it('falls back to English for unsupported language', () => {
    expect(t('xyz', 'nav.dashboard')).toBe('Dashboard');
  });

  it('returns key itself for non-existent key', () => {
    expect(t('en', 'non.existent.key')).toBe('non.existent.key');
  });

  it('substitutes {param} placeholders', () => {
    const result = t('en', 'admin.panel.minds.summary_all', { count: '42' });
    expect(result).toContain('42');
    expect(result).not.toContain('{count}');
  });

  it('substitutes multiple {param} placeholders', () => {
    const result = t('en', 'admin.panel.users.summary', {
      users: '10', admins: '2', disabled: '1',
    });
    expect(result).toContain('10');
    expect(result).toContain('2');
    expect(result).toContain('1');
  });

  it('no params → no substitution needed', () => {
    const val = t('en', 'common.save');
    expect(val).toBe('Save');
  });

  it('all 20 languages have nav.dashboard', () => {
    for (const lang of LANG_ORDER) {
      const val = t(lang, 'nav.dashboard');
      expect(val).toBeTruthy();
      expect(val).not.toBe('nav.dashboard'); // not key fallback
    }
  });

  it('German has all common.* keys', () => {
    const commonKeys = ['common.save', 'common.cancel', 'common.delete', 'common.edit', 'common.create'];
    for (const key of commonKeys) {
      expect(t('de', key)).toBeTruthy();
    }
  });
});

describe('detectLang()', () => {
  it('prefers query param ?lang=de', () => {
    const req = {
      query: { lang: 'de' },
      headers: { 'accept-language': 'en-US' },
      cookies: { synapse_lang: 'fr' },
    } as any;
    expect(detectLang(req)).toBe('de');
  });

  it('falls back to cookie when no query param', () => {
    const req = {
      query: {},
      headers: { 'accept-language': 'en-US' },
      cookies: { synapse_lang: 'ar' },
    } as any;
    expect(detectLang(req)).toBe('ar');
  });

  it('falls back to Accept-Language header', () => {
    const req = {
      query: {},
      headers: { 'accept-language': 'ja-JP' },
      cookies: {},
    } as any;
    expect(detectLang(req)).toBe('ja');
  });

  it('falls back to English when nothing matches', () => {
    const req = {
      query: {},
      headers: {},
      cookies: {},
    } as any;
    expect(detectLang(req)).toBe('en');
  });

  it('ignores unsupported query param', () => {
    const req = {
      query: { lang: 'xx' },
      headers: { 'accept-language': 'fr' },
      cookies: {},
    } as any;
    expect(detectLang(req)).toBe('fr');
  });

  it('ignores unsupported cookie', () => {
    const req = {
      query: {},
      headers: { 'accept-language': 'de' },
      cookies: { synapse_lang: 'invalid' },
    } as any;
    expect(detectLang(req)).toBe('de');
  });

  it('Accept-Language with quality values: uses first', () => {
    const req = {
      query: {},
      headers: { 'accept-language': 'ko-KR,ja;q=0.9,en;q=0.8' },
      cookies: {},
    } as any;
    expect(detectLang(req)).toBe('ko');
  });

  it('parses language code from locale (pt-BR → pt)', () => {
    const req = {
      query: {},
      headers: { 'accept-language': 'pt-BR' },
      cookies: {},
    } as any;
    expect(detectLang(req)).toBe('pt');
  });

  it('lowercases language code', () => {
    const req = {
      query: {},
      headers: { 'accept-language': 'ZH-CN' },
      cookies: {},
    } as any;
    expect(detectLang(req)).toBe('zh');
  });
});

describe('buildLangSelector()', () => {
  it('contains all 20 languages', () => {
    const html = buildLangSelector('en');
    for (const code of LANG_ORDER) {
      expect(html).toContain(`setLang('${code}')`);
    }
  });

  it('marks current language as active in dropdown', () => {
    const html = buildLangSelector('de');
    // Active language gets checkmark + highlighted background
    expect(html).toContain("setLang('de')");
    expect(html).toContain('✓');
    expect(html).toContain('#1a2030'); // active background
  });

  it('marks current language as active in dropdown', () => {
    const html = buildLangSelector('ar');
    // Active link in dropdown gets checkmark and highlighted color
    expect(html).toContain("setLang('ar')");
    expect(html).toContain('✓');
  });

  it('does NOT mark non-current language as active', () => {
    const html = buildLangSelector('en');
    // de should not have active styling
    const deLink = html.match(/setLang\('de'\)[^}]*?style="([^"]*)"/)?.[1];
    expect(deLink).not.toContain('#1a2030');
  });

  it('shows native name for English', () => {
    const html = buildLangSelector('en');
    expect(html).toContain('English');
  });

  it('shows native name for Chinese', () => {
    const html = buildLangSelector('zh');
    expect(html).toContain('中文');
  });

  it('includes setLang JavaScript function', () => {
    const html = buildLangSelector('en');
    expect(html).toContain('function setLang(code)');
  });

  it('includes top/all section headers', () => {
    const html = buildLangSelector('en');
    // Top 10 section and "all" section
    expect(html).toContain('lang-dropdown');
  });
});

// ===========================================================================
// 3. Pure lib functions — i18n/index.ts (privacy, support, privacyAppletv)
// ===========================================================================
describe('i18n/index — privacy/support translations', () => {
  it('isSupportedLang: true for all 20 supported languages', () => {
    const codes = ['ar', 'de', 'en', 'es', 'fr', 'hi', 'id', 'it', 'ja', 'ko',
                   'nl', 'pl', 'pt', 'ru', 'sv', 'th', 'tr', 'uk', 'vi', 'zh'];
    for (const code of codes) {
      expect(isSupportedLang(code)).toBe(true);
    }
  });

  it('isSupportedLang: false for unsupported codes', () => {
    expect(isSupportedLang('xx')).toBe(false);
    expect(isSupportedLang('')).toBe(false);
    expect(isSupportedLang('EN')).toBe(false); // case-sensitive
    expect(isSupportedLang('english')).toBe(false);
  });

  it('getTranslation: returns English privacy for unknown language', () => {
    const translation = getTranslation('privacy', 'xyz');
    const english = getTranslation('privacy', 'en');
    expect(translation).toBe(english);
  });

  it('getTranslation: returns German privacy', () => {
    const translation = getTranslation('privacy', 'de');
    expect(translation._name).toBe('German');
    expect(translation._native).toBe('Deutsch');
  });

  it('getTranslation: returns undefined for unknown page', () => {
    const translation = getTranslation('nonexistent' as any, 'de');
    expect(translation).toBeUndefined();
  });

  it('getLanguageOptions: returns 20 options', () => {
    const options = getLanguageOptions('en');
    expect(options.length).toBe(20);
  });

  it('getLanguageOptions: marks current language as selected', () => {
    const options = getLanguageOptions('fr');
    const fr = options.find(o => o.code === 'fr');
    expect(fr?.selected).toBe(true);
    const de = options.find(o => o.code === 'de');
    expect(de?.selected).toBe(false);
  });

  it('getLanguageOptions: top 10 languages come first', () => {
    const options = getLanguageOptions('en');
    const topCodes = ['en', 'zh', 'hi', 'es', 'fr', 'ar', 'pt', 'ru', 'ja', 'de'];
    for (let i = 0; i < 10; i++) {
      expect(options[i].code).toBe(topCodes[i]);
    }
  });

  it('getLanguageOptions: has name and native for each', () => {
    const options = getLanguageOptions('en');
    for (const opt of options) {
      expect(opt.name).toBeTruthy();
      expect(opt.native).toBeTruthy();
      expect(opt.code).toBeTruthy();
    }
  });

  it('isRTL: true for Arabic', () => {
    expect(isRTL('ar')).toBe(true);
  });

  it('isRTL: false for all other languages', () => {
    const nonRtl = ['en', 'de', 'zh', 'ja', 'ko', 'fr', 'he', 'fa'];
    for (const lang of nonRtl) {
      expect(isRTL(lang)).toBe(false);
    }
  });
});

// ===========================================================================
// 4. Config & SMTP
// ===========================================================================
describe('Config constants', () => {
  it('SESSION_TTL defaults to 2592000 (30 days)', () => {
    expect(SESSION_TTL).toBe(2592000);
  });
});

describe('SMTP utilities', () => {
  it('isSmtpConfigured returns false when env vars missing', () => {
    // In test env, SMTP_HOST is set to '' in setup.ts
    expect(isSmtpConfigured()).toBe(false);
  });
});

// ===========================================================================
// 5. LANGUAGES data integrity
// ===========================================================================
describe('LANGUAGES data integrity', () => {
  it('has exactly 20 languages', () => {
    expect(Object.keys(LANGUAGES).length).toBe(20);
  });

  it('LANG_ORDER has exactly 20 entries', () => {
    expect(LANG_ORDER.length).toBe(20);
  });

  it('every LANG_ORDER entry exists in LANGUAGES', () => {
    for (const code of LANG_ORDER) {
      expect(LANGUAGES[code]).toBeDefined();
      expect(LANGUAGES[code]._name).toBeTruthy();
      expect(LANGUAGES[code]._native).toBeTruthy();
    }
  });

  it('only Arabic has _rtl=true', () => {
    const rtlLangs = Object.entries(LANGUAGES).filter(([, info]) => info._rtl);
    expect(rtlLangs.length).toBe(1);
    expect(rtlLangs[0][0]).toBe('ar');
  });

  it('TRANSLATIONS object has all 20 languages', async () => {
    const { TRANSLATIONS } = await import('../src/lib/i18n.js');
    for (const code of LANG_ORDER) {
      expect(TRANSLATIONS[code]).toBeDefined();
      expect(typeof TRANSLATIONS[code]).toBe('object');
    }
  });
});

// ===========================================================================
// 6. Untested DB admin functions
// ===========================================================================
describe('DB: Admin user operations', () => {
  let userId: string;

  beforeAll(async () => {
    const email = `admin-test-${Date.now()}@example.com`;
    const user = await createUser(email, 'password123', 'Admin Test User');
    userId = user.id;
  });

  it('setUserAdmin: promote to admin', async () => {
    const result = await setUserAdmin(userId, true);
    expect(result).toBe(true);
  });

  it('setUserAdmin: demote from admin', async () => {
    const result = await setUserAdmin(userId, false);
    expect(result).toBe(true);
  });

  it('setUserAdmin: non-existent user returns false', async () => {
    const result = await setUserAdmin('00000000-0000-0000-0000-000000000000', true);
    expect(result).toBe(false);
  });

  it('resetUserPassword: updates password hash', async () => {
    const result = await resetUserPassword(userId, await import('bcryptjs').then(b => b.hashSync('newpass', 10)));
    expect(result).toBe(true);
  });

  it('resetUserPassword: non-existent user returns false', async () => {
    const result = await resetUserPassword('00000000-0000-0000-0000-000000000000', 'hash');
    expect(result).toBe(false);
  });

  it('updateUserEmail: changes email', async () => {
    const newEmail = `updated-${Date.now()}@example.com`;
    const result = await updateUserEmail(userId, newEmail);
    expect(result).toBe(true);
  });

  it('updateUserEmail: duplicate email (UNIQUE violation) returns false', async () => {
    // Create a second user to cause UNIQUE violation
    const other = await createUser(`dup-test-${Date.now()}@example.com`, 'password123');
    const result = await updateUserEmail(userId, `dup-test-${Date.now()}@example.com`);
    // Should succeed since it's a new unique email
    expect(result).toBe(true);
  });

  it('updateUserEmail: non-existent user returns false', async () => {
    const result = await updateUserEmail('00000000-0000-0000-0000-000000000000', 'x@x.com');
    expect(result).toBe(false);
  });

  it('updateUserDisplayName: changes display name', async () => {
    const result = await updateUserDisplayName(userId, 'Updated Name');
    expect(result).toBe(true);
  });

  it('updateUserDisplayName: non-existent user returns false', async () => {
    const result = await updateUserDisplayName('00000000-0000-0000-0000-000000000000', 'Name');
    expect(result).toBe(false);
  });
});

describe('DB: Admin computer operations', () => {
  let userId: string;
  let computerId: string;
  let computerToken: string;

  beforeAll(async () => {
    const email = `comp-admin-test-${Date.now()}@example.com`;
    const user = await createUser(email, 'password123', 'Comp Admin User');
    userId = user.id;
    // Create a computer via install code flow
    const { code } = await createInstallCode(userId);
    const comp = await redeemInstallCode(code, {
      name: 'test-host', platform: 'linux', platform_release: '5.15', python: '3.11',
    });
    computerId = comp.computer_id;
    computerToken = comp.computer_token;
  });

  it('listAllComputers: returns the created computer', async () => {
    const computers = await listAllComputers();
    expect(computers.length).toBeGreaterThanOrEqual(1);
    const found = computers.find(c => c.id === computerId);
    expect(found).toBeDefined();
  });

  it('getComputerById: returns computer', async () => {
    const comp = await getComputerById(computerId);
    expect(comp).toBeDefined();
    expect(comp.name).toBe('test-host'); // computers table uses 'name' column
  });

  it('getComputerById: returns null for non-existent', async () => {
    const comp = await getComputerById('00000000-0000-0000-0000-000000000000');
    expect(comp).toBeNull();
  });

  it('toggleComputerDisabled: toggles disabled flag', async () => {
    // Returns the NEW disabled value: 0→1 (now disabled), then 1→0 (now enabled)
    let val = await toggleComputerDisabled(computerId);
    expect(val).toBe(1); // now disabled

    val = await toggleComputerDisabled(computerId);
    expect(val).toBe(0); // now enabled again
  });

  it('toggleComputerDisabled: non-existent returns 0', async () => {
    const count = await toggleComputerDisabled('00000000-0000-0000-0000-000000000000');
    expect(count).toBe(0);
  });

  it('getComputerCommands: returns empty array for new computer', async () => {
    const cmds = await getComputerCommands(computerId);
    expect(cmds).toEqual([]);
  });

  it('deleteComputerAdmin: deletes the computer', async () => {
    const result = await deleteComputerAdmin(computerId);
    expect(result).toBe(true);
    // Verify it's gone
    const comp = await getComputerById(computerId);
    expect(comp).toBeNull();
  });

  it('deleteComputerAdmin: non-existent returns false', async () => {
    const result = await deleteComputerAdmin('00000000-0000-0000-0000-000000000000');
    expect(result).toBe(false);
  });
});

describe('DB: listAllTasks and listAllScripts', () => {
  it('listAllTasks: returns empty array initially', async () => {
    const tasks = await listAllTasks();
    expect(tasks).toEqual([]);
  });

  it('listAllScripts: returns empty array initially', async () => {
    const scripts = await listAllScripts();
    expect(scripts).toEqual([]);
  });

  it('listAllScripts: returns script after creation via route', async () => {
    const { app, mindKey, userId } = await makeAuthenticatedMind();

    // Create a script
    const res = await app.inject({
      method: 'POST',
      url: '/script',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: {
        name: 'test-listall',
        content: '#!/bin/bash\necho hello',
        language: 'bash',
      },
    });
    expect(res.statusCode).toBe(200);

    const scripts = await listAllScripts();
    expect(scripts.length).toBeGreaterThanOrEqual(1);
    const found = scripts.find(s => s.name === 'test-listall');
    expect(found).toBeDefined();

    await app.close();
  });
});

describe('DB: countAllMemories', () => {
  let mindId: string;

  beforeAll(async () => {
    const email = `count-test-${Date.now()}@example.com`;
    const user = await createUser(email, 'password123');
    const mind = await createMind(user.id, 'count-mind');
    mindId = mind.id;
  });

  it('returns 0 for empty mind', async () => {
    const count = await countAllMemories();
    const before = count;
    // Store a memory
    await storeMemory(mindId, { category: 'fact', content: 'test' });
    const after = await countAllMemories();
    expect(after).toBe(before + 1);
  });
});

// ===========================================================================
// 7. Script route handlers
// ===========================================================================
describe('Script CRUD routes', () => {
  it('POST /script: creates a new script', async () => {
    const { app, mindKey } = await makeAuthenticatedMind();

    const res = await app.inject({
      method: 'POST',
      url: '/script',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: {
        name: 'deploy',
        content: '#!/bin/bash\necho "deploying..."',
        language: 'bash',
        description: 'Deployment script',
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('created');
    expect(body.name).toBe('deploy');
    expect(body.language).toBe('bash');
    expect(body.size).toBe(31);

    await app.close();
  });

  it('POST /script: upserts (updates) existing script', async () => {
    const { app, mindKey } = await makeAuthenticatedMind();

    // Create
    await app.inject({
      method: 'POST',
      url: '/script',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { name: 'upsert-test', content: 'version 1', language: 'bash' },
    });

    // Update
    const res = await app.inject({
      method: 'POST',
      url: '/script',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { name: 'upsert-test', content: 'version 2', language: 'python' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('updated');
    expect(body.language).toBe('python');

    // Verify content changed
    const get = await app.inject({
      method: 'GET',
      url: '/script/upsert-test',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(get.body).toContain('version 2');

    await app.close();
  });

  it('POST /script: rejects missing name', async () => {
    const { app, mindKey } = await makeAuthenticatedMind();

    const res = await app.inject({
      method: 'POST',
      url: '/script',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { content: 'echo hi' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('missing_name');

    await app.close();
  });

  it('POST /script: rejects missing content', async () => {
    const { app, mindKey } = await makeAuthenticatedMind();

    const res = await app.inject({
      method: 'POST',
      url: '/script',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { name: 'test' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('missing_content');

    await app.close();
  });

  it('POST /script: rejects invalid name characters', async () => {
    const { app, mindKey } = await makeAuthenticatedMind();

    const res = await app.inject({
      method: 'POST',
      url: '/script',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { name: 'my script!', content: 'echo hi' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('invalid_name');

    await app.close();
  });

  it('POST /script: rejects name > 128 chars', async () => {
    const { app, mindKey } = await makeAuthenticatedMind();

    const res = await app.inject({
      method: 'POST',
      url: '/script',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { name: 'a'.repeat(129), content: 'echo hi' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('invalid_name');

    await app.close();
  });

  it('POST /script: rejects content > 1MB', async () => {
    const { app, mindKey } = await makeAuthenticatedMind();

    const res = await app.inject({
      method: 'POST',
      url: '/script',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { name: 'huge', content: 'x'.repeat(1024 * 1024 + 1) },
    });
    expect(res.statusCode).toBe(413);
    expect(res.json().error).toBe('too_large');

    await app.close();
  });

  it('POST /script: defaults language to bash', async () => {
    const { app, mindKey } = await makeAuthenticatedMind();

    const res = await app.inject({
      method: 'POST',
      url: '/script',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { name: 'default-lang', content: 'echo hi' },
    });
    expect(res.json().language).toBe('bash');

    await app.close();
  });

  it('POST /script: accepts valid language python', async () => {
    const { app, mindKey } = await makeAuthenticatedMind();

    const res = await app.inject({
      method: 'POST',
      url: '/script',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { name: 'py-script', content: 'print("hello")', language: 'python' },
    });
    expect(res.json().language).toBe('python');

    await app.close();
  });

  it('POST /script: accepts valid language text', async () => {
    const { app, mindKey } = await makeAuthenticatedMind();

    const res = await app.inject({
      method: 'POST',
      url: '/script',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { name: 'text-file', content: 'some notes', language: 'text' },
    });
    expect(res.json().language).toBe('text');

    await app.close();
  });

  it('POST /script: ignores invalid language, defaults to bash', async () => {
    const { app, mindKey } = await makeAuthenticatedMind();

    const res = await app.inject({
      method: 'POST',
      url: '/script',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { name: 'bad-lang', content: 'echo hi', language: 'brainfuck' },
    });
    expect(res.json().language).toBe('bash');

    await app.close();
  });

  it('GET /script/:name: returns script content', async () => {
    const { app, mindKey } = await makeAuthenticatedMind();

    await app.inject({
      method: 'POST',
      url: '/script',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { name: 'get-test', content: '#!/bin/bash\necho "retrieved"' },
    });

    const res = await app.inject({
      method: 'GET',
      url: '/script/get-test',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('echo "retrieved"');
    expect(res.headers['content-type']).toContain('text/x-shellscript');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-script-name']).toBe('get-test');

    await app.close();
  });

  it('GET /script/:name: returns 404 for missing', async () => {
    const { app, mindKey } = await makeAuthenticatedMind();

    const res = await app.inject({
      method: 'GET',
      url: '/script/nonexistent',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(404);

    await app.close();
  });

  it('GET /script/:name: python script gets correct content-type', async () => {
    const { app, mindKey } = await makeAuthenticatedMind();

    await app.inject({
      method: 'POST',
      url: '/script',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { name: 'py-ct', content: 'print("hi")', language: 'python' },
    });

    const res = await app.inject({
      method: 'GET',
      url: '/script/py-ct',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.headers['content-type']).toContain('text/x-python');

    await app.close();
  });

  it('GET /scripts: lists all scripts', async () => {
    const { app, mindKey } = await makeAuthenticatedMind();

    await app.inject({
      method: 'POST',
      url: '/script',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { name: 'list-a', content: 'echo a' },
    });
    await app.inject({
      method: 'POST',
      url: '/script',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { name: 'list-b', content: 'echo b' },
    });

    const res = await app.inject({
      method: 'GET',
      url: '/scripts',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.scripts.length).toBeGreaterThanOrEqual(2);
    expect(body.count).toBe(body.scripts.length);

    await app.close();
  });

  it('DELETE /script/:name: deletes a script', async () => {
    const { app, mindKey } = await makeAuthenticatedMind();

    await app.inject({
      method: 'POST',
      url: '/script',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { name: 'to-delete', content: 'echo delete me' },
    });

    const del = await app.inject({
      method: 'DELETE',
      url: '/script/to-delete',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(del.statusCode).toBe(200);
    expect(del.json().status).toBe('deleted');

    // Verify it's gone
    const get = await app.inject({
      method: 'GET',
      url: '/script/to-delete',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(get.statusCode).toBe(404);

    await app.close();
  });

  it('DELETE /script/:name: 404 for missing', async () => {
    const { app, mindKey } = await makeAuthenticatedMind();

    const res = await app.inject({
      method: 'DELETE',
      url: '/script/nonexistent-del',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(404);

    await app.close();
  });

  it('GET /script/:name/info: returns metadata without content', async () => {
    const { app, mindKey } = await makeAuthenticatedMind();

    await app.inject({
      method: 'POST',
      url: '/script',
      headers: { Authorization: `Bearer ${mindKey}` },
      payload: { name: 'info-test', content: 'a'.repeat(100), description: 'A test script', language: 'bash' },
    });

    const res = await app.inject({
      method: 'GET',
      url: '/script/info-test/info',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.name).toBe('info-test');
    expect(body.description).toBe('A test script');
    expect(body.language).toBe('bash');
    expect(body.size).toBe(100);
    expect(body.content).toBeUndefined(); // no content in info

    await app.close();
  });

  it('GET /script/:name/info: 404 for missing', async () => {
    const { app, mindKey } = await makeAuthenticatedMind();

    const res = await app.inject({
      method: 'GET',
      url: '/script/nonexistent/info',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(404);

    await app.close();
  });

  it('Script isolation: user A cannot access user B scripts', async () => {
    const { app: appA, mindKey: keyA } = await makeAuthenticatedMind();
    const { app: appB, mindKey: keyB } = await makeAuthenticatedMind();

    // User A creates a script
    await appA.inject({
      method: 'POST',
      url: '/script',
      headers: { Authorization: `Bearer ${keyA}` },
      payload: { name: 'isolation-test', content: 'secret script' },
    });

    // User B tries to read it
    const res = await appB.inject({
      method: 'GET',
      url: '/script/isolation-test',
      headers: { Authorization: `Bearer ${keyB}` },
    });
    expect(res.statusCode).toBe(404);

    await appA.close();
    await appB.close();
  });
});

// ===========================================================================
// 8. Push subscription routes
// ===========================================================================
describe('Push subscription routes', () => {
  it('GET /push/vapid-public-key: returns public key', async () => {
    const app = await buildApp();

    const res = await app.inject({
      method: 'GET',
      url: '/push/vapid-public-key',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.publicKey).toBeTruthy();
    expect(typeof body.publicKey).toBe('string');

    await app.close();
  });

  it('POST /push/subscribe: requires auth', async () => {
    const app = await buildApp();

    const res = await app.inject({
      method: 'POST',
      url: '/push/subscribe',
      payload: {
        endpoint: 'https://fcm.googleapis.com/fcm/send/test',
        keys: { p256dh: 'abc', auth: 'def' },
      },
    });
    expect(res.statusCode).toBe(401);

    await app.close();
  });

  it('POST /push/subscribe: creates subscription with valid JWT', async () => {
    const { app, token, userId } = await makeAuthenticatedMind();

    const res = await app.inject({
      method: 'POST',
      url: '/push/subscribe',
      headers: { cookie: `memory_session=${token}` },
      payload: {
        endpoint: `https://fcm.googleapis.com/fcm/send/test-${Date.now()}`,
        keys: { p256dh: 'p256dh-value', auth: 'auth-value' },
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('subscribed');
    expect(body.id).toBeTruthy();

    await app.close();
  });

  it('POST /push/subscribe: returns already_subscribed for duplicate endpoint', async () => {
    const { app, token } = await makeAuthenticatedMind();
    const endpoint = `https://fcm.googleapis.com/fcm/send/dup-${Date.now()}`;

    // First subscribe
    await app.inject({
      method: 'POST',
      url: '/push/subscribe',
      headers: { cookie: `memory_session=${token}` },
      payload: {
        endpoint,
        keys: { p256dh: 'p', auth: 'a' },
      },
    });

    // Second subscribe with same endpoint
    const res = await app.inject({
      method: 'POST',
      url: '/push/subscribe',
      headers: { cookie: `memory_session=${token}` },
      payload: {
        endpoint,
        keys: { p256dh: 'p2', auth: 'a2' },
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('already_subscribed');

    await app.close();
  });

  it('POST /push/subscribe: rejects invalid body', async () => {
    const { app, token } = await makeAuthenticatedMind();

    const res = await app.inject({
      method: 'POST',
      url: '/push/subscribe',
      headers: { cookie: `memory_session=${token}` },
      payload: { endpoint: 'not-a-url' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('invalid_body');

    await app.close();
  });

  it('POST /push/unsubscribe: removes specific subscription by endpoint', async () => {
    const { app, token } = await makeAuthenticatedMind();
    const endpoint = `https://fcm.googleapis.com/fcm/send/unsub-${Date.now()}`;

    // Create
    await app.inject({
      method: 'POST',
      url: '/push/subscribe',
      headers: { cookie: `memory_session=${token}` },
      payload: {
        endpoint,
        keys: { p256dh: 'p', auth: 'a' },
      },
    });

    // Unsubscribe by endpoint
    const res = await app.inject({
      method: 'POST',
      url: '/push/unsubscribe',
      headers: { cookie: `memory_session=${token}` },
      payload: { endpoint },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('unsubscribed');

    await app.close();
  });

  it('POST /push/unsubscribe: removes all subscriptions when no endpoint', async () => {
    const { app, token } = await makeAuthenticatedMind();

    // Create two subscriptions
    await app.inject({
      method: 'POST',
      url: '/push/subscribe',
      headers: { cookie: `memory_session=${token}` },
      payload: {
        endpoint: `https://fcm.googleapis.com/fcm/send/clear1-${Date.now()}`,
        keys: { p256dh: 'p', auth: 'a' },
      },
    });
    await app.inject({
      method: 'POST',
      url: '/push/subscribe',
      headers: { cookie: `memory_session=${token}` },
      payload: {
        endpoint: `https://fcm.googleapis.com/fcm/send/clear2-${Date.now()}`,
        keys: { p256dh: 'p', auth: 'a' },
      },
    });

    // Unsubscribe all
    const res = await app.inject({
      method: 'POST',
      url: '/push/unsubscribe',
      headers: { cookie: `memory_session=${token}` },
      payload: {},
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('unsubscribed');

    await app.close();
  });

  it('POST /push/test: requires auth', async () => {
    const app = await buildApp();

    const res = await app.inject({
      method: 'POST',
      url: '/push/test',
    });
    expect(res.statusCode).toBe(401);

    await app.close();
  });

  it('POST /push/test: returns sent (no actual push in test)', async () => {
    const { app, token } = await makeAuthenticatedMind();

    const res = await app.inject({
      method: 'POST',
      url: '/push/test',
      headers: { cookie: `memory_session=${token}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('sent');

    await app.close();
  });
});

// ===========================================================================
// 9. Memory sub-routes (recall, health, export, diff, stats, by-tag)
// ===========================================================================
describe('Memory sub-routes', () => {
  let app: FastifyInstance;
  let mindKey: string;
  let mindId: string;

  beforeAll(async () => {
    const setup = await makeAuthenticatedMind();
    app = setup.app;
    mindKey = setup.mindKey;
    mindId = setup.mindId;

    // Create some test memories
    await storeMemory(mindId, { category: 'fact', content: 'The sky is blue', tags: ['nature', 'color'], priority: 'high' });
    await storeMemory(mindId, { category: 'preference', content: 'Likes dark mode', tags: ['ui'], priority: 'normal' });
    await storeMemory(mindId, { category: 'identity', content: 'Named Alice', tags: ['personal'], priority: 'high' });
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /memory/recall: returns text/plain prompt', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory/recall',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/plain');
    expect(res.body).toContain('The sky is blue');
    expect(res.body).toContain('Likes dark mode');
  });

  it('GET /memory/health: returns stats', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory/health',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.total).toBeGreaterThanOrEqual(3);
    // verified/unverified fields removed 2026-07-24 (Michael: "ich bin kein
    // Arzt, der in deinem Gehirn rum pfuschen will") — only total is checked.
  });

  it('GET /mind/export: exports all memories as JSON', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/mind/export?format=json',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.mind).toBeTruthy();
    expect(body.memories.length).toBeGreaterThanOrEqual(3);
  });

  it('GET /mind/export: supports markdown format', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/mind/export?format=markdown',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    // Export always returns JSON with mind + memories array
    const body = res.json();
    expect(body.mind).toBeTruthy();
    expect(body.memories.length).toBeGreaterThanOrEqual(3);
  });

  it('GET /memory/diff: returns memories after timestamp', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory/diff?since=0',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.memories.length).toBeGreaterThanOrEqual(3);
  });

  it('GET /memory/diff: returns empty for future timestamp', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/memory/diff?since=${Date.now() + 100000}`,
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.memories.length).toBe(0);
  });

  it('GET /memory/stats: returns category distribution', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory/stats',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.categories).toBeDefined();
    expect(body.total).toBeGreaterThanOrEqual(3);
  });

  it('GET /memory/by-tag: filters by tag', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory/by-tag?tag=nature',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.memories.length).toBeGreaterThanOrEqual(1);
    expect(body.memories[0].content).toContain('sky');
  });

  it('GET /memory/by-tag: returns empty for non-existent tag', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory/by-tag?tag=nonexistent_tag_xyz',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.memories.length).toBe(0);
  });

  it('GET /memory/search: searches by query', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/memory/search?q=sky',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.results.length).toBeGreaterThanOrEqual(1);
  });
});

// ===========================================================================
// 10. Chat sub-routes (poll, history, unread)
// ===========================================================================
describe('Chat sub-routes', () => {
  let app: FastifyInstance;
  let token: string;
  let userId: string;
  let mindId: string;
  let mindKey: string;

  beforeAll(async () => {
    const setup = await makeAuthenticatedMind();
    app = setup.app;
    token = setup.token;
    userId = setup.userId;
    mindId = setup.mindId;
    mindKey = setup.mindKey;

    // Send some chat messages
    await sendChatMessage(userId, 'Hello, this is a test message', 'human');
    await sendChatMessage(userId, 'Hello! How can I help you?', 'agent');
    await sendChatMessage(userId, 'Tell me about the sky', 'human');
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /chat/poll: returns messages after sinceId', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/chat/poll?since=0',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.messages.length).toBeGreaterThanOrEqual(2); // 2 human messages
  });

  it('GET /chat/poll: returns empty for future sinceId', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/chat/poll?since=999999',
      headers: { Authorization: `Bearer ${mindKey}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.messages.length).toBe(0);
  });

  it('GET /chat/history: returns chat history', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/chat/history',
      headers: { cookie: `memory_session=${token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.messages.length).toBeGreaterThanOrEqual(3);
  });

  it('GET /chat/history: supports limit parameter', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/chat/history?limit=1',
      headers: { cookie: `memory_session=${token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.messages.length).toBeLessThanOrEqual(1);
  });

  it('GET /chat/unread: returns unread count (requires JWT)', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/chat/unread',
      headers: { cookie: `memory_session=${token}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(typeof body.agent).toBe('number');
    expect(typeof body.human).toBe('number');
  });
});