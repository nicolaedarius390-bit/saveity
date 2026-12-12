import { Fragment, useEffect, useState } from "react";
import { api, fmtMoney, type MatchView } from "../api";
import { useView } from "../App";
import { DaysLeft, Empty, RowCell, Score, TrackCell } from "../components/ui";

const STATUS: Record<MatchView["status"], [string, string]> = {
  auto: ["automat", "bg-accent/15 text-accent"],
  confirmed: ["confirmat", "bg-accent/15 text-accent"],
  pending: ["de confirmat", "bg-warn/15 text-warn"],
  rejected: ["respins", "bg-white/5 text-muted"],
};

export default function Potriviri() {
  const { artist, version } = useView();
  const [rows, setRows] = useState<MatchView[]>([]);
  const [open, setOpen] = useState<string>();
  const [filter, setFilter] = useState("");

  useEffect(() => {
    api.matches(artist).then(setRows);
  }, [artist, version]);

  const shown = rows.filter((m) => !filter || m.status === filter);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <header className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Potriviri</h1>
          <p className="mt-1 text-sm text-muted">Fiecare rând arată de ce l-am legat de piesa din catalog. Click pe rând pentru dovezi.</p>
        </div>
        <select className="rounded-lg border border-line bg-panel px-2 py-1.5 text-sm" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">toate</option>
          <option value="auto">automate</option>
          <option value="pending">de confirmat</option>
          <option value="confirmed">confirmate</option>
          <option value="rejected">respinse</option>
        </select>
      </header>

      {shown.length === 0 ? (
        <Empty>Nicio potrivire. Rulează o scanare din Panou.</Empty>
      ) : (
        <div className="card overflow-hidden">
          <table className="data">
            <thead>
              <tr>
                <th>Piesa din catalog</th>
                <th>Rândul de pe listă</th>
                <th>Scor</th>
                <th>Valoare</th>
                <th>Termen</th>
                <th>Stare</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((m) => (
                <Fragment key={m.id}>
                  <tr className="cursor-pointer" onClick={() => setOpen(open === m.id ? undefined : m.id)}>
                    <td><TrackCell m={m} /></td>
                    <td><RowCell m={m} /></td>
                    <td><Score m={m} /></td>
                    <td className="font-mono text-sm">
                      {fmtMoney(m.estimate.low, m.estimate.high, m.estimate.currency)}
                      {m.estimate.basis === "assumption" && <div className="text-[10px] text-muted">estimare</div>}
                    </td>
                    <td><DaysLeft d={m.deadline} /></td>
                    <td>
                      <span className={`tag ${STATUS[m.status][1]}`}>{STATUS[m.status][0]}</span>
                      {m.priorClaimId && <div className="mt-1"><span className="tag bg-white/5 text-muted" title="Piesa e într-o cerere depusă deja la acest organism (vezi Cereri)">revendicat deja</span></div>}
                    </td>
                  </tr>
                  {open === m.id && (
                    <tr>
                      <td colSpan={6} className="bg-white/[0.02]">
                        <div className="grid grid-cols-2 gap-6 py-2 text-xs">
                          <div>
                            <div className="mb-1 font-medium text-muted">Motive</div>
                            <ul className="list-disc space-y-0.5 pl-4">
                              {m.reasons.map((r, i) => (
                                <li key={i} className={r.startsWith("AI:") ? "text-ai" : ""}>{r}</li>
                              ))}
                            </ul>
                          </div>
                          <div className="space-y-1 text-muted">
                            <div className="font-medium">Dovadă</div>
                            <div className="break-all">{m.row.location.url}</div>
                            <div>{m.row.location.page && `pagina ${m.row.location.page} · `}rândul {m.row.location.row}{m.row.ref && ` · ID ${m.row.ref}`}</div>
                            {m.row.rawAuthor && <div>Autori pe listă: {m.row.rawAuthor}</div>}
                            {m.row.program && <div>Emisiune: {m.row.program}{m.row.broadcaster && ` (${m.row.broadcaster})`}</div>}
                            {m.row.durationSec != null && <div>Durată: {Math.floor(m.row.durationSec / 60)}:{String(m.row.durationSec % 60).padStart(2, "0")} × {m.row.plays ?? 1} difuzări</div>}
                            {m.estimate.assumption && <div>Calcul: {m.estimate.assumption}</div>}
                            <div>Termen: {m.deadline.rule}</div>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
