// Public pages: module 3's views served from the database (views/public/*.hbs + the M3 partials).
// Only published expeditions are read (src/lib/public-data.js). Each page is a full HTML document (layout: false).
import express from 'express';
import { createPublicData } from '../lib/public-data.js';
import { m3Alt } from '../helpers.js';
import { contactRouter } from './contact.js';
import { registerRouter } from './register.js';

// The sort options of M3's list page (copy-et.md), in M3's order; the values are the SORTS whitelist keys.
const SORT_OPTIONS = [
  ['kuupaev', 'Varaseim kuupäev'],
  ['hind-odavam', 'Hind: odavam enne'],
  ['hind-kallim', 'Hind: kallim enne'],
  ['sugavus', 'Sügavus: sügavam enne'],
  ['kestus', 'Kestus: lühem enne'],
];

const page = (view, locals = {}) => ({ layout: false, helpers: { alt: m3Alt }, ...locals });

export function publicRouter(db, { mailer, contactLimit, formLimit, listPageSize } = {}) {
  const router = express.Router();
  const data = createPublicData(db);

  // Footer links to expeditions: the first three featured ones that are published (views/partials/footer.hbs).
  router.use((req, res, next) => {
    res.locals.footerExpeditions = data.site().featured.slice(0, 3);
    next();
  });

  router.get('/', (req, res) => {
    res.render('public/home', page('home', { site: data.site() }));
  });

  // Filters, search, sort and page come from the query string and are applied in SQL (src/lib/public-data.js list()).
  router.get('/ekspeditsioonid/', (req, res) => {
    const list = data.list(req.query, listPageSize ? { pageSize: listPageSize } : {});
    const st = list.state;
    const site = {
      ...list.site,
      categories: list.site.categories.map((c) => ({ ...c, checked: c.key === st.kategooria })),
      oceans: list.site.oceans.map((o) => ({ ...o, selected: o.key === st.asukoht })),
      depthBands: list.site.depthBands.map((b) => ({ ...b, selected: b.key === st.sugavus })),
      dayBands: list.site.dayBands.map((b) => ({ ...b, selected: b.key === st.kestus })),
    };
    const sorts = SORT_OPTIONS.map(([value, label]) => ({ value, label, selected: value === st.jarjesta }));
    res.render('public/expeditions', page('expeditions', { site, list, sorts }));
  });

  router.get('/ekspeditsioonid/:slug/', (req, res, next) => {
    const d = data.detail(req.params.slug);
    if (!d) return next(); // unknown or unpublished -> the 404 page
    res.render('public/expedition', page('expedition', d));
  });

  // The forms carry a CSRF token, so these pages start a session (cookie dc.sid, 2 h).
  router.use(contactRouter(db, { data, page, mailer, ...(contactLimit ? { limit: contactLimit } : {}) }));
  // Registration + donation (src/routes/register.js).
  router.use(registerRouter(db, { data, page, mailer, ...(formLimit ? { limit: formLimit } : {}) }));

  return router;
}

export function renderNotFound(req, res) {
  res.status(404).render('public/not-found', page('not-found', { site: {} }));
}
