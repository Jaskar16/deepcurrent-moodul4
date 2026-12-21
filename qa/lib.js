// QA harness (security pass, session 84). Black-box: every test file starts the REAL server
// (`node src/server.js`, NODE_ENV=production) as a child process on a free port with a fresh database
// (migrate + seed from the repo's own scripts) in a temp folder, and talks to it over HTTP.
// The test database is opened read/write ONLY to arrange state (seat counts, unpublished rows) and to
// check that tables are intact; app code is never imported or edited.
import { spawn, execFileSync } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ADMIN_EMAIL = 'qa-admin@example.test';
export const ADMIN_PASSWORD = 'QaTest-Pass-9271';

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });
}

export async function startApp(extraEnv = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-m4-'));
  const port = await freePort();
  const env = {
    ...process.env,
    NODE_ENV: 'production',
    PORT: String(port),
    SESSION_SECRET: 'qa-secret-' + Math.random().toString(36).slice(2) + 'x'.repeat(30),
    ADMIN_EMAIL,
    ADMIN_PASSWORD,
    DB_FILE: path.join(dir, 'test.db'),
    UPLOADS_DIR: path.join(dir, 'uploads'),
    OUTBOX_DIR: path.join(dir, 'outbox'),
    SMTP_HOST: '',
    TRUST_PROXY: '1', // M4-fix-B: trust proxy is off by default now; the suite plays one HTTPS proxy hop (X-Forwarded-Proto / -For)
    ENV_FILE: path.join(dir, 'none.env'), // never read the clone's own .env
    ...extraEnv,
  };
  execFileSync(process.execPath, ['scripts/migrate.js'], { cwd: ROOT, env, stdio: 'pipe' });
  execFileSync(process.execPath, ['scripts/seed.js'], { cwd: ROOT, env, stdio: 'pipe' });
  const log = [];
  const child = spawn(process.execPath, ['src/server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  child.stdout.on('data', (d) => log.push(String(d)));
  child.stderr.on('data', (d) => log.push(String(d)));
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`${base}/healthz`);
      if (r.ok) break;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
    if (i === 99) throw new Error('server did not start: ' + log.join(''));
  }
  const db = () => new Database(env.DB_FILE);
  return {
    base, port, dir, env, log, pid: child.pid, db,
    outbox: env.OUTBOX_DIR, uploads: env.UPLOADS_DIR,
    client: (opts) => new Client(base, opts),
    async stop() {
      child.kill();
      await new Promise((r) => (child.exitCode !== null ? r() : child.once('exit', r)));
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

// Cookie-jar client without redirect following. `https: true` adds X-Forwarded-Proto so the
// Secure session cookie is issued (the app trusts one proxy hop in production).
export class Client {
  constructor(base, { https = true, ip = null } = {}) {
    this.base = base;
    this.jar = new Map();
    this.https = https;
    this.ip = ip;
  }
  cookieHeader() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '); }
  async req(method, url, { headers = {}, body, ip } = {}) {
    const h = { ...headers };
    if (this.jar.size) h.cookie = this.cookieHeader();
    if (this.https) h['x-forwarded-proto'] = 'https';
    if (ip || this.ip) h['x-forwarded-for'] = ip || this.ip;
    const res = await fetch(this.base + url, { method, headers: h, body, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      const name = pair.slice(0, i);
      const value = pair.slice(i + 1);
      if (/;\s*expires=Thu, 01 Jan 1970/i.test(c) || value === '') this.jar.delete(name);
      else this.jar.set(name, value);
    }
    const text = await res.text();
    return { status: res.status, headers: res.headers, text, setCookie: res.headers.getSetCookie(), location: res.headers.get('location') };
  }
  get(url, opts) { return this.req('GET', url, opts); }
  post(url, fields, opts = {}) {
    const body = new URLSearchParams(fields).toString();
    return this.req('POST', url, { ...opts, headers: { 'content-type': 'application/x-www-form-urlencoded', ...(opts.headers || {}) }, body });
  }
  postRaw(url, body, contentType, opts = {}) {
    return this.req('POST', url, { ...opts, headers: { 'content-type': contentType, ...(opts.headers || {}) }, body });
  }
  async token(url) {
    const r = await this.get(url);
    const m = r.text.match(/name="_csrf"\s+value="([^"]+)"/);
    if (!m) throw new Error(`no csrf token on ${url} (status ${r.status})`);
    return m[1];
  }
  // POST a form with a fresh token fetched from `tokenPage`.
  async submit(tokenPage, url, fields, opts) {
    const _csrf = await this.token(tokenPage);
    return this.post(url, { _csrf, ...fields }, opts);
  }
  async login(email = ADMIN_EMAIL, password = ADMIN_PASSWORD) {
    const _csrf = await this.token('/admin/login');
    const r = await this.post('/admin/login', { _csrf, email, password });
    if (r.status !== 303) throw new Error(`login failed: ${r.status}`);
    return r;
  }
}

export const validContact = (over = {}) => ({
  nimi: 'QA Tester', email: 'qa@example.test', teema: 'uldine', ekspeditsioon: '',
  sonum: 'This is a test message of sufficient length.', nousolek: 'jah', ...over,
});
export const validReg = (slug, over = {}) => ({
  ekspeditsioon: slug, osalejad: '1', nimi: 'QA Tester', email: 'qa@example.test', telefon: '',
  kogemus: 'algaja', markus: '', vanus: 'jah', nousolek: 'jah', ...over,
});
export const validDon = (over = {}) => ({
  summa: '25', muu_summa: '', sagedus: 'uhekordne', nimi: 'QA Donor', email: 'donor@example.test',
  sonum: '', nousolek: 'jah', ...over,
});
export const validExpedition = (over = {}) => ({
  name: 'QA Test Expedition', category: 'Süvikud', short_description: 'A short description of at least twenty characters.',
  description: 'A long description that is definitely at least fifty characters long, for the QA suite.',
  location: 'Test Trench', region: 'Test Ocean', coordinates: '', depth_m: '1000', duration_days: '8',
  price_eur: '1000', start_date: '2027-06-01', end_date: '2027-06-08', seats_total: '10', seats_free: '10',
  difficulty: 'Kerge', featured: 'on', popular: 'on', published: 'on', ...over,
});

export const eml = (outbox) => (fs.existsSync(outbox) ? fs.readdirSync(outbox).map((f) => fs.readFileSync(path.join(outbox, f), 'utf8')) : []);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
