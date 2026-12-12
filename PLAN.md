# Royalty Radar – plan

HackStage 2026, challenge **Tools for Artists & Talents**. Termen livrabil: **13 dec, ora 10:00**.

## Ce construim

Un SaaS de audit pentru labeluri și artiști. Găsește piesele labelului pe listele publice de
fonograme neidentificate ale OGC-urilor și pregătește revendicarea înainte să expire termenul.

Flux:

1. **Crawler**: parcurge site-urile OGC (`data/sources.json`) și găsește listele publice (HTML, Excel, PDF).
2. **Scraper**: scoate rândurile din fiecare document. Fiecare rând păstrează URL, pagină, rând și ID-ul din listă.
   PDF-urile cu text (ex. lista UCMR-ADA de 181 de pagini) se citesc din coordonatele textului, fără AI; Claude citește doar PDF-uri scanate mici.
3. **Normalizare**: număr de la început, versiune (A Cappella, Remix, Live), diacritice ş/ș ţ/ț, feat., chirilică.
4. **Potrivire în 3 straturi**: ISRC (exact sau 1 caracter diferit) → fuzzy pe titlu, artiști și autori → Claude pentru scorurile 0,6–0,9.
   Listele reale au mii de rânduri, majoritatea fără interpret: un rând doar cu titlu nu e niciodată automat, iar la Claude merg doar rândurile care pomenesc catalogul (max. 150 pe scanare, în loturi de 30).
   - peste 0,9: potrivire automată;
   - 0,6–0,9: un om confirmă dintr-un click.
5. **Valoare și termen**: suma din listă × cotă, sau estimare din ipoteze afișate în UI; termen pe țară (`data/deadline-rules.json`).
6. **Cerere**: PDF pe formularul fiecărui OGC. Cifrele le completează codul, scrisoarea o scrie AI-ul și e etichetată.

Vederi: **Label** (tot catalogul) și **Artist** (doar piesele și cota lui, alertă pentru feat-urile nerevendicate).

Ecrane: Panou · Potriviri · Confirmare · Cereri · Termene.

## Date reale

- `data/lists/ucmr-ada_neidentificate_2026-160.pdf`: lista UCMR-ADA de opere muzicale neidentificate, distribuția 2026-160
  (cablu ProTV International, T1 2026), 181 de pagini, 3.430 de rânduri. Coloane: ID, titlu, autor, interpret, textier, producător,
  emisiune, minute, secunde, execuții, post. Conține piese Irina Rimes („5 Chiperi”, „Hutulca”, „Doina Doina” cu interpretul scris „Irima Rimes”).
- De făcut: URL-ul public al listei și data publicării (acum e data creării PDF-ului, 3 iul. 2026); catalogul real, ca să apară potrivirile pe lista reală.

## Momentul „wow” din demo

Apăsăm „Scanează”. Crawler-ul găsește lista reală pe site-ul OGC, scraper-ul extrage rândurile, iar pe ecran apar
piesele Global Records găsite, cu suma și zilele rămase. Rezultatul e salvat dinainte în `data/cache` ca rezervă.

## Împărțire

| Ore | Dev A (server) | Dev B (web) | Design + pitch |
|---|---|---|---|
| 0–1 | contract API (`server/src/types.ts`) | structura și navigarea | catalog Spotify |
| 1–6 | extractoare + normalizare + straturile 1–2 | cele 5 ecrane | liste reale + simulate cu capcane |
| 6–10 | Claude: separare, decizie, PDF; valori și termene | legare la API, comutator Label/Artist | formulare OGC, script demo |
| 10–14 | generare cereri, cache demo | finisare, alerte | slide-uri, cifre verificate |
| 14+ | fără funcții noi: repetiții, video de rezervă | | |

## În afara scope-ului (slide „next steps”)

- depunere automată la OGC (labelul depune din contul lui);
- API MLC live, liste din spatele login-urilor (doar cu mandatul labelului);
- monitorizare UGC (TikTok etc.);
- alerte pe email.

## Reguli

- Cod scris doar în timpul evenimentului. Declarăm tool-urile AI și librăriile (secțiunea de mai jos).
- Doar date publice sau fictive. Datele fictive sunt marcate `SIMULAT`.
- Textul generat de AI e etichetat „Generat cu AI”.
- La Claude nu trimitem CNP, IBAN sau alte date personale: doar titluri, artiști, posturi de radio.
- Nu ocolim login-uri, respectăm robots.txt, pauză între cereri.

## Declarație tool-uri și librării

- AI: Claude Code (asistență la scrierea codului și, prin `claude -p` pe abonament, toate apelurile AI din aplicație), model `claude-opus-5-5`
  (extragere PDF scanat, separare artist/titlu, decizie pe potriviri, scrisoarea de însoțire).
- Server: Node, TypeScript, Hono, cheerio, exceljs, papaparse, pdf-lib, pdfjs-dist, zod.
- Web: React, Vite, Tailwind CSS, react-router.
