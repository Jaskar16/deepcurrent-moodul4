// Server-side validation schemas (zod). The browser's checks are only a convenience.
import { z } from 'zod';

export const loginSchema = z.object({
  email: z
    .string({ error: 'Kirjuta e-posti aadress.' })
    .trim()
    .min(1, 'Kirjuta e-posti aadress.')
    .max(254, 'E-posti aadress on liiga pikk.')
    .pipe(z.email('Kontrolli e-posti aadressi, näiteks nimi@domeen.ee.')),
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
    .min(min, `${capital(label)} peab olema vähemalt ${min} tähemärki.`)
    .max(max, `${capital(label)} võib olla kuni ${max} tähemärki.`);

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
        .min(min, `${capital(label)} peab olema vähemalt ${min}.`)
        .max(max, `${capital(label)} võib olla kuni ${max}.`)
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

const optional = (max, label) =>
  z
    .string()
    .trim()
    .max(max, `${capital(label)} võib olla kuni ${max} tähemärki.`)
    .optional()
    .transform((v) => (v ? v : null));

function capital(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const DAY = 24 * 60 * 60 * 1000;

export const expeditionSchema = z
  .object({
    name: text('nimi', 3, 120),
    category: z.enum(CATEGORIES, { error: 'Vali kategooria.' }),
    short_description: text('lühikirjeldus', 20, 300),
    description: text('kirjeldus', 50, 5000),
    location: text('asukoht', 3, 160),
    region: text('ookean või meri', 3, 80),
    coordinates: optional(80, 'koordinaadid'),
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
  })
  .superRefine((e, ctx) => {
    if (e.end_date < e.start_date) {
      ctx.addIssue({ code: 'custom', path: ['end_date'], message: 'Lõppkuupäev ei saa olla enne alguskuupäeva.' });
    } else {
      const days = Math.round((Date.parse(e.end_date) - Date.parse(e.start_date)) / DAY) + 1;
      if (e.duration_days !== days) {
        ctx.addIssue({
          code: 'custom',
          path: ['duration_days'],
          message: `Kestus peab vastama kuupäevadele: ${days} päeva.`,
        });
      }
    }
    if (e.seats_free > e.seats_total) {
      ctx.addIssue({ code: 'custom', path: ['seats_free'], message: 'Vabu kohti ei saa olla rohkem kui kohti kokku.' });
    }
  });

// Image alt text: required, because every picture on the public site needs one.
export const altSchema = text('pildi kirjeldus (alt-tekst)', 10, 250);
