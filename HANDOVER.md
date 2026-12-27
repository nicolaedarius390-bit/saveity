# Royalty Radar / Saveity: predare (actualizat 27 dec 2026)

Termen livrabil: **13 dec, ora 10:00**. După **ora 03:00 nu mai adăugăm funcții**. Planul complet e în `PLAN.md`.

## Unde am rămas (22 dec)

- **Baza de date nu mai crește la nesfârșit**: `db.ts` limitează jurnalul WAL (`journal_size_limit` 64 MB), trece fișierul pe
  `auto_vacuum=INCREMENTAL` (un VACUUM o singură dată, la prima pornire) și `compactDb()` rulează din oră în oră (din `index.ts`,
  împreună cu `purgeExpired`). Local, `app.db` a scăzut de la 1,6 GB la 0,6 MB, cu datele intacte.
- **Diacriticele în titluri**: Audiowide nu are ș/ț. Literele astea vin din `web/public/fonts/saveity-accente.woff2`
  („Saveity Accente”, derivat din Audiowide, redenumit din cauza Reserved Font Name din OFL; `unicode-range: U+0218-021B`),
  pus în `--font-display` imediat după Audiowide. Mențiunea e în pagina legală.
- **Lănțișorul de temă**: mai puțin elastic (arcuri amortizate, recul și leagăn mici), mânerul atârnă mai sus (nu mai cade peste
  „Resetează”), zona de apucat e 48×52 px, stă deschis 4,5 s; butonul cu becul are 48 px.
- **Video promo** (pentru artiști și labeluri, fără nume de firme): pe Desktop, `Saveity-promo-sunet.mp4` (62 s, cu muzică și
  efecte generate din cod), `Saveity-promo.mp4` (fără sunet) și `Saveity-promo-coloana-sonora.wav`. E filmat din aplicație, pe o
  copie de test cu date demo și nume de artiști inventate. Scripturile (înregistrare prin Chrome/CDP, păianjenul, sinteza audio)
  sunt în `tools/promo-video/`; pașii de refacere, în `tools/promo-video/README.md`.
- **De reparat în aplicație**: la o scanare foarte rapidă, animația cu țesutul siglei din crawler se poate opri la jumătate
  (redarea pornește înainte să se termine intro-ul; vezi `introDone` / `onIntroDone` în `Crawler.tsx`).
- **Emailurile prin Gmail** (20 dec): codul e gata; `.env` local are `SMTP_HOST=smtp.gmail.com` și `SMTP_USER=saveity.app@gmail.com`.
  Lipsește `SMTP_PASS` (parola de aplicație Gmail: verificarea în doi pași, apoi myaccount.google.com/apppasswords).
  După ce o pui: `npm run mail:test` (fără adresă trimite către contul aplicației), apoi repornește `npm run dev`.
- Poza de profil a contului Gmail: `saveity-avatar.jpg` pe Desktop („S” roz → verde pe fundal închis).
- Partea juridică: textele sunt de lucru, de completat la înființarea firmei (vezi „Juridic” și `docs/JURIDIC.md`).

## Pornire

1. `git pull`, apoi `npm install`.
2. `copy .env.example .env` (Windows) sau `cp .env.example .env`. Nu trebuie cheie API: AI-ul rulează prin Claude Code (`claude -p`)
   pe contul logat. Pentru demo fără internet: `AI_OFFLINE=1` (citește doar din `data/cache/ai/`).
3. `npm run reset`, apoi `npm run dev`. Terminalul rămâne deschis.
4. Deschide http://localhost:5173 și apasă „Scanează”.
5. De pe telefon, în același Wi-Fi: `http://<IP-ul laptopului>:5173` (îl arată `npm run dev` la „Network:”). Parolă uitată, fără
   emailuri reale: „Ai uitat parola?” scrie linkul în `data/outbox/` și în terminal; pe telefon pui IP-ul în loc de `localhost`.

Teste: `npm test` (**113 din 114 trec**, 20 dec). Singurul care pică, „UPFR: coproducția”, ține de `data/profile.json` local:
„Global Records” are `confirmare_bancara_noua: true`, așa că în dosar intră și `upfr-a-actualizare-date.html`. Nu e o eroare în cod;
ori scoți bifa din profil, ori ajustezi testul. Tipuri: `npm run typecheck`. Alte comenzi: `npm run warm` (pregătește starea de demo),
`npm run lists:demo`, `npm run catalog:import`.

## Git

Folderul de lucru (`saveity-main\saveity-main`, unde rulează `npm run dev`) e chiar depozitul git, legat de
github.com/nicolaedarius390-bit/saveity, ramura `main`: commit și push se fac de aici. Datele locale (`data/app.db`, `profile.json`,
`.env`, `demo-state.json`, cache-ul AI nou) nu se urcă.

## Ce merge

- **Catalog real**: 1.160 de piese Global Records sincronizate din Deezer (toate cu ISRC; doar una are autori).
  Din UI: Panou → catalog → sincronizare Deezer (`POST /api/catalog/sync`). Import CSV în continuare posibil.
- **Crawler pe 3 surse reale**, în ordinea: UPFR (1 listă) → CREDIDAM (2) → UCMR-ADA (3). Citește doar paginile de start ale
  fiecărei surse, ia data de pe rând sau din `Last-Modified`, descarcă cu reîncercări. Dacă o sursă dă timeout, restul listelor ei
  se sar și scanarea merge mai departe. Bifa „mini” scanează doar listele cu piese din catalog (demo rapid).
- **Ultima scanare completă**: 10 liste, 36.973 de rânduri, 15 potriviri reale: 4 automate (Carla's Dreams – Rachete prin ISRC pe UPFR,
  Holy Molly, INNA – Like That, Antonia – Moonlight), 7 la Confirmare (Irina Rimes, Minelli, Alina Eremia ×2, The Motans/INNA ×2,
  INNA – Millennium), 4 respinse corect de Claude. Valoare estimată: 93–218 EUR.
- **Potrivire**: prefiltru F6 (index pe cuvinte), poartă pe titlu 0,8, `fold()` pe artiști și autori, duplicate grupate în Potriviri.
- **Confirmare**: Y/N, Shift pentru tot grupul, ↑↓, confirmare în bloc.
- **Cereri**: un pachet per titular + OGC + listă, CSV pentru Excel, termenul din Legea 8/1996 art. 159 alin. (3)–(4).
  Formularele oficiale vin din template-uri Mustache în `data/templates/` (câmpurile în `campuri.json`): UCMR-ADA cerere de
  identificare, UPFR cerere de repartiție + declarație pe proprie răspundere, CREDIDAM declarație de verificare
  (`server/src/requests.ts`). PDF-ul îl tipărește Chromium (`CHROME_PATH` sau cel din `~/.cache/ms-playwright`).
  Profilul titularului: `data/profile.json` (nu e în git; CNP, IBAN, domiciliu nu se salvează). Câmpurile goale rămân linii de completat de mână.
- **Păianjenul (F13)**: la fiecare scanare (bifa „crawl live” a fost scoasă: scanarea trece mereu prin crawler), Panoul arată un păianjen neon care citește pagina reală a listei și duce potrivirile
  în sertarele Auto / La confirmare (`web/src/components/Crawler.tsx`). E o reluare din date reale
  (`GET /api/sources/:id/replay`); listele de pe crawl se păstrează în `data/downloads/`.
  Cât se citesc listele, păianjenul țese logoul din pânză și e un mini-joc (`LogoWeave` în `Crawler.tsx`, PLAN F13.E și F13.H):
  mouse-ul mișcat repede rupe firele, păianjenul îl vânează și îl mușcă (cursorul are 100 de viață, revine la click sau după 3 s);
  click pe păianjen îl lovește (120 de viață, dublu imediat după ce a sărit), la 0 stă K.O. 4 s, apoi repară logoul.
  Redarea potrivirilor începe abia după ce logoul e întreg și mouse-ul a ieșit din chenar.
  Mersul păianjenului e „mecanic” (F13.J): picioarele pășesc pe rând, câte o pereche în diagonală, pas sec, și prind rândul
  cu o clemă [ ]; ritmul din `GAIT_SLOT` și `STEP_TIME` în `Crawler.tsx`.
- **Listă încărcată din UI**: „Trage aici lista OGC” pe Panou.
- **UI Saveity** (după `Saveity_demo.html`): logo, temă luminoasă/întunecată, fundal „Aurora” discret, contrast mărit,
  cardurile din Cereri cu fundal plin. Toate funcțiile vechi au rămas.
- **Pânze de păianjen în UI** (PLAN F13.F, F13.G): în colțurile ecranului (`WebBackdrop.tsx`; pe ecrane late și câte o jumătate pe margini),
  ordonate, câte una în fiecare loc (varianta neregulată, suprapusă, a fost încercată și scoasă pe 19 dec); Pe fire aleargă mereu
  „impulsuri de date” roz și verzi, pornite din colțuri (`movePulses`, constantele `PULSE_*`); cu „reduce mișcarea” nu apar. Plus fire între
  cuvintele titlurilor și între rândurile paragrafelor (`ContentWebs.tsx`); pânzele din colțul cardurilor sunt oprite (`CARD_WEBS`).
  La schimbarea paginii firele se aleg imediat (în cadrul următor), iar cele ale elementelor scoase dispar pe loc.
  Mouse-ul repede le rupe; se refac singure după 5 s, firele din fundal în neon roz-verde, indiferent de pagină.
  Cu „reduce mișcarea” stau pe loc; pe touch nu reacționează.
- **Carduri „sticlă”** (19 dec, `index.css`): `.card`, cardurile rotunjite cu `bg-panel` și `.glass` (cardul din Confirmare) au un
  gradient discret, o linie de lumină sus, contur de 1 px și umbră moale, toate din `box-shadow` (nu schimbă dimensiunile;
  `ring`-ul Tailwind rămâne). Fără `backdrop-filter`, ca să nu încetinească.
- **Tema, cu lănțișorul becului** (`ThemeToggle.tsx`): clic pe bec coboară un lănțișor; tras în jos (sau clic / Enter pe mâner)
  schimbă tema prin dizolvare: tema veche se încețoșează și dispare, cea nouă apare clară (View Transitions API; fără el, schimbare directă). Se strânge singur după ~2,5 s.
  Becul e aprins pe tema luminoasă. Cu „reduce mișcarea”: clic pe bec schimbă direct tema.
- Crawlerul nu mai are butonul „Reia animația” la final.
- **Audit Impeccable** (20 dec; pluginul `impeccable` din Claude Code, detectorul rulat pe toate paginile, în ambele teme și la lățime
  de telefon). Reparat: antetul pe telefon (logo, bec, inițiala contului pe un rând; meniul de pagini se derulează fără bară,
  cu marginea estompată; uneltele de demo și „Resetează” în „Mai multe ⋯” pe Panou), Potriviri ca listă de carduri sub 640 px
  (`table.data-cards` în `index.css`), rândurile din Potriviri merg cu Tab și Enter/Space, contrast WCAG AA pe text
  (`--pink-deep` #c8104f sub text alb; `--grn`, `--red`, `--color-warn` ajustate; placeholder mai lizibil; fără text de 10 px),
  motivele din Confirmare direct în card cu bifă / semn de întrebare (fără card în card și bară pe stânga). Lăsate intenționat:
  pata violet și strălucirile neon (alegerea designului), zona punctată de încărcare din Panou (detectorul o vede ca card în card).
- **Scris „spooky”** (PLAN F13.I): titlurile h1–h3 în Audiowide (Google Fonts, are diacritice), cu strălucire neon; restul în Figtree.
  Fontul se schimbă din `--font-display` în `web/src/index.css`. Logoul strălucește verde (`.logo-glow`, mai tare la hover).
- **„Surse scanate” pe Panou** (F13.K, `components/SilkSources.tsx`): fir de mătase cu un păianjen mic, câte un cocon pentru fiecare
  organism, bara de sumă e un fir verde cu o picătură de rouă. A înlocuit linia de metrou (`MetroStop`).

## Juridic (20 dec)

Pe site (publice, merg și fără cont; textele în `web/src/pages/Legal.tsx`): `/confidentialitate`, `/termeni`, `/cookie-uri`,
`/rambursare`, `/accesibilitate`, `/informatii-legale`; linkurile sunt în subsol (`LegalFooter`) și sub formularele de logare.
**Sunt texte de lucru**: datele firmei sunt „[DE COMPLETAT]” în `web/src/legal/company.ts` (cât `ready: false`, paginile arată o
bandă de avertizare); înainte de lansare le verifică un avocat. Lista completă (legi, riscuri, ce mai e de făcut) e în `docs/JURIDIC.md`.

- Bannerul de cookie-uri (`CookieBanner.tsx`, logica în `web/src/legal/consent.ts`): „Accept statisticile” / „Refuz”, alegerea ține
  6 luni (`saveity-consent` în localStorage), „Setări cookie-uri” îl redeschide. Google Analytics pornește doar după acord și doar
  cu `VITE_GA_ID` în `.env` (vite citește acum `.env` din rădăcină, `envDir: ".."`); la retragere se șterg cookie-urile `_ga`.
  Vizualizările se trimit doar cu calea paginii, fără parametri (linkurile de resetare au tokenuri în URL).
- Fonturile sunt găzduite de noi (`web/public/fonts`, `web/src/fonts.css`, licențe OFL lângă ele): nicio cerere la Google Fonts.
- Date doar cât e nevoie: `purgeExpired` șterge IP-ul din `audit_log` după 90 de zile și jurnalul după 2 ani (test în `auth.test.ts`).
- Titlul Panoului spune „poate avea bani” doar dacă scanarea a găsit potriviri; suma e „orientativă”.
- Dacă schimbi ce date colectăm, cookie-urile sau furnizorii, actualizează și paginile legale și `LEGAL_UPDATED`.

## Direcția de acum (20 dec): aplicație reală, nu demo

Hackathonul s-a terminat; Saveity devine o aplicație web folosită de mai multe organizații. De aceea lucrăm la funcționalitate
și design. Ce e încă „de demo” și trebuie înlocuit:

1. **Emailuri reale** (făcut în cod, 20 dec). `server/src/auth/mailer.ts` trimite prin SMTP cu `nodemailer` când în `.env` sunt
   `SMTP_HOST` și `SMTP_USER` (plus `SMTP_PORT`, `SMTP_PASS`, `MAIL_FROM`); altfel rămâne outbox-ul (`data/outbox/` și consola).
   Trimiterea e în fundal (ruta răspunde imediat), cu 2 reîncercări la erori temporare; erorile apar în consola serverului.
   Emailurile au variantă HTML (buton) și text. Test: `npm run mail:test -- adresa@exemplu.ro`.
   Prima fază: contul Gmail al aplicației, cu parolă de aplicație (cere verificarea în doi pași; ~500 de emailuri pe zi).
   Apoi: domeniul `saveity.ro` (pe 20 dec nu apărea înregistrat; `saveity.com` e luat) și un serviciu ca Resend, cu SPF/DKIM/DMARC:
   se schimbă doar `.env`. Linkurile din emailuri folosesc `APP_URL` (pentru telefon: IP-ul laptopului).
2. **Găzduire**: VPS sau serviciu cu disc permanent pentru `data/` (SQLite, liste, încărcări), backup zilnic, Chromium pentru PDF,
   2–4 GB RAM (listele au peste un milion de rânduri), web-ul compilat servit de server, HTTPS (Let's Encrypt), `APP_URL` pe domeniu.
3. **AI prin cheie de API**: `claude -p` merge pe abonamentul personal al contului logat; pentru un serviciu cu mai mulți
   utilizatori trebuie cheie de API Anthropic și SDK în `server/src/ai.ts`.
4. **Securitate și GDPR**: limite la logare, validarea fișierelor încărcate, cookie `Secure`, politică de confidențialitate,
   termeni, ștergerea contului și a datelor, acord de prelucrare cu organizațiile.
5. **Întreținere**: monitorizare (UptimeRobot, Sentry), deploy automat cu teste la push pe `main`.

## De făcut pentru demo (istoric, din perioada hackathonului)

1. **Demo pregătit**: `npm run warm` (cu Claude logat, fără `AI_OFFLINE`), apoi commit pe `data/demo-state.json` și pe fișierele noi
   din `data/cache/ai/`. Pe scenă: `AI_OFFLINE=1` și „Resetează la demo”. 2–3 rulări de probă.
2. **Test în browser, cap-coadă**: Panou → Scanează → Potriviri → Confirmare → Cereri (PDF + CSV) → Termene, în ambele teme.
   Verifică și că Chromium există pe laptopul de demo: fără el, PDF-ul formularelor nu iese.
3. **Decizie deschisă**: când lipsesc autorii, cota de autor e considerată 100%. Ori o lăsăm și o marcăm IPOTEZĂ, ori o scădem.
4. Criteriul F2.F de reformulat: „5 Chiperi” e Versus Artist, nu Global Records.
5. Opțional, dacă rămâne timp: autori în catalog (F2.D), tarife TV reale (F7.B; acum sunt egale cu cele radio, marcate IPOTEZĂ).
6. **După 03:00**: slide-uri, script, repetiții, video de rezervă, tag `v1-demo`.

## De știut

- Lista UCMR-ADA 2025-420 (PDF) dă 0 rânduri; restul se citesc.
- Listele `ucmr-ada_2026-024/106/107` sunt în `data/lists/index.json`, dar PDF-urile lipsesc local (nu sunt în git).
  2026-024 e listă de demo: cine o are, s-o pună în `data/lists/`.
- UCMR-ADA e lentă și dă des timeout; de aceea e ultima în ordine.
- `data/catalog.json` apare modificat local doar din cauza capetelor de rând (CRLF); se poate ignora.
- `data/state.json` crește la fiecare scanare (zeci de MB). Nu e în git; `npm run reset` îl golește.
- GVL și Gramex sunt oprite în `sources.json`.
- Rândurile listelor (~1 milion la o organizație cu toate listele) stau în tabelul `org_rows`, câte un JSON pe listă, scris o singură
  dată; `org_state` are doar catalogul, listele, potrivirile și cererile (~0,7 MB în loc de 450 MB). O salvare (de ex. o confirmare)
  durează ~4 ms. Un document vechi cu rândurile în el se mută singur la prima citire (~4 s, o dată). În memorie, `state.rows`
  are în continuare toate rândurile; după o salvare a celuilalt proces se citesc din baza de date doar listele noi.
  Rândurile se caută după id prin `rowById` (`store.ts`); cu `rows.find` pagina Confirmare aștepta ~14 s și părea goală.
  Indexul se reface doar când crește lista (nu după `map.size`): o listă UCMR-ADA are 1.291 de id-uri dublate, iar comparația
  cu `map.size` refăcea indexul la fiecare apel și bloca serverul web minute întregi (19 dec).
- Potrivirea rulează pe bucăți de 1.000 de rânduri (`matchRowsAsync` în `match.ts`), cu pauză între ele: worker-ul trimite procentul și
  jurnalul în timp ce lucrează. Un text de rând repetat (aceeași piesă în multe liste) se potrivește o singură dată; ISRC-urile
  catalogului sunt curățate o dată în `CatalogIndex`; filtrul „pomenește catalogul” caută în set, nu ac cu ac. Rezultate verificate
  identice cu vechiul mod; re-potrivirea întregului milion de rânduri după o schimbare de catalog: ~2 min → ~32 s.
- După importul catalogului: casetă cu „Scanează acum” sub import, iar „Scanează” din bara de sus pulsează (`.scan-nudge`)
  cu „Catalog nou: caută piesele pe liste →” până pornește scanarea.
- Performanță UI (19 dec): petele „aurora” sunt gradient radial, nu `filter: blur(90px)` (blurul animat costa ~30 ms pe cadru);
  în `WebBackdrop` stratul cu fire se redesenează doar când se mișcă ceva, capul impulsurilor e un sprite, fizica stă cât pânza
  e liniștită. Măsurat cu CPU încetinit 4×: ~46 → ~17 ms pe cadru. Crawlerul singur merge la 60 fps.
- Panoul: „Scanează” arată imediat „Pornesc…”, iar bara de încărcare spune ce face (în coadă / încarcă listele / potrivește),
  cât timp a trecut de la ultimul pas și că scanarea continuă pe server dacă pleci de pe pagină.
- Potrivirea e incrementală: o scanare potrivește doar rândurile listelor citite atunci; toate rândurile se reverifică doar
  dacă s-a schimbat catalogul (`matchedCatalog` în stare, amprenta catalogului). Înainte, fiecare scanare re-potrivea ~1 milion
  de rânduri (~35 s). Salvarea citește documentul din baza de date doar când trebuie îmbinat.
- Sumele pe rând sunt mici; argumentul din pitch e volumul și termenul care expiră.

## Cum lucrăm

- Commit direct pe `main`, mesaje în română. `PLAN.md`, `README.md`, `CLAUDE.md` și acest fișier se scriu în română.
- Înainte de push: `git pull --rebase` (cu modificări locale: `git stash`, pull, `git stash pop`).
- La Claude nu ajung liste întregi și nici date personale; PDF-urile cu text se citesc din coordonate, fără AI.
