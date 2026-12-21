// Loads settings from .env. Secrets never live in code.
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ENV_FILE lets the tests point at another file (or none) to prove the app refuses to start without secrets.
dotenv.config({ path: process.env.ENV_FILE || path.join(ROOT, '.env'), quiet: true });

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing ${name} in .env (see .env.example)`);
  }
  return value;
}

// TRUST_PROXY for Express's 'trust proxy': empty/unset = off; "1" or any whole number = that many proxy
// hops; "true"/"false" as booleans; anything else (an IP, a subnet, "loopback", a comma list) as given.
export function parseTrustProxy(value) {
  const v = (value ?? '').trim();
  if (v === '') return null;
  if (/^\d+$/.test(v)) return Number(v);
  if (v === 'true') return true;
  if (v === 'false') return false;
  return v;
}

export const config = {
  port: Number(process.env.PORT || 3000),
  isProduction: process.env.NODE_ENV === 'production',
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  // Expeditions per page on /ekspeditsioonid/ (default 4 = the seeded six on two pages). A whole number 1-100.
  listPageSize: /^\d+$/.test(process.env.LIST_PAGE_SIZE ?? '') ? Math.min(Math.max(Number(process.env.LIST_PAGE_SIZE), 1), 100) : undefined,
  dbFile: path.resolve(ROOT, process.env.DB_FILE || 'data/deepcurrent.db'),
  uploadsDir: path.resolve(ROOT, process.env.UPLOADS_DIR || 'uploads'),
  // Mail: SMTP when SMTP_HOST is set, otherwise .eml files in OUTBOX_DIR (src/lib/mailer.js).
  mail: {
    smtp: {
      host: process.env.SMTP_HOST || '',
      port: Number(process.env.SMTP_PORT || 587),
      user: process.env.SMTP_USER || '',
      pass: process.env.SMTP_PASS || '',
    },
    outboxDir: path.resolve(ROOT, process.env.OUTBOX_DIR || 'data/outbox'),
    to: process.env.MAIL_TO || 'info@deepcurrent.example',
    from: process.env.MAIL_FROM || 'DeepCurrent <noreply@deepcurrent.example>',
  },
  sessionSecret: () => required('SESSION_SECRET'),
  adminEmail: () => required('ADMIN_EMAIL'),
  adminPassword: () => required('ADMIN_PASSWORD'),
};
