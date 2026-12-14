import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { AiUnavailable, adjudicate, classifyDocument, splitArtistTitle } from "./ai.js";
import { crawl, download, sniffFormat } from "./crawler.js";
import { extract, type Extracted } from "./extract/index.js";
import { AUTO_THRESHOLD, bestCandidates, knownArtists, matchRows, REVIEW_THRESHOLD } from "./match.js";
import { fold } from "./normalize.js";
import { warmReplays } from "./replay.js";
import { currentOrg, DATA_DIR, getState, readJson, resetState, saveState, writeJson } from "./store.js";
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

function log(kind: ScanStatus["events"][number]["kind"], message: string) {
  scan.events.push({ at: new Date().toISOString(), kind, message });
  console.log(`[scan:${kind}] ${message}`);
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
  state.rows.push(...rows);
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
  for (const l of lists) {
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
  try {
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
    await runMatching();
    saveState();
    log("done", "încărcare terminată");
  } catch (e) {
    log("error", `${originalName}: ${(e as Error).message}`);
  } finally {
    scan.running = false;
    scan.finishedAt = new Date().toISOString();
    warmReplays(scan.sourceIds ?? []);
  }
}

/** Un PDF de pe crawl păstrat în data/downloads (ignorat de git), ca păianjenul de pe Panou să-i poată reda paginile. */
function keepDownload(buf: Buffer, hash: string): string {
  const rel = `downloads/${hash}.pdf`;
  fs.mkdirSync(path.join(DATA_DIR, "downloads"), { recursive: true });
  fs.writeFileSync(path.join(DATA_DIR, rel), buf);
  return rel;
}

/** Eroarea vine din limita de timp a descărcării (AbortSignal.timeout), nu din conținut. */
export function isTimeout(e: unknown): boolean {
  const err = e as { name?: string; message?: string; cause?: { name?: string } };
  return err?.name === "TimeoutError" || err?.cause?.name === "TimeoutError" || /timeout|timed out/i.test(err?.message ?? "");
}

async function crawlSeeds() {
  const seeds = readJson<SourceSeed[]>("sources.json").filter((s) => s.enabled);
  for (const seed of seeds) {
    log("crawl", `${seed.ogc} (${seed.country}): pornesc de la ${seed.startUrls[0]}`);
    const found = await crawl(seed, (m) => log("crawl", m));
    // Cele mai recente întâi; ce avem deja (aceeași adresă) nu mai descărcăm.
    const known = new Set(getState().sources.map((s) => s.url));
    const fresh = found
      .filter((c) => !known.has(c.url))
      .sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));
    const limit = seed.maxDocuments ?? fresh.length;
    const candidates = fresh.slice(0, limit);
    if (found.length > 0) {
      log("crawl", `${seed.ogc}: ${found.length} liste pe site, ${found.length - fresh.length} deja citite, descarc ${candidates.length} (cele mai recente)`);
    }
    // Un site care nu termină o descărcare nici după toate încercările e prea lent acum: nu mai așteptăm
    // și la celelalte liste ale lui (fiecare ar mai lua ~9 minute), ca să nu blocheze restul scanării.
    let slow = false;
    for (const [i, c] of candidates.entries()) {
      if (slow) {
        log("info", `${seed.ogc}: site-ul răspunde prea încet acum; sar peste celelalte ${candidates.length - i} liste (le iau la scanarea următoare)`);
        break;
      }
      try {
        if (c.format !== "html") log("crawl", `${seed.ogc}: descarc „${c.linkText}” (listele mari durează până la un minut)`);
        const buf: Buffer & { lastModified?: string } = c.format === "html" ? Buffer.from(await (await fetch(c.url)).text()) : await download(c.url, { onRetry: (msg) => log("info", `${seed.ogc}: „${c.linkText}”: ${msg}`) });
        const format = c.format ?? sniffFormat(buf);
        const hash = hashOf(buf);
        if (getState().sources.some((s) => s.hash === hash)) {
          log("info", `${seed.ogc}: „${c.linkText}” e deja în aplicație`);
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
          log("info", `${seed.ogc}: ignor „${c.linkText}”: ${verdict.reason}`);
          continue;
        }
        log("found", `${seed.ogc}: listă de neidentificate: ${c.linkText || c.url}`);
        const ex = await extract(format, buf, `${seed.ogc} ${seed.country}`);
        const doc: SourceDocument = {
          id: `doc_${hash}`,
          seedId: seed.id,
          url: c.url,
          format,
          ogc: seed.ogc,
          country: seed.country,
          rightType: seed.rightType,
          title: c.linkText,
          period: verdict.period ?? undefined,
          // Luna de pe pagină, apoi data găsită de AI, apoi data fișierului de pe server (Last-Modified).
          publishedAt: c.publishedAt ?? verdict.publishedAt ?? buf.lastModified,
          hash,
          fetchedAt: new Date().toISOString(),
          isUnidentifiedList: true,
          aiReason: verdict.reason,
          file: format === "pdf" ? keepDownload(buf, hash) : undefined,
        };
        log("extract", `${seed.ogc}: ${addDocument(doc, ex)} rânduri extrase`);
      } catch (e) {
        log("error", `${seed.ogc}: ${c.url}: ${(e as Error).message}`);
        if (isTimeout(e)) slow = true;
      }
      await new Promise((r) => setTimeout(r, 800)); // pauză între descărcări, ca la crawler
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
function mentionsCatalog(text: string, needles: string[]): boolean {
  const t = ` ${fold(text)} `;
  return needles.some((n) => t.includes(` ${n} `));
}

/** Artiștii și titlurile din catalog, normalizate o singură dată (listele mari au zeci de mii de rânduri). */
function catalogNeedles(catalog: Track[], known: string[]): string[] {
  return [...new Set([...known, ...catalog.map((x) => x.title)].map(fold).filter((x) => x.length >= 4))];
}

async function runMatching() {
  const state = getState();
  const known = knownArtists(state.catalog);
  const already = new Set(state.matches.map((m) => m.rowId));
  const fresh = state.rows.filter((r) => !already.has(r.id));
  const { matches, needsSplit } = matchRows(fresh, state.catalog);

  // Rânduri în care artistul și titlul sunt lipite și nu le-am putut separa cu catalogul: Claude le separă.
  const matchedRows = new Set(matches.map((m) => m.rowId));
  const needles = catalogNeedles(state.catalog, known);
  const unmatchedSplit = needsSplit
    .filter((r) => !matchedRows.has(r.id) && mentionsCatalog(r.rawTitle, needles))
    .slice(0, AI_MAX_ROWS);
  if (needsSplit.length > 0) log("info", `${needsSplit.length} rânduri fără artist; ${unmatchedSplit.length} pomenesc catalogul și merg la Claude`);
  for (const batch of chunks(unmatchedSplit, AI_BATCH)) {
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
    try {
      const verdicts = await adjudicate(
        batch.map((m) => {
          const row = state.rows.find((r) => r.id === m.rowId)!;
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

  state.matches.push(...matches);
  const ok = matches.filter((m: Match) => m.status !== "rejected");
  log("match", `${ok.length} potriviri noi (${ok.filter((m) => m.status === "pending").length} de confirmat)`);
}

/**
 * `mini`: doar listele locale marcate `demo` (cu piese din catalog), ca scanarea din demo să fie scurtă.
 * `demo`: „demo principal”, vezi runDemoScan.
 */
export async function runScan(opts: { crawl: boolean; mini?: boolean; demo?: boolean }) {
  if (scan.running) return;
  scan.running = true;
  scan.startedAt = new Date().toISOString();
  scan.finishedAt = undefined;
  scan.events = [];
  scan.sourceIds = [];
  scan.demo = opts.demo ?? false;
  scan.progress = { sources: getState().sources.length, rows: getState().rows.length };
  if (opts.demo) return runDemoScan();
  try {
    await ingestLocalLists(opts.mini ?? false);
    if (opts.crawl) await crawlSeeds();
    await runMatching();
    saveState();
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
    const withMatches = new Set(state.rows.filter((r) => state.matches.some((m) => m.rowId === r.id)).map((r) => r.sourceId));
    const ordered = [...state.sources].sort((a, b) => Number(withMatches.has(b.id)) - Number(withMatches.has(a.id)));
    // paginile listelor cu potriviri se pregătesc cât rulează anunțurile (un PDF de 1.000 de pagini: ~10 s)
    const warming = warmReplays(ordered.filter((d) => withMatches.has(d.id)).map((d) => d.id));
    log("info", `demo principal: rezultatele scanării complete pregătite cu npm run warm (${state.sources.length} liste)`);
    scan.progress = { sources: 0, rows: 0 };
    for (const doc of ordered) {
      const n = state.rows.filter((r) => r.sourceId === doc.id).length;
      const hits = state.matches.filter((m) => state.rows.some((r) => r.id === m.rowId && r.sourceId === doc.id)).length;
      log("found", `${doc.ogc}: ${doc.title ?? doc.url}`);
      log("extract", `${doc.ogc}: ${n.toLocaleString("ro-RO")} rânduri${hits ? ` · ${hits} ${hits === 1 ? "potrivire" : "potriviri"}` : ""}`);
      scan.progress = { sources: scan.progress.sources + 1, rows: scan.progress.rows + n };
      if (hits) scan.sourceIds = [...(scan.sourceIds ?? []), doc.id];
      await pause(hits ? 350 : 200);
    }
    await warming;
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
