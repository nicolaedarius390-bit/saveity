import assert from "node:assert/strict";
import { test } from "node:test";
import { exportCatalogCsv, importCatalogCsv, mergeCatalog } from "../src/catalog.js";

const CSV = `isrc,title,version,artists,featured,writers,label,producerShare
RO-SIM-25-00001,Te Vas,,INNA,,,Global Records,100
ROSIM2500004,Șoaptă,,Irina Rimes,The Motans,Irina Rimes:50;Denis Roabeș:50,Global Records,
,Doina Doina,,Irina Rimes,Damian Drăghici,Irina Rimes;Damian Drăghici,,
XX,Fără ISRC bun,,INNA,,,,
ROSIM2500006,,,INNA,,,,
`;

test("importCatalogCsv: ISRC normalizat, liste cu „;”, cote de autor, implicite", () => {
  const { tracks, errors } = importCatalogCsv(CSV);
  assert.equal(tracks.length, 3);
  assert.equal(tracks[0].isrc, "ROSIM2500001");
  assert.equal(tracks[0].id, "t_ROSIM2500001");
  assert.equal(tracks[0].producerShare, 100);
  assert.deepEqual(tracks[1].featured, ["The Motans"]);
  assert.deepEqual(tracks[1].writers, [{ name: "Irina Rimes", share: 50 }, { name: "Denis Roabeș", share: 50 }]);
  assert.equal(tracks[1].producerShare, 100, "cota implicită e 100");
  assert.deepEqual(tracks[2].writers?.map((w) => w.share), [50, 50], "fără cote: părți egale");
  assert.match(tracks[2].id, /^t_[0-9a-f]{12}$/, "fără ISRC: id stabil din titlu + artiști");
  assert.deepEqual(errors.map((e) => e.line), [5, 6]);
  assert.match(errors[0].message, /ISRC invalid/);
  assert.match(errors[1].message, /titlul/);
});

test("importCatalogCsv: fără ISRC, același titlu + artist reimportat are același id", () => {
  const a = importCatalogCsv(CSV).tracks[2].id;
  const b = importCatalogCsv("title,artists\nDoina Doina,Irina Rimes\n").tracks[0].id;
  assert.equal(a, b);
});

test("exportCatalogCsv + importCatalogCsv dau același catalog", () => {
  const { tracks } = importCatalogCsv(CSV);
  const again = importCatalogCsv(exportCatalogCsv(tracks)).tracks;
  assert.deepEqual(again, tracks);
});

test("mergeCatalog: piesele importate le înlocuiesc pe cele cu același id", () => {
  const { tracks } = importCatalogCsv(CSV);
  const merged = mergeCatalog(tracks, [{ ...tracks[0], title: "Te Vas (nou)" }]);
  assert.equal(merged.length, 3);
  assert.equal(merged[0].title, "Te Vas (nou)");
});
