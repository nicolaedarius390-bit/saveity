import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, fmtMoney, type Assumptions, type ScanStatus, type Summary } from "../api";
import { useView } from "../App";

export default function Panou() {
  const { artist, version, bump } = useView();
  const [s, setS] = useState<Summary>();
  const [scan, setScan] = useState<ScanStatus>();
  const [crawl, setCrawl] = useState(false);
  const [showAssumptions, setShowAssumptions] = useState(false);
  const timer = useRef<number>(undefined);

  useEffect(() => {
    api.summary(artist).then(setS).catch(() => setS(undefined));
  }, [artist, version]);

  useEffect(() => () => window.clearInterval(timer.current), []);

  async function startScan() {
    await api.scan(crawl);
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
          <button className="btn-ghost" onClick={reset}>Resetează</button>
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
        </section>

        <section className="card flex max-h-[420px] flex-col p-5">
          <h2 className="mb-3 text-sm font-medium text-muted">Jurnal scanare</h2>
          <div className="flex-1 space-y-1.5 overflow-y-auto font-mono text-[11px] leading-relaxed">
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
  return (
    <div className="mt-4 rounded-lg border border-line p-4">
      <p className="mb-3 text-xs text-muted">
        Când lista nu are sumă, estimăm din orele de difuzare. Valorile sunt ipoteze, nu tarife oficiale. Interval afișat: ×{a.spread[0]}–×{a.spread[1]}.
      </p>
      <div className="grid grid-cols-3 gap-3">
        {Object.entries(a.perHour).map(([ogc, v]) => (
          <label key={ogc} className="text-xs">
            <span className="text-muted">{ogc} ({a.currency}/oră)</span>
            <input className="mt-1 w-full rounded-md border border-line bg-ink px-2 py-1 font-mono" type="number" step="0.1" value={v} onChange={(e) => set(ogc, e.target.value)} />
          </label>
        ))}
      </div>
      <button className="btn-ghost mt-3" onClick={() => api.saveAssumptions(a).then(onSaved)}>Salvează ipotezele</button>
    </div>
  );
}
