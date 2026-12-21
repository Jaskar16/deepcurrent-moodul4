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

export const config = {
  port: Number(process.env.PORT || 3000),
  isProduction: process.env.NODE_ENV === 'production',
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
