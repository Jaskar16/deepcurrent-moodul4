// App factory: builds the Express app around a database handle, so tests can pass their own DB.
import express from 'express';
import { engine } from 'express-handlebars';
import helmet from 'helmet';
import path from 'node:path';
import { ROOT, config } from './config.js';
import { helpers } from './helpers.js';

export function createApp({ db }) {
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
        directives: { upgradeInsecureRequests: config.isProduction ? [] : null },
      },
    })
  );

  app.use(express.static(path.join(ROOT, 'public')));
  // Pico.css for the admin views, served from the npm package (no CDN).
  app.use('/vendor/pico', express.static(path.join(ROOT, 'node_modules/@picocss/pico/css')));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));

  app.get('/', (req, res) => {
    res.render('home', { title: 'DeepCurrent' });
  });

  app.use((req, res) => {
    res.status(404).render('error', { title: 'Lehte ei leitud', message: 'Seda lehte ei ole.' });
  });

  // Express 5 passes rejected promises from async handlers here too.
  app.use((err, req, res, next) => {
    console.error(err);
    if (res.headersSent) return next(err);
    res.status(500).render('error', { title: 'Viga', message: 'Midagi läks valesti. Proovi uuesti.' });
  });

  return app;
}
