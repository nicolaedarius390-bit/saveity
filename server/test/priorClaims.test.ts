import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { coveringPriorClaim, detectOgc, findClaimedTracks, parsePriorClaim } from "../src/priorClaims.js";
import type { Track } from "../src/types.js";

const track = (id: string, title: string, artists: string[], isrc = "", writers: string[] = []): Track => ({
  id,
  isrc,
  title,
  artists,
  featured: [],
  writers: writers.map((name) => ({ name, share: 100 / writers.length })),
  producerShare: 100,
});

const catalog = [
  track("t1", "5 Chiperi", ["Magnat & Feoctist"], "ROA231900001"),
  track("t2", "Doina", ["Irina Rimes"], "", ["Irina Rimes"]),
  track("t3", "Cel mai frumos cadou", ["Alt Artist"]),
  track("t4", "Hutulca", ["Ion Paladi"]),
];

const lines = (...t: string[]) => t.map((text) => ({ text, page: 1 }));

test("cerere veche: ISRC cu cratime sau spații găsește piesa", () => {
  const hits = findClaimedTracks(lines("Fonograma: RO-A23-19-00001, durata 3:12"), catalog);
  assert.deepEqual(hits.map((h) => [h.trackId, h.by]), [["t1", "isrc"]]);
});

test("cerere veche: titlu scurt doar cu artistul sau autorul alături", () => {
  assert.deepEqual(findClaimedTracks(lines("Doina, din folclor"), catalog), []);
  const hits = findClaimedTracks(lines("Titlu: Doina", "Autor: Irina Rimes"), catalog);
  assert.deepEqual(hits.map((h) => h.trackId), ["t2"]);
});

test("cerere veche: titlu lung, deosebit, ajunge singur; fără diacritice și majuscule", () => {
  const hits = findClaimedTracks(lines("1. CEL MAI FRUMOS CADOU (radio)"), catalog);
  assert.deepEqual(hits.map((h) => h.trackId), ["t3"]);
});

test("cerere veche: titlul trebuie să fie cuvânt întreg", () => {
  assert.deepEqual(findClaimedTracks(lines("Hutulcanii Ion Paladi"), catalog), []);
});

test("cerere veche: versiunile rămân separate (ISRC pe linie, sau versiunea scrisă lângă titlu)", () => {
  const cat = [
    { ...track("o", "Te Vas", ["INNA"], "ROSIM2500001") },
    { ...track("a", "Te Vas", ["INNA"], "ROSIM2500002"), version: "A Cappella" },
  ];
  assert.deepEqual(findClaimedTracks(lines("- INNA - Te Vas   ISRC RO-SIM-25-00002"), cat).map((h) => h.trackId), ["a"]);
  assert.deepEqual(findClaimedTracks(lines("Te Vas (A Cappella) - INNA"), cat).map((h) => h.trackId), ["a"]);
  assert.deepEqual(findClaimedTracks(lines("Te Vas - INNA"), cat).map((h) => h.trackId), ["o"]);
});

test("cerere veche: OGC detectat doar dacă e unul singur", () => {
  assert.equal(detectOgc(lines("Cerere de revendicare - UCMR-ADA (RO)"), ["UCMR-ADA", "CREDIDAM", "UPFR"]), "UCMR-ADA");
  assert.equal(detectOgc(lines("UCMR-ADA si CREDIDAM"), ["UCMR-ADA", "CREDIDAM"]), undefined);
});

test("cerere veche: PDF în formatul cererilor noastre; acoperă doar același OGC și aceeași vedere", async () => {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([595, 842]);
  const text = [
    "Cerere de revendicare - UCMR-ADA (RO)",
    "Titular: Global Records (label)   IBAN RO49AAAA1B31007593840000",
    "- Magnat & Feoctist - 5 Chiperi   ISRC ROA231900001",
  ];
  text.forEach((t, i) => page.drawText(t, { x: 50, y: 800 - i * 16, size: 10, font }));
  const buf = Buffer.from(await pdf.save());

  const { claim, error } = await parsePriorClaim(buf, { fileName: "veche.pdf", knownOgcs: ["UCMR-ADA", "CREDIDAM"] }, catalog);
  assert.equal(error, undefined);
  assert.equal(claim!.ogc, "UCMR-ADA");
  assert.deepEqual(claim!.hits.map((h) => h.trackId), ["t1"]);
  // din PDF păstrăm doar ce vine din catalog, nu textul (aici: IBAN-ul)
  assert.ok(!JSON.stringify(claim).includes("RO49"));

  assert.ok(coveringPriorClaim([claim!], "t1", "UCMR-ADA"));
  assert.equal(coveringPriorClaim([claim!], "t1", "CREDIDAM"), undefined);
  assert.equal(coveringPriorClaim([claim!], "t1", "UCMR-ADA", "Irina Rimes"), undefined);
});

test("cerere veche: fișier care nu e PDF dă eroare, nu cade", async () => {
  const { claim, error } = await parsePriorClaim(Buffer.from("nu e pdf"), { fileName: "x.pdf", knownOgcs: [] }, catalog);
  assert.equal(claim, undefined);
  assert.ok(error);
});
