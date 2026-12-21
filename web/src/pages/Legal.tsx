import { useEffect, type ReactNode } from "react";
import { Link } from "react-router-dom";
import LegalFooter, { LEGAL_LINKS } from "../components/LegalFooter";
import { COMPANY, isTodo, LEGAL_UPDATED } from "../legal/company";
import { openConsent } from "../legal/consent";

// Paginile legale, publice (merg și fără cont). Textele descriu ce face aplicația azi; datele firmei vin din legal/company.ts.
// Sunt texte de lucru: înainte de lansarea publică le verifică un jurist (vezi HANDOVER.md, „Juridic”).

/** O valoare din datele firmei; cât lipsește, apare marcată. */
function C({ v }: { v: string }) {
  return isTodo(v) ? <mark className="rounded bg-warn/20 px-1 text-fg">{v}</mark> : <>{v}</>;
}

function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} · Saveity`;
    window.scrollTo(0, 0);
    return () => void (document.title = "Saveity");
  }, [title]);
  return (
    <div className="relative z-[1] flex min-h-full flex-col">
      <header className="mx-auto flex w-full max-w-[860px] items-center justify-between gap-3 px-5 py-5">
        <Link to="/" aria-label="Saveity, prima pagină">
          <img src="/saveity-logo.png" alt="Saveity" className="logo-glow block h-[26px] w-auto rounded-[10px] px-2.5 py-1.5 dark:bg-[#eef0f3]" />
        </Link>
        <Link to="/" className="text-sm font-semibold text-muted hover:text-fg">
          Înapoi în aplicație
        </Link>
      </header>
      <main className="mx-auto w-full max-w-[860px] flex-1 px-5 pb-16">
        <article className="card legal p-6 sm:p-9">
          <h1 className="m-0 text-[clamp(26px,4vw,36px)]">{title}</h1>
          <p className="mt-2 text-sm text-muted">Ultima actualizare: {LEGAL_UPDATED}</p>
          {!COMPANY.ready && (
            <p role="note" className="text-sm text-warn">
              <strong>Text de lucru.</strong> Datele firmei marcate „[DE COMPLETAT]” se completează la înființarea ei, iar textul se
              verifică de un jurist înainte de lansarea publică.
            </p>
          )}
          {children}
        </article>
        <nav aria-label="Alte pagini legale" className="mt-6 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
          {LEGAL_LINKS.map(([to, label]) => (
            <Link key={to} to={to} className="underline-offset-2 hover:text-fg hover:underline">
              {label}
            </Link>
          ))}
        </nav>
      </main>
      <LegalFooter />
    </div>
  );
}

const Contact = () => (
  <>
    <C v={COMPANY.name} />, CUI <C v={COMPANY.cui} />, <C v={COMPANY.regCom} />, cu sediul în <C v={COMPANY.address} />, email{" "}
    <C v={COMPANY.email} />
  </>
);

// ——————————————————————————— Confidențialitate ———————————————————————————

export function Confidentialitate() {
  return (
    <LegalPage title="Politica de confidențialitate">
      <p>
        Aici explicăm ce date personale prelucrează Saveity, de ce, cât timp și ce drepturi ai. Ne-am propus să cerem doar datele fără
        de care serviciul nu poate funcționa.
      </p>

      <h2>1. Cine răspunde de date</h2>
      <p>
        Operatorul datelor este <Contact />. Pentru orice întrebare despre datele tale scrie-ne la <C v={COMPANY.privacyEmail} />.
      </p>

      <h2>2. Ce date prelucrăm și de ce</h2>
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Scop</th>
            <th>Temei (GDPR, art. 6)</th>
            <th>Cât le păstrăm</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Numele, adresa de email, parola (doar ca hash scrypt; parola în clar nu o vedem)</td>
            <td>Contul tău, logarea, emailurile contului (confirmare, parolă uitată, invitații)</td>
            <td>Executarea contractului, alin. (1) lit. b</td>
            <td>Cât ai cont; la ștergerea contului se șterg</td>
          </tr>
          <tr>
            <td>Organizația (numele labelului), rolul tău, membrii pe care îi inviți (nume și email)</td>
            <td>Lucrul în echipă și drepturile din aplicație</td>
            <td>Executarea contractului, lit. b</td>
            <td>Cât există organizația; o invitație neacceptată se șterge când expiră</td>
          </tr>
          <tr>
            <td>Catalogul încărcat (titluri, artiști, autori, ISRC), listele încărcate, potrivirile și deciziile tale, cererile pregătite</td>
            <td>Serviciul propriu-zis: găsirea pieselor pe listele publice și pregătirea cererilor</td>
            <td>Executarea contractului, lit. b</td>
            <td>Cât există organizația; „Resetează” le șterge (catalogul rămâne)</td>
          </tr>
          <tr>
            <td>Datele titularului din cereri (nume, calitate, date de contact) pe care le completezi în formulare</td>
            <td>Completarea formularelor organismelor de gestiune colectivă</td>
            <td>Executarea contractului, lit. b</td>
            <td>
              Nu salvăm CNP-ul, IBAN-ul sau domiciliul: le completezi direct în documentul descărcat
            </td>
          </tr>
          <tr>
            <td>Adresa IP și browserul (user-agent) la logare, sesiunile active, jurnalul de activitate al organizației</td>
            <td>Securitatea contului: vezi și închizi sesiunile, prevenim accesul neautorizat și abuzurile</td>
            <td>Interes legitim (securitate), lit. f</td>
            <td>Sesiunea: până la 30 de zile. IP-ul din jurnal: 90 de zile. Jurnalul: 2 ani</td>
          </tr>
          <tr>
            <td>Datele de facturare (când abonamentele vor fi active)</td>
            <td>Facturarea și evidența contabilă</td>
            <td>Obligație legală, lit. c</td>
            <td>Cât cere legea contabilității (în prezent 5 ani)</td>
          </tr>
          <tr>
            <td>Statistici de folosire prin Google Analytics (pagini vizitate, tipul dispozitivului, țara aproximativă)</td>
            <td>Să vedem ce pagini se folosesc și să îmbunătățim aplicația</td>
            <td>Consimțământul tău, lit. a (doar dacă alegi „Accept statisticile”)</td>
            <td>14 luni la Google; cookie-urile până la 2 ani sau până retragi acordul</td>
          </tr>
        </tbody>
      </table>
      <p>
        Nu facem marketing, nu vindem date și nu luăm decizii automate cu efecte juridice asupra ta. Potrivirile găsite automat
        sunt propuneri: cele nesigure trec prin confirmarea ta, iar cererile le depui tu.
      </p>

      <h2>3. Cui le trimitem</h2>
      <p>Folosim furnizori (persoane împuternicite), cu contracte de prelucrare a datelor:</p>
      <ul>
        <li>
          găzduirea aplicației și a bazei de date: <C v={COMPANY.hosting} />;
        </li>
        <li>
          trimiterea emailurilor contului: <C v={COMPANY.emailProvider} />;
        </li>
        <li>
          Anthropic (modelele Claude), pentru a judeca potrivirile nesigure dintre un rând de pe listă și o piesă din catalog. Primește
          doar titluri, nume de artiști și autori și coduri ISRC, nu date despre contul tău, și niciodată liste întregi;
        </li>
        <li>Google (Google Analytics), doar cu acordul tău;</li>
        <li>
          Deezer și Spotify: când imporți catalogul automat, căutăm piesele în API-urile lor publice (trimitem nume de artiști, albume
          și labeluri, nu date despre contul tău).
        </li>
      </ul>
      <p>
        Anthropic și Google pot prelucra datele în SUA. Transferul se face pe baza deciziei de adecvare UE–SUA (Data Privacy
        Framework), acolo unde furnizorul e certificat, sau a clauzelor contractuale standard aprobate de Comisia Europeană.
      </p>
      <p>
        Listele de fonograme neidentificate pe care le citim sunt publicate de organismele de gestiune colectivă; nu le trimitem
        datele tale.
      </p>

      <h2>4. Drepturile tale</h2>
      <p>Conform GDPR (art. 15–22) ai dreptul:</p>
      <ul>
        <li>să afli ce date avem despre tine și să primești o copie (acces);</li>
        <li>să le corectezi (din „Contul meu” sau scriindu-ne);</li>
        <li>să le ștergi (din „Contul meu” → „Șterge contul”);</li>
        <li>să restricționezi prelucrarea sau să te opui celei bazate pe interesul legitim;</li>
        <li>să primești datele într-un format structurat (portabilitate);</li>
        <li>să îți retragi oricând acordul pentru statistici, din „Setări cookie-uri”, fără să afecteze ce s-a făcut înainte.</li>
      </ul>
      <p>
        Răspundem în cel mult o lună. Dacă nu ești mulțumit, poți depune o plângere la Autoritatea Națională de Supraveghere a
        Prelucrării Datelor cu Caracter Personal (ANSPDCP), B-dul G-ral. Gheorghe Magheru 28-30, București,{" "}
        <a href="https://www.dataprotection.ro" target="_blank" rel="noreferrer">
          www.dataprotection.ro
        </a>
        .
      </p>

      <h2>5. Cum le protejăm</h2>
      <p>
        Conexiune criptată (HTTPS), parole păstrate doar ca hash scrypt, cookie de sesiune inaccesibil scripturilor (httpOnly),
        tokenurile din emailuri păstrate doar ca hash, protecție împotriva cererilor din alte site-uri (CSRF), limite la încercările
        de logare, roluri cu drepturi diferite în organizație.
      </p>

      <h2>6. Minori</h2>
      <p>Saveity e un serviciu pentru firme și profesioniști din muzică. Nu e destinat persoanelor sub 16 ani.</p>

      <h2>7. Modificări</h2>
      <p>
        Dacă schimbăm ceva important, te anunțăm prin email sau în aplicație înainte să intre în vigoare. Data ultimei versiuni e
        sus, sub titlu.
      </p>
    </LegalPage>
  );
}

// ——————————————————————————— Termeni ———————————————————————————

export function Termeni() {
  return (
    <LegalPage title="Termeni și condiții">
      <p>
        Acești termeni sunt contractul dintre tine (sau organizația pe care o reprezinți) și <Contact /> („noi”), pentru folosirea
        Saveity. Creând un cont îi accepți.
      </p>

      <h2>1. Ce face Saveity</h2>
      <p>
        Saveity citește listele publice de fonograme și opere neidentificate publicate de organismele de gestiune colectivă (de
        exemplu UCMR-ADA, UPFR, CREDIDAM), le compară cu catalogul tău și pregătește documentele pentru revendicare.
      </p>
      <ul>
        <li>
          <strong>Nu depunem cereri în numele tău</strong> și nu te reprezentăm în fața organismelor. Tu verifici documentele și le
          depui din contul tău.
        </li>
        <li>
          <strong>Nu încasăm și nu intermediem bani</strong>. Sumele afișate sunt <strong>estimări orientative</strong>, calculate din
          ipoteze publice (le vezi la „Ipoteze de calcul”); suma reală, dacă există, o stabilește organismul, după regulile lui.
        </li>
        <li>
          Potrivirile sunt automate și pot greși. Cele nesigure îți cer confirmarea; răspunzi de ce confirmi și de ce depui.
        </li>
        <li>Saveity nu este afiliat cu organismele de gestiune colectivă și nu e aprobat de ele.</li>
      </ul>

      <h2>2. Contul și organizația</h2>
      <ul>
        <li>Datele din cont trebuie să fie reale. Păstrezi parola secretă și ne anunți dacă cineva ți-a folosit contul.</li>
        <li>
          Dacă deschizi un cont pentru o organizație, declari că ai dreptul să o reprezinți. Proprietarul organizației răspunde de
          membrii pe care îi invită și de rolurile lor.
        </li>
        <li>Ai cel puțin 16 ani și folosești Saveity în activitatea ta profesională.</li>
      </ul>

      <h2>3. Ce încarci</h2>
      <ul>
        <li>
          Catalogul și listele pe care le încarci rămân ale tale. Ne dai doar dreptul să le prelucrăm cât e nevoie ca să-ți oferim
          serviciul.
        </li>
        <li>
          Declari că ai dreptul să revendici piesele din catalog (ești producătorul, artistul, autorul sau ai mandat de la ei).
        </li>
        <li>Nu încarci fișiere cu viruși, date ale altora fără temei sau conținut ilegal.</li>
      </ul>

      <h2>4. Folosire corectă</h2>
      <p>
        Nu încerci să ocolești limitele sau securitatea aplicației, nu o supraîncarci automat, nu revendici piese care nu sunt ale
        tale și nu folosești rezultatele ca să induci în eroare organismele sau alți titulari.
      </p>

      <h2>5. Abonamente și plăți</h2>
      <p>
        Momentan Saveity e gratuit. Când vor exista abonamente, prețurile, ce include fiecare și regulile de plată și rambursare vor
        fi publicate înainte de orice plată, în{" "}
        <Link to="/rambursare">Abonamente și rambursări</Link>. Nu te taxăm fără acordul tău explicit.
      </p>

      <h2>6. Proprietate intelectuală</h2>
      <p>
        Aplicația, numele și sigla Saveity, designul și codul ne aparțin. Numele organismelor și ale artiștilor aparțin titularilor
        lor și apar doar ca informație.
      </p>

      <h2>7. Răspundere</h2>
      <p>
        Facem tot ce putem ca Saveity să fie disponibil și corect, dar nu garantăm că listele organismelor sunt complete sau la zi,
        că fiecare potrivire e corectă sau că o cerere va fi acceptată. În limitele permise de lege, nu răspundem pentru pierderi
        indirecte (de exemplu un termen ratat sau o sumă neîncasată). Aceste limite nu se aplică dacă am acționat cu intenție sau din
        culpă gravă și nu îți reduc drepturile pe care ți le dă legea ca și consumator.
      </p>

      <h2>8. Suspendare și încetare</h2>
      <p>
        Poți închide contul oricând, din „Contul meu”. Putem suspenda un cont care încalcă acești termeni, după ce te anunțăm (sau
        imediat, dacă e nevoie pentru securitate).
      </p>

      <h2>9. Modificarea termenilor</h2>
      <p>
        Te anunțăm din timp, prin email sau în aplicație, despre schimbările importante. Dacă nu ești de acord, poți închide contul
        înainte să intre în vigoare.
      </p>

      <h2>10. Legea aplicabilă și dispute</h2>
      <p>
        Se aplică legea română. Încercăm întâi să rezolvăm orice problemă amiabil: scrie-ne la <C v={COMPANY.email} />. Dacă ești
        consumator, poți apela și la soluționarea alternativă a litigiilor (
        <a href="https://anpc.ro/ce-este-sal/" target="_blank" rel="noreferrer">
          ANPC – SAL
        </a>
        ). Altfel, competente sunt instanțele de la sediul nostru.
      </p>
    </LegalPage>
  );
}

// ——————————————————————————— Cookie-uri ———————————————————————————

export function CookieUri() {
  return (
    <LegalPage title="Politica de cookie-uri">
      <p>
        Cookie-urile sunt fișiere mici pe care site-ul le păstrează în browserul tău. Saveity folosește foarte puține: unul strict
        necesar și, doar cu acordul tău, cele de la Google Analytics.
      </p>

      <h2>Ce folosim</h2>
      <table>
        <thead>
          <tr>
            <th>Nume</th>
            <th>Tip</th>
            <th>Pentru ce</th>
            <th>Durată</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <code>rr_session</code>
            </td>
            <td>Cookie, strict necesar</td>
            <td>Te ține logat. Fără el aplicația nu poate funcționa, de aceea nu cere acord (Legea 506/2004, art. 4 alin. 5).</td>
            <td>30 de zile sau până ieși din cont</td>
          </tr>
          <tr>
            <td>
              <code>saveity-theme</code>
            </td>
            <td>Stocare locală, necesară</td>
            <td>Ține minte tema aleasă (luminoasă sau întunecată), la cererea ta.</td>
            <td>Până o ștergi din browser</td>
          </tr>
          <tr>
            <td>
              <code>saveity-consent</code>
            </td>
            <td>Stocare locală, necesară</td>
            <td>Ține minte alegerea ta despre statistici, ca să nu te întrebăm la fiecare vizită.</td>
            <td>6 luni, apoi te întrebăm din nou</td>
          </tr>
          <tr>
            <td>
              <code>_ga</code>, <code>_ga_&lt;ID&gt;</code>
            </td>
            <td>Cookie Google Analytics, doar cu acord</td>
            <td>Numără vizitele și paginile folosite, fără reclame și fără semnale Google.</td>
            <td>Până la 2 ani sau până retragi acordul</td>
          </tr>
        </tbody>
      </table>

      <h2>Cum alegi</h2>
      <p>
        La prima vizită te întrebăm dacă accepți statisticile. „Refuz” e la fel de ușor ca „Accept”, iar până alegi nu pornește
        nimic. Îți poți schimba oricând alegerea:{" "}
        <button type="button" className="underline" onClick={openConsent}>
          Setări cookie-uri
        </button>
        . Când retragi acordul, ștergem cookie-urile Google Analytics.
      </p>
      <p>
        Poți șterge sau bloca cookie-urile și din setările browserului. Dacă blochezi <code>rr_session</code>, nu te mai poți
        loga.
      </p>
      <p>
        Fonturile site-ului sunt găzduite pe serverul nostru, nu la Google Fonts, iar site-ul nu încarcă videoclipuri, hărți sau
        butoane de rețele sociale de la terți.
      </p>
    </LegalPage>
  );
}

// ——————————————————————————— Rambursări ———————————————————————————

export function Rambursare() {
  return (
    <LegalPage title="Abonamente și rambursări">
      <p>
        <strong>Momentan Saveity e gratuit</strong> și nu îți cerem date de plată. Regulile de mai jos se aplică din momentul în
        care vom lansa abonamentele; prețurile exacte le publicăm înainte, iar nimeni nu e trecut pe plată automat.
      </p>

      <h2>1. Abonamentul</h2>
      <ul>
        <li>Abonamentul e lunar sau anual și se plătește în avans, pentru perioada aleasă.</li>
        <li>
          Se reînnoiește automat la sfârșitul perioadei. Te anunțăm prin email înainte de reînnoirea anuală, cu prețul și data.
        </li>
        <li>
          Îl poți anula oricând, din cont, cu un singur click. Anularea oprește reînnoirea; accesul rămâne până la sfârșitul
          perioadei plătite.
        </li>
        <li>Primești factură pentru fiecare plată.</li>
      </ul>

      <h2>2. Dreptul de retragere (consumatori)</h2>
      <p>
        Dacă ești consumator (persoană fizică ce nu folosește Saveity în activitatea profesională), ai 14 zile de la încheierea
        contractului să te retragi, fără motiv (OUG 34/2014). Dacă ne-ai cerut să începem serviciul în acest interval, primești banii
        înapoi proporțional cu zilele rămase. Pentru retragere ne scrii la <C v={COMPANY.email} /> sau folosești formularul tip din
        Anexa 1 la OUG 34/2014. Rambursăm în cel mult 14 zile, pe aceeași cale de plată.
      </p>

      <h2>3. Firme și profesioniști</h2>
      <p>
        Pentru conturile folosite în activitatea profesională (labeluri, edituri, artiști ca PFA etc.) dreptul de retragere nu se
        aplică. Totuși, în primele 14 zile de la prima plată a unui abonament îți returnăm integral banii, la cerere.
      </p>

      <h2>4. Când rambursăm oricum</h2>
      <ul>
        <li>Dacă te-am taxat greșit sau de două ori.</li>
        <li>Dacă serviciul a fost indisponibil din vina noastră o perioadă importantă: rambursăm proporțional.</li>
        <li>Dacă închidem serviciul: rambursăm perioada neconsumată.</li>
      </ul>
      <p>
        Nu rambursăm perioade deja consumate după anulare, cu excepțiile de mai sus. Rezultatele scanărilor (potriviri, cereri
        pregătite) nu sunt garanții de încasare, deci o cerere respinsă de un organism nu dă drept la rambursare.
      </p>

      <h2>5. Reclamații</h2>
      <p>
        Scrie-ne la <C v={COMPANY.email} />; răspundem în cel mult 30 de zile. Consumatorii se pot adresa și ANPC (
        <a href="https://anpc.ro" target="_blank" rel="noreferrer">
          anpc.ro
        </a>
        ) sau procedurii de soluționare alternativă a litigiilor (
        <a href="https://anpc.ro/ce-este-sal/" target="_blank" rel="noreferrer">
          SAL
        </a>
        ).
      </p>
    </LegalPage>
  );
}

// ——————————————————————————— Accesibilitate ———————————————————————————

export function Accesibilitate() {
  return (
    <LegalPage title="Declarația de accesibilitate">
      <p>
        Vrem ca Saveity să poată fi folosit de oricine, inclusiv de persoane care folosesc doar tastatura, un cititor de ecran sau
        mărirea textului. Ținta noastră este standardul WCAG 2.1, nivel AA (cerut și de Legea 232/2022 și standardul EN 301 549).
      </p>

      <h2>Ce am făcut</h2>
      <ul>
        <li>Contrast de cel puțin 4,5:1 pentru text, în ambele teme (luminoasă și întunecată), verificat automat pe toate paginile.</li>
        <li>
          Toată aplicația merge de la tastatură: Tab ajunge la butoane, câmpuri și rândurile din tabele, iar elementul curent are un
          contur vizibil. Coada de confirmare are scurtături (Y, N, săgeți).
        </li>
        <li>Fiecare câmp de formular are o etichetă, iar erorile sunt anunțate și cititoarelor de ecran.</li>
        <li>Dacă în sistem ai ales „reducerea mișcării”, animațiile se opresc sau devin simple.</li>
        <li>Pagina se adaptează la telefon și la textul mărit, fără derulare orizontală a conținutului.</li>
        <li>Limba paginii e declarată (română), iar titlurile sunt structurate.</li>
      </ul>

      <h2>Ce știm că nu e încă perfect</h2>
      <ul>
        <li>
          Animațiile decorative (pânzele din fundal, păianjenul din timpul scanării) sunt desenate pe canvas; nu au conținut, dar
          informațiile lor (progresul scanării) apar și ca text.
        </li>
        <li>Documentele PDF generate pentru cereri reproduc formularele oficiale ale organismelor și pot să nu fie pe deplin accesibile.</li>
      </ul>

      <h2>Spune-ne dacă ceva nu merge</h2>
      <p>
        Dacă întâmpini o problemă de accesibilitate sau ai nevoie de informații într-un alt format, scrie-ne la{" "}
        <C v={COMPANY.email} />. Îți răspundem în cel mult 10 zile lucrătoare. Dacă răspunsul nu te mulțumește, te poți adresa ANPC.
      </p>
      <p className="text-sm text-muted">Declarație întocmită pe {LEGAL_UPDATED}, prin verificare automată și manuală.</p>
    </LegalPage>
  );
}

// ——————————————————————————— Informații legale ———————————————————————————

export function InformatiiLegale() {
  return (
    <LegalPage title="Informații legale">
      <h2>Cine operează Saveity</h2>
      <dl>
        <dt>Firma</dt>
        <dd>
          <C v={COMPANY.name} />
        </dd>
        <dt>Cod unic de înregistrare</dt>
        <dd>
          <C v={COMPANY.cui} />
        </dd>
        <dt>Registrul Comerțului</dt>
        <dd>
          <C v={COMPANY.regCom} />
        </dd>
        <dt>Sediul</dt>
        <dd>
          <C v={COMPANY.address} />
        </dd>
        <dt>Email</dt>
        <dd>
          <C v={COMPANY.email} />
        </dd>
        <dt>Telefon</dt>
        <dd>
          <C v={COMPANY.phone} />
        </dd>
      </dl>

      <h2>Protecția consumatorilor</h2>
      <p>
        Autoritatea Națională pentru Protecția Consumatorilor:{" "}
        <a href="https://anpc.ro" target="_blank" rel="noreferrer">
          anpc.ro
        </a>
        . Soluționarea alternativă a litigiilor:{" "}
        <a href="https://anpc.ro/ce-este-sal/" target="_blank" rel="noreferrer">
          anpc.ro/ce-este-sal
        </a>
        .
      </p>

      <h2>Afilieri</h2>
      <p>
        Saveity este un instrument independent. Nu este afiliat, sponsorizat sau aprobat de UCMR-ADA, UPFR, CREDIDAM sau alte
        organisme de gestiune colectivă. Numele lor apar doar pentru a indica sursa listelor publice și destinatarul cererilor.
      </p>

      <h2>Imagini, fonturi și mărci</h2>
      <ul>
        <li>Sigla și designul Saveity ne aparțin.</li>
        <li>
          Fonturile Figtree și Audiowide sunt folosite sub licența SIL Open Font License 1.1 (
          <a href="/fonts/OFL-Figtree.txt">Figtree</a>, <a href="/fonts/OFL-Audiowide.txt">Audiowide</a>). Literele ș și ț din titluri vin dintr-o versiune modificată a Audiowide, „Saveity Accente”, sub aceeași licență.
        </li>
        <li>Site-ul nu folosește fotografii sau imagini de stoc.</li>
        <li>
          Titlurile pieselor, numele artiștilor și ale organismelor aparțin titularilor lor și apar doar ca informație despre
          potriviri.
        </li>
      </ul>

      <h2>Recenzii și rezultate</h2>
      <p>
        Nu publicăm recenzii sau mărturii de la clienți. Cifrele din aplicație sunt rezultatele scanării datelor tale și sunt
        estimări, nu promisiuni de câștig.
      </p>
    </LegalPage>
  );
}
