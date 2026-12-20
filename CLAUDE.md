# Royalty Radar

Hackathon HackStage 2026. Citește `PLAN.md` la începutul fiecărei sesiuni.

- Monorepo npm: `server/` (Node + TS + Hono) și `web/` (React + Vite + Tailwind).
- Pornire: `npm install`, apoi `npm run dev` (server pe 3001, worker-ul, web pe 5173, proxy `/api` → 3001; `API_URL` schimbă ținta proxy-ului).
- Lucrările grele (scanare, listă încărcată, crawl) nu rulează în procesul web: rutele le pun în coada din SQLite (`server/src/jobs.ts`), iar `server/src/worker.ts` (`npm run worker`) le rulează. Panoul citește jurnalul din coadă (`GET /api/scan`). O singură lucrare activă pe organizație; resetarea așteaptă scanarea. Crawl-ul zilnic (`CRAWL_DAILY`, `CRAWL_HOUR`) descarcă listele o singură dată pentru toți (`public_lists`, `data/downloads/`) și pune câte o scanare pe organizație.
- Web-ul și worker-ul salvează amândoi datele organizației: `saveState` îmbină dacă celălalt a salvat între timp (`mergeStates` în `store.ts`: worker-ul deține listele și rândurile, web-ul catalogul, cererile și deciziile pe potriviri). Nu scrie în `org_state` sau `org_rows` pe altă cale.
- Teste: `npm test` (node:test prin tsx). Conturile: `server/test/auth.test.ts`.
- Contractul de date e în `server/src/types.ts`. Web-ul îl importă de acolo; nu dubla tipurile.
- Baza de date: SQLite prin `node:sqlite` (`server/src/db.ts`, fișierul `data/app.db`, ignorat de git; `DB_FILE` îl schimbă, testele folosesc `:memory:`). Migrațiile sunt în `MIGRATIONS`: nu modifica una veche, adaugă alta.
- Conturi (`server/src/auth/`): înregistrare, logare (cookie `rr_session`, httpOnly, 30 de zile), confirmarea emailului, parolă uitată, organizații cu roluri `owner` / `admin` / `member` / `artist`, invitații. Parole cu scrypt; în baza de date ajung doar hash-urile tokenurilor. Emailurile (`auth/mailer.ts`) pleacă prin SMTP când `.env` are `SMTP_HOST` și `SMTP_USER`; altfel se scriu în `data/outbox/` și în consolă. Test: `npm run mail:test -- adresa`.
- Toate rutele `/api` în afară de `/auth` cer logare și rulează pe datele organizației active (`withOrg` din `store.ts`). Rolul `artist` vede doar artistul lui: în rute folosește `viewArtist(c)`, nu `c.req.query("artist")`. Acțiunile care schimbă datele cer `requireRole`.
- Datele unei organizații (catalog, liste, potriviri, cereri) sunt un document JSON în tabelul `org_state`; rândurile listelor stau separat în `org_rows` (câte un JSON pe listă, scris o dată de `writeOrgState`). Ipotezele și profilurile titularilor sunt în `org_settings`. Scripturile npm (`reset`, `warm`) lucrează în continuare pe `data/state.json`.
- Răspunsurile Claude se salvează în `data/cache/ai/` după hash. Cu `AI_OFFLINE=1` serverul citește doar din cache.
- AI prin Claude Code, nu prin API: `server/src/ai.ts` pornește `claude -p --json-schema` pe abonamentul contului logat (fără `ANTHROPIC_API_KEY`, fără SDK).
- Model: `claude-opus-5-5`. Răspunsuri JSON validate cu zod. Cifrele din cereri le pune codul, nu AI-ul.
- Listele reale au mii de rânduri: nu trimite liste întregi la Claude. PDF-urile cu text se citesc din coordonate (`extract/pdfTable.ts`).
- Cererile către UCMR-ADA, UPFR, CREDIDAM: template-uri Mustache în `data/templates/` (câmpurile în `campuri.json`), tipărite în PDF cu Chromium (`CHROME_PATH` sau cel din `~/.cache/ms-playwright`). UCMR-ADA: documentele oficiale 1–4; Declarația operei (2) e formularul oficial 2025 (`ucmr-ada-2-declaratia-operei-2025.pdf`), completat prin text la coordonate în `server/src/ucmrDeclaratie.ts`, fără Chromium. UPFR (pct. 3.2.9 a–e) și CREDIDAM (Procedura, pct. 0–5): documentele „doar când e cazul” le alege `templatesFor` (`requests.ts`). Profilul titularului e în `data/profile.json` (ignorat de git); CNP, IBAN, domiciliu nu se salvează.
- Date fictive: câmpul `simulated: true` și eticheta `SIMULAT` în UI. Listele locale din `data/lists` (și uneltele de demo de pe Panou) intră în scanare doar cu `DEMO_MODE=1` (`server/src/config.ts`); altfel „Scanează” citește doar listele publice de pe crawl și cele încărcate de organizație.
- Nu trimite la Claude date personale (CNP, IBAN, adrese). Cheile doar în `.env`.
- Crawler: doar domeniile din `data/sources.json`, respectă robots.txt, fără login-uri.
- Textele din UI sunt în română.
- Skill `watch` (`.claude/skills/watch/`, din github.com/bradautomates/claude-video, MIT): `/watch <URL sau fișier>` scoate cadre și transcriere dintr-un video. Are nevoie de `ffmpeg` și `yt-dlp`. Cu motorul `gemini` video-ul pleacă la Google: pentru materiale private folosește `--engine local`.
