import { Link } from "react-router-dom";
import type { Deadline, MatchView } from "../api";

export function Simulat({ show }: { show?: boolean }) {
  if (!show) return null;
  return <span className="tag text-danger">SIMULAT</span>;
}

export function AiTag() {
  return <span className="tag text-ai">Generat cu AI</span>;
}

/** Scorul ca pastilă plină, ca în design: verde = sigur, chihlimbar = de confirmat, roz = slab. */
export function Score({ m }: { m: MatchView }) {
  const pct = Math.round(m.score * 100);
  const bg = m.score >= 0.9 ? "bg-neon text-[#111]" : m.score >= 0.6 ? "bg-amber text-[#111]" : "bg-pink-deep text-[#fff]";
  const layer = m.layer === "llm" ? "AI" : m.layer === "isrc" ? "ISRC" : "fuzzy";
  return (
    <div className="flex items-center gap-2 whitespace-nowrap">
      <span className={`rounded-full px-2.5 py-0.5 text-[13px] font-extrabold ${bg}`}>{pct}%</span>
      <span className="text-xs font-semibold text-muted">{layer}</span>
    </div>
  );
}

export function DaysLeft({ d }: { d: Deadline }) {
  if (d.daysLeft == null) return <span className="text-sm text-muted" title={d.rule}>fără termen</span>;
  const color = d.daysLeft < 0 ? "text-danger line-through" : d.daysLeft < 60 ? "text-danger" : d.daysLeft < 180 ? "text-warn" : "text-fg";
  return (
    <span className={`whitespace-nowrap text-sm font-semibold ${color}`} title={`${d.date} · ${d.rule}`}>
      {d.daysLeft < 0 ? "expirat" : `${d.daysLeft} zile`}
    </span>
  );
}

export function TrackCell({ m }: { m: MatchView }) {
  const t = m.track;
  return (
    <div>
      <div className="font-semibold">
        {t.title}
        {t.version && <span className="font-normal text-muted"> ({t.version})</span>}
      </div>
      <div className="text-[13px] text-muted">
        {t.artists.join(", ")}
        {t.featured.length > 0 && ` feat. ${t.featured.join(", ")}`}
        {t.isrc && (
          <>
            {" · "}
            <span className="font-mono">{t.isrc}</span>
          </>
        )}
      </div>
    </div>
  );
}

/** Rândul brut din lista organismului, în font monospațiat pe fond gri, ca în design. */
/** `large`: varianta mare, pentru cartea din Confirmare. */
export function RowCell({ m, large }: { m: MatchView; large?: boolean }) {
  const r = m.row;
  return (
    <div>
      <span className={`inline-block rounded-md font-mono ${large ? "bg-ink px-2.5 py-1 text-lg font-semibold" : "bg-panel px-1.5 py-0.5 text-[13px]"}`}>
        {r.rawTitle}
        {r.rawArtist && ` / ${r.rawArtist}`}
      </span>
      <div className={`flex flex-wrap items-center gap-1.5 text-muted ${large ? "mt-2 text-base" : "mt-1 text-[13px]"}`}>
        {r.ogc} {r.country} · {r.broadcaster ?? "—"} {r.period && `· ${r.period}`} <RowId m={m} /> <Simulat show={r.simulated} />
      </div>
    </div>
  );
}

/** ID-ul rândului din lista OGC (coloana „ID” la UCMR-ADA); fără coloană ID, numărul rândului din fișier. */
export function RowId({ m }: { m: MatchView }) {
  const r = m.row;
  if (r.ref) return <span className="font-mono" title="ID-ul rândului în lista OGC">· ID {r.ref}</span>;
  if (r.location.row) return <span className="font-mono" title="Lista nu are coloană ID: rândul din fișier">· rândul {r.location.row}</span>;
  return null;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="rounded-2xl bg-panel p-8 text-center text-muted">{children}</div>;
}

/** Titlul de pagină din design: mare, gros, cu descrierea dedesubt. */
export function PageTitle({ title, children, right }: { title: React.ReactNode; children?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <header className="mb-4 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="m-0 text-[clamp(28px,4.5vw,44px)] font-extrabold leading-[1.05]">{title}</h1>
        {children && <p className="mt-1.5 text-muted">{children}</p>}
      </div>
      {right && <div className="flex flex-wrap items-center gap-3">{right}</div>}
    </header>
  );
}

/** Rândul de alertă din design: zilele rămase mari, piesa, organismul, suma și pasul următor. */
export function DeadlineAlert({ m, fmt }: { m: MatchView; fmt: (low: number, high: number, cur: string) => string }) {
  const d = m.deadline.daysLeft;
  const color = d == null ? "text-muted" : d < 0 ? "text-muted" : d <= 120 ? "text-danger" : "text-accent";
  const pending = m.status === "pending";
  return (
    <div className="grid grid-cols-[70px_minmax(0,1fr)] items-center gap-3.5 border-b border-line py-3.5 sm:grid-cols-[90px_minmax(0,1fr)_auto]">
      <div className={`text-3xl font-extrabold leading-none ${color}`}>
        {d == null ? "—" : d < 0 ? "0" : d}
        <small className="block text-[13px] font-semibold text-muted">{d == null ? "fără termen" : d < 0 ? "expirat" : "zile"}</small>
      </div>
      <div className="min-w-0">
        <strong>{m.track.title}</strong> · {m.row.ogc} · {fmt(m.estimate.low, m.estimate.high, m.estimate.currency)}
        <div className="text-sm text-muted">
          {m.deadline.date ? `Se poate revendica până pe ${new Date(m.deadline.date).toLocaleDateString("ro-RO")}` : m.deadline.rule}
          {m.row.simulated && " · SIMULAT"}
        </div>
      </div>
      <Link to={pending ? "/confirmare" : "/cereri"} className={`col-span-2 sm:col-span-1 ${pending ? "btn-ghost" : "btn-ink"}`}>
        {pending ? "Confirmă" : "Pregătește cererea"}
      </Link>
    </div>
  );
}
