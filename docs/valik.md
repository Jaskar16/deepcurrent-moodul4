# Tehnoloogia valik: custom back-end (variant B)

**Valik:** Node.js 24 + Express 5 + Handlebars (express-handlebars) + SQLite (better-sqlite3).

## Miks
- **Sama keel ja sama mallikeel kui moodulis 3.** Moodul 3 on tehtud JavaScripti ja Handlebarsi osadega (päis, kaardid, sügavusmõõdik), seega saavad selle vaated otse back-endi vaadeteks. Suurema osa neist kopeerib `npm run assets`, loetelu, vormide ja jaluse vaated on siin eraldi, sest server täidab neid. Andmed tulevad andmebaasist.
- **Iga turvanõue on nähtav koodirida.** Paroolid räsib ja võrdleb bcrypt (`scripts/seed.js`, `src/routes/admin.js`), päringud on parameetritega (`?` ja `@nimi`), sisendit kontrollib zod (`src/validation.js`), CSRF-i kaitseb csrf-sync (`src/middleware/csrf.js`) ja saladused on `.env` failis. Kaitsmisel saan iga punkti juures näidata faili ja rida, mitte vastata „raamistik teeb ise“.
- **SQLite ei vaja serverit.** Andmebaas on üks fail, mille `npm run migrate` loob. Kooliarvutis piisab Node.js-ist: `npm ci`, `.env`, `migrate`, `seed`, `start`. Dockerit ega andmebaasiserverit pole vaja.
- **Migratsioonid on tavalised SQL-failid** (`migrations/001_…sql`), mida väike skript järjest käivitab. Andmebaasi struktuur on loetav ka ilma programmita.

## Miinused
- **Rohkem käsitööd kui raamistikus.** Laravel või WordPress annab sisselogimise, CSRF-i ja admini valmis kujul; siin on kõik kokku pandud eraldi pakettidest ja tuleb ise õigesti siduda.
- **SQLite ei sobi suurele koormusele.** Korraga kirjutab ainult üks protsess ja paljud tasuta hostingud kustutavad failid taaskäivitusel. Avaliku hostingu jaoks on vaja püsivat ketast või üleminekut PostgreSQL-ile.
- **Sessioonid on samas SQLite'i failis** (tabel `sessions`, `src/lib/session-store.js`, migratsioon 008). Serveri taaskäivitus ei logi admini välja, aga mitme serveriga hostingus oleks vaja ühist sessioonihoidlat.
- **better-sqlite3 on natiivne moodul.** Tavaliselt tuleb valmis binaarfail kaasa, kuid harvas süsteemis on vaja C++ ehitustööriistu.

## Mis jäi välja
- **WordPress (variant A):** andmebaasi parool peab olema `wp-config.php` failis, mitte `.env`-is, ja suur osa tööst (sisselogimine, admin, failid) oleks WordPressi oma, mida on kaitsmisel raskem oma lahendusena põhjendada.
- **PostgreSQL:** parem päris hostingus, kuid kaitsmisel peaks andmebaasiserver või Docker töötama. SQLite-iga on demo üks käsk.
