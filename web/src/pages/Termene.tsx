import { useEffect, useState } from "react";
import { api, fmtMoney, type MatchView } from "../api";
import { useView } from "../App";
import { DaysLeft, Empty, RowCell, TrackCell } from "../components/ui";

const BUCKETS: { label: string; test: (d: number | null) => boolean; cls: string }[] = [
  { label: "Sub 30 de zile", test: (d) => d != null && d >= 0 && d < 30, cls: "text-danger" },
  { label: "Sub 90 de zile", test: (d) => d != null && d >= 30 && d < 90, cls: "text-warn" },
  { label: "Mai târziu", test: (d) => d != null && d >= 90, cls: "text-slate-200" },
  { label: "Fără termen (țara nu stinge dreptul)", test: (d) => d == null, cls: "text-muted" },
  { label: "Expirate", test: (d) => d != null && d < 0, cls: "text-muted" },
];

export default function Termene() {
  const { artist, version } = useView();
  const [rows, setRows] = useState<MatchView[]>([]);
  useEffect(() => {
    api.deadlines(artist).then(setRows);
  }, [artist, version]);

  if (rows.length === 0) return <div className="mx-auto max-w-5xl"><Empty>Niciun termen încă.</Empty></div>;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Termene</h1>
        <p className="mt-1 text-sm text-muted">Ordonate după urgență, apoi după valoare. Regulile pe țări sunt în data/deadline-rules.json.</p>
      </header>
      {BUCKETS.map((b) => {
        const items = rows
          .filter((m) => b.test(m.deadline.daysLeft))
          .sort((x, y) => (x.deadline.daysLeft ?? 0) - (y.deadline.daysLeft ?? 0) || y.estimate.high - x.estimate.high);
        if (items.length === 0) return null;
        return (
          <section key={b.label}>
            <h2 className={`mb-2 text-sm font-medium ${b.cls}`}>{b.label} · {items.length}</h2>
            <div className="card overflow-hidden">
              <table className="data">
                <tbody>
                  {items.map((m) => (
                    <tr key={m.id}>
                      <td className="w-24"><DaysLeft d={m.deadline} /></td>
                      <td><TrackCell m={m} /></td>
                      <td><RowCell m={m} /></td>
                      <td className="text-right font-mono text-sm">{fmtMoney(m.estimate.low, m.estimate.high, m.estimate.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}
