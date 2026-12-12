import assert from "node:assert/strict";
import { test } from "node:test";
import { claimCsv, CLAIM_CSV_COLUMNS } from "../src/claims.js";
import type { Claim, DeadlineRule, Match, Track, UnidentifiedRow } from "../src/types.js";
import { deadlineFor, estimate, isTv, shareFor, type Assumptions } from "../src/value.js";

// F12.C: valoarea și termenul unei potriviri. Cifrele din cereri vin de aici, nu de la AI.

const a: Assumptions = {
  currency: "EUR",
  perHour: { UPFR: 4.5 },
  perPlay: { "UCMR-ADA": 0.2 },
  spread: [0.6, 1.4],
  defaultPerformerShare: 40,
};

const rules: DeadlineRule[] = [
  { country: "RO", ogc: "UCMR-ADA", rightType: "author", years: 3, note: "3 ani de la notificare" },
  { country: "RO", ogc: "UPFR", rightType: "producer", years: 3, note: "UPFR: 3 ani" },
  { country: "RO", ogc: "UPFR", rightType: "performer", years: 2, note: "UPFR interpreți: 2 ani" },
  { country: "DE", ogc: "GVL", rightType: "producer", years: null, note: "Germania: dreptul nu se pierde" },
];

const track = (extra: Partial<Track> = {}): Track => ({ id: "t1", isrc: "ROXXX2500001", title: "5 Chiperi", artists: ["Irina Rimes"], featured: [], producerShare: 100, ...extra });

const row = (extra: Partial<UnidentifiedRow> = {}): UnidentifiedRow => ({
  id: "r1", sourceId: "doc1", ogc: "UCMR-ADA", country: "RO", rightType: "author", rawTitle: "5 Chiperi",
  publishedAt: "2026-06-01", location: { url: "https://ucmr-ada.ro/neidentificate/download.php?cod=2026-160", page: 3, row: 7 },
  ...extra,
});

test("estimate: suma din listă × cotă, fără interval", () => {
  const e = estimate(row({ amount: 120, rightType: "producer" }), track({ producerShare: 50 }), a);
  assert.deepEqual([e.low, e.high, e.basis], [60, 60, "list_amount"]);
});

test("estimate: ore × tarif/oră × cotă, cu intervalul de incertitudine și calculul scris", () => {
  const e = estimate(row({ ogc: "UPFR", rightType: "producer", hours: 10 }), track(), a);
  assert.equal(e.basis, "assumption");
  assert.ok(Math.abs(e.low - 27) < 1e-9 && Math.abs(e.high - 63) < 1e-9, `${e.low}–${e.high}`);
  assert.match(e.assumption!, /10 ore × 4.5 EUR\/oră \(UPFR\) × cotă 100%/);
});

test("estimate: difuzări × tarif/difuzare, iar cota autorilor vine din catalog", () => {
  const t = track({ writers: [{ name: "Irina Rimes", share: 25 }, { name: "Maxim Săcultan", share: 25 }] });
  const e = estimate(row({ plays: 10 }), t, a);
  // 10 × 0,2 × 50% = 1 EUR, interval 0,6–1,4
  assert.ok(Math.abs(e.low - 0.6) < 1e-9 && Math.abs(e.high - 1.4) < 1e-9, `${e.low}–${e.high}`);
  assert.match(e.assumption!, /cotă 50%/);
});

test("estimate: fără ore, difuzări sau tarif pentru OGC → 0, cu motivul scris", () => {
  const e = estimate(row({ ogc: "GVL", country: "DE", plays: 5 }), track(), a);
  assert.deepEqual([e.low, e.high], [0, 0]);
  assert.equal(e.assumption, "fără date de utilizare în listă");
});

test("shareFor: producător din catalog, interpret din ipoteze, autori fără cote → 100%", () => {
  assert.equal(shareFor(track({ producerShare: 70 }), "producer", a), 0.7);
  assert.equal(shareFor(track(), "performer", a), 0.4);
  assert.equal(shareFor(track(), "author", a), 1);
});

test("deadlineFor: data publicării + anii din regulă, cu zilele rămase", () => {
  const d = deadlineFor(row(), rules, new Date("2026-12-12T00:00:00Z"));
  assert.equal(d.date, "2029-06-01");
  assert.equal(d.daysLeft, 902);
  assert.equal(d.rule, "3 ani de la notificare");
});

test("deadlineFor: regula pe tipul de drept are prioritate; termenul trecut dă zile negative", () => {
  const d = deadlineFor(row({ ogc: "UPFR", rightType: "performer", publishedAt: "2024-01-05" }), rules, new Date("2026-12-12T00:00:00Z"));
  assert.equal(d.date, "2026-01-05");
  assert.ok(d.daysLeft! < 0);
  assert.equal(d.rule, "UPFR interpreți: 2 ani");
});

test("deadlineFor: years null, dată lipsă și țară fără regulă nu inventează o dată", () => {
  assert.deepEqual(deadlineFor(row({ ogc: "GVL", country: "DE", rightType: "producer" }), rules), {
    date: null, daysLeft: null, rule: "Germania: dreptul nu se pierde",
  });
  const noDate = deadlineFor(row({ publishedAt: undefined }), rules);
  assert.equal(noDate.date, null);
  assert.match(noDate.rule, /lipsește data publicării/);
  assert.match(deadlineFor(row({ country: "PL", ogc: "ZPAV" }), rules).rule, /fără regulă/);
});

test("claimCsv: antetul, un rând per rând de pe listă, cifrele din cod și BOM pentru Excel", () => {
  const t = track({ writers: [{ name: "Irina Rimes", share: 50 }] });
  const rows = [row({ id: "r1", ref: "159374395", plays: 10, program: "Concert Irina Rimes" }), row({ id: "r2", ref: "159374396", plays: 5 })];
  const matches = rows.map((r): Match => ({
    id: `m_${r.id}`, rowId: r.id, trackId: t.id, score: 0.95, layer: "fuzzy", reasons: [], status: "auto",
    normalized: { title: "5 Chiperi", artists: [], featured: [] },
  }));
  const claim = { id: "c1", matchIds: matches.map((m) => m.id), ogc: "UCMR-ADA" } as Claim;
  const csv = claimCsv(claim, { matches, rows, catalog: [t] }, a, rules);
  assert.ok(csv.startsWith("﻿"));
  const lines = csv.slice(1).split(/\r?\n/);
  assert.equal(lines.length, 3);
  assert.equal(lines[0], CLAIM_CSV_COLUMNS.join(","));
  assert.match(lines[1], /^159374395,5 Chiperi,.*Concert Irina Rimes.*,50,0\.60,1\.40,EUR,.*2029-06-01,95,https:\/\/ucmr-ada\.ro/);
  assert.match(lines[2], /^159374396,.*,50,0\.30,0\.70,EUR,/);
});

// F7.C: TV/cablu are tariful lui

test("isTv: posturile TV, cablul și listele „-TV.xlsx” sunt TV; radioul nu", () => {
  assert.equal(isTv(row({ broadcaster: "Pro Tv International" })), true);
  assert.equal(isTv(row({ location: { url: "https://credidam.ro/wp/wp-content/uploads/2026/11/Iun-2026-TV.xlsx" } })), true);
  assert.equal(isTv(row({ period: "2026-160 Cablu ProTV International - Q1 2026" })), true);
  assert.equal(isTv(row({ broadcaster: "Kiss FM" })), false);
  assert.equal(isTv(row({ broadcaster: "Radio ZU" })), false);
});

test("estimate: rândul TV folosește tariful TV; fără tarif TV, pe cel de radio", () => {
  const withTv: Assumptions = { ...a, perHourTv: { UPFR: 9 } };
  const tvRow = row({ ogc: "UPFR", rightType: "producer", hours: 10, broadcaster: "Pro Tv International" });
  const e = estimate(tvRow, track(), withTv);
  assert.ok(Math.abs(e.low - 54) < 1e-9, `${e.low}`); // 10 × 9 × 100% × 0,6
  assert.match(e.assumption!, /9 EUR\/oră \(UPFR, TV\)/);
  const radio = estimate(row({ ogc: "UPFR", rightType: "producer", hours: 10, broadcaster: "Kiss FM" }), track(), withTv);
  assert.match(radio.assumption!, /4.5 EUR\/oră \(UPFR\)/);
  const noTvRate = estimate(tvRow, track(), a);
  assert.match(noTvRate.assumption!, /4.5 EUR\/oră \(UPFR, TV\)/);
});
