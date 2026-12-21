// Browser part of the QA security pass (criteria 9 and 10). retries: 0, one worker, headless.
// The browser is Chromium revision 1255 from the Playwright cache (the installed one); no browser download was made.
import { defineConfig } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';

const chromium = path.join(os.homedir(), 'AppData/Local/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-win64/chrome-headless-shell.exe');

export default defineConfig({
  testDir: './browser',
  globalSetup: './browser/global-setup.js',
  retries: 0,
  workers: 1,
  timeout: 60_000,
  reporter: [['list']],
  use: {
    headless: true,
    launchOptions: { executablePath: process.env.QA_CHROMIUM || chromium },
    // the app runs NODE_ENV=production over plain http: this is what an HTTPS proxy would add (Secure cookie needs it)
    extraHTTPHeaders: { 'x-forwarded-proto': 'https' },
    screenshot: 'only-on-failure',
  },
  outputDir: process.env.QA_OUT || './test-results',
});
