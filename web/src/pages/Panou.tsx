import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, fmtMoney, type Assumptions, type CatalogImport, type ListUploadMeta, type ScanStatus, type SourceSeed, type Summary } from "../api";
import { useView } from "../App";

export default function Panou() {
  const { artist, version, bump } = useView();
  const [s, setS] = useState<Summary>();
  const [scan, setScan] = useState<ScanStatus>();
  const [crawl, setCrawl] = useState(false);
  const [mini, setMini] = useState(true);
  const [showAssumptions, setShowAssumptions] = useState(false);
  const timer = useRef<number>(undefined);

  useEffect(() => {
    api.summary(artist).then(setS).catch(() => setS(undefined));
  }, [artist, version]);

  useEffect(() => () => window.clearInterval(timer.current), []);

  // Jurnalul derulează singur la ultima linie cât vin evenimente noi.
  const journal = useRef<HTMLDivElement>(null);
  useEffect(() => {
    journal.current?.scrollTo({ top: journal.current.scrollHeight, behavior: "smooth" });
  }, [scan?.events.length]);

  async function startScan() {
    await api.scan(crawl, mini);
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
      window.alert(`Starea de demo lipsește: ${(e as Error).message}`);
    }
  }

  async function reset() {
    await api.reset();
    setScan(undefined);
    bump();
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{artist ? `Banii lui ${artist}` : "Bani găsiți pentru label"}</h1>
          <p className="mt-1 text-sm text-muted">
            Piese din catalog găsite pe listele publice de fonograme neidentificate ale organismelor de gestiune colectivă.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 whitespace-nowrap text-xs text-muted">
            <input type="checkbox" checked={crawl} onChange={(e) => setCrawl(e.target.checked)} />
            crawl live pe site-urile OGC
          </label>
          <label className="flex items-center gap-2 whitespace-nowrap text-xs text-muted" title="Scanează doar listele în care catalogul are potriviri (marcate cu npm run lists:demo)">
            <input type="checkbox" checked={mini} onChange={(e) => setMini(e.target.checked)} />
            mini demo
          </label>
          <button className="btn-ghost" onClick={reset}>Resetează</button>
          <button className="btn-ghost" onClick={resetDemo} title="Încarcă starea pregătită cu npm run warm (potriviri și cereri gata)">Resetează la demo</button>
          <button className="btn-primary" onClick={startScan} disabled={scan?.running}>
            {scan?.running ? "Scanez…" : "Scanează"}
          </button>
        </div>
      </header>

      <section className="grid grid-cols-4 gap-4">
        <Stat label="Valoare găsită" value={s ? fmtMoney(s.foundLow, s.foundHigh, s.currency) : "—"} big />
        <Stat label="Potriviri" value={s?.matches ?? "—"} />
        <Stat label="De confirmat" value={s?.pending ?? "—"} warn={!!s?.pending} link="/confirmare" />
        <Stat label="Expiră în < 30 zile" value={s?.expiringSoon ?? "—"} danger={!!s?.expiringSoon} link="/termene" />
      </section>
      {s && s.alreadyClaimed > 0 && (
        <p className="-mt-3 text-xs text-muted">
          {s.alreadyClaimed} {s.alreadyClaimed === 1 ? "potrivire e" : "potriviri sunt"} în cereri depuse deja (pagina Cereri) și nu intră în cifrele de mai sus.
        </p>
      )}

      {artist && s && s.featAlerts > 0 && (
        <div className="card border-warn/40 bg-warn/5 p-4 text-sm">
          <span className="font-medium text-warn">Atenție:</span> {artist} apare ca invitat (feat.) pe {s.featAlerts}{" "}
          {s.featAlerts === 1 ? "piesă găsită" : "piese găsite"}, iar partea de interpret nu e revendicată de nimeni.{" "}
          <Link to="/cereri" className="underline">Generează cererea CREDIDAM</Link>
        </div>
      )}

      <div className="grid grid-cols-3 gap-6">
        <section className="card col-span-2 p-5">
          <h2 className="mb-4 text-sm font-medium text-muted">Pe țări și organisme</h2>
          {s && s.byCountry.length > 0 ? (
            <div className="space-y-3">
              {s.byCountry.map((c) => {
                const max = Math.max(...s.byCountry.map((x) => x.high)) || 1;
                return (
                  <div key={`${c.country}${c.ogc}`}>
                    <div className="mb-1 flex justify-between text-sm">
                      <span>
                        <span className="font-medium">{c.ogc}</span> <span className="text-muted">{c.country} · {c.matches} potriviri</span>
                      </span>
                      <span className="font-mono">{fmtMoney(c.low, c.high, s.currency)}</span>
                    </div>
                    <div className="h-2 rounded-full bg-white/5">
                      <div className="h-2 rounded-full bg-accent/80" style={{ width: `${(c.high / max) * 100}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-muted">Nimic încă. Apasă „Scanează”.</p>
          )}
          <p className="mt-5 text-xs text-muted">
            {s?.sources ?? 0} liste citite · {s?.rows ?? 0} rânduri ·{" "}
            <button className="underline" onClick={() => setShowAssumptions((x) => !x)}>ipoteze de calcul</button>
          </p>
          {showAssumptions && <AssumptionsPanel onSaved={bump} />}
          <CatalogPanel onImported={bump} />
          <ListUpload busy={!!scan?.running} onStarted={poll} />
        </section>

        <section className="card flex max-h-[420px] flex-col p-5">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="text-sm font-medium text-muted">
              {scan?.running && <span className="mr-2 inline-block h-2 w-2 animate-pulse rounded-full bg-accent" />}
              Jurnal scanare
            </h2>
            {scan?.progress && (
              <span className="text-xs text-muted">
                <span className="font-mono text-slate-200"><Counter value={scan.progress.sources} /></span> liste ·{" "}
                <span className="font-mono text-slate-200"><Counter value={scan.progress.rows} /></span> rânduri citite
              </span>
            )}
          </div>
          <div ref={journal} className="flex-1 space-y-1.5 overflow-y-auto font-mono text-[11px] leading-relaxed">
            {(scan?.events ?? []).map((e, i) => (
              <div key={i} className={e.kind === "error" ? "text-danger" : e.kind === "found" || e.kind === "done" ? "text-accent" : e.kind === "match" ? "text-ai" : "text-muted"}>
                {e.message}
              </div>
            ))}
            {!scan && <div className="text-muted">—</div>}
          </div>
        </section>
      </div>
    </div>
  );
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

function Stat(props: { label: string; value: React.ReactNode; big?: boolean; warn?: boolean; danger?: boolean; link?: string }) {
  const inner = (
    <div className="card h-full p-5 transition hover:border-white/20">
      <div className="text-xs uppercase tracking-wide text-muted">{props.label}</div>
      <div className={`mt-2 font-semibold tracking-tight ${props.big ? "text-3xl text-accent" : "text-3xl"} ${props.warn ? "text-warn" : ""} ${props.danger ? "text-danger" : ""}`}>
        {props.value}
      </div>
    </div>
  );
  return props.link ? <Link to={props.link}>{inner}</Link> : inner;
}

function AssumptionsPanel({ onSaved }: { onSaved: () => void }) {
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
      <button className="btn-ghost mt-3" onClick={() => api.saveAssumptions(a).then(onSaved)}>Salvează ipotezele</button>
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

function CatalogPanel({ onImported }: { onImported: () => void }) {
  const [count, setCount] = useState<number>();
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok?: CatalogImport; error?: string; errors?: CatalogImport["errors"] }>();
  const { version } = useView();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/catalog").then((r) => r.json()).then((c: unknown[]) => setCount(c.length)).catch(() => {});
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
        <p className="mt-2 text-accent">
          {result.ok.imported} piese importate, catalog: {result.ok.total}. Apasă „Scanează” ca să le cauți pe liste.
        </p>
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

