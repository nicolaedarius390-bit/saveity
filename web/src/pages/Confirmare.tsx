import { useEffect, useRef, useState } from "react";
import { api, fmtMoney, type MatchView } from "../api";
import { useView } from "../App";
import { DaysLeft, Empty, PageTitle, RowCell, Score, TrackCell } from "../components/ui";

/** Tastele nu acționează cât scrii într-un câmp sau ții apăsat Ctrl/Alt/Cmd. */
function typing(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return e.ctrlKey || e.altKey || e.metaKey || !!t?.closest("input, textarea, select, [contenteditable=true]");
}

export default function Confirmare() {
  const { artist, version, bump } = useView();
  const [rows, setRows] = useState<MatchView[]>([]);
  /** cât se încarcă lista nu spunem „Nimic de confirmat”; la eroare o arătăm, nu o listă goală */
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const busy = useRef(false);
  const cards = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    // piesele revendicate deja printr-o cerere veche nu mai trebuie confirmate
    setLoading(true);
    setError(null);
    api
      .matches(artist, "pending")
      .then((r) => setRows(r.filter((m) => !m.priorClaimId)))
      .catch((e: Error) => setError(e.message || "nu am putut încărca lista"))
      .finally(() => setLoading(false));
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
    <div className="space-y-4">
      <PageTitle
        title="Coada de confirmare"
        right={
          rows.length > 0 && (
            <p className="m-0 hidden text-sm text-muted sm:block">
              <Key>Y</Key> confirm · <Key>N</Key> nu e piesa · <Key>Shift</Key>+ toate ale piesei · <Key>↑</Key>
              <Key>↓</Key> următoarea
            </p>
          )
        }
      >
        Potrivirile cu scor sub 90% trec pe la un om înainte de orice cerere. {loading ? "Se încarcă…" : `${rows.length} în așteptare.`}
      </PageTitle>

      {loading && rows.length === 0 ? (
        <Empty>Se încarcă potrivirile de confirmat…</Empty>
      ) : error ? (
        <Empty>Nu am putut încărca lista: {error}. Reîncarcă pagina.</Empty>
      ) : rows.length === 0 ? (
        <Empty>Nimic de confirmat. Toate potrivirile au fost verificate.</Empty>
      ) : (
        rows.map((m, i) => (
          <div
            key={m.id}
            ref={(el) => {
              cards.current[i] = el;
            }}
            onClick={() => setActive(i)}
            className={`glass grid scroll-mt-4 overflow-hidden rounded-2xl border-[1.5px] md:grid-cols-2 ${i === active ? "border-neon ring-2 ring-neon/40" : "border-line"}`}
          >
            <div className="space-y-3 p-5">
              <div className="text-[15px] font-semibold text-muted">Rândul de pe listă</div>
              <RowCell m={m} large />
              {!m.row.simulated && <div className="text-base font-semibold text-fg">din lista publică</div>}
              <div className="text-base font-semibold text-muted">
                Suma estimată: <strong className="text-lg text-fg">{fmtMoney(m.estimate.low, m.estimate.high, m.estimate.currency)}</strong> · termen{" "}
                <span className="[&>span]:text-base">
                  <DaysLeft d={m.deadline} />
                </span>
              </div>
            </div>
            <div className="border-line p-5 md:border-l-[1.5px]">
              <div className="text-[15px] font-semibold text-muted">Piesa din catalog</div>
              <div className="mt-1 flex items-start justify-between gap-3 text-lg">
                <TrackCell m={m} />
                <span className="shrink-0">
                  <Score m={m} />
                </span>
              </div>
              {/* motivele direct în card: bifă pentru ce s-a potrivit, semn de întrebare pentru ce trebuie verificat */}
              <ul className="m-0 mt-3 list-none space-y-1 p-0 text-sm">
                {m.reasons.map((r, j) => {
                  const check = /verific/i.test(r);
                  return (
                    <li key={j} className={`flex gap-2 ${r.startsWith("AI:") ? "text-ai" : ""}`}>
                      <ReasonIcon check={check} />
                      <span>{r}</span>
                    </li>
                  );
                })}
              </ul>
              {m.layer === "llm" && <em className="mt-2 block text-[13px] text-muted">Explicație generată cu AI.</em>}
            </div>
            <div className="flex flex-wrap items-center gap-2.5 border-t-[1.5px] border-line p-4 md:col-span-2">
              <button className="btn-primary" onClick={() => act(m.id, true)} title="Tasta Y">Confirmă potrivirea</button>
              <button className="btn-ghost" onClick={() => act(m.id, false)} title="Tasta N">Nu e piesa noastră</button>
              {sameTrack(m).length > 1 && (
                <>
                  <span className="mx-1 h-6 w-px bg-line" />
                  <button className="btn-ink" onClick={() => actAll(m, true)} title="Shift+Y">
                    Confirmă toate {sameTrack(m).length} pentru piesă
                  </button>
                  <button className="text-sm text-muted underline decoration-dotted hover:text-fg" onClick={() => actAll(m, false)} title="Shift+N">
                    Respinge toate {sameTrack(m).length}
                  </button>
                </>
              )}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

function Key({ children }: { children: React.ReactNode }) {
  return <kbd className="mx-0.5 rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-xs text-fg">{children}</kbd>;
}

/** Bifă (s-a potrivit) sau semn de întrebare (de verificat), în fața fiecărui motiv. */
function ReasonIcon({ check }: { check: boolean }) {
  return check ? (
    <svg className="mt-[3px] h-3.5 w-3.5 shrink-0 text-warn" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-label="de verificat" role="img">
      <circle cx="8" cy="8" r="6.5" strokeWidth="1.6" />
      <path d="M6.3 6.2a1.8 1.8 0 1 1 2.4 1.7c-.5.2-.7.6-.7 1.1" />
      <path d="M8 11.4h.01" />
    </svg>
  ) : (
    <svg className="mt-[3px] h-3.5 w-3.5 shrink-0 text-accent" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 8.5l3.2 3L13 4.5" />
    </svg>
  );
}
