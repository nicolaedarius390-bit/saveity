import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, fmtMoney, type Assumptions, type CatalogImport, type ListUploadMeta, type MatchView, type ScanStatus, type SourceSeed, type Summary } from "../api";
import { useView } from "../App";
import { hasRole, useAuth } from "../auth";
import Crawler from "../components/Crawler";
import SilkSources from "../components/SilkSources";
import { DeadlineAlert, Empty } from "../components/ui";

export default function Panou() {
  const { artist, version, bump } = useView();
  const { me } = useAuth();
  /** artiștii doar văd; membrii scanează și încarcă; administratorii pot și reseta datele */
  const canWork = hasRole(me, "member");
  const canReset = hasRole(me, "admin");
  /** uneltele de demo (mini demo, demo principal, Resetează la demo) doar pe o instanță pornită cu DEMO_MODE=1 */
  const demoTools = !!me?.demo;
  const [s, setS] = useState<Summary>();
  const [scan, setScan] = useState<ScanStatus>();
  const [mini, setMini] = useState(true);
  /** „demo principal”: încarcă scanarea pregătită (npm run warm) și o redă rapid, cu păianjenul */
  const [mainDemo, setMainDemo] = useState(false);
  const [showAssumptions, setShowAssumptions] = useState(false);
  /** jurnalul text, pliat cât îl înlocuiește păianjenul */
  const [showJournal, setShowJournal] = useState(false);
  const timer = useRef<number>(undefined);

  useEffect(() => {
    api.summary(artist).then(setS).catch(() => setS(undefined));
  }, [artist, version]);

  // „Ce ai de făcut acum”: cele mai apropiate 3 termene care nu au expirat și nu sunt respinse
  const [urgent, setUrgent] = useState<MatchView[]>([]);
  useEffect(() => {
    api
      .deadlines(artist)
      .then((all) =>
        setUrgent(
          all
            .filter((m) => m.status !== "rejected" && !m.priorClaimId && (m.deadline.daysLeft ?? 0) >= 0 && m.deadline.daysLeft != null)
            .sort((a, b) => a.deadline.daysLeft! - b.deadline.daysLeft! || b.estimate.high - a.estimate.high)
            .slice(0, 3),
        ),
      )
      .catch(() => setUrgent([]));
  }, [artist, version]);

  useEffect(() => () => window.clearInterval(timer.current), []);

  // O scanare pornită din alt tab, de alt coleg sau de crawl-ul zilnic: o urmărim și pe ea.
  useEffect(() => {
    api
      .scanStatus()
      .then((st) => {
        if (!st.running) return;
        setScan(st);
        poll();
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Jurnalul derulează singur la ultima linie cât vin evenimente noi.
  const journal = useRef<HTMLDivElement>(null);
  useEffect(() => {
    journal.current?.scrollTo({ top: journal.current.scrollHeight, behavior: "smooth" });
  }, [scan?.events.length]);

  /** între click și primul răspuns de la server: butonul arată imediat că s-a pornit ceva */
  const [starting, setStarting] = useState(false);
  /** catalogul tocmai s-a schimbat: „Scanează” atrage atenția până e apăsat */
  const [nudge, setNudge] = useState(false);

  async function startScan() {
    const asDemo = demoTools && mainDemo;
    const asMini = demoTools && mini && !asDemo;
    setStarting(true);
    setNudge(false);
    try {
      // Scanarea trece mereu prin crawler (listele noi de pe site-urile OGC). Excepție: uneltele de demo,
      // care citesc doar listele locale (mini demo) sau starea pregătită (demo principal).
      await api.scan(!asDemo && !asMini, asMini, asDemo);
    } catch (e) {
      // o scanare e deja în coadă sau rulează: o urmărim pe aceea
      if ((e as { status?: number }).status !== 409) {
        setStarting(false);
        return window.alert((e as Error).message);
      }
    }
    // starea o cerem imediat, nu abia peste 600 ms: păianjenul și bara de încărcare apar odată cu click-ul
    try {
      setScan(await api.scanStatus());
    } catch {
      // o ia poll-ul
    }
    setStarting(false);
    poll();
  }

  /** Urmărește scanarea (sau încărcarea unei liste) până se termină; jurnalul se actualizează din 600 în 600 ms. */
  function poll() {
    window.clearInterval(timer.current);
    timer.current = window.setInterval(async () => {
      const st = await api.scanStatus();
      setScan(st);
      if (!st.running) {
        window.clearInterval(timer.current);
        bump();
      }
    }, 600);
  }

  async function resetDemo() {
    try {
      await api.resetDemo();
      setScan(undefined);
      bump();
    } catch (e) {
      window.alert((e as Error).message);
    }
  }

  async function reset() {
    try {
      await api.reset();
    } catch (e) {
      return window.alert((e as Error).message);
    }
    setScan(undefined);
    bump();
  }

  // F13: păianjenul ia locul jurnalului text cât are ce reda (scanarea rulează sau a citit liste)
  const spider = !!scan && (scan.running || (scan.sourceIds?.length ?? 0) > 0);
  const spiderBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (spider) spiderBox.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [spider, scan?.startedAt]);

  const byOgc = s?.byCountry ?? [];
  const max = Math.max(...byOgc.map((x) => x.high), 1);

  return (
    <div className="space-y-8">
      {/* Bara de scanare: aceleași acțiuni ca înainte, în stilul butoanelor din design */}
      {canWork && (
      <div className="flex flex-wrap items-center justify-end gap-3">
        {/* uneltele de demo și resetarea: pe calculator în bară, pe telefon într-un meniu „Mai multe”, ca să nu împingă conținutul în jos */}
        {(demoTools || canReset) && (
          <>
            <div className="hidden sm:contents">
            {demoTools && (
              <>
                <label className="flex items-center gap-2 whitespace-nowrap text-sm text-muted" title="Scanează doar listele în care catalogul are potriviri (marcate cu npm run lists:demo)">
                  <input type="checkbox" checked={mini && !mainDemo} disabled={mainDemo} onChange={(e) => setMini(e.target.checked)} />
                  mini demo
                </label>
                <label className="flex items-center gap-2 whitespace-nowrap text-sm text-muted" title="Încarcă scanarea completă pregătită cu npm run warm și o redă rapid cu păianjenul (câteva secunde, fără internet)">
                  <input type="checkbox" checked={mainDemo} onChange={(e) => setMainDemo(e.target.checked)} />
                  demo principal
                </label>
              </>
            )}
            {canReset && (
              <>
                <button
                  className="btn-ghost"
                  onClick={() => window.confirm("Ștergi listele, potrivirile și cererile organizației? Catalogul rămâne.") && void reset()}
                >
                  Resetează
                </button>
                {demoTools && (
                  <button className="btn-ghost" onClick={resetDemo} title="Încarcă starea pregătită cu npm run warm (potriviri și cereri gata)">Resetează la demo</button>
                )}
              </>
            )}
            </div>
            <details className="relative sm:hidden">
              <summary className="btn-ghost cursor-pointer list-none" aria-label="Mai multe acțiuni">Mai multe ⋯</summary>
              <div className="card absolute right-0 top-full z-30 mt-2 flex w-[240px] flex-col items-start gap-3 p-3">
            {demoTools && (
              <>
                <label className="flex items-center gap-2 whitespace-nowrap text-sm text-muted" title="Scanează doar listele în care catalogul are potriviri (marcate cu npm run lists:demo)">
                  <input type="checkbox" checked={mini && !mainDemo} disabled={mainDemo} onChange={(e) => setMini(e.target.checked)} />
                  mini demo
                </label>
                <label className="flex items-center gap-2 whitespace-nowrap text-sm text-muted" title="Încarcă scanarea completă pregătită cu npm run warm și o redă rapid cu păianjenul (câteva secunde, fără internet)">
                  <input type="checkbox" checked={mainDemo} onChange={(e) => setMainDemo(e.target.checked)} />
                  demo principal
                </label>
              </>
            )}
            {canReset && (
              <>
                <button
                  className="btn-ghost"
                  onClick={() => window.confirm("Ștergi listele, potrivirile și cererile organizației? Catalogul rămâne.") && void reset()}
                >
                  Resetează
                </button>
                {demoTools && (
                  <button className="btn-ghost" onClick={resetDemo} title="Încarcă starea pregătită cu npm run warm (potriviri și cereri gata)">Resetează la demo</button>
                )}
              </>
            )}
              </div>
            </details>
          </>
        )}
        {nudge && !scan?.running && !starting && (
          <span className="animate-[popIn_.3s_ease-out] text-sm font-medium text-accent">Catalog nou: caută piesele pe liste →</span>
        )}
        <button
          className={`btn-primary inline-flex items-center gap-2 ${nudge && !scan?.running && !starting ? "scan-nudge" : ""}`}
          onClick={startScan}
          disabled={scan?.running || starting}
        >
          {(scan?.running || starting) && <span className="load-ring !h-3.5 !w-3.5" aria-hidden />}
          {starting ? "Pornesc…" : scan?.running ? (scan.queued ? "În coadă…" : "Scanez…") : "Scanează"}
        </button>
      </div>
      )}


      {spider && (
        <div ref={spiderBox} className="scroll-mt-20">
          <Crawler key={scan!.startedAt} scan={scan!} />
        </div>
      )}

      <div className="grid items-start gap-7 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <div>
          <h1 className="m-0 text-[clamp(30px,5vw,48px)] font-extrabold leading-[1.05]">
            {/* titlul afirmă că sunt bani doar dacă scanarea a găsit potriviri; altfel invită la scanare */}
            {s && s.matches > 0
              ? artist
                ? `${artist} poate avea bani nerevendicați ca autor și interpret`
                : "Labelul poate avea bani nerevendicați în listele din România"
              : artist
                ? `Caută banii nerevendicați ai lui ${artist}`
                : "Caută banii nerevendicați ai labelului în listele din România"}
          </h1>
          <p className="mt-1.5 text-muted">
            {artist
              ? "Partea de interpret (CREDIDAM) și de autor (UCMR-ADA), inclusiv piesele la care apare ca invitat (feat.)."
              : "Partea de producător (UPFR), de interpret (CREDIDAM) și de autor (UCMR-ADA)."}{" "}
            Piese din catalog găsite pe listele publice de fonograme neidentificate.
          </p>
          <div className="mb-1.5 mt-4 text-[clamp(40px,8vw,80px)] font-extrabold leading-none underline decoration-neon decoration-[8px] underline-offset-[10px]">
            {s ? fmtMoney(s.foundLow, s.foundHigh, s.currency) : "—"}
          </div>
          <div className="text-muted">suma totală estimată găsită (orientativă: suma finală o stabilește organismul)</div>
          {s && s.alreadyClaimed > 0 && (
            <p className="mt-2 text-sm text-muted">
              {s.alreadyClaimed} {s.alreadyClaimed === 1 ? "potrivire e" : "potriviri sunt"} în cereri depuse deja (pagina Cereri) și nu intră în sumă.
            </p>
          )}
          <div className="mt-5 grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
            <Kpi value={s?.matches ?? "—"} label="potriviri găsite" link="/potriviri" />
            <Kpi value={s?.pending ?? "—"} label="așteaptă confirmarea ta" link="/confirmare" />
            <Kpi value={s?.expiringSoon ?? "—"} label="expiră în sub 30 de zile" danger={!!s?.expiringSoon} link="/termene" />
            <Kpi value={s ? s.rows.toLocaleString("ro-RO") : "—"} label={`rânduri citite din ${s?.sources ?? 0} liste`} />
          </div>
        </div>

        <div>
          <h2 className="mb-3 mt-0 text-2xl font-extrabold">Surse scanate</h2>
          {byOgc.length > 0 ? (
            <SilkSources
              items={byOgc.map((c) => ({
                key: `${c.country}${c.ogc}`,
                title: <strong>{c.ogc}</strong>,
                sub: <small className="text-muted">{OGC_ROLE[c.ogc] ?? c.country} · {c.matches} potriviri</small>,
                share: max ? c.high / max : 0,
                value: fmtMoney(c.low, c.high, s!.currency),
              }))}
            />
          ) : (
            <p className="text-muted">Nimic încă. Apasă „Scanează”.</p>
          )}
          <p className="mt-2 text-[13px] text-muted">
            <button className="underline" onClick={() => setShowAssumptions((x) => !x)}>Ipoteze de calcul</button> · sume estimate din
            difuzările raportate; suma finală o stabilește organismul la repartizare.
          </p>
          {showAssumptions && <AssumptionsPanel onSaved={bump} readOnly={!canWork} />}
        </div>
      </div>

      {artist && s && s.featAlerts > 0 && (
        <div className="rounded-lg border-[1.5px] border-warn/50 bg-warn/10 px-3.5 py-2.5 text-sm">
          <strong>Atenție:</strong> {artist} apare ca invitat (feat.) pe {s.featAlerts}{" "}
          {s.featAlerts === 1 ? "piesă găsită" : "piese găsite"}, iar partea de interpret nu e revendicată de nimeni.{" "}
          <Link to="/cereri" className="underline">Generează cererea CREDIDAM</Link>
        </div>
      )}

      <section>
        <h2 className="mb-3 mt-0 text-2xl font-extrabold">Ce ai de făcut acum</h2>
        {urgent.length > 0 ? urgent.map((m) => <DeadlineAlert key={m.id} m={m} fmt={fmtMoney} />) : <Empty>Nicio alertă.</Empty>}
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        {canWork && (
        <section>
          <h2 className="mb-1 mt-0 text-2xl font-extrabold">Liste și catalog</h2>
          <CatalogPanel
            onImported={() => {
              bump();
              setNudge(true);
            }}
            onScan={() => void startScan()}
            scanning={!!scan?.running || starting}
          />
          <ListUpload
            busy={!!scan?.running}
            onStarted={poll}
          />
        </section>
        )}

        <section data-no-web className={`flex flex-col rounded-2xl bg-panel p-5 ${spider && !showJournal ? "" : "max-h-[460px]"}`}>
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="m-0 text-lg font-extrabold">
              {spider && (
                <button className="mr-2 text-sm text-muted" onClick={() => setShowJournal((x) => !x)} aria-expanded={showJournal}>
                  {showJournal ? "▾" : "▸"}
                </button>
              )}
              {scan?.running && <span className="mr-2 inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-neon" />}
              Jurnal scanare
            </h2>
            {scan?.progress && (
              <span className="text-sm text-muted">
                <span className="font-mono text-fg"><Counter value={scan.progress.sources} /></span> liste ·{" "}
                <span className="font-mono text-fg"><Counter value={scan.progress.rows} /></span> rânduri citite
              </span>
            )}
          </div>
          <div ref={journal} className={`flex-1 space-y-1.5 overflow-y-auto font-mono text-xs leading-relaxed ${spider && !showJournal ? "hidden" : ""}`}>
            {(scan?.events ?? []).map((e, i) => (
              <div key={i} className={e.kind === "error" ? "text-danger" : e.kind === "found" || e.kind === "done" ? "text-accent" : e.kind === "match" ? "text-ai" : "text-muted"}>
                {e.message}
              </div>
            ))}
            {!scan && <div className="text-muted">Apasă „Scanează” ca să vezi aici ce citește aplicația.</div>}
          </div>
        </section>
      </div>
    </div>
  );
}

const OGC_ROLE: Record<string, string> = {
  "UCMR-ADA": "autori și editori",
  UPFR: "producători de fonograme",
  CREDIDAM: "artiști interpreți",
};

function Kpi({ value, label, danger, link }: { value: React.ReactNode; label: string; danger?: boolean; link?: string }) {
  const inner = (
    <div className="h-full rounded-[14px] bg-panel px-4 py-3.5 transition hover:brightness-[0.98]">
      <b className={`block text-[28px] font-extrabold leading-tight ${danger ? "text-danger" : ""}`}>{value}</b>
      <span className="text-sm text-muted">{label}</span>
    </div>
  );
  return link ? <Link to={link}>{inner}</Link> : inner;
}

/** Un număr care urcă (sau coboară) animat la valoarea nouă, cu separator de mii românesc. */
function Counter({ value, ms = 700 }: { value: number; ms?: number }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const v = Math.round(a + (value - a) * (1 - (1 - t) ** 3));
      setShown(v);
      from.current = v;
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return <>{shown.toLocaleString("ro-RO")}</>;
}


function AssumptionsPanel({ onSaved, readOnly }: { onSaved: () => void; readOnly?: boolean }) {
  const [a, setA] = useState<Assumptions>();
  useEffect(() => {
    api.assumptions().then(setA);
  }, []);
  if (!a) return null;
  const set = (ogc: string, v: string) => setA({ ...a, perHour: { ...a.perHour, [ogc]: Number(v) } });
  const setTv = (ogc: string, v: string) => {
    const next = { ...(a.perHourTv ?? {}) };
    // gol = folosește tariful de radio
    if (v === "") delete next[ogc];
    else next[ogc] = Number(v);
    setA({ ...a, perHourTv: next });
  };
  const input = "mt-1 w-full rounded-md border border-line bg-ink px-2 py-1 font-mono";
  return (
    <div className="mt-4 rounded-lg border border-line p-4">
      <p className="mb-3 text-xs text-muted">
        Când lista nu are sumă, estimăm din orele de difuzare. Valorile sunt ipoteze, nu tarife oficiale. Interval afișat: ×{a.spread[0]}–×{a.spread[1]}.
      </p>
      <div className="mb-1 text-[11px] uppercase tracking-wide text-muted">Radio</div>
      <div className="grid grid-cols-3 gap-3">
        {Object.entries(a.perHour).map(([ogc, v]) => (
          <label key={ogc} className="text-xs">
            <span className="text-muted">{ogc} ({a.currency}/oră)</span>
            <input className={input} type="number" step="0.1" value={v} onChange={(e) => set(ogc, e.target.value)} />
          </label>
        ))}
      </div>
      <div className="mb-1 mt-4 text-[11px] uppercase tracking-wide text-muted">TV și cablu</div>
      <div className="grid grid-cols-3 gap-3">
        {Object.keys(a.perHour).map((ogc) => (
          <label key={ogc} className="text-xs">
            <span className="text-muted">{ogc} ({a.currency}/oră)</span>
            <input
              className={input}
              type="number"
              step="0.1"
              placeholder={`ca la radio (${a.perHour[ogc]})`}
              value={a.perHourTv?.[ogc] ?? ""}
              onChange={(e) => setTv(ogc, e.target.value)}
            />
          </label>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-muted">Rândurile de pe posturi TV sau cablu („Pro Tv International”, listele CREDIDAM „TV”) folosesc tariful TV. Gol = tariful de radio.</p>
      {!readOnly && <button className="btn-ghost mt-3" onClick={() => api.saveAssumptions(a).then(onSaved)}>Salvează ipotezele</button>}
    </div>
  );
}

const RIGHT_LABELS: Record<ListUploadMeta["rightType"], string> = {
  author: "autor",
  producer: "producător",
  performer: "interpret",
  mechanical: "mecanic",
};

/** F3: o listă OGC trasă pe ecran sau aleasă din calculator. Rezerva pentru demo dacă site-ul OGC nu răspunde. */
function ListUpload({ busy, onStarted }: { busy: boolean; onStarted: () => void }) {
  const [seeds, setSeeds] = useState<SourceSeed[]>([]);
  const [meta, setMeta] = useState<ListUploadMeta>({ ogc: "", country: "", rightType: "author" });
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string>();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.seeds().then((s) => {
      setSeeds(s);
      const first = s.find((x) => x.enabled) ?? s[0];
      if (first) setMeta((m) => ({ ...m, ogc: first.ogc, country: first.country, rightType: first.rightType }));
    }).catch(() => {});
  }, []);

  function chooseOgc(ogc: string) {
    const seed = seeds.find((x) => x.ogc === ogc);
    setMeta((m) => ({ ...m, ogc, country: seed?.country ?? m.country, rightType: seed?.rightType ?? m.rightType }));
  }

  async function upload(file?: File) {
    if (!file || busy) return;
    setError(undefined);
    try {
      await api.uploadList(file, meta);
      onStarted();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      if (input.current) input.current.value = "";
    }
  }

  const field = "rounded-lg border border-line bg-ink px-2 py-1.5";
  return (
    <div className="mt-4 rounded-lg border border-line p-4 text-xs">
      <div
        className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed p-5 text-center transition ${over ? "border-accent bg-accent/5" : "border-line hover:border-white/30"} ${busy ? "pointer-events-none opacity-50" : ""}`}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void upload(e.dataTransfer.files?.[0]);
        }}
      >
        <span className="text-sm text-slate-200">{busy ? "Citesc lista…" : "Trage aici lista OGC"}</span>
        <span className="mt-1 text-muted">sau apasă ca s-o alegi · PDF, Excel, CSV sau HTML, max. 30 MB</span>
        {busy && (
          <div className="scan-track mt-3 w-full max-w-xs">
            <div className="scan-bar" />
          </div>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept=".pdf,.xlsx,.xls,.csv,.html,.htm"
        className="hidden"
        onChange={(e) => void upload(e.target.files?.[0])}
      />
      <div className="mt-3 flex flex-wrap items-center gap-2 text-muted">
        <select className={field} value={meta.ogc} onChange={(e) => chooseOgc(e.target.value)} title="Organismul care a publicat lista">
          {seeds.map((s) => <option key={s.id} value={s.ogc}>{s.ogc}</option>)}
        </select>
        <input
          className={`${field} w-14 uppercase`}
          value={meta.country}
          maxLength={2}
          onChange={(e) => setMeta({ ...meta, country: e.target.value.toUpperCase() })}
          title="Țara (cod din 2 litere)"
        />
        <select className={field} value={meta.rightType} onChange={(e) => setMeta({ ...meta, rightType: e.target.value as ListUploadMeta["rightType"] })} title="Tipul de drept">
          {Object.entries(RIGHT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <label className="flex items-center gap-1">
          publicată
          <input className={field} type="date" value={meta.publishedAt ?? ""} onChange={(e) => setMeta({ ...meta, publishedAt: e.target.value || undefined })} />
        </label>
        <input
          className={`${field} min-w-48 flex-1`}
          placeholder="adresa publică a listei (opțional)"
          value={meta.url ?? ""}
          onChange={(e) => setMeta({ ...meta, url: e.target.value || undefined })}
        />
      </div>
      <p className="mt-2 text-muted">Data publicării decide termenul de revendicare. Progresul apare în jurnal.</p>
      {error && <p className="mt-2 text-danger">Încărcare eșuată: {error}</p>}
    </div>
  );
}

function CatalogPanel({ onImported, onScan, scanning }: { onImported: () => void; onScan: () => void; scanning: boolean }) {
  const [count, setCount] = useState<number>();
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok?: CatalogImport; error?: string; errors?: CatalogImport["errors"] }>();
  const { version } = useView();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.catalog().then((c) => setCount(c.length)).catch(() => {});
  }, [version]);

  async function upload(file?: File) {
    if (!file) return;
    setBusy(true);
    setResult(undefined);
    try {
      const ok = await api.importCatalog(file, replace);
      setResult({ ok, errors: ok.errors });
      onImported();
    } catch (e) {
      setResult({ error: (e as Error).message, errors: (e as { errors?: CatalogImport["errors"] }).errors });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="mt-4 rounded-lg border border-line p-4 text-xs">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-muted">Catalog: <span className="font-medium text-slate-200">{count ?? "—"} piese</span></span>
        <a className="underline" href={api.catalogCsvUrl}>descarcă CSV</a>
        <label className="flex items-center gap-1 text-muted">
          <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
          înlocuiește tot catalogul
        </label>
        <button className="btn-ghost" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? "Import…" : "Importă CSV"}
        </button>
        <input ref={input} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
      </div>
      {result?.ok && (
        // pasul următor, chiar aici: fără el nu e evident că piesele trebuie căutate acum pe liste
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-accent/40 bg-accent/5 p-3">
          <span className="text-sm text-accent">
            ✓ {result.ok.imported} piese importate (catalog: {result.ok.total}).
            <span className="block text-xs text-muted">Pasul următor: caută-le pe listele OGC ca să vezi unde au fost difuzate.</span>
          </span>
          <button className="btn-primary scan-nudge ml-auto" disabled={scanning} onClick={onScan}>
            {scanning ? "Scanez…" : "Scanează acum"}
          </button>
        </div>
      )}
      {result?.error && <p className="mt-2 text-danger">Import eșuat: {result.error}</p>}
      {result?.errors && result.errors.length > 0 && (
        <ul className="mt-2 list-disc pl-4 text-warn">
          {result.errors.slice(0, 5).map((e) => <li key={e.line}>linia {e.line}: {e.message}</li>)}
          {result.errors.length > 5 && <li>… încă {result.errors.length - 5}</li>}
        </ul>
      )}
    </div>
  );
}

