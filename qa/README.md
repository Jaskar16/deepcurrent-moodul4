# QA security pass (session 84)

Black-box tests for module 4 against the real server in production mode (`NODE_ENV=production`, fresh database from migrations + seed, temp folder per test file). No app code is imported or changed. Tests only arrange state (seat counts, publish flag) and check tables through a separate read/write connection to the *test* database.

| File | Criterion |
|---|---|
| `c1-auth.test.js` | 1 auth, cookie flags, fixation, logout, anonymous admin |
| `c2-csrf.test.js` | 2 CSRF on every POST, GET never changes state |
| `c3-injection.test.js` | 3 SQLi, header injection, path traversal |
| `c4-xss.test.js` | 4 stored/reflected XSS, CSP |
| `c5-uploads.test.js` | 5 uploads |
| `c6-business.test.js` | 6 price/seats from DB, overbooking race, unpublished, donations, duplicates |
| `c7-errors.test.js` | 7 404/413/500, headers, secrets |
| `c8-hygiene.test.js` | 8 repo hygiene (reads this checkout's git data) |
| `browser/forms-and-a11y.spec.js` | 9 forms end to end (JS on/off), 10 axe |
| `browser/waiting-button.spec.js` | the submit button on a slow server (also with the keyboard, and the page's other form meanwhile), after a stopped request and after Back |
| `browser/answer-focus.spec.js` | the page the server sends back after a form: its message has the focus and is on the screen (sent, 409, 422, 429, failed mail); a plain load, a reload and Back don't move the focus |

Run (from `moodul4/qa`):
```sh
npm ci --ignore-scripts            # only needed for the browser part
npm test                           # criteria 1-8, plain node:test, no extra packages
npm run test:browser               # criteria 9-10 (Playwright + axe)
```
Needs `ASSETS_SRC=<moodul2/optimized>` in the environment when `../moodul2` is not next to the repo (the seed copies images from it). The browser part uses the Chromium headless shell from the Playwright cache; set `QA_CHROMIUM=<path>` to override. Bugs found are named `BUG-nn` in the test titles and are red on purpose until fixed.
