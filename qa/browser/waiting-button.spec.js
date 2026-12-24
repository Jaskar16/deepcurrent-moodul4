// The submit button while the server is slow: it waits, the form goes out once, and nothing sent is lost.
// Playwright can't look into a page that waits for an answer, so the page writes its own log (sessionStorage).
import { test, expect } from '@playwright/test';
import Database from 'better-sqlite3';

const base = () => process.env.QA_BASE;
const count = (email) => { const db = new Database(process.env.QA_DB, { readonly: true }); try { return db.prepare('SELECT COUNT(*) n FROM contact_messages WHERE email = ?').get(email).n; } finally { db.close(); } };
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
      setInterval(() => { log.push({ at: Math.round(performance.now() - start), text: button.textContent, disabled: button.disabled }); sessionStorage.setItem('log', JSON.stringify(log)); }, 100);
      pressAgainAt.forEach((ms) => setTimeout(() => form.requestSubmit(), ms));
      if (stopAt) setTimeout(() => window.stop(), stopAt);
    }, { once: true });
  }, steps);
  return { ctx, page, button: page.locator('#kontaktivorm [type=submit]') };
}
const logOf = (page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('log')));
const waiting = (s) => s.disabled && s.text === 'Saadan…';

// Holds every POST for `ms` before the server gets it.
async function slow(page, ms) {
  const posts = [];
  await page.route('**/kontakt/', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    posts.push(Date.now());
    await new Promise((r) => setTimeout(r, ms));
    await route.continue().catch(() => {});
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
  expect(log.at(-1)).toMatchObject({ text: 'Saada sõnum', disabled: false });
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
  await expect(button).toHaveText('Saada sõnum');
  await ctx.close();
});
