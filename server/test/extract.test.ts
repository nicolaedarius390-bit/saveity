import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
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
  assert.equal(r.page, 1);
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
