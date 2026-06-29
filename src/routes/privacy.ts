/**
 * GET /privacy — Synapse Chat privacy policy (iOS / macOS version).
 *
 * Multi-language (20 languages). Language is resolved from
 * ?lang= query param > Accept-Language header > 'en'.
 *
 * Design matches the /human landing page (dark #0a0c10, accent #7c9cff,
 * sticky translucent header, language selector dropdown).
 *
 * Content source: src/routes/i18n/<lang>.ts → `privacy` export.
 */
import type { FastifyInstance } from 'fastify';
import { getTranslation, type PageName } from './i18n/index.js';
import { buildPage, resolveLang } from './web-layout.js';

const PAGE: PageName = 'privacy';

export default async function (app: FastifyInstance) {
  app.get('/privacy', { compress: false }, async (req, reply) => {
    const queryLang = (req.query as any)?.lang;
    const acceptLang = req.headers['accept-language'] || '';
    const lang = resolveLang(queryLang, acceptLang);

    const t = getTranslation(PAGE, lang);

    const bodyHTML = `
      <h1>${t.h1}</h1>
      <p class="lead">${t.lead}</p>

      <p>${t.intro}</p>

      <h2>${t.h2_responsible}</h2>
      <p>${t.responsible_body}</p>
      <p>${t.responsible_contact}</p>

      <h2>${t.h2_data_collected}</h2>

      <div class="card">
        <h3>${t.h3_account}</h3>
        <ul>
          <li>${t.account_email}</li>
          <li>${t.account_password}</li>
        </ul>
      </div>

      <div class="card">
        <h3>${t.h3_chat}</h3>
        <p>${t.chat_body}</p>
      </div>

      <div class="card">
        <h3>${t.h3_push}</h3>
        <p>${t.push_body}</p>
      </div>

      <div class="card">
        <h3>${t.h3_techmeta}</h3>
        <ul>
          <li>${t.techmeta_device}</li>
          <li>${t.techmeta_app}</li>
          <li>${t.techmeta_lastseen}</li>
        </ul>
      </div>

      <h2>${t.h2_not_collected}</h2>

      <div class="card success">
        <h3>${t.no_location_t}</h3>
        <p>${t.no_location_b}</p>
      </div>

      <div class="card success">
        <h3>${t.no_contacts_t}</h3>
        <p>${t.no_contacts_b}</p>
      </div>

      <div class="card success">
        <h3>${t.no_photos_t}</h3>
        <p>${t.no_photos_b}</p>
      </div>

      <div class="card success">
        <h3>${t.no_tracking_t}</h3>
        <p>${t.no_tracking_b}</p>
      </div>

      <div class="card success">
        <h3>${t.no_health_t}</h3>
        <p>${t.no_health_b}</p>
      </div>

      <h2>${t.h2_legal_basis}</h2>
      <ul>
        <li>${t.legal_b}</li>
        <li>${t.legal_f}</li>
        <li>${t.legal_a}</li>
      </ul>

      <h2>${t.h2_third_parties}</h2>
      <p>${t.third_intro}</p>
      <ul>
        <li>${t.third_apple}</li>
        <li>${t.third_law}</li>
      </ul>
      <p>${t.third_transfer}</p>

      <h2>${t.h2_retention}</h2>
      <p>${t.retention_body}</p>

      <h2>${t.h2_rights}</h2>
      <p>${t.rights_intro}</p>
      <ul>
        <li>${t.right_access}</li>
        <li>${t.right_rectification}</li>
        <li>${t.right_erasure}</li>
        <li>${t.right_restriction}</li>
        <li>${t.right_portability}</li>
        <li>${t.right_objection}</li>
        <li>${t.right_withdraw}</li>
      </ul>
      <p>${t.rights_contact}</p>

      <h2>${t.h2_complaint}</h2>
      <p>${t.complaint_body}</p>

      <h2>${t.h2_security}</h2>
      <p>${t.security_body}</p>

      <h2>${t.h2_changes}</h2>
      <p>${t.changes_body}</p>

      <div class="contact">
        <h3>${t.contact_h}</h3>
        <p>${t.contact_body}</p>
      </div>

      <p class="updated">${t.updated_label}</p>
    `;

    const html = buildPage({
      lang,
      title: t.title,
      metaDescription: t.meta_description,
      bodyHTML,
      activeNav: 'privacy',
      footerCopyright: t.footer_copyright,
    });

    // CRITICAL: Disable compression — production nginx gzip filter returns
    // 0-byte bodies for this HTML route. no-transform tells proxies to pass
    // the raw HTML untouched.
    reply.header('Cache-Control', 'no-cache, no-transform');
    reply.type('text/html; charset=utf-8').send(html);
  });
}
