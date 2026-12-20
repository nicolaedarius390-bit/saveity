# Saveity: partea juridică (pentru echipă, nu pentru site)

Actualizat 20 dec 2026. Acesta nu e un aviz juridic: e lista de lucru a ce am pus în aplicație, ce legi se aplică și ce riscuri
rămân. **Înainte de lansarea publică, textele de pe site și lista de mai jos se verifică de un avocat** (ideal cu experiență în
GDPR și drept de autor).

## Ce e deja în aplicație

| Cerință | Unde |
|---|---|
| Politica de confidențialitate | `/confidentialitate` (`web/src/pages/Legal.tsx`) |
| Termeni și condiții | `/termeni` |
| Politica de cookie-uri | `/cookie-uri` |
| Acordul pentru cookie-uri | bannerul `web/src/components/CookieBanner.tsx`; logica în `web/src/legal/consent.ts` |
| Abonamente și rambursări | `/rambursare` (Saveity e gratuit acum; regulile se aplică de la lansarea abonamentelor) |
| Declarația de accesibilitate | `/accesibilitate` |
| Datele firmei | `/informatii-legale` și subsolul, din `web/src/legal/company.ts` |
| Acord la înregistrare | bifa din formularul de cont: Termenii + trimitere la Confidențialitate |
| Doar datele necesare | IP-ul din jurnalul de activitate se șterge după 90 de zile, jurnalul după 2 ani, sesiunile după 30 de zile (`purgeExpired` în `server/src/auth/service.ts`); CNP/IBAN/domiciliu nu se salvează |
| Google Analytics | pornește doar după „Accept statisticile” și doar cu `VITE_GA_ID` în `.env`; fără reclame și semnale Google; retragerea acordului șterge cookie-urile `_ga` |
| Embed-uri de la terți | niciunul. Fonturile sunt găzduite de noi (`web/public/fonts`, licență OFL), nu la Google Fonts |
| Accesibilitate, formulare de la tastatură | contrast AA verificat automat, focus vizibil, „Sari la conținut”, rânduri de tabel cu Tab + Enter, etichete și indicații legate de câmpuri |
| Recenzii false, afirmații nesusținute | nu avem recenzii; titlul Panoului spune „poate avea bani” doar după potriviri, sumele sunt marcate ca estimări orientative |
| Drepturi de autor pentru imagini | doar sigla proprie; fonturi OFL, cu licențele publicate |

## Ce trebuie făcut înainte de lansarea publică

1. **Firma.** Înființezi SRL-ul (sau PFA), apoi completezi `web/src/legal/company.ts` și pui `ready: true`. Fără date de
   identificare complete, site-ul încalcă Legea 365/2002 (art. 5) și OG 21/1992.
2. **Verificarea juridică** a celor șase pagini.
3. **Contracte cu furnizorii (DPA, art. 28 GDPR):** găzduirea, serviciul de email, Anthropic (API, nu abonamentul personal),
   Google Analytics (acceptă termenii de prelucrare a datelor din contul GA). Notează pentru fiecare țara și temeiul transferului.
4. **Registrul activităților de prelucrare** (art. 30 GDPR): un tabel intern cu ce e în Politica de confidențialitate.
5. **Google Analytics:** creezi proprietatea GA4, pui ID-ul în `.env` (`VITE_GA_ID`), dezactivezi în GA „Google signals” și
   partajarea datelor, setezi păstrarea datelor la 14 luni.
6. **Pictogramele ANPC** (Ordinul ANPC 449/2022): pe site trebuie afișate pictogramele oficiale SAL (și, unde se cere, linkul
   către ANPC). Acum subsolul are doar linkul text „ANPC · SAL”; descarcă pictogramele de pe anpc.ro și înlocuiește linkul.
7. **Plățile**, când le pornești: procesatorul (Stripe, Netopia etc.) e operator separat pentru datele de card; prețurile cu TVA
   afișate înainte de plată; factură pentru fiecare plată (e-Factura pentru firme); butonul de anulare a abonamentului în cont;
   emailul de reamintire înainte de reînnoirea anuală; formularul de retragere (Anexa 1, OUG 34/2014).
8. **Exportul datelor** (portabilitate, art. 20 GDPR): acum se face la cerere, prin email. Un buton „Descarcă datele mele” în
   „Contul meu” ar fi mai simplu pentru toți.

## Legi care se aplică

- **GDPR** (Regulamentul UE 2016/679) și **Legea 190/2018** (aplicarea lui în România); autoritatea: ANSPDCP.
- **Legea 506/2004** (comunicații electronice, art. 4 alin. 5): cookie-urile neesențiale cer acord prealabil.
- **Legea 365/2002** (comerț electronic): datele furnizorului ușor de găsit, informații înainte de contract.
- **OUG 34/2014** (contracte la distanță cu consumatorii): dreptul de retragere de 14 zile, informarea precontractuală.
- **OG 21/1992** (protecția consumatorilor) și **Legea 363/2007** (practici comerciale incorecte): fără afirmații înșelătoare,
  fără recenzii false (Directiva Omnibus 2019/2161, transpusă prin OG 26/2022).
- **Ordinul ANPC 449/2022**: informarea despre SAL/SOL pe site-urile comercianților. Platforma europeană SOL (ODR) a fost
  închisă în 2025, de aceea apare doar SAL.
- **Legea 232/2022** (Actul european privind accesibilitatea): serviciile digitale pentru consumatori trebuie să fie accesibile
  (WCAG 2.1 AA / EN 301 549); microîntreprinderile sunt scutite, dar e bine să fim conformi de la început.
- **Legea 8/1996** (drepturi de autor și drepturi conexe): baza pentru gestiunea colectivă, listele de neidentificate și
  revendicări.
- **Regulamentul UE 2024/1689 (AI Act)**: folosim AI doar pentru a propune potriviri, cu om în buclă; e un risc minim, dar
  trebuie spus transparent că o parte din explicații sunt generate cu AI (aplicația o face deja).
- **Codul fiscal și Legea contabilității 82/1991**: facturile și evidențele se păstrează 5 ani.

## Alte riscuri juridice de urmărit

1. **Afirmații despre bani.** Promisiunile de câștig („ai X lei de încasat”) pot fi practică comercială înșelătoare. Păstrăm
   formularea „estimare orientativă” și „poate avea”, iar în marketing nu promitem sume.
2. **Folosirea numelor organismelor.** UCMR-ADA, UPFR și CREDIDAM sunt nume protejate. Le folosim doar descriptiv („listele
   publicate de…”), fără siglele lor și fără să sugerăm parteneriat. Avem mențiunea „nu este afiliat” în subsol.
3. **Reprezentarea titularilor.** Saveity doar pregătește documentele. Dacă vreodată am depune cereri în numele clienților sau am
   încasa bani, ar fi nevoie de mandat scris și, posibil, de autorizare ca reprezentant; ar schimba complet contractul.
4. **Datele terților din catalog.** Catalogul conține nume de artiști și autori (persoane fizice). Le prelucrăm pentru clientul
   care le-a încărcat (el e operator pentru ele, noi persoană împuternicită). De aceea, Termenii trebuie completați cu un
   **acord de prelucrare a datelor (DPA)** pentru clienți, înainte de lansare.
5. **Citirea site-urilor organismelor.** Crawlerul citește doar domeniile din `data/sources.json`, respectă robots.txt și nu se
   loghează nicăieri (regulă din `CLAUDE.md`). Dacă un organism interzice în termenii site-ului reutilizarea automată, trebuie
   cerut acordul lor.
6. **AI-ul.** În producție, AI-ul trebuie mutat pe API-ul Anthropic cu contract comercial (abonamentul personal nu e pentru un
   serviciu cu mai mulți utilizatori). Nu trimitem date personale sau liste întregi (regulă din `CLAUDE.md`).
7. **Securitatea și breșele.** O breșă de date se notifică la ANSPDCP în 72 de ore (art. 33 GDPR). Trebuie o procedură scurtă:
   cine afla, cine decide, cum anunțăm utilizatorii. Backup-urile se criptează.
8. **Răspunderea pentru erori.** O potrivire greșită depusă la un organism poate crea probleme clientului. Termenii limitează
   răspunderea, dar e bine și o asigurare de răspundere profesională când apar clienți plătitori.
