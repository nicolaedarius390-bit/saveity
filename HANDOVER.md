# Royalty Radar: predare (12 dec 2026)

Termen livrabil: **13 dec, ora 10:00**. Planul complet e în `PLAN.md`.

## Pornire

1. `git pull`, apoi `npm install`.
2. `copy .env.example .env` (Windows) sau `cp .env.example .env` (Linux/macOS). Nu trebuie cheie API: AI-ul rulează prin Claude Code (`claude -p`) pe contul logat.
   Pentru demo fără internet: `AI_OFFLINE=1`.
3. `npm run reset`, apoi `npm run dev`.
4. Deschide http://localhost:5173 și apasă „Scanează”. Browserul nu se deschide singur; terminalul trebuie să rămână deschis.

Teste: `npm test` (25 trec). Tipuri: `npm run typecheck`.
Dacă porturile 3001/5173 sunt ocupate, oprește serverul vechi: `pkill -f "npm run dev"`.

## Ce merge

- **Lista reală UCMR-ADA 2026-160**: 3.431 de rânduri (toate ID-urile din PDF), citite din coordonatele PDF-ului, fără AI.
  Rândurile rupte între pagini se lipesc la loc.
  Link public: https://ucmr-ada.ro/neidentificate/download.php?cod=2026-160 (identic cu fișierul din `data/lists/`).
- **Crawler pe UCMR-ADA**: pornește de la https://ucmr-ada.ro/membri/opere-muzicale-neidentificate/
  (pagină publică; robots.txt interzice doar `/wp-admin/`). Găsește ~1.400 de liste, ia luna publicării de pe pagină
  și descarcă cele mai noi 3 (`maxDocuments` în `data/sources.json`). Jurnalul apare pe Panou, la „Jurnal scanare”.
- O scanare completă: sub un minut, peste 68.000 de rânduri reale.
- **AI prin Claude Code**: `server/src/ai.ts` pornește `claude -p --json-schema`; răspunsurile sunt validate cu zod și salvate
  în `data/cache/ai/`. La Claude ajung doar rândurile care pomenesc catalogul (max. 150 pe scanare, loturi de 30).
- **Potrivire strictă**: titlul singur nu e niciodată automat; autorii din listă contează ca dovadă, în orice ordine a numelor
  („Rimes Irina” = „Irina Rimes”); nume care nu se potrivesc cer titlu practic identic. Pe lista reală: 0 potriviri false (înainte: 2.113).
- **Import catalog CSV**: `data/catalog.csv`, apoi `npm run catalog:import -- data/catalog.csv --replace`
  sau din UI: Panou → „Importă CSV”. Detaliile coloanelor sunt în `README.md`.
- Spotify e opțional (doar discografia publică a artiștilor din `SPOTIFY_ARTIST_IDS`) și netestat.

## De făcut, în ordinea priorității

1. **Catalog real** (cel mai important): acum are doar 5 piese SIMULAT, de aici doar 9 potriviri.
   Completează `data/catalog.csv` cu piesele Global Records, cu ISRC și **autori** (`writers`): lista UCMR-ADA e de drepturi de autor,
   deci autorii aduc cele mai multe potriviri. Apoi import și „Scanează”.
   - Pe lista 2026-160 apar piese Irina Rimes: „5 Chiperi” (Magnat & Feoctist X Irina Rimes), „Hutulca” (Ion Paladi X Irina Rimes),
     „Doina Doina” (scris „Irima Rimes Damian Draghici”). Creditele lor **nu** s-au putut confirma din surse publice, iar MusicBrainz
     nu le are (are 110 înregistrări Irina Rimes, ~8% cu ISRC, fără autori). Nu inventăm credite: vin din Spotify sau introduse de mână
     din creditele publice (Spotify, YouTube).
   - Varianta Spotify: `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `SPOTIFY_ARTIST_IDS` în `.env`, apoi `POST /api/catalog/sync`.
   - Gata când: „5 Chiperi” se potrivește automat, iar „Irima Rimes” ajunge la Confirmare.
2. **Flux cap-coadă pe date reale**: Panou → Potriviri → confirmare → Cereri → PDF cerere → Termene.
3. **Încărcare listă din UI** (`POST /api/lists/upload` + zonă de drag & drop pe Panou): calea sigură pentru demo dacă site-ul OGC nu răspunde.
4. **Cereri grupate**: o cerere per titular + OGC + listă, cu toate piesele (tipul `Claim` are deja `matchIds[]`).
5. **Diacritice în PDF-ul cererii**: TODO în `server/src/claims.ts` (ș/ț ies acum ca s/t); `@pdf-lib/fontkit` + un TTF liber (Noto Sans / DejaVu Sans).
6. **Comutatorul Label/Artist și alerta de feat-uri**: de verificat; filtrul pe artist compară cu `toLowerCase`, ar trebui `fold()` („Inna” = „INNA”).
7. **Demo**: rezultatul scanării salvat în cache ca rezervă (`npm run warm`, de scris), `AI_OFFLINE=1`, 2–3 rulări de probă.
8. **După ora 03:00, fără funcții noi**: slide-uri, script, repetiții, video de rezervă.

## De știut

- Fiecare scanare descarcă următoarele 3 liste UCMR-ADA, deci `data/state.json` crește (zeci de MB). Nu e în git; `npm run reset` îl golește.
- CREDIDAM, UPFR, GVL și Gramex sunt încă oprite în `sources.json`: lipsește pagina exactă cu listele.
- Termenul UCMR-ADA de 3 ani din `data/deadline-rules.json` e marcat „de verificat articolul exact”.
- `package-lock.json` poate apărea modificat local doar din cauza capetelor de rând (CRLF); se poate ignora.
- Prefiltrul F6 e gata (`CatalogIndex` în `match.ts`): un rând se compară doar cu piesele cu care are un început de cuvânt comun
  (3 litere) în titlu, artiști sau autori. Pe 69.000 de rânduri: 1,5 s cu catalogul real, ~45 s cu un catalog de test de 2.000 de piese
  luate chiar din liste (cazul cel mai greu). Pe 5.000 de rânduri, aceleași potriviri ca fără prefiltru, de 30 de ori mai repede.
- Probleme mici cunoscute: 2 rânduri-limită la ruperea de pagină (muzică de bibliotecă); „Magnat & Feoctist” e despărțit în doi artiști.
- Sumele estimate sunt mici (~0,18 EUR pe o difuzare TV): argumentul din pitch e volumul și termenul care expiră.

## Cum lucrăm

- Commit direct pe `main`, mesaje în română. `PLAN.md`, `README.md`, `CLAUDE.md` și acest fișier se scriu în română.
- Înainte de push: `git pull --rebase`, ca istoria să rămână liniară (sau o dată: `git config pull.rebase true`).
