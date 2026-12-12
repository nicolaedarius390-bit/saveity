import { useEffect, useState } from "react";
import { api, fmtMoney, type Claim, type MatchView } from "../api";
import { useView } from "../App";
import { AiTag, DaysLeft, Empty, TrackCell } from "../components/ui";

export default function Cereri() {
  const { artist, version, bump } = useView();
  const [ready, setReady] = useState<MatchView[]>([]);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([api.matches(artist), api.claims()]).then(([m, c]) => {
      setClaims(c);
      const claimed = new Set(c.filter((x) => !artist || x.holder === artist).flatMap((x) => x.matchIds));
      setReady(m.filter((x) => (x.status === "auto" || x.status === "confirmed") && !claimed.has(x.id)));
    });
  }, [artist, version]);

  async function generate() {
    setBusy(true);
    try {
      await api.createClaims(ready.map((m) => m.id), artist);
      bump();
    } finally {
      setBusy(false);
    }
  }

  const visible = artist ? claims.filter((c) => c.holder === artist) : claims;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Cereri de revendicare</h1>
          <p className="mt-1 text-sm text-muted">
            Câte o cerere pentru fiecare titular și organism. {artist ? "Ca interpret, cererea merge la CREDIDAM (cu mandat)." : "Labelul o depune din contul lui."}
          </p>
        </div>
        <button className="btn-primary" disabled={busy || ready.length === 0} onClick={generate}>
          {busy ? "Generez…" : `Generează ${ready.length} ${ready.length === 1 ? "cerere" : "cereri"}`}
        </button>
      </header>

      {visible.length === 0 ? (
        <Empty>Nicio cerere încă. Confirmă potrivirile, apoi generează.</Empty>
      ) : (
        <div className="grid grid-cols-2 gap-4">
          {visible.map((c) => (
            <ClaimCard key={c.id} c={c} onChange={bump} />
          ))}
        </div>
      )}
    </div>
  );
}

function ClaimCard({ c, onChange }: { c: Claim; onChange: () => void }) {
  const [m, setM] = useState<MatchView>();
  useEffect(() => {
    api.matches().then((all) => setM(all.find((x) => x.id === c.matchIds[0])));
  }, [c]);
  return (
    <div className="card space-y-3 p-5">
      <div className="flex items-start justify-between">
        <div>
          <div className="text-lg font-semibold">{c.ogc} <span className="text-sm font-normal text-muted">{c.country}</span></div>
          <div className="text-xs text-muted">{c.holder} · {c.holderRole} · cotă {c.share}%</div>
        </div>
        <span className={`tag ${c.status === "draft" ? "bg-white/5 text-muted" : "bg-accent/15 text-accent"}`}>{c.status === "draft" ? "ciornă" : c.status === "approved" ? "aprobată" : "exportată"}</span>
      </div>
      {m && <TrackCell m={m} />}
      <div className="flex items-center justify-between text-sm">
        <span className="font-mono">{fmtMoney(c.estimate.low, c.estimate.high, c.estimate.currency)}</span>
        <DaysLeft d={c.deadline} />
      </div>
      {c.coverLetter && (
        <details className="rounded-lg border border-line p-3 text-xs">
          <summary className="cursor-pointer">Scrisoare de însoțire <AiTag /></summary>
          <p className="mt-2 whitespace-pre-wrap text-slate-300">{c.coverLetter}</p>
        </details>
      )}
      <div className="flex gap-2">
        <a className="btn-ghost" href={api.pdfUrl(c.id)} target="_blank" rel="noreferrer">PDF</a>
        {c.status === "draft" && (
          <button className="btn-primary" onClick={() => api.approveClaim(c.id).then(onChange)}>Aprob</button>
        )}
      </div>
    </div>
  );
}
