// Admin routes: login, logout and the dashboard.
import express from 'express';
import bcrypt from 'bcryptjs';
import { rateLimit } from 'express-rate-limit';
import { loginSchema, fieldErrors, CONTACT_TOPICS, EXPERIENCE } from '../validation.js';
import { euros } from './register.js';
import { requireAdmin, adminLocals } from '../middleware/auth.js';
import { generateToken, csrfLocals } from '../middleware/csrf.js';
import { expeditionRoutes } from './admin-expeditions.js';

// Compared against when the e-mail is unknown, so a wrong e-mail takes as long as a wrong password.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

export function adminRouter(db, { images } = {}) {
  const router = express.Router();
  const findAdminByEmail = db.prepare('SELECT id, email, password_hash FROM admins WHERE email = ?');
  const listExpeditions = db.prepare(`
    SELECT id, name, slug, category, depth_m, duration_days, price_eur, start_date, end_date,
           seats_free, seats_total, featured, published
    FROM expeditions
    ORDER BY start_date
  `);

  // At most 5 failed login attempts per IP in 15 minutes.
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res, next, options) => {
      res.locals.csrfToken = generateToken(req);
      res.status(options.statusCode).render('admin/login', {
        title: 'Sisselogimine',
        errors: { form: 'Liiga palju katseid. Proovi 15 minuti pärast uuesti.' },
        values: {},
      });
    },
  });

  router.use(adminLocals(db));

  router.get('/login', csrfLocals, (req, res) => {
    if (req.session.adminId) return res.redirect(303, '/admin');
    res.render('admin/login', { title: 'Sisselogimine', values: {} });
  });

  router.post('/login', loginLimiter, csrfLocals, async (req, res, next) => {
    const parsed = loginSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(422).render('admin/login', {
        title: 'Sisselogimine',
        errors: fieldErrors(parsed.error),
        values: { email: req.body?.email ?? '' },
      });
    }

    const { email, password } = parsed.data;
    const admin = findAdminByEmail.get(email);
    const ok = await bcrypt.compare(password, admin ? admin.password_hash : DUMMY_HASH);
    if (!admin || !ok) {
      return res.status(401).render('admin/login', {
        title: 'Sisselogimine',
        errors: { form: 'Vale e-post või parool.' },
        values: { email },
      });
    }

    // New session id on login (stops session fixation), then a fresh CSRF token for it.
    req.session.regenerate((err) => {
      if (err) return next(err);
      req.session.adminId = admin.id;
      generateToken(req, true);
      req.session.save((saveErr) => {
        if (saveErr) return next(saveErr);
        res.redirect(303, '/admin');
      });
    });
  });

  router.post('/logout', (req, res, next) => {
    req.session.destroy((err) => {
      if (err) return next(err);
      res.clearCookie('dc.sid');
      res.redirect(303, '/admin/login');
    });
  });

  // Everything below needs a logged-in admin.
  router.use(requireAdmin, csrfLocals);

  router.get('/', (req, res) => {
    const expeditions = listExpeditions.all();
    const flash = req.session.flash;
    delete req.session.flash;
    res.render('admin/dashboard', { title: 'Ekspeditsioonid', expeditions, flash });
  });

  // Read-only lists (contact messages, registrations, donations): newest first, 20 per page (?lk=2).
  // Everything is escaped by {{ }} in the views.
  const PER_PAGE = 20;
  function paginatedList(path, view, title, countSql, pageSql, shape = (r) => r) {
    const count = db.prepare(countSql);
    const pageOf = db.prepare(pageSql);
    router.get(path, (req, res) => {
      const total = count.get().n;
      const pages = Math.max(1, Math.ceil(total / PER_PAGE));
      const asked = /^\d+$/.test(String(req.query.lk ?? '')) ? Number(req.query.lk) : 1;
      const current = Math.min(Math.max(asked, 1), pages);
      const items = pageOf.all(PER_PAGE, (current - 1) * PER_PAGE).map(shape);
      res.render(view, {
        title, items, messages: items, total, current, pages, path: `/admin${path}`,
        prev: current > 1 ? current - 1 : null,
        next: current < pages ? current + 1 : null,
      });
    });
  }

  paginatedList('/messages', 'admin/messages', 'Kontaktisõnumid', 'SELECT COUNT(*) AS n FROM contact_messages', `
    SELECT m.id, m.name, m.email, m.topic, m.message, m.created_at, e.name AS expedition
    FROM contact_messages m LEFT JOIN expeditions e ON e.id = m.expedition_id
    ORDER BY m.created_at DESC, m.id DESC
    LIMIT ? OFFSET ?
  `, (m) => ({ ...m, topicLabel: CONTACT_TOPICS[m.topic] ?? m.topic }));

  paginatedList('/registrations', 'admin/registrations', 'Registreerimised', 'SELECT COUNT(*) AS n FROM registrations', `
    SELECT r.id, r.participants, r.name, r.email, r.phone, r.experience, r.notes, r.total_eur, r.created_at, e.name AS expedition
    FROM registrations r JOIN expeditions e ON e.id = r.expedition_id
    ORDER BY r.created_at DESC, r.id DESC
    LIMIT ? OFFSET ?
  `, (r) => ({ ...r, experienceLabel: EXPERIENCE[r.experience] ?? r.experience }));

  paginatedList('/donations', 'admin/donations', 'Annetused', 'SELECT COUNT(*) AS n FROM donations', `
    SELECT id, amount_cents, frequency, name, email, message, created_at
    FROM donations
    ORDER BY created_at DESC, id DESC
    LIMIT ? OFFSET ?
  `, (d) => ({ ...d, amountText: `${euros(d.amount_cents)}\u00A0€`, frequencyLabel: d.frequency === 'monthly' ? 'igakuine' : 'ühekordne' }));

  router.use(expeditionRoutes(db, { images }));

  return router;
}
