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
  'porcupine-suvatasandik': 'Lühike ja rahulik reis ookeanipõhja kohale, peaaegu viie kilomeetri sügavusele.',
};

// Footer link names (copy-et.md, footer "Ekspeditsioonid"), keyed by slug; others use the full name.
const FOOTER_NAME = {
  'mustad-suitsetajad': 'Mustad suitsetajad',
  'kermadeci-suvik': 'Kermadeci süvik',
  'frami-vain': 'Jää all Frami väinas',
};

// Home "Ajakava ja uudised" (copy-et.md, Avaleht). The four non-expedition rows are fixed copy;
// the expedition rows come from the database: the next SCHEDULE_EXPEDITIONS published expeditions by
// start date (from today on), merged with the fixed rows in date order. M3 had two such rows.
const SCHEDULE_FIXED = [
  { iso: '2027-01-14', clock: '18:00', event: 'Avalik loeng: elu ilma päikesevalguseta', place: 'DeepCurrenti keskus, Tallinn' },
  { iso: '2027-01-28', clock: '19:00', event: 'Veebiseminar: kuidas ekspeditsioonil osaleda', place: 'Veebis' },
  { iso: '2027-02-11', clock: '10:00', event: 'Registreerimine 2027. aasta hooajale avaneb', place: 'Veebis' },
  { iso: '2027-03-04', clock: '17:30', event: 'Avatud labor: vaata süvamere proove mikroskoobi all', place: 'DeepCurrenti keskus, Tallinn' },
];
export const SCHEDULE_EXPEDITIONS = 2;
// Short place names of M3's two schedule rows, keyed by slug; other expeditions show their ocean.
const SCHEDULE_PLACE = {
  'hawaii-sugavrifid': "Au'au kanal, Hawaii",
  'porcupine-suvatasandik': 'Põhja-Atlant',
};
const dmy = (iso) => iso.split('-').reverse().join('.'); // "2027-04-12" -> "12.04.2027"
const localIsoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function schedule(published, today = localIsoDate(new Date())) {
  const fixed = SCHEDULE_FIXED.map((r) => ({ ...r, dateText: dmy(r.iso), timeText: r.clock.replace(':', '.') }));
  const exps = published
    .filter((e) => e.algus >= today)
    .sort((a, b) => a.algus.localeCompare(b.algus) || a.id - b.id)
    .slice(0, SCHEDULE_EXPEDITIONS)
    .map((e) => ({
      iso: e.algus,
      dateText: dmy(e.algus),
      clock: null,
      event: `Ekspeditsioon „${e.nimi}“ algab`,
      place: SCHEDULE_PLACE[e.slug] ?? e.ookean,
    }));
  // Stable merge: on the same day a fixed row stays before an expedition row.
  return [...fixed, ...exps].sort((a, b) => a.iso.localeCompare(b.iso));
}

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
// "2 300 meetri" and "480 km" never split across lines: a no-break space inside the number and before "km" (as in M3)
const keepNumbers = (t) => t.replace(/(\d) (\d{3})(?!\d)/g, `$1${NBSP}$2`).replace(/(\d) km\b/g, `$1${NBSP}km`);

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
    asukoht: keepNumbers(row.location),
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
      schedule: schedule(all),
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

  // ----- /ekspeditsioonid/: server-side filter, search, sort and pagination -----
  // One fixed statement for the count and one for the page: every filter is a parameter that is NULL when
  // unused, and the sort is a parameter that picks one of the CASE columns (only SORTS keys reach it),
  // so no SQL text is ever built, not even from our own constants (test/sql-params.test.js checks this).
  db.function('dc_fold', { deterministic: true }, (t) => (t == null ? null : foldText(String(t))));
  const listCount = db.prepare(`SELECT COUNT(*) AS n FROM expeditions
    WHERE published = 1
      AND (@cat IS NULL OR category = @cat)
      AND (@ocean IS NULL OR region = @ocean)
      AND (@dmin IS NULL OR depth_m BETWEEN @dmin AND @dmax)
      AND (@daysmin IS NULL OR duration_days BETWEEN @daysmin AND @daysmax)
      AND (@q IS NULL OR instr(dc_fold(name || ' ' || short_description || ' ' || location || ' ' || region || ' ' || category), @q) > 0)`);
  const listPage = db.prepare(`SELECT * FROM expeditions
    WHERE published = 1
      AND (@cat IS NULL OR category = @cat)
      AND (@ocean IS NULL OR region = @ocean)
      AND (@dmin IS NULL OR depth_m BETWEEN @dmin AND @dmax)
      AND (@daysmin IS NULL OR duration_days BETWEEN @daysmin AND @daysmax)
      AND (@q IS NULL OR instr(dc_fold(name || ' ' || short_description || ' ' || location || ' ' || region || ' ' || category), @q) > 0)
    ORDER BY
      CASE WHEN @sort = 'hind-odavam' THEN price_eur END ASC,
      CASE WHEN @sort = 'hind-kallim' THEN price_eur END DESC,
      CASE WHEN @sort = 'sugavus' THEN depth_m END DESC,
      CASE WHEN @sort = 'kestus' THEN duration_days END ASC,
      start_date, id
    LIMIT @limit OFFSET @offset`);

  // query = req.query (strings, or arrays when a key repeats). Returns the rows of one page + paging.
  function list(query = {}, { pageSize = LIST_PAGE_SIZE } = {}) {
    const all = allPublished();
    const s = site(all);
    const state = listState(query, s);
    const params = {
      cat: s.categories.find((c) => c.key === state.kategooria)?.name ?? null,
      ocean: s.oceans.find((o) => o.key === state.asukoht)?.name ?? null,
      dmin: null, dmax: null, daysmin: null, daysmax: null,
      q: state.q ? foldText(state.q) : null,
    };
    const depth = DEPTH_BANDS.find((b) => b.key === state.sugavus);
    if (depth) Object.assign(params, { dmin: depth.min, dmax: depth.max });
    const days = DAY_BANDS.find((b) => b.key === state.kestus);
    if (days) Object.assign(params, { daysmin: days.min, daysmax: days.max });

    const total = listCount.get(params).n;
    const pages = Math.max(1, Math.ceil(total / pageSize));
    // Page bounds: no number, 0, negative or not a whole number -> page 1; past the end -> the last page.
    const asked = /^\d+$/.test(state.lk) ? Number(state.lk) : 1;
    const page = Math.min(Math.max(asked, 1), pages);
    const byId = new Map(all.map((e) => [e.id, e]));
    const rows = listPage.all({ ...params, sort: state.jarjesta, limit: pageSize, offset: (page - 1) * pageSize });
    const items = rows.map((r) => byId.get(r.id));

    const href = (over = {}) => listHref({ ...state, ...over });
    return {
      site: s,
      state,
      items,
      total,
      countText: total === 1 ? 'Leitud 1 ekspeditsioon' : `Leitud ${total} ekspeditsiooni`,
      page,
      pages,
      paged: pages > 1,
      prevHref: page > 1 ? href({ lk: String(page - 1) }) : null,
      nextHref: page < pages ? href({ lk: String(page + 1) }) : null,
      pageLinks: Array.from({ length: pages }, (_, i) => ({ n: i + 1, href: href({ lk: String(i + 1) }), current: i + 1 === page })),
      resetHref: listHref({ jarjesta: state.jarjesta }),
      // The visitor has searched, filtered or sorted: the depth pins then show their end state, as in M3 after a change.
      settled: ['q', 'kategooria', 'asukoht', 'sugavus', 'kestus'].some((k) => state[k]) || state.jarjesta !== DEFAULT_SORT,
      activeFilters: ['asukoht', 'sugavus', 'kestus'].filter((k) => state[k]).length,
    };
  }

  return { allPublished, site, detail, list };
}

// ----- list state (query string -> known values only) -----
export const LIST_PAGE_SIZE = 4;
export const DEFAULT_SORT = 'kuupaev';
// The sort whitelist: the only values that reach the @sort parameter (the CASE columns in listPage).
// Ties: start date, then id (as M3's stable JS sort).
export const SORTS = {
  kuupaev: 'start_date, id',
  'hind-odavam': 'price_eur, start_date, id',
  'hind-kallim': 'price_eur DESC, start_date, id',
  sugavus: 'depth_m DESC, start_date, id',
  kestus: 'duration_days, start_date, id',
};
export const SEARCH_MAX = 100;
// Search is case- and accent-insensitive: "suvik" finds "süvik", "KERMADEC" finds "Kermadeci".
export const foldText = (t) => t.toLocaleLowerCase('et').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const one = (v) => (typeof v === 'string' ? v : Array.isArray(v) && typeof v[0] === 'string' ? v[0] : '');

// Unknown filter values count as "Kõik" (as M3's filters.js did); an unknown sort is the default sort.
export function listState(query, s) {
  const pick = (v, keys) => (keys.includes(v) ? v : '');
  const q = one(query.q).replace(/\s+/g, ' ').trim().slice(0, SEARCH_MAX);
  const sort = one(query.jarjesta);
  return {
    q,
    kategooria: pick(one(query.kategooria), s.categories.map((c) => c.key)),
    asukoht: pick(one(query.asukoht), s.oceans.map((o) => o.key)),
    sugavus: pick(one(query.sugavus), DEPTH_BANDS.map((b) => b.key)),
    kestus: pick(one(query.kestus), DAY_BANDS.map((b) => b.key)),
    jarjesta: Object.hasOwn(SORTS, sort) ? sort : DEFAULT_SORT,
    lk: one(query.lk).trim(),
  };
}

// The list URL for a state: only the keys that are set, the default sort and page 1 left out.
export function listHref(state) {
  const p = new URLSearchParams();
  for (const k of ['q', 'kategooria', 'asukoht', 'sugavus', 'kestus']) if (state[k]) p.set(k, state[k]);
  if (state.jarjesta && state.jarjesta !== DEFAULT_SORT) p.set('jarjesta', state.jarjesta);
  if (state.lk && state.lk !== '1') p.set('lk', state.lk);
  const qs = p.toString();
  return qs ? `/ekspeditsioonid/?${qs}` : '/ekspeditsioonid/';
}
