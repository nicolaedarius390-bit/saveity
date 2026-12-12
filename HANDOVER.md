# Royalty Radar: predare (12 dec 2026)

Termen livrabil: **13 dec, ora 10:00**. Planul complet e în `PLAN.md`.

## Pornire

1. `git pull`, apoi `npm install`.
2. `copy .env.example .env`. Nu trebuie cheie API: AI-ul rulează prin Claude Code (`claude -p`) pe contul logat.
   Pentru demo fără internet: `AI_OFFLINE=1`.
3. `npm run reset`, apoi `npm run dev`.
4. Deschide http://localhost:5173 și apasă „Scanează”. Browserul nu se deschide singur; terminalul trebuie să rămână deschis.

Teste: `npm test` (25 trec). Tipuri: `npm run typecheck`.

## Ce merge

- **Lista reală UCMR-ADA 2026-160**: 3.430 de rânduri, citite din coordonatele PDF-ului, fără AI.
  Link public: https://ucmr-ada.ro/neidentificate/download.php?cod=2026-160 (identic cu fișierul din `data/lists/`).
- **Crawler pe UCMR-ADA**: pornește de la https://ucmr-ada.ro/membri/opere-muzicale-neidentificate/
  (pagină publică; robots.txt interzice doar `/wp-admin/`). Găsește ~1.400 de liste, ia luna publicării de pe pagină
  și descarcă cele mai noi 3 (`maxDocuments` în `data/sources.json`). Jurnalul apare pe Panou, la „Jurnal scanare”.
- O scanare completă: sub un minut, peste 68.000 de rânduri reale.
- **Import catalog CSV**: `data/catalog.csv`, apoi `npm run catalog:import -- data/catalog.csv --replace`
  sau din UI: Panou → „Importă CSV”. Detaliile coloanelor sunt în `README.md`.
- Spotify e opțional (doar discografia publică a artiștilor din `SPOTIFY_ARTIST_IDS`) și netestat.

## De făcut, în ordinea priorității

1. **Catalog real** (cel mai important): acum are doar 5 piese SIMULAT, de aici doar 9 potriviri.
   Completează `data/catalog.csv` cu piesele Global Records, cu ISRC și **autori** (`writers`): lista UCMR-ADA e de drepturi de autor,
   deci autorii aduc cele mai multe potriviri. Apoi import și „Scanează”.
2. **Flux cap-coadă pe date reale**: Panou → Potriviri → confirmare → Cereri → PDF cerere → Termene.
3. **Diacritice în PDF-ul cererii**: TODO în `server/src/claims.ts` (ș/ț ies acum ca s/t).
4. **Comutatorul Label/Artist și alerta de feat-uri**: de verificat.
5. **Demo**: rezultatul scanării salvat în cache ca rezervă, `AI_OFFLINE=1`, 2–3 rulări de probă.
6. **După ora 14 din plan, fără funcții noi**: slide-uri, script, repetiții, video de rezervă.

## De știut

- Fiecare scanare descarcă următoarele 3 liste UCMR-ADA, deci `data/state.json` crește (zeci de MB). Nu e în git; `npm run reset` îl golește.
- CREDIDAM, UPFR, GVL și Gramex sunt încă oprite în `sources.json`: lipsește pagina exactă cu listele.
- Termenul UCMR-ADA de 3 ani din `data/deadline-rules.json` e marcat „de verificat articolul exact”.
- `package-lock.json` poate apărea modificat local doar din cauza capetelor de rând (CRLF); se poate ignora.
