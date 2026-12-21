// Data for the public pages, read from the database and shaped exactly like module 3's build-time
// context (moodul3/vite.config.js withView), so the M3 templates and partials render unchanged.
// Only published expeditions are ever read here: unpublished ones don't exist for the public site.
import { depthPercent, zoneOf, zoneIndex, ZONES } from './depth.js';
import { formatNumber } from '../helpers.js';

const MONTHS = ['jaanuar', 'veebruar', 'märts', 'aprill', 'mai', 'juuni', 'juuli', 'august', 'september', 'oktoober', 'november', 'detsember'];
const NBSP = '\u00A0';
const num = (n) => formatNumber(n);

// "2027-06-08", "2027-06-21" -> "8.–21. juuni 2027" (same as M3)
export function dateRange(a, b) {
  const [y1, m1, d1] = a.split('-').map(Number);
  const [y2, m2, d2] = b.split('-').map(Number);
  if (y1 === y2 && m1 === m2) return `${d1}.–${d2}.${NBSP}${MONTHS[m2 - 1]} ${y2}`;
  if (y1 === y2) return `${d1}.${NBSP}${MONTHS[m1 - 1]} – ${d2}.${NBSP}${MONTHS[m2 - 1]} ${y2}`;
  return `${d1}.${NBSP}${MONTHS[m1 - 1]} ${y1} – ${d2}.${NBSP}${MONTHS[m2 - 1]} ${y2}`;
}

// Slider lines (copy-et.md, Avaleht > Slaider "Populaarsed"), keyed by slug, as in M3.
// An expedition added in the admin has no line of its own: its short description is used.
const SLIDE_TEXT = {
  'mustad-suitsetajad': 'Kuum mineraalirikas vesi ja elu, mis ei vaja päikest.',
  'kermadeci-suvik': `Maandur laskub 9${NBSP}800 meetri sügavusele.`,
  'hawaii-sugavrifid': 'Ainus reis, kus laskud ise allveesõidukiga.',
  'porcupine-suvatasandik': 'Lühike ja rahulik reis peaaegu viie kilomeetri sügavuse põhja kohale.',
};

// Footer link names (copy-et.md, footer "Ekspeditsioonid"), keyed by slug; others use the full name.
const FOOTER_NAME = {
  'mustad-suitsetajad': 'Mustad suitsetajad',
  'kermadeci-suvik': 'Kermadeci süvik',
  'frami-vain': 'Jää all Frami väinas',
};

export const slugify = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Filter bands (copy-et.md section 2). "kuni" includes the limit, "üle 4 000" = > 4 000.
// min/max are what the server-side filter puts into the SQL (as parameters).
export const DEPTH_BANDS = [
  { key: 'kuni-1000', label: `Kuni 1${NBSP}000 m`, min: 0, max: 1000 },
  { key: '1000-4000', label: `1${NBSP}000–4${NBSP}000 m`, min: 1001, max: 4000 },
  { key: 'ule-4000', label: `Üle 4${NBSP}000 m`, min: 4001, max: 11000 },
];
export const DAY_BANDS = [
  { key: 'kuni-10', label: 'Kuni 10 päeva', min: 1, max: 10 },
  { key: '11-14', label: '11–14 päeva', min: 11, max: 14 },
  { key: '15-ja-rohkem', label: '15 päeva ja rohkem', min: 15, max: 100000 },
];
const bandOf = (bands, v) => bands.find((b) => v >= b.min && v <= b.max) ?? bands[bands.length - 1];
const seatsText = (n) => (n === 0 ? 'Kohad on täis' : n === 1 ? '1 vaba koht' : `${n} vaba kohta`);
const keepNumbers = (t) => t.replace(/(\d) (\d{3})(?!\d)/g, `$1${NBSP}$2`);

function imageUrls(img) {
  const widths = img.widths.split(',').map(Number);
  const dir = img.source === 'upload' ? '/uploads/expeditions' : '/images/expeditions';
  const url = (w) => `${dir}/${img.file}-${w}.webp`;
  return { src: url(widths[0]), srcset: widths.map((w) => `${url(w)} ${w}w`).join(', '), alt: img.alt };
}

// One DB row (+ its images) -> the M3 view shape (Estonian keys as in expeditions.json).
function toView(row, images) {
  const pics = images.map(imageUrls);
  const z = zoneOf(row.depth_m);
  return {
    id: row.id,
    slug: row.slug,
    nimi: row.name,
    kategooria: row.category,
    luhikirjeldus: keepNumbers(row.short_description),
    kirjeldus: keepNumbers(row.description),
    asukoht: row.location,
    ookean: row.region,
    koordinaadid: row.coordinates,
    sugavus_m: row.depth_m,
    kestus_paeva: row.duration_days,
    hind_eur: row.price_eur,
    algus: row.start_date,
    lopp: row.end_date,
    kohti_kokku: row.seats_total,
    kohti_vabu: row.seats_free,
    raskusaste: row.difficulty,
    featured: row.featured === 1,
    popular: row.popular === 1,
    depthText: num(row.depth_m),
    priceText: num(row.price_eur),
    dateText: dateRange(row.start_date, row.end_date),
    depthPct: depthPercent(row.depth_m).toFixed(2),
    zoneName: z.name,
    zoneLine: z.line,
    zoneIdx: zoneIndex(row.depth_m),
    image: pics[0] ?? null,
    footerNimi: FOOTER_NAME[row.slug] ?? row.name,
    slideText: SLIDE_TEXT[row.slug] ?? keepNumbers(row.short_description),
    seatsText: seatsText(row.seats_free),
    full: row.seats_free === 0,
    catKey: slugify(row.category),
    oceanKey: slugify(row.region),
    depthKey: bandOf(DEPTH_BANDS, row.depth_m).key,
    daysKey: bandOf(DAY_BANDS, row.duration_days).key,
    images: pics.map((name, i) => ({ name, n: i + 1, total: pics.length, first: i === 0 })),
    polar: row.category === 'Polaarmeri',
  };
}

export function createPublicData(db) {
  const q = {
    published: db.prepare('SELECT * FROM expeditions WHERE published = 1 ORDER BY start_date, id'),
    bySlug: db.prepare('SELECT * FROM expeditions WHERE slug = ? AND published = 1'),
    images: db.prepare(`
      SELECT i.* FROM expedition_images i JOIN expeditions e ON e.id = i.expedition_id
      WHERE e.published = 1 ORDER BY i.expedition_id, i.sort, i.id
    `),
    imagesOf: db.prepare('SELECT * FROM expedition_images WHERE expedition_id = ? ORDER BY sort, id'),
  };

  function allPublished() {
    const byExp = new Map();
    for (const img of q.images.all()) {
      if (!byExp.has(img.expedition_id)) byExp.set(img.expedition_id, []);
      byExp.get(img.expedition_id).push(img);
    }
    return q.published.all().map((r) => toView(r, byExp.get(r.id) ?? []));
  }

  // The `site` object of M3's templates, built from the published expeditions.
  function site(all = allPublished()) {
    const unique = (arr) => [...new Set(arr)];
    const countBy = (key, value) => all.filter((e) => e[key] === value).length;
    const byId = [...all].sort((a, b) => a.id - b.id); // M3 lists these in the JSON (= seed id) order
    return {
      featured: byId.filter((e) => e.featured),
      popular: byId.filter((e) => e.popular),
      all,
      total: all.length,
      categories: unique(byId.map((e) => e.kategooria)).map((name) => ({ name, key: slugify(name) })),
      oceans: unique(byId.map((e) => e.ookean)).map((name) => ({ name, key: slugify(name), count: countBy('ookean', name) }))
        .sort((a, b) => b.count - a.count),
      depthBands: DEPTH_BANDS.map((b) => ({ ...b, count: all.filter((e) => e.depthKey === b.key).length })),
      dayBands: DAY_BANDS.map((b) => ({ ...b, count: all.filter((e) => e.daysKey === b.key).length })),
      zones: ZONES.map((z) => ({ ...z, fromText: num(z.from), pct: depthPercent(z.from).toFixed(2) })),
      popularCount: byId.filter((e) => e.popular).length,
    };
  }

  // Detail page: the expedition + "Vaata ka" (the next three by date, wrapping), as in M3.
  function detail(slug) {
    const row = q.bySlug.get(slug);
    if (!row) return null;
    const all = allPublished();
    const page = toView(row, q.imagesOf.all(row.id));
    const i = all.findIndex((x) => x.slug === page.slug);
    const related = [1, 2, 3].map((k) => all[(i + k) % all.length]).filter((e) => e.slug !== page.slug);
    return { site: site(all), page, related: [...new Map(related.map((e) => [e.slug, e])).values()] };
  }

  return { allPublished, site, detail };
}
