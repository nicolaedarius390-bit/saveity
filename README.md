# Royalty Radar

Găsește banii labelului rămași pe listele publice de fonograme neidentificate ale organismelor de gestiune colectivă
(UPFR, CREDIDAM, GVL, Gramex...) și pregătește cererile de revendicare înainte să expire termenul.

Prototip pentru HackStage 2026, challenge-ul **Tools for Artists & Talents**. Planul și împărțirea pe ore sunt în [PLAN.md](PLAN.md).

## Pornire

```bash
npm install
cp .env.example .env      # cheile Spotify; fără ele merge tot în afară de sincronizarea catalogului
npm run reset             # starea de pornire din data/
npm run dev               # API pe :3001, web pe http://localhost:5173
npm test                  # testele de normalizare și potrivire
```

Claude: serverul pornește `claude -p` (Claude Code) și folosește abonamentul contului logat, nu cheia API.
Instalează Claude Code și rulează `claude` o dată ca să te loghezi. Fără Claude Code, pașii AI sunt săriți și potrivirea merge doar pe ISRC și fuzzy.

## Structură

| Unde | Ce face |
|---|---|
| `server/src/crawler.ts` | Caută listele pe site-urile din `data/sources.json` (același domeniu, adâncime ≤2, robots.txt, pauză între cereri) |
| `server/src/extract/` | Scoate rândurile din HTML, Excel, CSV și PDF. PDF-urile cu text se citesc din coordonate (`pdfTable.ts`); doar PDF-urile scanate, de max. 20 de pagini, merg la Claude |
| `server/src/normalize.ts` | Număr de la început, versiune, feat., diacritice, chirilică |
| `server/src/match.ts` | Straturile 1 (ISRC) și 2 (fuzzy pe titlu, artiști și autori). Pragurile: ≥0,9 automat, 0,6–0,9 confirmare. Fără artist și autor, doar titlul aproape identic ajunge la confirmare |
| `server/src/ai.ts` | Toate apelurile Claude, prin `claude -p` (fără tool-uri, fără MCP, ieșire JSON cu schemă), cu cache pe disc (`data/cache/ai`) |
| `server/src/pipeline.ts` | Scanarea: liste locale → crawl → extragere → potrivire → decizie AI |
| `server/src/value.ts` | Valoare (sumă din listă sau ipoteze) și termen pe țară |
| `server/src/claims.ts` | PDF-ul cererii + scrisoarea AI + anexa cu dovezi |
| `server/src/spotify.ts` | Sincronizare catalog (Client Credentials) |
| `server/src/types.ts` | Contractul de date, folosit și de web |
| `web/src/pages/` | Panou, Potriviri, Confirmare, Cereri, Termene |
| `data/` | Catalog, liste (fișierele `simulat_*` sunt fictive), surse, reguli de termen, ipoteze |

## Ce e de făcut de echipă

- `data/sources.json`: URL-urile exacte ale paginilor cu liste, apoi `enabled: true`.
- `data/lists/`: listele reale descărcate (adaugă-le în `index.json`). Prima e deja acolo: `ucmr-ada_neidentificate_2026-160.pdf` (UCMR-ADA, opere muzicale neidentificate, distribuția 2026-160, 3.430 de rânduri). Lipsește URL-ul public al listei.
- `data/catalog.json`: catalogul real (`POST /api/catalog/sync` cu `SPOTIFY_ARTIST_IDS`).
- `data/deadline-rules.json`: articolele de lege verificate.
- Formularele oficiale ale OGC-urilor (acum PDF-ul e un model marcat ca atare).
- Font TTF cu diacritice pentru PDF (pdf-lib cu fonturile standard nu are ș/ț).

## Reguli

Doar liste publice, fără ocolirea login-urilor. Nu încasăm bani în numele nimănui. La Claude nu trimitem CNP, IBAN sau alte date personale.
Datele fictive sunt marcate `SIMULAT`, textul AI e marcat „Generat cu AI”. Declarația de tool-uri e în PLAN.md.
