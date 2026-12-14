<p align="center">
  <img src="docs/img/logo.png" alt="Saveity" height="56">
</p>

<p align="center">
  <b>Găsește banii din drepturi rămași nerevendicați pe listele publice ale organismelor de gestiune colectivă<br>
  și pregătește cererile de revendicare înainte să expire termenul.</b>
</p>

<p align="center">
  HackStage 2026 · challenge-ul <b>Tools for Artists &amp; Talents</b>
</p>

![Panoul Saveity](docs/img/panou.png)

## Problema

Organismele de gestiune colectivă (UCMR-ADA, UPFR, CREDIDAM în România; GVL, Gramex în străinătate) încasează bani
pentru muzica difuzată la radio, TV și în cablu. Când nu pot lega o difuzare de un titular, piesa ajunge pe o
**listă publică de fonograme neidentificate**. Dacă nimeni nu o revendică în **3 ani** (Legea 8/1996, art. 159 alin. 3),
banii se împart altora.

Labelurile nu citesc aceste liste: sunt PDF-uri și fișiere Excel cu mii de rânduri, titluri scrise greșit, artiști lipiți
de titlu și, de cele mai multe ori, fără ISRC. **Saveity le citește automat, găsește piesele din catalogul labelului,
estimează suma, arată câte zile mai sunt și scrie cererea.**

## Crawlerul live

<p align="center">
  <img src="docs/img/crawler-live.gif" alt="Crawlerul Saveity citește listele UPFR, CREDIDAM, GVL și UCMR-ADA și găsește piesele din catalog" width="100%">
</p>

Păianjenul parcurge listele una după alta (filele de sus), citește fiecare rând și îl leagă de piesa din catalog (stânga).
Potrivirile sigure intră la **Auto**, cele nesigure la **La confirmare**, fiecare cu suma estimată.
[Video MP4](docs/video/crawler-live.mp4)

## Cum funcționează

```mermaid
flowchart LR
    A["🕷️ Crawler<br/>site-urile OGC"] --> B["📄 Liste<br/>PDF · Excel · CSV · HTML"]
    B --> C["🔎 Extragere<br/>rânduri din tabele"]
    C --> D["🧹 Normalizare<br/>diacritice, feat., versiuni"]
    K["💿 Catalogul labelului<br/>CSV · Spotify"] --> E
    D --> E{"🎯 Potrivire"}
    E -->|"≥ 90%"| F["✅ Automat"]
    E -->|"60–90%"| G["👤 Confirmare<br/>de un om"]
    F --> H["💶 Valoare<br/>și termen"]
    G --> H
    H --> I["📨 Cerere PDF<br/>+ scrisoare + dovezi"]
```

| Pas | Ce se întâmplă |
|---|---|
| **1. Caută** | Crawlerul intră doar pe site-urile din `data/sources.json`, respectă robots.txt, nu folosește login-uri și ia cele mai noi liste. |
| **2. Citește** | Rândurile se scot din PDF (după coordonatele textului), Excel, CSV și HTML. O singură listă UPFR are ~28.000 de rânduri. |
| **3. Curăță** | Titlul și artistul sunt aduse la o formă comună: fără numărul de la început, fără diacritice, cu „feat.” și versiunea separate. |
| **4. Potrivește** | Mai întâi după ISRC, apoi fuzzy pe titlu, artiști și autori. Cazurile la limită le judecă Claude, care primește doar câteva rânduri, nu liste întregi. |
| **5. Confirmă** | Orice potrivire sub 90% trece pe la un om. Claude explică de ce crede că e aceeași piesă. |
| **6. Revendică** | O cerere pentru fiecare titular, organism și listă, completată din template, tipărită ca PDF, cu scrisoare de însoțire și anexa cu dovezi. Pentru UCMR-ADA, dosarul e pe documentele oficiale, inclusiv formularul „Declarația operei muzicale” 2025 precompletat; pentru UPFR și CREDIDAM, dosarul complet cerut de procedura fiecăruia. |

## Ecranele

<table>
  <tr>
    <td width="50%">
      <img src="docs/img/potriviri.png" alt="Potriviri"><br>
      <b>Potriviri.</b> Rândul brut din lista organismului, lângă piesa din catalog. Scor, valoare, termen și dovezi pentru fiecare.
    </td>
    <td width="50%">
      <img src="docs/img/confirmare.png" alt="Confirmare"><br>
      <b>Confirmare.</b> Potrivirile nesigure, una câte una, cu explicația AI. Se lucrează din tastatură: <kbd>Y</kbd> confirm, <kbd>N</kbd> nu e piesa.
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/img/cereri.png" alt="Cereri"><br>
      <b>Cereri.</b> Pachetele de revendicare grupate pe organism, cu suma totală și scrisoarea de însoțire.
    </td>
    <td width="50%">
      <img src="docs/img/termene.png" alt="Termene"><br>
      <b>Termene.</b> Ce expiră în 30 de zile, în 90 de zile și mai târziu, ordonate după urgență, apoi după valoare.
    </td>
  </tr>
</table>

Comutatorul **Casa de discuri / Artist** din antet schimbă perspectiva: labelul vede tot catalogul, artistul vede doar
piesele lui și partea lui.

## Pornire

Ai nevoie de Node.js 22+ și de [Claude Code](https://claude.com/claude-code) instalat și logat (rulează `claude` o dată).
AI-ul merge pe abonamentul contului logat, fără cheie API.

```bash
npm install
cp .env.example .env      # opțional: cheile Spotify pentru sincronizarea catalogului
npm run reset             # starea de pornire din data/
npm run dev               # API pe :3001, worker-ul, interfața pe http://localhost:5173
```

Deschide http://localhost:5173, creează un cont (**Creează unul**) și organizația ta, apoi importă catalogul și apasă
**Scanează** pe Panou. Pentru demo (listele din `data/lists`, bifele „mini demo” / „demo principal” și
**Resetează la demo**) pune `DEMO_MODE=1` în `.env`. Emailurile (confirmare, parolă uitată, invitații) nu pleacă încă
nicăieri: le găsești în `data/outbox/` și în consola serverului, cu linkul de deschis.

### Scanările rulează în worker

Butonul **Scanează** și listele încărcate nu mai rulează în serverul web: intră într-o coadă (în aceeași bază SQLite),
iar worker-ul le ia una câte una. Cât timp citește o listă PDF de zeci de MB, restul aplicației răspunde normal.
Fără worker pornit, scanarea rămâne „În coadă…”. Pentru mai multe scanări în paralel pornești mai multe procese
`npm run worker` (câte o lucrare pe organizație o dată).

Crawl-ul zilnic: după ora `CRAWL_HOUR` (implicit 4), worker-ul caută listele noi pe site-urile OGC din
`data/sources.json`, le descarcă o singură dată pentru toate organizațiile și pune câte o scanare pentru fiecare
organizație cu catalog. `CRAWL_DAILY=0` îl oprește.

### Conturi și roluri

Fiecare organizație (label) are datele ei: catalog, liste, potriviri, cereri, ipoteze. Din meniul contului (dreapta sus):
**Contul meu** (nume, email, parolă, sesiuni, exportul datelor, ștergerea contului) și **Organizația și membrii**
(invitații, roluri, transfer, ștergere).

| Rol | Ce poate |
|---|---|
| Proprietar | tot, plus transferul și ștergerea organizației |
| Administrator | membrii și invitațiile (fără alți administratori), resetarea datelor |
| Membru | scanează, încarcă liste, importă catalogul, confirmă, face cereri |
| Artist | doar piesele lui, în vederea Artist (numele de artist e fixat la invitație) |

| Comandă | Ce face |
|---|---|
| `npm test` | Testele (normalizare, potrivire, conturi, coada de lucrări) |
| `npm run worker` | Worker-ul singur: scanările, listele încărcate și crawl-ul zilnic (pornit și de `npm run dev`) |
| `AI_OFFLINE=1 npm run dev` | Fără internet: răspunsurile AI vin doar din cache (`data/cache/ai/`) |
| `npm run warm` | Pregătește starea de demo (`data/demo-state.json`), încărcată cu **Resetează la demo** |
| `npm run catalog:import -- fisier.csv` | Adaugă piese în catalog (`--replace` îl înlocuiește) |

Fără Claude Code, pașii AI sunt săriți și potrivirea merge doar pe ISRC și fuzzy.

### Catalogul tău

Completează `data/catalog.csv` (are deja antetul și câteva piese de exemplu) sau importă-l din UI: Panou → **Importă CSV**.

```
isrc,title,version,artists,featured,writers,iswc,label,producerShare,album,releaseYear,durationSec,simulated,source
```

Listele dintr-o celulă se despart cu `;`, iar autorii pot avea cotă: `Irina Rimes:50;Denis Roabeș:50`.

## Structură

```
server/src/
  auth/            conturi: înregistrare, logare, sesiuni, email, parolă, organizații, roluri, invitații
  db.ts            baza de date SQLite (node:sqlite) și migrațiile
  jobs.ts          coada de lucrări (scanări, liste încărcate, crawl) în SQLite
  worker.ts        procesul care rulează lucrările din coadă și crawl-ul zilnic
  crawler.ts       caută listele pe site-urile OGC
  extract/         rânduri din PDF, Excel, CSV, HTML (pdfTable.ts citește PDF-ul după coordonate)
  normalize.ts     diacritice, feat., versiuni, chirilică
  match.ts         ISRC → fuzzy → Claude
  ai.ts            toate apelurile Claude (claude -p, JSON cu schemă, cache pe disc)
  value.ts         suma estimată și termenul pe țară
  claims.ts        PDF-ul cererii, scrisoarea și anexa cu dovezi
  requests.ts      cererile din template-urile oficiale (data/templates)
  ucmrDeclaratie.ts  Declarația operei UCMR-ADA: formularul oficial 2025, completat la coordonate
  types.ts         contractul de date, folosit și de web
web/src/pages/     Panou, Potriviri, Confirmare, Cereri, Termene
data/              catalog, liste, surse, template-uri de cereri, reguli de termen
```

Mai multe detalii în [PLAN.md](PLAN.md) și [HANDOVER.md](HANDOVER.md).

## Reguli

- Doar liste publice, fără ocolirea login-urilor.
- Saveity nu depune cereri și nu încasează bani în numele nimănui: cererea o depune titularul, din contul lui.
- La Claude nu ajung CNP-uri, IBAN-uri sau adrese. Sumele din cereri le pune codul, nu AI-ul.
- Datele fictive sunt marcate **SIMULAT**, iar textul scris de AI e marcat **Generat cu AI**.
