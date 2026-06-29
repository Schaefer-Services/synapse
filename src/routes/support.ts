/**
 * GET /support — Synapse Chat support page with FAQ, contact info,
 * and resource links.
 *
 * Multi-language (20 languages). Language is resolved from
 * ?lang= query param > Accept-Language header > 'en'.
 *
 * Design matches the /human landing page.
 *
 * Content source: src/routes/i18n/<lang>.ts → `support` export.
 */
import type { FastifyInstance } from 'fastify';
import { getTranslation, type PageName } from './i18n/index.js';
import { buildPage, resolveLang } from './web-layout.js';

const PAGE: PageName = 'support';

export default async function (app: FastifyInstance) {
  app.get('/support', { compress: false }, async (req, reply) => {
    const queryLang = (req.query as any)?.lang;
    const acceptLang = req.headers['accept-language'] || '';
    const lang = resolveLang(queryLang, acceptLang);

    const t = getTranslation(PAGE, lang);

    // FAQ items — first one is open by default (matches the source HTML)
    const faqItems = [
      { q: t.faq1_q, a: t.faq1_a, open: true },
      { q: t.faq2_q, a: t.faq2_a, open: false },
      { q: t.faq3_q, a: t.faq3_a, open: false },
      { q: t.faq4_q, a: t.faq4_a, open: false },
      { q: t.faq5_q, a: t.faq5_a, open: false },
      { q: t.faq6_q, a: t.faq6_a, open: false },
      { q: t.faq7_q, a: t.faq7_a, open: false },
      { q: t.faq8_q, a: t.faq8_a, open: false },
      { q: t.faq9_q, a: t.faq9_a, open: false },
      { q: t.faq10_q, a: t.faq10_a, open: false },
    ];

    const faqHTML = faqItems.map(item => `
      <details class="faq-item"${item.open ? ' open' : ''}>
        <summary>${item.q}</summary>
        <div class="faq-answer">${item.a}</div>
      </details>
    `).join('');

    const bodyHTML = `
      <h1>${t.h1}</h1>
      <p class="lead">${t.lead}</p>

      <div class="card">
        <h2>${t.contact_h2}</h2>
        <p>${t.contact_intro}</p>
        <div class="contact-methods">
          <div class="contact-method">
            <div class="label">${t.contact_email_label}</div>
            <div class="value"><a href="mailto:synapse@schaefer.zone">${t.contact_email_value}</a></div>
          </div>
          <div class="contact-method">
            <div class="label">${t.contact_web_label}</div>
            <div class="value"><a href="https://synapse.schaefer.zone">${t.contact_web_value}</a></div>
          </div>
          <div class="contact-method">
            <div class="label">${t.contact_source_label}</div>
            <div class="value"><a href="https://gitlab.com/schaefer-services/synapse-chat">${t.contact_source_value}</a></div>
          </div>
        </div>
      </div>

      <h2>${t.faq_h2}</h2>
      ${faqHTML}

      <h2>${t.resources_h2}</h2>
      <div class="resources">
        <a href="https://synapse.schaefer.zone" class="resource" rel="noopener">
          <div class="title">${t.res1_t}</div>
          <div class="desc">${t.res1_d}</div>
        </a>
        <a href="https://gitlab.com/schaefer-services/synapse-chat" class="resource" rel="noopener">
          <div class="title">${t.res2_t}</div>
          <div class="desc">${t.res2_d}</div>
        </a>
        <a href="/privacy" class="resource">
          <div class="title">${t.res3_t}</div>
          <div class="desc">${t.res3_d}</div>
        </a>
        <a href="mailto:synapse@schaefer.zone" class="resource">
          <div class="title">${t.res4_t}</div>
          <div class="desc">${t.res4_d}</div>
        </a>
      </div>
    `;

    const html = buildPage({
      lang,
      title: t.title,
      metaDescription: t.meta_description,
      bodyHTML,
      activeNav: 'support',
      footerCopyright: t.footer_copyright,
    });

    // CRITICAL: Disable compression — production nginx gzip filter returns
    // 0-byte bodies for this HTML route. no-transform tells proxies to pass
    // the raw HTML untouched.
    reply.header('Cache-Control', 'no-cache, no-transform');
    reply.type('text/html; charset=utf-8').send(html);
  });
}
