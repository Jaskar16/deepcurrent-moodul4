// Handlebars helpers. Output is escaped by Handlebars ({{ }}), so helpers return plain strings.
import fs from 'node:fs';

const NBSP = '\u00A0';
// Alt texts of module 3's static images (hero, mascot), copied by npm run assets.
const M3_ALT = JSON.parse(fs.readFileSync(new URL('./lib/m3-alt-tekstid.json', import.meta.url), 'utf8')).alt;
const dateFormat = new Intl.DateTimeFormat('et-EE', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' });

// created_at is stored in UTC ("2027-01-14 22:30:00"); the admin lists show Estonian time: "15.1.2027 00.30".
const clockFormat = new Intl.DateTimeFormat('et-EE', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Tallinn' });
const estonianParts = (d) => Object.fromEntries(clockFormat.formatToParts(d).map((x) => [x.type, x.value]));
function estonianTime(utc) {
  const p = estonianParts(new Date(`${utc.replace(' ', 'T')}Z`));
  return `${p.day}.${p.month}.${p.year} ${p.hour}.${p.minute}`;
}
// Today's date in Estonia, whatever time zone the server runs in: "2027-01-15".
export function estonianDate(d = new Date()) {
  const p = estonianParts(d);
  return `${p.year}-${p.month.padStart(2, '0')}-${p.day.padStart(2, '0')}`;
}

// "4850" -> "4 850", "12000" -> "12 000" (no-break space), like the site copy.
// Intl et-EE leaves 4-digit numbers ungrouped ("4850"), so the grouping is done here.
export function formatNumber(n) {
  const value = Number(n);
  if (!Number.isFinite(value)) return '';
  const sign = value < 0 ? '-' : '';
  return sign + String(Math.round(Math.abs(value))).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
}

// {{alt '01-hero-station'}} in the module 3 Home template. Registered for the public views only
// (src/routes/public.js), because the admin views use {{alt}} as an image's own alt field.
export function m3Alt(key) {
  if (!(key in M3_ALT)) throw new Error(`No alt text for ${key}`);
  return M3_ALT[key];
}

export const helpers = {
  // {{number depth_m}} -> "4 850"; {{number depth_m "m"}} -> "4 850 m"; {{price 4900}} -> "4 900 €".
  number: (n, unit) => formatNumber(n) + (typeof unit === 'string' ? NBSP + unit : ''),
  price: (eur) => formatNumber(eur) + NBSP + '€',
  date: (iso) => dateFormat.format(new Date(`${iso}T00:00:00Z`)),
  time: estonianTime,
  // {{days 1}} -> "päev", {{days 14}} -> "päeva"
  days: (n) => (Number(n) === 1 ? 'päev' : 'päeva'),
  eq: (a, b) => a === b,
  // {{concat "/a/" id}} -> "/a/5" (the last argument is Handlebars' options object).
  concat: (...parts) => parts.slice(0, -1).join(''),
  year: () => new Date().getFullYear(),
  add: (a, b) => Number(a) + Number(b),
  // Upload slots on the image form: image_1 .. image_3.
  slots: () => [1, 2, 3],
  // Used by the module 3 templates and partials.
  inc: (i) => Number(i) + 1,
  gt: (a, b) => a > b,
};
