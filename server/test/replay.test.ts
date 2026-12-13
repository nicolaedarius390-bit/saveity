import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { pdfTable } from "../src/extract/pdfTable.js";
import type { Match, SourceDocument, UnidentifiedRow } from "../src/types.js";

// Starea testului: un fișier care nu există, ca getState() să pornească din catalog, fără să atingă data/state.json.
process.env.STATE_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "rr-replay-")), "state.json");
const { getState } = await import("../src/store.js");
const { buildReplay, ROWS_PER_PAGE } = await import("../src/replay.js");

const pdf = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../data/lists/ucmr-ada_neidentificate_2026-160.pdf");

test("pdfTable: fiecare rând are chenarul lui pe pagină (pentru păianjen)", { skip: !fs.existsSync(pdf) }, async () => {
  const { table } = await pdfTable(fs.readFileSync(pdf));
  assert.ok(table);
  const i = table.rows.findIndex((r) => r.cells.includes("5 Chiperi"));
  const r = table.rows[i];
  assert.equal(r.page, 1);
  const [x0, y0, x1, y1] = r.box!;
  assert.ok(x0 < x1 && y0 < y1, "chenar cu arie");
  assert.ok(x0 >= 0 && x1 <= 850 && y0 >= 0 && y1 <= 620, "în pagina A4 culcată");
  // rândul următor e mai jos pe pagină (y mai mic în coordonatele PDF)
  const next = table.rows[i + 1];
  if (next.page === 1) assert.ok(next.box![3] <= y1);
  assert.equal(table.rows.filter((x) => !x.box).length, 0);
});

function doc(id: string, format: SourceDocument["format"], file?: string): SourceDocument {
  return {
    id,
    seedId: "local",
    url: "https://exemplu.ro/lista",
    format,
    ogc: "UCMR-ADA",
    country: "RO",
    rightType: "author",
    title: id,
    hash: id,
    fetchedAt: new Date().toISOString(),
    isUnidentifiedList: true,
    file,
  };
}

function row(sourceId: string, i: number, title: string, page?: number): UnidentifiedRow {
  return {
    id: `${sourceId}_${page ?? 0}_${i}`,
    sourceId,
    ogc: "UCMR-ADA",
    country: "RO",
    rightType: "author",
    rawTitle: title,
    location: { url: "https://exemplu.ro/lista", page, row: i },
  };
}

function match(r: UnidentifiedRow, trackId: string, status: Match["status"]): Match {
  return {
    id: `m_${r.id}`,
    rowId: r.id,
    trackId,
    score: 0.95,
    layer: "fuzzy",
    reasons: ["titlu identic"],
    status,
    normalized: { title: r.rawTitle, artists: [], featured: [] },
  };
}

test("replay pe CSV: tabel desenat, se oprește pe prima pagină și pe cea cu potrivirea", async () => {
  const s = getState();
  const track = s.catalog[0];
  s.sources.push(doc("doc_csv", "csv"));
  const rows = Array.from({ length: 30 }, (_, i) => row("doc_csv", i + 1, i === 26 ? track.title : `Altă piesă ${i}`));
  s.rows.push(...rows);
  s.matches.push(match(rows[26], track.id, "auto"));

  const r = (await buildReplay("doc_csv"))!;
  assert.equal(r.pdf, false);
  assert.equal(r.rowCount, 30);
  assert.equal(r.rowsPerPage, ROWS_PER_PAGE);
  assert.deepEqual(r.pages, [1, 2]);
  assert.equal(r.pageCount, 2);
  assert.equal(r.rows.length, 30);
  assert.equal(r.matches.length, 1);
  assert.equal(r.matches[0].track.title, track.title);
  assert.equal(r.rows.find((x) => x.id === rows[26].id)!.page, 2);
});

test("replay pe PDF: pagina reală, rândul potrivit are chenar", { skip: !fs.existsSync(pdf) }, async () => {
  const s = getState();
  const track = s.catalog[0];
  s.sources.push(doc("doc_pdf", "pdf", "lists/ucmr-ada_neidentificate_2026-160.pdf"));
  const { table } = await pdfTable(fs.readFileSync(pdf));
  const i = table!.rows.findIndex((x) => x.cells.includes("5 Chiperi"));
  const r1 = row("doc_pdf", i + 1, "5 Chiperi", 1);
  s.rows.push(row("doc_pdf", 1, "Prima", 1), r1);
  s.matches.push(match(r1, track.id, "pending"));

  const r = (await buildReplay("doc_pdf"))!;
  assert.equal(r.pdf, true);
  assert.equal(r.pageCount, table!.pages);
  assert.deepEqual(r.pages, [1]);
  assert.equal(r.rows.length, 1, "pe PDF trimitem doar rândurile potrivite");
  assert.deepEqual(r.rows[0].box, table!.rows[i].box);
});

test("replay: lista care nu există", async () => {
  assert.equal(await buildReplay("doc_nu_exista"), null);
});
