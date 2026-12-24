// The submit button while the server is slow: it waits, the form goes out once, and nothing sent is lost.
// Playwright can't look into a page that waits for an answer, so the page writes its own log (sessionStorage).
import { test, expect } from '@playwright/test';
import http from 'node:http';
import Database from 'better-sqlite3';

const base = () => process.env.QA_BASE;
const query = (sql, ...a) => { const db = new Database(process.env.QA_DB, { readonly: true }); try { return db.prepare(sql).get(...a); } finally { db.close(); } };
const count = (email) => query('SELECT COUNT(*) n FROM contact_messages WHERE email = ?', email).n;
let n = 0;

// steps: { pressAgainAt: [ms], stopAt: ms } after the first press.
async function open(browser, email, steps = {}) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-proto': 'https', 'x-forwarded-for': `10.21.0.${++n}` } });
  const page = await ctx.newPage();
  await page.goto(base() + '/kontakt/');
  await page.fill('#k-nimi', 'Mari Maasikas'); await page.fill('#k-email', email);
  await page.locator('label.chip', { hasText: 'Üldine küsimus' }).click();
  await page.fill('#k-sonum', 'Tere, see on testsõnum aeglase serveri jaoks.'); await page.check('#k-nousolek');
  await page.evaluate(({ pressAgainAt = [], stopAt }) => {
    const form = document.querySelector('#kontaktivorm'); const button = form.querySelector('[type=submit]');
    form.addEventListener('submit', () => {
      const start = performance.now(); const log = [];
      setInterval(() => { log.push({ at: Math.round(performance.now() - start), text: button.textContent, waits: button.getAttribute('aria-disabled') === 'true', disabled: button.disabled }); sessionStorage.setItem('log', JSON.stringify(log)); }, 100);
      pressAgainAt.forEach((ms) => setTimeout(() => form.requestSubmit(), ms));
      if (stopAt) setTimeout(() => window.stop(), stopAt);
    }, { once: true });
  }, steps);
  return { ctx, page, button: page.locator('#kontaktivorm [type=submit]') };
}
const logOf = (page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('log')));
const waiting = (s) => s.waits && !s.disabled && s.text === 'Saadan…'; // `disabled` would cost the keyboard user their place

// Holds every POST for `ms` before the server gets it. `posts.settled` counts the ones let go (or dropped by the browser).
async function slow(page, ms, url = '**/kontakt/') {
  const posts = Object.assign([], { settled: 0 });
  await page.route(url, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    posts.push(Date.now());
    await new Promise((r) => setTimeout(r, ms));
    await route.continue().catch(() => {});
    posts.settled += 1;
  });
  return posts;
}

test('slow answer: the button waits in "Saadan…", a second press sends nothing, the answer arrives', async ({ browser }) => {
  const { ctx, page, button } = await open(browser, 'slow@example.test', { pressAgainAt: [700, 1500] });
  const posts = await slow(page, 3000);
  await button.click({ noWaitAfter: true });
  await expect(page.locator('[data-form-success]')).toContainText('Aitäh, Mari Maasikas.', { timeout: 15_000 });
  const log = await logOf(page);
  expect(log.at(-1).at, 'good state: the wait was logged').toBeGreaterThan(2500);
  expect(log.filter((s) => !waiting(s)), 'moments when the button looked ready').toEqual([]);
  expect(posts.length).toBe(1);
  expect(count('slow@example.test')).toBe(1);
  await ctx.close();
});

test('stopped request: after 10 seconds the button is ready again and the form can be sent', async ({ browser }) => {
  const { ctx, page, button } = await open(browser, 'stopped@example.test', { stopAt: 1000 });
  const posts = await slow(page, 60_000);
  await button.click({ noWaitAfter: true });
  await page.waitForTimeout(11_500);
  const log = await logOf(page);
  expect(log.filter((s) => s.at < 9800 && !waiting(s)), 'moments when the button looked ready too early').toEqual([]);
  expect(log.at(-1)).toMatchObject({ text: 'Saada sõnum', waits: false, disabled: false });
  await expect(page.locator('#k-email')).toHaveValue('stopped@example.test');
  expect(posts.length).toBe(1);
  expect(count('stopped@example.test')).toBe(0);
  await page.unroute('**/kontakt/');
  await button.click();
  await expect(page.locator('[data-form-success]')).toContainText('Aitäh, Mari Maasikas.');
  expect(count('stopped@example.test')).toBe(1);
  await ctx.close();
});

test('Back after a sent form: the button is ready at once', async ({ browser }) => {
  const { ctx, page, button } = await open(browser, 'back@example.test');
  await slow(page, 1500);
  await button.click({ noWaitAfter: true });
  await expect(page.locator('[data-form-success]')).toContainText('Aitäh, Mari Maasikas.', { timeout: 15_000 });
  await page.goBack();
  await expect(button).toBeVisible();
  await expect(button).toBeEnabled({ timeout: 1000 });
  await expect(button).not.toHaveAttribute('disabled');
  await expect(button).not.toHaveAttribute('aria-disabled');
  await expect(button).toHaveText('Saada sõnum');
  await ctx.close();
});

// The registration page has two forms. Fills the registration (1 place) and leaves the keyboard focus on its button.
async function openRegistration(browser, email, origin = base()) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-proto': 'https', 'x-forwarded-for': `10.21.0.${++n}` } });
  const page = await ctx.newPage();
  await page.goto(origin + '/registreerimine/');
  await page.selectOption('#r-ekspeditsioon', query('SELECT slug FROM expeditions WHERE published = 1 ORDER BY seats_free DESC LIMIT 1').slug);
  await page.fill('#r-osalejad', '1'); await page.fill('#r-nimi', 'Mari Maasikas'); await page.fill('#r-email', email);
  await page.locator('#registreerimisvorm label.option', { hasText: 'Algaja' }).click();
  await page.check('#r-vanus'); await page.check('#r-nousolek');
  await page.locator('#registreerimisvorm [type=submit]').focus();
  return { ctx, page };
}
const bookings = (email) => query('SELECT COUNT(*) n FROM registrations WHERE email = ?', email).n;

test('sent with Enter: the focus stays on the waiting button, the other form looks and works as before, one record', async ({ browser }) => {
  const { ctx, page } = await openRegistration(browser, 'enter@example.test');
  const posts = await slow(page, 3000, '**/registreerimine/ekspeditsioon');
  await page.evaluate(() => {
    const form = document.querySelector('#registreerimisvorm'); const button = form.querySelector('[type=submit]');
    const other = document.querySelector('#annetusvorm [type=submit]'); const otherText = other.textContent;
    form.addEventListener('submit', () => {
      const start = performance.now(); const log = [];
      setInterval(() => {
        log.push({ at: Math.round(performance.now() - start), focus: document.activeElement === button, waits: button.getAttribute('aria-disabled') === 'true', disabled: button.disabled, text: button.textContent,
          otherReady: !other.disabled && !other.hasAttribute('aria-disabled') && other.textContent === otherText });
        sessionStorage.setItem('log', JSON.stringify(log));
      }, 100);
      [700, 1500].forEach((ms) => setTimeout(() => button.click(), ms)); // Enter again on the button is a click
    }, { once: true });
  });
  await page.keyboard.press('Enter');
  await expect(page.locator('#registreerimisvorm').locator('xpath=ancestor::*[@data-form-block]').locator('[data-form-success]')).toContainText('Aitäh, Mari Maasikas.', { timeout: 15_000 });
  const log = await logOf(page);
  expect(log.at(-1).at, 'good state: the wait was logged').toBeGreaterThan(2500);
  expect(log.filter((s) => !s.focus), 'moments without the focus on the button').toEqual([]);
  expect(log.filter((s) => !waiting(s)), 'moments when the pressed button looked ready').toEqual([]);
  expect(log.filter((s) => !s.otherReady), 'moments when the other form was locked').toEqual([]);
  expect(posts.length).toBe(1);
  expect(bookings('enter@example.test')).toBe(1);
  await ctx.close();
});

// Sends the registration with Enter and, 700 ms later, a donation from the same page.
async function sendBoth(page, email) {
  await page.evaluate((address) => {
    document.querySelector('#registreerimisvorm').addEventListener('submit', () => setTimeout(() => {
      const form = document.querySelector('#annetusvorm');
      form.querySelector('[name=summa][value="25"]').click(); form.querySelector('[name=sagedus][value=uhekordne]').click();
      form.querySelector('#a-email').value = address; form.querySelector('#a-nousolek').click();
      form.querySelector('[type=submit]').click();
    }, 700), { once: true });
  }, email);
  await page.keyboard.press('Enter');
}
const thanks = (page, form) => page.locator(form).locator('xpath=ancestor::*[@data-form-block]').locator('[data-form-success]');
const donations = (email) => query('SELECT COUNT(*) n FROM donations WHERE email = ?', email).n;

// The usual case: the server has the registration and only its answer is slow. Right: one registration and one donation,
// and the page that comes thanks for both.
test('while the registration waits for its answer, the donation can be sent: one of each is stored', async ({ browser }) => {
  let answered = 0;
  const { hostname, port } = new URL(base());
  const front = http.createServer((req, res) => {
    req.pipe(http.request({ hostname, port, path: req.url, method: req.method, headers: req.headers }, (answer) => {
      const late = req.method === 'POST' && req.url === '/registreerimine/ekspeditsioon';
      if (late) answered += 1;
      setTimeout(() => { res.writeHead(answer.statusCode, answer.headers); answer.pipe(res); }, late ? 3000 : 0);
    }));
  });
  await new Promise((resolve) => front.listen(0, 'localhost', resolve));
  const { ctx, page } = await openRegistration(browser, 'both@example.test', `http://localhost:${front.address().port}`);
  await sendBoth(page, 'both@example.test');
  await expect(thanks(page, '#annetusvorm')).toContainText('annetus on kirja pandud', { timeout: 8000 });
  await expect(thanks(page, '#registreerimisvorm')).toContainText('Aitäh, Mari Maasikas.');
  expect(answered, 'the server has answered the registration').toBe(1);
  expect(donations('both@example.test')).toBe(1);
  expect(bookings('both@example.test'), 'exactly one booking').toBe(1);
  await ctx.close();
  front.closeAllConnections();
  await new Promise((resolve) => front.close(resolve));
});

// The rare case: the registration hasn't left the computer yet when the donation goes out. The browser then drops it, as
// with any page left while loading. Right: no booking and no thank-you for one; the donation is stored.
test('a registration that has not reached the server when the donation is sent is dropped, and nothing says it was stored', async ({ browser }) => {
  const { ctx, page } = await openRegistration(browser, 'dropped@example.test');
  const posts = await slow(page, 3000, '**/registreerimine/ekspeditsioon');
  await sendBoth(page, 'dropped@example.test');
  await expect(thanks(page, '#annetusvorm')).toContainText('annetus on kirja pandud', { timeout: 8000 });
  await expect(thanks(page, '#registreerimisvorm')).toBeHidden();
  await expect.poll(() => posts.settled, { message: 'the held request is let go', timeout: 8000 }).toBe(1);
  await page.waitForTimeout(1000); // time for the server to store it, if it had come through
  expect(donations('dropped@example.test')).toBe(1);
  expect(bookings('dropped@example.test'), 'no booking').toBe(0);
  await ctx.close();
});
