// Public pages: module 3's views served from the database (views/public/*.hbs + the M3 partials).
// Only published expeditions are read (src/lib/public-data.js). Each page is a full HTML document (layout: false).
import express from 'express';
import { createPublicData } from '../lib/public-data.js';
import { m3Alt } from '../helpers.js';
import { contactRouter } from './contact.js';
import { registerRouter } from './register.js';

const page = (view, locals = {}) => ({ layout: false, helpers: { alt: m3Alt }, ...locals });

export function publicRouter(db, { mailer, contactLimit, formLimit } = {}) {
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

  router.get('/ekspeditsioonid/', (req, res) => {
    res.render('public/expeditions', page('expeditions', { site: data.site() }));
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
