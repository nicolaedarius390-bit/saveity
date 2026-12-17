# Royalty Radar – plan

HackStage 2026, challenge **Tools for Artists & Talents**. Termen livrabil: **13 dec, ora 10:00**.
Plan actualizat: 12 dec, 16:40. Rămân ~17 ore, din care ~5 de somn.

Legendă stare: ✅ gata și testat · 🟡 merge, cu lipsuri · ⬜ de făcut · ✂️ tăiat (slide „next steps”)

---

## 1. Problema și produsul

Organismele de gestiune colectivă (OGC: UCMR-ADA, UPFR, CREDIDAM în România; GVL, Gramex, ZPAV în străinătate)
încasează bani pentru muzica difuzată la radio, TV și în cablu. Când nu pot lega o difuzare de un titular, piesa ajunge
pe o **listă publică de opere / fonograme neidentificate**. Dacă nimeni nu o revendică în termen (în România, 3 ani),
banii se redistribuie altora.

Labelurile nu citesc aceste liste: sunt PDF-uri de sute de pagini, cu titluri scrise greșit, artiști lipiți de titlu,
fără ISRC. **Royalty Radar** le citește automat, găsește piesele din catalogul labelului, estimează suma, arată câte zile
mai sunt și pregătește cererea de revendicare.

Utilizatori:
- **Labelul** (ex. Global Records): vede tot catalogul, toate OGC-urile, toate cererile.
- **Artistul**: vede doar piesele lui, partea lui și alertele pentru piesele pe care e invitat (feat.) și nu le revendică nimeni.

Ce NU face: nu depune cereri în numele nimănui, nu încasează bani, nu intră în conturi cu login.

---

## 2. Arhitectură

```
data/sources.json ──► crawler ──► documente (HTML/XLSX/CSV/PDF) ─┐
data/lists/*      ──► liste locale (reale + SIMULAT) ────────────┤
upload din UI     ──► (de făcut) ─────────────────────────────────┤
                                                                  ▼
                              extract/ (tabel → rânduri comune) ──► normalize ──► match (ISRC → fuzzy → Claude)
                                                                                     │
data/catalog.json ◄── Spotify / import CSV                                           ▼
                                                     value (sumă, termen) ──► API Hono ──► web React (5 ecrane)
                                                                                     │
                                                                     claims (PDF cerere + scrisoare AI + dovezi)
```

- **Monorepo npm**: `server/` (Node 26, TypeScript, Hono, rulat cu tsx) și `web/` (React 19, Vite 7, Tailwind 4, react-router 7).
- **Starea**: baza de date SQLite `data/app.db` (ignorată de git, `node:sqlite`), cu conturile și datele fiecărei organizații (F14).
  Scripturile npm (`reset`, `warm`) lucrează în continuare pe `data/state.json`.
- **Contractul de date** e `server/src/types.ts`; web-ul îl importă direct (`web/src/api.ts`).
- **AI**: `server/src/ai.ts` pornește `claude -p --json-schema` (Claude Code, abonamentul contului logat), model
  `claude-opus-5-5`. Fiecare răspuns e validat cu zod și salvat în `data/cache/ai/<task>-<hash>.json`.
  Cu `AI_OFFLINE=1` se citește doar din cache (demo fără internet).

### Modelul de date (`server/src/types.ts`)

| Tip | Ce ține | Câmpuri cheie |
|---|---|---|
| `Track` | o piesă din catalog | `isrc`, `title`, `version`, `artists`, `featured`, `writers[]`, `iswc`, `producerShare`, `label` |
| `SourceSeed` | un site OGC de parcurs | `ogc`, `country`, `rightType`, `startUrls`, `keywords`, `enabled` |
| `SourceDocument` | o listă găsită | `url`, `format`, `publishedAt`, `period`, `hash`, `simulated` |
| `UnidentifiedRow` | un rând din listă | `ref` (ID OGC), `rawTitle`, `rawArtist`, `rawAuthor`, `isrc`, `plays`, `hours`, `durationSec`, `amount`, `location` |
| `Match` | rând ↔ piesă | `score` 0–1, `layer` (isrc/fuzzy/llm), `reasons[]`, `status` (auto/pending/confirmed/rejected) |
| `Estimate` | valoarea | `low`, `high`, `basis` (list_amount/assumption), `assumption` (textul calculului) |
| `Deadline` | termenul | `date`, `daysLeft`, `rule` |
| `Claim` | o cerere | `matchIds[]`, `holder`, `holderRole`, `share`, `estimate`, `deadline`, `status`, `coverLetter` |

### API (`server/src/index.ts`, prefix `/api`)

| Metodă | Rută | Ce face | Stare |
|---|---|---|---|
| GET | `/summary?artist=` | cifrele de pe Panou | ✅ |
| GET | `/matches?artist=&status=` | potrivirile îmbogățite (piesă, rând, valoare, termen) | ✅ |
| POST | `/matches/:id/confirm` · `/reject` | decizia omului | ✅ |
| GET | `/deadlines?artist=` | potrivirile ordonate după zile rămase | ✅ |
| GET/POST | `/claims` | lista / generarea cererilor | 🟡 (o cerere per rând, vezi F8) |
| POST | `/claims/:id/approve` | aprobare | ✅ |
| GET | `/claims/:id/pdf` | PDF-ul cererii | 🟡 (cu diacritice; model generic, nu formularul OGC) |
| POST/GET | `/scan` | pornește scanarea / starea + jurnalul | ✅ |
| GET | `/catalog`, `/artists` | catalogul și artiștii | ✅ |
| POST | `/catalog/sync` | catalog din Spotify | 🟡 netestat |
| POST | `/catalog/import` | catalog din CSV | ✅ |
| POST | `/lists/upload` | listă încărcată din UI | ⬜ F3 |
| GET/POST/DELETE | `/prior-claims` | cereri depuse deja (PDF vechi) | ✅ |
| GET | `/sources` | site-urile și documentele găsite | ✅ |
| GET/PUT | `/assumptions` | ipotezele de calcul | ✅ |
| GET | `/deadline-rules` | regulile de termen | ✅ |
| POST | `/reset` | starea de pornire | ✅ |

---

## 3. Funcții: stare și implementare

### F1. Citirea listelor (extract) ✅

Fișiere: `server/src/extract/index.ts`, `columns.ts`, `pdfTable.ts`.

- **HTML**: cheerio, fiecare `<table>` devine o grilă de celule.
- **Excel**: exceljs, fiecare foaie devine o grilă.
- **CSV**: papaparse.
- **PDF cu text** (`pdfTable.ts`, pdfjs-dist):
  1. citește fiecare text de pe pagină cu poziția lui (x, y);
  2. găsește antetul: o linie cu „titlu” și cel puțin încă 2 coloane cunoscute (altfel „Titlu Nespecificat” dintr-o celulă ar trece drept antet);
  3. coloanele = pozițiile x ale antetului, păstrate pe paginile următoare (antetul apare doar pe prima);
  4. un rând începe la fiecare text din prima coloană (ID); celulele rupte pe mai multe linii aparțin rândului până la jumătatea distanței față de vecini.
- **PDF scanat** (fără text sau fără antet): îl citește Claude cu tool-ul Read, doar până la 20 de pagini.
- **Coloane → câmpuri** (`columns.ts`, sinonime RO/EN/DE/FI): ID, titlu, interpret, autor, textier, ISRC, post, difuzări/execuții,
  ore, minute, secunde, sumă. Fără coloană de ore: `ore = execuții × durată / 3600`.
- Fiecare rând păstrează dovada: URL, pagina, rândul, ID-ul din listă.

Rezultat pe lista reală UCMR-ADA 2026-160: 3.431 de rânduri (toate ID-urile din PDF) în ~1,5 s, fără AI.
Rândurile rupte între pagini se lipesc la loc (celulele sunt centrate pe ID: ce depășește înălțimea rândului trece la vecinul de pe
cealaltă pagină); rămân 2 cazuri-limită, ambele cu muzică de bibliotecă.
Test: `server/test/extract.test.ts`.

✅ (12 dec) Coloana „Emisiune” (`program` pe rând): apare la dovezi în Potriviri și în PDF-ul cererii. Valorile UCMR-ADA se
repetă („X | X | X (Y)”) și uneori prind capete din rândul vecin; `cleanProgram` din `columns.ts` le curăță.
Pe lista 2026-160: 3.429 de rânduri cu emisiune, 213 emisiuni distincte. Rândurile citite înainte nu o au: `npm run reset` + Scanează.

**Rămas:** nimic obligatoriu.

### F2. Catalogul labelului 🟡 → prioritatea 1 (importul CSV e gata; lipsesc datele reale)

Fără catalog real, lista reală nu dă nicio potrivire, iar demo-ul arată doar date SIMULAT. Asta e cea mai importantă lipsă.

**Acum:** `data/catalog.json` are 5 piese fictive (`simulated: true`). `server/src/spotify.ts` aduce catalogul din Spotify
(Client Credentials: albumele artiștilor din `SPOTIFY_ARTIST_IDS` → piese cu ISRC, versiune și feat. separate din titlu),
dar n-a rulat niciodată.

**De făcut:**
1. **Spotify** (Design + pitch face rost de chei, Dev A rulează): `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `SPOTIFY_ARTIST_IDS`
   (Irina Rimes, INNA, The Motans, Carla's Dreams, Alexandra Stan...) în `.env`, apoi `POST /api/catalog/sync?label=Global`.
   De verificat la primul apel: albumele au câmpul `label`; piesele au `external_ids.isrc`. Dacă Spotify refuză un endpoint,
   trecem pe varianta 2.
2. ✅ **Import CSV** (făcut 12 dec, 18:00), varianta sigură:
   - fișier `data/catalog.csv` cu coloanele `isrc,title,version,artists,featured,writers,iswc,label,producerShare`
     (`artists`/`featured`/`writers` separate cu `;`, autorii cu cotă `Nume:50`);
   - `server/src/catalog.ts`: `importCatalogCsv(text): Track[]` cu papaparse; validare zod; ISRC normalizat (fără cratime, majuscule);
   - rută `POST /api/catalog/import` (corp CSV) + script `npm run catalog:import`;
   - piesele de test rămân doar în teste, nu în date;
   - făcut în plus: export `GET /api/catalog.csv`, butoane „Importă CSV” / „descarcă CSV” pe Panou, câmp `source` pe piesă,
     id stabil pentru piesele fără ISRC, erori raportate pe linie; teste în `server/test/catalog.test.ts`.
3. **Autorii** (Spotify nu îi dă): pentru lista UCMR-ADA potrivirea pe autori contează. Completăm `writers` de mână pentru
   piesele din demo, din surse publice (creditele de pe Spotify/YouTube, baza de date UCMR-ADA). Doar nume, fără CNP/IPI personal.
4. **Piesele din lista reală**: verificăm dacă „5 Chiperi”, „Hutulca”, „Doina Doina” sunt lansări Global Records
   (căutarea publică din 12 dec nu le-a confirmat creditele; MusicBrainz nu le are, deci rămân Spotify sau introducere manuală). Dacă nu sunt,
   nu le prezentăm ca fiind ale labelului: în vederea Artist (Irina Rimes) ele rămân valabile, pentru că artistul are partea lui
   indiferent de label.

Verificat 12 dec: MusicBrainz are 110 înregistrări Irina Rimes, dar doar ~8% cu ISRC, fără autori și fără piesele din lista reală;
nu l-am integrat. Testat pe lista reală: 0 potriviri false cu acest catalog (după întărirea regulii „nume care nu se potrivesc”).

Criteriu de gata: după `npm run reset` + Scanează, lista reală UCMR-ADA dă cel puțin 3 potriviri reale, iar
„Irima Rimes” ajunge la Confirmare.

### F3. Încărcarea unei liste din UI ✅ (12 dec, Darius)

Pentru demo e mai sigur decât crawler-ul live: tragi PDF-ul pe ecran și vezi rândurile apărând.

- Server: `POST /api/lists/upload` (multipart, Hono `c.req.parseBody()`): fișier + `ogc`, `country`, `rightType`, `url`, `publishedAt`.
  Salvează în `data/lists/`, adaugă în `index.json`, apoi reutilizează `addDocument` + `runMatching` din `pipeline.ts`
  (de extras într-o funcție `ingestBuffer(buf, meta)` comună cu `ingestLocalLists`).
  Format după extensie; deduplicare după hash (există deja).
- Web: zonă „Trage aici lista OGC” pe Panou; formular mic cu OGC (listă din `sources.json`), țară, tip drept, data publicării;
  la încărcare pornește polling-ul pe `/api/scan`, la fel ca butonul Scanează.
- Limită: 30 MB, doar `.pdf .xlsx .xls .csv .html`.

### F4. Crawler-ul ✅ (UCMR-ADA, UPFR, CREDIDAM; 12 dec, Darius)

**Acum:** `server/src/crawler.ts` parcurge doar domeniul de start, adâncime ≤ 2, max. 40 de pagini, 800 ms între cereri,
respectă `robots.txt` (`User-agent: *`), User-Agent propriu. Urmează linkurile al căror text conține cuvintele-cheie;
PDF/XLSX/CSV cu cuvinte-cheie devin candidați, iar Claude confirmă dacă e într-adevăr o listă de neidentificate
(`classifyDocument`). Toate cele 4 surse sunt `enabled: false`.

**De făcut:**
1. ✅ Sursa **UCMR-ADA** în `data/sources.json`, activă: pagina https://ucmr-ada.ro/membri/opere-muzicale-neidentificate/,
   linkuri `download.php?cod=...` recunoscute cu `documentLinkPattern`, formatul aflat din primii octeți, data din titlul de lună
   („Iunie 2026”), max. 3 liste noi pe scanare (`maxDocuments`), listele deja citite sunt sărite. Lista 2026-160 are acum URL-ul public real.
2. Design + pitch găsește URL-ul exact al paginii cu listele pentru UCMR-ADA, UPFR și CREDIDAM; le punem în `startUrls` și `enabled: true`
   doar pe cele publice, fără login.
3. Data publicării: din `Last-Modified` al fișierului, altfel din pagină (Claude o întoarce în `classifyDocument`), altfel lipsă
   (termenul apare atunci „lipsește data publicării”).
4. Test manual: crawl pe UCMR-ADA trebuie să găsească PDF-ul 2026-160 (același hash ca cel local → nu se dublează).

Dacă URL-urile nu se găsesc până la ora 22:00, crawler-ul rămâne în demo doar ca bifă „crawl live” oprită, iar lista vine din F3.

### F5. Normalizare ✅

`server/src/normalize.ts`: scoate numărul de la început („37 Inna Te Vas”), eticheta de versiune (Radio Edit, A Cappella,
Remix, Live...), feat. din titlu, separă artiștii (feat., ft., &, x, și, virgulă), artistul lipit de titlu (cu artiștii
cunoscuți din catalog sau „Artist - Titlu”), și pliază textul pentru comparare: litere mici, fără diacritice (ş/ș, ţ/ț),
chirilică → latină, fără punctuație.

**Rămas (opțional, 20 min):** „Magnat & Feoctist” e un singur act, nu doi artiști; lista de artiști cunoscuți din catalog
ar trebui verificată înainte de a despărți la „&”.

### F6. Potrivire în 3 straturi ✅

`server/src/match.ts` + `pipeline.ts` + `ai.ts`.

Drumul unei liste PDF, de la fișier la sertar (citirea e în F1, potrivirea mai jos):

```mermaid
flowchart TD
  A[PDF listă OGC] --> B{Are text?}
  B -- da --> C[Citire pe coordonate: pdfTable]
  B -- nu, scanat, max 20 pagini --> D[Claude citește PDF-ul]
  C --> E[Rânduri: titlu, artist, autori, ISRC, post, sumă]
  D --> E
  E --> F[Normalizare titlu și artiști]
  F --> G{ISRC pe rând?}
  G -- identic --> H[Potrivire 100%: Auto]
  G -- nu / diferit --> I[Prefiltru: piese cu un cuvânt comun]
  I --> J[Scor fuzzy: titlu, artiști, autori, versiune]
  J -- sub 0,6 --> K[Ignorat]
  J -- 0,6 până la 0,9 --> L[Claude decide]
  J -- peste 0,9 --> H
  L -- aceeași piesă --> M[La confirmare sau Auto]
  L -- alta --> N[Respins]
```

1. **ISRC**: identic → scor 1. Diferă un singur caracter și titlul seamănă ≥ 0,9 → 0,95 („probabil greșeală de tipar”).
2. **Fuzzy**: scor ponderat din
   - titlu (0,5): Jaro-Winkler pe textul pliat, penalizat cu √(lungime mică / lungime mare);
   - artiști (0,3): nume identic = 1, apropiat (JW ≥ 0,85) = 0,7 × JW, comparat indiferent de ordinea cuvintelor;
   - autori (0,15–0,3): unul dintre autorii din listă apare printre autorii sau artiștii piesei;
   - versiune (0,1).

   Reguli dure: titlu sub 0,8 → niciodată peste prag; versiune diferită → niciodată automat;
   rând fără artist și fără autor → doar titlu aproape identic (≥ 0,92), și atunci tot la confirmare.
3. **Claude**:
   - separă artistul de titlu pe rândurile lipite (`splitArtistTitle`), doar pe cele care pomenesc un titlu sau artist din catalog;
   - decide cazurile 0,6–0,9 (`adjudicate`): același → scorul crește, diferit → respins, cu motive în română.
   - max. 150 de rânduri pe scanare, loturi de 30.

Praguri: ≥ 0,9 automat · 0,6–0,9 confirmare umană · sub 0,6 ignorat.
Rezultat pe lista reală cu catalogul fictiv: 0 potriviri false (înainte de corecție: 2.113). Teste: 15 în `server/test/match.test.ts`.

**Rămas:**
- ✅ (12 dec, Darius) Prefiltru `CatalogIndex` în `match.ts`: un rând se compară doar cu piesele cu un început de cuvânt comun
  (3 litere). 69.000 de rânduri în 1,5 s cu catalogul actual; aceleași potriviri ca fără prefiltru.
- ⬜ (15 min) Rândurile duplicate (aceeași piesă, ID-uri consecutive) se grupează în UI: „5 Chiperi × 2 difuzări”.

### F7. Valoare și termen 🟡

`server/src/value.ts`.

- **Valoare**: dacă lista are sumă → sumă × cotă (exact). Altfel estimare: ore × tarif pe oră al OGC-ului (sau difuzări × tarif)
  × cotă, afișată ca interval (×0,6 – ×1,4). Tarifele sunt ipoteze în `data/assumptions.json`, editabile pe Panou, iar
  calculul apare în clar la fiecare potrivire.
- **Cotă**: producător → `producerShare`; interpret → `defaultPerformerShare` (50%); autor → suma cotelor `writers`.
- **Termen**: regula după țară + OGC + tip drept din `data/deadline-rules.json`; data = `publishedAt` + ani. `years: null`
  = dreptul nu se stinge.

**De făcut:**
- ⬜ (Design + pitch, 1 h) Tarife credibile pentru TV/cablu la UCMR-ADA (metodologiile ORDA sunt publice). Acum 3,5 EUR/oră e o ipoteză;
  pe lista reală iese ~0,18 EUR pe difuzare. Spunem asta deschis în pitch: valoarea unei singure liste e mică, valoarea vine din
  volum (zeci de liste pe an × toate OGC-urile × tot catalogul).
- ⬜ (Dev A, 20 min) Câmp `tvRate` separat de radio în ipoteze, după `Spatiu emisie`/post.
- ⬜ (Design + pitch, 30 min) Articolele de lege verificate în `deadline-rules.json` (Legea 8/1996 republicată, termenul de 3 ani
  de la notificare / publicare). Nota „de verificat” dispare doar după verificare.

### F8. Cereri de revendicare 🟡

`server/src/claims.ts`, ruta `POST /api/claims`, ecranul Cereri.

**Acum:** o cerere per potrivire și per titular. Titularul vine din tipul de drept: producător → labelul; interpret → artistul
(vederea Artist) sau artistul principal; autor → autorii. PDF-ul (pdf-lib) are: antet „MODEL – nu este formularul oficial”,
titular, tip drept, cotă, valoare, termen, piesele cu ISRC, scrisoarea de însoțire scrisă de Claude (etichetată
„Generat cu AI”, fără sume sau date inventate, max. 150 de cuvinte) și anexa cu dovezi (URL, pagină, rând, ID, scor, motive).

**De făcut:**
1. ⬜ (Dev A, 45 min) **O cerere per titular + OGC + listă**, cu toate piesele găsite (tipul `Claim` are deja `matchIds[]`).
   În `POST /api/claims`: grupează potrivirile după `(holder, ogc, sourceId)`; valoarea = suma estimărilor; termenul = cel mai apropiat.
   Scrisoarea primește toate piesele.
2. ✅ (12 dec, Darius) **Diacritice în PDF**: `@pdf-lib/fontkit` + Noto Sans (OFL) în `server/assets/fonts/`;
   scoatem funcția `ascii()`. De declarat în lista de librării.
3. ⬜ (Design + pitch găsește formularele, Dev A le copiază structura, 1,5 h) **Formularul fiecărui OGC**: câmpurile din
   formularele publice UCMR-ADA / UPFR / CREDIDAM, într-un fișier `data/forms/<ogc>.json`
   (`{ title, fields: [{ label, from }] }`); `claimPdf` desenează câmpurile după el. Rămâne marcat „MODEL” cât timp nu e
   formularul oficial.
4. ✅ (12 dec, Darius) Ecranul Cereri: o carte per cerere cu lista pieselor, suma totală, butoanele PDF / Aprob / Export CSV.
5. ✅ (12 dec, Darius) `GET /api/claims/:id/csv`: anexa ca tabel (ID OGC, titlu pe listă, piesă, ISRC, autori) pentru
   OGC-urile care cer Excel.
6. Datele titularului (adresă, CNP, IBAN) **nu** le cerem și nu le trimitem la Claude: în PDF rămân câmpuri goale de completat de mână.
7. ✅ (12 dec) **Cereri depuse deja**: pe ecranul Cereri se încarcă PDF-ul unei cereri vechi (`POST /api/prior-claims`,
   `server/src/priorClaims.ts`). Piesele se recunosc în cod, fără AI (PDF-ul are de obicei CNP/IBAN): după ISRC, altfel după
   titlu + artist/autor pe linie (titlurile lungi ajung singure), cu versiunea respectată. OGC-ul se ia din PDF sau se alege.
   Piesa e sărită la cererile noi doar la același OGC și în aceeași vedere (Label / artistul); nu intră nici în sumele de pe Panou,
   iar în Potriviri are eticheta „revendicat deja”. Din PDF păstrăm doar piesele recunoscute. `npm run reset` le șterge.
   Nu merge pe PDF-uri scanate (fără text).

### F9. Vederile Label și Artist ✅ / 🟡

- Comutatorul din bara laterală (`web/src/App.tsx`); vederea Artist trimite `?artist=` la toate rutele.
- Filtrarea pe artist compară cu `toLowerCase` → ⬜ (10 min) trecem pe `fold()`, ca „Inna” = „INNA” = „Инна”.
- **Alerta feat.**: artistul e invitat pe o piesă găsită și nu există cerere de interpret pe numele lui → bandă galbenă pe Panou
  cu link la Cereri. ✅

### F10. Ecranele (web) ✅ / 🟡

| Ecran | Ce arată | Stare | De făcut |
|---|---|---|---|
| **Panou** | valoare găsită, potriviri, de confirmat, expiră < 30 zile; bare pe OGC/țară; jurnalul scanării; ipoteze editabile | ✅ | zona de upload (F3); numărul de rânduri citite animat în timpul scanării |
| **Potriviri** | tabel cu piesa, rândul de pe listă, scor, valoare, termen, stare; detaliu cu motive și dovadă | ✅ | filtru pe OGC și stare; căutare; grupare duplicate (F6) |
| **Confirmare** | potrivirile 0,6–0,9, cu motive (cele AI în culoarea AI), butoane „Confirm” / „Nu e piesa” | ✅ | scurtături de tastatură (Y/N); „confirmă toate pentru piesa X” |
| **Cereri** | cererile pe titular, scrisoarea AI, PDF, aprobare | 🟡 | F8 |
| **Termene** | grupe: < 30 zile, < 90, mai târziu, fără termen, expirate | ✅ | — |

Toate textele în română; datele fictive au eticheta SIMULAT, textul AI eticheta „Generat cu AI”.

### F11. Demo fără internet 🟡 (`npm run warm` și `reset?demo=1` gata, 12 dec, Darius; rămân cache-ul în git și video-ul)

- Script `npm run warm`: reset → scan complet cu AI → generează cererile → toate răspunsurile Claude ajung în `data/cache/ai/`.
  Commit pe cache.
- Pe scenă: `AI_OFFLINE=1 npm run dev`. Dacă o cerere nu e în cache, pasul AI e sărit și scrie în jurnal, nu cade.
- Rezervă: `data/state.json` după o scanare bună, copiat ca `data/demo-state.json`; `POST /api/reset?demo=1` îl încarcă.
- Video de rezervă cu tot fluxul (2 min), înregistrat dimineața.

### F12. Teste ✅ / ⬜

`npm test` (node:test prin tsx), acum 16:
- normalizare: diacritice, chirilică, versiuni, feat., artist lipit;
- potrivire: A Cappella vs original, ISRC cu o cifră greșită, artist scris greșit → confirmare, alt artist → nu automat,
  Radio Edit → nu automat, rânduri reale UCMR-ADA (autori „Nume Prenume”, „Irima Rimes”, titluri doar asemănătoare);
- extragere: PDF-ul UCMR-ADA, 3.430 de rânduri, rândul „5 Chiperi”.

De adăugat odată cu funcțiile: import CSV catalog (F2), grupare cereri (F8), termen și valoare (`value.ts`: sumă din listă,
estimare, regulă lipsă, `years: null`).

### F13. Crawler live: păianjenul ✅ (12 dec)

Referința: un video în care un păianjen din linii neon citește un PDF și încadrează ce alege. La noi arată cum
aplicația citește listele OGC și unde ajung piesele găsite.

- **Când:** la fiecare scanare și la fiecare listă încărcată. Bifa „crawl live pe site-urile OGC” a fost scoasă (14 dec): „Scanează” trece mereu prin crawler; doar „mini demo” și „demo principal” (DEMO_MODE=1) rămân fără crawl.
  Fără bifă, Panoul arată jurnalul text, ca înainte.
- **Unde:** pe Panou, cât rulează scanarea: panoul păianjenului apare lat, sub butonul Scanează,
  iar jurnalul text de jos se pliază (▸ îl deschide). O scanare pe liste deja citite le redă și pe ele.
- **Așezare:** catalogul în stânga, pagina listei în centru, sertarele **Auto** și **La confirmare** în dreapta.
- **Fundal:** pagina PDF reală, randată cu pdf.js și inversată pe întunecat, mărită de 1,75 ori ca textul să se citească;
  o „cameră” urmărește păianjenul. XLSX/CSV/HTML: tabel desenat pe întunecat (24 de rânduri pe pagină), același păianjen.
- **Ritm:** trece repede peste pagini și încetinește doar pe rândurile potrivite (2–3 s pe potrivire).
  Paginile fără potriviri apar doar ca număr care crește.
- **Marcaje, ca în video:** picioarele încadrează multe cuvinte în mers (roz/cyan); potrivirile verde/galben, suma iese mărită.
  Păianjenul e cyan cât citește și galben-neon pe o potrivire.
- **Unde salvează:** două fire din rândul ales, unul spre piesa din catalog (cu ce s-a potrivit: ISRC, titlu, artist),
  altul spre sertarul Auto sau La confirmare, unde cade o etichetă cu titlul, artistul și suma.
- **Mai multe liste:** una după alta, cu tranziție; sus o filă per listă (citită / în curs / urmează).
- **Bara de jos:** contor („UCMR-ADA 2026-160 · 3.431 rânduri · 5 potriviri”), punctul LIVE, „Sari la rezultate”.
- **La final:** pagina se estompează, rămân sertarele pline (click → Potriviri / Confirmare) și „Reia animația”.

Cum merge: serverul citește lista în câteva secunde, așa că animația e o reluare din date reale, nu e sincronă cu extragerea.
`ScanStatus.sourceIds` spune ce liste a citit scanarea; `GET /api/sources/:id/replay` dă paginile, rândurile cu poziția lor pe
pagină (`pdfTable` păstrează chenarul fiecărui rând) și potrivirile; `GET /api/sources/:id/file` dă fișierul. Listele de pe crawl
se păstrează în `data/downloads/` ca să poată fi redate. Nimic nou nu pleacă la Claude.

### F14. Conturi și baza de date ✅ (14 dec)

Pasul spre produs: fiecare label are contul și datele lui, în loc de o stare comună pentru toți.

- **Baza de date:** SQLite prin `node:sqlite` (inclus în Node, fără dependențe), `server/src/db.ts`. Fișierul `data/app.db`
  (`DB_FILE` îl schimbă; testele folosesc `:memory:`). Migrațiile sunt numerotate cu `PRAGMA user_version`.
  Tabele: `users`, `organizations`, `memberships`, `sessions`, `tokens`, `invites`, `org_settings`, `org_state`, `audit_log`.
- **Datele organizației:** catalogul, listele, rândurile, potrivirile și cererile sunt deocamdată un document JSON în `org_state`
  (același `State` ca înainte, păstrat în memorie și salvat la `saveState`). Ipotezele de calcul și profilurile titularilor sunt în
  `org_settings`. Listele încărcate din UI merg în `data/uploads/<org>/`, nu în listele comune. Înlocuiește sesiunile pentru juriu
  (cookie-ul `saveity_session`, `data/sessions/`).
- **Conturi** (`server/src/auth/`): înregistrare (contul + organizația, cu rolul de proprietar), logare, delogare, confirmarea
  emailului, retrimiterea linkului, parolă uitată / resetare (închide toate sesiunile), schimbarea parolei (închide celelalte
  sesiuni), schimbarea emailului (confirmată din noua adresă, vechea adresă e anunțată), numele, sesiunile deschise (închise una
  câte una sau toate), exportul datelor contului (JSON), ștergerea contului.
- **Organizații:** mai multe per cont, comutator în meniul contului; redenumire, invitații pe email (7 zile; fără cont, contul se
  face din link), retrimitere / anulare, schimbarea rolului, scoaterea unui membru, plecarea din organizație, transferul
  proprietății, ștergerea organizației (numele exact + parola), jurnalul de activitate.
- **Roluri:** proprietar > administrator > membru > artist. Administratorul nu dă și nu ia rolul de administrator. Artistul are
  numele de artist fixat la invitație: serverul îi arată doar piesele, potrivirile și cererile lui, oricare ar fi `?artist=`.
  Scanarea, încărcarea, importul catalogului și ipotezele cer membru; resetarea cere administrator.
- **Securitate:** parole cu scrypt (min. 10 caractere); în baza de date doar hash-urile tokenurilor (sesiune, email, invitație);
  cookie `rr_session` httpOnly, SameSite=Lax, Secure pe https, 30 de zile, prelungit la folosire; cererile care schimbă ceva
  trebuie să vină din aceeași origine (`Origin`); limite de încercări la logare, înregistrare, parolă uitată, linkuri;
  „parolă uitată” răspunde la fel pentru orice adresă.
- **Emailuri:** `server/src/auth/mailer.ts` le scrie în `data/outbox/` și în consolă; linkurile pornesc de la `APP_URL`.
- **Web:** ecranele `/autentificare`, `/inregistrare`, `/parola-uitata`, `/resetare-parola`, `/confirmare-email`, `/invitatie`,
  `/cont`, `/organizatie`; meniul contului în antet; banda „Confirmă adresa”; artistul nu mai are comutatorul Label / Artist,
  iar butoanele pe care rolul nu le permite nu apar.

Teste: 13 în `server/test/auth.test.ts` (prin `app.request`, pe baza de date în memorie).

**Rămas:**
- ⬜ Furnizor real de email (SMTP / Postmark) în `deliver` din `mailer.ts`.
- ⬜ Datele organizației în tabele (potriviri, cereri, rânduri), nu ca un document JSON: acum fiecare salvare rescrie tot documentul.
- ⬜ Limitele de încercări sunt în memorie: la mai multe procese trebuie mutate în baza de date sau Redis.
- ⬜ Opțional: autentificare în doi pași (TOTP), logare cu Google.

---

### F15. Lucrări în fundal și crawl zilnic ✅ (14 dec)

Înainte, scanarea, lista încărcată și crawl-ul rulau în procesul web: o listă PDF de 25 MB îl ținea ocupat ~15 s,
timp în care nu răspundea nimănui.

- **Coada** (`server/src/jobs.ts`, tabelul `jobs` din SQLite, în locul pg-boss, care cere Postgres): lucrări `scan`,
  `upload`, `crawl`; împrumut (lease) de 5 minute reînnoit la fiecare secundă; lucrările unui worker oprit brusc revin în
  coadă după un minut, de cel mult `max_attempts` ori, apoi devin `failed`; cheie unică pentru lucrările zilnice;
  o singură lucrare în curs pe organizație, organizațiile diferite în paralel pe mai mulți workeri.
- **Worker-ul** (`server/src/worker.ts`, `npm run worker`, pornit și de `npm run dev`): ia lucrările una câte una, scrie
  jurnalul scanării în coadă la fiecare linie (Panoul îl citește din `GET /api/scan`), iar la SIGTERM pune lucrarea
  înapoi în coadă.
- **Web-ul**: `POST /api/scan` și `POST /api/lists/upload` doar pun în coadă (fișierul încărcat așteaptă în
  `data/uploads/<org>/incoming/`); a doua scanare și resetarea primesc 409 cât una e activă. Panoul arată „În coadă…” și
  urmărește și scanările pornite din alt tab sau de crawl-ul zilnic.
- **Crawl zilnic**: după `CRAWL_HOUR` (implicit 4), o dată pe zi. Listele se descarcă o singură dată pentru toate
  organizațiile (tabelul `public_lists`, fișierele în `data/downloads/`); apoi fiecare organizație cu catalog primește o
  scanare care citește listele noi cu catalogul ei. „Scanează” (fără mini demo) citește și listele publice descărcate deja.
- **Două procese, aceleași date**: `org_state.version` crește la fiecare salvare; web-ul își recitește copia la începutul
  cererii dacă worker-ul a salvat; `saveState` îmbină în loc să suprascrie (`mergeStates`): worker-ul deține listele și
  rândurile, web-ul catalogul, cererile și deciziile pe potriviri. O potrivire confirmată în timpul scanării nu se pierde.
- **Păianjenul**: tabelele PDF citite se păstrează pe disc (`data/cache/tables/`); worker-ul le pregătește după scanare,
  web-ul doar le citește.
- **Modul demo** (`DEMO_MODE=1`, `server/src/config.ts`): doar atunci apar pe Panou „mini demo”, „demo principal” și
  „Resetează la demo”, iar „Scanează” citește și listele locale din `data/lists` (inclusiv SIMULAT). Implicit (conturile
  reale), „Scanează” citește doar listele publice de pe crawl și cele încărcate de organizație.
- **Jurnalul worker-ului** scrie numele organizației și rezultatul: `[worker] gata scan#3 (Label Demo): 2 liste citite, 11 potriviri noi (2 de confirmat)`.

Verificat: în timpul scanării mini (o listă de 25 MB, ~15 s de citire în worker), `GET /api/auth/me` a răspuns în ~1 ms.
Teste: 7 în `server/test/jobs.test.ts`.

**Rămas:**
- ⬜ Crawl-ul zilnic rulat o dată pe site-urile reale cu worker-ul (testat doar codul, nu descărcarea live).
- ⬜ Citirea unei liste o face fiecare organizație separat (CPU repetat); se poate păstra extragerea pe hash.
- ⬜ În producție, worker-ul ca serviciu separat (systemd / container), cu repornire automată.

---

## 4. Program până la predare

Ore reale, 12–13 dec. Regula: **după 03:00 nu mai intră funcții noi.**

| Interval | Dev A (server) | Dev B (web) | Design + pitch |
|---|---|---|---|
| **16:45–19:00** | F2 import CSV catalog + rută; rulare Spotify sync | F3 zona de upload pe Panou (cu ruta mock) | chei Spotify, ID-uri artiști Global Records; verifică piesele Irina Rimes din lista reală; autorii lor |
| **19:00–21:00** | F3 `POST /lists/upload` + `ingestBuffer`; F6 prefiltru pe cuvinte | F9 `fold` în filtrul pe artist; Potriviri: filtre + grupare duplicate | URL-urile paginilor cu liste (UCMR-ADA, UPFR, CREDIDAM); formularele OGC |
| **21:00–23:00** | F8 cereri grupate + font cu diacritice + CSV anexă | F8 ecranul Cereri | tarife TV/cablu (F7), articolele de lege (F7); schița slide-urilor |
| **23:00–01:00** | F4 sursa UCMR-ADA + crawl test; F8 formulare din `data/forms/` | Confirmare: tastatură, „confirmă toate”; finisare vizuală | scriptul demo (secțiunea 5), cifrele pentru pitch |
| **01:00–03:00** | F11 `npm run warm`, cache, `demo-state.json`; teste noi | test complet al fluxului în browser, bug-uri | slide-uri |
| **03:00–07:00** | somn | somn | somn |
| **07:00–09:00** | doar bug-uri; repetiție cu AI_OFFLINE=1 | doar bug-uri | video de rezervă; repetiții pitch |
| **09:00–09:30** | commit final pe `main`, tag `v1-demo` | | predare (link repo + video + slide-uri) |
| **09:30–10:00** | rezervă | | |

Dacă rămânem în urmă, tăiem în ordinea asta: F4 crawler live → formularele OGC (rămâne modelul generic) → CSV anexă →
filtrele din Potriviri. Nu tăiem: catalogul real (F2), upload (F3), cererile grupate cu diacritice (F8), demo offline (F11).

---

## 5. Scriptul demo (3 minute)

1. **Problema** (30 s): „UCMR-ADA a publicat lista 2026-160: 181 de pagini, 3.430 de difuzări fără titular. Cine o citește?”
   Arătăm PDF-ul real.
2. **Scanarea** (40 s): vederea Label, tragem PDF-ul pe Panou (sau „Scanează”). Jurnalul arată: 3.430 de rânduri citite,
   N potriviri, M de confirmat. Apare valoarea și zilele rămase.
3. **Capcanele** (40 s): Potriviri → „Soapta” fără diacritice, „37 Inna Te Vas A Cappella” legată de versiunea A Cappella, nu de
   original, ISRC cu o cifră greșită. Confirmare → „Irima Rimes Damian Draghici”: motivele, inclusiv cele de la Claude; un click pe Confirm.
4. **Cererea** (40 s): Cereri → Generează → PDF-ul cu piesele, ID-urile din listă, scrisoarea marcată „Generat cu AI” și anexa cu dovezi.
5. **Artistul** (20 s): comutăm pe Irina Rimes → doar piesele ei; alerta „ești invitată pe X, nimeni nu revendică partea de interpret”.
6. **Încheiere** (10 s): „Labelul depune din contul lui. Noi îi spunem unde sunt banii și cât timp mai are.”

Plan B: `AI_OFFLINE=1` + `demo-state.json`; plan C: video.

---

## 6. Riscuri

| Risc | Probabilitate | Ce facem |
|---|---|---|
| Spotify nu dă ISRC / label pentru aplicații noi | medie | import CSV (F2.2) |
| Piesele din lista reală nu sunt Global Records | medie | demo pe vederea Artist (Irina Rimes) + liste SIMULAT pentru label, spus deschis |
| Site-urile OGC nu au listele publice / au login | mare | upload manual (F3); crawler-ul doar menționat |
| Claude Code lent sau limită de utilizare atinsă în demo | mică | cache + `AI_OFFLINE=1` |
| Sumele estimate par mici | mare | le spunem deschis; argumentul e volumul și termenul care expiră |
| Termenele legale greșite | medie | „de verificat” vizibil până la verificare; nu promitem termene în pitch |

---

## 7. În afara scope-ului (slide „next steps”)

- ✂️ depunere automată la OGC (labelul depune din contul lui);
- ✂️ API MLC live, liste din spatele login-urilor (doar cu mandatul labelului);
- ✂️ monitorizare UGC (TikTok, YouTube);
- ✂️ alerte pe email când apare o listă nouă sau un termen se apropie;
- ✂️ conturi și mai mulți utilizatori (acum: o singură stare locală);
- ✂️ în producție, AI prin cheie API (acum: Claude Code pe abonament, potrivit pentru prototip local).

---

## 8. Reguli

- Cod scris doar în timpul evenimentului. Declarăm tool-urile AI și librăriile (secțiunea 9).
- Doar date publice sau fictive. Datele fictive sunt marcate `SIMULAT`.
- Textul generat de AI e etichetat „Generat cu AI”.
- La Claude nu trimitem CNP, IBAN sau alte date personale: doar titluri, artiști, autori, posturi.
- Nu ocolim login-uri, respectăm robots.txt, pauză între cereri.
- Commit direct pe `main`, mesaje în română.

## 9. Declarație tool-uri și librării

- AI: Claude Code (asistență la scrierea codului și, prin `claude -p` pe abonament, toate apelurile AI din aplicație), model `claude-opus-5-5`
  (extragere PDF scanat, separare artist/titlu, decizie pe potriviri, clasificarea documentelor găsite, scrisoarea de însoțire).
- Server: Node, TypeScript, Hono, cheerio, exceljs, papaparse, pdf-lib, @pdf-lib/fontkit, pdfjs-dist, zod.
- Web: React, Vite, Tailwind CSS, react-router, pdfjs-dist (pagina listei de sub păianjen, F13).
- Font: Noto Sans Regular și Bold (The Noto Project Authors, SIL Open Font License 1.1), în `server/assets/fonts/`
  cu licența alături (`OFL.txt`); folosit pentru diacriticele din PDF-ul cererii.
- Teste și unelte: tsx, node:test, concurrently.
- Date: listele publice UCMR-ADA (https://ucmr-ada.ro/membri/opere-muzicale-neidentificate/), UPFR (https://upfr.ro/lista-fonogramelor-si-videogramelor-in-curs-de-identificare/) și CREDIDAM (https://credidam.ro/wp/artisti-interpreti/piese-neidentificate/); textul Legii 8/1996 de pe legislatie.just.ro; restul datelor sunt marcate SIMULAT.

---

## 10. Checklist

Toți pașii din plan, într-un singur loc. **Când termini un pas, îl bifezi aici (`[x]`, cu data și cine l-a făcut)** și
actualizezi starea din secțiunea funcției (⬜ → ✅). Un pas nou intră aici în momentul în care îl adaugi în plan. Pașii au litere în fiecare secțiune, ca să-i putem
numi scurt: „F2.B” = al doilea pas din F2. Un pas nou se adaugă la final, cu litera următoare, ca literele vechi să nu se schimbe.

### F1. Citirea listelor
- [x] **A.** HTML, Excel, CSV, PDF cu text (pe coordonate), PDF scanat prin Claude
- [x] **B.** Rândurile rupte între pagini lipite la loc (lista 2026-160: 3.431 de rânduri)
- [x] **C.** Coloana „Emisiune” ca dovadă suplimentară, curățată de repetiții (12 dec)

### F2. Catalogul labelului
- [x] **A.** Import CSV: `POST /api/catalog/import`, `npm run catalog:import`, butoanele de pe Panou (12 dec)
- [ ] **B.** Cheile Spotify în `.env` și `POST /api/catalog/sync` rulat o dată
- [ ] **C.** Piesele Global Records reale în `data/catalog.csv`, cu ISRC
- [ ] **D.** Autorii (`writers`) completați pentru piesele din demo
- [x] **E.** Verificat dacă „5 Chiperi”, „Hutulca”, „Doina Doina” sunt lansări Global Records: **nu**. „5 Chiperi” e Versus Artist (2025, Deezer; și lista UCMR-ADA scrie „Versus Artist”); celelalte două nu sunt pe Deezer (12 dec)
- [ ] **F.** Criteriu de gata: „5 Chiperi” se potrivește automat, „Irima Rimes” ajunge la Confirmare

### F3. Încărcarea unei liste din UI
- [x] **A.** `POST /api/lists/upload` + `ingestBuffer` comun cu `ingestLocalLists` (12 dec, Darius)
- [x] **B.** Zona „Trage aici lista OGC” pe Panou, cu formularul mic (OGC, țară, tip drept, data publicării, URL) (12 dec, Darius)

### F4. Crawler-ul
- [x] **A.** Sursa UCMR-ADA activă (`download.php?cod=`, luna publicării, cele mai noi 3 liste)
- [x] **B.** Descărcările mari UCMR-ADA: 3 încercări, 180 s fiecare, verificare Content-Length (serverul nu acceptă `Range`; 2026-271 = 33 MB în ~1 min) (12 dec, Darius)
- [x] **C.** UPFR: https://upfr.ro/lista-fonogramelor-si-videogramelor-in-curs-de-identificare/ (.xlsx direct, data din rândul tabelului, doar fonograme; 28.672 de rânduri pe Q2 2026) (12 dec, Darius)
- [x] **D.** CREDIDAM: https://credidam.ro/wp/artisti-interpreti/piese-neidentificate/ (.xlsx radio + TV, antete lipite „TitluPiesa”; 2.523 de rânduri pe radio iun. 2026) (12 dec, Darius)
- [x] **E.** Data publicării din `Last-Modified`, ca ultimă rezervă după luna de pe pagină și AI (UCMR-ADA nu trimite antetul; ajută la fișierele statice) (12 dec, Darius)
- [x] **F.** Test manual: crawl-ul găsește 2026-160 fără să o dubleze („1402 liste pe site, 1 deja citite”, scanarea live din 12 dec) (12 dec, Darius)

### F5. Normalizare
- [x] **A.** Număr de la început, versiune, feat., artist lipit, pliere (diacritice, chirilică)
- [x] **B.** „Magnat & Feoctist” tratat ca un singur act (commit f0305af)

### F6. Potrivire
- [x] **A.** Cele 3 straturi (ISRC, fuzzy, Claude) și pragurile
- [x] **B.** Prefiltrul `CatalogIndex` (12 dec, Darius)
- [x] **C.** Rândurile duplicate grupate în UI („5 Chiperi × 2 difuzări”): aceeași piesă pe aceeași listă, comutator în Potriviri (12 dec, Darius)

### F7. Valoare și termen
- [x] **A.** Valoare din listă sau estimare din ipoteze; termen din `deadline-rules.json`
- [ ] **B.** Tarife credibile TV/cablu (acum = radio, marcate IPOTEZĂ în `assumptions.json`, editabile pe Panou); de căutat în metodologiile ORDA
- [x] **C.** `perHourTv` / `perPlayTv` separate de radio; rândurile TV/cablu recunoscute după post, emisiune sau fișier (12 dec, Darius)
- [x] **D.** Legea 8/1996, art. 159 alin. (3): revendicare în 3 ani de la notificare; alin. (4): notificarea pe site în 3 luni de la închiderea exercițiului (legislatie.just.ro, forma consolidată) (12 dec, Darius)

### F8. Cereri de revendicare
- [x] **A.** O cerere per titular + OGC + listă, cu toate piesele (`groupClaims`, sumă, termenul cel mai apropiat) (12 dec, Darius)
- [x] **B.** Diacritice în PDF (`@pdf-lib/fontkit` + Noto Sans, `server/assets/fonts/`) (12 dec, Darius)
- [~] **C.** Formularul fiecărui OGC: `data/forms/<OGC>.json` pentru UCMR-ADA (anexele cerute pe site), UPFR, CREDIDAM; rămân MODEL până avem formularele oficiale (12 dec, Darius)
- [x] **D.** UCMR-ADA pe documentele oficiale: fișa de pregătire (1), Declarația operei pe formularul oficial 2025 precompletat la coordonate (2, `server/src/ucmrDeclaratie.ts`, portat din `completeaza_declaratie_opera.py`), verso-ul cu extrasul din partitură intercalat după fiecare declarație (3), fișa suportului audio (4); înlocuiesc `ucmr-ada-cerere-identificare.html` (13 dec)
- [x] **E.** UPFR și CREDIDAM pe dosarele din „proceduri revendicare”: UPFR pe literele pct. 3.2.9 (checklist, a date bancare doar cu bifa `confirmare_bancara_noua`, b date factură, c declarație, d declarație comună doar la coproducții, e cerere de repartiție, fără IBAN); CREDIDAM pe punctele Procedurii (checklist cu participanții, 2 declarație, 3a solicitare și 3b atestare producător, din profilul labelului, 5 opis cu CD-ul); înlocuiesc cele 3 template-uri vechi (13 dec)
- [x] **D.** Ecranul Cereri: o carte per cerere cu lista pieselor (× rânduri), sursa, PDF / CSV / Aprob; totalul pe pagină (12 dec, Darius)
- [x] **E.** `GET /api/claims/:id/csv`: anexa ca tabel, un rând per rând de pe listă, BOM pentru Excel (12 dec, Darius)
- [x] **F.** Cereri depuse deja: PDF vechi încărcat, piesele din el sărite la cererile noi (12 dec)
- [x] **G.** Cererile din template-uri HTML (`data/templates/`, câmpurile în `campuri.json`): UCMR-ADA cerere de identificare, UPFR cerere de repartiție + declarație pe proprie răspundere, CREDIDAM declarație de verificare. `server/src/requests.ts` completează din cerere, listă, catalog și profilul titularului (`data/profile.json`, fără CNP/IBAN); Chromium tipărește PDF-ul. Câmpurile goale rămân linii de completat de mână (13 dec)

### F9. Vederile Label și Artist
- [x] **A.** Comutatorul și `?artist=` pe toate rutele
- [x] **B.** Alerta feat.
- [x] **C.** Filtrul pe artist cu `fold()` în loc de `toLowerCase`, artiștii unici în comutator (12 dec, Darius)

### F10. Ecranele
- [x] **A.** Panou: liste și rânduri citite, numărate animat în timpul scanării; jurnalul derulează singur (12 dec, Darius)
- [x] **B.** Potriviri: filtru pe OGC, căutare (titlu, artist, autor, ISRC, emisiune; fără diacritice) (12 dec, Darius)
- [x] **C.** Confirmare: scurtături Y/N, ↑/↓ (J/K), cartea selectată evidențiată (12 dec, Darius)
- [x] **D.** Confirmare: „confirmă / respinge toate pentru piesa X” (buton și Shift+Y / Shift+N), `POST /api/matches/bulk` (12 dec, Darius)

### F11. Demo fără internet
- [x] **A.** Scriptul `npm run warm` (scanare → AI → cereri → `data/demo-state.json`; nu atinge `state.json`) (12 dec, Darius)
- [ ] **B.** Cache-ul AI pus în git (după `npm run warm` rulat cu AI pornit)
- [x] **C.** `data/demo-state.json` și `POST /api/reset?demo=1`, buton „Resetează la demo” pe Panou (12 dec, Darius)
- [ ] **D.** Video de rezervă cu tot fluxul (2 min)
- [x] **E.** Mini demo: bifa „mini demo” pe Panou și `npm run warm -- --mini` scanează doar listele marcate `demo` în `data/lists/index.json` (cele cu potriviri în catalog; `npm run lists:demo` le marchează): 5 din 10 liste, 14 s în loc de 34 s, aceleași potriviri (12 dec)

### F12. Teste
- [x] **A.** Normalizare, potrivire, extragere, import catalog, cereri depuse deja
- [x] **B.** Gruparea cererilor (F8) (12 dec, Darius)
- [x] **C.** `value.ts`: sumă din listă, estimare, cote, regulă lipsă, `years: null`, termen trecut; anexa CSV (12 dec, Darius)

### F13. Crawler live: păianjenul
- [x] **A.** Server: chenarul rândurilor în `pdfTable`, fișierul listei păstrat (`data/downloads/` pentru crawl), `ScanStatus.sourceIds`, `GET /api/sources/:id/replay` și `/file` (12 dec)
- [x] **B.** Web: componenta păianjenului (pagina PDF cu pdf.js, tabel desenat pentru XLSX/CSV/HTML, marcaje, cele două fire, catalog, sertare) (12 dec)
- [x] **C.** Panou: înlocuiește jurnalul cât rulează scanarea / încărcarea; file per listă, contor + LIVE, „Sari la rezultate”, „Reia animația” (12 dec)
- [x] **D.** Teste: chenarul rândurilor din PDF-ul UCMR-ADA, replay-ul unei liste (12 dec)
- [x] **E.** Pânza-logo interactivă (`LogoWeave` în `Crawler.tsx`): cât se citesc listele, cursorul mișcat repede rupe firele logoului (încet doar le împinge), păianjenul vânează și „mușcă” cursorul, iar când mouse-ul iese repară bucățile rupte. Cursorul are bară de viață (100; o mușcătură ia 18–28, se reface încet); la 0 moare și revine la click sau după 3 s, apoi e ferit 1,5 s. Redarea potrivirilor pornește după un leagăn cu logoul întreg și fără mouse în chenar (14 dec)
- [x] **F.** Pânze de păianjen în fundal (`components/WebBackdrop.tsx`, în `Background.tsx`, peste „Aurora”, sub stratul coloanei de conținut): câte una în colțurile ecranului (doar sus sub 900 px). Cursorul repede le rupe, încet le întinde; un fir rupt se țese singur la loc după 5 s (`HEAL_AFTER`), în neon roz–verde ca logoul, cu o scânteie albă în vârf (desenat peste stratul care întunecă conținutul). Fără mișcare animația se oprește; cu „reduce mișcarea” pânzele stau pe loc (14 dec)
- [x] **G.** Pânze mici prin conținut (`components/ContentWebs.tsx`, strat peste conținut, fără clicuri): în colțurile de sus ale cardurilor și panourilor (.card, bg-panel, rounded-xl/2xl), un fir între două cuvinte dintr-un titlu, un fir între rândurile unui paragraf; câte o pânză pe card, într-un colț (sus mai des; dreapta-jos niciodată, acolo e conținutul); în fundal, pe ecrane late, și câte o jumătate de pânză pe marginile din stânga și dreapta. Se rup și se refac singure după 5 s, ca cele din fundal; crawler-ul nu primește (14 dec) Cardurile cu `data-no-web` (Jurnal scanare) nu primesc pânză.
- [x] **H.** Și păianjenul din pânza-logo are viață (120): click pe el îl lovește (9–15, dublu imediat după ce a sărit, arătat doar în galben, fără text); la 0 cade K.O. 4 s, timp în care pânza se poate rupe fără să vâneze, apoi se ridică cu viața plină și repară. Bara lui de viață stă deasupra lui (14 dec)
- [x] **I.** Scris „spooky”: titlurile (h1–h3) în Audiowide (din 17 dec; înainte Mystery Quest), cu strălucire neon verde-roz; restul textului rămâne Figtree, cu o strălucire verde abia vizibilă pe tema întunecată (14 dec). Logoul din antet și de pe paginile de cont strălucește verde (`.logo-glow`), mai tare la hover (15 dec)
- [x] **J.** Mers „mecanic” al păianjenului (și la procesarea fișierelor, și la pânza-logo): picioarele pășesc pe rând, câte o pereche în diagonală (`GAIT`, 55 ms pe pereche), pas sec de 70 ms cu ridicare joasă; la aterizare piciorul prinde rândul cu o clemă [ ]. Articulații pătrate (14 dec)
- [x] **K.** „Surse scanate” pe Panou ca fir de mătase (`components/SilkSources.tsx`, în locul liniei de metrou): fir vertical cu un păianjen mic care urcă și coboară, câte un cocon care se leagănă pentru fiecare organism, bara de sumă e un fir verde cu o picătură de rouă la capăt. Ambele teme; cu „reduce mișcarea” stă pe loc (15 dec)
- [x] **L.** Bannerul „Se încarcă listele OGC” peste mini-joc (`LoadBanner` în `Crawler.tsx`): inel care se rotește, bară care alunecă, liste și rânduri citite, de cât timp rulează, pasul curent. Logoul a coborât puțin sub banner (17 dec). Bannerul arată și procentul: serverul îl calculează pe etape (`scan.percent` în `pipeline.ts`: liste locale 1, crawl 3, liste publice 3, potrivire 1, împărțite pe liste/loturi), doar crește, 100 la final; bara se umple verde-roz. Bara de scanare de deasupra crawler-ului (`ScanBar` pe Panou) a fost scoasă: o dubla pe cea din banner. Deasupra logoului nu mai e niciun text de indicații: jocul se descoperă singur (17 dec)

### F14. Conturi și baza de date
- [x] **A.** SQLite (`node:sqlite`), migrații, datele fiecărei organizații în `org_state` / `org_settings`; listele încărcate în `data/uploads/<org>/` (14 dec)
- [x] **B.** Înregistrare, logare, delogare, sesiuni (cookie httpOnly), confirmarea emailului, parolă uitată / resetare (14 dec)
- [x] **C.** Contul meu: nume, email, parolă, sesiuni deschise, exportul datelor, ștergerea contului (14 dec)
- [x] **D.** Organizații: invitații, roluri (proprietar, administrator, membru, artist), transfer, plecare, ștergere, jurnal (14 dec)
- [x] **E.** Rolul artist limitat pe server la piesele lui; acțiunile pe date cer rolul potrivit; protecție CSRF și limite de încercări (14 dec)
- [x] **F.** Ecranele web pentru toate cele de mai sus și 13 teste (`server/test/auth.test.ts`) (14 dec)
- [ ] **G.** Furnizor real de email
- [ ] **H.** Potrivirile, cererile și rândurile în tabele proprii, nu în documentul JSON
- [ ] **I.** Limitele de încercări în baza de date (pentru mai multe procese)

### F15. Lucrări în fundal și crawl zilnic
- [x] **A.** Coada în SQLite (`jobs.ts`): lease, reluare după un worker oprit, cheie unică, o lucrare pe organizație (14 dec)
- [x] **B.** Worker-ul separat (`npm run worker`, și în `npm run dev`), jurnalul scanării scris în coadă la fiecare linie (14 dec)
- [x] **C.** `POST /scan` și `POST /lists/upload` pun în coadă; Panoul arată „În coadă…” și urmărește scanările din alt tab (14 dec)
- [x] **D.** Crawl zilnic: listele descărcate o dată pentru toți (`public_lists`), apoi o scanare pe organizație (14 dec)
- [x] **E.** Salvările web + worker se îmbină (`org_state.version`, `mergeStates`); tabelele păianjenului pe disc (14 dec)
- [x] **H.** Modul demo (`DEMO_MODE=1`): fără el, „Scanează” nu mai citește listele locale de demo, iar uneltele de demo nu apar (14 dec)
- [x] **I.** Jurnalul worker-ului cu numele organizației și rezumatul (liste citite, potriviri noi) (14 dec)
- [ ] **F.** Crawl-ul zilnic rulat live pe site-urile OGC cu worker-ul
- [ ] **G.** Worker-ul ca serviciu separat în producție, cu repornire automată

### Predare
- [x] **A.** Declarația de librării actualizată (`@pdf-lib/fontkit`, fontul) (12 dec, Darius)
- [ ] **B.** Slide-urile
- [ ] **C.** Scriptul demo repetat de 2–3 ori cu `AI_OFFLINE=1`
- [ ] **D.** Commit final pe `main`, tag `v1-demo`
- [ ] **E.** Predarea: link repo + video + slide-uri
