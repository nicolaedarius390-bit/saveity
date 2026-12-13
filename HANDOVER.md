# Royalty Radar / Saveity: predare (13 dec 2026)

Termen livrabil: **13 dec, ora 10:00**. După **ora 03:00 nu mai adăugăm funcții**. Planul complet e în `PLAN.md`.

## Pornire

1. `git pull`, apoi `npm install`.
2. `copy .env.example .env` (Windows) sau `cp .env.example .env`. Nu trebuie cheie API: AI-ul rulează prin Claude Code (`claude -p`)
   pe contul logat. Pentru demo fără internet: `AI_OFFLINE=1` (citește doar din `data/cache/ai/`).
3. `npm run reset`, apoi `npm run dev`. Terminalul rămâne deschis.
4. Deschide http://localhost:5173 și apasă „Scanează”.

Teste: `npm test` (**86 trec**, verificat după pull-ul din 13 dec). Tipuri: `npm run typecheck`. Alte comenzi: `npm run warm` (pregătește starea de demo),
`npm run lists:demo`, `npm run catalog:import`.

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
- **Păianjenul (F13)**: cu bifa „crawl live”, Panoul arată un păianjen neon care citește pagina reală a listei și duce potrivirile
  în sertarele Auto / La confirmare (`web/src/components/Crawler.tsx`). E o reluare din date reale
  (`GET /api/sources/:id/replay`); listele de pe crawl se păstrează în `data/downloads/`.
- **Listă încărcată din UI**: „Trage aici lista OGC” pe Panou.
- **UI Saveity** (după `Saveity_demo.html`): logo, temă luminoasă/întunecată, fundal „Aurora” discret, contrast mărit,
  cardurile din Cereri cu fundal plin. Toate funcțiile vechi au rămas.

## De făcut, în ordinea priorității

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
- Sumele pe rând sunt mici; argumentul din pitch e volumul și termenul care expiră.

## Cum lucrăm

- Commit direct pe `main`, mesaje în română. `PLAN.md`, `README.md`, `CLAUDE.md` și acest fișier se scriu în română.
- Înainte de push: `git pull --rebase` (cu modificări locale: `git stash`, pull, `git stash pop`).
- La Claude nu ajung liste întregi și nici date personale; PDF-urile cu text se citesc din coordonate, fără AI.
