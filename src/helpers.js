// Handlebars helpers. Output is escaped by Handlebars ({{ }}), so helpers return plain strings.
const priceFormat = new Intl.NumberFormat('et-EE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const numberFormat = new Intl.NumberFormat('et-EE');
const dateFormat = new Intl.DateTimeFormat('et-EE', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' });

export const helpers = {
  price: (eur) => priceFormat.format(eur),
  number: (n) => numberFormat.format(n),
  date: (iso) => dateFormat.format(new Date(`${iso}T00:00:00Z`)),
  eq: (a, b) => a === b,
  year: () => new Date().getFullYear(),
};
