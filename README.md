# DeepCurrent: back-end (moodul 4)

Custom back-end for the DeepCurrent practice exam (variant 1, "Süvamere uurimisjaam").
Stack: Node.js 24, Express 5, Handlebars, SQLite. Why: [`docs/valik.md`](docs/valik.md).

## Install guide (clean school PC)

### Required software
| Software | Version | Check | Where |
|---|---|---|---|
| Node.js (includes npm) | 24.12.0 or newer 24.x LTS (npm 11) | `node -v`, `npm -v` | https://nodejs.org (Windows installer, default options) |
| Git | any recent 2.x | `git --version` | https://git-scm.com |
| Docker Desktop (only for the Docker path) | Compose 2.24 or newer | `docker compose version` | https://www.docker.com/products/docker-desktop |

Nothing else: no database server, no Python, no Visual Studio. The database is a SQLite file the migrations create. `better-sqlite3` and `sharp` ship prebuilt binaries for Windows, macOS and Linux (x64/arm64).

### Path A: Node.js (recommended for the exam)
Windows PowerShell (Git Bash / macOS: `cp` instead of `Copy-Item`):
```sh
git clone <repo-url> moodul4          # or unzip the folder
cd moodul4
npm ci                                 # installs the exact versions from package-lock.json
Copy-Item .env.example .env            # Git Bash / macOS: cp .env.example .env
# open .env and set:
#   SESSION_SECRET  a long random string: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
#   ADMIN_EMAIL     the admin's e-mail
#   ADMIN_PASSWORD  the admin's password (stored only as a bcrypt hash)
npm run migrate                        # creates data/deepcurrent.db and all tables
npm run seed                           # 6 expeditions, the admin from .env, copies the seed images
npm test                               # optional: 550+ checks on a throwaway database, all must pass
npm start                              # http://localhost:3000  (admin: http://localhost:3000/admin)
```
Seed images: `npm run seed` copies the 800 + 1600 px WebPs from `../moodul2/optimized` (the module 2 folder next to this one). If it is elsewhere, set `ASSETS_SRC=<folder>` in `.env` and run `npm run assets`.

If `npm ci` stops with a `node-gyp` / Visual Studio error, your npm is older than 11: run `npm ci --ignore-scripts` instead (the prebuilt binaries don't need the install scripts).

From the hand-in zip alone, without module 2 next to it, `npm run seed` says "Already there: 16": the zip brings the 16 seed pictures in `public/images/expeditions/`.

**Updating an existing database:** `npm run migrate` is enough. Migration 012 also brings in the approved expedition texts: it swaps one phrase in the descriptions of Kermadec and Fram Strait (also in a description the admin has edited; the rest of it stays), and Porcupine's coordinates and three alt texts if they are still the old seed text. `npm run seed` runs new migrations first, so it brings these changes too; apart from that it leaves the expeditions that are already there as they are.

Without a `SESSION_SECRET` the server refuses to start and says which line of `.env` is missing.

### Path B: Docker (alternative)
Needs Docker Desktop running. **Not yet tested on a real Docker install:** the Dockerfile has not been built on this PC (Docker Desktop was not started); `docker compose config` validates the compose file.
```sh
cd moodul4
Copy-Item .env.example .env            # fill in SESSION_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
docker compose up --build              # http://localhost:3000
```
- The first start runs the migrations and the seed; later starts only run new migrations. If you put a saved database into a new volume, the first start adds the seed expeditions that are missing from it and changes none of the others.
- The database and uploaded images live in the named volumes `db-data` and `uploads`. `docker compose down` keeps them, `docker compose down -v` deletes them.
- From the hand-in zips, unzip `moodul2` next to `moodul4` first: the image doesn't take the pictures that lie in `public/images/expeditions/`.
- The seed images are mounted read-only from `../moodul2/optimized`; remove that line in `docker-compose.yml` if the folder isn't there (the site still runs, the seed expeditions just have no pictures).
- The container runs as the non-root `node` user and has a health check (`/healthz`).
- `NODE_ENV` comes from `.env`. With `NODE_ENV=production` the container needs an HTTPS proxy in front and `TRUST_PROXY=1` in `.env` (see "HTTPS proxy and `TRUST_PROXY`" under Security); for a plain `http://localhost:3000` try-out keep `NODE_ENV=development`.

### Database dump
`docs/dump.sql` is the full schema + the seed data (admin `admin@example.com` / `change-me-too`, change it after loading). Load it with `sqlite3 deepcurrent.db < docs/dump.sql`. Make it again after a schema or seed change: `npm run dump` (a test fails if a migration is missing from it).

## Scripts
| Command | Does |
|---|---|
| `npm start` | Starts the server (`src/server.js`) |
| `npm run migrate` | Runs new `migrations/NNN_*.sql` files in order, each in a transaction |
| `npm run seed` | Runs new migrations first (as `npm run migrate`). Then adds the expeditions of `seed/expeditions.json` that are not in the database (matched by slug, so a deleted one comes back), creates the admin from `.env` and copies the seed images. Safe to run again: expeditions that are already there keep their texts, dates, prices, free seats and pictures (only a new migration can change them, see "Updating an existing database"). If `ADMIN_PASSWORD` in `.env` has changed, the admin gets the new password |
| `npm run seed -- --reset` | The same, but puts the six seed expeditions back to the seed values: texts, dates, prices, seed pictures **and free seats, although the registrations stay**. Other expeditions, uploaded pictures, registrations and whether an expedition is published don't change |
| `npm run assets` | Copies the seed images (the 800 + 1600 px WebPs from `../moodul2/optimized` or `ASSETS_SRC` into `public/images/expeditions/`, git-ignored) **and** the module 3 front-end from `../moodul3/dist` (or `M3_DIST`): see "Public pages" below. `npm run assets -- --no-site` copies only the seed images |
| `npm test` | Integration tests (`node --test`, files in `test/`). Every test starts its own app on a throwaway database and uploads folder, so one failure never stops the others. Covers login, CSRF, guard, rate limit, password hashing, SQL parameters, create/edit/delete, uploads, sessions surviving a restart, the missing-secret refusal, the health check and the dump. `npm run smoke` is the same |
| `npm run dump` | Writes `docs/dump.sql` from a fresh migrate + seed |

GitHub Actions (`.github/workflows/test.yml`) runs `npm ci --ignore-scripts` and `npm test` on every push and pull request (Node 24.12.0, Ubuntu 24.04). Not run on GitHub yet: there is no remote (`GIT-LINK.txt`).

## Folders
- `migrations/` numbered SQL files (database structure)
- `scripts/` migrate, seed, assets, dump and the Docker start script
- `test/` integration tests (`helpers.js` = throwaway DB, app, cookie client)
- `seed/` expedition data (from the content plan) and image alt texts (the same as in module 3)
- `src/` app: `app.js` (app factory), `server.js`, `routes/` (`admin.js`, `admin-expeditions.js`, `admin-images.js`, `public.js`, `contact.js`), `middleware/` (session, CSRF, admin guard, image access), `lib/` (`slug.js`, `images.js`, `mailer.js`, `public-data.js`, `inline-scripts.js`), `validation.js`, `helpers.js` (Handlebars: numbers as "4 850 m", "4 900 €")
- `public/` admin CSS; `public/images/expeditions/` seed images (copied, git-ignored)
- `uploads/expeditions/` images uploaded in the admin (git-ignored, created on first upload)
- `views/` Handlebars layouts and views: `admin/`, `public/` (module 3 pages), `partials/` (most are generated from module 3, see "Public pages")
- `docs/` stack choice (`valik.md`) and the database dump (`dump.sql`)
- `Dockerfile`, `docker-compose.yml`, `.dockerignore`: the Docker path

## Public pages (module 3 views on the back-end)
| Route | View | What |
|---|---|---|
| `GET /` | `views/public/home.hbs` | Home: featured cards, popular slider and the expedition rows of "Ajakava", from the database |
| `GET /ekspeditsioonid/` | `views/public/expeditions.hbs` | Published expeditions, filtered, searched, sorted and paged **on the server** from the query string (see "Expedition list" below) |
| `GET /ekspeditsioonid/:slug/` | `views/public/expedition.hbs` | Detail page with the image carousel (images from `expedition_images`, in their admin order) and "Vaata ka" (the next three by date). Unknown or unpublished slug: 404 |
| `GET /kontakt/` | `views/public/contact.hbs` | Contact form (CSRF token; starts the 2 h session cookie) |
| `GET /registreerimine/` | `views/public/register.hbs` | Registration (`#ekspeditsioon`) and donation (`#annetus`) forms (CSRF tokens) |
| `POST /kontakt/` | `views/public/contact.hbs` | The contact form works: see "Contact form and mail" below |
| `POST /registreerimine/ekspeditsioon`, `POST /registreerimine/annetus` | `views/public/register.hbs` | Registration and donation work: see "Registration and donation" below |
| anything else | `views/public/not-found.hbs` | M3's 404 page, status 404 (`/admin/...` keeps the plain admin 404) |

Only **published** expeditions ever reach these pages (`src/lib/public-data.js` reads `WHERE published = 1`): cards, slider, list, counts, filter options, "Vaata ka", the form dropdowns, the footer links, the Home schedule and the detail page.

**Expedition list (`/ekspeditsioonid/`, M4-3d).** The filter form is a plain `GET` form, so the server does all the work and it works without JS (M3 hid the form without JS; `public/css/m4-list.css` shows it). Query parameters:

| Param | Values | Unknown / bad value |
|---|---|---|
| `q` | search text, max 100 characters (longer is cut, spaces collapsed); matches name, short description, place, ocean and category, case- and accent-insensitive ("suvik" finds "süvik"); `%` and `_` are plain characters | empty = no search |
| `kategooria` | a category key, e.g. `suvikud`, `polaarmeri` (only categories with a published expedition) | treated as "Kõik" (no filter), as M3's script did |
| `asukoht` | an ocean key, e.g. `atlandi-ookean`, `vaikne-ookean` | treated as "Kõik" |
| `sugavus` | `kuni-1000`, `1000-4000`, `ule-4000` | treated as "Kõik" |
| `kestus` | `kuni-10`, `11-14`, `15-ja-rohkem` | treated as "Kõik" |
| `jarjesta` | `kuupaev` (default), `hind-odavam`, `hind-kallim`, `sugavus`, `kestus`; ties by start date | the default sort (`kuupaev`) |
| `lk` | page number | missing, `0`, negative or not a whole number (`abc`, `1.5`) → page 1; past the last page (`999`) → the last page; never an error |

- **Page size: 4** (the six seeded expeditions fill two pages, so the page links show with the seed data). `LIST_PAGE_SIZE` in `.env` (1–100) overrides it, e.g. `LIST_PAGE_SIZE=6` puts all six on one page as in M3. Page links ("Eelmine", 1, 2, …, "Järgmine") keep every filter, the search and the sort; "Tühjenda filtrid" keeps only the sort.
- **SQL:** one fixed `WHERE published = 1 AND (@cat IS NULL OR category = @cat) AND …` clause, every value a parameter; the sort is a parameter too: only a `SORTS` whitelist key reaches `@sort`, which picks one `CASE` column in a fixed `ORDER BY` (ties by start date); `LIMIT`/`OFFSET` as parameters. No SQL text is built, so `test/sql-params.test.js` covers these two statements as well (`src/lib/public-data.js` `list()`). Unpublished expeditions are never in the rows, the count or the page total.
- **Count:** "Leitud N ekspeditsiooni" (`role="status"`) is the number of all matches, not of the page.
- **With JS:** M3's `filters.js` is switched off on this page (the form has `data-m4-filters`, not `data-filters`), because it could only hide and sort the rows of the current page. `public/js/m4.js` loads the query URL as soon as a chip, filter or sort changes (back to page 1), the search waits for Enter or "Näita tulemusi", and after the load the result count gets focus (as in M3). After Back or Forward the fields show the filters of that address. On phones the three filters still fold behind "Filtrid".
- Tests: `test/list.test.js` (exact slugs and order for each filter, sort, search and page, bounds, invalid sorts, XSS, unpublished rows).

**Home "Ajakava ja uudised".** The four lecture/webinar/news rows are fixed copy (`SCHEDULE_FIXED` in `src/lib/public-data.js`). The expedition rows are the next 2 published expeditions by start date (from today on, by the Estonian date), merged with the fixed rows in date order, as "Ekspeditsioon „<name>“ algab" with the date as `dd.mm.yyyy`. Place: M3's short name for Hawaii and Porcupine (keyed by slug), the expedition's ocean for any other. A renamed, re-dated, unpublished or deleted expedition follows on the next page load.

**How the views stay identical to module 3.** Everything the server doesn't have to change comes from module 3 through `npm run assets`; the rest is ported by hand:

| File in `views/` | Comes from | Changes |
|---|---|---|
| `public/home.hbs`, `public/expedition.hbs`, `public/not-found.hbs` | generated from `index.html`, `src/pages/expedition.html`, `404.html` | Home: the head block, and the schedule rows come from the database. Detail: no carousel when the expedition has no pictures, and no row for empty coordinates or difficulty. If module 3 changes at one of these places, the script stops with a message |
| `partials/`: `depth-scale`, `dot-seahorse`, `exp-card`, `exp-row`, `form-summary`, `gauge`, `header`, `logo`, `motion-button`, `photo-head`, `sink-head` | generated from `src/partials/` | none |
| `partials/head-assets.hbs`, `partials/head-assets-home.hbs` | generated from the built `dist/404.html` and `dist/index.html` (file names with hashes) | The stylesheet above the inline script, so that Safari has the styles before the module scripts run; `m4.js` before module 3's script on the pages that ask for it (`{{> head-assets m4=true }}`) |
| `public/expeditions.hbs`, `public/contact.hbs`, `public/register.hbs`, `partials/footer.hbs` | module 4's own, ported by hand from the same pages in module 3 | server filters, search and page links; `action`, CSRF field, honeypot, server messages and typed values; footer links from the database and the cookie line |
| `partials/picture.hbs`, `partials/server-summary.hbs` | module 4's own | pictures from the database (WebP 800/1600 for seed images, the uploaded widths for uploads) |

`src/lib/public-data.js` turns the database rows into the same view object M3's `vite.config.js` built from its JSON (Estonian keys, "4 850" numbers, date ranges, depth zones), so the shared partials render unchanged.

**Assets step (committed copies, refreshed by a script).** The current copy is module 3's commit `05a9093`. `npm run assets` reads `../moodul3/dist` (build it there first: `cd ../moodul3 && npm ci && npm run build`) or `M3_DIST`, and the module 3 sources next to that `dist`:
- `public/assets/` (the hashed CSS/JS bundle and the chunks it loads when needed: the dot effects and the sound), `public/fonts/`, `public/brand/`, the favicons and `site.webmanifest`; old files are removed first
- the static images the markup uses (`01-hero-station-*`, `06-mascot-seahorse-*`, the still pictures `12-hero-sub-*` and `13-dot-seahorse-*`) into `public/images/`; every other picture at the top level of that folder is removed
- the generated views and partials of the table above, `src/lib/depth.js` and `src/lib/m3-alt-tekstid.json`

Why committed copies and not only a copy step: moodul4 then runs on its own (a zip or a clean clone needs no moodul3 build), and the tests are deterministic. When module 3 changes: rebuild it, run `npm run assets`, compare the four hand-ported files, run the tests, commit. Don't edit the generated files; edit M3 and copy again.

**M4's own script, `public/js/m4.js`** (list, contact and registration pages). It loads before M3's script.
- *Forms:* M3's `forms.js` checks the fields and then only pretended to send. It looks for `data-form`; M4's forms have `data-m4-form`, and `m4.js` hands them over. When M3 finds no errors, `m4.js` submits the form for real, at once, and M3's thank-you step stays off. The pressed button then stays in its waiting state ("Saadan…") until the answer comes, for 10 seconds at most, and its form can't be sent again meanwhile, so a slow server doesn't get it twice. The button keeps the keyboard focus (`aria-disabled`, not `disabled`), and the other form on the page stays usable. After Back it is ready at once. If `m4.js` doesn't load, `forms.js` finds no form and the browser submits it on its own: nobody gets a thank-you for a form that was never sent. The sonar ring behind the success message plays once, on the page the server sends back, and the focus goes to that page's message: the thank-you, or the error summary. A plain load, a reload and Back leave the focus alone.
- *List:* see "Expedition list". The rows don't glide as in M3, because every change is a new page from the server. The depth pins sink on a plain load and on the page links of the unfiltered list; after a search, filter or sort, and on that list's page links, they stand at their depth, as in M3.
- *Photo from the list to the detail page and back:* M3's `photo-head` partial, unchanged. It works for uploaded pictures too; an expedition without a picture is a plain page load.
- *M3's script doesn't arrive:* every public page falls back to its state without JavaScript (menu links in view, filters open, forms sent by the browser).

**Inline scripts and the CSP.** The policy has no `'unsafe-inline'` for scripts. `src/lib/inline-scripts.js` reads the views at start and allows each inline script by its SHA-256 hash: the shared head script, Home's head script, the depth pin script and the photo transition script. It leaves out Handlebars comments and hashes with LF line ends, as browsers do, so a checkout with Windows line ends works too. Inline event attributes (`onclick="..."`) stay blocked.

**Focus ring.** A surface sets the ring's colour with `--focus`, a button never does: navy `#0A2236` on light, amber `#FFC15C` on dark. The public pages have it from M3. The admin and login pages are light and use navy (`public/css/admin.css`); a dark surface added there must set its own `--focus`.

**Colour scheme: always light.** Every page declares `<meta name="color-scheme" content="light only">` so Safari's Adaptive Dark Mode (and any browser) never darkens it (WebKit: webkit.org/blog/18541). Public pages: the head partials and `:root { color-scheme: light only }` in M3's CSS. Error pages: `views/layouts/main.hbs`. Admin: `views/layouts/admin.hbs` has the meta and `<html data-theme="light">` (Pico 2.1.1's switch; without it Pico follows the OS dark setting), `public/css/admin.css` sets the `:root` rule, and the header logo is always the on-light file.

## Contact form and mail
`POST /kontakt/` (`src/routes/contact.js`), in this order:
1. **CSRF** (app.js): no or wrong token → 403 "Lehe seanss aegus ja vormi ei saadetud. Mine tagasi, laadi leht uuesti ja proovi veel kord."
2. **Rate limit**: 10 submissions per IP in 15 minutes (valid or not) → 429 with the typed values kept.
3. **Honeypot**: a hidden `veebileht` field; if it is filled (a bot), the user is redirected like a success but nothing is stored or sent.
4. **Validation** (`validateContact` in `src/validation.js`, zod, copy-et.md messages = the same as M3's `forms.js`): name 1–100 and on one line, e-mail format and max 254, topic one of four, message 10–2 000 characters, consent ticked. CR/LF in the name or e-mail (they go into the mail headers) is refused. Errors → 422, the same page with the error summary, a message under each field and what was typed.
5. **Store** in `contact_messages`, then **mail** the admin (`MAIL_TO`, Reply-To = the sender).
6. **Redirect** (303) back to `/kontakt/`, which shows the result once: copy-et.md's success text, or, if the mail failed, copy-et.md's failure text with the typed values (the message is already stored and listed in the admin; the error goes to the server log, never to the page).
7. **Duplicates**: the same e-mail + message again within 10 minutes (e.g. a resend after the failure text) is not stored or mailed again; the normal success text shows.

A form body over 100 kb (any public form) gets a 413 page "Vormis on liiga palju teksti…", not the generic error.

## Registration and donation
Both forms are on `/registreerimine/` and follow the contact form's order: CSRF (403) → rate limit (10 POSTs per IP per 15 min for the two forms together, 429) → honeypot (`veebileht`, fake success) → validation (zod, copy-et.md 5.1/5.2 messages, 422 with the typed values) → store → mail → 303 back to `/registreerimine/#ekspeditsioon` or `#annetus`, which shows the result once. The form actions end in `#ekspeditsioon` / `#annetus`, so after a server error page the browser lands on the right form.

**Registration** (`POST /registreerimine/ekspeditsioon`, `src/routes/register.js`):
- Fields: expedition, participants 1–4, name (1–100, one line), e-mail, phone (optional, `+372 000 0001` form), experience (one of three), notes (max 2 000), 18+ and consent ticked.
- **The price and the free seats come from the database, never from the form.** One transaction reads the expedition by slug (published only: an unpublished or unknown one → "Vali ekspeditsioon."), refuses a sold-out one (409, copy-et.md "Sellele ekspeditsioonile enam vabu kohti pole…") or more participants than free seats (409 "Sellel ekspeditsioonil on vabu kohti ainult N."), takes the seats with `UPDATE … SET seats_free = seats_free - n WHERE … AND seats_free >= n` and stores the row with `total_eur` = participants × the database price (migration 009). Two requests for the last seat: exactly one is booked (tested).
- Mails: a confirmation to the participant and a notice to `MAIL_TO` (Reply-To = participant), sent separately. If only the notice fails, the participant sees the normal success text and the server log names the row.
- The same registration (expedition, e-mail, name, participants) again within 10 minutes is not booked again; the success text shows without the sentence that promises a confirmation (a repeat sends the participant no mail, and the site doesn't store whether the first one arrived). If the phone, experience or notes differ, the stored row gets the new values, and the centre gets its notice again with the same number; seats, price and time stay.

**Donation** (`POST /registreerimine/annetus`):
- A card (25 / 60 / 150 / 400 €; any other value is refused) or "Muu summa" + an own amount 5–10 000 €, cents allowed ("40,50", as M3's form), stored in cents (`donations.amount_cents`, migration 010). One-off or monthly, name optional (empty = anonymous), e-mail, message (max 2 000), consent.
- **No payment is made anywhere**: the donation is only recorded (copy-et.md's texts say so). A thank-you mail goes to the donor.
- The same e-mail + amount + frequency again within 10 minutes is recorded once. A different name or message replaces the stored one; no second mail.

**Mail failure** (both): the row stays, the user sees the success text (without the sentence that promises a confirmation) plus "Kinnituskirja saatmine ebaõnnestus. Sinu andmed on salvestatud ja vormi pole vaja uuesti saata.", the server log names the row id.

**Admin**: `/admin/registrations` and `/admin/donations` (linked on the dashboard), read-only, newest first, 20 per page (`?lk=2`), everything escaped. The database stores UTC; all three lists (messages too) show Estonian time.

**Mail setup.** Settings in `.env` (see `.env.example`):
- Without `SMTP_HOST` (default, and in every test): Nodemailer builds each mail exactly as it would send it and writes it as an `.eml` file to `OUTBOX_DIR` (default `data/outbox/`). Open one in any mail program or text editor. `data/` is git-ignored and is never served over HTTP (a test checks this). **The outbox proves the mail is built and handed to the transport, not that it is delivered.**
- Real sending: set `SMTP_HOST`, `SMTP_PORT` (587 = STARTTLS, 465 = TLS), `SMTP_USER`, `SMTP_PASS` from your mail provider, `MAIL_TO` (the admin inbox) and `MAIL_FROM`, and restart. **Untested here: it needs an SMTP account.**

**Admin.** `/admin/messages` (link on the dashboard): all contact messages, newest first, 20 per page (`?lk=2`), read-only. Everything stored is shown escaped.

**Cookie.** The form pages set the `dc.sid` session cookie, because the CSRF token lives in the session. It is strictly necessary for the form's security, so there is no consent banner; the footer says so (copy-et.md: "Kasutame ainult vormide turvalisuseks vajalikku küpsist.").

## Admin guide: expeditions and images
Log in at `/admin`. The dashboard lists every expedition with **Muuda** (edit) and **Kustuta** (delete) links.

**Add.** Click **+ Lisa ekspeditsioon**, fill in the form and press **Salvesta ekspeditsioon**. Every field is checked on the server: a wrong field gets a red message under it and what you typed stays in the form. Rules worth knowing:
- Duration counts the first and last day: 8 to 21 June = 14 days. The form says the right number if it doesn't match.
- Free seats can't be more than total seats; depth is 0 to 11 000 m.
- The web address (slug) is made from the name once, when the expedition is created: "Öine süvamere šõu" becomes `oine-suvamere-sou`. If it is taken, `-2` is added. Editing the name later does not change the address, so shared links keep working.
- **Avaldatud** (published) unticked = hidden from the public pages but kept in the database.

**Images.** After saving you land on the edit page. Under **Pildid**:
- **Lisa pilte**: choose up to 3 files at once (JPEG, PNG or WebP, max 8 MB, at least 400 px wide) and write a description (alt text, 10-250 characters) for each. The server checks the file's real type from its bytes (a renamed text file is refused), then makes WebP copies at 800 and 1600 px wide into `uploads/expeditions/`. A smaller picture is never enlarged: a 600 px image gets one 600 px copy. If one file in the batch is wrong, nothing is saved and the descriptions you typed stay. This also holds when a file only fails while it is being converted: every file of the batch is converted into `uploads/.staging/` first, then the files move to `uploads/expeditions/` and all rows are inserted in one transaction; on any failure the batch's files are deleted again (tested).
- **↑ / ↓** move an image; the first image is the one on the cards.
- **Salvesta kirjeldus** saves a changed alt text; **Eemalda** removes the image (an uploaded image's files are deleted too; seed images are shared, so their files stay).

**Edit.** **Muuda** opens the same form with the saved values; **Salvesta muudatused** saves. The edit form always sends the free seats it was opened with (hidden field `seats_free_loaded`). If a visitor booked seats in between, the save is refused (409, nothing saved, message "Muudatusi ei salvestatud, sest vabade kohtade arv muutus vahepeal. …") and the form shows the current free seats, so a booked seat is never put back by an old page. The check and the write are one `UPDATE … WHERE id = ? AND seats_free = ?`. A request without the field (scripts, older tests) is saved as before.

**Unpublished images.** Images used only by unpublished expeditions (uploaded and seed files) are 404 for visitors; a logged-in admin still sees them (with `Cache-Control: private, no-store`). A file that a published expedition also uses stays public (`src/middleware/image-access.js`, tested).

**Delete.** **Kustuta** opens a confirm page first (nothing is deleted by the link). **Jah, kustuta** deletes the expedition, its image rows and its uploaded files. An expedition that has registrations can't be deleted: the page says how many and suggests unticking **Avaldatud** instead.

## Security (exam rules)
| Rule | Where |
|---|---|
| Passwords hashed (bcrypt, 12 rounds) | `scripts/seed.js`, `src/routes/admin.js` |
| Parameterised queries only | every `db.prepare(...)` uses `?` or `@name` |
| Server-side validation | `src/validation.js` (zod): login, expedition (create + edit share one schema), alt text, contact, registration and donation forms (incl. consent, 18+, max lengths, no CR/LF in mail header values); seats, price and publication checked against the database |
| Safe uploads | `src/routes/admin-images.js` + `src/lib/images.js`: multer memory storage, 8 MB / 3 files limit, type from magic bytes, sharp re-encodes to WebP (drops EXIF/GPS), random file names, pixel limit |
| CSRF on state-changing forms | `src/middleware/csrf.js` (csrf-sync), applied to every POST in `src/app.js`; the image upload form (multipart) is checked in its route right after multer reads the body |
| Secrets in `.env` | `src/config.js`; `.env` is in `.gitignore` and `.dockerignore`; without `SESSION_SECRET` the server refuses to start (`test/config.test.js`) |

Public forms (contact, registration, donation): rate limit (10 per IP per 15 min), honeypot, CR/LF refused in mail header values, duplicate check (10 min), 413 for a body over 100 kb, admin lists escaped. Each rule has a test that turns red when the rule is removed (mutation proofs in `_shots/m4-3c/mutation-proofs.txt` and `_shots/m4-3c-fix/mutation-proofs.txt` of the exam repo).

**HTTPS proxy and `TRUST_PROXY`.** With `NODE_ENV=production` the session cookie is `Secure`: the browser only gets it over HTTPS, so production needs an HTTPS proxy in front (the host's load balancer, nginx, Caddy). Behind it set `TRUST_PROXY=1` in `.env` (one proxy hop; a subnet or IP list such as `10.0.0.0/8` also works, passed to Express's `trust proxy`), so the app reads `X-Forwarded-Proto` (HTTPS → the cookie is sent) and `X-Forwarded-For` (the visitor's address for the rate limits). Default: off. Without a proxy those headers come from the client and are ignored: the rate limits use the socket address, and over plain http in production no admin session cookie is issued (use `NODE_ENV=development` for a plain `http://localhost` demo).

Duplicate guards drop an identical repeat on purpose: sent again within 10 minutes, it gets a success text and is not stored or mailed again. A corrected repeat of a registration or donation updates the stored row (see "Registration and donation"). Keys per form: contact = e-mail (any case) + message; registration = expedition + e-mail (any case) + name + participants; donation = e-mail (any case) + amount + frequency.

Also: every `/admin` response (login, lists, edit pages, redirects, 403/404/413) has `Cache-Control: no-store`, set before body parsing and CSRF; client errors keep their status (a malformed `%` in a URL → 400, more than 1 000 form fields → 413) and only real server errors are 500, never with a stack; the expedition name must be one line (CR, LF, U+2028, U+2029, U+0085 refused: it goes into the registration mail's subject); httpOnly + SameSite=Lax session cookie, sessions stored in SQLite (`src/lib/session-store.js`, expired ones pruned every 15 min), logout is final (the id goes into `revoked_sessions`, migration 011, kept 2 h, so a request still running at logout can't save the session back), new session id on login, 5 failed logins per IP per 15 min, security headers (helmet).

## Status
- M4-1: database, seed, admin login/logout, dashboard.
- M4-2: expedition create/edit/delete, image upload/reorder/remove, number format, smoke checks for all of it.
- M4-4: `node --test` integration tests, sessions in SQLite (a restart keeps the admin logged in), Dockerfile + compose (build not yet run), GitHub Actions workflow (not run on GitHub yet), install guide, `docs/dump.sql`.
- M4-3a: public pages from module 3 served from the database (Home, list, detail, contact, registration, 404), forms with CSRF tokens posting to their final routes (501 until M4-3b), `npm run assets` copies the M3 build.
- M4-3b: the contact form works (validation, CSRF, rate limit, honeypot, stored, mail to the admin via SMTP or the file outbox, PRG), admin list of contact messages, footer links from the database, cookie line.
- M4-3c: registration (seats and price from the database; no overbooking from concurrent bookings, and since M4-fix-A an admin edit page opened before a booking can't put the seats back) and donation (recorded only, no payment) work, with mails, duplicate checks and admin lists; contact duplicate check; 413 for a too-large body; SMTP `secure` on port 465.
- M4-fix-A: stale admin edits can't restore booked seats, logout can't be undone by a late session save, images of unpublished expeditions are admin-only, upload batches are all or nothing.
- M4-3d: the expedition list is filtered, searched, sorted and paged on the server (query string, works without JS).
- M4-fix-B (QA security pass bugs): Home schedule rows from the database, client errors keep their 4xx status, `/admin` is `no-store`, one-line expedition names, `TRUST_PROXY` (off by default), error-summary links on the registration page focus their fieldset.
- M4 port: the public pages have module 3's finished look and effects (dot hero, depth pins, photo transition, sound switch), copied from its commit `05a9093`.

**Known limits.**
- Capacity vs. registrations: the database has no check that `seats_total - seats_free` equals the booked participants. An admin can still lower or raise the free seats on purpose with a fresh form; only a stale form is refused.
- Upload batches: a server crash in the middle of moving a batch's files can leave unused files in `uploads/expeditions/` or `uploads/.staging/` (no row points at them, nothing shows them). Crash recovery is out of scope.
- Two forms on one page: if a visitor sends the donation while the registration is still on its way, the browser drops the registration's page load. A registration that has already reached the server is kept; one that hasn't is not saved, and the page doesn't say so.
- Photo transition: a key pressed in the instant a detail page appears makes Chrome cancel the photo's glide and log "Transition was aborted because of invalid state". The page itself opens as usual. The keyboard test in `moodul3/tests` presses Tab at that moment, so it reports this at phone width.
- An existing database needs `npm run migrate` after this update (new table `revoked_sessions`); the Docker start runs it on its own.
