/**
 * docs.ts — Synapse Documentation Route (i18n-enabled)
 *
 * Urheber / Creator: Michael Schäfer, Schäfer Services
 *
 * Stellt Dokumentation für Menschen (HTML) und LLMs (JSON/Text) in 20 Sprachen bereit.
 */

import type { FastifyInstance, FastifyRequest } from 'fastify';
import { buildPage } from './web-layout.js';
import {
  getAllCategories, getArticle, getAllArticles, searchArticles,
  getCategoryTitle, getCategoryDescription, hasTranslation,
  getAvailableLangs, normalizeLang, isSupportedLang, DEFAULT_LANG,
  SUPPORTED_LANGS,
  type DocArticle, type CategoryMeta,
} from '../lib/docs-loader.js';
import { docsT, docsLangName } from '../lib/docs-i18n.js';

const FOOTER_COPYRIGHT = '© 2026 Michael Schäfer, Schäfer Services';

// ─── Spracherkennung ─────────────────────────────────────────────────────────

function detectDocsLang(req: FastifyRequest): string {
  const queryLang = (req.query as any)?.lang;
  if (typeof queryLang === 'string' && isSupportedLang(queryLang)) {
    return queryLang;
  }
  const cookieLang = (req as any).cookies?.['synapse_lang'];
  if (typeof cookieLang === 'string' && isSupportedLang(cookieLang)) {
    return cookieLang;
  }
  const acceptLang = req.headers['accept-language'] || '';
  const browserLang = acceptLang.split(',')[0]?.split('-')[0]?.toLowerCase();
  if (typeof browserLang === 'string' && isSupportedLang(browserLang)) {
    return browserLang;
  }
  return DEFAULT_LANG;
}

// ─── Routen-Registrierung ────────────────────────────────────────────────────

export async function docsRoutes(fastify: FastifyInstance) {

  // ─── GET /docs/translations?format=json — Übersetzungs-Abdeckung ─────────
  fastify.get('/docs/translations', async (req, reply) => {
    const query = (req.query || {}) as Record<string, string | undefined>;
    if (query.format !== 'json') {
      return reply.code(400).send({ error: 'only ?format=json is supported' });
    }
    const categories = getAllCategories();
    const report: Record<string, any> = {};
    for (const lang of SUPPORTED_LANGS) {
      const langReport: Record<string, any> = { categories: {} };
      let totalTranslated = 0;
      let totalArticles = 0;
      for (const cat of categories) {
        const slugs = cat.articles;
        const translatedSlugs = slugs.filter(s => hasTranslation(cat.slug, s, lang));
        langReport.categories[cat.slug] = {
          total: slugs.length,
          translated: translatedSlugs.length,
          missing: slugs.filter(s => !hasTranslation(cat.slug, s, lang)),
        };
        totalTranslated += translatedSlugs.length;
        totalArticles += slugs.length;
      }
      langReport.total = totalArticles;
      langReport.translated = totalTranslated;
      langReport.coverage_pct = totalArticles === 0 ? 100 : Math.round((totalTranslated / totalArticles) * 100);
      report[lang] = langReport;
    }
    return reply.send({ languages: report, available_langs: getAvailableLangs() });
  });

  // ─── GET /docs — Index ────────────────────────────────────────────────────
  fastify.get('/docs', async (req, reply) => {
    const query = (req.query || {}) as Record<string, string | undefined>;
    const format = query.format;
    const scope = query.scope;
    const lang = detectDocsLang(req);

    // JSON-Index — akzeptiert ?lang= für lokalisierte Titel/Zusammenfassungen
    if (format === 'json') {
      const categories = getAllCategories().map(cat => {
        const title = getCategoryTitle(cat, lang);
        const description = getCategoryDescription(cat, lang);
        return {
          slug: cat.slug,
          title,
          icon: cat.icon,
          description,
          order: cat.order,
          articles: getAllArticles(lang)
            .filter(a => a.category === cat.slug)
            .map(a => ({
              title: a.title, slug: a.slug, summary: a.summary,
              audience: a.audience, tags: a.tags, difficulty: a.difficulty,
              updated: a.updated, word_count: a.word_count, read_minutes: a.read_minutes,
              lang: a.lang, translated: a.translated,
              url: `/docs/${a.category}/${a.slug}`,
              api_url: `/docs/${a.category}/${a.slug}?format=json`,
              llm_url: `/docs/${a.category}/${a.slug}?format=llm`,
            })),
        };
      });
      return reply
        .header('Content-Type', 'application/json')
        .send({
          categories,
          total_articles: getAllArticles(lang).length,
          lang,
          available_langs: getAvailableLangs(),
        });
    }

    // Plain-Text-Dump aller Artikel (für LLM-Kontext). Lokalisiert bei ?lang=.
    if (format === 'text' && scope === 'all') {
      const lines: string[] = [
        docsT(lang, 'docs.api_index_heading'),
        docsT(lang, 'docs.api_index_generated', { date: new Date().toISOString() }),
        docsT(lang, 'docs.api_index_total', { count: String(getAllArticles(lang).length) }),
        '',
        docsT(lang, 'docs.api_index_intro'),
        'Base URL: https://synapse.schaefer.zone',
        `Language: ${lang}`,
        '',
        '='.repeat(72),
        '',
      ];
      for (const cat of getAllCategories()) {
        const title = getCategoryTitle(cat, lang).toUpperCase();
        lines.push(docsT(lang, 'docs.api_index_category', { title }));
        lines.push(getCategoryDescription(cat, lang));
        lines.push('');
        for (const article of getAllArticles(lang).filter(a => a.category === cat.slug)) {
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
        lang,
        title: docsT(lang, 'docs.title'),
        metaDescription: docsT(lang, 'docs.api_index_intro'),
        bodyHTML: buildDocsIndex(lang),
        activeNav: 'docs',
        footerCopyright: FOOTER_COPYRIGHT,
      }));
  });

  // ─── GET /docs/search ─────────────────────────────────────────────────────
  fastify.get('/docs/search', async (req, reply) => {
    const query = (req.query || {}) as Record<string, string | undefined>;
    const q = query.q || '';
    const format = query.format;
    const lang = detectDocsLang(req);
    if (!q) return reply.code(400).send({ error: 'missing_query', message: 'Use ?q=your+search+term' });

    const results = searchArticles(q, lang).map(a => ({
      title: a.title, category: a.category, slug: a.slug, summary: a.summary,
      url: `/docs/${a.category}/${a.slug}`,
      excerpt: a.markdown.substring(0, 300).replace(/\n/g, ' '),
      translated: a.translated,
    }));

    if (format === 'json') {
      return reply.send({ query: q, lang, results, count: results.length });
    }

    return reply
      .header('Content-Type', 'text/html; charset=utf-8')
      .send(buildPage({
        lang,
        title: `${docsT(lang, 'docs.search_results', { query: q })} — Synapse`,
        metaDescription: docsT(lang, 'docs.search_results', { query: q }),
        bodyHTML: buildSearchResults(q, results, lang),
        activeNav: 'docs',
        footerCopyright: FOOTER_COPYRIGHT,
      }));
  });

  // ─── GET /docs/:category ──────────────────────────────────────────────────
  fastify.get('/docs/:category', async (req, reply) => {
    const params = req.params as { category: string };
    const query = (req.query || {}) as Record<string, string | undefined>;
    const category = params.category;
    const format = query.format;
    const lang = detectDocsLang(req);
    const cat = getAllCategories().find(c => c.slug === category);
    if (!cat) return reply.code(404).send({ error: 'category_not_found' });

    const articles = getAllArticles(lang).filter(a => a.category === category);

    if (format === 'json') {
      return reply.send({
        category: {
          slug: cat.slug,
          title: getCategoryTitle(cat, lang),
          icon: cat.icon,
          description: getCategoryDescription(cat, lang),
          order: cat.order,
        },
        lang,
        articles: articles.map(a => ({
          title: a.title, slug: a.slug, summary: a.summary,
          url: `/docs/${a.category}/${a.slug}`, translated: a.translated,
        })),
      });
    }

    return reply
      .header('Content-Type', 'text/html; charset=utf-8')
      .send(buildPage({
        lang,
        title: `${getCategoryTitle(cat, lang)} — Synapse`,
        metaDescription: getCategoryDescription(cat, lang),
        bodyHTML: buildCategoryPage(cat, articles, lang),
        activeNav: 'docs',
        footerCopyright: FOOTER_COPYRIGHT,
      }));
  });

  // ─── GET /docs/:category/:slug ────────────────────────────────────────────
  fastify.get('/docs/:category/:slug', async (req, reply) => {
    const params = req.params as { category: string; slug: string };
    const query = (req.query || {}) as Record<string, string | undefined>;
    const { category, slug } = params;
    const format = query.format;
    const lang = detectDocsLang(req);
    const article = getArticle(category, slug, lang);
    if (!article) return reply.code(404).send({ error: 'article_not_found' });

    // Link-Header für alternative Formate + Sprachen
    const altLangs = SUPPORTED_LANGS
      .filter(l => l !== lang && hasTranslation(category, slug, l))
      .map(l => `</docs/${category}/${slug}?lang=${l}>; rel="alternate"; hreflang="${l}"`)
      .join(', ');
    const links = [
      `</docs/${category}/${slug}?format=text>; rel="alternate"; type="text/plain"`,
      `</docs/${category}/${slug}?format=json>; rel="alternate"; type="application/json"`,
      `</docs/${category}/${slug}?format=llm>; rel="alternate"; title="LLM-optimized"`,
    ];
    if (altLangs) links.push(altLangs);
    reply.header('Link', links.join(', '));

    if (format === 'text') {
      return reply
        .header('Content-Type', 'text/plain; charset=utf-8')
        .header('Content-Language', article.lang)
        .send(article.markdown);
    }

    if (format === 'llm') {
      return reply
        .header('Content-Type', 'text/plain; charset=utf-8')
        .header('Content-Language', article.lang)
        .send(article.llm_text);
    }

    if (format === 'json') {
      return reply.send({
        title: article.title, slug: article.slug, category: article.category,
        summary: article.summary, audience: article.audience, tags: article.tags,
        difficulty: article.difficulty, updated: article.updated,
        word_count: article.word_count, read_minutes: article.read_minutes,
        llm_context: article.llm_context,
        lang: article.lang, translated: article.translated, requested_lang: lang,
        content_markdown: article.markdown, content_html: article.html,
        urls: {
          html: `/docs/${category}/${slug}`,
          text: `/docs/${category}/${slug}?format=text`,
          json: `/docs/${category}/${slug}?format=json`,
          llm:  `/docs/${category}/${slug}?format=llm`,
        },
        translations_available: SUPPORTED_LANGS.filter(l => hasTranslation(category, slug, l)),
      });
    }

    // Standard: HTML-Artikel-Seite
    const cat = getAllCategories().find(c => c.slug === article.category);
    return reply
      .header('Content-Type', 'text/html; charset=utf-8')
      .send(buildPage({
        lang,
        title: `${article.title} — Synapse`,
        metaDescription: article.summary,
        bodyHTML: buildArticlePage(article, cat, lang),
        activeNav: 'docs',
        footerCopyright: FOOTER_COPYRIGHT,
      }));
  });
}

// ─── HTML-Builder ────────────────────────────────────────────────────────────

function escapeHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildLangSwitcher(currentLang: string): string {
  const available = getAvailableLangs();
  const top = ['en', 'zh', 'hi', 'es', 'fr', 'ar', 'pt', 'ru', 'ja', 'de'];
  const other = SUPPORTED_LANGS.filter(l => !top.includes(l));
  const orderedAvailable = [...top, ...other].filter(l => available.includes(l));

  const options = orderedAvailable.map(code => {
    const active = code === currentLang;
    return `<a href="javascript:void(0)" onclick="setDocsLang('${code}')"
               style="display:block;padding:6px 12px;border-radius:4px;color:${active ? 'var(--acc)' : 'var(--fg)'};text-decoration:none;font-size:0.9em;cursor:pointer;background:${active ? '#1a2030' : 'transparent'}">
               ${active ? '✓ ' : ''}${docsLangName(code)}
            </a>`;
  }).join('');

  return `
  <div class="lang-selector" style="position:relative;display:inline-block;float:right">
    <button type="button" class="lang-btn"
            style="background:transparent;border:1px solid #232834;color:var(--muted);padding:6px 10px;border-radius:6px;cursor:pointer;font-size:0.9em;display:flex;align-items:center;gap:6px">
      <span style="font-size:1.1em">🌐</span>
      <span>${docsLangName(currentLang)}</span>
      <span style="font-size:0.7em">▼</span>
    </button>
    <div id="docs-lang-dropdown" class="lang-dropdown"
         style="display:none;position:absolute;right:0;top:100%;margin-top:4px;background:#11141c;border:1px solid #232834;border-radius:8px;padding:8px;min-width:200px;max-height:400px;overflow-y:auto;z-index:1000;box-shadow:0 4px 12px rgba(0,0,0,0.5)">
      ${options}
    </div>
  </div>
  <script>
    function setDocsLang(code) {
      document.cookie = 'synapse_lang=' + code + ';path=/;max-age=2592000;SameSite=Lax';
      try { localStorage.setItem('synapse_lang', code); } catch(e) {}
      var url = new URL(window.location.href);
      url.searchParams.set('lang', code);
      window.location.href = url.toString();
    }
    document.addEventListener('DOMContentLoaded', function() {
      var btn = document.querySelector('.lang-btn');
      var dd = document.getElementById('docs-lang-dropdown');
      if (btn && dd) {
        btn.addEventListener('click', function(e) {
          e.stopPropagation();
          dd.style.display = dd.style.display === 'none' ? 'block' : 'none';
        });
        document.addEventListener('click', function() { dd.style.display = 'none'; });
      }
    });
  </script>`;
}

function buildDocsIndex(lang: string): string {
  const categories = getAllCategories();
  const total = getAllArticles(lang).length;
  const jsonLink = `<a href="/docs?format=json&lang=${lang}">${escapeHtml(docsT(lang, 'docs.json_index'))}</a>`;
  const textLink = `<a href="/docs?format=text&scope=all&lang=${lang}">${escapeHtml(docsT(lang, 'docs.plain_text_all'))}</a>`;

  const catCards = categories.map(cat => {
    const articles = getAllArticles(lang).filter(a => a.category === cat.slug);
    const title = getCategoryTitle(cat, lang);
    const description = getCategoryDescription(cat, lang);
    const articleLinks = articles.slice(0, 5).map(a => {
      const translatedBadge = a.translated ? '' : ' <span class="muted" title="English fallback">🇬🇧</span>';
      return `<li><a href="/docs/${cat.slug}/${a.slug}?lang=${lang}">${escapeHtml(a.title)}</a>${translatedBadge}</li>`;
    }).join('');
    const more = articles.length > 5
      ? `<li class="muted"><a href="/docs/${cat.slug}?lang=${lang}">${docsT(lang, 'docs.more', { count: String(articles.length - 5) })}</a></li>`
      : '';
    return `
    <div class="doc-card">
      <div class="doc-card-header">
        <span class="doc-icon">${cat.icon}</span>
        <div>
          <h2 class="doc-card-title"><a href="/docs/${cat.slug}?lang=${lang}">${escapeHtml(title)}</a></h2>
          <p class="doc-card-desc">${escapeHtml(description)}</p>
        </div>
      </div>
      <ul class="doc-article-list">${articleLinks}${more}</ul>
    </div>`;
  }).join('\n');

  return `
${buildLangSwitcher(lang)}
<nav class="doc-breadcrumb" aria-label="breadcrumb">
  <a href="/">Synapse</a> › ${escapeHtml(docsT(lang, 'docs.breadcrumb_docs'))}
</nav>

<h1>${docsT(lang, 'docs.title')}</h1>
<p class="muted">${docsT(lang, 'docs.subtitle', { total: String(total), json_link: jsonLink, text_link: textLink })}</p>

<div class="doc-llm-hint">
  ${docsT(lang, 'docs.llm_hint')}
</div>

<div class="doc-search-bar">
  <form action="/docs/search" method="get">
    <input type="hidden" name="lang" value="${lang}">
    <input type="text" name="q" placeholder="${escapeHtml(docsT(lang, 'docs.search_placeholder'))}" class="doc-search-input">
    <button type="submit" class="doc-search-btn">${escapeHtml(docsT(lang, 'docs.search_button'))}</button>
  </form>
</div>

<div class="doc-grid">
  ${catCards}
</div>`;
}

function buildCategoryPage(cat: CategoryMeta, articles: DocArticle[], lang: string): string {
  const title = getCategoryTitle(cat, lang);
  const description = getCategoryDescription(cat, lang);
  const list = articles.map(a => {
    const translatedBadge = a.translated ? '' : ' <span class="muted" title="English fallback">🇬🇧</span>';
    return `
    <div class="doc-article-item">
      <div class="doc-article-meta">
        ${a.difficulty ? `<span class="badge badge-${a.difficulty}">${a.difficulty}</span>` : ''}
        ${a.audience.includes('llm') ? '<span class="badge badge-llm">🤖 LLM</span>' : ''}
        <span class="muted">${a.read_minutes} ${docsT(lang, 'docs.min')}</span>
        ${translatedBadge}
      </div>
      <h3><a href="/docs/${cat.slug}/${a.slug}?lang=${lang}">${escapeHtml(a.title)}</a></h3>
      <p class="muted">${escapeHtml(a.summary)}</p>
      <div class="doc-format-links">
        <a href="/docs/${cat.slug}/${a.slug}?format=text&lang=${lang}" class="format-link">text</a>
        <a href="/docs/${cat.slug}/${a.slug}?format=json&lang=${lang}" class="format-link">json</a>
        <a href="/docs/${cat.slug}/${a.slug}?format=llm&lang=${lang}" class="format-link">llm</a>
      </div>
    </div>`;
  }).join('\n');

  return `
${buildLangSwitcher(lang)}
<nav class="doc-breadcrumb">
  <a href="/">Synapse</a> › <a href="/docs?lang=${lang}">${escapeHtml(docsT(lang, 'docs.breadcrumb_docs'))}</a> › ${cat.icon} ${escapeHtml(title)}
</nav>
<h1>${cat.icon} ${escapeHtml(title)}</h1>
<p class="muted">${escapeHtml(description)}</p>
<div class="doc-article-list-full">${list}</div>`;
}

function buildArticlePage(article: DocArticle, cat: CategoryMeta | undefined, lang: string): string {
  const catTitle = cat ? getCategoryTitle(cat, lang) : article.category;
  const catIcon = cat?.icon || '';

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'TechArticle',
    name: article.title,
    description: article.summary,
    keywords: article.tags.join(', '),
    audience: article.audience,
    dateModified: article.updated,
    inLanguage: article.lang,
    url: `https://synapse.schaefer.zone/docs/${article.category}/${article.slug}`,
  });

  const translationBanner = !article.translated
    ? `<div class="callout callout-warn">${docsT(lang, 'docs.translation_unavailable', { lang: docsLangName(lang) })}</div>`
    : '';

  const translations = SUPPORTED_LANGS.filter(l => hasTranslation(article.category, article.slug, l));
  const translationsList = translations.length > 1
    ? `<div class="doc-translations">
         <span class="muted">${escapeHtml(docsT(lang, 'docs.lang_switcher_title'))}:</span>
         ${translations.map(l => `<a href="/docs/${article.category}/${article.slug}?lang=${l}" style="margin:0 6px;${l === lang ? 'font-weight:bold' : ''}">${docsLangName(l)}</a>`).join('')}
       </div>`
    : '';

  return `
${buildLangSwitcher(lang)}
<script type="application/ld+json">${jsonLd}</script>

<nav class="doc-breadcrumb">
  <a href="/">Synapse</a> › <a href="/docs?lang=${lang}">${escapeHtml(docsT(lang, 'docs.breadcrumb_docs'))}</a> ›
  <a href="/docs/${article.category}?lang=${lang}">${catIcon} ${escapeHtml(catTitle)}</a> ›
  ${escapeHtml(article.title)}
</nav>

${translationBanner}

<div class="doc-article-header">
  <h1>${escapeHtml(article.title)}</h1>
  <div class="doc-article-meta">
    ${article.difficulty ? `<span class="badge badge-${article.difficulty}">${article.difficulty}</span>` : ''}
    ${article.audience.includes('llm') ? `<span class="badge badge-llm">${docsT(lang, 'docs.llm_friendly')}</span>` : ''}
    <span class="muted">${article.read_minutes} ${docsT(lang, 'docs.min')} · ${article.word_count} ${docsT(lang, 'docs.words')}</span>
    ${article.updated ? `<span class="muted">${escapeHtml(docsT(lang, 'docs.updated'))} ${escapeHtml(article.updated)}</span>` : ''}
    <span class="muted">${docsLangName(article.lang)}</span>
  </div>
  <p class="doc-summary">${escapeHtml(article.summary)}</p>
  <div class="doc-format-links">
    <span class="muted">${escapeHtml(docsT(lang, 'docs.read_as'))}</span>
    <a href="?format=text&lang=${lang}">${docsT(lang, 'docs.plain_text')}</a>
    <a href="?format=json&lang=${lang}">${docsT(lang, 'docs.json')}</a>
    <a href="?format=llm&lang=${lang}">${docsT(lang, 'docs.llm_format')}</a>
  </div>
  ${translationsList}
</div>

<hr>

<div class="doc-content">
  ${article.html}
</div>

<hr>

<div class="doc-nav-footer">
  <a href="/docs/${article.category}?lang=${lang}" class="btn-secondary">${docsT(lang, 'docs.back_to_category', { category: escapeHtml(catTitle) })}</a>
</div>`;
}

function buildSearchResults(query: string, results: Array<{ title: string; category: string; slug: string; summary: string; url: string; excerpt: string; translated: boolean }>, lang: string): string {
  if (results.length === 0) {
    return `
${buildLangSwitcher(lang)}
<h1>${docsT(lang, 'docs.search_results', { query: escapeHtml(query) })}</h1>
<p class="muted">${escapeHtml(docsT(lang, 'docs.search_no_results'))}</p>
<p><a href="/docs?lang=${lang}">${escapeHtml(docsT(lang, 'docs.back_to_docs'))}</a></p>`;
  }

  const items = results.map(r => {
    const badge = r.translated ? '' : ' <span class="muted" title="English fallback">🇬🇧</span>';
    return `
    <div class="doc-article-item">
      <span class="muted">${escapeHtml(r.category)}</span>${badge}
      <h3><a href="${r.url}?lang=${lang}">${escapeHtml(r.title)}</a></h3>
      <p class="muted">${escapeHtml(r.summary)}</p>
      <p class="doc-excerpt">${escapeHtml(r.excerpt)}…</p>
    </div>`;
  }).join('\n');

  return `
${buildLangSwitcher(lang)}
<h1>${docsT(lang, 'docs.search_results', { query: escapeHtml(query) })}</h1>
<p class="muted">${docsT(lang, 'docs.search_results_count', { count: String(results.length) })}</p>
<div class="doc-article-list-full">${items}</div>`;
}

export default docsRoutes;
