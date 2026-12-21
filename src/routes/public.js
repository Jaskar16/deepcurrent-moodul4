// Public pages: module 3's views served from the database (views/public/*.hbs + the M3 partials).
// Only published expeditions are read (src/lib/public-data.js). Each page is a full HTML document (layout: false).
import express from 'express';
import { createPublicData } from '../lib/public-data.js';
import { csrfLocals } from '../middleware/csrf.js';
import { m3Alt } from '../helpers.js';

const page = (view, locals = {}) => ({ layout: false, helpers: { alt: m3Alt }, ...locals });

export function publicRouter(db) {
  const router = express.Router();
  const data = createPublicData(db);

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

  // The forms carry a CSRF token, so these two pages start a session (cookie dc.sid, 2 h).
  router.get('/kontakt/', csrfLocals, (req, res) => {
    res.render('public/contact', page('contact', { site: data.site() }));
  });
  router.get('/registreerimine/', csrfLocals, (req, res) => {
    res.render('public/register', page('register', { site: data.site() }));
  });

  // The forms post here. The CSRF check runs first (app.js, 403 without a valid token);
  // storing the messages, registrations and donations is the next step (M4-3b): until then 501.
  const notYet = (req, res) => {
    res.status(501).render('error', {
      title: 'Vormi saatmine ei tööta veel',
      message: 'Vormi andmeid ei salvestatud: selle vormi vastuvõtmine valmib järgmises etapis (M4-3b).',
    });
  };
  router.post('/kontakt/', notYet);
  router.post('/registreerimine/ekspeditsioon', notYet);
  router.post('/registreerimine/annetus', notYet);

  return router;
}

export function renderNotFound(req, res) {
  res.status(404).render('public/not-found', page('not-found', { site: {} }));
}
