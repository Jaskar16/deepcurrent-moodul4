// Criterion 9 (forms end to end, JS on and JS off) and criterion 10 (axe on public pages incl. error states).
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import Database from 'better-sqlite3';
import fs from 'node:fs';

const base = () => process.env.QA_BASE;
const rows = (sql, ...a) => { const db = new Database(process.env.QA_DB, { readonly: true }); try { return db.prepare(sql).all(...a); } finally { db.close(); } };
const slugOf = (i = 0) => rows('SELECT slug, name FROM expeditions ORDER BY id LIMIT 1 OFFSET ?', i)[0];

// Each test uses its own X-Forwarded-For so the 10-per-15-min form limits never interfere.
let ipn = 0;
const fresh = (browser, opts = {}) => browser.newContext({ ...opts, extraHTTPHeaders: { 'x-forwarded-proto': 'https', 'x-forwarded-for': `10.20.${Math.floor(++ipn / 200)}.${(ipn % 200) + 1}` } });

async function fillContact(page, over = {}) {
  const v = { nimi: 'Mari Maasikas', email: 'mari@example.test', sonum: 'Tere, see on testsõnum vähemalt kümne märgiga.', ...over };
  await page.fill('#k-nimi', v.nimi); await page.fill('#k-email', v.email);
  await page.locator('label.chip', { hasText: 'Üldine küsimus' }).click();
  await page.fill('#k-sonum', v.sonum);
  if (v.consent !== false) await page.check('#k-nousolek');
}

test.describe('C9 forms, JS on', () => {
  test('C9.1 contact: valid submit really POSTs, redirects (PRG), shows the Estonian success once, row stored', async ({ browser }) => {
    const ctx = await fresh(browser); const page = await ctx.newPage();
    const msgs = []; page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) msgs.push(m.text()); }); page.on('pageerror', (e) => msgs.push('pageerror ' + e.message));
    await page.goto(base() + '/kontakt/');
    expect(await page.evaluate(() => document.documentElement.classList.contains('js')), 'M3 inline script ran under the CSP hash').toBe(true);
    const before = rows('SELECT COUNT(*) n FROM contact_messages')[0].n;
    await fillContact(page, { email: 'c91@example.test' });
    await Promise.all([page.waitForURL(base() + '/kontakt/'), page.click('#kontaktivorm button[type=submit]')]);
    const ok = page.locator('[data-form-success]');
    await expect(ok).toBeVisible();
    await expect(ok).toContainText('Aitäh, Mari Maasikas. Sõnum on kätte saadud');
    await expect(page.locator('#kontaktivorm')).toBeHidden();
    expect(rows('SELECT COUNT(*) n FROM contact_messages')[0].n).toBe(before + 1);
    await page.reload();
    await expect(page.locator('[data-form-success]')).toBeHidden();
    await expect(page.locator('#kontaktivorm')).toBeVisible();
    await expect(page.locator('#k-nimi')).toHaveValue('');
    expect(msgs, 'no console errors/warnings (CSP, upgrade-insecure-requests, ...)').toEqual([]);
    await ctx.close();
  });

  test('C9.2 contact: client-side errors in Estonian, nothing is sent, typed values stay', async ({ browser }) => {
    const ctx = await fresh(browser); const page = await ctx.newPage();
    const posts = []; page.on('request', (r) => { if (r.method() === 'POST') posts.push(r.url()); });
    await page.goto(base() + '/kontakt/');
    await page.fill('#k-nimi', 'Ainult nimi'); await page.fill('#k-email', 'ei-ole-email'); await page.fill('#k-sonum', 'lühike');
    await page.click('#kontaktivorm button[type=submit]');
    const summary = page.locator('[data-form-summary]');
    await expect(summary).toBeVisible();
    await expect(summary).toContainText(/viga/);
    await expect(page.locator('#k-email-viga')).toContainText('Kontrolli e-posti aadressi');
    await expect(page.locator('#k-nimi')).toHaveValue('Ainult nimi');
    expect(posts).toEqual([]);
    await ctx.close();
  });

  test('C9.3 registration: valid booking takes a seat, shows the success text with the DB price-based flow, hides the form, once', async ({ browser }) => {
    const ctx = await fresh(browser); const page = await ctx.newPage();
    const e = slugOf(1); const free0 = rows('SELECT seats_free f FROM expeditions WHERE slug = ?', e.slug)[0].f;
    await page.goto(base() + '/registreerimine/');
    await page.selectOption('#r-ekspeditsioon', e.slug);
    await page.fill('#r-osalejad', '2'); await page.fill('#r-nimi', 'Jaan Tamm'); await page.fill('#r-email', 'c93@example.test');
    await page.locator('label.option', { hasText: 'Algaja' }).click();
    await page.check('#r-vanus'); await page.check('#r-nousolek');
    await Promise.all([page.waitForURL(/\/registreerimine\/#ekspeditsioon/), page.click('#registreerimisvorm button[type=submit]')]);
    const ok = page.locator('#registreerimisvorm').locator('xpath=ancestor::*[@data-form-block]').locator('[data-form-success]');
    await expect(ok).toBeVisible();
    await expect(ok).toContainText('Registreerimine on vastu võetud: 2 kohta');
    expect(rows('SELECT seats_free f FROM expeditions WHERE slug = ?', e.slug)[0].f).toBe(free0 - 2);
    await page.reload();
    await expect(page.locator('[data-form-success]').first()).toBeHidden();
    await ctx.close();
  });

  test('C9.4 donation: preset and "Muu summa" 40,50 work; thank-you text names 40,50 €; stored as 4050 cents', async ({ browser }) => {
    const ctx = await fresh(browser); const page = await ctx.newPage();
    await page.goto(base() + '/registreerimine/');
    await page.locator('#annetusvorm label.amount--other').click();
    await page.fill('#a-muu', '40,50');
    await page.locator('#annetusvorm label.option', { hasText: 'Ühekordne' }).click();
    await page.fill('#a-email', 'c94@example.test'); await page.check('#a-nousolek');
    await Promise.all([page.waitForURL(/#annetus/), page.click('#annetusvorm button[type=submit]')]);
    const ok = page.locator('#annetusvorm').locator('xpath=ancestor::*[@data-form-block]').locator('[data-form-success]');
    await expect(ok).toContainText('40,50');
    expect(rows("SELECT amount_cents c FROM donations WHERE email = 'c94@example.test'")[0].c).toBe(4050);
    await ctx.close();
  });
});

test.describe('C9 forms, JS off (plain POST)', () => {
  test('C9.5 contact without JS: valid → 303 PRG → success once; invalid → 422 page with summary, per-field message, typed values kept, Estonian', async ({ browser }) => {
    const ctx = await fresh(browser, { javaScriptEnabled: false }); const page = await ctx.newPage();
    await page.goto(base() + '/kontakt/');
    await page.fill('#k-nimi', 'Ilma JS-ita'); await page.fill('#k-email', 'js-off@example.test');
    await page.locator('label.chip', { hasText: 'Annetamine' }).click();
    await page.fill('#k-sonum', 'kort'); // too short: server must refuse (browser min length is not enforced for programmatic fill submit? it is) -> remove constraint
    await page.evaluate(() => { document.querySelectorAll('#kontaktivorm [required],#kontaktivorm [minlength]').forEach((el) => { el.removeAttribute('required'); el.removeAttribute('minlength'); }); document.querySelector('#kontaktivorm').noValidate = true; });
    const [resp] = await Promise.all([page.waitForResponse((r) => r.request().method() === 'POST'), page.click('#kontaktivorm button[type=submit]')]);
    expect(resp.status()).toBe(422);
    await expect(page.locator('[data-form-summary]')).toBeVisible();
    await expect(page.locator('[data-form-summary]')).toContainText('Vormis on');
    await expect(page.locator('#k-sonum-viga')).toContainText('Sõnum peab olema vähemalt 10 märki pikk.');
    await expect(page.locator('#k-nimi')).toHaveValue('Ilma JS-ita');
    await expect(page.locator('#k-email')).toHaveValue('js-off@example.test');
    await expect(page.locator('input[name=teema][value=annetamine]')).toBeChecked();
    // now fix and resend
    await page.fill('#k-sonum', 'Nüüd on sõnum piisavalt pikk.'); await page.check('#k-nousolek');
    const [resp2] = await Promise.all([page.waitForResponse((r) => r.request().method() === 'POST'), page.click('#kontaktivorm button[type=submit]')]);
    expect(resp2.status()).toBe(303);
    await page.waitForURL(base() + '/kontakt/');
    await expect(page.locator('[data-form-success]')).toBeVisible();
    await expect(page.locator('[data-form-success]')).toContainText('Aitäh, Ilma JS-ita');
    await page.reload();
    await expect(page.locator('[data-form-success]')).toBeHidden();
    await ctx.close();
  });

  test('C9.6 registration without JS: server error (sold out → 409) keeps values and lands on #ekspeditsioon; success is PRG', async ({ browser }) => {
    const ctx = await fresh(browser, { javaScriptEnabled: false }); const page = await ctx.newPage();
    const e = slugOf(2);
    await page.goto(base() + '/registreerimine/');
    await page.selectOption('#r-ekspeditsioon', e.slug);
    await page.fill('#r-osalejad', '4'); await page.fill('#r-nimi', 'Ilma JS-ita'); await page.fill('#r-email', 'c96@example.test');
    await page.locator('label.option', { hasText: 'Mõningane' }).click(); await page.check('#r-vanus'); await page.check('#r-nousolek');
    // someone else took the seats meanwhile
    const Database2 = (await import('better-sqlite3')).default; const db = new Database2(process.env.QA_DB); db.prepare('UPDATE expeditions SET seats_free = 1 WHERE slug = ?').run(e.slug); db.close();
    const [resp] = await Promise.all([page.waitForResponse((r) => r.request().method() === 'POST'), page.click('#registreerimisvorm button[type=submit]')]);
    expect(resp.status()).toBe(409);
    expect(page.url()).toContain('#ekspeditsioon');
    await expect(page.locator('#registreerimisvorm [data-form-summary]')).toBeVisible();
    await expect(page.locator('#r-osalejad-viga')).toContainText('vabu kohti ainult 1');
    await expect(page.locator('#r-nimi')).toHaveValue('Ilma JS-ita');
    await expect(page.locator('#r-email')).toHaveValue('c96@example.test');
    await expect(page.locator('#r-osalejad')).toHaveValue('4');
    await page.fill('#r-osalejad', '1');
    const [resp2] = await Promise.all([page.waitForResponse((r) => r.request().method() === 'POST'), page.click('#registreerimisvorm button[type=submit]')]);
    expect(resp2.status()).toBe(303);
    await expect(page.locator('[data-form-success]').first()).toContainText('Registreerimine on vastu võetud: 1 koht');
    await ctx.close();
  });

  test('C9.7 donation without JS: bad amount → 422 with Estonian message and values kept; fixed → success once', async ({ browser }) => {
    const ctx = await fresh(browser, { javaScriptEnabled: false }); const page = await ctx.newPage();
    await page.goto(base() + '/registreerimine/');
    await page.locator('#annetusvorm label.amount--other').click();
    await page.fill('#a-muu', '3'); await page.locator('#annetusvorm label.option', { hasText: 'Igakuine' }).click();
    await page.fill('#a-nimi', 'Anonüümne Annetaja'); await page.fill('#a-email', 'c97@example.test'); await page.check('#a-nousolek');
    const [resp] = await Promise.all([page.waitForResponse((r) => r.request().method() === 'POST'), page.click('#annetusvorm button[type=submit]')]);
    expect(resp.status()).toBe(422);
    await expect(page.locator('#a-muu-viga')).toContainText('Väikseim annetus on 5 €.');
    await expect(page.locator('#a-muu')).toHaveValue('3');
    await expect(page.locator('#a-nimi')).toHaveValue('Anonüümne Annetaja');
    await expect(page.locator('input[name=sagedus][value=igakuine]')).toBeChecked();
    await page.fill('#a-muu', '10 000');
    const [resp2] = await Promise.all([page.waitForResponse((r) => r.request().method() === 'POST'), page.click('#annetusvorm button[type=submit]')]);
    expect(resp2.status()).toBe(303);
    await expect(page.locator('#annetusvorm').locator('xpath=ancestor::*[@data-form-block]').locator('[data-form-success]')).toContainText('igakuine 10');
    expect(rows("SELECT amount_cents c, frequency f FROM donations WHERE email = 'c97@example.test'")[0]).toEqual({ c: 1000000, f: 'monthly' });
    await ctx.close();
  });
});

test.describe('C10 axe (serious/critical must be 0)', () => {
  const targets = () => [['home', '/'], ['list', '/ekspeditsioonid/'], ['detail', `/ekspeditsioonid/${slugOf(0).slug}/`], ['contact', '/kontakt/'], ['registration', '/registreerimine/']];
  const sizes = [['desktop-1440', { width: 1440, height: 900 }], ['phone-390', { width: 390, height: 844 }]];
  const report = [];
  test.afterAll(() => { fs.writeFileSync(process.env.QA_AXE_OUT || 'axe-summary.json', JSON.stringify(report, null, 2)); });

  async function axe(page, label) {
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
    const by = (imp) => r.violations.filter((v) => v.impact === imp);
    report.push({ label, critical: by('critical').length, serious: by('serious').length, moderate: by('moderate').length, minor: by('minor').length,
      incomplete: r.incomplete.map((i) => `${i.id}(${i.nodes.length})`), passes: r.passes.length,
      violations: r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 3).map((n) => n.target.join(' ')), help: v.help })) });
    return r;
  }

  for (const [sizeName, vp] of sizes) {
    for (const [name, url] of [['home', '/'], ['list', '/ekspeditsioonid/'], ['detail', 'DETAIL'], ['contact', '/kontakt/'], ['registration', '/registreerimine/']]) {
      test(`C10 ${name} @ ${sizeName}`, async ({ browser }) => {
        const ctx = await fresh(browser, { viewport: vp }); const page = await ctx.newPage();
        await page.goto(base() + (url === 'DETAIL' ? `/ekspeditsioonid/${slugOf(0).slug}/` : url));
        await page.waitForLoadState('networkidle');
        const r = await axe(page, `${name}@${sizeName}`);
        const bad = r.violations.filter((v) => ['serious', 'critical'].includes(v.impact));
        expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`), `serious/critical on ${name}`).toEqual([]);
        expect(r.passes.length, 'good state: axe really ran rules').toBeGreaterThan(10);
        await ctx.close();
      });
    }
    test(`C10 error state: contact (JS-on client errors) @ ${sizeName}`, async ({ browser }) => {
      const ctx = await fresh(browser, { viewport: vp }); const page = await ctx.newPage();
      await page.goto(base() + '/kontakt/'); await page.click('#kontaktivorm button[type=submit]');
      await expect(page.locator('[data-form-summary]')).toBeVisible();
      const r = await axe(page, `contact-errors-js@${sizeName}`);
      expect(r.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id)).toEqual([]);
      await ctx.close();
    });
    test(`C10 error state: registration (JS-on client errors) @ ${sizeName}`, async ({ browser }) => {
      const ctx = await fresh(browser, { viewport: vp }); const page = await ctx.newPage();
      await page.goto(base() + '/registreerimine/'); await page.click('#registreerimisvorm button[type=submit]');
      await expect(page.locator('#registreerimisvorm [data-form-summary]')).toBeVisible();
      const r = await axe(page, `registration-errors-js@${sizeName}`);
      expect(r.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id)).toEqual([]);
      await page.click('#annetusvorm button[type=submit]');
      const r2 = await axe(page, `donation-errors-js@${sizeName}`);
      expect(r2.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => v.id)).toEqual([]);
      await ctx.close();
    });
    test(`C10 error state: server-rendered 422 pages (empty POST via native form.submit()) contact + registration + donation @ ${sizeName}`, async ({ browser }) => {
      const ctx = await fresh(browser, { viewport: vp }); const page = await ctx.newPage();
      const post = (sel) => Promise.all([page.waitForResponse((r) => r.request().method() === 'POST'), page.evaluate((s) => HTMLFormElement.prototype.submit.call(document.querySelector(s)), sel)]);
      const serious = (r) => r.violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
      await page.goto(base() + '/kontakt/');
      expect((await post('#kontaktivorm'))[0].status()).toBe(422);
      await expect(page.locator('[data-form-summary]')).toBeVisible();
      expect(serious(await axe(page, `contact-422@${sizeName}`))).toEqual([]);
      await page.goto(base() + '/registreerimine/');
      expect((await post('#registreerimisvorm'))[0].status()).toBe(422);
      await expect(page.locator('#registreerimisvorm [data-form-summary]')).toBeVisible();
      expect(serious(await axe(page, `registration-422@${sizeName}`))).toEqual([]);
      await page.goto(base() + '/registreerimine/');
      expect((await post('#annetusvorm'))[0].status()).toBe(422);
      await expect(page.locator('#annetusvorm [data-form-summary]')).toBeVisible();
      expect(serious(await axe(page, `donation-422@${sizeName}`))).toEqual([]);
      await ctx.close();
    });
  }
});
