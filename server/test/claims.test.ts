import assert from "node:assert/strict";
import { test } from "node:test";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument } from "pdf-lib";
import { loadFonts, printable } from "../src/claims.js";

test("PDF cerere: fontul păstrează diacriticele și chirilica, sedila devine virgulă, ce lipsește dispare", async () => {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(loadFonts().regular, { subset: true });
  assert.equal(printable("Cotă revendicată, însoțire, ÎÂĂȘȚ", font), "Cotă revendicată, însoțire, ÎÂĂȘȚ");
  assert.equal(printable("Şoaptă, Ţară", font), "Șoaptă, Țară");
  assert.equal(printable("Инна „5 Chiperi” – OK", font), "Инна „5 Chiperi” – OK");
  assert.equal(printable("muzică 🎵 中文", font), "muzică  ");
  // textul rezultat se poate scrie fără eroare
  pdf.addPage().drawText(printable("Mulțumim 🎵", font), { font, size: 10 });
  assert.ok((await pdf.save()).length > 0);
});

// F8: o cerere per titular + OGC + listă

import { earliestDeadline, groupClaims, sumEstimates, type ClaimItem } from "../src/claims.js";
import type { Deadline, Estimate, Track, UnidentifiedRow } from "../src/types.js";

function item(id: string, opts: { holder?: string; ogc?: string; source?: string; track?: string; share?: number; low?: number; date?: string | null; basis?: Estimate["basis"] }): ClaimItem {
  const track = { id: opts.track ?? "t1", title: "5 Chiperi", artists: ["Irina Rimes"], featured: [], producerShare: 100 } as unknown as Track;
  const row = { id: `r_${id}`, sourceId: opts.source ?? "doc1", ogc: opts.ogc ?? "UCMR-ADA", country: "RO", rightType: "author", rawTitle: "5 Chiperi", location: { url: "x" } } as UnidentifiedRow;
  const low = opts.low ?? 1;
  const deadline: Deadline = opts.date === null ? { date: null, daysLeft: null, rule: "fără termen" } : { date: opts.date ?? "2029-06-01", daysLeft: 900, rule: "3 ani" };
  return {
    match: { id, rowId: row.id, trackId: track.id, score: 1, layer: "fuzzy", reasons: [], status: "auto", normalized: { title: "5 Chiperi", artists: [], featured: [] } },
    row, track, holder: opts.holder ?? "Irina Rimes", role: "author", share: opts.share ?? 50,
    estimate: { low, high: low * 2, currency: "EUR", basis: opts.basis ?? "assumption" }, deadline,
  };
}

test("groupClaims: aceeași listă și același titular dau o singură cerere cu toate piesele", () => {
  const claims = groupClaims([item("m1", {}), item("m2", { track: "t2" }), item("m3", {})]);
  assert.equal(claims.length, 1);
  assert.deepEqual(claims[0].matchIds, ["m1", "m2", "m3"]);
  assert.equal(claims[0].estimate.low, 3);
  assert.equal(claims[0].estimate.high, 6);
  assert.equal(claims[0].share, 50);
});

test("groupClaims: alt titular, alt OGC sau altă listă înseamnă cerere separată", () => {
  const claims = groupClaims([
    item("m1", {}), item("m2", { holder: "Global Records" }), item("m3", { ogc: "UPFR" }), item("m4", { source: "doc2" }),
  ]);
  assert.equal(claims.length, 4);
  assert.deepEqual(claims.map((c) => c.matchIds.length), [1, 1, 1, 1]);
});

test("groupClaims: cote diferite dau media; termenul e cel mai apropiat", () => {
  const [c] = groupClaims([item("m1", { share: 50, date: "2029-06-01" }), item("m2", { track: "t2", share: 100, date: "2027-01-01" })]);
  assert.equal(c.share, 75);
  assert.equal(c.deadline.date, "2027-01-01");
});

test("sumEstimates și earliestDeadline: baza „din listă” doar dacă toate sunt din listă; fără date rămâne regula", () => {
  const e = (basis: Estimate["basis"]): Estimate => ({ low: 2, high: 2, currency: "EUR", basis });
  assert.equal(sumEstimates([e("list_amount"), e("list_amount")]).basis, "list_amount");
  assert.equal(sumEstimates([e("list_amount"), e("assumption")]).basis, "assumption");
  assert.equal(earliestDeadline([{ date: null, daysLeft: null, rule: "fără termen" }]).rule, "fără termen");
});

// F8.C: formularul fiecărui OGC

import { formValue, loadForm } from "../src/claims.js";
import type { Claim } from "../src/types.js";

test("loadForm: UCMR-ADA, UPFR și CREDIDAM au formular; restul folosesc modelul generic", () => {
  for (const ogc of ["UCMR-ADA", "UPFR", "CREDIDAM"]) {
    const f = loadForm(ogc)!;
    assert.ok(f.title && f.fields.length > 0, ogc);
    assert.equal(f.official, false, `${ogc} rămâne MODEL până avem formularul oficial`);
    // datele personale nu se completează din aplicație
    for (const label of ["CNP / CUI", "IBAN", "Adresă"]) assert.equal(f.fields.find((x) => x.label === label)?.from, null, `${ogc}: ${label}`);
  }
  assert.ok(loadForm("UCMR-ADA")!.attachments.some((a) => /partitur/.test(a)));
  assert.equal(loadForm("GVL"), undefined);
});

test("formValue: câmpurile din cerere în română; cele personale rămân goale", () => {
  const c = { holder: "Global Records", holderRole: "label", rightType: "producer", share: 100 } as Claim;
  assert.equal(formValue(c, "holder"), "Global Records");
  assert.equal(formValue(c, "holderRole"), "label (producător)");
  assert.equal(formValue(c, "rightType"), "producător de fonograme");
  assert.equal(formValue(c, "share"), "100%");
  assert.equal(formValue(c, null), null);
});
