import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pdfTable, type PdfTable } from "./extract/pdfTable.js";
import { DATA_DIR, getState } from "./store.js";
import type { Replay, ReplayMatch, ReplayRow, SourceDocument, Track, UnidentifiedRow } from "./types.js";
import { estimate, loadAssumptions } from "./value.js";

// F13: datele pentru păianjenul de pe Panou. Serverul citește o listă în câteva secunde; păianjenul redă apoi
// citirea din datele reale: paginile, rândurile cu poziția lor și potrivirile. Nimic de aici nu ajunge la Claude.

/** Pe tabelul desenat (XLSX/CSV/HTML), câte rânduri încap pe o „pagină”. */
export const ROWS_PER_PAGE = 24;

/** hash → fișier, pentru documentele fără `file` (stări vechi, demo-state.json): căutăm după conținut în data/lists. */
let byHash: Map<string, string> | null = null;

function hashOf(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex").slice(0, 16);
}

/** Calea absolută a fișierului listei, dacă îl avem pe disc. */
export function docFile(doc: SourceDocument): string | undefined {
  if (doc.file) {
    const p = path.resolve(DATA_DIR, doc.file);
    // doar fișiere din data/, oricum ar arăta `file`
    if (p.startsWith(DATA_DIR + path.sep) && fs.existsSync(p)) return p;
  }
  if (!byHash) {
    byHash = new Map();
    const dir = path.join(DATA_DIR, "lists");
    if (fs.existsSync(dir)) {
      for (const f of fs.readdirSync(dir)) {
        if (f === "index.json") continue;
        const p = path.join(dir, f);
        if (fs.statSync(p).isFile()) byHash.set(hashOf(fs.readFileSync(p)), p);
      }
    }
  }
  const p = byHash.get(doc.hash);
  return p && fs.existsSync(p) ? p : undefined;
}

/** Tabelul PDF-ului (cu chenarele rândurilor) ținut în memorie: o listă de 1.000 de pagini se citește în ~10 s.
 * Ținem promisiunea, ca două cereri simultane să nu citească documentul de două ori. */
const tables = new Map<string, Promise<PdfTable | null>>();

/**
 * Tabelele citite se păstrează și pe disc (data/cache/tables/<hash>.json), comune web-ului și worker-ului:
 * worker-ul le pregătește după scanare, iar web-ul doar le citește, fără să parcurgă el PDF-ul (secunde de CPU
 * în care n-ar mai răspunde nimănui).
 */
const TABLE_DIR = path.join(DATA_DIR, "cache", "tables");

function tableOf(doc: SourceDocument, file: string): Promise<PdfTable | null> {
  let t = tables.get(doc.id);
  if (!t) {
    const cached = path.join(TABLE_DIR, `${doc.hash}.json`);
    t = fs.existsSync(cached)
      ? fs.promises.readFile(cached, "utf8").then((x) => JSON.parse(x) as PdfTable | null)
      : pdfTable(fs.readFileSync(file)).then((x) => {
          fs.mkdirSync(TABLE_DIR, { recursive: true });
          fs.writeFileSync(cached, JSON.stringify(x.table));
          return x.table;
        });
    t.catch(() => tables.delete(doc.id));
    tables.set(doc.id, t);
  }
  return t;
}

/** Citește dinainte tabelele listelor din scanare, ca păianjenul să pornească fără așteptare. */
export function warmReplays(ids: string[]): Promise<void> {
  return (async () => {
    for (const id of ids) await buildReplay(id).catch(() => undefined);
  })();
}

function toReplayRow(r: UnidentifiedRow, page: number): ReplayRow {
  return {
    id: r.id,
    page,
    ref: r.ref,
    title: r.rawTitle,
    artist: r.rawArtist,
    author: r.rawAuthor,
    isrc: r.isrc,
    broadcaster: r.broadcaster,
    amount: r.amount,
  };
}

export async function buildReplay(sourceId: string): Promise<Replay | null> {
  const s = getState();
  const doc = s.sources.find((d) => d.id === sourceId);
  if (!doc) return null;
  const rows = s.rows.filter((r) => r.sourceId === doc.id);
  const rowIds = new Set(rows.map((r) => r.id));
  const a = loadAssumptions();
  const tracks = new Map<string, Track>(s.catalog.map((t) => [t.id, t]));

  const matches: ReplayMatch[] = [];
  for (const m of s.matches) {
    if (!rowIds.has(m.rowId)) continue;
    const t = tracks.get(m.trackId);
    const row = rows.find((r) => r.id === m.rowId);
    if (!t || !row) continue;
    const e = estimate(row, t, a);
    matches.push({
      id: m.id,
      rowId: m.rowId,
      status: m.status,
      score: m.score,
      layer: m.layer,
      reasons: m.reasons.slice(0, 3),
      track: { id: t.id, title: t.title, artists: t.artists, isrc: t.isrc },
      estimate: { low: e.low, high: e.high, currency: e.currency },
    });
  }
  // În ordinea din listă, ca păianjenul să coboare prin document.
  const order = new Map(rows.map((r, i) => [r.id, i]));
  matches.sort((x, y) => (order.get(x.rowId) ?? 0) - (order.get(y.rowId) ?? 0));
  const matchedRows = new Set(matches.map((m) => m.rowId));

  const source: Replay["source"] = {
    id: doc.id,
    ogc: doc.ogc,
    country: doc.country,
    title: doc.title,
    format: doc.format,
    url: doc.url,
    simulated: doc.simulated,
  };

  const file = doc.format === "pdf" ? docFile(doc) : undefined;
  const table = file ? await tableOf(doc, file) : null;
  if (file && table) {
    // PDF cu text: pagina reală; chenarul fiecărui rând potrivit vine din tabelul citit pe coordonate.
    const out: ReplayRow[] = [];
    for (const r of rows) {
      if (!matchedRows.has(r.id)) continue;
      const t = r.location.row != null ? table.rows[r.location.row - 1] : undefined;
      const page = t?.page ?? r.location.page ?? 1;
      out.push({ ...toReplayRow(r, page), box: t && t.page === page ? t.box : undefined });
    }
    const pages = [...new Set([1, ...out.map((r) => r.page)])].sort((x, y) => x - y);
    return { source, pdf: true, rowCount: rows.length, pageCount: table.pages, rowsPerPage: 0, pages, rows: out, matches };
  }

  // XLSX/CSV/HTML (sau PDF fără fișier pe disc): tabel desenat, câte ROWS_PER_PAGE rânduri pe pagină.
  const pageOf = (i: number) => Math.floor(i / ROWS_PER_PAGE) + 1;
  const pages = [...new Set([1, ...rows.flatMap((r, i) => (matchedRows.has(r.id) ? [pageOf(i)] : []))])].sort((x, y) => x - y);
  const shown = new Set(pages);
  const out = rows.flatMap((r, i) => (shown.has(pageOf(i)) ? [toReplayRow(r, pageOf(i))] : []));
  return {
    source,
    pdf: false,
    rowCount: rows.length,
    pageCount: Math.max(1, pageOf(rows.length - 1)),
    rowsPerPage: ROWS_PER_PAGE,
    pages,
    rows: out,
    matches,
  };
}

/** Pentru teste: uită tabelele și indexul după hash. */
export function clearReplayCache() {
  tables.clear();
  byHash = null;
}

