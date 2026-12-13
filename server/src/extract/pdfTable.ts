import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { mapHeaders } from "./columns.js";

// Tabele din PDF-uri generate (wkhtmltopdf, rapoarte): citim textul cu poziții și îl așezăm pe coloane.
// Coloanele vin din rândul de antet (de obicei doar pe prima pagină și păstrează aceleași x pe toate paginile).
// Un rând de tabel începe la fiecare text din prima coloană (ID, Nr); celulele lungi se rup pe mai multe linii
// deasupra și dedesubtul lui, așa că fiecare rând ține până la jumătatea distanței față de vecini.

interface Item {
  x: number;
  y: number;
  /** lățimea și înălțimea textului, în unitățile paginii (pentru chenarul rândului) */
  w: number;
  h: number;
  str: string;
}

/** Chenarul unui rând pe pagină, în coordonatele PDF (originea jos-stânga): [x0, y0, x1, y1]. */
export type Box = [number, number, number, number];

function boxOf(items: Item[]): Box | undefined {
  if (items.length === 0) return undefined;
  const r = (n: number) => Math.round(n * 10) / 10;
  return [
    r(Math.min(...items.map((i) => i.x))),
    r(Math.min(...items.map((i) => i.y))),
    r(Math.max(...items.map((i) => i.x + i.w))),
    r(Math.max(...items.map((i) => i.y + i.h))),
  ];
}

export interface PdfTable {
  header: string[];
  /** fiecare rând: celulele, pagina (de la 1) și chenarul lui pe pagină (pentru păianjenul din Panou) */
  rows: { cells: string[]; page: number; box?: Box }[];
  pages: number;
}

const X_TOLERANCE = 3;

function findHeader(items: Item[]): { y: number; cols: { x: number; name: string }[] } | null {
  const lines = new Map<number, Item[]>();
  for (const it of items) {
    const key = Math.round(it.y);
    lines.set(key, [...(lines.get(key) ?? []), it]);
  }
  for (const [y, line] of [...lines.entries()].sort((a, b) => b[0] - a[0])) {
    if (line.length < 3) continue;
    const sorted = [...line].sort((a, b) => a.x - b.x);
    // antet = are „titlu” și încă cel puțin 2 coloane cunoscute (altfel „Titlu Nespecificat” dintr-o celulă ar trece drept antet)
    const mapped = mapHeaders(sorted.map((i) => i.str));
    if (mapped.title != null && Object.keys(mapped).length >= 3) {
      return { y, cols: sorted.map((i) => ({ x: i.x, name: i.str.trim() })) };
    }
  }
  return null;
}

function columnOf(x: number, cols: { x: number }[]): number {
  let idx = -1;
  for (let i = 0; i < cols.length; i++) if (x + X_TOLERANCE >= cols[i].x) idx = i;
  return idx;
}

/** table = null dacă PDF-ul nu are text sau nu găsim un antet cu „titlu” (atunci încearcă Claude). */
export async function pdfTable(buf: Buffer): Promise<{ table: PdfTable | null; pages: number }> {
  const task = getDocument({ data: new Uint8Array(buf), verbosity: 0 });
  const doc = await task.promise;
  let header: { y: number; cols: { x: number; name: string }[] } | null = null;
  const rows: PdfTable["rows"] = [];
  // începutul unui rând rupt la final de pagină; se lipește de primul rând al paginii următoare
  let carry: string[][] | null = null;

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const items: Item[] = [];
    for (const it of content.items) {
      if (!("str" in it) || !it.str.trim()) continue;
      items.push({ x: it.transform[4], y: it.transform[5], w: it.width, h: it.height || Math.abs(it.transform[3]), str: it.str.trim() });
    }
    page.cleanup();

    const h = findHeader(items);
    if (h) header = h;
    if (!header) continue;
    const cols = header.cols;
    // pe pagina cu antet, ignorăm tot ce e deasupra lui (titlul documentului) și antetul însuși
    const body = items.filter((i) => !h || i.y < h.y - 1);

    // ancorele: textele din prima coloană, de sus în jos; liniile apropiate (aceeași celulă) se unesc
    const anchors: number[] = [];
    for (const it of body.filter((i) => columnOf(i.x, cols) === 0).sort((a, b) => b.y - a.y)) {
      if (anchors.length === 0 || anchors[anchors.length - 1] - it.y > 4) anchors.push(it.y);
    }
    if (anchors.length === 0) continue;

    const top = h ? h.y - 1 : Infinity;
    for (let r = 0; r < anchors.length; r++) {
      const upper = r === 0 ? top : (anchors[r - 1] + anchors[r]) / 2;
      const lower = r === anchors.length - 1 ? -Infinity : (anchors[r] + anchors[r + 1]) / 2;
      const inRow = body.filter((i) => i.y <= upper && i.y > lower).sort((a, b) => b.y - a.y || a.x - b.x);
      let mine = inRow;
      let next: Item[] = [];
      if (r === 0 && !h && rows.length > 0) {
        // Invers: ce urcă deasupra primului ID mai mult decât coboară rândul sub el e finalul
        // rândului de pe pagina anterioară.
        const down = Math.max(0, ...mine.filter((i) => i.y <= anchors[r]).map((i) => anchors[r] - i.y));
        const limit = anchors[r] + down + 4;
        const tail = mine.filter((i) => i.y > limit);
        if (tail.length > 0 && anchors.length > 1) {
          mine = mine.filter((i) => i.y <= limit);
          const prev = rows[rows.length - 1];
          for (const it of tail) {
            const c = columnOf(it.x, cols);
            if (c >= 0) prev.cells[c] = `${prev.cells[c]} ${it.str}`.trim();
          }
        }
      }
      if (r === anchors.length - 1) {
        // Celulele stau centrate pe ID. Ce coboară sub ultimul ID mai mult decât urcă rândul deasupra lui
        // e începutul rândului următor, al cărui ID a ajuns pe pagina următoare.
        const up = Math.max(0, ...inRow.map((i) => i.y - anchors[r]));
        const limit = anchors[r] - up - 4;
        mine = inRow.filter((i) => i.y >= limit);
        next = inRow.filter((i) => i.y < limit);
      }
      const cells: string[][] = cols.map(() => []);
      if (r === 0 && carry) carry.forEach((parts, c) => cells[c].push(...parts));
      for (const it of mine) {
        const c = columnOf(it.x, cols);
        if (c >= 0) cells[c].push(it.str);
      }
      rows.push({ cells: cells.map((parts) => parts.join(" ").replace(/\s+/g, " ").trim()), page: p, box: boxOf(mine) });
      if (r === anchors.length - 1) {
        carry = next.length > 0 ? cols.map(() => [] as string[]) : null;
        for (const it of next) {
          const c = columnOf(it.x, cols);
          if (c >= 0) carry![c].push(it.str);
        }
      }
    }
  }

  const pages = doc.numPages;
  await task.destroy();
  if (!header || rows.length === 0) return { table: null, pages };
  return { table: { header: header.cols.map((c) => c.name), rows, pages }, pages };
}
