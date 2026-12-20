import { Fragment, useEffect, useState, type KeyboardEvent } from "react";
import { api, fmtMoney, type Deadline, type MatchView } from "../api";
import { useView } from "../App";
import { DaysLeft, Empty, RowCell, Score, TrackCell } from "../components/ui";

const STATUS: Record<MatchView["status"], [string, string]> = {
  auto: ["automat", "bg-accent/15 text-accent"],
  confirmed: ["confirmat", "bg-accent/15 text-accent"],
  pending: ["de confirmat", "bg-warn/15 text-warn"],
  rejected: ["respins", "bg-white/5 text-muted"],
};
const STATUS_PLURAL: Record<MatchView["status"], string> = {
  auto: "automate",
  confirmed: "confirmate",
  pending: "de confirmat",
  rejected: "respinse",
};

/** Aceeași piesă pe aceeași listă (ex. „5 Chiperi” difuzată de 2 ori): un singur rând, care se desface la click. */
interface Group {
  key: string;
  items: MatchView[];
}

function groupDuplicates(xs: MatchView[]): Group[] {
  const groups = new Map<string, Group>();
  for (const m of xs) {
    const key = `${m.trackId}|${m.row.sourceId}`;
    const g = groups.get(key);
    if (g) g.items.push(m);
    else groups.set(key, { key, items: [m] });
  }
  return [...groups.values()];
}

/** Litere mici, fără diacritice (ş/ș, ţ/ț) și fără punctuație: „Șoaptă” se găsește tastând „soapta”. */
function norm(s: string): string {
  return s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Tot ce se poate căuta la o potrivire: piesa, artiștii, autorii, ISRC, rândul de pe listă, emisiunea. */
const haystacks = new WeakMap<MatchView, string>();
function haystack(m: MatchView): string {
  let h = haystacks.get(m);
  if (h === undefined) {
    const t = m.track;
    h = norm([
      t.title, t.version, ...t.artists, ...t.featured, ...(t.writers ?? []).map((w) => w.name), t.isrc, t.album,
      m.row.rawTitle, m.row.rawArtist, m.row.rawAuthor, m.row.ref, m.row.program, m.row.broadcaster, m.row.ogc,
    ].filter(Boolean).join(" "));
    haystacks.set(m, h);
  }
  return h;
}

/** Termenul cel mai apropiat din grup; fără date, primul. */
function earliest(ds: Deadline[]): Deadline {
  return ds.filter((d) => d.date).sort((a, b) => a.date!.localeCompare(b.date!))[0] ?? ds[0];
}

export default function Potriviri() {
  const { artist, version } = useView();
  const [rows, setRows] = useState<MatchView[]>([]);
  const [open, setOpen] = useState<string>();
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [ogc, setOgc] = useState("");
  const [search, setSearch] = useState("");
  const [grouped, setGrouped] = useState(true);

  useEffect(() => {
    api.matches(artist).then(setRows);
  }, [artist, version]);

  const ogcs = [...new Set(rows.map((m) => m.row.ogc))].sort();
  const words = norm(search).split(" ").filter(Boolean);
  const shown = rows.filter(
    (m) =>
      (!filter || m.status === filter) &&
      (!ogc || m.row.ogc === ogc) &&
      (words.length === 0 || words.every((w) => haystack(m).includes(w))),
  );
  const filtered = !!(filter || ogc || words.length);
  const groups = grouped ? groupDuplicates(shown) : shown.map((m) => ({ key: m.id, items: [m] }));
  const duplicates = shown.length - groupDuplicates(shown).length;

  const toggleGroup = (key: string) =>
    setOpenGroups((s) => {
      const n = new Set(s);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });

  return (
    <div className="space-y-4">
      <header>
        <h1 className="m-0 text-[clamp(28px,4.5vw,44px)] font-extrabold leading-[1.05]">Potriviri găsite</h1>
        <p className="mb-3 mt-1.5 text-muted">Rândul brut din lista organismului, lângă piesa din catalogul {artist ? "artistului" : "labelului"}. Click pe rând pentru dovezi.</p>
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="search"
            className="min-h-11 w-full rounded-[10px] sm:w-64 border-[1.5px] border-line bg-ink px-3 py-2 text-[15px]"
            placeholder="Caută titlu, artist, autor, ISRC…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select className="min-h-11 rounded-[10px] border-[1.5px] border-line bg-ink px-3 py-2 text-[15px]" value={ogc} onChange={(e) => setOgc(e.target.value)} title="Organismul care a publicat lista">
            <option value="">toate organismele</option>
            {ogcs.map((o) => <option key={o}>{o}</option>)}
          </select>
          <label className="flex items-center gap-2 whitespace-nowrap text-xs text-muted" title="Aceeași piesă de mai multe ori pe aceeași listă apare pe un singur rând">
            <input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} />
            grupează duplicatele{duplicates > 0 && ` (${duplicates})`}
          </label>
          <select className="min-h-11 rounded-[10px] border-[1.5px] border-line bg-ink px-3 py-2 text-[15px]" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">toate</option>
            <option value="auto">automate</option>
            <option value="pending">de confirmat</option>
            <option value="confirmed">confirmate</option>
            <option value="rejected">respinse</option>
          </select>
        </div>
      </header>

      {filtered && rows.length > 0 && (
        <p className="-mt-2 text-xs text-muted">
          {shown.length} din {rows.length} potriviri ·{" "}
          <button className="underline" onClick={() => { setFilter(""); setOgc(""); setSearch(""); }}>arată toate</button>
        </p>
      )}

      {shown.length === 0 ? (
        <Empty>{rows.length === 0 ? "Nicio potrivire. Rulează o scanare din Panou." : "Nicio potrivire pentru filtrele alese."}</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="data data-cards">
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
              {groups.map((g) =>
                g.items.length === 1 ? (
                  <MatchRow key={g.key} m={g.items[0]} open={open === g.items[0].id} onToggle={() => setOpen(open === g.items[0].id ? undefined : g.items[0].id)} />
                ) : (
                  <Fragment key={g.key}>
                    <GroupRow items={g.items} expanded={openGroups.has(g.key)} onToggle={() => toggleGroup(g.key)} />
                    {openGroups.has(g.key) &&
                      g.items.map((m) => (
                        <MatchRow key={m.id} m={m} nested open={open === m.id} onToggle={() => setOpen(open === m.id ? undefined : m.id)} />
                      ))}
                  </Fragment>
                ),
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** ID-urile rândurilor (sau numerele rândurilor, dacă lista n-are ID), primele 4 și restul ca număr. */
function rowIds(items: MatchView[]): string {
  const ids = items.map((m) => m.row.ref ?? (m.row.location.row != null ? `rândul ${m.row.location.row}` : "")).filter(Boolean);
  return (items.some((m) => m.row.ref) ? "ID " : "") + ids.slice(0, 4).join(", ") + (ids.length > 4 ? ` +${ids.length - 4}` : "");
}

/** Rândul se deschide și de la tastatură: Tab ajunge la el, Enter sau Space îl deschide. */
function rowKeys(onToggle: () => void) {
  return {
    tabIndex: 0,
    onKeyDown: (e: KeyboardEvent) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onToggle();
      }
    },
  };
}

function GroupRow({ items, expanded, onToggle }: { items: MatchView[]; expanded: boolean; onToggle: () => void }) {
  const first = items[0];
  const best = items.reduce((a, b) => (b.score > a.score ? b : a));
  const low = items.reduce((s, m) => s + m.estimate.low, 0);
  const high = items.reduce((s, m) => s + m.estimate.high, 0);
  const counts = new Map<MatchView["status"], number>();
  for (const m of items) counts.set(m.status, (counts.get(m.status) ?? 0) + 1);
  return (
    <tr className="cursor-pointer" onClick={onToggle} {...rowKeys(onToggle)} aria-expanded={expanded}>
      <td><TrackCell m={first} /></td>
      <td>
        <div className="flex items-center gap-2">
          <span className="text-muted">{expanded ? "▾" : "▸"}</span>
          <span className="tag bg-white/5 font-mono text-slate-200">× {items.length} rânduri</span>
        </div>
        <div className="mt-1 text-xs text-muted">aceeași piesă de {items.length} ori pe {first.row.ogc}{first.row.period ? `, ${first.row.period}` : ""}</div>
        <div className="mt-0.5 font-mono text-xs text-muted">{rowIds(items)}</div>
      </td>
      <td><Score m={best} /></td>
      <td className="font-mono text-sm">
        {fmtMoney(low, high, first.estimate.currency)}
        <div className="text-xs text-muted">total{items.some((m) => m.estimate.basis === "assumption") ? ", estimare" : ""}</div>
      </td>
      <td><DaysLeft d={earliest(items.map((m) => m.deadline))} /></td>
      <td className="space-y-1">
        {[...counts].map(([st, n]) => (
          <div key={st}>
            <span className={`tag ${STATUS[st][1]}`}>{n === 1 ? STATUS[st][0] : `${n} ${STATUS_PLURAL[st]}`}</span>
          </div>
        ))}
        {items.some((m) => m.priorClaimId) && <div><span className="tag bg-white/5 text-muted">revendicat deja</span></div>}
      </td>
    </tr>
  );
}

function MatchRow({ m, open, onToggle, nested }: { m: MatchView; open: boolean; onToggle: () => void; nested?: boolean }) {
  return (
    <>
      <tr className={`cursor-pointer ${nested ? "bg-white/[0.015]" : ""}`} onClick={onToggle} {...rowKeys(onToggle)} aria-expanded={open}>
        <td className={nested ? "pl-10" : ""}>{nested ? <span className="text-xs text-muted">↳ aceeași piesă</span> : <TrackCell m={m} />}</td>
        <td><RowCell m={m} /></td>
        <td><Score m={m} /></td>
        <td className="font-mono text-sm">
          {fmtMoney(m.estimate.low, m.estimate.high, m.estimate.currency)}
          {m.estimate.basis === "assumption" && <div className="text-xs text-muted">estimare</div>}
        </td>
        <td><DaysLeft d={m.deadline} /></td>
        <td>
          <span className={`tag ${STATUS[m.status][1]}`}>{STATUS[m.status][0]}</span>
          {m.priorClaimId && <div className="mt-1"><span className="tag bg-white/5 text-muted" title="Piesa e într-o cerere depusă deja la acest organism (vezi Cereri)">revendicat deja</span></div>}
        </td>
      </tr>
      {open && (
        <tr className="row-detail">
          <td colSpan={6} className="bg-white/[0.02]">
            <div className="grid gap-6 py-2 text-xs sm:grid-cols-2">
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
    </>
  );
}
