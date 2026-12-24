// The page the server sends back after a form: its message (thank-you or error summary) has the focus and is on the
// screen. A plain page load, a reload and Back never move the focus.
import { test, expect } from '@playwright/test';
import Database from 'better-sqlite3';
import { startApp } from '../lib.js';

const SLUG = 'porcupine-suvatasandik';
const seats = (free) => { const db = new Database(process.env.QA_DB); try { db.prepare('UPDATE expeditions SET seats_free = ? WHERE slug = ?').run(free, SLUG); } finally { db.close(); } };
let n = 0;

const FORMS = {
  contact: { url: '/kontakt/', id: '#kontaktivorm', email: '#k-email', thanks: 'Sõnum on kätte saadud', fill: async (page) => {
    await page.fill('#k-nimi', 'Mari Maasikas'); await page.locator('label.chip', { hasText: 'Üldine küsimus' }).click();
    await page.fill('#k-sonum', 'Tere, soovin lisainfot.'); await page.check('#k-nousolek');
  } },
  register: { url: '/registreerimine/', id: '#registreerimisvorm', email: '#r-email', section: 'ekspeditsioon', thanks: 'Registreerimine on vastu võetud', fill: async (page) => {
    await page.selectOption('#r-ekspeditsioon', SLUG); await page.fill('#r-osalejad', '1'); await page.fill('#r-nimi', 'Mari Maasikas');
    await page.locator('#registreerimisvorm label.option', { hasText: 'Algaja' }).click(); await page.check('#r-vanus'); await page.check('#r-nousolek');
  } },
  donate: { url: '/registreerimine/', id: '#annetusvorm', email: '#a-email', section: 'annetus', thanks: 'annetus on kirja pandud', fill: async (page) => {
    await page.locator('#annetusvorm label:has([name=summa][value="25"])').click(); await page.locator('#annetusvorm label:has([name=sagedus][value=uhekordne])').click();
    await page.check('#a-nousolek');
  } },
};

async function open(browser, f, { base = process.env.QA_BASE, ...options } = {}) {
  n += 1;
  const headers = { 'x-forwarded-proto': 'https', 'x-forwarded-for': `10.22.0.${n}` };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 664 }, extraHTTPHeaders: headers, ...options });
  const page = await ctx.newPage();
  await page.goto(base + f.url);
  await f.fill(page);
  await page.fill(f.email, `fookus${n}@example.test`);
  return { ctx, page, headers, base };
}
const send = (page, f) => page.locator(`${f.id} [type=submit]`).click();
// The page's own checks pass, the server gets a broken e-mail address.
const breakEmail = (page) => page.route('**/*', (route) => {
  const request = route.request();
  return request.method() === 'POST' ? route.continue({ postData: request.postData().replace('%40example.test', '%40') }) : route.fallback();
});
const summary = (page, f) => page.locator(`${f.id} [data-form-summary]`);
const thanks = (page, f) => page.locator('[data-form-block]', { has: page.locator(f.id) }).locator('[data-form-success]');
const focused = (page) => page.evaluate(() => document.activeElement.id || document.activeElement.tagName);
// longer than the page needs to move the focus after "load"
const settle = async (page) => { await page.waitForLoadState('load'); await page.waitForTimeout(400); };

async function answered(page, box, text) {
  await expect(box).toContainText(text);
  await expect(box, 'the message has the focus').toBeFocused();
  await expect(box, 'the message is on the screen').toBeInViewport({ ratio: 0.9 });
  await settle(page);
  await expect(box, 'and keeps it').toBeFocused();
}

test.beforeEach(() => seats(9));

for (const [name, f] of Object.entries(FORMS)) {
  test(`${name}: the thank-you takes the focus; reload and Back don't`, async ({ browser }) => {
    const { ctx, page } = await open(browser, f);
    await send(page, f);
    await answered(page, thanks(page, f), f.thanks);
    await page.reload();
    await settle(page);
    expect(await focused(page), 'after a reload').toBe('BODY');
    await page.goBack();
    await settle(page);
    expect(await focused(page), 'after Back').toBe('BODY');
    await ctx.close();
  });

  test(`${name}: errors only the server finds (422) take the focus`, async ({ browser }) => {
    const { ctx, page } = await open(browser, f);
    await breakEmail(page);
    await send(page, f);
    await answered(page, summary(page, f), 'Vormis on 1 viga');
    await page.reload(); // sends the same form again
    await expect(summary(page, f)).toBeVisible();
    await settle(page);
    expect(await focused(page), 'after a reload').not.toBe('DIV');
    await ctx.close();
  });

  test(`${name}: "too many tries" (429) takes the focus`, async ({ browser }) => {
    const { ctx, page, headers, base } = await open(browser, f);
    const action = await page.locator(f.id).getAttribute('action');
    const _csrf = await page.locator(`${f.id} [name=_csrf]`).inputValue();
    for (let i = 0; i < 10; i++) expect((await page.request.post(base + action, { headers, form: { _csrf } })).status()).toBe(422);
    await send(page, f);
    await answered(page, summary(page, f), 'Liiga palju');
    await ctx.close();
  });
}

test('register: no places left (409) takes the focus', async ({ browser }) => {
  const f = FORMS.register;
  const { ctx, page } = await open(browser, f);
  seats(0);
  await send(page, f);
  await answered(page, summary(page, f), 'enam vabu kohti pole');
  await ctx.close();
});

test('the mail failed: the message that says so takes the focus, on all three forms', async ({ browser }) => {
  const app = await startApp({ OUTBOX_DIR: 'package.json/outbox' }); // a folder that can't be made
  try {
    for (const [name, f] of Object.entries(FORMS)) {
      const { ctx, page } = await open(browser, f, { base: `http://localhost:${app.port}` });
      await send(page, f);
      if (name === 'contact') await answered(page, summary(page, f), 'Sõnumi saatmine ei õnnestunud');
      else await answered(page, thanks(page, f), 'Kinnituskirja saatmine ebaõnnestus');
      await ctx.close();
    }
  } finally { await app.stop(); }
});

test('the thank-you keeps the focus when the browser focuses the section of the address late', async ({ browser }) => {
  // On a fast page Chrome focuses that section just before the first frame, after "load". Here it always happens so: the
  // frames wait until 100 ms after "load", then the section gets the focus, then the frame runs.
  for (const f of [FORMS.register, FORMS.donate]) {
    const { ctx, page } = await open(browser, f);
    await page.addInitScript(() => {
      const frame = window.requestAnimationFrame.bind(window);
      const waiting = [];
      window.requestAnimationFrame = (callback) => waiting.push(callback);
      addEventListener('load', () => setTimeout(() => {
        window.requestAnimationFrame = frame;
        document.getElementById(location.hash.slice(1))?.focus();
        waiting.forEach((callback) => frame(callback));
      }, 100));
    });
    await send(page, f);
    await answered(page, thanks(page, f), f.thanks);
    await ctx.close();
  }
});

test('a plain load leaves the focus alone, and an address with a fragment to the browser', async ({ browser }) => {
  for (const [url, expected] of [['/kontakt/', 'BODY'], ['/registreerimine/', 'BODY'], ['/registreerimine/#annetus', 'annetus']]) {
    const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-proto': 'https' } });
    const page = await ctx.newPage();
    await page.goto(process.env.QA_BASE + url);
    await settle(page);
    expect(await focused(page), url).toBe(expected);
    await ctx.close();
  }
});

test('a visitor who is already in a field when the page has loaded stays there', async ({ browser }) => {
  const f = FORMS.contact;
  const { ctx, page } = await open(browser, f);
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await breakEmail(page);
  await page.route('**/brand/**', async (route) => { await held; await route.continue(); }); // the logo holds "load" back
  await page.locator(`${f.id} [type=submit]`).click({ noWaitAfter: true });
  await expect(summary(page, f)).toBeVisible();
  await page.locator('#k-email').focus();
  expect(await page.evaluate(() => document.readyState), 'good state: still loading').not.toBe('complete');
  release();
  await settle(page);
  expect(await focused(page)).toBe('k-email');
  await ctx.close();
});

test('without JavaScript the address with the fragment still shows the answer', async ({ browser }) => {
  for (const f of [FORMS.register, FORMS.donate]) {
    const { ctx, page } = await open(browser, f, { javaScriptEnabled: false });
    await send(page, f);
    await expect(thanks(page, f)).toContainText(f.thanks);
    await expect(thanks(page, f)).toBeInViewport({ ratio: 0.9 });
    expect(new URL(page.url()).hash).toBe(`#${f.section}`);
    await ctx.close();
  }
});
