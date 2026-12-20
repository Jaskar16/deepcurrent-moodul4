// URL slug from an expedition name. Estonian letters become plain Latin letters.
const MAP = { õ: 'o', ä: 'a', ö: 'o', ü: 'u', š: 's', ž: 'z' };

export function slugify(name) {
  return name
    .toLowerCase()
    .replace(/[õäöüšž]/g, (ch) => MAP[ch])
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // other accents: é -> e
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '') || 'ekspeditsioon';
}

// Adds -2, -3 ... until the slug is free. ignoreId = the row being edited.
export function uniqueSlug(db, name, ignoreId = null) {
  const base = slugify(name);
  const taken = db.prepare('SELECT 1 FROM expeditions WHERE slug = ? AND id IS NOT ?');
  let slug = base;
  for (let n = 2; taken.get(slug, ignoreId); n++) slug = `${base}-${n}`;
  return slug;
}
