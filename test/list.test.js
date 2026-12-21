// /ekspeditsioonid/ server-side filter, search, sort and pagination (M4-3d).
// Every check asserts the exact slugs in the exact order. Seed (start date order):
// hawaii 04-12 (Vaikne, 130 m, 9 p, 4 900 €), porcupine 05-18 (Atlandi, 4 850 m, 10 p, 4 200 €),
// mustad 06-08 (Atlandi, 2 300 m, 14 p, 6 900 €), frami 08-05 (Põhja-Jäämeri, 2 500 m, 16 p, 7 600 €),
// great 09-14 (Atlandi, 1 500 m, 12 p, 5 800 €), kermadec 11-02 (Vaikne, 9 800 m, 18 p, 8 400 €).
import { test } from 'node:test';
import { startTestApp, client, check } from './helpers.js';

const H = 'hawaii-sugavrifid';
const P = 'porcupine-suvatasandik';
const M = 'mustad-suitsetajad';
const F = 'frami-vain';
const G = 'great-meteor';
const K = 'kermadeci-suvik';
const BY_DATE = [H, P, M, F, G, K];

const rowsIn = (html) => [...html.matchAll(/class="exp-row__title"[^>]*>\s*<a href="\/ekspeditsioonid\/([^/]+)\/"/g)].map((m) => m[1]);
const unescape = (s) => s.replace(/&#x3D;/g, '=').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;/g, "'");
const pagerIn = (html) => {
  const nav = html.match(/<nav class="pager"[\s\S]*?<\/nav>/)?.[0] ?? '';
  return [...nav.matchAll(/<a href="([^"]+)"([^>]*)>/g)].map((m) => ({ href: unescape(m[1]), current: m[2].includes('aria-current="page"'), label: m[2] }));
};
const countIn = (html) => html.match(/data-results-count>([^<]*)</)?.[1];
const emptyShown = (html) => /<div class="empty" data-empty>/.test(html);

async function expectRows(t, c, url, slugs, extra = '') {
  const r = await c.req(url);
  const got = rowsIn(r.body);
  await check(t, `${url} -> 200, rows ${slugs.join(',') || '(none)'}${extra}`, r.status === 200 && got.join() === slugs.join(), `${r.status} ${got.join()}`);
  return r;
}

test('List filters: each filter gives its exact rows, in start date order', async (t) => {
  // Page size 6 here so every match is on one page (the default is 4; paging has its own tests below and in public.test.js).
  const { base } = await startTestApp(t, { listPageSize: 6 });
  const c = client(base);
  const cases = [
    ['/ekspeditsioonid/', BY_DATE],
    ['/ekspeditsioonid/?kategooria=suvikud', [K]],
    ['/ekspeditsioonid/?kategooria=polaarmeri', [F]],
    ['/ekspeditsioonid/?kategooria=hudrotermaalallikad', [M]],
    ['/ekspeditsioonid/?asukoht=atlandi-ookean', [P, M, G]],
    ['/ekspeditsioonid/?asukoht=vaikne-ookean', [H, K]],
    ['/ekspeditsioonid/?asukoht=pohja-jaameri', [F]],
    ['/ekspeditsioonid/?sugavus=kuni-1000', [H]],
    ['/ekspeditsioonid/?sugavus=1000-4000', [M, F, G]],
    ['/ekspeditsioonid/?sugavus=ule-4000', [P, K]],
    ['/ekspeditsioonid/?kestus=kuni-10', [H, P]],
    ['/ekspeditsioonid/?kestus=11-14', [M, G]],
    ['/ekspeditsioonid/?kestus=15-ja-rohkem', [F, K]],
    ['/ekspeditsioonid/?asukoht=atlandi-ookean&sugavus=1000-4000', [M, G]],
    ['/ekspeditsioonid/?asukoht=vaikne-ookean&kestus=kuni-10', [H]],
    ['/ekspeditsioonid/?kategooria=suvikud&asukoht=atlandi-ookean', []],
    // unknown values count as "Kõik" (as M3's filters.js): the full list
    ['/ekspeditsioonid/?kategooria=ei-ole&asukoht=marss&sugavus=99&kestus=x', BY_DATE],
    // a repeated key: the first value counts
    ['/ekspeditsioonid/?kategooria=suvikud&kategooria=polaarmeri', [K]],
  ];
  for (const [url, slugs] of cases) await expectRows(t, c, url, slugs);

  let r = await c.req('/ekspeditsioonid/?asukoht=atlandi-ookean&sugavus=1000-4000');
  await check(t, 'Count is the number of matches: "Leitud 2 ekspeditsiooni"', countIn(r.body) === 'Leitud 2 ekspeditsiooni', countIn(r.body));
  await check(t, 'The form shows the chosen filters (selected options, no JS needed)',
    r.body.includes('<option value="atlandi-ookean" selected>') && r.body.includes('<option value="1000-4000" selected>') &&
    r.body.includes('value="" checked> <span>Kõik') && (r.body.match(/ selected>/g) || []).length === 3, 'selected state'); // + the default sort
  r = await c.req('/ekspeditsioonid/?kategooria=suvikud');
  await check(t, 'One match: "Leitud 1 ekspeditsioon", chip "Süvikud" checked, "Kõik" not',
    countIn(r.body) === 'Leitud 1 ekspeditsioon' && r.body.includes('value="suvikud" checked') && !r.body.includes('value="" checked'), countIn(r.body));
  r = await c.req('/ekspeditsioonid/?kategooria=suvikud&asukoht=atlandi-ookean');
  await check(t, 'No match: count 0, list hidden, empty state shown with a plain "Tühjenda filtrid" link',
    countIn(r.body) === 'Leitud 0 ekspeditsiooni' && /data-results hidden>/.test(r.body) && emptyShown(r.body) && r.body.includes('<a class="btn btn--ghost" href="/ekspeditsioonid/">Tühjenda filtrid</a>'), countIn(r.body));
  r = await c.req('/ekspeditsioonid/');
  await check(t, 'Unfiltered at page size 6: count 6, empty state hidden, no page links (6 fit on one page)',
    countIn(r.body) === 'Leitud 6 ekspeditsiooni' && !emptyShown(r.body) && pagerIn(r.body).length === 0 && !r.body.includes('class="pager"'), countIn(r.body));
  await check(t, 'M3 in-page filter script is off on this page (no data-filters), M4 form marker present',
    !/data-filters[\s>]/.test(r.body) && r.body.includes('data-m4-filters') && r.body.includes('/css/m4-list.css'));
});

test('List sort: each whitelisted sort gives its exact order; anything else is the default order', async (t) => {
  // Page size 6 so the whole order is on one page (the default is 4).
  const { base, db } = await startTestApp(t, { listPageSize: 6 });
  const c = client(base);
  const sorts = [
    ['kuupaev', BY_DATE],
    ['hind-odavam', [P, H, G, M, F, K]],
    ['hind-kallim', [K, F, M, G, H, P]],
    ['sugavus', [K, P, F, M, G, H]],
    ['kestus', [H, P, G, M, F, K]],
  ];
  for (const [key, slugs] of sorts) {
    const r = await expectRows(t, c, `/ekspeditsioonid/?jarjesta=${key}`, slugs);
    await check(t, `Sort ${key}: its option is selected`, r.body.includes(`<option value="${key}" selected>`));
  }
  await expectRows(t, c, '/ekspeditsioonid/?asukoht=atlandi-ookean&jarjesta=hind-kallim', [M, G, P], ' (filter + sort)');
  // Not on the whitelist: the default order, never a column name or SQL from the query, never a 500.
  for (const bad of ['price_eur', 'name', 'depth_m%20DESC', 'name;DROP%20TABLE%20expeditions', '__proto__', 'constructor', 'toString', '1', '', 'HIND-ODAVAM']) {
    const r = await expectRows(t, c, `/ekspeditsioonid/?jarjesta=${bad}`, BY_DATE, ' (invalid sort -> default)');
    await check(t, `Invalid sort "${bad}": the default option is selected, no SQL error text`, r.body.includes('<option value="kuupaev" selected>') && !/SQLITE|syntax error/i.test(r.body));
  }
  // A tie is broken by start date (as M3's stable JS sort): give porcupine hawaii's price.
  db.prepare('UPDATE expeditions SET price_eur = 4900 WHERE slug = ?').run(P);
  await expectRows(t, c, '/ekspeditsioonid/?jarjesta=hind-odavam', [H, P, G, M, F, K], ' (price tie -> earlier start first)');
  await expectRows(t, c, '/ekspeditsioonid/?jarjesta=hind-kallim', [K, F, M, G, H, P], ' (price tie -> earlier start first)');
});

test('List search: case and accent insensitive, literal (no wildcards), combines with filters', async (t) => {
  const { base, db } = await startTestApp(t);
  const c = client(base);
  const cases = [
    ['süvik', [K]],
    ['SUVIK', [K]],
    ['Hawaii', [H]],
    ['atlandi', [P, M, G]],
    ["Rainbow'", [M]],
    ['  atlandi   ', [P, M, G]],
    ['vulkaan', []],
    ['%', []],
    ['_', []],
    ["' OR 1=1--", []],
  ];
  for (const [q, slugs] of cases) await expectRows(t, c, `/ekspeditsioonid/?q=${encodeURIComponent(q)}`, slugs, ` (q=${q})`);
  await expectRows(t, c, '/ekspeditsioonid/?q=atlandi&kestus=11-14', [M, G], ' (search + filter)');
  await expectRows(t, c, '/ekspeditsioonid/?q=atlandi&jarjesta=sugavus', [P, M, G], ' (search + sort)');
  const r = await c.req('/ekspeditsioonid/?q=%20%20Hawaii%20');
  await check(t, 'The search box keeps the (trimmed) query and has a label', r.body.includes('<label for="f-otsing">Otsi ekspeditsiooni</label>') &&
    /<input id="f-otsing" type="search" name="q" value="Hawaii"/.test(r.body));
  const long = 'a'.repeat(500);
  const rl = await c.req(`/ekspeditsioonid/?q=${long}`);
  await check(t, 'A 500-character query is cut to 100 characters, 200, no rows', rl.status === 200 && rl.body.includes(`value="${'a'.repeat(100)}"`) && !rl.body.includes('a'.repeat(101)) && rowsIn(rl.body).length === 0);
  // a new published expedition is found by its stored name (the search reads the database, not a copy)
  db.prepare("UPDATE expeditions SET name = 'Õhtune Õngitsus' WHERE slug = ?").run(G);
  await expectRows(t, c, '/ekspeditsioonid/?q=ohtune%20ongitsus', [G], ' (renamed in the DB, found accent-insensitive)');
});

test('List search and stored content are escaped (XSS)', async (t) => {
  const { base, db } = await startTestApp(t, { listPageSize: 2 });
  const c = client(base);
  const payload = '"><script>alert(1)</script><img src=x onerror=alert(2)>';
  let r = await c.req(`/ekspeditsioonid/?q=${encodeURIComponent(payload)}`);
  await check(t, 'Reflected: the query is escaped in the search box, no raw <script> or <img onerror>', r.status === 200 &&
    r.body.includes('value="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;&lt;img src&#x3D;x onerror&#x3D;alert(2)&gt;"') &&
    !r.body.includes('<script>alert(1)') && !r.body.includes('<img src=x'));
  db.prepare('UPDATE expeditions SET name = ? WHERE slug = ?').run('<script>alert(3)</script> Atlandi', M);
  r = await c.req('/ekspeditsioonid/?q=atlandi');
  await check(t, 'Stored: a found name with HTML is escaped', r.body.includes('&lt;script&gt;alert(3)&lt;/script&gt; Atlandi') && !r.body.includes('<script>alert(3)'));
  r = await c.req(`/ekspeditsioonid/?q=atlandi&asukoht=atlandi-ookean&x=${encodeURIComponent('"><b>')}`);
  const links = pagerIn(r.body);
  await check(t, 'Page links carry the query escaped (no raw quote breaks the href)', links.length > 0 && links.every((l) => l.href.startsWith('/ekspeditsioonid/?q=atlandi&asukoht=atlandi-ookean')) && !r.body.includes('"><b>'), JSON.stringify(links));
});

test('List pages: 4 per page, exact rows per page, links keep every filter, bounded page numbers', async (t) => {
  const { base } = await startTestApp(t, { listPageSize: 4 });
  const c = client(base);
  let r = await expectRows(t, c, '/ekspeditsioonid/', [H, P, M, F], ' (page 1)');
  await check(t, 'Page 1: count is all matches (6), links 1 (current), 2, "Järgmine" -> ?lk=2, no "Eelmine"', countIn(r.body) === 'Leitud 6 ekspeditsiooni' &&
    JSON.stringify(pagerIn(r.body).map((l) => [l.href, l.current])) === JSON.stringify([['/ekspeditsioonid/', true], ['/ekspeditsioonid/?lk=2', false], ['/ekspeditsioonid/?lk=2', false]]) &&
    r.body.includes('rel="next"') && !r.body.includes('rel="prev"'), JSON.stringify(pagerIn(r.body)));
  r = await expectRows(t, c, '/ekspeditsioonid/?lk=2', [G, K], ' (page 2)');
  await check(t, 'Page 2: "Eelmine" -> page 1, 2 is current, no "Järgmine"', r.body.includes('rel="prev"') && !r.body.includes('rel="next"') &&
    pagerIn(r.body).find((l) => l.current)?.label.includes('Lehekülg 2') && pagerIn(r.body)[0].href === '/ekspeditsioonid/', JSON.stringify(pagerIn(r.body)));
  // Bounds: no number / 0 / negative / not a whole number -> page 1; past the end -> the last page. Never a 500.
  for (const lk of ['0', '-1', 'abc', '1.5', '', '%20', '1e3', '0x2']) await expectRows(t, c, `/ekspeditsioonid/?lk=${lk}`, [H, P, M, F], ` (lk=${lk} -> page 1)`);
  for (const lk of ['999', '3', '99999999999999999999999']) await expectRows(t, c, `/ekspeditsioonid/?lk=${lk}`, [G, K], ` (lk=${lk} -> last page 2)`);
  // Sort and filters + pages
  await expectRows(t, c, '/ekspeditsioonid/?jarjesta=hind-odavam&lk=2', [F, K], ' (sorted, page 2)');
  r = await c.req('/ekspeditsioonid/?jarjesta=hind-odavam');
  await check(t, 'Sorted page links keep the sort', pagerIn(r.body).map((l) => l.href).join() === '/ekspeditsioonid/?jarjesta=hind-odavam,/ekspeditsioonid/?jarjesta=hind-odavam&lk=2,/ekspeditsioonid/?jarjesta=hind-odavam&lk=2', JSON.stringify(pagerIn(r.body)));
  r = await expectRows(t, c, '/ekspeditsioonid/?asukoht=atlandi-ookean', [P, M, G], ' (3 matches, one page)');
  await check(t, 'One page of results: no page links', pagerIn(r.body).length === 0);
  await expectRows(t, c, '/ekspeditsioonid/?asukoht=atlandi-ookean&lk=2', [P, M, G], ' (lk=2 past the end -> the only page)');
  await expectRows(t, c, '/ekspeditsioonid/?q=a&kestus=15-ja-rohkem&jarjesta=sugavus', [K, F], ' (search + filter + sort)');
  const { base: base2 } = await startTestApp(t, { listPageSize: 1 });
  const c2 = client(base2);
  r = await expectRows(t, c2, '/ekspeditsioonid/?q=atlandi&asukoht=atlandi-ookean&sugavus=1000-4000&kestus=11-14&kategooria=veealused-maed&jarjesta=hind-kallim', [G], ' (1 per page)');
  r = await expectRows(t, c2, '/ekspeditsioonid/?q=atlandi&asukoht=atlandi-ookean&jarjesta=hind-kallim&lk=2', [G], ' (1 per page, page 2 of 3)');
  const hrefs = pagerIn(r.body).map((l) => l.href);
  await check(t, 'Every page link keeps q, asukoht and jarjesta', hrefs.length === 5 &&
    hrefs.every((h) => h.includes('q=atlandi') && h.includes('asukoht=atlandi-ookean') && h.includes('jarjesta=hind-kallim')) &&
    hrefs.join() === ['/ekspeditsioonid/?q=atlandi&asukoht=atlandi-ookean&jarjesta=hind-kallim',
      '/ekspeditsioonid/?q=atlandi&asukoht=atlandi-ookean&jarjesta=hind-kallim',
      '/ekspeditsioonid/?q=atlandi&asukoht=atlandi-ookean&jarjesta=hind-kallim&lk=2',
      '/ekspeditsioonid/?q=atlandi&asukoht=atlandi-ookean&jarjesta=hind-kallim&lk=3',
      '/ekspeditsioonid/?q=atlandi&asukoht=atlandi-ookean&jarjesta=hind-kallim&lk=3'].join(), JSON.stringify(hrefs));
  r = await c2.req('/ekspeditsioonid/?q=atlandi&asukoht=atlandi-ookean&jarjesta=hind-kallim&lk=2');
  await check(t, '"Tühjenda filtrid" keeps only the sort', r.body.includes('<a class="filters__reset" href="/ekspeditsioonid/?jarjesta&#x3D;hind-kallim">Tühjenda filtrid</a>'));
});

test('List: unpublished expeditions are left out of rows, counts, page totals and search', async (t) => {
  const { base, db } = await startTestApp(t, { listPageSize: 4 });
  const c = client(base);
  db.prepare('UPDATE expeditions SET published = 0 WHERE slug IN (?, ?)').run(H, K);
  let r = await expectRows(t, c, '/ekspeditsioonid/', [P, M, F, G], ' (4 published left, page 1)');
  await check(t, 'Count says 4, and 4 fit on one page: no page links', countIn(r.body) === 'Leitud 4 ekspeditsiooni' && pagerIn(r.body).length === 0, `${countIn(r.body)} ${JSON.stringify(pagerIn(r.body))}`);
  await expectRows(t, c, '/ekspeditsioonid/?lk=2', [P, M, F, G], ' (no page 2 with 4 published)');
  await expectRows(t, c, '/ekspeditsioonid/?q=SUVIK', [], ' (unpublished not found by search)');
  await expectRows(t, c, '/ekspeditsioonid/?asukoht=vaikne-ookean', [P, M, F, G], ' (its ocean has no published expedition: no such option, full list)');
  await expectRows(t, c, '/ekspeditsioonid/?kategooria=suvikud', [P, M, F, G], ' (its category chip is gone: full list)');
  await expectRows(t, c, '/ekspeditsioonid/?jarjesta=hind-kallim', [F, M, G, P], ' (sorted, unpublished left out)');
  r = await c.req('/ekspeditsioonid/?sugavus=ule-4000');
  await check(t, 'Depth filter: only the published deep one, count 1', rowsIn(r.body).join() === P && countIn(r.body) === 'Leitud 1 ekspeditsioon', rowsIn(r.body).join());
  // one more unpublished on top of 5 published -> 2 pages, not 3
  db.prepare('UPDATE expeditions SET published = 1 WHERE slug = ?').run(H);
  r = await expectRows(t, c, '/ekspeditsioonid/?lk=2', [G], ' (5 published: page 2 has 1)');
  await check(t, 'Page totals count published only: 2 pages, count 5', countIn(r.body) === 'Leitud 5 ekspeditsiooni' && pagerIn(r.body).filter((l) => /Lehekülg \d/.test(l.label)).length === 2, JSON.stringify(pagerIn(r.body)));
});
