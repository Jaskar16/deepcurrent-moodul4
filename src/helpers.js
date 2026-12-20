// Handlebars helpers. Output is escaped by Handlebars ({{ }}), so helpers return plain strings.
const NBSP = '\u00A0';
const dateFormat = new Intl.DateTimeFormat('et-EE', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' });

// "4850" -> "4 850", "12000" -> "12 000" (no-break space), like the site copy.
// Intl et-EE leaves 4-digit numbers ungrouped ("4850"), so the grouping is done here.
export function formatNumber(n) {
  const value = Number(n);
  if (!Number.isFinite(value)) return '';
  const sign = value < 0 ? '-' : '';
  return sign + String(Math.round(Math.abs(value))).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
}

export const helpers = {
  // {{number depth_m}} -> "4 850"; {{number depth_m "m"}} -> "4 850 m"; {{price 4900}} -> "4 900 €".
  number: (n, unit) => formatNumber(n) + (typeof unit === 'string' ? NBSP + unit : ''),
  price: (eur) => formatNumber(eur) + NBSP + '€',
  date: (iso) => dateFormat.format(new Date(`${iso}T00:00:00Z`)),
  eq: (a, b) => a === b,
  // {{concat "/a/" id}} -> "/a/5" (the last argument is Handlebars' options object).
  concat: (...parts) => parts.slice(0, -1).join(''),
  year: () => new Date().getFullYear(),
  add: (a, b) => Number(a) + Number(b),
  // Upload slots on the image form: image_1 .. image_3.
  slots: () => [1, 2, 3],
};
