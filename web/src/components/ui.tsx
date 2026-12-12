import type { Deadline, MatchView } from "../api";

export function Simulat({ show }: { show?: boolean }) {
  if (!show) return null;
  return <span className="tag bg-danger/15 text-danger">Simulat</span>;
}

export function AiTag() {
  return <span className="tag bg-ai/15 text-ai">Generat cu AI</span>;
}

export function Score({ m }: { m: MatchView }) {
  const pct = Math.round(m.score * 100);
  const color = m.score >= 0.9 ? "text-accent" : m.score >= 0.6 ? "text-warn" : "text-danger";
  return (
    <div className="flex items-center gap-2">
      <span className={`font-mono text-sm ${color}`}>{pct}%</span>
      <span className="tag bg-white/5 text-muted">{m.layer === "llm" ? "AI" : m.layer}</span>
    </div>
  );
}

export function DaysLeft({ d }: { d: Deadline }) {
  if (d.daysLeft == null) return <span className="text-xs text-muted" title={d.rule}>fără termen</span>;
  const color = d.daysLeft < 0 ? "text-danger line-through" : d.daysLeft < 30 ? "text-danger" : d.daysLeft < 90 ? "text-warn" : "text-slate-300";
  return (
    <span className={`font-mono text-sm ${color}`} title={`${d.date} · ${d.rule}`}>
      {d.daysLeft < 0 ? "expirat" : `${d.daysLeft} zile`}
    </span>
  );
}

export function TrackCell({ m }: { m: MatchView }) {
  const t = m.track;
  return (
    <div>
      <div className="font-medium">
        {t.title}
        {t.version && <span className="text-muted"> ({t.version})</span>}
      </div>
      <div className="text-xs text-muted">
        {t.artists.join(", ")}
        {t.featured.length > 0 && ` feat. ${t.featured.join(", ")}`} · <span className="font-mono">{t.isrc}</span>
      </div>
    </div>
  );
}

export function RowCell({ m }: { m: MatchView }) {
  const r = m.row;
  return (
    <div>
      <div className="font-mono text-xs">„{r.rawTitle}”{r.rawArtist && ` / ${r.rawArtist}`}</div>
      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
        {r.ogc} {r.country} · {r.broadcaster ?? "—"} {r.period && `· ${r.period}`} <Simulat show={r.simulated} />
      </div>
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="card p-10 text-center text-sm text-muted">{children}</div>;
}
