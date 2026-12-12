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
| `server/src/catalog.ts` | Import / export catalog CSV (`/api/catalog/import`, `/api/catalog.csv`, `npm run catalog:import`) |
| `server/src/spotify.ts` | Sincronizare catalog (Client Credentials) |
| `server/src/types.ts` | Contractul de date, folosit și de web |
| `web/src/pages/` | Panou, Potriviri, Confirmare, Cereri, Termene |
| `data/` | Catalog, liste (fișierele `simulat_*` sunt fictive), surse, reguli de termen, ipoteze |

## Ce e de făcut de echipă

- `data/sources.json`: URL-urile exacte ale paginilor cu liste, apoi `enabled: true`.
- `data/lists/`: listele reale descărcate (adaugă-le în `index.json`). Prima e deja acolo: `ucmr-ada_neidentificate_2026-160.pdf` (UCMR-ADA, opere muzicale neidentificate, distribuția 2026-160, 3.431 de rânduri), publicată în iunie 2026 la https://ucmr-ada.ro/neidentificate/download.php?cod=2026-160.
- Catalogul real, în una din variantele:
  - **CSV** (sigur, singura care aduce autorii): completează `data/catalog.csv` (șablon cu antetul și 5 piese SIMULAT), apoi
    `npm run catalog:import` (adaugă) sau `npm run catalog:import -- fisier.csv --replace` (înlocuiește). Din UI: Panou → „Importă CSV”.
    Coloane: `isrc,title,version,artists,featured,writers,iswc,label,producerShare,album,releaseYear,durationSec,simulated,source`;
    listele din celulă cu `;`, autorii cu cotă opțională: `Irina Rimes:50;Denis Roabeș:50`. Rândurile greșite sunt raportate cu numărul liniei.
  - **Spotify**: `POST /api/catalog/sync` cu `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `SPOTIFY_ARTIST_IDS` în `.env` (netestat încă).
  - După import: Scanează (potrivirile pentru piesele noi apar fără reset).
- `data/deadline-rules.json`: articolele de lege verificate.
- Formularele oficiale ale OGC-urilor (acum PDF-ul e un model marcat ca atare).
- Font TTF cu diacritice pentru PDF (pdf-lib cu fonturile standard nu are ș/ț).

## Reguli

Doar liste publice, fără ocolirea login-urilor. Nu încasăm bani în numele nimănui. La Claude nu trimitem CNP, IBAN sau alte date personale.
Datele fictive sunt marcate `SIMULAT`, textul AI e marcat „Generat cu AI”. Declarația de tool-uri e în PLAN.md.
