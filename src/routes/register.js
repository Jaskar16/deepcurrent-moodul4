// Registration + donation page: GET /registreerimine/ shows both forms; the two forms post to
// POST /registreerimine/ekspeditsioon and POST /registreerimine/annetus.
// Order on POST (same as the contact form): CSRF (app.js, 403) -> rate limit (429) -> honeypot ->
// validation (422) -> database checks + store (409 when the seats ran out) -> mail -> 303 back to the page.
// Prices and free seats are read from the database inside the booking transaction, never from the form.
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { validateRegistration, validateDonation, EXPERIENCE } from '../validation.js';
import { csrfLocals, generateToken } from '../middleware/csrf.js';
import { dateRange } from '../lib/public-data.js';
import { formatNumber } from '../helpers.js';

const NBSP = '\u00A0';
const HONEYPOT = 'veebileht';
// Duplicates: the same submission again within 10 minutes counts as the first one (no second booking or row). What the
// visitor corrected in it (phone, experience and notes; the donor's name and message) is written to the existing row.
const summaryTitle = (n) => (n === 1 ? 'Vormis on 1 viga. Paranda see ja proovi uuesti.' : `Vormis on ${n} viga. Paranda need ja proovi uuesti.`);
const str = (v) => (typeof v === 'string' ? v : '');
const errorList = (errors, ids) => Object.entries(errors).map(([field, message]) => ({ id: ids[field] ?? 'sisu', message }));
// Approved outside copy-et.md: rate limit, and the note shown when the confirmation mail failed.
const TOO_MANY = 'Liiga palju katseid lühikese aja jooksul. Proovi 15 minuti pärast uuesti.';
export const MAIL_FAILED = 'Kinnituskirja saatmine ebaõnnestus. Sinu andmed on salvestatud ja vormi pole vaja uuesti saata.';

// ---------- registration ----------
const REG_IDS = {
  ekspeditsioon: 'r-ekspeditsioon', osalejad: 'r-osalejad', nimi: 'r-nimi', email: 'r-email', telefon: 'r-telefon',
  kogemus: 'r-kogemus', markus: 'r-markus', vanus: 'r-vanus', nousolek: 'r-nousolek',
};
// copy-et.md 5.1 texts
const FULL = 'Sellele ekspeditsioonile enam vabu kohti pole. Vali mõni teine või kirjuta meile ootenimekirja jaoks.';
const onlyFree = (n) => `Sellel ekspeditsioonil on vabu kohti ainult ${n}.`;
// mailed: false when the confirmation could not be sent, or for a repeat (none is sent then), so the text doesn't promise it.
const regSuccess = ({ nimi, n, expedition, date, email, mailed = true }) =>
  `Aitäh, ${nimi}. Registreerimine on vastu võetud: ${n === 1 ? '1 koht' : `${n} kohta`} ekspeditsioonil „${expedition}“, ${date}. ` +
  `${mailed ? `Kinnituse saadame aadressile ${email}. ` : ''}Kuna see on õppetöö leht, päris kinnitust ega arvet ei tule.`;
const pickReg = (body = {}) => Object.fromEntries(Object.keys(REG_IDS).map((k) => [k, str(body[k])]));

// ---------- donation ----------
const DON_IDS = { summa: 'a-summa', muu_summa: 'a-muu', sagedus: 'a-sagedus', nimi: 'a-nimi', email: 'a-email', sonum: 'a-sonum', nousolek: 'a-nousolek' };
const pickDon = (body = {}) => Object.fromEntries(Object.keys(DON_IDS).map((k) => [k, str(body[k])]));
// 6000 -> "60", 4050 -> "40,50", 1000000 -> "10 000" (no-break space), as forms.js shows it
export const euros = (cents) => (cents % 100 === 0 ? formatNumber(cents / 100) : `${formatNumber(Math.floor(cents / 100))},${String(cents % 100).padStart(2, '0')}`);
// copy-et.md 5.2 texts
const donSuccess = (cents, frequency) => frequency === 'monthly'
  ? `Aitäh. Sinu igakuine ${euros(cents)}${NBSP}€ annetus on kirja pandud. Kuna see on õppetöö leht, raha ei liigu ja makseid ei tehta.`
  : `Aitäh. Sinu ${euros(cents)}${NBSP}€ annetus on kirja pandud. Kuna see on õppetöö leht, raha ei liikunud ja makset ei tehtud.`;

// The guard in WHERE makes the seat count right even if two processes book at once: it takes the seats
// only while enough are free (0 rows changed = refused). Exported so a test can run it without the pre-checks.
export const TAKE_SEATS_SQL = 'UPDATE expeditions SET seats_free = seats_free - @n WHERE id = @id AND published = 1 AND seats_free >= @n';

export function registerRouter(db, { data, page, mailer, limit = 10, windowMs = 15 * 60 * 1000 }) {
  const router = express.Router();

  const q = {
    expedition: db.prepare('SELECT id, name, price_eur, seats_free, start_date, end_date FROM expeditions WHERE slug = ? AND published = 1'),
    takeSeats: db.prepare(TAKE_SEATS_SQL),
    insertReg: db.prepare(`
      INSERT INTO registrations (expedition_id, participants, name, email, phone, experience, notes, adult, consent, total_eur)
      VALUES (@expedition_id, @participants, @name, @email, @phone, @experience, @notes, 1, 1, @total_eur)
    `),
    recentReg: db.prepare(`
      SELECT id, total_eur FROM registrations
      WHERE expedition_id = ? AND lower(email) = lower(?) AND participants = ? AND name = ? AND created_at >= datetime('now', '-10 minutes')
    `),
    // 0 rows changed = nothing was different
    correctReg: db.prepare(`
      UPDATE registrations SET phone = @phone, experience = @experience, notes = @notes
      WHERE id = @id AND (phone IS NOT @phone OR experience IS NOT @experience OR notes IS NOT @notes)
    `),
  };

  // One booking = one transaction: read the seats, refuse or take them, store the row.
  // better-sqlite3 runs it synchronously, so no other request can run in between.
  const book = db.transaction((reg) => {
    const exp = q.expedition.get(reg.ekspeditsioon);
    if (!exp) return { status: 422, errors: { ekspeditsioon: 'Vali ekspeditsioon.' } }; // unknown or unpublished
    const dup = q.recentReg.get(exp.id, reg.email, reg.osalejad, reg.nimi);
    if (dup) {
      const { changes } = q.correctReg.run({ id: dup.id, phone: reg.telefon, experience: reg.kogemus, notes: reg.markus });
      return { exp, id: dup.id, total: dup.total_eur, duplicate: true, corrected: changes === 1 };
    }
    if (exp.seats_free === 0) return { status: 409, errors: { ekspeditsioon: FULL } };
    if (reg.osalejad > exp.seats_free) return { status: 409, errors: { osalejad: onlyFree(exp.seats_free) } };
    if (q.takeSeats.run({ id: exp.id, n: reg.osalejad }).changes !== 1) return { status: 409, errors: { ekspeditsioon: FULL } };
    const total = exp.price_eur * reg.osalejad;
    const { lastInsertRowid } = q.insertReg.run({
      expedition_id: exp.id, participants: reg.osalejad, name: reg.nimi, email: reg.email, phone: reg.telefon,
      experience: reg.kogemus, notes: reg.markus, total_eur: total,
    });
    return { exp, id: Number(lastInsertRowid), total };
  });

  const donQ = {
    insert: db.prepare(`
      INSERT INTO donations (amount_cents, frequency, name, email, message, consent)
      VALUES (@amount_cents, @frequency, @name, @email, @message, 1)
    `),
    recent: db.prepare(`
      SELECT id FROM donations
      WHERE lower(email) = lower(?) AND amount_cents = ? AND frequency = ? AND created_at >= datetime('now', '-10 minutes')
    `),
    correct: db.prepare('UPDATE donations SET name = @name, message = @message WHERE id = @id AND (name IS NOT @name OR message IS NOT @message)'),
  };

  const render = (res, status, locals = {}) =>
    res.status(status).render('public/register', page('register', { site: data.site(), reg: { values: {} }, don: { values: {} }, ...locals }));

  const limiter = rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => {
      res.locals.csrfToken = generateToken(req);
      const which = req.path.endsWith('/annetus') ? 'don' : 'reg';
      render(res, 429, { [which]: { values: which === 'reg' ? pickReg(req.body) : pickDon(req.body), formError: TOO_MANY } });
    },
  });

  router.get('/registreerimine/', csrfLocals, (req, res) => {
    const reg = req.session.regResult;
    const don = req.session.donResult;
    delete req.session.regResult;
    delete req.session.donResult;
    render(res, 200, { reg: reg ?? { values: {} }, don: don ?? { values: {} } });
  });

  const done = (req, res, next, key, result, hash) => {
    req.session[key] = result;
    req.session.save((err) => (err ? next(err) : res.redirect(303, `/registreerimine/#${hash}`)));
  };

  router.post('/registreerimine/ekspeditsioon', limiter, csrfLocals, async (req, res, next) => {
    const body = req.body ?? {};
    if (str(body[HONEYPOT]).trim() !== '') {
      // A bot filled the hidden field: answer like a success, store and send nothing.
      return done(req, res, next, 'regResult', { success: 'Aitäh. Registreerimine on vastu võetud.' }, 'ekspeditsioon');
    }
    const { data: reg, errors } = validateRegistration(body);
    if (errors) return render(res, 422, { reg: { values: pickReg(body), errors, errorList: errorList(errors, REG_IDS), summaryTitle: summaryTitle(Object.keys(errors).length) } });

    const booked = book(reg);
    if (booked.errors) {
      return render(res, booked.status, { reg: { values: pickReg(body), errors: booked.errors, errorList: errorList(booked.errors, REG_IDS), summaryTitle: summaryTitle(1) } });
    }
    const { exp, id } = booked;
    const date = dateRange(exp.start_date, exp.end_date);
    const success = (mailed) => regSuccess({ nimi: reg.nimi, n: reg.osalejad, expedition: exp.name, date, email: reg.email, mailed });
    const lines = [
      `Ekspeditsioon: ${exp.name}`,
      `Kuupäev: ${date}`,
      `Osalejaid: ${reg.osalejad}`,
      `Kokku: ${formatNumber(booked.total)}${NBSP}€`,
      `Nimi: ${reg.nimi}`,
      `E-post: ${reg.email}`,
      ...(reg.telefon ? [`Telefon: ${reg.telefon}`] : []),
      `Kogemus: ${EXPERIENCE[reg.kogemus]}`,
      ...(reg.markus ? ['', 'Lisainfo:', reg.markus] : []),
    ];
    const notifyCentre = async () => {
      try {
        await mailer.send({
          replyTo: { name: reg.nimi, address: reg.email },
          subject: `Uus registreerimine: ${exp.name} – ${reg.nimi}`,
          text: [`Uus registreerimine (nr ${id}).`, '', ...lines].join('\n'),
        });
      } catch (err) {
        console.error(`Registration mail ${id} to the centre not sent: ${err.message}`);
      }
    };
    if (booked.duplicate) {
      // Already booked. The centre gets its notice again, with the same number, only if something in it was corrected.
      if (booked.corrected) await notifyCentre();
      return done(req, res, next, 'regResult', { success: success(false) }, 'ekspeditsioon');
    }

    // Two mails, sent separately: the participant hears only about their own, a failed notice to the centre is logged.
    let mailNote = null;
    try {
      await mailer.send({
        to: { name: reg.nimi, address: reg.email },
        subject: `Registreerimine: ${exp.name}`,
        text: [`Tere, ${reg.nimi}`, '', `Registreerimine on vastu võetud (nr ${id}).`, '', ...lines, '',
          'See on õppetöö jaoks tehtud leht: sind ei ole päriselt ekspeditsioonile registreeritud ja arvet ei tule.'].join('\n'),
      });
    } catch (err) {
      console.error(`Registration mail ${id} not sent: ${err.message}`);
      mailNote = MAIL_FAILED;
    }
    await notifyCentre();
    done(req, res, next, 'regResult', { success: success(!mailNote), mailNote }, 'ekspeditsioon');
  });

  router.post('/registreerimine/annetus', limiter, csrfLocals, async (req, res, next) => {
    const body = req.body ?? {};
    if (str(body[HONEYPOT]).trim() !== '') {
      return done(req, res, next, 'donResult', { success: 'Aitäh. Sinu annetus on kirja pandud.' }, 'annetus');
    }
    const { data: don, errors } = validateDonation(body);
    if (errors) return render(res, 422, { don: { values: pickDon(body), errors, errorList: errorList(errors, DON_IDS), summaryTitle: summaryTitle(Object.keys(errors).length) } });

    const success = donSuccess(don.cents, don.frequency);
    // The same donation again within 10 min (e.g. a resend) is recorded once, with the last name and message.
    const recent = donQ.recent.get(don.email, don.cents, don.frequency);
    if (recent) {
      donQ.correct.run({ id: recent.id, name: don.nimi, message: don.sonum });
      return done(req, res, next, 'donResult', { success }, 'annetus');
    }
    const { lastInsertRowid: id } = donQ.insert.run({ amount_cents: don.cents, frequency: don.frequency, name: don.nimi, email: don.email, message: don.sonum });

    let mailNote = null;
    try {
      await mailer.send({
        to: don.nimi ? { name: don.nimi, address: don.email } : don.email,
        subject: 'Aitäh annetuse eest – DeepCurrent',
        text: [
          don.nimi ? `Tere, ${don.nimi}` : 'Tere',
          '',
          `Aitäh. Sinu ${don.frequency === 'monthly' ? 'igakuine ' : ''}${euros(don.cents)} € annetus on kirja pandud (nr ${id}).`,
          '',
          'See on õppetöö jaoks tehtud leht: raha ei liigu ja makseid ei tehta.',
        ].join('\n'),
      });
    } catch (err) {
      console.error(`Donation mail ${id} not sent: ${err.message}`);
      mailNote = MAIL_FAILED;
    }
    done(req, res, next, 'donResult', { success, mailNote }, 'annetus');
  });

  return router;
}
