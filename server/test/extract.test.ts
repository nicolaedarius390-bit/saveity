import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { cleanProgram, rowsFromTable, toSeconds } from "../src/extract/columns.js";
import { fromPdf } from "../src/extract/index.js";

const pdf = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../data/lists/ucmr-ada_neidentificate_2026-160.pdf");

test("PDF UCMR-ADA 2026-160: tabelul se citește din coordonate, fără AI", { skip: !fs.existsSync(pdf) }, async () => {
  const { rows } = await fromPdf(fs.readFileSync(pdf), "UCMR-ADA RO");
  assert.equal(rows.length, 3431);
  assert.equal(new Set(rows.map((r) => r.ref)).size, 3431);
  const r = rows.find((x) => x.ref === "159374395")!;
  assert.equal(r.title, "5 Chiperi");
  assert.equal(r.artist, "Magnat & Feoctist X Irina Rimes");
  assert.match(r.author!, /Rimes Irina/);
  assert.equal(r.durationSec, 184);
  assert.equal(r.plays, 1);
  assert.equal(r.broadcaster, "Pro Tv International");
  assert.equal(r.program, "Concert Irina Rimes Descantatele");
  assert.equal(r.page, 1);
});

test("cleanProgram: emisiunea fără repetiții și fără varianta „X (Y)”", () => {
  assert.equal(cleanProgram("Protevelion 2026 | Revelion 2025 | Protevelion 2026 (revelion 2025)"), "Protevelion 2026 | Revelion 2025");
  assert.equal(
    cleanProgram("Umami: Al 5 Lea Gust | Umami: Al 5 Lea Gust 2025 | Umami: Al 5 Lea Gust | Umami: Al 5 Lea Gust (umami: Al 5 Lea Gust 2025)"),
    "Umami: Al 5 Lea Gust | Umami: Al 5 Lea Gust 2025",
  );
  assert.equal(cleanProgram("Vorbeste Lumea (sezonul 2)"), "Vorbeste Lumea (sezonul 2)");
  assert.equal(cleanProgram(""), undefined);
  // capete din rândurile vecine, prinse la ruperea celulei în PDF
  assert.equal(cleanProgram("La Maruta | La Maruta 2026 | La Maruta (la Maruta 2026) Atletico Textila |"), "La Maruta | La Maruta 2026");
  assert.equal(cleanProgram("Toamna 2016) Protevelion 2026 | Revelion 2025 | Protevelion 2026 (revelion 2025)"), "Protevelion 2026 | Revelion 2025");
  assert.equal(
    cleanProgram("Descantatele | Concert Irina Rimes Descantatele | Concert Irina Rimes Descantatele (concert Irina Rimes"),
    "Concert Irina Rimes Descantatele",
  );
});

test("PDF UCMR-ADA: rândul rupt între paginile 15 și 16 rămâne întreg", { skip: !fs.existsSync(pdf) }, async () => {
  const { rows } = await fromPdf(fs.readFileSync(pdf), "UCMR-ADA RO");
  const r = rows.find((x) => x.ref === "159374599")!;
  assert.equal(r.title, "Marturisire");
  assert.equal(r.artist, "Loredana | Orchestra Filarmonicii George Enescu Botosani Banda Agurida");
  const prev = rows.find((x) => x.ref === "159374598")!;
  assert.equal(prev.author, "Minodora X Alexia");
  assert.equal(prev.artist, undefined);
});

test("Excel UPFR: Usage Data Id ca ID, ISRC, durata ca oră Excel", () => {
  const rows = rowsFromTable([
    ["Usage Data Id", "Apollon track Id", "Label", "Durata (hh:min:sec)", "Titlu fonogramei", "Artist interpret / formatie/ Grup", "ISRC", "Titlu grup piese / Album"],
    [3408729, 530088149, "Sacro Music", new Date("1899-12-30T00:03:30.000Z"), "RINTINTIN", "MËSTIZA", "FRX282510470", null],
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].ref, "3408729");
  assert.equal(rows[0].title, "RINTINTIN");
  assert.equal(rows[0].artist, "MËSTIZA");
  assert.equal(rows[0].isrc, "FRX282510470");
  assert.equal(rows[0].durationSec, 210);
});

test("Excel CREDIDAM: antet lipit („TitluPiesa”), artistul „Farainfo” (fără info) e lipsă", () => {
  const rows = rowsFromTable([
    ["TitluPiesa", "ArtistP", "MinDifuz", "SecDifuz"],
    ["01 FA NANA LUMINA N CASA Blues", "Farainfo | Farainfo", 0, 377],
    ["Soapta", "Irina Rimes | Irina Rimes", 1, 5],
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].artist, undefined);
  assert.equal(rows[0].durationSec, 377);
  assert.equal(rows[1].artist, "Irina Rimes");
  assert.equal(rows[1].durationSec, 65);
});

test("toSeconds: oră Excel, fracție de zi, „hh:mm:ss”, „mm:ss”", () => {
  assert.equal(toSeconds(new Date("1899-12-30T00:03:30.000Z")), 210);
  assert.equal(toSeconds(210 / 86400), 210);
  assert.equal(toSeconds("00:03:30"), 210);
  assert.equal(toSeconds("3:30"), 210);
  assert.equal(toSeconds(""), undefined);
});

test("antet: o coloană primește un singur câmp („Durata ore” e ore)", () => {
  const rows = rowsFromTable([["Titlu", "Artist", "Durata ore"], ["X", "Y", 2]]);
  assert.equal(rows[0].hours, 2);
  assert.equal(rows[0].durationSec, undefined);
});
