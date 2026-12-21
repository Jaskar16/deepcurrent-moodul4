// Contact form: GET /kontakt/ shows it, POST /kontakt/ stores the message and mails the admin.
// Order on POST: CSRF (app.js, 403) -> rate limit (429) -> honeypot -> validation (422) -> store -> mail.
// After a stored message the browser is redirected back to /kontakt/ (POST/redirect/GET), and the
// result (success or "mail failed") travels in the session for exactly one page view.
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { validateContact, CONTACT_TOPICS } from '../validation.js';
import { csrfLocals, generateToken } from '../middleware/csrf.js';

// Field name -> the id the error summary links to (the ids in views/public/contact.hbs).
const FIELD_IDS = { nimi: 'k-nimi', email: 'k-email', teema: 'k-teema', ekspeditsioon: 'k-ekspeditsioon', sonum: 'k-sonum', nousolek: 'k-nousolek' };
const summaryTitle = (n) => (n === 1 ? 'Vormis on 1 viga. Paranda see ja proovi uuesti.' : `Vormis on ${n} viga. Paranda need ja proovi uuesti.`);
// copy-et.md, contact "Tulemus"
const successText = ({ nimi, email }) => `Aitäh, ${nimi}. Sõnum on kätte saadud ja vastame aadressile ${email} kahe tööpäeva jooksul.`;
const MAIL_FAILED = 'Sõnumi saatmine ei õnnestunud. Proovi mõne minuti pärast uuesti või kirjuta otse aadressile info@deepcurrent.example.';
// New wording (not in copy-et.md): too many submissions from one address.
const TOO_MANY = 'Liiga palju sõnumeid lühikese aja jooksul. Proovi 15 minuti pärast uuesti.';
const HONEYPOT = 'veebileht'; // hidden field; people never see it, form-filling bots do

// Only the fields the form has, as strings (what the user typed goes back into the form).
const pickValues = (body = {}) => Object.fromEntries(Object.keys(FIELD_IDS).map((k) => [k, typeof body[k] === 'string' ? body[k] : '']));

export function contactRouter(db, { data, page, mailer, limit = 10, windowMs = 15 * 60 * 1000 }) {
  const router = express.Router();
  const insert = db.prepare(`
    INSERT INTO contact_messages (name, email, topic, expedition_id, message, consent)
    VALUES (@name, @email, @topic, @expedition_id, @message, 1)
  `);
  const publishedBySlug = db.prepare('SELECT id, name FROM expeditions WHERE slug = ? AND published = 1');
  // The same e-mail + message again within 10 minutes (e.g. a resend after "mail failed") is stored once.
  const recentSame = db.prepare(`
    SELECT id FROM contact_messages
    WHERE lower(email) = lower(?) AND message = ? AND created_at >= datetime('now', '-10 minutes')
  `);

  const render = (res, status, locals) => res.status(status).render('public/contact', page('contact', { site: data.site(), values: {}, ...locals }));

  // Every POST counts (valid or not), per IP. The limit is generous for a person fixing typos.
  const limiter = rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => {
      res.locals.csrfToken = generateToken(req);
      render(res, 429, { values: pickValues(req.body), formError: TOO_MANY });
    },
  });

  router.get('/kontakt/', csrfLocals, (req, res) => {
    const result = req.session.contactResult;
    delete req.session.contactResult;
    if (result?.status === 'sent') return render(res, 200, { success: successText(result) });
    if (result?.status === 'mail-failed') return render(res, 200, { values: result.values, formError: MAIL_FAILED });
    render(res, 200, {});
  });

  router.post('/kontakt/', limiter, csrfLocals, async (req, res, next) => {
    const body = req.body ?? {};
    // Honeypot filled: answer like a success, store and send nothing.
    if (typeof body[HONEYPOT] === 'string' && body[HONEYPOT].trim() !== '') {
      req.session.contactResult = { status: 'sent', nimi: String(body.nimi ?? '').slice(0, 100), email: String(body.email ?? '').slice(0, 254) };
      return res.redirect(303, '/kontakt/');
    }
    const { data: msg, errors } = validateContact(body);
    if (errors) {
      const errorList = Object.entries(errors).map(([field, message]) => ({ id: FIELD_IDS[field] ?? 'kontaktivorm', message }));
      return render(res, 422, { values: pickValues(body), errors, errorList, summaryTitle: summaryTitle(errorList.length) });
    }

    if (recentSame.get(msg.email, msg.sonum)) {
      req.session.contactResult = { status: 'sent', nimi: msg.nimi, email: msg.email };
      return req.session.save((err) => (err ? next(err) : res.redirect(303, '/kontakt/')));
    }
    const expedition = msg.teema === 'ekspeditsioon' && msg.ekspeditsioon ? publishedBySlug.get(msg.ekspeditsioon) : undefined;
    const row = { name: msg.nimi, email: msg.email, topic: msg.teema, expedition_id: expedition?.id ?? null, message: msg.sonum };
    const { lastInsertRowid } = insert.run(row);

    try {
      await mailer.send({
        replyTo: { name: msg.nimi, address: msg.email },
        subject: `Kontaktivorm: ${CONTACT_TOPICS[msg.teema]} – ${msg.nimi}`,
        text: [
          `Uus sõnum kontaktivormist (nr ${lastInsertRowid}).`,
          '',
          `Nimi: ${msg.nimi}`,
          `E-post: ${msg.email}`,
          `Teema: ${CONTACT_TOPICS[msg.teema]}`,
          ...(expedition ? [`Ekspeditsioon: ${expedition.name}`] : []),
          '',
          msg.sonum,
        ].join('\n'),
      });
      req.session.contactResult = { status: 'sent', nimi: msg.nimi, email: msg.email };
    } catch (err) {
      // The message is stored (the admin sees it under /admin/messages); only the mail failed.
      console.error(`Contact mail ${lastInsertRowid} not sent: ${err.message}`);
      req.session.contactResult = { status: 'mail-failed', values: pickValues(body) };
    }
    req.session.save((err) => (err ? next(err) : res.redirect(303, '/kontakt/')));
  });

  return router;
}
