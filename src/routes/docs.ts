/**
 * docs.ts — Synapse Documentation Route
 *
 * Urheber / Creator: Michael Schäfer, Schäfer Services
 *
 * Stellt Dokumentation für Menschen (HTML) und LLMs (JSON/Text) bereit.
 *
 * HTML-Routen (Browser):
 *   GET /docs                → Übersicht aller Kategorien
 *   GET /docs/:category      → Kategorie-Seite (Artikel-Liste)
 *   GET /docs/:category/:slug → Artikel-Seite
 *
 * API-Routen (LLMs & Programme):
 *   GET /docs?format=json              → Index als JSON
 *   GET /docs?format=text&scope=all    → ALLE Artikel als ein Textblock
 *   GET /docs/:cat/:slug?format=json   → Artikel als JSON
 *   GET /docs/:cat/:slug?format=text   → Artikel als Markdown
 *   GET /docs/:cat/:slug?format=llm    → Artikel LLM-optimiert
 *   GET /docs/search?q=query           → Suche (JSON oder HTML)
 */

import type { FastifyInstance } from 'fastify';
import { buildPage } from './web-layout.js';
import {
  getAllCategories, getArticle, getAllArticles, searchArticles,
  type DocArticle, type CategoryMeta,
} from '../lib/docs-loader.js';

export async function docsRoutes(fastify: FastifyInstance) {

  // ─── API: JSON/Text-Formate ──────────────────────────────────────────────

  // GET /docs?format=json — Index aller Artikel
  // GET /docs?format=text&scope=all — Alle Artikel als ein Textblock (für LLMs)
  fastify.get('/docs', async (req, reply) => {
    const query = (req.query || {}) as Record<string, string | undefined>;
    const format = query.format;
    const scope = query.scope;

    // JSON-Index
    if (format === 'json') {
      const categories = getAllCategories().map(cat => ({
        slug: cat.slug,
        title: cat.title,
        title_de: cat.title_de,
        icon: cat.icon,
        description: cat.description,
        order: cat.order,
        articles: getAllArticles()
          .filter(a => a.category === cat.slug)
          .map(a => ({
            title: a.title,
            slug: a.slug,
            summary: a.summary,
            audience: a.audience,
            tags: a.tags,
            difficulty: a.difficulty,
            updated: a.updated,
            word_count: a.word_count,
            read_minutes: a.read_minutes,
            url: `/docs/${a.category}/${a.slug}`,
            api_url: `/docs/${a.category}/${a.slug}?format=json`,
            llm_url: `/docs/${a.category}/${a.slug}?format=llm`,
          })),
      }));
      return reply
        .header('Content-Type', 'application/json')
        .send({ categories, total_articles: getAllArticles().length });
    }

    // Plain-Text-Dump aller Artikel (für LLM-Kontext)
    if (format === 'text' && scope === 'all') {
      const lines: string[] = [
        '# SYNAPSE DOCUMENTATION — Complete Reference',
        `# Generated: ${new Date().toISOString()}`,
        `# Total articles: ${getAllArticles().length}`,
        '',
        'This document contains the complete Synapse API documentation.',
        'Base URL: https://synapse.schaefer.zone',
        '',
        '='.repeat(72),
        '',
      ];
      for (const cat of getAllCategories()) {
        lines.push(`## CATEGORY: ${cat.title.toUpperCase()}`);
        lines.push(cat.description);
        lines.push('');
        for (const article of getAllArticles().filter(a => a.category === cat.slug)) {
          lines.push('─'.repeat(60));
          lines.push(article.llm_text);
          lines.push('');
        }
      }
      return reply
        .header('Content-Type', 'text/plain; charset=utf-8')
        .send(lines.join('\n'));
    }

    // Standard: HTML-Index-Seite
    return reply
      .header('Content-Type', 'text/html; charset=utf-8')
      .send(buildPage({
        lang: 'en',
        title: 'Synapse Documentation',
        metaDescription: 'Complete documentation for the Synapse LLM Memory API.',
        bodyHTML: buildDocsIndex(),
        activeNav: 'docs',
        footerCopyright: '© 2026 Michael Schäfer, Schäfer Services',
      }));
  });

  // GET /docs/search
  fastify.get('/docs/search', async (req, reply) => {
    const query = (req.query || {}) as Record<string, string | undefined>;
    const q = query.q;
    const format = query.format;
    if (!q) return reply.code(400).send({ error: 'missing_query', message: 'Use ?q=your+search+term' });

    const results = searchArticles(q).map(a => ({
      title: a.title,
      category: a.category,
      slug: a.slug,
      summary: a.summary,
      url: `/docs/${a.category}/${a.slug}`,
      excerpt: a.markdown.substring(0, 300).replace(/\n/g, ' '),
    }));

    if (format === 'json') {
      return reply.send({ query: q, results, count: results.length });
    }

    return reply
      .header('Content-Type', 'text/html; charset=utf-8')
      .send(buildPage({
        lang: 'en',
        title: `Search: "${q}" — Synapse Docs`,
        metaDescription: `Search results for "${q}" in the Synapse documentation.`,
        bodyHTML: buildSearchResults(q, results),
        activeNav: 'docs',
        footerCopyright: '© 2026 Michael Schäfer, Schäfer Services',
      }));
  });

  // GET /docs/:category
  fastify.get('/docs/:category', async (req, reply) => {
    const params = req.params as { category: string };
    const query = (req.query || {}) as Record<string, string | undefined>;
    const category = params.category;
    const format = query.format;
    const cat = getAllCategories().find(c => c.slug === category);
    if (!cat) return reply.code(404).send({ error: 'category_not_found' });

    const articles = getAllArticles().filter(a => a.category === category);

    if (format === 'json') {
      return reply.send({
        category: cat,
        articles: articles.map(a => ({
          title: a.title, slug: a.slug, summary: a.summary,
          url: `/docs/${a.category}/${a.slug}`,
        })),
      });
    }

    return reply
      .header('Content-Type', 'text/html; charset=utf-8')
      .send(buildPage({
        lang: 'en',
        title: `${cat.title} — Synapse Docs`,
        metaDescription: cat.description,
        bodyHTML: buildCategoryPage(cat, articles),
        activeNav: 'docs',
        footerCopyright: '© 2026 Michael Schäfer, Schäfer Services',
      }));
  });

  // GET /docs/:category/:slug
  fastify.get('/docs/:category/:slug', async (req, reply) => {
    const params = req.params as { category: string; slug: string };
    const query = (req.query || {}) as Record<string, string | undefined>;
    const { category, slug } = params;
    const format = query.format;
    const article = getArticle(category, slug);
    if (!article) return reply.code(404).send({ error: 'article_not_found' });

    // Link-Header für Alternative Formate
    reply.header('Link', [
      `</docs/${category}/${slug}?format=text>; rel="alternate"; type="text/plain"`,
      `</docs/${category}/${slug}?format=json>; rel="alternate"; type="application/json"`,
      `</docs/${category}/${slug}?format=llm>; rel="alternate"; title="LLM-optimized"`,
    ].join(', '));

    // Markdown / Plain-Text
    if (format === 'text') {
      return reply
        .header('Content-Type', 'text/plain; charset=utf-8')
        .send(article.markdown);
    }

    // LLM-optimierter Text
    if (format === 'llm') {
      return reply
        .header('Content-Type', 'text/plain; charset=utf-8')
        .send(article.llm_text);
    }

    // JSON
    if (format === 'json') {
      return reply.send({
        title: article.title,
        slug: article.slug,
        category: article.category,
        summary: article.summary,
        audience: article.audience,
        tags: article.tags,
        difficulty: article.difficulty,
        updated: article.updated,
        word_count: article.word_count,
        read_minutes: article.read_minutes,
        llm_context: article.llm_context,
        content_markdown: article.markdown,
        content_html: article.html,
        urls: {
          html: `/docs/${category}/${slug}`,
          text: `/docs/${category}/${slug}?format=text`,
          json: `/docs/${category}/${slug}?format=json`,
          llm:  `/docs/${category}/${slug}?format=llm`,
        },
      });
    }

    // Standard: HTML-Artikel-Seite
    return reply
      .header('Content-Type', 'text/html; charset=utf-8')
      .send(buildPage({
        lang: 'en',
        title: `${article.title} — Synapse Docs`,
        metaDescription: article.summary,
        bodyHTML: buildArticlePage(article),
        activeNav: 'docs',
        footerCopyright: '© 2026 Michael Schäfer, Schäfer Services',
      }));
  });
}

// ─── HTML-Builder-Funktionen ──────────────────────────────────────────────────

function escapeHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildDocsIndex(): string {
  const categories = getAllCategories();
  const total = getAllArticles().length;

  const catCards = categories.map(cat => {
    const articles = getAllArticles().filter(a => a.category === cat.slug);
    const articleLinks = articles.slice(0, 5).map(a =>
      `<li><a href="/docs/${cat.slug}/${a.slug}">${escapeHtml(a.title)}</a></li>`
    ).join('');
    const more = articles.length > 5
      ? `<li class="muted"><a href="/docs/${cat.slug}">+${articles.length - 5} more</a></li>`
      : '';
    return `
    <div class="doc-card">
      <div class="doc-card-header">
        <span class="doc-icon">${cat.icon}</span>
        <div>
          <h2 class="doc-card-title"><a href="/docs/${cat.slug}">${escapeHtml(cat.title)}</a></h2>
          <p class="doc-card-desc">${escapeHtml(cat.description)}</p>
        </div>
      </div>
      <ul class="doc-article-list">${articleLinks}${more}</ul>
    </div>`;
  }).join('\n');

  return `
<nav class="doc-breadcrumb" aria-label="breadcrumb">
  <a href="/">Synapse</a> › Docs
</nav>

<h1>📚 Synapse Documentation</h1>
<p class="muted">${total} articles · <a href="/docs?format=json">JSON Index</a> · <a href="/docs?format=text&scope=all">Plain Text (all)</a></p>

<div class="doc-llm-hint">
  <strong>🤖 LLM-Agenten:</strong> Alle Artikel sind als Plain-Text verfügbar.
  Hänge <code>?format=text</code> an jede URL an.
  Für den kompletten Kontext-Dump: <code>GET /docs?format=text&scope=all</code>
</div>

<div class="doc-search-bar">
  <form action="/docs/search" method="get">
    <input type="text" name="q" placeholder="Dokumentation durchsuchen…" class="doc-search-input">
    <button type="submit" class="doc-search-btn">Suchen</button>
  </form>
</div>

<div class="doc-grid">
  ${catCards}
</div>`;
}

function buildCategoryPage(cat: CategoryMeta, articles: DocArticle[]): string {
  const list = articles.map(a => `
    <div class="doc-article-item">
      <div class="doc-article-meta">
        ${a.difficulty ? `<span class="badge badge-${a.difficulty}">${a.difficulty}</span>` : ''}
        ${a.audience.includes('llm') ? '<span class="badge badge-llm">🤖 LLM</span>' : ''}
        <span class="muted">${a.read_minutes} min</span>
      </div>
      <h3><a href="/docs/${cat.slug}/${a.slug}">${escapeHtml(a.title)}</a></h3>
      <p class="muted">${escapeHtml(a.summary)}</p>
      <div class="doc-format-links">
        <a href="/docs/${cat.slug}/${a.slug}?format=text" class="format-link">text</a>
        <a href="/docs/${cat.slug}/${a.slug}?format=json" class="format-link">json</a>
        <a href="/docs/${cat.slug}/${a.slug}?format=llm" class="format-link">llm</a>
      </div>
    </div>`
  ).join('\n');

  return `
<nav class="doc-breadcrumb">
  <a href="/">Synapse</a> › <a href="/docs">Docs</a> › ${cat.icon} ${escapeHtml(cat.title)}
</nav>
<h1>${cat.icon} ${escapeHtml(cat.title)}</h1>
<p class="muted">${escapeHtml(cat.description)}</p>
<div class="doc-article-list-full">${list}</div>`;
}

function buildArticlePage(article: DocArticle): string {
  const cat = getAllCategories().find(c => c.slug === article.category);

  // JSON-LD für LLM-Crawler
  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'TechArticle',
    name: article.title,
    description: article.summary,
    keywords: article.tags.join(', '),
    audience: article.audience,
    dateModified: article.updated,
    url: `https://synapse.schaefer.zone/docs/${article.category}/${article.slug}`,
  });

  return `
<script type="application/ld+json">${jsonLd}</script>

<nav class="doc-breadcrumb">
  <a href="/">Synapse</a> › <a href="/docs">Docs</a> ›
  <a href="/docs/${article.category}">${cat?.icon} ${escapeHtml(cat?.title || '')}</a> ›
  ${escapeHtml(article.title)}
</nav>

<div class="doc-article-header">
  <h1>${escapeHtml(article.title)}</h1>
  <div class="doc-article-meta">
    ${article.difficulty ? `<span class="badge badge-${article.difficulty}">${article.difficulty}</span>` : ''}
    ${article.audience.includes('llm') ? '<span class="badge badge-llm">🤖 LLM-freundlich</span>' : ''}
    <span class="muted">${article.read_minutes} min · ${article.word_count} words</span>
    ${article.updated ? `<span class="muted">Aktualisiert: ${escapeHtml(article.updated)}</span>` : ''}
  </div>
  <p class="doc-summary">${escapeHtml(article.summary)}</p>
  <div class="doc-format-links">
    <span class="muted">Diesen Artikel lesen als:</span>
    <a href="?format=text">📄 Plain Text</a>
    <a href="?format=json">⚡ JSON</a>
    <a href="?format=llm">🤖 LLM-Format</a>
  </div>
</div>

<hr>

<div class="doc-content">
  ${article.html}
</div>

<hr>

<div class="doc-nav-footer">
  <a href="/docs/${article.category}" class="btn-secondary">← Zurück zu ${escapeHtml(cat?.title || '')}</a>
</div>`;
}

function buildSearchResults(query: string, results: Array<{ title: string; category: string; slug: string; summary: string; url: string; excerpt: string }>): string {
  if (results.length === 0) {
    return `
<h1>Suche: "${escapeHtml(query)}"</h1>
<p class="muted">Keine Ergebnisse gefunden.</p>
<p><a href="/docs">← Zurück zur Dokumentation</a></p>`;
  }

  const items = results.map(r => `
    <div class="doc-article-item">
      <span class="muted">${escapeHtml(r.category)}</span>
      <h3><a href="${r.url}">${escapeHtml(r.title)}</a></h3>
      <p class="muted">${escapeHtml(r.summary)}</p>
      <p class="doc-excerpt">${escapeHtml(r.excerpt)}…</p>
    </div>`).join('\n');

  return `
<h1>Suche: "${escapeHtml(query)}"</h1>
<p class="muted">${results.length} Ergebnisse</p>
<div class="doc-article-list-full">${items}</div>`;
}

export default docsRoutes;
