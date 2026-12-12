import { useEffect, useState } from "react";
import { api, fmtMoney, type MatchView } from "../api";
import { useView } from "../App";
import { DeadlineAlert, Empty, PageTitle } from "../components/ui";

const BUCKETS: { label: string; test: (d: number | null) => boolean; cls: string }[] = [
  { label: "Sub 30 de zile", test: (d) => d != null && d >= 0 && d < 30, cls: "text-danger" },
  { label: "Sub 90 de zile", test: (d) => d != null && d >= 30 && d < 90, cls: "text-danger" },
  { label: "Mai târziu", test: (d) => d != null && d >= 90, cls: "text-fg" },
  { label: "Fără termen (țara nu stinge dreptul)", test: (d) => d == null, cls: "text-muted" },
  { label: "Expirate", test: (d) => d != null && d < 0, cls: "text-muted" },
];

export default function Termene() {
  const { artist, version } = useView();
  const [rows, setRows] = useState<MatchView[]>([]);
  useEffect(() => {
    api.deadlines(artist).then(setRows);
  }, [artist, version]);

  return (
    <div>
      <PageTitle title="Alerte termene">
        Ai 3 ani de la publicarea listei ca să revendici (Legea 8/1996, art. 159 alin. 3). Ordonate după urgență, apoi după valoare.
      </PageTitle>
      {rows.length === 0 ? (
        <Empty>Niciun termen încă.</Empty>
      ) : (
        BUCKETS.map((b) => {
          const items = rows
            .filter((m) => b.test(m.deadline.daysLeft))
            .sort((x, y) => (x.deadline.daysLeft ?? 0) - (y.deadline.daysLeft ?? 0) || y.estimate.high - x.estimate.high);
          if (items.length === 0) return null;
          return (
            <section key={b.label} className="mt-6">
              <h2 className={`mb-1 mt-0 text-xl font-extrabold ${b.cls}`}>
                {b.label} <span className="font-semibold text-muted">· {items.length}</span>
              </h2>
              {items.map((m) => (
                <DeadlineAlert key={m.id} m={m} fmt={fmtMoney} />
              ))}
            </section>
          );
        })
      )}
    </div>
  );
}
