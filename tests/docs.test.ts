/**
 * Tests für alle /docs Routen.
 *
 * docs.ts Routes:
 *   GET /docs                              → HTML index (default)
 *   GET /docs?format=json                  → JSON index
 *   GET /docs?format=text&scope=all        → Alle Artikel als Text
 *   GET /docs/search?q=...                 → Suche
 *   GET /docs/:category                    → Kategorie-Seite
 *   GET /docs/:category/:slug              → Artikel-Seite
 *   GET /docs/:category/:slug?format=json  → Artikel als JSON
 *   GET /docs/:category/:slug?format=text  → Artikel als Markdown
 *   GET /docs/:category/:slug?format=llm   → LLM-optimiert
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import fastifyStatic from '@fastify/static';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ trustProxy: true });
  await app.register(cookie, { secret: process.env.JWT_SECRET || 'test-secret' });
  await app.register(formbody);

  // Static plugin is required because docs.ts uses reply.header for Cache-Control
  // and the onSend hook checks for content-type text/html
  try {
    await app.register(fastifyStatic, {
      root: resolve(__dirname, '..', 'public'),
      prefix: '/static/',
      decorateReply: false,
    });
  } catch {
    // static dir may not exist in test env — that's OK, tests don't fetch static
  }

  const docsRoute = (await import('../src/routes/docs.js')).default;
  await app.register(docsRoute);

  return app;
}

describe('GET /docs (HTML index)', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 with HTML content', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toContain('Synapse Documentation');
  });

  it('lists categories in HTML', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs' });
    // Categories should include at least one of these
    expect(res.body).toMatch(/Getting Started|API Reference|MCP Integration|Administration/);
  });

  it('shows article count', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs' });
    // Should mention "X articles"
    expect(res.body).toMatch(/\d+\s+articles?/);
  });
});

describe('GET /docs?format=json', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 with JSON content-type', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs?format=json' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/json');
  });

  it('returns array of categories with articles', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs?format=json' });
    const data = res.json();
    expect(Array.isArray(data.categories)).toBe(true);
    expect(data.categories.length).toBeGreaterThan(0);
    
    const firstCat = data.categories[0];
    expect(firstCat).toHaveProperty('slug');
    expect(firstCat).toHaveProperty('title');
    expect(firstCat).toHaveProperty('articles');
    expect(Array.isArray(firstCat.articles)).toBe(true);
  });

  it('each article has required fields', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs?format=json' });
    const data = res.json();
    const article = data.categories[0].articles[0];
    expect(article).toHaveProperty('title');
    expect(article).toHaveProperty('slug');
    expect(article).toHaveProperty('summary');
    expect(article).toHaveProperty('audience');
  });
});

describe('GET /docs?format=text&scope=all', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 with text/plain content', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs?format=text&scope=all' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/plain');
  });

  it('returns non-empty text with article titles', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs?format=text&scope=all' });
    expect(res.body.length).toBeGreaterThan(100);
    // Should contain at least one article heading
    expect(res.body).toMatch(/^#\s/m);
  });
});

describe('GET /docs/search', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 with JSON when format=json', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs/search?q=auth&format=json' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/json');
    const data = res.json();
    expect(data).toHaveProperty('query', 'auth');
    expect(data).toHaveProperty('results');
    expect(Array.isArray(data.results)).toBe(true);
  });

  it('returns 200 with HTML by default', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs/search?q=memory' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
  });

  it('handles empty query gracefully', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs/search?q=&format=json' });
    expect(res.statusCode).toBe(200);
    const data = res.json();
    expect(data.results).toEqual([]);
  });

  it('handles non-existent query', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs/search?q=nonexistent-term-xyz123&format=json' });
    expect(res.statusCode).toBe(200);
    expect(res.json().results).toEqual([]);
  });
});

describe('GET /docs/:category', () => {
  let app: FastifyInstance;
  beforeAll(async () => { app = await buildApp(); });
  afterAll(async () => { await app.close(); });

  it('returns 200 for valid category', async () => {
    // First get list of valid categories
    const indexRes = await app.inject({ method: 'GET', url: '/docs?format=json' });
    const firstCat = indexRes.json().categories[0].slug;
    
    const res = await app.inject({ method: 'GET', url: `/docs/${firstCat}` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toContain('Synapse');
  });

  it('returns 404 for non-existent category', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs/nonexistent-category-xyz' });
    expect(res.statusCode).toBe(404);
  });
});

describe('GET /docs/:category/:slug', () => {
  let app: FastifyInstance;
  let firstCat: string | null = null;
  let firstSlug: string | null = null;
  
  beforeAll(async () => {
    app = await buildApp();
    const indexRes = await app.inject({ method: 'GET', url: '/docs?format=json' });
    const data = indexRes.json();
    if (data.categories && data.categories.length > 0 && data.categories[0].articles.length > 0) {
      firstCat = data.categories[0].slug;
      firstSlug = data.categories[0].articles[0].slug;
    }
  });
  afterAll(async () => { await app.close(); });

  it('returns 200 with HTML for valid article', async () => {
    if (!firstCat || !firstSlug) return; // skip if no docs available
    const res = await app.inject({ method: 'GET', url: `/docs/${firstCat}/${firstSlug}` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
  });

  it('HTML contains article title', async () => {
    if (!firstCat || !firstSlug) return;
    const res = await app.inject({ method: 'GET', url: `/docs/${firstCat}/${firstSlug}` });
    expect(res.body).toMatch(/<h[12][^>]*>/);
  });

  it('returns 404 for non-existent article', async () => {
    if (!firstCat) return;
    const res = await app.inject({ method: 'GET', url: `/docs/${firstCat}/nonexistent-slug-xyz` });
    expect(res.statusCode).toBe(404);
  });

  it('returns 404 for non-existent category in URL', async () => {
    const res = await app.inject({ method: 'GET', url: '/docs/nonexistent-cat-xyz/some-slug' });
    expect(res.statusCode).toBe(404);
  });

  it('?format=json returns 200 with JSON article', async () => {
    if (!firstCat || !firstSlug) return;
    const res = await app.inject({ method: 'GET', url: `/docs/${firstCat}/${firstSlug}?format=json` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/json');
    const article = res.json();
    expect(article).toHaveProperty('title');
    expect(article).toHaveProperty('content');
  });

  it('?format=text returns 200 with text/plain article', async () => {
    if (!firstCat || !firstSlug) return;
    const res = await app.inject({ method: 'GET', url: `/docs/${firstCat}/${firstSlug}?format=text` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/plain');
    expect(res.body.length).toBeGreaterThan(0);
  });

  it('?format=llm returns 200 with text/plain LLM-optimized', async () => {
    if (!firstCat || !firstSlug) return;
    const res = await app.inject({ method: 'GET', url: `/docs/${firstCat}/${firstSlug}?format=llm` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/plain');
    expect(res.body.length).toBeGreaterThan(0);
  });
});
