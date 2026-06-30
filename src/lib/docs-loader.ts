/**
 * docs-loader.ts
 *
 * Lädt alle Markdown-Dokumentation aus /docs/content/<lang>/<category>/<slug>.md
 * beim Server-Start. Unterstützt 20 Sprachen mit automatischem Fallback auf
 * Englisch, wenn eine Übersetzung fehlt.
 *
 * Urheber / Creator: Michael Schäfer, Schäfer Services
 */

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { marked, Renderer } from 'marked';
import matter from 'gray-matter';
// E5-4-3: Import only common languages (~300KB) instead of full library (~9.3MB)
import hljs from 'highlight.js/lib/common';

// ─── Unterstützte Sprachen (must match src/lib/i18n.ts LANG_ORDER) ────────────

export const SUPPORTED_LANGS = [
  'en', 'zh', 'hi', 'es', 'fr', 'ar', 'pt', 'ru', 'ja', 'de',
  'it', 'ko', 'nl', 'pl', 'tr', 'sv', 'vi', 'th', 'id', 'uk',
] as const;

export type SupportedLang = (typeof SUPPORTED_LANGS)[number];

export const DEFAULT_LANG: SupportedLang = 'en';

export function isSupportedLang(lang: string): lang is SupportedLang {
  return (SUPPORTED_LANGS as readonly string[]).includes(lang);
}

export function normalizeLang(lang: string | undefined | null): SupportedLang {
  if (lang && isSupportedLang(lang)) return lang;
  return DEFAULT_LANG;
}

// ─── Pfad-Auflösung (funktioniert in Docker und Tests) ───────────────────────

function resolveContentDir(): string {
  if (process.env.DOCS_CONTENT_DIR) {
    return resolve(process.env.DOCS_CONTENT_DIR);
  }
  const moduleDir = dirname(fileURLToPath(import.meta.url));
  const fromModule = resolve(moduleDir, '..', '..', 'docs', 'content');
  if (existsSync(fromModule)) return fromModule;
  return resolve(process.cwd(), 'docs', 'content');
}

function dirname(p: string): string {
  const idx = p.lastIndexOf('/');
  return idx >= 0 ? p.slice(0, idx) : '.';
}

const CONTENT_DIR = resolveContentDir();

// ─── Typen ───────────────────────────────────────────────────────────────────

export interface DocMeta {
  title: string;
  slug: string;
  category: string;
  summary: string;
  audience: string[];
  tags: string[];
  difficulty?: 'beginner' | 'intermediate' | 'advanced';
  updated?: string;
  llm_context?: string;
  lang: string;
  translated: boolean;
}

export interface DocArticle extends DocMeta {
  html: string;
  markdown: string;
  llm_text: string;
  word_count: number;
  read_minutes: number;
}

export interface CategoryMeta {
  slug: string;
  icon: string;
  order: number;
  articles: string[];
  titles: Record<string, string>;
  descriptions: Record<string, string>;
}

// ─── In-Memory-Cache ─────────────────────────────────────────────────────────

const articleCache = new Map<string, Map<string, DocArticle>>();
const categoryCache: CategoryMeta[] = [];
const availableLangs = new Set<string>();
let loaded = false;

// ─── Marked-Konfiguration mit Syntax-Highlighting ────────────────────────────

const renderer = new Renderer();

renderer.code = ({ text, lang }: { text: string; lang?: string }) => {
  const language = lang && hljs.getLanguage(lang) ? lang : 'plaintext';
  try {
    const highlighted = hljs.highlight(text, { language }).value;
    return `<pre><code class="hljs language-${language}">${highlighted}</code></pre>`;
  } catch {
    const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return `<pre><code class="hljs language-plaintext">${esc}</code></pre>`;
  }
};

renderer.blockquote = ({ tokens }: { tokens: any[] }) => {
  const text = (tokens || []).map((t: any) => ('text' in t ? t.text : '')).join('');
  if (text.startsWith('[!NOTE]')) {
    return `<div class="callout callout-note">${text.replace('[!NOTE]', '').trim()}</div>`;
  }
  if (text.startsWith('[!WARNING]')) {
    return `<div class="callout callout-warn">${text.replace('[!WARNING]', '').trim()}</div>`;
  }
  if (text.startsWith('[!TIP]')) {
    return `<div class="callout callout-ok">${text.replace('[!TIP]', '').trim()}</div>`;
  }
  if (text.startsWith('[!CRITICAL]')) {
    return `<div class="callout callout-critical">${text.replace('[!CRITICAL]', '').trim()}</div>`;
  }
  return `<blockquote>${text}</blockquote>`;
};

marked.setOptions({ renderer });

// ─── Loader ──────────────────────────────────────────────────────────────────

export function loadAllDocs(): void {
  if (loaded) return;

  if (!existsSync(CONTENT_DIR)) {
    console.warn(`[docs] Content-Verzeichnis nicht gefunden: ${CONTENT_DIR}`);
    loaded = true;
    return;
  }

  // _meta.json lesen
  const metaPath = join(CONTENT_DIR, '_meta.json');
  if (existsSync(metaPath)) {
    const meta = JSON.parse(readFileSync(metaPath, 'utf-8'));
    categoryCache.push(...meta.categories);
    categoryCache.sort((a, b) => a.order - b.order);
  }

  // Verfügbare Sprachen auf der Festplatte erkennen (Unterverzeichnisse von CONTENT_DIR)
  for (const entry of readdirSync(CONTENT_DIR, { withFileTypes: true })) {
    if (entry.isDirectory() && isSupportedLang(entry.name)) {
      availableLangs.add(entry.name);
    }
  }
  if (!availableLangs.has(DEFAULT_LANG)) {
    console.warn(`[docs] Standardsprache '${DEFAULT_LANG}' hat kein Inhaltsverzeichnis.`);
  }

  // Artikel für jede verfügbare Sprache laden
  for (const lang of availableLangs) {
    const langDir = join(CONTENT_DIR, lang);
    const langMap = new Map<string, DocArticle>();
    for (const cat of categoryCache) {
      const catDir = join(langDir, cat.slug);
      if (!existsSync(catDir)) continue;
      const files = readdirSync(catDir).filter(f => f.endsWith('.md'));
      for (const file of files) {
        const slug = file.replace(/\.md$/, '');
        const raw = readFileSync(join(catDir, file), 'utf-8');
        try {
          const { data, content } = matter(raw);
          const article = buildArticle(data, content, slug, cat.slug, lang, true);
          langMap.set(`${cat.slug}/${slug}`, article);
        } catch (e) {
          console.warn(`[docs-loader] Failed to parse ${lang}/${cat.slug}/${file}: ${(e as Error).message}`);
          // Fallback: treat entire file as content with empty frontmatter
          const article = buildArticle({}, raw, slug, cat.slug, lang, true);
          langMap.set(`${cat.slug}/${slug}`, article);
        }
      }
    }
    articleCache.set(lang, langMap);
  }

  // Für jede unterstützte Sprache OHNE eigenes Verzeichnis auf Englisch zurückfallen
  for (const lang of SUPPORTED_LANGS) {
    if (articleCache.has(lang)) continue;
    const enMap = articleCache.get(DEFAULT_LANG);
    if (!enMap) continue;
    const fallbackMap = new Map<string, DocArticle>();
    for (const [key, article] of enMap) {
      fallbackMap.set(key, { ...article, lang, translated: false });
    }
    articleCache.set(lang, fallbackMap);
  }

  loaded = true;
  const totalArticles = articleCache.get(DEFAULT_LANG)?.size ?? 0;
  const langList = [...availableLangs].sort().join(', ');
  console.log(
    `[docs] ${totalArticles} Artikel geladen aus ${categoryCache.length} Kategorien. ` +
    `Verfügbare Sprachen: ${langList}. Pfad: ${CONTENT_DIR}`
  );
}

function buildArticle(
  data: Record<string, unknown>,
  content: string,
  slug: string,
  category: string,
  lang: string,
  translated: boolean,
): DocArticle {
  const html = marked(content) as string;
  const plainText = markdownToPlainText(content);
  const wordCount = plainText.split(/\s+/).filter(Boolean).length;
  return {
    title: String(data.title || slug),
    slug,
    category,
    summary: String(data.summary || ''),
    audience: Array.isArray(data.audience) ? data.audience : ['human'],
    tags: Array.isArray(data.tags) ? data.tags : [],
    difficulty: data.difficulty as DocMeta['difficulty'],
    updated: data.updated as string | undefined,
    llm_context: data.llm_context as string | undefined,
    lang,
    translated,
    html,
    markdown: content,
    llm_text: buildLlmText(data, content),
    word_count: wordCount,
    read_minutes: Math.max(1, Math.round(wordCount / 200)),
  };
}

// ─── Öffentliche Zugriffsfunktionen ──────────────────────────────────────────

export function getAllCategories(): CategoryMeta[] {
  return categoryCache;
}

export function getCategoryTitle(cat: CategoryMeta, lang: string): string {
  return cat.titles[lang] || cat.titles[DEFAULT_LANG] || cat.slug;
}

export function getCategoryDescription(cat: CategoryMeta, lang: string): string {
  return cat.descriptions[lang] || cat.descriptions[DEFAULT_LANG] || '';
}

export function getArticle(category: string, slug: string, lang: string = DEFAULT_LANG): DocArticle | undefined {
  const langMap = articleCache.get(normalizeLang(lang)) || articleCache.get(DEFAULT_LANG);
  return langMap?.get(`${category}/${slug}`);
}

export function getAllArticles(lang: string = DEFAULT_LANG): DocArticle[] {
  const langMap = articleCache.get(normalizeLang(lang)) || articleCache.get(DEFAULT_LANG);
  return langMap ? [...langMap.values()] : [];
}

export function searchArticles(query: string, lang: string = DEFAULT_LANG): DocArticle[] {
  const q = query.toLowerCase();
  const articles = getAllArticles(lang);
  return articles.filter(a =>
    a.title.toLowerCase().includes(q) ||
    a.summary.toLowerCase().includes(q) ||
    a.tags.some(t => t.toLowerCase().includes(q)) ||
    a.markdown.toLowerCase().includes(q)
  );
}

export function getAvailableLangs(): string[] {
  return [...availableLangs].sort();
}

export function hasTranslation(category: string, slug: string, lang: string): boolean {
  if (lang === DEFAULT_LANG) return true;
  const article = getArticle(category, slug, lang);
  return !!article && article.translated;
}

// Für Tests: Cache zurücksetzen
export function _resetForTests(): void {
  articleCache.clear();
  categoryCache.length = 0;
  availableLangs.clear();
  loaded = false;
}

// ─── Hilfsfunktionen ─────────────────────────────────────────────────────────

function markdownToPlainText(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, '[CODE BLOCK]')
    .replace(/`[^`]+`/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~]/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function buildLlmText(meta: Record<string, unknown>, content: string): string {
  const lines: string[] = [];
  lines.push(`# ${meta.title || ''}`);
  if (meta.summary) lines.push(`SUMMARY: ${meta.summary}`);
  if (meta.llm_context) {
    lines.push('');
    lines.push(`KEY CONTEXT:`);
    lines.push(String(meta.llm_context).trim());
  }
  lines.push('');
  lines.push(markdownToPlainText(content));
  return lines.join('\n');
}
