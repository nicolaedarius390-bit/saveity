import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { AiUnavailable, adjudicate, classifyDocument, splitArtistTitle } from "./ai.js";
import { crawl, download, sniffFormat } from "./crawler.js";
import { extract, type Extracted } from "./extract/index.js";
import { AUTO_THRESHOLD, bestCandidates, knownArtists, matchRowsAsync, REVIEW_THRESHOLD } from "./match.js";
import { fold } from "./normalize.js";
import { warmReplays } from "./replay.js";
import { all, one, run } from "./db.js";
import { currentOrg, DATA_DIR, getState, readJson, rowById, resetState, saveState, writeJson } from "./store.js";
import type { Match, ScanStatus, SourceDocument, SourceFormat, SourceSeed, Track, UnidentifiedRow } from "./types.js";

// Starea scanării, separată pe organizație: scanarea unui label nu o blochează pe a altuia.
// `scan` rămâne un obiect obișnuit pentru restul codului; un Proxy trimite fiecare acces la scanarea organizației curente.
const sharedScan: ScanStatus = { running: false, events: [] };
const orgScans = new Map<string, ScanStatus>();
function currentScan(): ScanStatus {
  const id = currentOrg();
  if (!id) return sharedScan;
  let s = orgScans.get(id);
  if (!s) orgScans.set(id, (s = { running: false, events: [] }));
  return s;
}
/** Starea scanării unei organizații (worker-ul o copiază în coadă, ca Panoul s-o vadă). */
export function scanStatusFor(orgId: string | undefined): ScanStatus {
  if (!orgId) return sharedScan;
  let s = orgScans.get(orgId);
  if (!s) orgScans.set(orgId, (s = { running: false, events: [] }));
  return s;
}

/** Înainte de o lucrare nouă: jurnal gol, nimic în curs. */
export function resetScanStatus(orgId: string | undefined) {
  if (orgId) orgScans.set(orgId, { running: false, events: [] });
  else Object.assign(sharedScan, { running: false, events: [], sourceIds: [], progress: undefined });
}

export const scan: ScanStatus = new Proxy({} as ScanStatus, {
  get: (_, p) => Reflect.get(currentScan(), p),
  set: (_, p, v) => Reflect.set(currentScan(), p, v),
  has: (_, p) => Reflect.has(currentScan(), p),
  deleteProperty: (_, p) => Reflect.deleteProperty(currentScan(), p),
  ownKeys: () => Reflect.ownKeys(currentScan()),
  getOwnPropertyDescriptor: (_, p) => {
    const d = Reflect.getOwnPropertyDescriptor(currentScan(), p);
    return d && { ...d, configurable: true };
  },
});

/** Ascultătorul jurnalului (worker-ul): fiecare linie nouă ajunge imediat în coadă, înainte de un pas lung de CPU. */
let onLog: ((orgId: string | undefined) => void) | undefined;
export function setScanLogListener(fn: (orgId: string | undefined) => void) {
  onLog = fn;
}

/**
 * Procentul scanării (`scan.percent`): fiecare etapă are un interval din 0–100 (`enterStage`), iar în etapă
 * `stepPct(frac)` mută procentul proporțional (de ex. lista 3 din 10). Procentul doar crește.
 */
let stageSpan: [number, number] = [0, 100];
function stepPct(frac: number) {
  const [a, b] = stageSpan;
  const p = Math.round(a + (b - a) * Math.min(1, Math.max(0, frac)));
  scan.percent = Math.max(scan.percent ?? 0, p);
}
/** Împarte 0–99 între etapele care rulează, după greutatea lor; întoarce intrarea în etapă după nume. */
function planStages(parts: [string, number][]): (name: string) => void {
  const total = parts.reduce((t, [, w]) => t + w, 0) || 1;
  const spans = new Map<string, [number, number]>();
  let at = 0;
  for (const [name, w] of parts) {
    spans.set(name, [at, at + (99 * w) / total]);
    at += (99 * w) / total;
  }
  return (name) => {
    stageSpan = spans.get(name) ?? stageSpan;
    stepPct(0);
  };
}

function log(kind: ScanStatus["events"][number]["kind"], message: string) {
  scan.events.push({ at: new Date().toISOString(), kind, message });
  console.log(`[scan:${kind}] ${message}`);
  onLog?.(currentOrg());
}

/** Liste descărcate dinainte (reale sau SIMULAT), descrise în data/lists/index.json. Plasa de siguranță pentru demo. */
interface LocalList {
  file: string;
  ogc: string;
  country: string;
  rightType: SourceDocument["rightType"];
  url: string;
  publishedAt?: string;
  period?: string;
  simulated?: boolean;
  /** Lista are măcar o potrivire cu catalogul; doar acestea intră în scanarea „mini demo”. Le marchează `npm run lists:demo`. */
  demo?: boolean;
}

function hashOf(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex").slice(0, 16);
}

function addDocument(doc: SourceDocument, ex: Extracted): number {
  const state = getState();
  if (state.sources.some((s) => s.hash === doc.hash)) return 0;
  state.sources.push(doc);
  const rows: UnidentifiedRow[] = ex.rows.map((r) => ({
    id: `${doc.id}_${r.page ?? 0}_${r.row}`,
    sourceId: doc.id,
    ogc: doc.ogc,
    country: doc.country,
    rightType: doc.rightType,
    ref: r.ref,
    rawTitle: r.title,
    rawArtist: r.artist,
    rawAuthor: r.author,
    isrc: r.isrc,
    broadcaster: r.broadcaster,
    program: r.program,
    plays: r.plays,
    hours: r.hours,
    durationSec: r.durationSec,
    amount: r.amount,
    period: ex.period ?? doc.period,
    publishedAt: ex.publishedAt ?? doc.publishedAt,
    location: { url: doc.url, page: r.page, row: r.row },
    simulated: doc.simulated,
  }));
  // una câte una: o listă are și peste 100.000 de rânduri, prea multe pentru push(...rows)
  for (const r of rows) state.rows.push(r);
  scan.progress = { sources: state.sources.length, rows: state.rows.length };
  scan.sourceIds = [...(scan.sourceIds ?? []), doc.id];
  return rows.length;
}

/** O listă dintr-un fișier (din data/lists sau încărcată din UI): extrage rândurile și o adaugă. Întoarce rândurile noi. */
async function ingestBuffer(buf: Buffer, l: LocalList, format: SourceFormat, reason: string, file = `lists/${l.file}`): Promise<number> {
  const hash = hashOf(buf);
  const known = getState().sources.find((s) => s.hash === hash);
  if (known) {
    log("info", `${l.file}: lista e deja în aplicație`);
    // păianjenul de pe Panou o redă oricum, cu potrivirile găsite la citirea de dinainte
    if (!scan.sourceIds?.includes(known.id)) scan.sourceIds = [...(scan.sourceIds ?? []), known.id];
    return 0;
  }
  log("info", `citesc ${l.file} (${Math.max(1, Math.round(buf.length / 1024))} KB)…`);
  const ex = await extract(format, buf, `${l.ogc} ${l.country}`);
  const doc: SourceDocument = {
    id: `doc_${hash}`,
    seedId: "local",
    url: l.url,
    format,
    ogc: l.ogc,
    country: l.country,
    rightType: l.rightType,
    title: l.file,
    period: l.period,
    publishedAt: l.publishedAt,
    hash,
    fetchedAt: new Date().toISOString(),
    isUnidentifiedList: true,
    aiReason: reason,
    file,
    simulated: l.simulated,
  };
  const n = addDocument(doc, ex);
  log("extract", `${l.ogc} (${l.country}): ${n} rânduri din ${l.file}${l.simulated ? " [SIMULAT]" : ""}`);
  return n;
}

async function ingestLocalLists(mini: boolean) {
  const indexFile = path.join(DATA_DIR, "lists", "index.json");
  if (!fs.existsSync(indexFile)) return;
  const all = readJson<LocalList[]>("lists/index.json");
  const lists = mini ? all.filter((l) => l.demo) : all;
  if (mini) log("info", `mini demo: ${lists.length} din ${all.length} liste (doar cele cu piese din catalog)`);
  for (const [i, l] of lists.entries()) {
    stepPct(i / lists.length);
    const file = path.join(DATA_DIR, "lists", l.file);
    // Listele mari (zeci de MB) nu sunt în git: cine nu le are local le încarcă din UI.
    if (!fs.existsSync(file)) {
      log("info", `${l.file}: nu e în data/lists (listă mare, ținută în afara git-ului); o încarci din UI`);
      continue;
    }
    try {
      const buf = fs.readFileSync(file);
      await ingestBuffer(buf, l, sniffFormat(buf), "listă încărcată local");
    } catch (e) {
      log("error", `${l.file}: ${(e as Error).message}`);
    }
  }
}

export interface UploadMeta {
  ogc: string;
  country: string;
  rightType: SourceDocument["rightType"];
  /** Adresa publică a listei; lipsă = „încărcată manual”. */
  url?: string;
  publishedAt?: string;
  period?: string;
}

/** Intrarea din data/lists/index.json al cărei fișier are exact acest conținut (același hash). */
function sameFileInIndex(hash: string): LocalList | undefined {
  if (!fs.existsSync(path.join(DATA_DIR, "lists", "index.json"))) return undefined;
  return readJson<LocalList[]>("lists/index.json").find((l) => {
    const f = path.join(DATA_DIR, "lists", l.file);
    return fs.existsSync(f) && hashOf(fs.readFileSync(f)) === hash;
  });
}

/** Un nume de fișier sigur pentru data/lists (fără căi, fără caractere ciudate), unic. */
function safeListName(original: string, ogc: string, dir = "lists"): string {
  const ext = (path.extname(original) || ".pdf").toLowerCase();
  const base = fold(path.basename(original, path.extname(original))).replace(/\s+/g, "-").slice(0, 60) || "lista";
  let name = `${fold(ogc).replace(/\s+/g, "-")}_${base}${ext}`;
  for (let i = 2; fs.existsSync(path.join(DATA_DIR, dir, name)); i++) name = `${fold(ogc).replace(/\s+/g, "-")}_${base}-${i}${ext}`;
  return name;
}

/**
 * F3: o listă OGC încărcată din UI. Se salvează în data/lists (și în index.json, ca după reset să fie tot acolo),
 * se extrage și se potrivește cu catalogul. Rulează ca o scanare: jurnalul apare pe Panou.
 */
export async function runUpload(buf: Buffer, originalName: string, meta: UploadMeta) {
  if (scan.running) return;
  scan.running = true;
  scan.startedAt = new Date().toISOString();
  scan.finishedAt = undefined;
  scan.events = [];
  scan.sourceIds = [];
  scan.progress = { sources: getState().sources.length, rows: getState().rows.length };
  scan.percent = 0;
  const enter = planStages([
    ["read", 3],
    ["match", 1],
  ]);
  try {
    enter("read");
    const format = sniffFormat(buf);
    const hash = hashOf(buf);
    const existing = getState().sources.find((s) => s.hash === hash);
    if (existing) {
      log("info", `„${originalName}” e deja în aplicație (${existing.ogc}, ${existing.title ?? existing.url})`);
      // Păianjenul o redă oricum: așa se vede ce a ales din ea.
      scan.sourceIds = [existing.id];
    } else if (sameFileInIndex(hash)) {
      // Fișierul e deja în data/lists (de la o încărcare de dinainte de Resetează): nu-l mai copiem încă o dată.
      const entry = sameFileInIndex(hash)!;
      log("found", `${meta.ogc}: „${originalName}” e deja salvată ca ${entry.file}; o citesc de acolo`);
      await ingestBuffer(buf, entry, format, "listă încărcată din aplicație");
    } else if (currentOrg()) {
      // Contul unei organizații: fișierul rămâne al ei (data/uploads/<org>/), nu intră în listele comune.
      const dir = `uploads/${currentOrg()}`;
      fs.mkdirSync(path.join(DATA_DIR, dir), { recursive: true });
      const file = safeListName(originalName, meta.ogc, dir);
      fs.writeFileSync(path.join(DATA_DIR, dir, file), buf);
      const entry: LocalList = {
        file,
        ogc: meta.ogc,
        country: meta.country,
        rightType: meta.rightType,
        url: meta.url ?? `încărcată manual: ${originalName}`,
        publishedAt: meta.publishedAt,
        period: meta.period,
        simulated: false,
      };
      log("found", `${meta.ogc}: listă încărcată: ${originalName} (${format.toUpperCase()}, ${Math.round(buf.length / 1024)} KB)`);
      await ingestBuffer(buf, entry, format, "listă încărcată din aplicație", `${dir}/${file}`);
    } else {
      const file = safeListName(originalName, meta.ogc);
      fs.writeFileSync(path.join(DATA_DIR, "lists", file), buf);
      const entry: LocalList = {
        file,
        ogc: meta.ogc,
        country: meta.country,
        rightType: meta.rightType,
        url: meta.url ?? `încărcată manual: ${originalName}`,
        publishedAt: meta.publishedAt,
        period: meta.period,
        simulated: false,
      };
      const index = fs.existsSync(path.join(DATA_DIR, "lists", "index.json")) ? readJson<LocalList[]>("lists/index.json") : [];
      writeJson("lists/index.json", [...index, entry]);
      log("found", `${meta.ogc}: listă încărcată: ${originalName} (${format.toUpperCase()}, ${Math.round(buf.length / 1024)} KB)`);
      await ingestBuffer(buf, entry, format, "listă încărcată din aplicație");
    }
    enter("match");
    await runMatching();
    saveState();
    scan.percent = 100;
    log("done", "încărcare terminată");
  } catch (e) {
    log("error", `${originalName}: ${(e as Error).message}`);
  } finally {
    scan.running = false;
    scan.finishedAt = new Date().toISOString();
    warmReplays(scan.sourceIds ?? []);
  }
}

/** Eroarea vine din limita de timp a descărcării (AbortSignal.timeout), nu din conținut. */
export function isTimeout(e: unknown): boolean {
  const err = e as { name?: string; message?: string; cause?: { name?: string } };
  return err?.name === "TimeoutError" || err?.cause?.name === "TimeoutError" || /timeout|timed out/i.test(err?.message ?? "");
}

interface PublicListRow {
  hash: string;
  url: string;
  seed_id: string;
  ogc: string;
  country: string;
  right_type: SourceDocument["rightType"];
  format: SourceFormat;
  title: string | null;
  period: string | null;
  published_at: string | null;
  ai_reason: string | null;
  file: string;
}

/** Fișierul unei liste publice, păstrat în data/downloads/ o singură dată pentru toate organizațiile. */
function keepPublicFile(buf: Buffer, hash: string, format: SourceFormat): string {
  const rel = `downloads/${hash}.${format}`;
  fs.mkdirSync(path.join(DATA_DIR, "downloads"), { recursive: true });
  if (!fs.existsSync(path.join(DATA_DIR, rel))) fs.writeFileSync(path.join(DATA_DIR, rel), buf);
  return rel;
}

/**
 * Crawl-ul: caută listele noi pe site-urile din sources.json și le descarcă în data/downloads/, o singură dată
 * pentru toate organizațiile (tabelul public_lists). Nu citește rândurile: asta face fiecare organizație
 * (`ingestPublicLists`), cu catalogul ei. Întoarce câte liste noi a găsit.
 */
export async function refreshPublicLists(say: (kind: ScanStatus["events"][number]["kind"], message: string) => void = log): Promise<number> {
  const seeds = readJson<SourceSeed[]>("sources.json").filter((s) => s.enabled);
  let added = 0;
  for (const [si, seed] of seeds.entries()) {
    stepPct(si / seeds.length);
    say("crawl", `${seed.ogc} (${seed.country}): pornesc de la ${seed.startUrls[0]}`);
    const found = await crawl(seed, (m) => say("crawl", m));
    // Cele mai recente întâi; ce avem deja (aceeași adresă) nu mai descărcăm.
    const known = new Set(all<{ url: string }>("SELECT url FROM public_lists").map((r) => r.url));
    const fresh = found
      .filter((c) => !known.has(c.url))
      .sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));
    const limit = seed.maxDocuments ?? fresh.length;
    const candidates = fresh.slice(0, limit);
    if (found.length > 0) {
      say("crawl", `${seed.ogc}: ${found.length} liste pe site, ${found.length - fresh.length} deja descărcate, descarc ${candidates.length} (cele mai recente)`);
    }
    // Un site care nu termină o descărcare nici după toate încercările e prea lent acum: nu mai așteptăm
    // și la celelalte liste ale lui (fiecare ar mai lua ~9 minute), ca să nu blocheze restul crawl-ului.
    let slow = false;
    for (const [i, c] of candidates.entries()) {
      stepPct((si + 0.15 + (0.85 * i) / candidates.length) / seeds.length);
      if (slow) {
        say("info", `${seed.ogc}: site-ul răspunde prea încet acum; sar peste celelalte ${candidates.length - i} liste (le iau la crawl-ul următor)`);
        break;
      }
      try {
        if (c.format !== "html") say("crawl", `${seed.ogc}: descarc „${c.linkText}” (listele mari durează până la un minut)`);
        const buf: Buffer & { lastModified?: string } = c.format === "html" ? Buffer.from(await (await fetch(c.url)).text()) : await download(c.url, { onRetry: (msg) => say("info", `${seed.ogc}: „${c.linkText}”: ${msg}`) });
        const format = c.format ?? sniffFormat(buf);
        const hash = hashOf(buf);
        if (one("SELECT 1 FROM public_lists WHERE hash = ?", hash)) {
          say("info", `${seed.ogc}: „${c.linkText}” e deja descărcată (altă adresă, același conținut)`);
          continue;
        }
        let verdict = { isUnidentifiedList: true, period: null as string | null, publishedAt: null as string | null, reason: "potrivire pe cuvinte-cheie" };
        if (c.format === null) {
          // Linkul se potrivește cu documentLinkPattern din sources.json: e sigur o listă, nu mai întrebăm AI-ul.
          verdict.reason = "link de listă declarat în sources.json";
        } else {
          try {
            verdict = await classifyDocument({ url: c.url, linkText: c.linkText, snippet: format === "html" ? buf.toString("utf8").slice(0, 3000) : c.linkText });
          } catch (e) {
            if (!(e instanceof AiUnavailable)) throw e;
          }
        }
        if (!verdict.isUnidentifiedList) {
          say("info", `${seed.ogc}: ignor „${c.linkText}”: ${verdict.reason}`);
          continue;
        }
        run(
          `INSERT OR IGNORE INTO public_lists (hash, url, seed_id, ogc, country, right_type, format, title, period, published_at, ai_reason, file, fetched_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          hash,
          c.url,
          seed.id,
          seed.ogc,
          seed.country,
          seed.rightType,
          format,
          c.linkText,
          verdict.period,
          // Luna de pe pagină, apoi data găsită de AI, apoi data fișierului de pe server (Last-Modified).
          c.publishedAt ?? verdict.publishedAt ?? buf.lastModified,
          verdict.reason,
          keepPublicFile(buf, hash, format),
          new Date().toISOString(),
        );
        added++;
        say("found", `${seed.ogc}: listă nouă de neidentificate: ${c.linkText || c.url}`);
      } catch (e) {
        say("error", `${seed.ogc}: ${c.url}: ${(e as Error).message}`);
        if (isTimeout(e)) slow = true;
      }
      await new Promise((r) => setTimeout(r, 800)); // pauză între descărcări, ca la crawler
    }
  }
  return added;
}

/** Listele publice descărcate de crawl pe care organizația curentă nu le-a citit încă: le citește cu catalogul ei. */
async function ingestPublicLists() {
  const lists = all<PublicListRow>("SELECT * FROM public_lists ORDER BY published_at DESC, fetched_at DESC");
  const have = new Set(getState().sources.map((s) => s.hash));
  const todo = lists.filter((l) => !have.has(l.hash));
  if (lists.length > 0) log("info", `liste publice descărcate: ${lists.length}, de citit acum: ${todo.length}`);
  for (const [i, l] of todo.entries()) {
    stepPct(i / todo.length);
    const file = path.join(DATA_DIR, l.file);
    if (!fs.existsSync(file)) {
      log("error", `${l.ogc}: fișierul listei „${l.title ?? l.url}” lipsește din data/downloads`);
      continue;
    }
    try {
      const buf = fs.readFileSync(file);
      log("info", `citesc „${l.title ?? l.url}” (${Math.max(1, Math.round(buf.length / 1024))} KB)…`);
      const ex = await extract(l.format, buf, `${l.ogc} ${l.country}`);
      const doc: SourceDocument = {
        id: `doc_${l.hash}`,
        seedId: l.seed_id,
        url: l.url,
        format: l.format,
        ogc: l.ogc,
        country: l.country,
        rightType: l.right_type,
        title: l.title ?? undefined,
        period: l.period ?? undefined,
        publishedAt: l.published_at ?? undefined,
        hash: l.hash,
        fetchedAt: new Date().toISOString(),
        isUnidentifiedList: true,
        aiReason: l.ai_reason ?? undefined,
        file: l.file,
      };
      log("extract", `${l.ogc}: ${addDocument(doc, ex)} rânduri din „${l.title ?? l.url}”`);
    } catch (e) {
      log("error", `${l.ogc}: ${l.url}: ${(e as Error).message}`);
    }
  }
}

/** Câte rânduri trimitem la Claude într-un apel și maximum pe o scanare (listele reale au mii de rânduri). */
const AI_BATCH = 30;
const AI_MAX_ROWS = 150;

function chunks<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

/** Rândul pomenește un titlu sau un artist din catalog? Doar pe acestea merită să le separe Claude. Acele = `catalogNeedles`. */
/**
 * Textul pomenește un artist sau un titlu din catalog, ca cuvinte întregi? `fold` lasă doar cuvinte despărțite de câte
 * un spațiu, deci e același lucru cu a căuta „ ac ” în „ text ”, doar că, în loc să încercăm fiecare din cele ~1.400 de
 * ace pe fiecare rând (23 s la 400.000 de rânduri), căutăm în set fiecare șir de cuvinte consecutive din rând.
 */
function mentionsCatalog(text: string, needles: Needles): boolean {
  const words = fold(text).split(" ");
  for (let i = 0; i < words.length; i++) {
    let phrase = "";
    for (let k = i; k < words.length && k - i < needles.maxWords; k++) {
      phrase = k === i ? words[k] : `${phrase} ${words[k]}`;
      if (needles.set.has(phrase)) return true;
    }
  }
  return false;
}

interface Needles {
  set: Set<string>;
  /** cel mai lung ac, în cuvinte */
  maxWords: number;
}

/** Artiștii și titlurile din catalog, normalizate o singură dată (listele mari au zeci de mii de rânduri). */
function catalogNeedles(catalog: Track[], known: string[]): Needles {
  const list = [...new Set([...known, ...catalog.map((x) => x.title)].map(fold).filter((x) => x.length >= 4))];
  return { set: new Set(list), maxWords: Math.max(1, ...list.map((x) => x.split(" ").length)) };
}

/** Amprenta catalogului: se schimbă când se adaugă, se scot sau se modifică piese. */
function catalogKey(catalog: Track[]): string {
  return crypto.createHash("sha256").update(JSON.stringify(catalog)).digest("hex").slice(0, 16);
}

/**
 * Potrivirea cu catalogul. Rândurile citite la scanările de dinainte s-au potrivit deja cu același catalog, așa că
 * se verifică doar rândurile listelor citite acum (`scan.sourceIds`). Dacă între timp s-a schimbat catalogul
 * (`matchedCatalog`), se verifică din nou toate rândurile nepotrivite (cu un milion de rânduri, ~35 s).
 */
async function runMatching() {
  const state = getState();
  const known = knownArtists(state.catalog);
  const already = new Set(state.matches.map((m) => m.rowId));
  const key = catalogKey(state.catalog);
  const full = state.matchedCatalog !== key;
  const added = new Set(scan.sourceIds ?? []);
  const fresh = state.rows.filter((r) => !already.has(r.id) && (full || added.has(r.sourceId)));
  if (full && state.matchedCatalog) log("info", `catalogul s-a schimbat: verific din nou toate cele ${fresh.length.toLocaleString("ro-RO")} rânduri nepotrivite`);
  // pe bucăți: între ele, Panoul primește procentul și jurnalul (o linie la fiecare ~10%), nu stă „înghețat”
  if (fresh.length > 0) log("info", `potrivesc ${fresh.length.toLocaleString("ro-RO")} rânduri cu catalogul…`);
  let shown = 0;
  const { matches, needsSplit } = await matchRowsAsync(fresh, state.catalog, (done, total) => {
    stepPct(0.2 * (done / total));
    if (total >= 50_000 && done < total && done / total >= shown + 0.1) {
      shown = Math.floor((done / total) * 10) / 10;
      log("info", `potrivire: ${Math.round((done / total) * 100)}% (${done.toLocaleString("ro-RO")} din ${total.toLocaleString("ro-RO")} rânduri)`);
    }
  });

  // Rânduri în care artistul și titlul sunt lipite și nu le-am putut separa cu catalogul: Claude le separă.
  const matchedRows = new Set(matches.map((m) => m.rowId));
  const needles = catalogNeedles(state.catalog, known);
  const unmatchedSplit = needsSplit
    .filter((r) => !matchedRows.has(r.id) && mentionsCatalog(r.rawTitle, needles))
    .slice(0, AI_MAX_ROWS);
  if (needsSplit.length > 0) log("info", `${needsSplit.length} rânduri fără artist; ${unmatchedSplit.length} pomenesc catalogul și merg la Claude`);
  // potrivirea pe cuvinte e gata; restul etapei sunt apelurile la Claude (separare, apoi decizie), lot cu lot
  const splitBatches = chunks(unmatchedSplit, AI_BATCH);
  const aiTotal = splitBatches.length + Math.ceil(Math.min(AI_MAX_ROWS, matches.length) / AI_BATCH) || 1;
  let aiDone = 0;
  stepPct(0.2);
  for (const batch of splitBatches) {
    stepPct(0.2 + (0.8 * aiDone++) / aiTotal);
    try {
      const split = await splitArtistTitle(batch.map((r) => ({ id: r.id, text: r.rawTitle })), known);
      for (const s of split) {
        const row = batch.find((r) => r.id === s.id);
        if (!row) continue;
        const n = { title: s.title, artists: s.artists, featured: s.featured, version: s.version ?? undefined };
        const [best] = bestCandidates(row, n, state.catalog, 1, undefined, REVIEW_THRESHOLD);
        if (!best || best.score < REVIEW_THRESHOLD) continue;
        matches.push({
          id: `m_${row.id}_${best.track.id}`,
          rowId: row.id,
          trackId: best.track.id,
          score: Math.round(best.score * 1000) / 1000,
          layer: "llm",
          reasons: [`Claude a separat „${row.rawTitle}” în artist + titlu`, ...best.reasons],
          status: best.score >= AUTO_THRESHOLD ? "auto" : "pending",
          normalized: n,
        });
      }
    } catch (e) {
      log("info", `separarea cu AI a fost sărită: ${(e as Error).message}`);
    }
  }

  // Stratul 3: Claude decide cazurile nesigure.
  const pending = matches.filter((m) => m.status === "pending").slice(0, AI_MAX_ROWS);
  for (const batch of chunks(pending, AI_BATCH)) {
    stepPct(0.2 + (0.8 * aiDone++) / aiTotal);
    try {
      const verdicts = await adjudicate(
        batch.map((m) => {
          const row = rowById(state, m.rowId)!;
          const t = state.catalog.find((x) => x.id === m.trackId)!;
          return {
            id: m.id,
            row: { title: row.rawTitle, artist: row.rawArtist, authors: row.rawAuthor, isrc: row.isrc, broadcaster: row.broadcaster },
            track: { title: t.title, artists: t.artists, featured: t.featured, version: t.version, isrc: t.isrc, writers: t.writers?.map((w) => w.name) },
            fuzzyScore: m.score,
          };
        }),
      );
      for (const v of verdicts) {
        const m = matches.find((x) => x.id === v.id);
        if (!m) continue;
        m.layer = "llm";
        m.reasons = [...v.reasons.map((r) => `AI: ${r}`), ...m.reasons];
        if (!v.same) m.status = "rejected";
        else m.score = Math.max(m.score, Math.min(v.confidence, 0.99));
        if (v.same && m.score >= AUTO_THRESHOLD) m.status = "auto";
      }
    } catch (e) {
      log("info", `decizia AI a fost sărită: ${(e as Error).message}`);
    }
  }

  for (const m of matches) state.matches.push(m);
  state.matchedCatalog = key;
  const ok = matches.filter((m: Match) => m.status !== "rejected");
  log("match", `${ok.length} potriviri noi (${ok.filter((m) => m.status === "pending").length} de confirmat)`);
}

/**
 * `mini`: doar listele locale marcate `demo` (cu piese din catalog), ca scanarea din demo să fie scurtă.
 * `demo`: „demo principal”, vezi runDemoScan.
 */
export async function runScan(opts: { crawl: boolean; mini?: boolean; demo?: boolean; source?: "all" | "public" }) {
  if (scan.running) return;
  scan.running = true;
  scan.startedAt = new Date().toISOString();
  scan.finishedAt = undefined;
  scan.events = [];
  scan.sourceIds = [];
  scan.demo = opts.demo ?? false;
  scan.progress = { sources: getState().sources.length, rows: getState().rows.length };
  scan.percent = 0;
  if (opts.demo) return runDemoScan();
  // greutățile etapelor: crawl-ul (descărcări) și citirea listelor publice durează cel mai mult
  const parts: [string, number][] = [];
  if (opts.source !== "public") parts.push(["local", 1]);
  if (opts.crawl) parts.push(["crawl", 3]);
  if (!opts.mini) parts.push(["public", 3]);
  parts.push(["match", 1]);
  const enter = planStages(parts);
  try {
    // „public” (scanarea zilnică): doar listele publice de pe crawl, nu și listele locale de demo din data/lists
    if (opts.source !== "public") {
      enter("local");
      await ingestLocalLists(opts.mini ?? false);
    }
    if (opts.crawl) {
      enter("crawl");
      await refreshPublicLists();
    }
    if (!opts.mini) {
      enter("public");
      await ingestPublicLists();
    }
    enter("match");
    await runMatching();
    saveState();
    scan.percent = 100;
    log("done", "scanare terminată");
  } catch (e) {
    log("error", (e as Error).message);
  } finally {
    scan.running = false;
    scan.finishedAt = new Date().toISOString();
    warmReplays(scan.sourceIds ?? []);
  }
}

/**
 * „Demo principal”: pe scenă nu așteptăm extragerea listelor de zeci de MB și apelurile la Claude.
 * Încarcă scanarea completă făcută dinainte cu `npm run warm` (data/demo-state.json) și o anunță listă cu listă,
 * în câteva secunde. Păianjenul redă apoi doar listele în care catalogul are potriviri.
 */
async function runDemoScan() {
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  try {
    const state = resetState({ demo: true });
    const matchedRows = new Set(state.matches.map((m) => m.rowId));
    const withMatches = new Set(state.rows.filter((r) => matchedRows.has(r.id)).map((r) => r.sourceId));
    const ordered = [...state.sources].sort((a, b) => Number(withMatches.has(b.id)) - Number(withMatches.has(a.id)));
    // paginile listelor cu potriviri se pregătesc cât rulează anunțurile (un PDF de 1.000 de pagini: ~10 s)
    const warming = warmReplays(ordered.filter((d) => withMatches.has(d.id)).map((d) => d.id));
    log("info", `demo principal: rezultatele scanării complete pregătite cu npm run warm (${state.sources.length} liste)`);
    scan.progress = { sources: 0, rows: 0 };
    for (const [i, doc] of ordered.entries()) {
      scan.percent = Math.round((95 * i) / Math.max(1, ordered.length));
      const n = state.rows.filter((r) => r.sourceId === doc.id).length;
      const hits = state.matches.filter((m) => state.rows.some((r) => r.id === m.rowId && r.sourceId === doc.id)).length;
      log("found", `${doc.ogc}: ${doc.title ?? doc.url}`);
      log("extract", `${doc.ogc}: ${n.toLocaleString("ro-RO")} rânduri${hits ? ` · ${hits} ${hits === 1 ? "potrivire" : "potriviri"}` : ""}`);
      scan.progress = { sources: scan.progress.sources + 1, rows: scan.progress.rows + n };
      if (hits) scan.sourceIds = [...(scan.sourceIds ?? []), doc.id];
      await pause(hits ? 350 : 200);
    }
    await warming;
    scan.percent = 100;
    const pending = state.matches.filter((m) => m.status === "pending").length;
    log("match", `${state.matches.length} potriviri cu catalogul, ${pending} de confirmat`);
    log("done", "scanare terminată");
  } catch (e) {
    log("error", (e as Error).message);
  } finally {
    scan.running = false;
    scan.finishedAt = new Date().toISOString();
  }
}
