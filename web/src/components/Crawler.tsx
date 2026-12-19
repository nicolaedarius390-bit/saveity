import * as pdfjs from "pdfjs-dist";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Link } from "react-router-dom";
import { api, fmtMoney, type Replay, type ReplayMatch, type ReplayRow, type ScanStatus, type Track } from "../api";

// F13: păianjenul de pe Panou. Serverul citește o listă în câteva secunde; aici redăm citirea din datele reale:
// pagina listei (PDF randat cu pdf.js, sau tabel desenat la XLSX/CSV/HTML), rândurile potrivite cu poziția lor,
// un fir spre piesa din catalog și unul spre sertarul Auto / La confirmare.

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const CYAN = "#5eead4";
const YELLOW = "#e8ff3a";
const PINK = "#ff1468";
const GREEN = "#12f08c";
/** înălțimea zonei în care stă pagina */
const STAGE_H = 540;
/** PDF-ul se randează mai lat decât zona, ca textul să se citească; „camera” urmărește păianjenul (ca în video). */
const PDF_ZOOM = 1.75;

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Pt {
  x: number;
  y: number;
}
/** Ce știe pagina afișată: cuvintele (pentru picioare) și rândurile potrivite, în pixeli față de colțul paginii. */
interface PageLayout {
  key: string;
  width: number;
  height: number;
  words: Rect[];
  rows: Map<string, Rect>;
}
interface Frame extends Rect {
  id: number;
  color: string;
  /** pagina pe care a fost lăsat; chenarele altei pagini nu se mai desenează */
  key: string;
}
type Phase = "live" | "play" | "final";

/** Sumele mici (sub 10) cu zecimale: o difuzare pe o listă de autori poate valora câțiva cenți. */
function money(e: ReplayMatch["estimate"]): string {
  if (e.high >= 10) return fmtMoney(e.low, e.high, e.currency);
  const f = (x: number) => x.toLocaleString("ro-RO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return f(e.low) === f(e.high) ? `${f(e.low)} ${e.currency}` : `${f(e.low)}–${f(e.high)} ${e.currency}`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const center = (r: Rect): Pt => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const drawerOf = (m: ReplayMatch) => (m.status === "pending" ? "pending" : m.status === "rejected" ? null : "auto");

/** Documentele PDF deschise o singură dată (o listă poate avea 30 MB). */
const pdfDocs = new Map<string, Promise<PDFDocumentProxy>>();
function openPdf(sourceId: string) {
  let p = pdfDocs.get(sourceId);
  if (!p) {
    p = pdfjs.getDocument({ url: api.sourceFileUrl(sourceId), verbosity: 0 }).promise;
    p.catch(() => pdfDocs.delete(sourceId));
    pdfDocs.set(sourceId, p);
  }
  return p;
}

export default function Crawler({ scan }: { scan: ScanStatus }) {
  const ids = scan.sourceIds ?? [];
  const [phase, setPhase] = useState<Phase>(scan.running ? "live" : "play");
  const [replays, setReplays] = useState<Record<string, Replay>>({});
  const [active, setActive] = useState(0);
  const [done, setDone] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [flip, setFlip] = useState<{ from: number; to: number } | null>(null);
  const [layout, setLayout] = useState<PageLayout | null>(null);
  const [cam, setCam] = useState<Pt>({ x: 0, y: 0 });
  const [stageW, setStageW] = useState(0);
  const [target, setTarget] = useState<Pt>({ x: 300, y: 80 });
  const [mode, setMode] = useState<"read" | "match">("read");
  const [frames, setFrames] = useState<Frame[]>([]);
  const [focus, setFocus] = useState<{ row: Rect; match: ReplayMatch } | null>(null);
  const [threads, setThreads] = useState<{ catalog?: [Pt, Pt]; drawer?: [Pt, Pt] }>({});
  const [flying, setFlying] = useState<{ m: ReplayMatch; from: Pt; to: Pt; go: boolean } | null>(null);
  const [drawers, setDrawers] = useState<{ auto: ReplayMatch[]; pending: ReplayMatch[]; rejected: number }>({ auto: [], pending: [], rejected: 0 });
  const [rowsRead, setRowsRead] = useState(0);
  const [catalog, setCatalog] = useState<Track[]>([]);
  const [hot, setHot] = useState<string>();

  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const pageBox = useRef<HTMLDivElement>(null);
  const catBox = useRef<HTMLDivElement>(null);
  const drawerBox = { auto: useRef<HTMLDivElement>(null), pending: useRef<HTMLDivElement>(null) };
  const run = useRef(0);
  /** „demo principal”: aceeași redare, în ritm dublu */
  const pace = scan.demo ? 0.5 : 1;
  const wait = (ms: number) => sleep(ms * pace);
  const layoutRef = useRef<PageLayout | null>(null);
  const waiter = useRef<{ key: string; resolve: (l: PageLayout) => void } | null>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const runningRef = useRef(scan.running);
  runningRef.current = scan.running;
  /** Animația cu logoul (faza live) s-a terminat: logoul țesut și un leagăn stânga-dreapta. Până atunci redarea așteaptă. */
  const introDone = useRef(!scan.running);
  const onIntroDone = () => {
    introDone.current = true;
    if (!runningRef.current && phaseRef.current === "live" && ids.length > 0) void play();
  };

  useEffect(() => {
    api.catalog().then(setCatalog).catch(() => setCatalog([]));
  }, []);

  const docId = phase === "live" ? undefined : ids[active];
  const replay = docId ? replays[docId] : undefined;

  const replaysRef = useRef<Record<string, Replay>>({});
  const loadReplay = useCallback(async (id: string, fresh = false) => {
    if (!fresh && replaysRef.current[id]) return replaysRef.current[id];
    const r = await api.replay(id);
    replaysRef.current = { ...replaysRef.current, [id]: r };
    setReplays(replaysRef.current);
    return r;
  }, []);

  const onLayout = useCallback((l: PageLayout) => {
    layoutRef.current = l;
    setLayout(l);
    if (waiter.current && waiter.current.key === l.key) {
      waiter.current.resolve(l);
      waiter.current = null;
    }
  }, []);

  /** Așteaptă să se deseneze pagina `key` (PDF-ul mare se încarcă în câteva secunde). */
  const waitLayout = (key: string) =>
    new Promise<PageLayout>((resolve) => {
      if (layoutRef.current?.key === key) return resolve(layoutRef.current);
      waiter.current = { key, resolve };
    });

  const addFrame = useCallback((r: Rect, color: string) => {
    const key = layoutRef.current?.key;
    if (!key) return;
    setFrames((fs) => [...fs.slice(-140), { ...r, id: Math.random(), color, key }]);
  }, []);

  /** Un punct din pagină în coordonatele panoului (pentru fire); getBoundingClientRect ține cont și de derulare. */
  const toRoot = (p: Pt): Pt => {
    const a = pageBox.current!.getBoundingClientRect();
    const b = root.current!.getBoundingClientRect();
    return { x: a.left - b.left + p.x, y: a.top - b.top + p.y };
  };
  const elemPt = (el: Element | null | undefined, side: "left" | "right" | "top"): Pt | undefined => {
    if (!el || !root.current) return undefined;
    const a = el.getBoundingClientRect();
    const b = root.current.getBoundingClientRect();
    if (side === "top") return { x: a.left - b.left + a.width / 2, y: a.top - b.top };
    return { x: (side === "left" ? a.left : a.right) - b.left, y: a.top - b.top + a.height / 2 };
  };

  /** Camera: ține punctul `r` în mijlocul zonei vizibile (pagina e mai mare decât zona). */
  const reveal = (r: Rect, l: PageLayout) => {
    const w = stage.current?.clientWidth ?? l.width;
    const clamp = (v: number, max: number) => Math.min(Math.max(0, max), Math.max(0, v));
    setCam({ x: clamp(r.x + r.w / 2 - w / 2, l.width - w), y: clamp(r.y + r.h / 2 - STAGE_H / 2, l.height - STAGE_H) });
  };

  /** Citirea: păianjenul coboară rând cu rând, de sus în jos, până la `toY` (picioarele încadrează cuvintele). */
  async function walk(l: PageLayout, fromY: number, toY: number, x: number, alive: () => boolean) {
    const steps = Math.max(1, Math.min(8, Math.round((toY - fromY) / 110)));
    for (let i = 1; i <= steps && alive(); i++) {
      const y = fromY + ((toY - fromY) * i) / steps;
      reveal({ x, y, w: 0, h: 0 }, l);
      setTarget({ x, y });
      await wait(150);
    }
  }

  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStageW(el.clientWidth));
    ro.observe(el);
    setStageW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  /** O potrivire: păianjenul citește rândul, firul spre catalog, apoi spre sertar, unde cade eticheta. */
  async function onMatch(m: ReplayMatch, l: PageLayout, alive: () => boolean) {
    const row = l.rows.get(m.rowId) ?? { x: l.width * 0.1, y: l.height / 2 - 10, w: l.width * 0.8, h: 20 };
    reveal(row, l);
    setMode("match");
    for (const f of [0.08, 0.4, 0.75, 0.55]) {
      if (!alive()) return;
      setTarget({ x: row.x + row.w * f, y: row.y + row.h / 2 });
      await wait(260);
    }
    if (!alive()) return;
    setFocus({ row, match: m });
    await wait(250);
    // firul 1: spre piesa din catalog
    setHot(m.track.id);
    const item = catBox.current?.querySelector(`[data-track="${CSS.escape(m.track.id)}"]`) as HTMLElement | null;
    if (item && catBox.current) catBox.current.scrollTop = item.offsetTop - catBox.current.clientHeight / 2;
    await wait(120);
    if (!alive()) return;
    const from = toRoot({ x: row.x, y: row.y + row.h / 2 });
    const to = elemPt(item, "right");
    if (to) setThreads({ catalog: [from, to] });
    await wait(650);
    if (!alive()) return;
    // firul 2: spre sertar
    const d = drawerOf(m);
    if (d) {
      const from2 = toRoot({ x: row.x + row.w, y: row.y + row.h / 2 });
      const to2 = elemPt(drawerBox[d].current, "top") ?? from2;
      setThreads((t) => ({ ...t, drawer: [from2, to2] }));
      setFlying({ m, from: from2, to: to2, go: false });
      await wait(30);
      setFlying((f) => (f ? { ...f, go: true } : f));
      await wait(700);
      if (!alive()) return;
      setFlying(null);
      setDrawers((x) => ({ ...x, [d]: [...x[d], m] }));
    } else {
      await wait(500);
      setDrawers((x) => ({ ...x, rejected: x.rejected + 1 }));
    }
    await wait(350);
    setThreads({});
    setFocus(null);
    setHot(undefined);
    setMode("read");
  }

  /** Redarea completă: listă după listă, pagină după pagină, potrivire după potrivire. */
  async function play() {
    const me = ++run.current;
    const alive = () => run.current === me;
    setPhase("play");
    setDone(new Set());
    setDrawers({ auto: [], pending: [], rejected: 0 });
    setThreads({});
    setFocus(null);
    for (let i = 0; i < ids.length && alive(); i++) {
      setActive(i);
      setFrames([]);
      setRowsRead(0);
      const r = await loadReplay(ids[i], true).catch(() => null);
      if (!alive()) return;
      if (!r) {
        setDone((s) => new Set(s).add(ids[i]));
        continue;
      }
      let prev = 0;
      for (const p of r.pages) {
        if (!alive()) return;
        if (p - prev > 1) {
          // paginile fără potriviri trec doar ca număr
          setFlip({ from: prev + 1, to: p });
          await wait(900);
        }
        setFlip(null);
        setFrames([]);
        setCam({ x: 0, y: 0 });
        if (layoutRef.current?.key !== `${r.source.id}:${p}`) {
          layoutRef.current = null;
          setLayout(null);
        }
        setPage(p);
        const l = await waitLayout(`${r.source.id}:${p}`);
        if (!alive()) return;
        setRowsRead(Math.round((r.rowCount * (p - 0.5)) / r.pageCount));
        // potrivirile paginii, în ordinea în care apar de sus în jos
        const rowY = (m: ReplayMatch) => l.rows.get(m.rowId)?.y ?? l.height / 2;
        const here = r.matches.filter((m) => r.rows.find((x) => x.id === m.rowId)?.page === p).sort((a, b) => rowY(a) - rowY(b));
        const x = l.width * 0.3;
        let y = 20;
        setTarget({ x, y });
        for (const m of here) {
          if (!alive()) return;
          await walk(l, y, rowY(m), x, alive);
          await onMatch(m, l, alive);
          y = rowY(m);
        }
        await walk(l, y, l.height - 20, x, alive);
        prev = p;
      }
      if (!alive()) return;
      if (prev < r.pageCount) {
        setFlip({ from: prev + 1, to: r.pageCount });
        await wait(700);
        setFlip(null);
      }
      setRowsRead(r.rowCount);
      setDone((s) => new Set(s).add(ids[i]));
      await wait(400);
    }
    if (alive()) setPhase("final");
  }

  /** Sari la rezultate: toate listele citite, toate potrivirile în sertare. */
  async function skip() {
    const me = ++run.current;
    const all = await Promise.all(ids.map((id) => loadReplay(id).catch(() => null)));
    if (run.current !== me) return;
    const ms = all.flatMap((r) => r?.matches ?? []);
    setDrawers({
      auto: ms.filter((m) => drawerOf(m) === "auto"),
      pending: ms.filter((m) => drawerOf(m) === "pending"),
      rejected: ms.filter((m) => m.status === "rejected").length,
    });
    setDone(new Set(ids));
    setThreads({});
    setFocus(null);
    setFlying(null);
    setFlip(null);
    setHot(undefined);
    setMode("read");
    setPhase("final");
  }

  // Cât rulează scanarea nu desenăm nimic inventat: arătăm doar ce raportează serverul (jurnalul și contorul).
  // Redarea cu pagini și potriviri pornește când scanarea s-a terminat și rezultatele există.
  useEffect(() => {
    if (!scan.running) return;
    run.current++;
    introDone.current = false;
    setPhase("live");
    setFrames([]);
    layoutRef.current = null;
    setLayout(null);
  }, [scan.running]);

  // Scanarea s-a terminat: redăm citirea cu potrivirile. Dacă listele s-au citit mai repede decât animația cu logoul,
  // redarea pornește abia când animația se termină (onIntroDone).
  useEffect(() => {
    if (!scan.running && ids.length > 0 && (phaseRef.current !== "live" || introDone.current)) void play();
    return () => {
      run.current++;
    };
  }, [scan.running, ids.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => {
    const r = replay;
    const shown = drawers.auto.filter((m) => r?.matches.some((x) => x.id === m.id)).length + drawers.pending.filter((m) => r?.matches.some((x) => x.id === m.id)).length;
    return { rows: phase === "live" ? scan.progress?.rows ?? 0 : rowsRead, matches: shown };
  }, [replay, drawers, rowsRead, phase, scan.progress?.rows]);

  const total = drawers.auto.length + drawers.pending.length;
  const focusRows = replay ? new Map(replay.rows.map((r) => [r.id, r])) : new Map<string, ReplayRow>();

  return (
    <section className="crawler relative overflow-hidden rounded-2xl border border-[#2a3340] bg-(--crawler-bg) text-[#e7ecf2]">
      {/* filele: o listă per filă */}
      <div className="flex items-center gap-2 overflow-x-auto border-b border-[#1d2530] px-4 py-2.5">
        <span className="mr-2 flex items-center gap-2 whitespace-nowrap font-mono text-xs uppercase tracking-widest text-[#7c8794]">
          <SpiderIcon /> crawler
        </span>
        {ids.length === 0 && <span className="font-mono text-xs text-[#7c8794]">caut liste…</span>}
        {ids.map((id, i) => {
          const r = replays[id];
          const isActive = id === docId && phase !== "final";
          // în faza live, listele din sourceIds sunt deja citite de server
          const read = done.has(id) || phase === "live";
          const st = read ? "citită" : isActive ? "în curs" : "urmează";
          return (
            <span
              key={id}
              className={`whitespace-nowrap rounded-md border px-2.5 py-1 font-mono text-[11px] transition ${
                isActive ? "border-[#5eead4] text-[#5eead4]" : read ? "border-[#12f08c]/50 text-[#12f08c]" : "border-[#2a3340] text-[#7c8794]"
              }`}
              title={r?.source.url}
            >
              {read ? "✓ " : isActive ? "● " : ""}
              {r ? shortName(r) : `lista ${i + 1}`} · {st}
            </span>
          );
        })}
      </div>

      <div ref={root} className="relative grid grid-cols-[200px_minmax(0,1fr)_240px] gap-0">
        {/* stânga: catalogul */}
        <div className="border-r border-[#1d2530]">
          <div className="px-3 pb-1 pt-3 font-mono text-[11px] uppercase tracking-widest text-[#7c8794]">Catalog · {catalog.length}</div>
          <div ref={catBox} className="relative overflow-y-auto px-2 pb-3" style={{ height: STAGE_H - 28 }}>
            {catalog.map((t) => (
              <div
                key={t.id}
                data-track={t.id}
                className={`truncate rounded px-2 py-[3px] text-[11px] leading-tight transition ${
                  hot === t.id ? "bg-[#e8ff3a] font-bold text-[#111]" : "text-[#8b96a3]"
                }`}
              >
                {t.title} <span className={hot === t.id ? "" : "text-[#55606c]"}>· {t.artists.join(", ")}</span>
              </div>
            ))}
          </div>
        </div>

        {/* centru: pagina + păianjenul */}
        <div ref={stage} className="relative overflow-hidden" style={{ height: STAGE_H }}>
          <div
            className="absolute left-0 top-0 transition-[transform,opacity] duration-[600ms] ease-out"
            style={{ transform: `translate(${-cam.x}px, ${-cam.y}px)`, opacity: phase === "final" ? 0.22 : 1, width: replay?.pdf ? undefined : "100%" }}
          >
            <div ref={pageBox} className="relative">
              {replay && stageW > 0 && (replay.pdf ? (
                <PdfPage key={`${replay.source.id}:${page}`} sourceId={replay.source.id} page={page} rows={replay.rows} width={stageW * PDF_ZOOM} onLayout={onLayout} />
              ) : (
                <TablePage key={`${replay.source.id}:${page}`} replay={replay} page={page} onLayout={onLayout} />
              ))}
              {/* chenarele lăsate de picioare */}
              {frames.filter((f) => f.key === layout?.key).map((f) => (
                <div
                  key={f.id}
                  className="pointer-events-none absolute rounded-[2px] border animate-[frameIn_.25s_ease-out]"
                  style={{ left: f.x - 1, top: f.y - 1, width: f.w + 2, height: f.h + 2, borderColor: f.color, boxShadow: `0 0 6px ${f.color}55` }}
                />
              ))}
              {focus && <FocusBox row={focus.row} m={focus.match} cells={focusRows.get(focus.match.rowId)} />}
              {layout && phase !== "final" && (
                <Spider target={target} color={mode === "match" ? YELLOW : CYAN} words={layout.words} onLand={(r) => addFrame(r, modeRef.current === "match" ? (Math.random() < 0.5 ? YELLOW : GREEN) : Math.random() < 0.6 ? PINK : CYAN)} />
              )}
            </div>
          </div>
          {phase === "live" && (
            <>
              <LogoWeave onDone={onIntroDone} />
              <LoadBanner scan={scan} />
              <LiveLog scan={scan} />
            </>
          )}
          {!layout && phase === "play" && (
            <div className="absolute inset-0 grid place-items-center font-mono text-xs text-[#7c8794]">
              {replay ? "deschid pagina…" : "încarc lista…"}
            </div>
          )}
          {flip && (
            <div className="absolute inset-0 grid place-items-center bg-(--crawler-bg)/80 backdrop-blur-[2px]">
              <div className="text-center font-mono">
                <div className="text-[11px] uppercase tracking-widest text-[#7c8794]">pagini fără potriviri</div>
                <div className="mt-1 text-3xl font-bold text-[#5eead4]">
                  <FlipCounter from={flip.from} to={flip.to} />
                </div>
              </div>
            </div>
          )}
          {phase === "final" && (
            <div className="absolute inset-0 grid place-items-center">
              <div className="rounded-xl border border-[#2a3340] bg-(--crawler-bg)/90 px-6 py-5 text-center">
                <div className="text-3xl font-extrabold">{total} {total === 1 ? "potrivire" : "potriviri"}</div>
                <div className="mt-1 text-sm text-[#8b96a3]">
                  din {ids.length} {ids.length === 1 ? "listă" : "liste"} · {drawers.pending.length} de confirmat
                  {drawers.rejected > 0 && ` · ${drawers.rejected} respinse`}
                </div>
                <button className="btn-ghost mt-4 !border-[#2a3340] !text-[#e7ecf2]" onClick={() => void play()}>↻ Reia animația</button>
              </div>
            </div>
          )}
        </div>

        {/* dreapta: sertarele */}
        <div className="flex flex-col gap-3 border-l border-[#1d2530] p-3" style={{ height: STAGE_H }}>
          <Drawer refEl={drawerBox.auto} title="Auto" hint="ISRC sau scor mare" color={GREEN} items={drawers.auto} to="/potriviri" />
          <Drawer refEl={drawerBox.pending} title="La confirmare" hint="le decizi tu" color={YELLOW} items={drawers.pending} to="/confirmare" />
        </div>

        {/* firele și eticheta care zboară spre sertar */}
        <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
          {threads.catalog && <Thread a={threads.catalog[0]} b={threads.catalog[1]} color={YELLOW} />}
          {threads.drawer && <Thread a={threads.drawer[0]} b={threads.drawer[1]} color={PINK} />}
        </svg>
        {flying && (
          <div
            className="pointer-events-none absolute z-10 max-w-[200px] -translate-x-1/2 -translate-y-1/2 truncate rounded-md bg-[#e8ff3a] px-2 py-1 text-[11px] font-bold text-[#111] shadow-[0_0_18px_#e8ff3a88] transition-all duration-700 ease-in-out"
            style={{ left: flying.go ? flying.to.x : flying.from.x, top: flying.go ? flying.to.y + 24 : flying.from.y, opacity: flying.go ? 0.6 : 1, transitionDuration: `${700 * pace}ms` }}
          >
            {flying.m.track.title} · {money(flying.m.estimate)}
          </div>
        )}
      </div>

      {/* bara de jos: contor, LIVE, sari la rezultate */}
      <div className="flex flex-wrap items-center gap-3 border-t border-[#1d2530] px-4 py-2.5">
        <span className="rounded-full border border-[#5eead4]/50 px-3 py-1 font-mono text-xs text-[#5eead4]">
          {replay ? `${replay.source.ogc} ${shortName(replay)}` : "—"} · {counts.rows.toLocaleString("ro-RO")}
          {replay ? ` / ${replay.rowCount.toLocaleString("ro-RO")}` : ""} rânduri · {counts.matches} {counts.matches === 1 ? "potrivire" : "potriviri"}
          {replay?.source.simulated && <span className="ml-2 rounded bg-[#ff1468] px-1 text-[10px] font-bold text-white">SIMULAT</span>}
        </span>
        <span className={`flex items-center gap-1.5 font-mono text-xs ${phase === "final" ? "text-[#7c8794]" : "text-[#ff1468]"}`}>
          <i className={`inline-block h-2 w-2 rounded-full ${phase === "final" ? "bg-[#55606c]" : "animate-pulse bg-[#ff1468]"}`} /> LIVE
        </span>
        <span className="font-mono text-xs text-[#7c8794]">
          {phase === "live" ? "citesc listele…" : phase === "play" ? `pagina ${page}${replay ? ` din ${replay.pageCount}` : ""}` : "gata"}
        </span>
        <span className="flex-1" />
        {phase !== "final" && (
          <button className="btn-primary !min-h-8 !py-1 text-xs" onClick={() => void skip()} disabled={scan.running}>
            Sari la rezultate
          </button>
        )}
      </div>
    </section>
  );
}

/** Faza live: ultimele mesaje reale ale scanării, cu contorul de rânduri. */
/**
 * Sus, peste mini-joc: arată limpede că se încarcă ceva. Titlul „Se încarcă listele OGC”, o bară care alunecă,
 * procentul, listele și rândurile citite, de cât timp rulează și pasul curent.
 */
function LoadBanner({ scan }: { scan: ScanStatus }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const started = scan.startedAt ? Date.parse(scan.startedAt) : NaN;
  const secs = Number.isFinite(started) ? Math.max(0, Math.floor((now - started) / 1000)) : null;
  const lists = scan.progress?.sources ?? scan.sourceIds?.length ?? 0;
  const rows = scan.progress?.rows ?? 0;
  const last = scan.events[scan.events.length - 1];
  const step = last?.message ?? (scan.queued ? "aștept să se elibereze worker-ul…" : "pornesc scanarea…");
  // ce face acum, în cuvinte simple; listele mari durează minute, deci spunem că merge și că se poate pleca de pe pagină
  const title = scan.queued
    ? "În coadă, pornesc imediat"
    : /potriv|catalog|Claude/i.test(last?.message ?? "")
      ? "Potrivesc listele cu catalogul"
      : "Se încarcă listele OGC";
  const quiet = last ? Math.floor((now - Date.parse(last.at)) / 1000) : secs ?? 0;
  // procentul vine de la server, pe etape; între două actualizări urcă lin până la el
  const target = typeof scan.percent === "number" ? Math.max(0, Math.min(100, scan.percent)) : null;
  const [pct, setPct] = useState(target ?? 0);
  useEffect(() => {
    if (target === null) return;
    let raf = 0;
    const tick = () => {
      setPct((p) => {
        const next = p + (target - p) * 0.12;
        if (Math.abs(target - next) < 0.2) return target;
        raf = requestAnimationFrame(tick);
        return next;
      });
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return (
    <div role="status" aria-live="polite" className="pointer-events-none absolute inset-x-0 top-0 bg-gradient-to-b from-(--crawler-bg) via-(--crawler-bg)/85 to-transparent px-6 pb-6 pt-4 font-mono">
      <div className="flex items-center gap-3">
        <span className="load-ring" aria-hidden />
        <span className="text-[13px] font-bold uppercase tracking-[0.18em] text-[#e7ecf2]" style={{ textShadow: `0 0 8px ${GREEN}66` }}>
          {title}<span className="load-dots" aria-hidden />
        </span>
        {target !== null && (
          <span className="text-[22px] font-bold leading-none tabular-nums" style={{ color: GREEN, textShadow: `0 0 10px ${GREEN}88` }}>
            {Math.floor(pct)}%
          </span>
        )}
        <span className="ml-auto whitespace-nowrap text-xs text-[#9aa4b0]">
          <b className="text-[#e7ecf2]">{lists}</b> {lists === 1 ? "listă" : "liste"} · <b className="text-[#e7ecf2]">{rows.toLocaleString("ro-RO")}</b> rânduri
          {secs !== null && <> · {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}</>}
        </span>
      </div>
      <div className="scan-track mt-2.5 !h-[5px]">
        {target !== null && (
          // partea încărcată: plină, verde-roz; peste ea alunecă în continuare bara care arată că lucrează
          <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${pct}%`, background: `linear-gradient(90deg, ${PINK}, ${GREEN})`, boxShadow: `0 0 8px ${GREEN}88` }} />
        )}
        <div className="scan-bar" />
      </div>
      <div className="mt-2 truncate text-[11px] text-[#c4ccd5]">{step}</div>
      {/* un singur rând, ca să nu intre peste logo */}
      <div className="mt-1 truncate text-[11px] text-[#7c8794]" title="Scanarea merge pe server: poți schimba pagina sau închide tabul, rezultatele te așteaptă aici.">
        {quiet >= 8 ? `încă lucrez (pasul ăsta durează de ${quiet} s) · ` : ""}scanarea merge pe server: poți închide tabul
      </div>
    </div>
  );
}

function LiveLog({ scan }: { scan: ScanStatus }) {
  const events = scan.events.slice(-4);
  const color = (k: string) => (k === "error" ? PINK : k === "found" || k === "extract" ? GREEN : k === "match" ? YELLOW : "#8b96a3");
  return (
    // jos, peste animația cu logoul: doar ultimele mesaje reale
    <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col justify-end gap-1 bg-gradient-to-t from-(--crawler-bg) via-(--crawler-bg)/90 to-transparent px-6 pb-5 pt-14 font-mono text-xs">
      {events.map((e, i) => (
        <div key={`${e.at}-${i}`} className="truncate animate-[popIn_.3s_ease-out]" style={{ opacity: 0.35 + (0.65 * (i + 1)) / events.length }}>
          <span style={{ color: color(e.kind) }}>{e.kind.padEnd(7)}</span> <span className="text-[#c4ccd5]">{e.message}</span>
        </div>
      ))}
      {events.length === 0 && <div className="text-[#7c8794]">pornesc scanarea…</div>}
      <div className="mt-2 text-[11px] text-[#55606c]">potrivirile se calculează la final; apoi păianjenul arată unde le-a găsit în fiecare listă</div>
    </div>
  );
}

// ——— cât se încarcă fișierele: păianjenul țese logoul, apoi atârnă de un singur fir ———

/** Conturul exterior al fiecărei pete din logo (alfa > prag), de la stânga la dreapta, în pixelii imaginii. */
function traceLogo(img: HTMLImageElement): Pt[][] {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (!g) return [];
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, w, h).data;
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 3] > 110;
  const label = new Int32Array(w * h).fill(-1);
  const comps: { id: number; start: [number, number]; n: number; minX: number }[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!on(x, y) || label[y * w + x] >= 0) continue;
      const id = comps.length;
      const stack: [number, number][] = [[x, y]];
      let n = 0;
      let minX = x;
      label[y * w + x] = id;
      while (stack.length) {
        const [px, py] = stack.pop()!;
        n++;
        minX = Math.min(minX, px);
        for (const [qx, qy] of [[px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]])
          if (on(qx, qy) && label[qy * w + qx] < 0) {
            label[qy * w + qx] = id;
            stack.push([qx, qy]);
          }
      }
      comps.push({ id, start: [x, y], n, minX });
    }
  // urmărire Moore pe marginea fiecărei pete
  const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  return comps
    .filter((k) => k.n > 60)
    .sort((a, b) => a.minX - b.minX)
    .map((k) => {
      const inK = (x: number, y: number) => on(x, y) && label[y * w + x] === k.id;
      let [x, y] = k.start;
      let dir = 6;
      const pts: Pt[] = [{ x, y }];
      for (let guard = 0; guard < 20000; guard++) {
        let found = false;
        for (let i = 0; i < 8; i++) {
          const nd = (dir + 6 + i) % 8;
          const nx = x + DIRS[nd][0];
          const ny = y + DIRS[nd][1];
          if (inK(nx, ny)) {
            x = nx;
            y = ny;
            dir = nd;
            found = true;
            break;
          }
        }
        if (!found || (x === k.start[0] && y === k.start[1])) break;
        pts.push({ x, y });
      }
      // un punct la ~4 px din imagine
      const out = [pts[0]];
      for (const p of pts) {
        const q = out[out.length - 1];
        if (Math.hypot(p.x - q.x, p.y - q.y) >= 4) out.push(p);
      }
      out.push(pts[0]);
      return out;
    });
}

const HANG = 115;
/** gravitația pendulului, în px/s² (perioada pe un fir de 115 px: ~2,3 s) */
const GRAV = 900;
/** peste viteza asta (px/s) cursorul rupe firele; sub ea doar le împinge */
const CUT_SPEED = 320;
/** viața cursorului, cât ia o mușcătură (min, max), cât se reface pe secundă */
const MAX_HP = 100;
const BITE: [number, number] = [18, 28];
const REGEN = 6;
/** după cât timp revine singur (s) și cât e ferit de mușcături după ce revine (s) */
const RESPAWN_TIME = 3;
const SAFE_TIME = 1.5;
/**
 * viața păianjenului: cât ia o lovitură (click pe el), de câte ori mai mult când e descoperit (imediat după ce a sărit),
 * cât se reface pe secundă, cât stă K.O., cât trebuie între două lovituri (s) și cât de aproape trebuie să fie clickul (px)
 */
const SPIDER_HP = 120;
const HIT: [number, number] = [9, 15];
const OPEN_MULT = 2;
const SPIDER_REGEN = 4;
const KO_TIME = 4;
const HIT_COOLDOWN = 0.3;
const HIT_RADIUS = 30;

type WeaveMode = "weave" | "toHang" | "hang" | "hunt" | "repair" | "down";
interface WeaveRun {
  c: number;
  /** indicii punctelor din contur, în ordinea în care le parcurge */
  path: number[];
}
interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  c: string;
}

/**
 * Animația de așteptare (faza live), o singură dată pe scanare:
 * 1) păianjenul coboară pe un fir și țese conturul fiecărei litere din logo (firul nou strălucește verde, apoi se stinge);
 * 2) se lasă sub logo pe un fir și se leagănă (pendul cu frecare mică, cu un impuls când leagănul scade);
 * 3) cu mouse-ul în chenar: mișcat încet, cursorul împinge firele (elastic); mișcat repede, le rupe. Păianjenul se
 *    înfurie, se apropie cu picioarele din față ridicate și sare să muște cursorul;
 * 4) când mouse-ul iese, repară bucățile rupte (cea mai apropiată întâi) și se lasă iar pe fir.
 * Și păianjenul are viață: click pe el îl lovește (dublu imediat după ce a sărit). La 0 cade K.O. câteva secunde,
 * apoi se ridică cu viața plină și se întoarce la treabă.
 * Redarea potrivirilor pornește (onDone) după un leagăn complet cu logoul întreg și fără mouse în chenar.
 */
function LogoWeave({ onDone }: { onDone: () => void }) {
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const box = useRef<HTMLDivElement>(null);
  const web = useRef<SVGSVGElement>(null);
  const logo = useRef<HTMLImageElement>(null);
  const [ready, setReady] = useState(false);
  /** păianjenul apare doar după ce a fost așezat deasupra primei litere */
  const [spawned, setSpawned] = useState(false);
  // obiecte modificate pe loc la fiecare cadru; păianjenul le citește direct
  const ctl = useRef<SpiderCtl>({ speed: SPEED, heading: null, pos: { x: 0, y: 0 } }).current;
  const target = useRef<Pt>({ x: 0, y: 0 }).current;
  const footholds = useRef<Rect[]>([]).current;
  const contours = useRef<Pt[][]>([]);

  useEffect(() => {
    const img = logo.current!;
    const init = () => {
      try {
        contours.current = traceLogo(img);
      } catch {
        contours.current = [];
      }
      if (contours.current.length > 0) setReady(true);
      else doneRef.current(); // fără contur nu avem ce țese: redarea nu mai așteaptă
    };
    img.onerror = () => doneRef.current();
    if (img.complete && img.naturalWidth) init();
    else img.onload = init;
  }, []);

  useEffect(() => {
    if (!ready) return;
    const el = box.current!;
    const img = logo.current!;
    const W = el.clientWidth;
    const H = el.clientHeight;
    const dispW = Math.min(W * 0.82, 760);
    const sc = dispW / img.naturalWidth;
    // logoul stă puțin mai jos, sub bannerul „Se încarcă listele”
    const lb = { x: (W - dispW) / 2, y: H * 0.24, w: dispW, h: img.naturalHeight * sc };
    Object.assign(img.style, { left: `${lb.x}px`, top: `${lb.y}px`, width: `${dispW}px`, opacity: "0" });
    const L = contours.current.map((c) => c.map((p) => ({ x: lb.x + p.x * sc, y: lb.y + p.y * sc })));
    // elasticitatea: fiecare punct al conturului e un arc (deplasare + viteză) legat de vecinii lui
    const D = L.map((c) => c.map(() => ({ x: 0, y: 0, vx: 0, vy: 0 })));
    /** starea fiecărui fir (între punctele k și k+1): 0 netesut, 1 întreg, 2 rupt */
    const seg = L.map((c) => new Uint8Array(c.length - 1));
    /** când a fost țesut firul (pentru strălucirea firului nou) */
    const born = L.map((c) => new Float32Array(c.length - 1));
    const P = (c: number, i: number): Pt => ({ x: L[c][i].x + D[c][i].x, y: L[c][i].y + D[c][i].y });

    // punctul de prindere al firului: marginea de jos a logoului, cât mai aproape de mijloc
    const cx = lb.x + lb.w / 2;
    const score = (p: Pt) => Math.abs(p.x - cx) - p.y * 0.6;
    let ak = 0;
    let ai = 0;
    L.forEach((c, k) => c.forEach((p, i) => score(p) < score(L[ak][ai]) && ((ak = k), (ai = i))));
    const anchor = L[ak][ai];

    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const sparks: Spark[] = [];
    const texts: { x: number; y: number; text: string; c: string; t: number }[] = [];
    const burst = (x: number, y: number, n: number, cols: string[], sp = 150) => {
      for (let i = 0; i < n; i++) {
        const a = rnd(0, 7);
        const v = rnd(sp * 0.3, sp);
        sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rnd(0.4, 0.9), c: cols[i % cols.length] });
      }
    };
    const say = (x: number, y: number, text: string, c: string) => texts.push({ x, y, text, c, t: 0 });

    // cursorul are viață: mușcăturile îi iau din ea; la 0 moare și revine la click sau singur după câteva secunde
    const mouse = { x: 0, y: 0, px: 0, py: 0, inside: false, left: -9, speed: 0, hp: MAX_HP, dead: false, diedAt: 0, safeUntil: 0, hitAt: -9 };
    /** cursorul e în chenar și e viu: doar atunci rupe firele și e vânat */
    const present = () => mouse.inside && !mouse.dead;
    const die = () => {
      Object.assign(mouse, { hp: 0, dead: true, diedAt: clock, left: clock });
      shake = 0.6;
      burst(mouse.x, mouse.y, 40, [PINK, YELLOW, "#e7ecf2"], 260);
      say(mouse.x, mouse.y - 30, "K.O.", PINK);
    };
    const respawn = () => {
      Object.assign(mouse, { hp: MAX_HP, dead: false, safeUntil: clock + SAFE_TIME, px: mouse.x, py: mouse.y });
      burst(mouse.x, mouse.y, 24, [GREEN, CYAN], 180);
      say(mouse.x, mouse.y - 24, "înapoi!", GREEN);
    };
    // păianjenul are și el viață: click pe el îl lovește
    const foe = { hp: SPIDER_HP, hitAt: -9, lastClick: -9, downAt: 0, wasWeaving: false };
    const knockOut = () => {
      const sp = ctl.pos;
      foe.wasWeaving = mode === "weave";
      if (foe.wasWeaving && run) runs.push({ c: run.c, path: run.path.slice(rj) }); // ce n-a apucat să țese rămâne de țesut
      descending = false;
      setMode("down");
      foe.downAt = clock;
      burst(sp.x, sp.y, 40, [CYAN, GREEN, YELLOW, "#ffffff"], 280);
      say(sp.x, sp.y - 34, "K.O.!", YELLOW);
      // cade de pe fir, până jos în chenar
      Object.assign(target, { x: sp.x, y: Math.max(sp.y, H - 40) });
    };
    const attack = () => {
      if (mode === "down" || clock - foe.lastClick < HIT_COOLDOWN) return;
      foe.lastClick = clock;
      const sp = ctl.pos;
      const dx = sp.x - mouse.x;
      const dy = sp.y - mouse.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d > HIT_RADIUS) {
        burst(mouse.x, mouse.y, 5, ["#7c8794"], 70);
        return;
      }
      // descoperit: imediat după ce a sărit (a mușcat sau a ratat) și se retrage
      const open = mode === "hunt" && atk.phase === "recoil";
      const dmg = Math.round(rnd(HIT[0], HIT[1]) * (open ? OPEN_MULT : 1));
      foe.hp = Math.max(0, foe.hp - dmg);
      foe.hitAt = clock;
      ctl.hurt = true;
      burst(sp.x, sp.y, open ? 22 : 12, [CYAN, "#ffffff", YELLOW], open ? 260 : 200);
      say(sp.x, sp.y - 30, `-${dmg}`, open ? YELLOW : CYAN); // lovitura dublă se vede doar prin culoare (galben) și scântei mai multe
      if (foe.hp <= 0) return knockOut();
      // lovitura îl aruncă înapoi
      if (mode === "hunt") atk = { ...atk, phase: "recoil", t: 0, rx: sp.x + (dx / d) * 70, ry: sp.y + (dy / d) * 70 };
      else if (mode === "hang") om += (dx < 0 ? -1 : 1) * 1.6;
    };
    const onDown = (e: PointerEvent) => {
      if (mouse.dead) return respawn();
      Object.assign(mouse, local(e));
      attack();
    };
    function local(e: PointerEvent): Pt {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    const onMove = (e: PointerEvent) => {
      const p = local(e);
      if (!mouse.inside) {
        mouse.px = p.x;
        mouse.py = p.y;
        mouse.inside = true;
      }
      mouse.x = p.x;
      mouse.y = p.y;
    };
    const onLeave = () => {
      mouse.inside = false;
      mouse.left = clock;
      mouse.speed = 0;
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("pointercancel", onLeave);
    el.addEventListener("pointerdown", onDown);

    let mode: WeaveMode = "weave";
    let clock = 0;
    /** primul drum: coboară pe fir din marginea de sus */
    let descending = true;
    let runs: WeaveRun[] = L.map((c, k) => ({ c: k, path: c.map((_, i) => i) }));
    let run: WeaveRun | null = null;
    let rj = 0; // până unde e legat firul
    let rpi = 0; // ținta, puțin în fața păianjenului
    let approach = true;
    // pendulul: unghiul față de verticală, viteza unghiulară, lungimea firului (elastic)
    let th = 0;
    let om = 0;
    let len = HANG;
    let lenV = 0;
    let turns = 0;
    let signaled = false;
    let atk = { phase: "stalk" as "stalk" | "lunge" | "recoil", t: 0, wait: 1, tx: 0, ty: 0, rx: 0, ry: 0 };
    let shake = 0;

    const setMode = (m: WeaveMode) => {
      mode = m;
      Object.assign(ctl, { raised: [], tuck: 1, angry: false, out: false, heading: null });
      if (m === "weave" || m === "repair") {
        ctl.speed = m === "weave" ? SPEED : 650;
        run = null;
      } else if (m === "toHang") ctl.speed = 700;
      else if (m === "hang") {
        Object.assign(ctl, { speed: 4000, tuck: 0.75 }); // urmărește firul îndeaproape
        th = 0.15;
        om = 1.3; // se împinge o dată într-o parte
        len = HANG;
        lenV = 0;
        turns = 0;
      } else if (m === "hunt") {
        Object.assign(ctl, { speed: 520, tuck: 0.85, angry: true });
        atk = { phase: "stalk", t: 0, wait: rnd(0.5, 1.1), tx: 0, ty: 0, rx: 0, ry: 0 };
      } else if (m === "down") Object.assign(ctl, { speed: 1100, tuck: 0.45, out: true });
    };

    const deadRuns = (): WeaveRun[] => {
      const out: WeaveRun[] = [];
      seg.forEach((s, c) => {
        let k = 0;
        while (k < s.length) {
          if (s[k] !== 2) {
            k++;
            continue;
          }
          const a = k;
          while (k < s.length && s[k] === 2) k++;
          const path: number[] = [];
          for (let i = a; i <= k; i++) path.push(i);
          out.push({ c, path });
        }
      });
      return out;
    };
    /** după țesut sau reparat: dacă s-a rupt ceva între timp, repară; altfel se lasă pe fir */
    const afterWeave = () => {
      runs = deadRuns();
      setMode(runs.length ? "repair" : "toHang");
    };

    /** Merge pe bucata curentă și leagă firul în urma lui. Întoarce true când nu mai are ce țese. */
    const follow = (): boolean => {
      const sp = ctl.pos;
      if (!run) {
        if (!runs.length) return true;
        // cea mai apropiată bucată; o poate lua și de la coadă
        let bi = 0;
        let bd = Infinity;
        let rev = false;
        runs.forEach((r, i) => {
          const a = P(r.c, r.path[0]);
          const b = P(r.c, r.path[r.path.length - 1]);
          const da = Math.hypot(a.x - sp.x, a.y - sp.y);
          const db = Math.hypot(b.x - sp.x, b.y - sp.y);
          if (da < bd) [bd, bi, rev] = [da, i, false];
          if (db < bd) [bd, bi, rev] = [db, i, true];
        });
        run = runs.splice(bi, 1)[0];
        if (rev) run.path.reverse();
        rj = 0;
        rpi = 0;
        approach = true;
      }
      const path = run.path;
      if (approach) {
        const p = P(run.c, path[0]);
        Object.assign(target, p);
        if (Math.hypot(sp.x - p.x, sp.y - p.y) < 10) {
          approach = false;
          if (descending) {
            descending = false;
            ctl.heading = null;
          }
        }
        return false;
      }
      while (rpi < path.length - 1) {
        const q = P(run.c, path[rpi]);
        if (Math.hypot(sp.x - q.x, sp.y - q.y) > 32) break;
        rpi++;
      }
      // firul se leagă cu câteva puncte în urma țintei: în colțuri păianjenul taie drumul
      const end = P(run.c, path[path.length - 1]);
      const atEnd = rpi >= path.length - 1 && Math.hypot(sp.x - end.x, sp.y - end.y) < 10;
      const upTo = atEnd ? path.length - 1 : Math.max(0, rpi - 4);
      for (; rj < upTo; rj++) {
        const k = Math.min(path[rj], path[rj + 1]);
        if (seg[run.c][k] !== 1) {
          seg[run.c][k] = 1;
          born[run.c][k] = clock;
        }
      }
      Object.assign(target, P(run.c, path[rpi]));
      if (atEnd) run = null;
      return false;
    };

    const crosses = (p1: Pt, p2: Pt, p3: Pt, p4: Pt) => {
      const d = (p2.x - p1.x) * (p4.y - p3.y) - (p2.y - p1.y) * (p4.x - p3.x);
      if (!d) return false;
      const u = ((p3.x - p1.x) * (p4.y - p3.y) - (p3.y - p1.y) * (p4.x - p3.x)) / d;
      const v = ((p3.x - p1.x) * (p2.y - p1.y) - (p3.y - p1.y) * (p2.x - p1.x)) / d;
      return u >= 0 && u <= 1 && v >= 0 && v <= 1;
    };

    /** Cursorul: repede rupe firele pe care le taie, încet le împinge din cale. */
    const cursor = (dt: number) => {
      if (!present()) return;
      const a = { x: mouse.px, y: mouse.py };
      const b = { x: mouse.x, y: mouse.y };
      const moved = Math.hypot(b.x - a.x, b.y - a.y);
      mouse.speed = moved / Math.max(dt, 1e-3);
      if (mouse.speed > CUT_SPEED && moved > 1) {
        seg.forEach((s, c) => {
          for (let k = 0; k < s.length; k++) {
            if (s[k] !== 1) continue;
            const p = P(c, k);
            const q = P(c, k + 1);
            if (!crosses(a, b, p, q)) continue;
            s[k] = 2;
            for (const i of [k, k + 1]) {
              D[c][i].vx += ((b.x - a.x) / moved) * 140;
              D[c][i].vy += ((b.y - a.y) / moved) * 140;
            }
            burst((p.x + q.x) / 2, (p.y + q.y) / 2, 4, ["#c8fff4", CYAN], 90);
          }
        });
      } else {
        D.forEach((dd, c) =>
          dd.forEach((d, i) => {
            const p = P(c, i);
            const dist = Math.hypot(p.x - b.x, p.y - b.y);
            if (dist > 34 || dist < 0.1) return;
            const w = (1 - dist / 34) ** 2 * 5200 * dt;
            d.vx += ((p.x - b.x) / dist) * w;
            d.vy += ((p.y - b.y) / dist) * w;
          }),
        );
      }
      mouse.px = b.x;
      mouse.py = b.y;
    };

    /** Vânătoarea: se apropie la ~110 px cu picioarele din față ridicate, apoi sare spre unde era cursorul. */
    const hunt = (dt: number) => {
      const sp = ctl.pos;
      const dx = mouse.x - sp.x;
      const dy = mouse.y - sp.y;
      const d = Math.hypot(dx, dy) || 1;
      atk.t += dt;
      if (atk.phase === "stalk") {
        Object.assign(ctl, { speed: 520, raised: [0, 4], heading: Math.atan2(dy, dx) });
        Object.assign(target, d > 120 ? { x: mouse.x - (dx / d) * 110, y: mouse.y - (dy / d) * 110 } : sp);
        if (atk.t > atk.wait && d < 190) {
          atk = { ...atk, phase: "lunge", t: 0, tx: mouse.x, ty: mouse.y };
          Object.assign(ctl, { raised: [], speed: 3200 });
          Object.assign(target, { x: mouse.x, y: mouse.y });
        }
      } else if (atk.phase === "lunge") {
        ctl.heading = Math.atan2(atk.ty - sp.y, atk.tx - sp.x);
        const reached = Math.hypot(atk.tx - sp.x, atk.ty - sp.y) < 6;
        if (d < 24 && clock < mouse.safeUntil) {
          say(mouse.x, mouse.y - 22, "scut", CYAN);
          atk = { ...atk, phase: "recoil", t: 0, rx: sp.x - (dx / d) * 90, ry: sp.y - (dy / d) * 90 };
        } else if (d < 24) {
          const dmg = Math.round(rnd(BITE[0], BITE[1]));
          mouse.hp = Math.max(0, mouse.hp - dmg);
          mouse.hitAt = clock;
          shake = 0.45;
          burst(mouse.x, mouse.y, 16, [PINK, YELLOW], 200);
          say(mouse.x, mouse.y - 22, `-${dmg}`, PINK);
          if (mouse.hp <= 0) die();
          atk = { ...atk, phase: "recoil", t: 0, rx: sp.x - (dx / d) * 90, ry: sp.y - (dy / d) * 90 };
        } else if (reached || atk.t > 0.5) {
          say(sp.x, sp.y - 26, "ratat", "#7c8794");
          atk = { ...atk, phase: "recoil", t: 0, rx: sp.x - (dx / d) * 60, ry: sp.y - (dy / d) * 60 };
        }
      } else {
        Object.assign(ctl, { speed: 900, heading: Math.atan2(dy, dx) });
        Object.assign(target, { x: atk.rx, y: atk.ry });
        if (atk.t > 0.45) atk = { ...atk, phase: "stalk", t: 0, wait: rnd(0.5, 1.2) };
      }
    };

    /** Elasticitatea firelor: arc spre locul lui + legătura cu vecinii, doar pe firele întregi. */
    const physics = (dt: number) => {
      const sp = ctl.pos;
      const onThread = mode === "hang" || mode === "hunt" || mode === "toHang";
      const A = P(ak, ai);
      const pull = onThread ? { x: sp.x - A.x, y: sp.y - A.y } : null;
      const pullN = pull ? Math.hypot(pull.x, pull.y) || 1 : 1;
      const tension = mode === "hang" ? 650 + 300 * om * om + Math.max(0, len - HANG) * 14 : onThread ? 500 : 0;
      for (let c = 0; c < L.length; c++) {
        const d = D[c];
        const s = seg[c];
        const n = d.length;
        for (let i = 0; i < n; i++) {
          const p = d[i];
          const left = i > 0 && s[i - 1] === 1;
          const right = i < n - 1 && s[i] === 1;
          // capăt rupt, fără niciun fir întreg: atârnă
          const loose = !left && !right && ((i > 0 && s[i - 1] === 2) || (i < n - 1 && s[i] === 2));
          const k = loose ? 14 : 120;
          let fx = -k * p.x - 5 * p.vx;
          let fy = -k * p.y - 5 * p.vy + (loose ? 260 : 0);
          if (left) {
            fx += 45 * (d[i - 1].x - p.x);
            fy += 45 * (d[i - 1].y - p.y);
          }
          if (right) {
            fx += 45 * (d[i + 1].x - p.x);
            fy += 45 * (d[i + 1].y - p.y);
          }
          const bx = L[c][i].x;
          const by = L[c][i].y;
          if (mode === "weave" || mode === "repair") {
            // greutatea păianjenului: firul din jurul lui se lasă spre el
            const dist = Math.hypot(sp.x - bx, sp.y - by);
            if (dist < 50) {
              const w = (1 - dist / 50) ** 2;
              fx += (sp.x - bx) * 9 * w;
              fy += (sp.y - by) * 9 * w + 600 * w;
            }
          }
          if (pull) {
            // tensiunea firului trage logoul spre păianjen
            const dist = Math.hypot(bx - anchor.x, by - anchor.y);
            if (dist < 70) {
              const w = (1 - dist / 70) ** 2;
              fx += (pull.x / pullN) * tension * w;
              fy += (pull.y / pullN) * tension * w;
            }
          }
          p.vx += fx * dt;
          p.vy += fy * dt;
        }
        for (const p of d) {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
        }
      }
    };

    const update = (dt: number) => {
      const sp = ctl.pos;
      if (present() && mode !== "weave" && mode !== "hunt" && mode !== "down") setMode("hunt");
      if (!present() && mode === "hunt" && clock - mouse.left > 0.5) afterWeave();

      footholds.length = 0;
      if (mode === "weave" || mode === "repair") {
        // picioarele se prind de firele întregi
        seg.forEach((s, c) => {
          for (let k = 0; k < s.length; k += 2) if (s[k] === 1) footholds.push({ ...P(c, k), w: 0, h: 0 });
        });
        if (follow()) {
          if (mode === "repair") {
            burst(lb.x + lb.w / 2, lb.y + lb.h / 2, 30, [GREEN, CYAN, "#c8fff4"], 220);
            say(lb.x + lb.w / 2, lb.y - 14, "pânză nouă ✓", GREEN);
            setMode("toHang");
          } else afterWeave();
        }
      } else if (mode === "toHang") {
        const A = P(ak, ai);
        Object.assign(target, { x: A.x, y: A.y + HANG });
        ctl.heading = Math.atan2(A.y - sp.y, A.x - sp.x);
        if (Math.hypot(sp.x - target.x, sp.y - target.y) < 8) setMode("hang");
      } else if (mode === "hang") {
        // pendul: θ'' = −(g/L)·sin θ − frecare·θ'
        const k = GRAV / HANG;
        const before = om;
        om += (-k * Math.sin(th) - 0.12 * om) * dt;
        if (Math.sign(before) !== Math.sign(om) && before !== 0) turns++;
        th += om * dt;
        // când leagănul scade sub ~17°, păianjenul se mai împinge puțin în sensul mișcării
        const amp = Math.acos(Math.max(-1, 1 - (0.5 * om * om) / k - (1 - Math.cos(th))));
        if (amp < 0.3) om += Math.sign(om || 1) * 0.9 * dt;
        // firul ca un elastic: se lungește jos, unde leagănul e mai rapid
        const eq = HANG * (1 + 0.07 * om * om);
        lenV += (-55 * (len - eq) - 4.5 * lenV) * dt;
        len += lenV * dt;
        const A = P(ak, ai);
        Object.assign(target, { x: A.x + Math.sin(th) * len, y: A.y + Math.cos(th) * len });
        ctl.heading = Math.atan2(A.y - sp.y, A.x - sp.x); // capul spre fir, se ține de el
        // un leagăn complet (dreapta, apoi stânga), logoul întreg: redarea poate începe
        if (turns >= 2 && !signaled) {
          signaled = true;
          doneRef.current();
        }
      } else if (mode === "down") {
        // K.O.: stă jos cu picioarele strânse, apoi se ridică cu viața plină
        if (clock - foe.downAt > KO_TIME) {
          foe.hp = SPIDER_HP;
          burst(sp.x, sp.y, 24, [PINK, YELLOW], 200);
          say(sp.x, sp.y - 30, "s-a ridicat!", PINK);
          if (foe.wasWeaving) setMode("weave");
          else afterWeave();
        }
      } else hunt(dt);
    };

    const P2 = (p: Pt) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    const draw = (now: number) => {
      const sp = ctl.pos;
      // firele întregi: cele proaspete verzi, cele vechi la culoarea mătăsii
      const paths = ["", "", ""];
      seg.forEach((s, c) => {
        for (let k = 0; k < s.length; k++) {
          if (s[k] !== 1) continue;
          const age = clock - born[c][k];
          paths[age < 0.7 ? 0 : age < 1.6 ? 1 : 2] += `M${P2(P(c, k))}L${P2(P(c, k + 1))}`;
        }
      });
      // firele rupte: două capete care atârnă
      let loose = "";
      seg.forEach((s, c) => {
        for (let k = 0; k < s.length; k++) {
          if (s[k] !== 2) continue;
          const p = P(c, k);
          const q = P(c, k + 1);
          const sw = Math.sin(now * 0.004 + k) * 3;
          loose += `M${P2(p)}Q${P2({ x: p.x + (q.x - p.x) * 0.3, y: p.y + 4 })} ${P2({ x: p.x + (q.x - p.x) * 0.25 + sw, y: p.y + 9 })}`;
          loose += `M${P2(q)}Q${P2({ x: q.x + (p.x - q.x) * 0.3, y: q.y + 4 })} ${P2({ x: q.x + (p.x - q.x) * 0.25 - sw, y: q.y + 9 })}`;
        }
      });
      let threads = "";
      if (descending) threads += `M${sp.x.toFixed(1)},0L${P2(sp)}`;
      if (run && !approach) threads += `M${P2(P(run.c, run.path[rj]))}L${P2(sp)}`;
      if (mode === "hang" || mode === "hunt" || mode === "toHang") {
        // firul de care atârnă se curbează puțin în sens opus mișcării, ca un elastic tras
        const A = P(ak, ai);
        const n = Math.hypot(sp.x - A.x, sp.y - A.y) || 1;
        const bend = mode === "hang" ? -om * 9 - lenV * 0.02 : 0;
        const m = { x: (A.x + sp.x) / 2 - ((sp.y - A.y) / n) * bend, y: (A.y + sp.y) / 2 + ((sp.x - A.x) / n) * bend };
        threads += `M${P2(A)}Q${P2(m)} ${P2(sp)}`;
      }
      let fx = "";
      for (const s of sparks) fx += `<circle cx="${s.x.toFixed(1)}" cy="${s.y.toFixed(1)}" r="1.8" fill="${s.c}" opacity="${Math.max(0, s.life / 0.9).toFixed(2)}"/>`;
      for (const t of texts)
        fx += `<text x="${t.x.toFixed(1)}" y="${(t.y - t.t * 30).toFixed(1)}" fill="${t.c}" opacity="${Math.max(0, 1 - t.t / 1.1).toFixed(2)}" text-anchor="middle" font-family="ui-monospace,Consolas,monospace" font-size="14" font-weight="700" style="filter:drop-shadow(0 0 6px ${t.c})">${t.text}</text>`;
      if (mouse.inside) {
        // cursorul nostru (cel al sistemului e ascuns); tremură și se înroșește când e mușcat
        const j = shake > 0 ? 5 : 0;
        const x = mouse.x + rnd(-j, j);
        const y = mouse.y + rnd(-j, j);
        const hit = shake > 0;
        const arrow = "M0 0L0 17L4.5 13L8 20L10.5 19L7 12L12.5 12Z";
        const mono = `font-family="ui-monospace,Consolas,monospace" text-anchor="middle"`;
        if (mouse.dead) {
          // mort: cursor gri, culcat, cu numărătoarea până revine
          const left = Math.max(1, Math.ceil(RESPAWN_TIME - (clock - mouse.diedAt)));
          fx += `<path transform="translate(${x.toFixed(1)},${y.toFixed(1)}) rotate(115 6 10)" d="${arrow}" fill="#3b4450" stroke="#07090d" stroke-width="1.5"/>`;
          fx += `<text x="${mouse.x.toFixed(1)}" y="${(mouse.y + 38).toFixed(1)}" fill="${PINK}" ${mono} font-size="11" font-weight="700">click ca să revii · ${left}</text>`;
        } else {
          // după ce revine clipește cât e ferit de mușcături
          const safe = clock < mouse.safeUntil;
          const blink = safe && Math.floor(clock * 10) % 2 === 0 ? 0.35 : 1;
          fx += `<path transform="translate(${x.toFixed(1)},${y.toFixed(1)})" d="${arrow}" opacity="${blink}" fill="${hit ? PINK : "#e7ecf2"}" stroke="#07090d" stroke-width="1.5" style="filter:drop-shadow(0 0 ${hit ? 7 : 2}px ${hit ? PINK : safe ? CYAN : "#000"})"/>`;
          if (mouse.speed > CUT_SPEED) fx += `<circle cx="${mouse.x}" cy="${mouse.y}" r="10" fill="none" stroke="${PINK}" opacity=".35"/>`;
        }
        // bara de viață, sub cursor
        const k = mouse.hp / MAX_HP;
        const hc = k > 0.6 ? GREEN : k > 0.3 ? YELLOW : PINK;
        const bx = mouse.x - 12;
        const by = mouse.y + 24;
        fx += `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="40" height="5" rx="2.5" fill="#1d2530" stroke="#07090d"/>`;
        if (k > 0) fx += `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${(40 * k).toFixed(1)}" height="5" rx="2.5" fill="${hc}" style="filter:drop-shadow(0 0 3px ${hc})"/>`;
        fx += `<text x="${(bx + 46).toFixed(1)}" y="${(by + 5).toFixed(1)}" fill="${hc}" font-family="ui-monospace,Consolas,monospace" font-size="9">${Math.ceil(mouse.hp)}</text>`;
      }
      // bara de viață a păianjenului, deasupra lui (când a fost lovit, când vânează sau e K.O.)
      if (foe.hp < SPIDER_HP || mode === "hunt" || mode === "down") {
        const k = foe.hp / SPIDER_HP;
        const fc = mode === "down" ? "#5b6673" : k > 0.6 ? CYAN : k > 0.3 ? YELLOW : PINK;
        const bx = sp.x - 22;
        const by = sp.y - 34;
        fx += `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="44" height="5" rx="2.5" fill="#1d2530" stroke="#07090d"/>`;
        if (k > 0) fx += `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${(44 * k).toFixed(1)}" height="5" rx="2.5" fill="${fc}" style="filter:drop-shadow(0 0 3px ${fc})"/>`;
        if (mode === "down") {
          const left = Math.max(1, Math.ceil(KO_TIME - (clock - foe.downAt)));
          fx += `<text x="${sp.x.toFixed(1)}" y="${(by - 6).toFixed(1)}" fill="${YELLOW}" font-family="ui-monospace,Consolas,monospace" font-size="11" font-weight="700" text-anchor="middle">K.O. · ${left}</text>`;
        }
      }
      if (web.current)
        web.current.innerHTML =
          `<g fill="none" stroke-linecap="round" stroke-linejoin="round">` +
          `<path d="${paths[2]}" stroke="#c8fff4" stroke-width="1.3" opacity=".85" style="filter:drop-shadow(0 0 3px ${CYAN})"/>` +
          `<path d="${paths[1]}" stroke="#9dffd6" stroke-width="1.4" opacity=".9" style="filter:drop-shadow(0 0 3px ${GREEN})"/>` +
          `<path d="${paths[0]}" stroke="${GREEN}" stroke-width="1.6" style="filter:drop-shadow(0 0 4px ${GREEN})"/>` +
          `<path d="${loose}" stroke="#c8fff4" stroke-width="1" opacity=".4"/>` +
          `<path d="${threads}" stroke="#c8fff4" stroke-width="1.2" opacity=".85" style="filter:drop-shadow(0 0 3px ${CYAN})"/>` +
          `</g>${fx}`;
    };

    // păianjenul apare deasupra primei litere și coboară pe fir
    Object.assign(ctl, { speed: SPEED, heading: Math.PI / 2, pos: { x: L[0][0].x, y: -60 } });
    Object.assign(target, { x: L[0][0].x, y: 0 });
    footholds.length = 0;
    setSpawned(true);

    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      clock += dt;
      update(dt);
      cursor(dt);
      physics(dt);
      for (const s of sparks) {
        s.life -= dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vy += 200 * dt;
      }
      for (let i = sparks.length - 1; i >= 0; i--) if (sparks[i].life <= 0) sparks.splice(i, 1);
      for (const t of texts) t.t += dt;
      for (let i = texts.length - 1; i >= 0; i--) if (texts[i].t > 1.1) texts.splice(i, 1);
      shake = Math.max(0, shake - dt);
      // viața: revine singur după câteva secunde; altfel se reface încet dacă n-a mai fost mușcat de 3 s
      if (mouse.dead && clock - mouse.diedAt > RESPAWN_TIME) respawn();
      if (!mouse.dead && clock - mouse.hitAt > 3) mouse.hp = Math.min(MAX_HP, mouse.hp + REGEN * dt);
      // și păianjenul se reface încet dacă n-a mai fost lovit de 3 s; clipește alb scurt când e lovit
      if (mode !== "down" && clock - foe.hitAt > 3) foe.hp = Math.min(SPIDER_HP, foe.hp + SPIDER_REGEN * dt);
      if (ctl.hurt && clock - foe.hitAt > 0.12) ctl.hurt = false;
      draw(now);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("pointercancel", onLeave);
      el.removeEventListener("pointerdown", onDown);
    };
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    // primește mouse-ul (pentru jocul cu pânza); cursorul sistemului e ascuns, îl desenăm noi
    <div ref={box} className="absolute inset-0 cursor-none" aria-hidden>
      {/* imaginea doar dă conturul literelor; nu se afișează */}
      <img ref={logo} src="/saveity-logo.png" alt="" className="pointer-events-none absolute opacity-0" />
      <svg ref={web} className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" />
      {spawned && <Spider target={target} color={CYAN} words={footholds} onLand={() => {}} ctl={ctl} />}
    </div>
  );
}

function shortName(r: Replay): string {
  const t = r.source.title ?? r.source.url;
  return t.replace(/\.(pdf|xlsx|xls|csv|html)$/i, "").replace(/^ucmr-ada_(neidentificate_)?/i, "").slice(0, 28);
}

/** Cum arată textul unui item pdf.js împărțit în cuvinte (lățime proporțională cu numărul de litere). */
function splitWords(str: string, x: number, y: number, w: number, h: number): Rect[] {
  const out: Rect[] = [];
  const total = str.length || 1;
  let i = 0;
  for (const part of str.split(/(\s+)/)) {
    const pw = (part.length / total) * w;
    if (part.trim()) out.push({ x: x + (i / total) * w, y, w: pw, h });
    i += part.length;
  }
  return out;
}

/** Pagina PDF reală, randată cu pdf.js, inversată pe întunecat. */
function PdfPage({ sourceId, page, rows, width, onLayout }: { sourceId: string; page: number; rows: ReplayRow[]; width: number; onLayout: (l: PageLayout) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [h, setH] = useState(0);
  const [err, setErr] = useState<string>();

  useEffect(() => {
    let task: RenderTask | undefined;
    let cancelled = false;
    void (async () => {
      try {
        const doc = await openPdf(sourceId);
        const p = await doc.getPage(page);
        if (cancelled || !canvas.current) return;
        const vp = p.getViewport({ scale: width / p.getViewport({ scale: 1 }).width });
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const c = canvas.current;
        c.width = Math.floor(vp.width * dpr);
        c.height = Math.floor(vp.height * dpr);
        c.style.width = `${vp.width}px`;
        c.style.height = `${vp.height}px`;
        setH(vp.height);
        task = p.render({ canvas: c, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
        await task.promise;
        if (cancelled) return;
        const text = await p.getTextContent();
        const words: Rect[] = [];
        for (const it of text.items) {
          if (!("str" in it) || !it.str.trim()) continue;
          const tx = pdfjs.Util.transform(vp.transform, it.transform);
          const fh = Math.hypot(tx[2], tx[3]);
          words.push(...splitWords(it.str, tx[4], tx[5] - fh, it.width * vp.scale, fh));
        }
        const rowRects = new Map<string, Rect>();
        for (const r of rows) {
          if (r.page !== page || !r.box) continue;
          const [a, b] = vp.convertToViewportPoint(r.box[0], r.box[1]) as number[];
          const [cc, d] = vp.convertToViewportPoint(r.box[2], r.box[3]) as number[];
          rowRects.set(r.id, { x: Math.min(a, cc) - 3, y: Math.min(b, d) - 2, w: Math.abs(cc - a) + 6, h: Math.abs(d - b) + 4 });
        }
        onLayout({ key: `${sourceId}:${page}`, width: vp.width, height: vp.height, words, rows: rowRects });
      } catch (e) {
        if (!cancelled && (e as Error).name !== "RenderingCancelledException") setErr((e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [sourceId, page]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="relative" style={{ width, height: h || STAGE_H }}>
      <canvas ref={canvas} className="block [filter:invert(0.93)_hue-rotate(180deg)_contrast(1.1)]" />
      {err && <div className="absolute inset-0 grid place-items-center font-mono text-xs text-[#ff1468]">nu pot deschide PDF-ul: {err}</div>}
    </div>
  );
}

/** XLSX/CSV/HTML: rândurile paginii desenate ca tabel întunecat. */
function TablePage({ replay, page, onLayout }: { replay: Replay; page: number; onLayout: (l: PageLayout) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const rows = replay.rows.filter((r) => r.page === page);
  const hasAmount = rows.some((r) => r.amount != null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const base = el.getBoundingClientRect();
    const rel = (e: Element): Rect => {
      const r = e.getBoundingClientRect();
      return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height };
    };
    const words = [...el.querySelectorAll("[data-w]")].map(rel);
    const rowRects = new Map<string, Rect>();
    el.querySelectorAll("[data-row]").forEach((e) => rowRects.set(e.getAttribute("data-row")!, rel(e)));
    onLayout({ key: `${replay.source.id}:${page}`, width: base.width, height: base.height, words, rows: rowRects });
  }, [replay.source.id, page]); // eslint-disable-line react-hooks/exhaustive-deps

  const first = (page - 1) * replay.rowsPerPage + 1;
  const cell = (s: string | number | undefined) => (s == null || s === "" ? <span className="text-[#3b4450]">—</span> : <span data-w>{s}</span>);
  return (
    <div ref={box} className="px-5 py-5 font-mono text-[11px] text-[#aab4bf]">
      <div className="mb-2 flex justify-between text-[10px] uppercase tracking-widest text-[#55606c]">
        <span>{replay.source.ogc} · {replay.source.format.toUpperCase()}</span>
        <span>rândurile {first}–{first + rows.length - 1}</span>
      </div>
      <div className="grid grid-cols-[56px_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_70px] border-b border-[#2a3340] pb-1 text-[10px] uppercase text-[#7c8794]">
        <span>Nr</span><span>Titlu</span><span>Artist</span><span>{rows.some((r) => r.author) ? "Autori" : "Post"}</span><span className="text-right">{hasAmount ? "Sumă" : "ISRC"}</span>
      </div>
      {rows.map((r, i) => (
        <div key={r.id} data-row={r.id} className="grid grid-cols-[56px_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_70px] items-center border-b border-[#141a22] py-[3px]">
          <span className="text-[#55606c]">{r.ref ?? first + i}</span>
          <span className="truncate pr-2 text-[#d6dde5]">{cell(r.title)}</span>
          <span className="truncate pr-2">{cell(r.artist)}</span>
          <span className="truncate pr-2">{cell(r.author ?? r.broadcaster)}</span>
          <span className="truncate text-right">{cell(hasAmount ? r.amount : r.isrc)}</span>
        </div>
      ))}
    </div>
  );
}

/** Rândul ales: chenar verde (sau roz dacă e respins) și eticheta mărită cu titlul și suma. */
function FocusBox({ row, m, cells }: { row: Rect; m: ReplayMatch; cells?: ReplayRow }) {
  const rejected = m.status === "rejected";
  const color = rejected ? PINK : m.status === "pending" ? YELLOW : GREEN;
  const above = row.y > 70;
  return (
    <>
      <div
        className="pointer-events-none absolute rounded-[3px] border-2 animate-[frameIn_.25s_ease-out]"
        style={{ left: row.x, top: row.y, width: row.w, height: row.h, borderColor: color, background: `${color}22`, boxShadow: `0 0 14px ${color}88` }}
      />
      <div
        className="pointer-events-none absolute z-10 rounded-md px-3 py-1.5 font-mono text-[#111] shadow-lg animate-[popIn_.3s_ease-out]"
        style={{ left: Math.max(4, row.x + row.w * 0.35), top: above ? row.y - 52 : row.y + row.h + 8, background: color, boxShadow: `0 0 22px ${color}aa` }}
      >
        <div className="text-[15px] font-extrabold leading-tight">
          {rejected ? "respins" : money(m.estimate)}
        </div>
        <div className="max-w-[300px] truncate text-[11px]">
          „{cells?.title ?? m.track.title}” → {m.track.title} · {Math.round(m.score * 100)}% · {m.layer === "isrc" ? "ISRC" : m.layer === "llm" ? "AI" : "titlu+artist"}
        </div>
      </div>
    </>
  );
}

function Drawer({ refEl, title, hint, color, items, to }: { refEl: RefObject<HTMLDivElement | null>; title: string; hint: string; color: string; items: ReplayMatch[]; to: string }) {
  return (
    <div ref={refEl} className="flex min-h-0 flex-1 flex-col rounded-xl border bg-[#0b0f15] p-2.5" style={{ borderColor: `${color}55` }}>
      <div className="mb-1.5 flex items-baseline justify-between">
        <span className="text-sm font-extrabold" style={{ color }}>{title}</span>
        <span className="font-mono text-[11px] text-[#7c8794]">{items.length} · {hint}</span>
      </div>
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
        {items.map((m) => (
          <Link key={m.id} to={to} className="block rounded-md border border-[#1d2530] px-2 py-1 text-[11px] leading-tight transition hover:border-current animate-[popIn_.3s_ease-out]" style={{ color }}>
            <div className="truncate font-bold text-[#e7ecf2]">{m.track.title}</div>
            <div className="flex justify-between gap-2 text-[#8b96a3]">
              <span className="truncate">{m.track.artists.join(", ")}</span>
              <span className="whitespace-nowrap">{money(m.estimate)}</span>
            </div>
          </Link>
        ))}
        {items.length === 0 && <div className="pt-6 text-center font-mono text-[11px] text-[#3b4450]">gol</div>}
      </div>
    </div>
  );
}

/** Firul: o curbă care se desenează de la rând spre destinație. */
function Thread({ a, b, color }: { a: Pt; b: Pt; color: string }) {
  const mx = (a.x + b.x) / 2;
  const d = `M${a.x},${a.y} C${mx},${a.y - 40} ${mx},${b.y + 40} ${b.x},${b.y}`;
  return (
    <g>
      <path d={d} fill="none" stroke={color} strokeWidth={1.6} pathLength={1} strokeDasharray={1} className="animate-[draw_.45s_ease-out_forwards]" style={{ filter: `drop-shadow(0 0 4px ${color})` }} />
      <circle cx={b.x} cy={b.y} r={3.5} fill={color} />
      <circle cx={a.x} cy={a.y} r={2.5} fill={color} />
    </g>
  );
}

function FlipCounter({ from, to }: { from: number; to: number }) {
  const [n, setN] = useState(from);
  useEffect(() => {
    const t0 = performance.now();
    let raf = 0;
    const tick = () => {
      const k = Math.min(1, (performance.now() - t0) / 750);
      setN(Math.round(from + (to - from) * k));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [from, to]);
  return <>pagina {n}</>;
}

function SpiderIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={CYAN} strokeWidth="1.6">
      <ellipse cx="12" cy="13" rx="2.5" ry="4" />
      <path d="M10 11 5 6 2 8M14 11l5-5 3 2M10 13H4l-2 3M14 13h6l2 3M10 15l-4 4-1 3M14 15l4 4 1 3" />
    </svg>
  );
}

// ——— păianjenul: 8 picioare din două segmente; fiecare picior pășește pe un cuvânt din apropiere ———

const LEG_ANGLES = [-28, -62, -112, -150, 28, 62, 112, 150].map((d) => (d * Math.PI) / 180);
const REACH = 64;
const SPEED = 900; // px/s
/**
 * Mersul „mecanic”: picioarele pășesc pe rând, câte o pereche în diagonală (stânga-față cu dreapta-spate etc.),
 * fiecare pereche în fereastra ei de GAIT_SLOT ms. Pasul e scurt și sec (STEP_TIME), cu ridicare joasă și oprire bruscă;
 * la aterizare piciorul „prinde” rândul (o clemă care se strânge). Un picior întins prea mult pășește oricând.
 */
const GAIT = [
  [0, 6],
  [4, 2],
  [1, 7],
  [5, 3],
];
const GAIT_SLOT = 55;
const STEP_TIME = 0.07;

interface Foot {
  x: number;
  y: number;
  fx: number;
  fy: number;
  tx: number;
  ty: number;
  t: number;
  moving: boolean;
  /** piciorul e ridicat (amenințare) și nu pășește */
  up: boolean;
  /** clema de la aterizare: 1 imediat după ce a prins rândul, scade spre 0 */
  grip: number;
}

/**
 * Comenzi opționale, citite la fiecare cadru (obiectul se modifică pe loc, fără re-randare):
 * viteza, direcția capului (de ex. spre firul de care atârnă) și poziția curentă, scrisă de păianjen.
 * `raised`: picioarele ridicate (indici în LEG_ANGLES); `tuck`: cât de strânse sunt picioarele (1 = normal);
 * `angry`: strălucire roz și colți (când vânează cursorul); `hurt`: alb, cât e lovit; `out`: K.O. (gri, ochi în X).
 */
interface SpiderCtl {
  speed: number;
  heading: number | null;
  pos: Pt;
  raised?: number[];
  tuck?: number;
  angry?: boolean;
  hurt?: boolean;
  out?: boolean;
}

function Spider({ target, color, words, onLand, ctl }: { target: Pt; color: string; words: Rect[]; onLand: (r: Rect) => void; ctl?: SpiderCtl }) {
  const svg = useRef<SVGSVGElement>(null);
  const st = useRef({ x: target.x, y: target.y - 60, heading: Math.PI / 2, feet: [] as Foot[] });
  const props = useRef({ target, words, onLand, color, ctl });
  props.current = { target, words, onLand, color, ctl };

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const s = st.current;
    if (s.feet.length === 0) {
      s.feet = LEG_ANGLES.map((a) => {
        const x = s.x + Math.cos(s.heading + a) * REACH;
        const y = s.y + Math.sin(s.heading + a) * REACH;
        return { x, y, fx: x, fy: y, tx: x, ty: y, t: 1, moving: false, up: false, grip: 0 };
      });
    }
    const nearestWord = (p: Pt): Rect | undefined => {
      let best: Rect | undefined;
      let bd = 26 * 26;
      for (const w of props.current.words) {
        const c = center(w);
        const d = (c.x - p.x) ** 2 + (c.y - p.y) ** 2;
        if (d < bd) {
          bd = d;
          best = w;
        }
      }
      return best;
    };
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const { target: tg, ctl } = props.current;
      const dx = tg.x - s.x;
      const dy = tg.y - s.y;
      const dist = Math.hypot(dx, dy);
      const step = Math.min(dist, (ctl?.speed ?? SPEED) * dt * Math.min(1, dist / 80 + 0.15));
      const turn = (want: number, rate: number) => {
        let diff = want - s.heading;
        while (diff > Math.PI) diff -= 2 * Math.PI;
        while (diff < -Math.PI) diff += 2 * Math.PI;
        s.heading += diff * Math.min(1, dt * rate);
      };
      if (dist > 0.5) {
        s.x += (dx / dist) * step;
        s.y += (dy / dist) * step;
        if (dist > 6 && ctl?.heading == null) turn(Math.atan2(dy, dx), 6);
      }
      if (ctl) {
        if (ctl.heading != null) turn(ctl.heading, 8);
        ctl.pos.x = s.x;
        ctl.pos.y = s.y;
      }
      const vx = dist > 0.5 ? (dx / dist) * Math.min(dist, 120) : 0;
      const vy = dist > 0.5 ? (dy / dist) * Math.min(dist, 120) : 0;
      const R = REACH * (ctl?.tuck ?? 1);
      // perechea de picioare care are voie să pășească acum
      const turnLegs = GAIT[Math.floor(now / GAIT_SLOT) % GAIT.length];
      s.feet.forEach((f, i) => {
        if (ctl?.raised?.includes(i)) {
          // piciorul ridicat: întins în față, tremură puțin
          const side = LEG_ANGLES[i] > 0 ? 1 : -1;
          const w = s.heading + side * (0.38 + 0.22 * Math.sin(now * 0.02 + (side > 0 ? 0 : 2)));
          const k = Math.min(1, dt * 16);
          f.x += (s.x + Math.cos(w) * REACH * 1.15 - f.x) * k;
          f.y += (s.y + Math.sin(w) * REACH * 1.15 - f.y) * k;
          Object.assign(f, { moving: false, t: 1, up: true });
          return;
        }
        f.up = false;
        f.grip = Math.max(0, f.grip - dt / 0.18);
        const a = s.heading + LEG_ANGLES[i];
        const ix = s.x + Math.cos(a) * R;
        const iy = s.y + Math.sin(a) * R;
        if (f.moving) {
          f.t = Math.min(1, f.t + dt / STEP_TIME);
          // ținta piciorului merge odată cu corpul, ca să nu rămână în urmă la viteză mare
          if (Math.hypot(f.tx - ix, f.ty - iy) > R * 0.9) {
            f.tx = ix;
            f.ty = iy;
          }
          // sec: pleacă repede și se oprește brusc; ridicare joasă, în unghi (urcă repede, coboară drept pe rând)
          const e = 1 - (1 - f.t) ** 3;
          const lift = f.t < 0.35 ? f.t / 0.35 : (1 - f.t) / 0.65;
          f.x = f.fx + (f.tx - f.fx) * e;
          f.y = f.fy + (f.ty - f.fy) * e - lift * 7;
          if (f.t >= 1) {
            f.moving = false;
            f.grip = 1;
            const w = nearestWord({ x: f.tx, y: f.ty });
            if (w) props.current.onLand(w);
          }
        } else if (
          Math.hypot(f.x - ix, f.y - iy) > R * 1.25 ||
          (turnLegs.includes(i) && Math.hypot(f.x - ix, f.y - iy) > R * 0.3)
        ) {
          const p = { x: ix + vx * 0.35, y: iy + vy * 0.35 };
          const w = nearestWord(p);
          const c = w ? center(w) : p;
          Object.assign(f, { fx: f.x, fy: f.y, tx: c.x, ty: c.y, t: 0, moving: true });
        }
      });
      draw();
      raf = requestAnimationFrame(tick);
    };
    const draw = () => {
      const el = svg.current;
      if (!el) return;
      const c = props.current.ctl;
      const out = !!c?.out;
      const hurt = !!c?.hurt;
      const col = hurt ? "#ffffff" : out ? "#5b6673" : props.current.color;
      const angry = !!c?.angry;
      const glow = hurt ? "#ffffff" : angry ? PINK : col;
      const legs = s.feet
        .map((f, i) => {
          const a = s.heading + LEG_ANGLES[i];
          const hx = s.x + Math.cos(a) * 7;
          const hy = s.y + Math.sin(a) * 7;
          const mx = (hx + f.x) / 2;
          const my = (hy + f.y) / 2;
          const d = Math.hypot(f.x - hx, f.y - hy);
          const lift = Math.sqrt(Math.max(0, (REACH * 0.62) ** 2 - (d / 2) ** 2)) * 0.9;
          const side = LEG_ANGLES[i] > 0 ? 1 : -1;
          const nx = (-(f.y - hy) / (d || 1)) * side;
          const ny = ((f.x - hx) / (d || 1)) * side;
          const kx = mx + nx * lift * 0.6 - Math.cos(s.heading) * 6;
          const ky = my + ny * lift * 0.6 - Math.sin(s.heading) * 6;
          const lc = f.up ? YELLOW : col;
          // articulații pătrate (mecanic); piciorul pus pe rând: o clemă [ ] care se strânge la aterizare
          let foot = f.up || f.moving ? `<circle cx="${f.x}" cy="${f.y}" r="${f.up ? 2.8 : 1.6}" fill="${lc}"/>` : `<rect x="${f.x - 1.6}" y="${f.y - 1.6}" width="3.2" height="3.2" fill="${lc}"/>`;
          if (!f.moving && !f.up && f.grip > 0) {
            const w = 3 + 3 * f.grip;
            foot +=
              `<path d="M${f.x - w + 1.5},${f.y - 3}h-1.5v6h1.5M${f.x + w - 1.5},${f.y - 3}h1.5v6h-1.5" fill="none" stroke="${lc}" stroke-width="1.1" opacity="${(0.4 + 0.6 * f.grip).toFixed(2)}"/>`;
          }
          return `<polyline points="${hx},${hy} ${kx},${ky} ${f.x},${f.y}" fill="none" stroke="${lc}" stroke-width="1.7" stroke-linejoin="miter"/>` +
            `<rect x="${kx - 2}" y="${ky - 2}" width="4" height="4" fill="${PINK}"/>${foot}`;
        })
        .join("");
      const deg = (s.heading * 180) / Math.PI;
      const eye = angry ? 1.6 : 1;
      const body =
        `<g transform="translate(${s.x},${s.y}) rotate(${deg})">` +
        `<rect x="-15" y="-5.5" width="26" height="11" rx="5.5" fill="#07090d" stroke="${col}" stroke-width="1.8"/>` +
        `<circle cx="15" cy="0" r="4.5" fill="#07090d" stroke="${col}" stroke-width="1.6"/>` +
        (out
          ? `<path d="M15.6 -3.2 18.2 -0.6M18.2 -3.2 15.6 -0.6M15.6 0.6 18.2 3.2M18.2 0.6 15.6 3.2" stroke="${PINK}" stroke-width="1.1"/>`
          : `<circle cx="17" cy="-1.6" r="${eye}" fill="${PINK}"/><circle cx="17" cy="1.6" r="${eye}" fill="${PINK}"/>`) +
        (angry ? `<path d="M19 -2.5 23 -1M19 2.5 23 1" stroke="${PINK}" stroke-width="1.4" fill="none"/>` : "") +
        `<line x1="-11" y1="0" x2="7" y2="0" stroke="${col}" stroke-width="1" opacity=".5"/></g>`;
      el.innerHTML = `<g style="filter:drop-shadow(0 0 3px ${glow})">${legs}${body}</g>`;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return <svg ref={svg} className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" />;
}
