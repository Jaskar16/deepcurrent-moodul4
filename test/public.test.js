// Public pages (module 3 views served from the database). Each test() starts its own app + DB.
import { test } from 'node:test';
import { startTestApp, client, tokenOf, check } from './helpers.js';
import { cspHash, inlineScripts } from '../src/lib/inline-scripts.js';

const NBSP = '\u00A0';
// Expedition slugs in the order a page links them (each card/row links its slug at least once).
const slugsIn = (html, re = /class="exp-(?:card|row)__title"[^>]*>\s*<a href="\/ekspeditsioonid\/([^/]+)\/"/g) =>
  [...html.matchAll(re)].map((m) => m[1]);
const slidesIn = (html) => slugsIn(html, /class="btn btn--primary slide__cta" href="\/ekspeditsioonid\/([^/]+)\/"/g);
const optionsIn = (html, selectId) => {
  const sel = html.match(new RegExp(`<select id="${selectId}"[\\s\\S]*?</select>`))?.[0] ?? '';
  return [...sel.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]);
};
const BY_DATE = ['hawaii-sugavrifid', 'porcupine-suvatasandik', 'mustad-suitsetajad', 'frami-vain', 'great-meteor', 'kermadeci-suvik'];

test('Every public page renders from the database', async (t) => {
  const { base } = await startTestApp(t);
  const c = client(base);
  const pages = [
    ['/', 'Uuri koos meiega ookeani sügavaimaid paiku'],
    ['/ekspeditsioonid/', 'Ekspeditsioonid 2027'],
    ['/ekspeditsioonid/mustad-suitsetajad/', 'Mustad suitsetajad Kesk-Atlandi seljakul'],
    ['/kontakt/', 'Kirjuta meile'],
    ['/registreerimine/', 'Tule merele või toeta uuringuid'],
  ];
  for (const [p, h1] of pages) {
    const r = await c.req(p);
    await check(t, `GET ${p} -> 200 with its heading`, r.status === 200 && r.body.includes(h1), `${r.status}`);
  }
  let r = await c.req('/');
  await check(t, 'Home: featured cards in seed order (3), popular slides (4)',
    slugsIn(r.body).join() === 'mustad-suitsetajad,kermadeci-suvik,frami-vain' &&
    slidesIn(r.body).join() === 'mustad-suitsetajad,kermadeci-suvik,hawaii-sugavrifid,porcupine-suvatasandik',
    `${slugsIn(r.body)} | ${slidesIn(r.body)}`);
  await check(t, 'Home: built M3 CSS/JS linked, hero still and station photo from /images', /\/assets\/main-[\w-]+\.css/.test(r.body) && /\/assets\/main-[\w-]+\.js/.test(r.body) && r.body.includes('/images/12-hero-sub-1200.webp') && r.body.includes('/images/01-hero-station-16x9-1200.webp'));
  r = await c.req('/ekspeditsioonid/');
  // Default page size 4 (Jaskar, 2026-12-21): page 1 = the first 4 by start date, page 2 = the last 2.
  await check(t, 'List page 1: first 4 by start date, count "Leitud 6 ekspeditsiooni", pager present',
    slugsIn(r.body).join() === BY_DATE.slice(0, 4).join() && r.body.includes('Leitud 6 ekspeditsiooni') && r.body.includes('data-pager') &&
      r.body.includes('aria-label="Lehekülg 2"') && r.body.includes('rel="next"'), slugsIn(r.body).join());
  const page2 = await c.req('/ekspeditsioonid/?lk=2');
  await check(t, 'List page 2 (?lk=2): the last 2 by start date, same count',
    slugsIn(page2.body).join() === BY_DATE.slice(4).join() && page2.body.includes('Leitud 6 ekspeditsiooni') && page2.body.includes('rel="prev"'), slugsIn(page2.body).join());
  await check(t, 'List: numbers as "2 300 m" and "6 900 €" (no-break spaces)', r.body.includes(`<span class="num">2${NBSP}300</span>&nbsp;m`) && r.body.includes(`6${NBSP}900&nbsp;€`));
  await check(t, 'List: images from the DB (seed WebPs, 800 + 1600)', r.body.includes('/images/expeditions/02-exp-vents-800.webp 800w, /images/expeditions/02-exp-vents-1600.webp 1600w'));
  r = await c.req('/ekspeditsioonid/mustad-suitsetajad/');
  await check(t, 'Detail: 3 carousel images, facts, "Vaata ka" = the next 3 by date',
    (r.body.match(/<[a-z]+[^>]*\sdata-carousel-slide/g) || []).length === 3 && r.body.includes('kuni 2&#x27;300') === false &&
      r.body.includes(`kuni 2${NBSP}300&nbsp;m`) && slugsIn(r.body).join() === 'frami-vain,great-meteor,kermadeci-suvik',
    slugsIn(r.body).join());
  for (const p of ['/ekspeditsioonid/ei-ole-sellist/', '/ei-ole-sellist', '/ekspeditsioonid/mustad-suitsetajad/lisa/']) {
    r = await c.req(p);
    await check(t, `GET ${p} -> 404 with the M3 404 page`, r.status === 404 && r.body.includes('Selle lehe sügavusele me ei ulatu'), `${r.status}`);
  }
});

test('An expedition without pictures has no carousel', async (t) => {
  const { base, db } = await startTestApp(t);
  const c = client(base);
  const path = '/ekspeditsioonid/mustad-suitsetajad/';
  await check(t, 'With pictures: carousel on the page', (await c.req(path)).body.includes('class="carousel"'));
  db.prepare("DELETE FROM expedition_images WHERE expedition_id = (SELECT id FROM expeditions WHERE slug = 'mustad-suitsetajad')").run();
  const r = await c.req(path);
  await check(t, 'Without pictures: page 200, no carousel and no "Pilt 1 / 0"', r.status === 200 && !r.body.includes('class="carousel"') && !r.body.includes('Pilt 1 /'), `${r.status}`);
});

test('Unpublished expeditions are hidden everywhere', async (t) => {
  const { base, db } = await startTestApp(t);
  db.prepare("UPDATE expeditions SET published = 0 WHERE slug = 'mustad-suitsetajad'").run();
  const c = client(base);
  const hidden = 'mustad-suitsetajad';
  let r = await c.req(`/ekspeditsioonid/${hidden}/`);
  await check(t, 'Detail of an unpublished expedition -> 404', r.status === 404, `${r.status}`);
  r = await c.req('/');
  await check(t, 'Home: not in the cards or the slider (slide count 3)', !slugsIn(r.body).includes(hidden) && !slidesIn(r.body).includes(hidden) && r.body.includes('Slaid 1 / 3'), `${slugsIn(r.body)} | ${slidesIn(r.body)}`);
  r = await c.req('/ekspeditsioonid/');
  const visible = BY_DATE.filter((s) => s !== hidden);
  await check(t, 'List page 1: first 4 of the 5, count says 5, category chip gone', slugsIn(r.body).join() === visible.slice(0, 4).join() &&
    r.body.includes('Leitud 5 ekspeditsiooni') && !r.body.includes('value="hudrotermaalallikad"'), slugsIn(r.body).join());
  r = await c.req('/ekspeditsioonid/?lk=2');
  await check(t, 'List page 2: the 5th row only, count says 5, hidden one not there', slugsIn(r.body).join() === visible.slice(4).join() &&
    r.body.includes('Leitud 5 ekspeditsiooni') && !slugsIn(r.body).includes(hidden), slugsIn(r.body).join());
  r = await c.req('/ekspeditsioonid/frami-vain/');
  await check(t, 'Detail "Vaata ka" of another expedition skips it', r.status === 200 && !slugsIn(r.body).includes(hidden), slugsIn(r.body).join());
  r = await c.req('/kontakt/');
  await check(t, 'Contact dropdown: 5 options, not the unpublished one', optionsIn(r.body, 'k-ekspeditsioon').length === 5 && !optionsIn(r.body, 'k-ekspeditsioon').includes(hidden));
  r = await c.req('/registreerimine/');
  await check(t, 'Registration dropdown: 5 options, not the unpublished one', optionsIn(r.body, 'r-ekspeditsioon').length === 5 && !optionsIn(r.body, 'r-ekspeditsioon').includes(hidden));
});

test('Stored content is escaped, missing and uploaded images render', async (t) => {
  const { base, db } = await startTestApp(t);
  const c = client(base);
  db.prepare("UPDATE expeditions SET name = ?, short_description = ? WHERE slug = 'frami-vain'")
    .run('<script>alert(1)</script> Frami', '"><img src=x onerror=alert(2)>');
  db.prepare("DELETE FROM expedition_images WHERE expedition_id = (SELECT id FROM expeditions WHERE slug = 'kermadeci-suvik')").run();
  db.prepare(`INSERT INTO expedition_images (expedition_id, file, alt, sort, source, widths)
    VALUES ((SELECT id FROM expeditions WHERE slug = 'great-meteor'), 'abcdefabcdefabcdefabcdef', 'Üles laaditud pilt', -1, 'upload', '600')`).run();
  for (const p of ['/', '/ekspeditsioonid/', '/ekspeditsioonid/frami-vain/', '/ekspeditsioonid/kermadeci-suvik/', '/kontakt/']) {
    const r = await c.req(p);
    await check(t, `${p}: 200, script tag and attribute break-out escaped`, r.status === 200 && !r.body.includes('<script>alert(1)') && !r.body.includes('<img src=x') &&
      (p === '/kontakt/' || p === '/ekspeditsioonid/kermadeci-suvik/' || r.body.includes('&lt;script&gt;alert(1)&lt;/script&gt;')), `${r.status}`);
  }
  const r = await c.req('/ekspeditsioonid/great-meteor/');
  await check(t, 'Uploaded image (600 px only) is the first carousel image, from /uploads', r.body.includes('/uploads/expeditions/abcdefabcdefabcdefabcdef-600.webp 600w') &&
    r.body.indexOf('abcdefabcdef') < r.body.indexOf('10-exp-seamount'));
});

test('Public forms: CSRF token, real POST routes, 403 without a token', async (t) => {
  const { base, db } = await startTestApp(t);
  const c = client(base);
  let r = await c.req('/kontakt/');
  const contactToken = tokenOf(r.body);
  await check(t, 'Contact form posts to /kontakt/ with a CSRF token', r.body.includes('action="/kontakt/" method="post"') && Boolean(contactToken));
  r = await c.req('/registreerimine/');
  await check(t, 'Registration + donation forms post to their routes with tokens',
    r.body.includes('action="/registreerimine/ekspeditsioon#ekspeditsioon"') && r.body.includes('action="/registreerimine/annetus#annetus"') && (r.body.match(/name="_csrf"/g) || []).length === 2);
  const token = tokenOf(r.body);
  for (const p of ['/kontakt/', '/registreerimine/ekspeditsioon', '/registreerimine/annetus']) {
    r = await c.req(p, { method: 'POST', form: { nimi: 'Mari' } });
    await check(t, `POST ${p} without a token -> 403`, r.status === 403, `${r.status}`);
    r = await c.req(p, { method: 'POST', form: { nimi: 'Mari', _csrf: 'vale' } });
    await check(t, `POST ${p} with a wrong token -> 403`, r.status === 403, `${r.status}`);
    // With the token each form is processed (M4-3b/M4-3c): invalid input -> 422, see contact/register/donation tests.
    r = await c.req(p, { method: 'POST', form: { nimi: 'Mari', _csrf: token } });
    await check(t, `POST ${p} with the token -> 422 (validated, not stored)`, r.status === 422, `${r.status}`);
  }
  const rowCount = db.prepare('SELECT (SELECT COUNT(*) FROM contact_messages) + (SELECT COUNT(*) FROM registrations) + (SELECT COUNT(*) FROM donations) AS n').get().n;
  await check(t, 'No row in any form table after the refused POSTs', rowCount === 0, `${rowCount}`);
});

test('Injection-shaped URLs and the CSP', async (t) => {
  const { base, db } = await startTestApp(t);
  const c = client(base);
  for (const p of ["/ekspeditsioonid/'%20OR%201=1--/", '/ekspeditsioonid/%22%3B%20DROP%20TABLE%20expeditions%3B--/', "/ekspeditsioonid/?kategooria='%20OR%201=1--&jarjesta=name;DROP"]) {
    const r = await c.req(p);
    await check(t, `GET ${decodeURIComponent(p)} -> no error, no SQL text`, (r.status === 404 || r.status === 200) && !/SQLITE|syntax error|no such/i.test(r.body), `${r.status}`);
  }
  await check(t, 'expeditions table still has 6 rows', db.prepare('SELECT COUNT(*) AS n FROM expeditions').get().n === 6);
  // How many inline head scripts each page has: the shared one, plus the depth pins and the photo transition where they are used.
  const pages = { '/': 2, '/ekspeditsioonid/': 3, '/ekspeditsioonid/?q=arktika': 2, '/ekspeditsioonid/mustad-suitsetajad/': 3, '/kontakt/': 1, '/registreerimine/': 1, '/ei-ole-sellist': 1 };
  for (const [p, count] of Object.entries(pages)) {
    const res = await fetch(base + p);
    const csp = res.headers.get('content-security-policy') ?? '';
    const html = await res.text();
    const scriptSrc = csp.split(';').find((d) => d.startsWith('script-src ')) ?? '';
    const inline = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1].replace(/\r\n/g, '\n'));
    await check(t, `CSP: ${p} has ${count} inline scripts, each allowed by its hash, no 'unsafe-inline', no inline event attributes`,
      inline.length === count && inline.every((s) => scriptSrc.includes(cspHash(s))) && !scriptSrc.includes('unsafe-inline') && !/<[^>]+\son\w+=/.test(html), `${inline.length} | ${scriptSrc}`);
  }
});

test('Inline script hashes do not depend on the line ends of the checkout', async (t) => {
  const lf = '{{!-- A note that names a <script>tag</script>. --}}\n<script>\n  a();\n  b();\n</script>\n<script type="module" src="/x.js"></script>\n';
  const expected = ['\n  a();\n  b();\n'];
  await check(t, 'LF: only the real inline script', JSON.stringify(inlineScripts(lf)) === JSON.stringify(expected), JSON.stringify(inlineScripts(lf)));
  await check(t, 'CRLF: the same script text', JSON.stringify(inlineScripts(lf.replace(/\n/g, '\r\n'))) === JSON.stringify(expected));
});

test('Page scripts: M4 script only on the pages that need it, before the M3 script', async (t) => {
  const { base } = await startTestApp(t);
  const c = client(base);
  for (const [p, needed] of [['/', false], ['/ekspeditsioonid/', true], ['/ekspeditsioonid/mustad-suitsetajad/', false], ['/kontakt/', true], ['/registreerimine/', true], ['/ei-ole-sellist', false]]) {
    const { body } = await c.req(p);
    const m4 = body.indexOf('src="/js/m4.js"');
    await check(t, `${p}: ${needed ? 'm4.js before main-*.js' : 'no m4.js'}`, needed ? m4 > 0 && m4 < body.indexOf('src="/assets/main-') : m4 === -1);
    // In Safari a module script doesn't wait for the stylesheet; an inline script below it does, and holds the rest up
    // (scripts/assets.js). Otherwise the slider on Home measures a page without styles.
    const styles = body.indexOf('<link rel="stylesheet"');
    await check(t, `${p}: an inline script between the stylesheet and the module scripts`, styles > 0 && body.slice(styles, body.indexOf('<script type="module"')).includes('<script>'));
  }
  const reg = (await c.req('/registreerimine/')).body;
  await check(t, 'Forms carry data-m4-form, not data-form: without m4.js the M3 script cannot fake a success',
    (reg.match(/<form[^>]*data-m4-form=/g) ?? []).length === 2 && !/<form[^>]*\sdata-form=/.test(reg));
  const plain = (await c.req('/ekspeditsioonid/?lk=2')).body;
  const filtered = (await c.req('/ekspeditsioonid/?jarjesta=sugavus')).body;
  await check(t, 'List: the depth pins sink on a plain load, and stand still after a search, filter or sort',
    plain.includes("classList.add('sink')") && !filtered.includes("classList.add('sink')"));
});

test('Numbers stay whole: no-break space inside a number and before "km" in the location and the texts', async (t) => {
  const { base } = await startTestApp(t, { listPageSize: 6 });
  const c = client(base);
  const list = (await c.req('/ekspeditsioonid/')).body;
  const cases = [['great-meteor', 'umbes 1\u00A0000\u00A0km lõunas'], ['porcupine-suvatasandik', 'umbes 480\u00A0km edelas']];
  for (const [slug, text] of cases) {
    const { body } = await c.req(`/ekspeditsioonid/${slug}/`);
    await check(t, `${slug}: location row and description`, body.split(text).length === 3, `${body.split(text).length - 1} of 2`);
    await check(t, `${slug}: location row on the list`, list.includes(text));
    await check(t, `${slug}: no plain space left in a number or before "km"`, !/\d \d{3}(?!\d)|\d km\b/.test((body.match(/<main[\s\S]*<\/main>/)?.[0] ?? '1 km').replace(/<[^>]*>/g, '\n')));
  }
  await check(t, 'Search still finds the place by a plain space', (await c.req('/ekspeditsioonid/?q=480%20km')).body.includes('Leitud 1 ekspeditsioon'));
});
