import assert from "node:assert/strict";
import { test } from "node:test";
import { isrcDistance, matchRows } from "../src/match.js";
import { extractVersion, fold, normalizeRow, splitArtists } from "../src/normalize.js";
import type { Track, UnidentifiedRow } from "../src/types.js";

const catalog: Track[] = [
  { id: "t1", isrc: "ROSIM2500001", title: "Te Vas", artists: ["INNA"], featured: [], producerShare: 100 },
  { id: "t2", isrc: "ROSIM2500002", title: "Te Vas", version: "A Cappella", artists: ["INNA"], featured: [], producerShare: 100 },
  { id: "t3", isrc: "ROSIM2500003", title: "Up", artists: ["INNA"], featured: ["Sean Paul"], producerShare: 100 },
  { id: "t4", isrc: "ROSIM2500004", title: "Șoaptă", artists: ["Irina Rimes"], featured: ["The Motans"], producerShare: 100 },
];

function row(id: string, rawTitle: string, rawArtist?: string, isrc?: string): UnidentifiedRow {
  return { id, sourceId: "s", ogc: "UPFR", country: "RO", rightType: "producer", rawTitle, rawArtist, isrc, location: { url: "x" } };
}

test("fold unifică ş/ș, ţ/ț și chirilica", () => {
  assert.equal(fold("Şoaptă"), fold("Șoaptă"));
  assert.equal(fold("Ţară"), "tara");
  assert.equal(fold("Инна"), "inna");
});

test("extractVersion separă eticheta de versiune", () => {
  assert.deepEqual(extractVersion("Te Vas A Cappella"), { title: "Te Vas", version: "A Cappella" });
  assert.deepEqual(extractVersion("Te Vas (Radio Edit)"), { title: "Te Vas", version: "Radio Edit" });
  assert.deepEqual(extractVersion("Up"), { title: "Up" });
});

test("splitArtists înțelege feat., ft., &, x", () => {
  assert.deepEqual(splitArtists("Irina Rimes ft The Motans"), ["Irina Rimes", "The Motans"]);
  assert.deepEqual(splitArtists("Inna & Sean Paul"), ["Inna", "Sean Paul"]);
});

test("normalizeRow: număr + artist + titlu + versiune lipite", () => {
  const n = normalizeRow("37 Inna Te Vas A Cappella", undefined, ["INNA", "Sean Paul"]);
  assert.equal(n.title, "Te Vas");
  assert.equal(n.version, "A Cappella");
  assert.deepEqual(n.artists, ["INNA"]);
  assert.equal(n.needsSplit, false);
});

test("isrcDistance prinde o greșeală de tipar", () => {
  assert.equal(isrcDistance("ROSIM2500003", "ROSIM2500003"), 0);
  assert.equal(isrcDistance("ROSIM2500008", "ROSIM2500003"), 1);
  assert.equal(isrcDistance("abc", "ROSIM2500003"), Infinity);
});

test("matchRows: A Cappella merge pe versiunea A Cappella, nu pe original", () => {
  const { matches } = matchRows([row("r1", "37 Inna Te Vas A Cappella")], catalog);
  assert.equal(matches[0]?.trackId, "t2");
  assert.equal(matches[0]?.status, "auto");
});

test("matchRows: diacritice și feat. dau potrivire automată", () => {
  const { matches } = matchRows([row("r2", "Soapta", "Irina Rimes ft The Motans")], catalog);
  assert.equal(matches[0]?.trackId, "t4");
  assert.equal(matches[0]?.status, "auto");
});

test("matchRows: artist scris greșit ajunge la confirmare, nu automat", () => {
  const { matches } = matchRows([row("r3", "Te vas", "Ina")], catalog);
  assert.equal(matches[0]?.trackId, "t1");
  assert.equal(matches[0]?.status, "pending");
});

test("matchRows: același titlu, alt artist nu e potrivire automată", () => {
  const { matches } = matchRows([row("r4", "Up", "Alt Artist")], catalog);
  assert.ok(matches.length === 0 || matches[0].status === "pending");
});

test("matchRows: Radio Edit nu se leagă automat de original", () => {
  const { matches } = matchRows([row("r6", "Te Vas (Radio Edit)", "INNA")], catalog);
  assert.equal(matches[0]?.status, "pending");
});

test("matchRows: ISRC cu o cifră greșită e potrivit, cu motiv", () => {
  const { matches } = matchRows([row("r5", "Up", "INNA feat. Sean Paul", "ROSIM2500008")], catalog);
  assert.equal(matches[0]?.trackId, "t3");
  assert.equal(matches[0]?.layer, "isrc");
  assert.match(matches[0]!.reasons[0], /singur caracter/);
});
