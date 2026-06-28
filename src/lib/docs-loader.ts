/**
 * docs-loader.ts
 *
 * Lädt alle Markdown-Dateien aus /docs/content/ beim Server-Start,
 * parsed Frontmatter + Markdown → HTML, und cached das Ergebnis im RAM.
 * Keine Datenbankabfragen zur Laufzeit.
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

// Pfad zum Content-Verzeichnis (relativ zum Repo-Root).
// In Docker/production zeigt process.cwd() auf den App-Root.
// In tests wird __dirname-basiert aufgelöst, damit der Loader unabhängig vom
// Arbeitsverzeichnis funktioniert.
function resolveContentDir(): string {
  // 1. Expliziter Override (z.B. für Tests)
  if (process.env.DOCS_CONTENT_DIR) {
    return resolve(process.env.DOCS_CONTENT_DIR);
  }
  // 2. Vom Modul-Pfad aus: src/lib/docs-loader.ts → ../../docs/content
  const moduleDir = dirname(fileURLToPath(import.meta.url));
  const fromModule = resolve(moduleDir, '..', '..', 'docs', 'content');
  if (existsSync(fromModule)) return fromModule;
  // 3. Fallback: process.cwd()/docs/content
  return resolve(process.cwd(), 'docs', 'content');
}

function dirname(p: string): string {
  const idx = p.lastIndexOf('/');
  return idx >= 0 ? p.slice(0, idx) : '.';
}

const CONTENT_DIR = resolveContentDir();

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
}

export interface DocArticle extends DocMeta {
  html: string;        // gerendertes HTML (für Browser)
  markdown: string;    // Original-Markdown (für ?format=text)
  llm_text: string;    // LLM-optimierter Plaintext (für ?format=llm)
  word_count: number;
  read_minutes: number;
}

export interface CategoryMeta {
  slug: string;
  title: string;
  title_de?: string;
  icon: string;
  description: string;
  order: number;
  articles: string[];
}

// ─── In-Memory Cache ───────────────────────────────────────────────────────────

const articleCache = new Map<string, DocArticle>(); // key: "category/slug"
const categoryCache: CategoryMeta[] = [];
let loaded = false;

// ─── Marked-Konfiguration mit Syntax-Highlighting ─────────────────────────────

const renderer = new Renderer();

// Code-Blöcke mit highlight.js
renderer.code = ({ text, lang }: { text: string; lang?: string }) => {
  const language = lang && hljs.getLanguage(lang) ? lang : 'plaintext';
  try {
    const highlighted = hljs.highlight(text, { language }).value;
    return `<pre><code class="hljs language-${language}">${highlighted}</code></pre>`;
  } catch {
    // Falls Highlighting fehlschlägt: plaintext mit Escaping
    const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return `<pre><code class="hljs language-plaintext">${esc}</code></pre>`;
  }
};

// Callouts: > [!NOTE] → .callout-note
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

// ─── Loader ───────────────────────────────────────────────────────────────────

export function loadAllDocs(): void {
  if (loaded) return; // idempotent — mehrere Aufrufe beim Hot-Reload sicher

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

  // Alle .md-Dateien laden
  for (const cat of categoryCache) {
    const catDir = join(CONTENT_DIR, cat.slug);
    if (!existsSync(catDir)) continue;

    const files = readdirSync(catDir).filter(f => f.endsWith('.md'));
    for (const file of files) {
      const slug = file.replace(/\.md$/, '');
      const raw = readFileSync(join(catDir, file), 'utf-8');
      const { data, content } = matter(raw);

      const html = marked(content) as string;
      const plainText = markdownToPlainText(content);
      const wordCount = plainText.split(/\s+/).filter(Boolean).length;

      const article: DocArticle = {
        title: data.title || slug,
        slug,
        category: cat.slug,
        summary: data.summary || '',
        audience: Array.isArray(data.audience) ? data.audience : ['human'],
        tags: Array.isArray(data.tags) ? data.tags : [],
        difficulty: data.difficulty,
        updated: data.updated,
        llm_context: data.llm_context,
        html,
        markdown: content,
        llm_text: buildLlmText(data, content),
        word_count: wordCount,
        read_minutes: Math.max(1, Math.round(wordCount / 200)),
      };

      articleCache.set(`${cat.slug}/${slug}`, article);
    }
  }

  loaded = true;
  console.log(`[docs] ${articleCache.size} Artikel geladen aus ${categoryCache.length} Kategorien (Pfad: ${CONTENT_DIR}).`);
}

export function getAllCategories(): CategoryMeta[] {
  return categoryCache;
}

export function getArticle(category: string, slug: string): DocArticle | undefined {
  return articleCache.get(`${category}/${slug}`);
}

export function getAllArticles(): DocArticle[] {
  return [...articleCache.values()];
}

export function searchArticles(query: string): DocArticle[] {
  const q = query.toLowerCase();
  return [...articleCache.values()].filter(a =>
    a.title.toLowerCase().includes(q) ||
    a.summary.toLowerCase().includes(q) ||
    a.tags.some(t => t.toLowerCase().includes(q)) ||
    a.markdown.toLowerCase().includes(q)
  );
}

// Für Tests: Cache zurücksetzen
export function _resetForTests(): void {
  articleCache.clear();
  categoryCache.length = 0;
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
