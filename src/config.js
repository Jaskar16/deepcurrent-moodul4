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
  sessionSecret: () => required('SESSION_SECRET'),
  adminEmail: () => required('ADMIN_EMAIL'),
  adminPassword: () => required('ADMIN_PASSWORD'),
};
