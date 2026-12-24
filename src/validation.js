// Server-side validation schemas (zod). The browser's checks are only a convenience.
import { z } from 'zod';
import { formatNumber } from './helpers.js';

export const loginSchema = z.object({
  email: z
    .string({ error: 'Kirjuta e-posti aadress.' })
    .trim()
    .min(1, 'Kirjuta e-posti aadress.')
    .max(254, 'E-posti aadress on liiga pikk.')
    .pipe(z.email('Kontrolli e-posti aadressi. Õige kuju on näiteks nimi@domeen.ee.')),
  password: z
    .string({ error: 'Kirjuta parool.' })
    .min(1, 'Kirjuta parool.')
    .max(200, 'Parool on liiga pikk.'),
});

// Turns zod issues into { field: 'first message' } for the views.
export function fieldErrors(error) {
  const out = {};
  for (const issue of error.issues) {
    const key = issue.path[0] ?? 'form';
    out[key] ??= issue.message;
  }
  return out;
}

// ---------- Expeditions (admin create + edit use the same schema) ----------

export const CATEGORIES = [
  'Hüdrotermaalallikad',
  'Süvikud',
  'Polaarmeri',
  'Sügavrifid',
  'Veealused mäed',
  'Süvatasandikud',
];
export const DIFFICULTIES = ['Kerge', 'Keskmine', 'Nõudlik'];

const text = (label, min, max) =>
  z
    .string({ error: `Kirjuta ${label}.` })
    .trim()
    .min(1, `Kirjuta ${label}.`)
    .min(min, `${capital(label)} peab olema vähemalt ${formatNumber(min)} märki pikk.`)
    .max(max, `${capital(label)} võib olla kuni ${formatNumber(max)} märki.`);

// The expedition name goes into the registration mail's subject: one line only. CR, LF and the
// Unicode line/paragraph separators (U+2028, U+2029, U+0085) are refused, same message as the visitor name.
const SINGLE_LINE = /^[^\r\n\u2028\u2029\u0085]*$/;

// Form fields arrive as strings; "" means "not filled in".
const int = (label, min, max) =>
  z
    .string({ error: `Kirjuta ${label}.` })
    .trim()
    .min(1, `Kirjuta ${label}.`)
    .regex(/^\d+$/, `${capital(label)} peab olema täisarv.`)
    .transform(Number)
    .pipe(
      z
        .number()
        .min(min, `${capital(label)} peab olema vähemalt ${formatNumber(min)}.`)
        .max(max, `${capital(label)} võib olla kuni ${formatNumber(max)}.`)
    );

const isoDate = (label) =>
  z
    .string({ error: `Vali ${label}.` })
    .trim()
    .min(1, `Vali ${label}.`)
    .refine((s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) &&
      new Date(`${s}T00:00:00Z`).toISOString().startsWith(s), `Kontrolli kuupäeva (${label}).`);

// Unchecked checkboxes are not sent at all, so "missing" = 0.
const checkbox = z.preprocess((v) => (v === 'on' || v === '1' ? 1 : 0), z.number());

const optional = (max, message) =>
  z
    .string()
    .trim()
    .max(max, message)
    .optional()
    .transform((v) => (v ? v : null));

function capital(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const DAY = 24 * 60 * 60 * 1000;

const expeditionFields = z.object({
  name: text('nimi', 3, 120).regex(SINGLE_LINE, 'Nimi peab olema ühel real.'),
  category: z.enum(CATEGORIES, { error: 'Vali kategooria.' }),
  short_description: text('lühikirjeldus', 20, 300),
  description: text('kirjeldus', 50, 5000),
  location: text('asukoht', 3, 160),
  region: text('ookean või meri', 3, 80),
  coordinates: optional(80, 'Koordinaadid võivad olla kuni 80 märki.'),
  depth_m: int('sügavus', 0, 11000),
  duration_days: int('kestus', 1, 365),
  price_eur: int('hind', 0, 1000000),
  start_date: isoDate('alguskuupäev'),
  end_date: isoDate('lõppkuupäev'),
  seats_total: int('kohtade arv', 0, 500),
  seats_free: int('vabade kohtade arv', 0, 500),
  difficulty: z
    .union([z.literal(''), z.enum(DIFFICULTIES)], { error: 'Vali raskusaste loetelust.' })
    .optional()
    .transform((v) => (v ? v : null)),
  featured: checkbox,
  popular: checkbox,
  published: checkbox,
});

// Checks between fields. Runs on the raw strings, so these messages show up in the same round
// as the single-field ones (zod skips object refinements while any field is invalid).
function crossFieldErrors(body) {
  const out = {};
  const date = (s) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.trim()) ? s.trim() : null);
  const whole = (s) => (typeof s === 'string' && /^\d+$/.test(s.trim()) ? Number(s) : null);
  const start = date(body.start_date);
  const end = date(body.end_date);
  if (start && end) {
    if (end < start) {
      out.end_date = 'Lõppkuupäev ei saa olla enne alguskuupäeva.';
    } else {
      const days = Math.round((Date.parse(end) - Date.parse(start)) / DAY) + 1;
      const duration = whole(body.duration_days);
      if (duration !== null && duration !== days) out.duration_days = `Kestus peab vastama kuupäevadele (päevi: ${days}).`;
    }
  }
  const total = whole(body.seats_total);
  const free = whole(body.seats_free);
  if (total !== null && free !== null && free > total) out.seats_free = 'Vabu kohti ei saa olla rohkem kui kohti kokku.';
  return out;
}

// Create and edit both use this. Returns { data } or { errors: { field: message } }.
export function validateExpedition(body = {}) {
  const parsed = expeditionFields.safeParse(body);
  const errors = { ...crossFieldErrors(body), ...(parsed.success ? {} : fieldErrors(parsed.error)) };
  return Object.keys(errors).length ? { errors } : { data: parsed.data };
}

// Image alt text: required, because every picture on the public site needs one.
export const altSchema = text('pildi kirjeldus (alt-tekst)', 10, 250);

// ---------- Contact form (public) ----------
// Messages from copy-et.md, the same ones module 3's forms.js shows in the browser.
export const CONTACT_TOPICS = {
  uldine: 'Üldine küsimus',
  ekspeditsioon: 'Ekspeditsioonil osalemine',
  annetamine: 'Annetamine',
  meedia: 'Meedia ja koostöö',
};
// a@b.cc: one @, no spaces, a dot in the domain part (same rule as forms.js)
const CONTACT_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const NO_LINE_BREAK = /^[^\r\n]*$/; // name and e-mail go into mail headers: no CR/LF (header injection)
const str = (v) => (typeof v === 'string' ? v : '');

const contactFields = z.object({
  nimi: z.preprocess(
    (v) => str(v).trim(),
    z
      .string()
      .min(1, 'Kirjuta oma nimi.')
      .max(100, 'Nimi võib olla kuni 100 märki.')
      .regex(NO_LINE_BREAK, 'Nimi peab olema ühel real.')
  ),
  email: z.preprocess(
    (v) => str(v).trim(),
    z
      .string()
      .min(1, 'Kirjuta oma e-posti aadress.')
      .max(254, 'Kontrolli e-posti aadressi. Õige kuju on näiteks nimi@domeen.ee.')
      .regex(CONTACT_EMAIL, 'Kontrolli e-posti aadressi. Õige kuju on näiteks nimi@domeen.ee.')
  ),
  teema: z.preprocess((v) => str(v), z.enum(Object.keys(CONTACT_TOPICS), { error: 'Vali sõnumi teema.' })),
  ekspeditsioon: z.preprocess((v) => str(v).trim(), z.string().max(120, 'Vali ekspeditsioon loetelust.')),
  // Browsers send textarea line breaks as CRLF; count them as one character, like forms.js does.
  sonum: z.preprocess(
    (v) => str(v).replace(/\r\n?/g, '\n').trim(),
    z
      .string()
      .min(1, 'Kirjuta oma sõnum.')
      .min(10, 'Sõnum peab olema vähemalt 10 märki pikk.')
      .max(2000, 'Sõnum võib olla kuni 2 000 märki.')
  ),
  nousolek: z.literal('jah', { error: 'Sõnumi saatmiseks pead andma nõusoleku.' }),
});

// Returns { data } or { errors: { field: message } } with the fields in page order.
export function validateContact(body = {}) {
  const parsed = contactFields.safeParse(body);
  if (parsed.success) return { data: parsed.data };
  // zod reports min(1) and min(10) together for an empty message: keep the first one per field.
  return { errors: fieldErrors(parsed.error) };
}

// ---------- Registration (public) ----------
// Messages from copy-et.md 5.1, the same ones module 3's forms.js shows in the browser.
// Whether the expedition exists, is published and has seats is checked against the database in the
// route (inside the booking transaction), never taken from the form.
export const EXPERIENCE = { algaja: 'Algaja', moningane: 'Mõningane', kogenud: 'Kogenud' };
const PHONE = /^\+[0-9][0-9 ]{6,17}$/; // + country code, 7–15 digits (same as forms.js)
const digitCount = (s) => s.replace(/\D/g, '').length;
const emailField = z.preprocess(
  (v) => str(v).trim(),
  z
    .string()
    .min(1, 'Kirjuta oma e-posti aadress.')
    .max(254, 'Kontrolli e-posti aadressi. Õige kuju on näiteks nimi@domeen.ee.')
    .regex(CONTACT_EMAIL, 'Kontrolli e-posti aadressi. Õige kuju on näiteks nimi@domeen.ee.')
);
const longText = (max, message) => z.preprocess((v) => str(v).replace(/\r\n?/g, '\n').trim(), z.string().max(max, message));

const registrationFields = z.object({
  ekspeditsioon: z.preprocess((v) => str(v).trim(), z.string().min(1, 'Vali ekspeditsioon.').max(120, 'Vali ekspeditsioon.')),
  osalejad: z.preprocess(
    (v) => str(v).trim(),
    z.string().regex(/^[1-4]$/, 'Osalejate arv peab olema 1 kuni 4.').transform(Number)
  ),
  nimi: z.preprocess(
    (v) => str(v).trim(),
    z
      .string()
      .min(1, 'Kirjuta oma ees- ja perekonnanimi.')
      .max(100, 'Nimi võib olla kuni 100 märki.')
      .regex(NO_LINE_BREAK, 'Nimi peab olema ühel real.')
  ),
  email: emailField,
  telefon: z.preprocess(
    (v) => str(v).trim(),
    z
      .string()
      .refine((s) => s === '' || (PHONE.test(s) && digitCount(s) >= 7 && digitCount(s) <= 15),
        'Kontrolli telefoninumbrit. Kasuta riigikoodiga kuju, näiteks +372 000 0001.')
      .transform((s) => s || null)
  ),
  kogemus: z.preprocess((v) => str(v), z.enum(Object.keys(EXPERIENCE), { error: 'Vali oma kogemuse tase.' })),
  markus: longText(2000, 'Lisainfo võib olla kuni 2 000 märki.').transform((s) => s || null),
  vanus: z.literal('jah', { error: 'Ekspeditsioonidel saavad osaleda vähemalt 18-aastased.' }),
  nousolek: z.literal('jah', { error: 'Registreerumiseks pead andma nõusoleku.' }),
});

export function validateRegistration(body = {}) {
  const parsed = registrationFields.safeParse(body);
  return parsed.success ? { data: parsed.data } : { errors: fieldErrors(parsed.error) };
}

// ---------- Donation (public) ----------
// copy-et.md 5.2. A card (25/60/150/400 €) or "Muu summa" + an own amount 5 .. 10 000 € (cents allowed,
// "40,50" or "40.50", as forms.js). Returns the amount in cents. No payment is made anywhere.
export const DONATION_PRESETS = ['25', '60', '150', '400'];
export const FREQUENCIES = { uhekordne: 'once', igakuine: 'monthly' };
const AMOUNT_MISSING = 'Vali summa või kirjuta oma summa.';

function amountCents(body, ctx) {
  const choice = str(body.summa);
  if (DONATION_PRESETS.includes(choice)) return Number(choice) * 100;
  if (choice !== 'muu') return ctx.addIssue({ code: 'custom', path: ['summa'], message: AMOUNT_MISSING });
  const raw = str(body.muu_summa).replace(/\s/g, '').replace(',', '.');
  const issue = (message) => ctx.addIssue({ code: 'custom', path: ['muu_summa'], message });
  if (!raw) return issue(AMOUNT_MISSING);
  if (raw.length > 12 || !/^\d+(\.\d{1,2})?$/.test(raw)) return issue('Kirjuta summa numbritega, näiteks 40.');
  const cents = Math.round(Number(raw) * 100);
  if (cents < 500) return issue('Väikseim annetus on 5 €.');
  if (cents > 1000000) return issue('Suurim annetus selles vormis on 10 000 €. Suurema toetuse jaoks kirjuta meile.');
  return cents;
}

const donationFields = z.object({
  sagedus: z.preprocess((v) => str(v), z.enum(Object.keys(FREQUENCIES), { error: 'Vali, kas annetus on ühekordne või igakuine.' })),
  nimi: z.preprocess(
    (v) => str(v).trim(),
    z.string().max(100, 'Nimi võib olla kuni 100 märki.').regex(NO_LINE_BREAK, 'Nimi peab olema ühel real.').transform((s) => s || null)
  ),
  email: emailField,
  sonum: longText(2000, 'Sõnum võib olla kuni 2 000 märki.').transform((s) => s || null),
  nousolek: z.literal('jah', { error: 'Annetamiseks pead andma nõusoleku.' }),
});

export function validateDonation(body = {}) {
  const errors = {};
  let cents;
  // The amount first, so its message comes first in the summary (page order).
  const amount = z.any().transform((_, ctx) => amountCents(body, ctx)).safeParse(null);
  if (amount.success) cents = amount.data;
  else Object.assign(errors, fieldErrors(amount.error));
  const parsed = donationFields.safeParse(body);
  if (!parsed.success) Object.assign(errors, fieldErrors(parsed.error));
  return Object.keys(errors).length ? { errors } : { data: { ...parsed.data, cents, frequency: FREQUENCIES[parsed.data.sagedus] } };
}
