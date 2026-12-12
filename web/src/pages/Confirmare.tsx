import { useEffect, useState } from "react";
import { api, fmtMoney, type MatchView } from "../api";
import { useView } from "../App";
import { DaysLeft, Empty, RowCell, Score, TrackCell } from "../components/ui";

export default function Confirmare() {
  const { artist, version, bump } = useView();
  const [rows, setRows] = useState<MatchView[]>([]);

  useEffect(() => {
    // piesele revendicate deja printr-o cerere veche nu mai trebuie confirmate
    api.matches(artist, "pending").then((r) => setRows(r.filter((m) => !m.priorClaimId)));
  }, [artist, version]);

  async function act(id: string, ok: boolean) {
    await (ok ? api.confirm(id) : api.reject(id));
    setRows((r) => r.filter((x) => x.id !== id));
    bump();
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Confirmare</h1>
        <p className="mt-1 text-sm text-muted">
          Potriviri cu scor între 60% și 90%. Un om decide: nicio cerere nu pleacă fără confirmare.
        </p>
      </header>

      {rows.length === 0 ? (
        <Empty>Nimic de confirmat.</Empty>
      ) : (
        <div className="space-y-3">
          {rows.map((m) => (
            <div key={m.id} className="card grid grid-cols-[1fr_1fr_auto] items-start gap-6 p-5">
              <div className="space-y-3">
                <div>
                  <div className="mb-1 text-[11px] uppercase tracking-wide text-muted">Pe listă</div>
                  <RowCell m={m} />
                </div>
                <div>
                  <div className="mb-1 text-[11px] uppercase tracking-wide text-muted">În catalog</div>
                  <TrackCell m={m} />
                </div>
              </div>
              <ul className="list-disc space-y-1 pl-4 text-xs">
                {m.reasons.map((r, i) => (
                  <li key={i} className={r.startsWith("AI:") ? "text-ai" : "text-slate-300"}>{r}</li>
                ))}
              </ul>
              <div className="flex flex-col items-end gap-3">
                <Score m={m} />
                <div className="font-mono text-sm">{fmtMoney(m.estimate.low, m.estimate.high, m.estimate.currency)}</div>
                <DaysLeft d={m.deadline} />
                <div className="flex gap-2">
                  <button className="btn-ghost" onClick={() => act(m.id, false)}>Nu e piesa</button>
                  <button className="btn-primary" onClick={() => act(m.id, true)}>Confirm</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
