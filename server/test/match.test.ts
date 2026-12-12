import assert from "node:assert/strict";
import { test } from "node:test";
import { CatalogIndex, isrcDistance, matchRows, splitAuthors, tokenKeys } from "../src/match.js";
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

test("splitArtists: actele cunoscute („Magnat & Feoctist”) rămân întregi", () => {
  assert.deepEqual(splitArtists("Magnat & Feoctist X Irina Rimes"), ["Magnat & Feoctist", "Irina Rimes"]);
  assert.deepEqual(splitArtists("MAGNAT  &  FEOCTIST feat. INNA"), ["Magnat & Feoctist", "INNA"]);
  // altfel „&” desparte în continuare
  assert.deepEqual(splitArtists("INNA & Sean Paul"), ["INNA", "Sean Paul"]);
  // un act cu separator din catalog e protejat la fel
  assert.deepEqual(splitArtists("Paula Seling & Ovi x INNA", ["Paula Seling & Ovi"]), ["Paula Seling & Ovi", "INNA"]);
  // numele trebuie să fie întreg, nu bucată din alt cuvânt
  assert.deepEqual(splitArtists("SuperMagnat & Feoctist"), ["SuperMagnat", "Feoctist"]);
  const n = normalizeRow("5 Chiperi", "Magnat & Feoctist X Irina Rimes", ["Irina Rimes"]);
  assert.deepEqual(n.artists, ["Magnat & Feoctist"]);
  assert.deepEqual(n.featured, ["Irina Rimes"]);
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

test("matchRows: titlul identic nu ajunge când numele de pe rând nu sunt ale piesei (liste reale)", () => {
  const cat: Track[] = [
    { id: "a1", isrc: "ROGRA1900001", title: "Vorbeste Lumea", artists: ["Antonia"], featured: [], producerShare: 100 },
    { id: "a2", isrc: "ROGRA1900002", title: "Intro", artists: ["The Motans"], featured: [], producerShare: 100 },
  ];
  // UCMR-ADA: muzica emisiunii, cu autorii ei
  assert.equal(matchRows([workRow("v1", "Vorbeste Lumea", undefined, "Adela Popescu Gabriel Coveseanu")], cat).matches.length, 0);
  // UPFR: alt artist pe același titlu
  assert.equal(matchRows([{ ...row("v2", "INTRO (FEAT. FRANKIE HI-NRG MC)", "DJ FASTCUT"), ogc: "UPFR", rightType: "producer" }], cat).matches.length, 0);
  // CREDIDAM: titlu generic fără niciun nume
  assert.equal(matchRows([row("v3", "INTRO")], cat).matches.length, 0);
});

test("matchRows: ISRC diferit pe rând → cel mult de confirmat", () => {
  const cat: Track[] = [{ id: "b1", isrc: "ROGRA1900003", title: "Arde", artists: ["Alina Eremia"], featured: [], producerShare: 100 }];
  const { matches } = matchRows([{ ...row("w1", "Arde", "Alina Eremia"), isrc: "FRX282510470", rightType: "producer" }], cat);
  assert.equal(matches[0]?.status, "pending");
  assert.ok(matches[0]!.reasons.some((r) => r.startsWith("ISRC diferit")));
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

// Cazuri din lista reală UCMR-ADA 2026-160 (opere muzicale neidentificate)

function workRow(id: string, rawTitle: string, rawArtist?: string, rawAuthor?: string): UnidentifiedRow {
  return { ...row(id, rawTitle, rawArtist), ogc: "UCMR-ADA", rightType: "author", rawAuthor };
}

const works: Track[] = [
  { id: "w1", isrc: "ROXXX2500001", title: "5 Chiperi", artists: ["Irina Rimes"], featured: ["Magnat", "Feoctist"], producerShare: 100,
    writers: [{ name: "Irina Rimes", share: 50 }, { name: "Maxim Sacultan", share: 50 }] },
  { id: "w2", isrc: "ROXXX2500002", title: "Doina Doina", artists: ["Irina Rimes"], featured: [], producerShare: 100 },
  ...catalog,
];

test("matchRows: operă cu interpret și autori scriși „Nume Prenume” se potrivește automat", () => {
  const { matches } = matchRows(
    [workRow("u1", "5 Chiperi", "Magnat & Feoctist X Irina Rimes", "Sacultan Maxim / Canatui Feoctist / Rimes Irina / Sinulescu Benone")],
    works,
  );
  assert.equal(matches[0]?.trackId, "w1");
  assert.equal(matches[0]?.status, "auto");
  assert.ok(matches[0]!.reasons.some((r) => r.startsWith("autor găsit")));
});

test("matchRows: actul „Magnat & Feoctist” se potrivește și când catalogul îl are întreg", () => {
  const act: Track[] = [
    { id: "w9", isrc: "ROXXX2500009", title: "5 Chiperi", artists: ["Magnat & Feoctist"], featured: ["Irina Rimes"], producerShare: 100,
      writers: [{ name: "Irina Rimes", share: 50 }, { name: "Maxim Sacultan", share: 50 }] },
  ];
  const { matches } = matchRows([workRow("u9", "5 Chiperi", "Magnat & Feoctist X Irina Rimes", "Sacultan Maxim / Rimes Irina")], act);
  assert.equal(matches[0]?.trackId, "w9");
  assert.equal(matches[0]?.status, "auto");
  assert.ok(matches[0]!.reasons.some((r) => r.includes("Magnat & Feoctist")));
});

test("matchRows: interpret scris greșit și lipit („Irima Rimes Damian Draghici”) ajunge la confirmare", () => {
  const { matches } = matchRows([workRow("u2", "Doina Doina", "Irima Rimes Damian Draghici")], works);
  assert.equal(matches[0]?.trackId, "w2");
  assert.equal(matches[0]?.status, "pending");
});

test("matchRows: rânduri fără artist și cu titlu doar asemănător nu devin potriviri", () => {
  const rows = ["1 Sneaky Pizzicato Comedy Wav Wav", "Are Are", "Upm Rcal1062 47 Laughter Main", "Body And Soul Superfemei", "Titlu Nespecificat"]
    .map((t, i) => workRow(`u3${i}`, t));
  assert.equal(matchRows(rows, works).matches.length, 0);
});

test("matchRows: fără artist, titlul identic merge doar la confirmare", () => {
  const { matches } = matchRows([workRow("u4", "Doina Doina")], works);
  assert.equal(matches[0]?.trackId, "w2");
  assert.equal(matches[0]?.status, "pending");
});

test("matchRows: titlu doar asemănător și autori străini („Dulce Drama” ≠ „Dulce amară”) nu e potrivire", () => {
  const tracks: Track[] = [{ id: "w3", isrc: "", title: "Dulce amară", artists: ["Irina Rimes"], featured: [], producerShare: 100 }];
  const { matches } = matchRows([workRow("u5", "Dulce Drama", undefined, "Sorina Ceugea X Daniela Gyorfi")], tracks);
  assert.equal(matches.length, 0);
});

test("splitAuthors desparte autorii pe /, |, X, &", () => {
  assert.deepEqual(splitAuthors("Sorina Ceugea X Daniela Gyorfi"), ["Sorina Ceugea", "Daniela Gyorfi"]);
  assert.deepEqual(splitAuthors("Sacultan Maxim / Rimes Irina | Rimes Irina"), ["Sacultan Maxim", "Rimes Irina"]);
});

// Prefiltrul F6: rândul se compară doar cu piesele cu care are un început de cuvânt comun.

test("tokenKeys: începutul cuvintelor, fără cuvinte de legătură și numere", () => {
  assert.deepEqual([...tokenKeys(["Te Vas (Radio Edit)", "INNA feat. Sean Paul"])].sort(), ["inn", "pau", "sea", "te", "vas"]);
  assert.deepEqual([...tokenKeys(["5 Chiperi"])], ["chi"]);
});

test("CatalogIndex: greșeala de la coada cuvântului trece, piesele fără nimic comun nu", () => {
  const idx = new CatalogIndex(works);
  const ids = (r: UnidentifiedRow) => idx.candidates(r, normalizeRow(r.rawTitle, r.rawArtist, [])).map((t) => t.id).sort();
  assert.deepEqual(ids(workRow("p1", "Doina Doinna")), ["w2"]);
  assert.deepEqual(ids(workRow("p2", "Umami Al 5 Lea Gust", undefined, "Artlist Io")), []);
  // autorul singur aduce piesa, chiar dacă titlul e scris altfel
  assert.ok(ids(workRow("p3", "Cinci Chiperi", undefined, "Sacultan Maxim")).includes("w1"));
});

test("matchRows: prefiltrul dă același rezultat ca fără el, pe toate cazurile de mai sus", () => {
  const rows = [
    row("q1", "37 Inna Te Vas A Cappella"), row("q2", "Soapta", "Irina Rimes ft The Motans"), row("q3", "Te vas", "Ina"),
    row("q4", "Up", "INNA feat. Sean Paul", "ROSIM2500008"),
    workRow("q5", "5 Chiperi", "Magnat & Feoctist X Irina Rimes", "Sacultan Maxim / Rimes Irina"),
    workRow("q6", "Doina Doina", "Irima Rimes Damian Draghici"),
  ];
  const { matches } = matchRows(rows, works);
  assert.deepEqual(matches.map((m) => `${m.rowId}:${m.trackId}:${m.status}`), [
    "q1:t2:auto", "q2:t4:auto", "q3:t1:pending", "q4:t3:auto", "q5:w1:auto", "q6:w2:pending",
  ]);
});
