import { useEffect, useRef, useState } from "react";
import { api, fmtMoney, type MatchView } from "../api";
import { useView } from "../App";
import { DaysLeft, Empty, RowCell, Score, TrackCell } from "../components/ui";

/** Tastele nu acționează cât scrii într-un câmp sau ții apăsat Ctrl/Alt/Cmd. */
function typing(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return e.ctrlKey || e.altKey || e.metaKey || !!t?.closest("input, textarea, select, [contenteditable=true]");
}

export default function Confirmare() {
  const { artist, version, bump } = useView();
  const [rows, setRows] = useState<MatchView[]>([]);
  const [active, setActive] = useState(0);
  const busy = useRef(false);
  const cards = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    // piesele revendicate deja printr-o cerere veche nu mai trebuie confirmate
    api.matches(artist, "pending").then((r) => setRows(r.filter((m) => !m.priorClaimId)));
  }, [artist, version]);

  // După o decizie, rândul următor urcă pe același loc; selecția rămâne în listă.
  useEffect(() => {
    setActive((i) => Math.min(i, Math.max(0, rows.length - 1)));
  }, [rows.length]);

  useEffect(() => {
    cards.current[active]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [active]);

  async function act(id: string, ok: boolean) {
    if (busy.current) return;
    busy.current = true;
    try {
      await (ok ? api.confirm(id) : api.reject(id));
      setRows((r) => r.filter((x) => x.id !== id));
      bump();
    } finally {
      busy.current = false;
    }
  }

  /** Toate potrivirile de confirmat ale aceleiași piese din catalog. */
  const sameTrack = (m: MatchView) => rows.filter((x) => x.trackId === m.trackId);

  /** F10.D: aceeași decizie pentru toate rândurile unei piese, cu o singură cerere la server. */
  async function actAll(m: MatchView, ok: boolean) {
    const ids = sameTrack(m).map((x) => x.id);
    if (busy.current || ids.length < 2) return;
    const verb = ok ? "Confirm" : "Resping";
    if (!window.confirm(`${verb} toate cele ${ids.length} potriviri pentru „${m.track.title}”?`)) return;
    busy.current = true;
    try {
      await api.bulk(ids, ok ? "confirm" : "reject");
      const done = new Set(ids);
      setRows((r) => r.filter((x) => !done.has(x.id)));
      bump();
    } finally {
      busy.current = false;
    }
  }

  // Scurtături: Y confirmă, N respinge (cu Shift: toate ale piesei), ↑/↓ (sau K/J) mută selecția.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (typing(e) || rows.length === 0) return;
      const k = e.key.toLowerCase();
      const current = rows[active];
      if ((k === "y" || k === "n") && current) {
        e.preventDefault();
        if (e.repeat) return;
        if (e.shiftKey && sameTrack(current).length > 1) void actAll(current, k === "y");
        else void act(current.id, k === "y");
      } else if (k === "arrowdown" || k === "j") {
        e.preventDefault();
        setActive((i) => Math.min(i + 1, rows.length - 1));
      } else if (k === "arrowup" || k === "k") {
        e.preventDefault();
        setActive((i) => Math.max(i - 1, 0));
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="flex items-end justify-between gap-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Confirmare</h1>
          <p className="mt-1 text-sm text-muted">
            Potriviri cu scor între 60% și 90%. Un om decide: nicio cerere nu pleacă fără confirmare.
          </p>
        </div>
        {rows.length > 0 && (
          <p className="shrink-0 text-xs text-muted">
            <Key>Y</Key> confirm · <Key>N</Key> nu e piesa · <Key>Shift</Key>+ toate ale piesei · <Key>↑</Key>
            <Key>↓</Key> următoarea
          </p>
        )}
      </header>

      {rows.length === 0 ? (
        <Empty>Nimic de confirmat.</Empty>
      ) : (
        <div className="space-y-3">
          {rows.map((m, i) => (
            <div
              key={m.id}
              ref={(el) => {
                cards.current[i] = el;
              }}
              onClick={() => setActive(i)}
              className={`card grid scroll-mt-4 grid-cols-[1fr_1fr_auto] items-start gap-6 p-5 transition ${i === active ? "border-accent/60 ring-1 ring-accent/40" : ""}`}
            >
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
                  <button className="btn-ghost" onClick={() => act(m.id, false)} title="Tasta N">Nu e piesa</button>
                  <button className="btn-primary" onClick={() => act(m.id, true)} title="Tasta Y">Confirm</button>
                </div>
                {sameTrack(m).length > 1 && (
                  <div className="flex flex-col items-end gap-1 text-xs">
                    <button className="text-accent underline decoration-dotted" onClick={() => actAll(m, true)} title="Shift+Y">
                      Confirmă toate {sameTrack(m).length} pentru piesă
                    </button>
                    <button className="text-muted underline decoration-dotted hover:text-slate-200" onClick={() => actAll(m, false)} title="Shift+N">
                      Respinge toate {sameTrack(m).length}
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Key({ children }: { children: React.ReactNode }) {
  return <kbd className="mx-0.5 rounded border border-line bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">{children}</kbd>;
}
