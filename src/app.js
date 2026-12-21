// App factory: builds the Express app around a database handle, so tests can pass their own DB.
import express from 'express';
import { engine } from 'express-handlebars';
import helmet from 'helmet';
import path from 'node:path';
import { ROOT, config } from './config.js';
import { helpers } from './helpers.js';
import { sessionMiddleware } from './middleware/session.js';
import { csrfProtection } from './middleware/csrf.js';
import { imageAccess } from './middleware/image-access.js';
import { adminRouter } from './routes/admin.js';
import { UPLOAD_PATH } from './routes/admin-images.js';
import { createImageService } from './lib/images.js';
import { SqliteSessionStore } from './lib/session-store.js';
import { publicRouter, renderNotFound } from './routes/public.js';
import { createMailer } from './lib/mailer.js';
import crypto from 'node:crypto';
import fs from 'node:fs';

// Module 3's one inline script (head-assets.hbs: swaps no-js -> js before the CSS applies). The CSP allows
// exactly this script by its hash, so no 'unsafe-inline' is needed.
const headAssets = fs.readFileSync(path.join(ROOT, 'views/partials/head-assets.hbs'), 'utf8');
const INLINE_SCRIPT_HASHES = [...headAssets.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
  (m) => `'sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}'`
);

export function createApp({ db, sessionSecret, uploadsDir = config.uploadsDir, mailer = createMailer(config.mail), contactLimit, formLimit }) {
  const app = express();
  app.locals.db = db;

  app.engine('hbs', engine({ extname: '.hbs', defaultLayout: 'main', helpers }));
  app.set('view engine', 'hbs');
  app.set('views', path.join(ROOT, 'views'));
  app.disable('x-powered-by');

  // Security headers (CSP, frame-ancestors, nosniff, referrer policy ...). Everything is self-hosted,
  // so the default CSP ("self" only) fits. HTTPS-only headers are switched on in production only,
  // so a plain http://localhost demo on a school PC is not forced to https.
  app.use(
    helmet({
      strictTransportSecurity: config.isProduction,
      contentSecurityPolicy: {
        directives: {
          upgradeInsecureRequests: config.isProduction ? [] : null,
          scriptSrc: ["'self'", ...INLINE_SCRIPT_HASHES],
        },
      },
    })
  );

  if (config.isProduction) app.set('trust proxy', 1); // HTTPS terminates at the host's proxy
  const sessionStore = new SqliteSessionStore(db);
  app.locals.sessionStore = sessionStore; // server.js and the tests call close() on shutdown
  const session = sessionMiddleware({ secret: sessionSecret, isProduction: config.isProduction, store: sessionStore });

  // Images of unpublished expeditions: 404 for visitors, admins only (src/middleware/image-access.js).
  app.use(imageAccess(db, { session, notFound: renderNotFound }));
  app.use(express.static(path.join(ROOT, 'public')));
  // Uploaded expedition images (WebP made by sharp; the folder is git-ignored).
  app.use('/uploads', express.static(uploadsDir, { index: false }));
  // Pico.css for the admin views, served from the npm package (no CDN).
  app.use('/vendor/pico', express.static(path.join(ROOT, 'node_modules/@picocss/pico/css')));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));

  app.use(session);
  // From here on, every state-changing request needs a valid CSRF token.
  // The one multipart form (image upload) is checked inside its route, right after multer has
  // read the body. Every other multipart POST still goes through the check here and gets 403.
  app.use((req, res, next) =>
    req.method === 'POST' && UPLOAD_PATH.test(req.path) && req.is('multipart/form-data')
      ? next()
      : csrfProtection(req, res, next)
  );

  const images = createImageService({ db, uploadsDir });
  app.use('/admin', adminRouter(db, { images }));
  app.locals.mailer = mailer;

  // Health check for Docker / hosting: 200 when the database answers.
  const ping = db.prepare('SELECT 1 AS ok');
  app.get('/healthz', (req, res) => {
    res.json({ ok: ping.get().ok === 1 });
  });

  app.use(publicRouter(db, { mailer, contactLimit, formLimit }));

  app.use((req, res) => {
    if (req.path.startsWith('/admin')) {
      return res.status(404).render('error', { title: 'Lehte ei leitud', message: 'Seda lehte ei ole.' });
    }
    renderNotFound(req, res); // module 3's 404 page
  });

  // Express 5 passes rejected promises from async handlers here too.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.code === 'EBADCSRFTOKEN') {
      return res.status(403).render('error', {
        title: 'Keelatud',
        // copy-et.md has its own text for the contact form
        message: req.path === '/kontakt/'
          ? 'Lehe seanss aegus. Laadi leht uuesti ja saada sõnum veel kord.'
          : 'Vormi turvakood puudub või on aegunud. Laadi leht uuesti ja proovi uuesti.',
      });
    }
    // A form body over the 100 kb limit (express.urlencoded): 413, not the generic 500.
    if (err.type === 'entity.too.large') {
      return res.status(413).render('error', { title: 'Liiga suur', message: 'Vormi andmed on liiga suured. Lühenda teksti ja proovi uuesti.' });
    }
    console.error(err);
    res.status(500).render('error', { title: 'Viga', message: 'Midagi läks valesti. Proovi uuesti.' });
  });

  return app;
}
