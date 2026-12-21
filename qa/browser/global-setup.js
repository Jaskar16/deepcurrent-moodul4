import { startApp } from '../lib.js';
import { writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export default async function setup() {
  const app = await startApp();
  process.env.QA_BASE = `http://localhost:${app.port}`;
  process.env.QA_DIR = app.dir;
  process.env.QA_DB = app.env.DB_FILE;
  process.env.QA_OUTBOX = app.outbox;
  writeFileSync(path.join(os.tmpdir(), 'qa-m4-server.pid'), String(app.pid));
  return async () => { await app.stop(); };
}
