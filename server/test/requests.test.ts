import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { render } from "../src/mustache.js";
import type { Claim, Match, SourceDocument, Track, UnidentifiedRow } from "../src/types.js";

// Starea testului: fișier inexistent, ca să nu atingem data/state.json.
process.env.STATE_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "rr-req-")), "state.json");
const { getState } = await import("../src/store.js");
const { claimDocs, claimHtml, claimView, declaratieOpere, fullView, roDate, templatesFor, TEMPLATES_BY_OGC } = await import("../src/requests.js");
const { declaratiiPdf, valideaza } = await import("../src/ucmrDeclaratie.js");

test("mustache: câmpuri cu punct, secțiuni, inversate, escape și câmpuri lipsă", () => {
  const tpl = "{{a.b}}|{{#on}}da{{/on}}{{^on}}nu{{/on}}|{{#xs}}[{{n}}:{{top}}]{{/xs}}|{{lipsa}}|{{html}}";
  const out = render(tpl, { a: { b: "x" }, on: false, xs: [{ n: 1 }, { n: 2 }], top: "T", html: "<b>&" }, (n) => `_${n}_`);
  assert.equal(out, "x|nu|[1:T][2:T]|_lipsa_|&lt;b&gt;&amp;");
  assert.throws(() => render("{{#a}}fără capăt", {}));
});

test("roDate: ZZ.LL.AAAA", () => {
  assert.equal(roDate("2026-01-05T10:00:00Z"), "05.01.2026");
  assert.equal(roDate(undefined), undefined);
});

function seed(ogc: string, rightType: Claim["rightType"], holder: string, role: Claim["holderRole"]): Claim {
  const s = getState();
  const track: Track = {
    id: "t1", isrc: "ROABC2500001", title: "Te Vas", artists: ["INNA"], featured: [], producerShare: 60,
    durationSec: 176, releaseYear: 2025, label: "Global Records", writers: [{ name: "Ana Pop", share: 100 }],
  };
  const doc: SourceDocument = {
    id: "d1", seedId: "x", url: "https://ucmr-ada.ro/neidentificate/download.php?cod=2026-024", format: "pdf", ogc, country: "RO",
    rightType, title: "Descarcă 2026-024", hash: "h", fetchedAt: "2026-12-01T00:00:00Z", publishedAt: "2026-09-01", isUnidentifiedList: true,
  };
  const row: UnidentifiedRow = {
    id: "r1", sourceId: "d1", ogc, country: "RO", rightType, ref: "159213671", rawTitle: "Te Vas (original Mix)", rawArtist: "Inna",
    broadcaster: "Radio ZU", plays: 3, durationSec: 196, period: "T2 2026", location: { url: doc.url, page: 1, row: 7 },
  };
  const m: Match = { id: "m1", rowId: "r1", trackId: "t1", score: 0.95, layer: "fuzzy", reasons: [], status: "auto", normalized: { title: "te vas", artists: ["inna"], featured: [] } };
  Object.assign(s, { catalog: [track], sources: [doc], rows: [row], matches: [m], claims: [] });
  return {
    id: "c1", matchIds: ["m1"], trackId: "t1", ogc, country: "RO", rightType, holder, holderRole: role, share: 60,
    estimate: { low: 1, high: 2, currency: "RON", basis: "assumption" }, deadline: { date: "2029-09-01", daysLeft: 999, rule: "3 ani" },
    status: "draft", createdAt: "2026-12-13T00:00:00Z",
  };
}

test("UCMR-ADA: rândul din listă, opera din catalog și autorii intră în documentele oficiale", () => {
  const c = seed("UCMR-ADA", "author", "Ana Pop", "author");
  const v = claimView(c, new Date("2026-12-13T12:00:00Z")) as Record<string, any>;
  assert.equal(v.data_cererii, "13.12.2026");
  assert.equal(v.termen_revendicare, "01.09.2029");
  assert.equal(v.opere[0].lista.cod_fisier, "2026-024");
  assert.equal(v.opere[0].lista.distributie, "T2 2026");
  assert.equal(v.opere[0].lista.minute, 3);
  assert.equal(v.opere[0].lista.secunde, "16");
  assert.equal(v.opere_unice[0].titulari[0].nume, "Ana Pop");
  assert.equal(v.titular.este_persoana_juridica, false);
  assert.deepEqual(v.autori, [{ nume: "Ana Pop", cnp_sau_ipi: undefined, rol: "compozitor" }]);
  assert.equal(v.piste[0].durata, "02:56");
  assert.equal(v.comunicare_publica, "radio");
  const [fisa, decl, verso, suport] = TEMPLATES_BY_OGC["UCMR-ADA"];
  assert.equal(decl, "ucmr-ada-2-declaratia-operei-2025.pdf");
  const html1 = claimHtml(c, fisa);
  assert.match(html1, /159213671/);
  assert.match(html1, /Te Vas \(original Mix\)/);
  // codul de membru nu-l știe aplicația: linie de completat
  assert.match(html1, /Cod membru UCMR-ADA<\/th><td><span class="rr-gol"><\/span>/);
  assert.match(claimHtml(c, verso), /<h1>Te Vas<\/h1>/);
  assert.match(claimHtml(c, suport), /<td>Ana Pop<\/td>/);
  for (const t of [fisa, verso, suport]) assert.doesNotMatch(claimHtml(c, t), /\{\{/);
});

test("UCMR-ADA: Declarația operei (formularul oficial) se completează din catalog; verso-ul o dată pe operă", async () => {
  const c = seed("UCMR-ADA", "author", "Ana Pop", "author");
  const s = getState();
  // aceeași operă pe două rânduri de listă: un singur verso și o singură declarație
  s.rows.push({ ...s.rows[0], id: "r2", ref: "159213672" });
  s.matches.push({ ...s.matches[0], id: "m2", rowId: "r2" });
  c.matchIds.push("m2");
  const [op] = declaratieOpere(c);
  assert.equal(declaratieOpere(c).length, 1);
  assert.equal(op.titlu, "Te Vas");
  assert.equal(op.durata, "02:56");
  assert.equal(op.fel_opera, "individuala");
  assert.deepEqual(op.compozitori, [{ nume: "Ana Pop", cnp_sau_ipi: undefined, procent_executie_publica: 100, procent_mecanice: 100 }]);
  assert.deepEqual(valideaza(op).erori, []);
  assert.equal((claimHtml(c, TEMPLATES_BY_OGC["UCMR-ADA"][2]).match(/<h1>/g) ?? []).length, 1);
  const { pdf } = await declaratiiPdf([op]);
  assert.equal(pdf.getPageCount(), 1);
  // UCMR-ADA nu primește cereri pe formular cu prea mulți compozitori: eroare în modul strict, avertisment altfel
  const multi = { ...op, compozitori: Array.from({ length: 5 }, (_, i) => ({ nume: `A${i}`, procent_executie_publica: 20, procent_mecanice: 20 })) };
  await assert.rejects(declaratiiPdf([multi]), /compozitori: 5 > 4/);
  assert.match((await declaratiiPdf([multi], { strict: false })).atentie.join(), /compozitori: 5 > 4/);
});

test("UPFR: coproducția (cota 60%) apare cu restul de 40%; documentele din dosar se completează", () => {
  const c = seed("UPFR", "producer", "Global Records", "label");
  const v = claimView(c) as Record<string, any>;
  assert.equal(v.are_coproductii, true);
  assert.equal(v.coproductii[0].cota, 40);
  assert.equal(v.fonograme[0].catalog.durata, "00:02:56");
  assert.equal(v.fonograme[0].lista.fisier, "download.php");
  assert.equal(v.upfr.perioade, "T2 2026");
  assert.equal(v.titular.este_persoana_juridica, true);
  // declarația comună: titularul + celălalt coproducător, cotele 60 + 40 pe aceeași fonogramă
  assert.equal(v.coproducatori.length, 2);
  assert.deepEqual(v.fonograme_coproductie.map((r: any) => r.cota), [60, 40]);
  // a) doar cu confirmare bancară nouă; d) pentru că există coproducție
  const docs = templatesFor(c);
  assert.deepEqual(docs, TEMPLATES_BY_OGC.UPFR.filter((t) => t !== "upfr-a-actualizare-date.html"));
  for (const t of TEMPLATES_BY_OGC.UPFR) assert.doesNotMatch(claimHtml(c, t), /\{\{/);
  // IBAN-ul nu se completează niciodată: linie de completat de mână
  assert.match(claimHtml(c, "upfr-a-actualizare-date.html"), /Cont bancar \(IBAN\)<\/th><td><span class="rr-gol">/);
});

test("UPFR fără coproducție: fără declarația comună (d)", () => {
  const c = seed("UPFR", "producer", "Global Records", "label");
  getState().catalog[0].producerShare = 100;
  assert.equal(templatesFor(c).includes("upfr-d-declaratie-comuna-coproducatori.html"), false);
  assert.equal(fullView(c).stare && (fullView(c).stare as any).d, "nu e cazul");
});

test("CREDIDAM: prestațiile, participanții din catalog, CD-ul și atestarea producătorului", () => {
  const c = seed("CREDIDAM", "performer", "INNA", "performer");
  const v = fullView(c) as Record<string, any>;
  assert.equal(v.prestatii[0].catalog.an_fixare, 2025);
  assert.equal(v.prestatii[0].catalog.producator, "Global Records");
  assert.deepEqual(v.prestatii[0].participanti, [{ nr: 1, nume: "INNA", functie: undefined }]);
  assert.equal(v.alti_participanti, undefined);
  assert.equal(v.piste_cd[0].lista_ref, "Radio T2 2026, rândul 7");
  assert.deepEqual(v.atestari, [{ nr: 2, producator: "Global Records", file: undefined }]);
  assert.equal(v.stare.p8, "un singur participant");
  assert.deepEqual(templatesFor(c), TEMPLATES_BY_OGC.CREDIDAM);
  for (const t of TEMPLATES_BY_OGC.CREDIDAM) assert.doesNotMatch(claimHtml(c, t), /\{\{/);
  // funcția și numărul de participanți le confirmă artistul: rămân de completat
  assert.match(claimHtml(c, "credidam-2-declaratie-identificare-prestatii.html"), /<td><span class="rr-gol"><\/span><\/td><td><span class="rr-gol"><\/span><\/td><\/tr>/);
});

test("profilul labelului completează producătorul (CREDIDAM) și rândul lui de coproducător (UPFR)", async () => {
  const { saveProfile } = await import("../src/requests.js");
  const profileFile = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../data/profile.json");
  const before = fs.existsSync(profileFile) ? fs.readFileSync(profileFile, "utf8") : undefined;
  try {
    saveProfile("Global Records", { "titular.adresa": "Str. Exemplu 1, București", "reprezentant.nume": "Ion Ionescu", confirmare_bancara_noua: true });
    const cr = fullView(seed("CREDIDAM", "performer", "INNA", "performer")) as Record<string, any>;
    assert.equal(cr.producator.adresa, "Str. Exemplu 1, București");
    assert.equal(cr.producator.reprezentant, "Ion Ionescu");
    const up = seed("UPFR", "producer", "Global Records", "label");
    const v = fullView(up) as Record<string, any>;
    assert.equal(v.coproducatori[0].sediu, "Str. Exemplu 1, București");
    assert.equal(v.fonograme_coproductie[0].coproducator, "Global Records");
    assert.equal(v.fonograme_coproductie[1].coproducator, undefined);
    assert.equal(templatesFor(up).includes("upfr-a-actualizare-date.html"), true);
  } finally {
    if (before == null) fs.rmSync(profileFile, { force: true });
    else fs.writeFileSync(profileFile, before);
  }
});

test("numele de rezervă „Autorii” nu ajunge în cerere ca nume de titular", () => {
  const c = seed("UCMR-ADA", "author", "Autorii", "author");
  assert.equal((claimView(c) as Record<string, any>).titular.nume, undefined);
});

test("profilul nu primește câmpuri sensibile (CNP, IBAN)", async () => {
  const { saveProfile } = await import("../src/requests.js");
  const profileFile = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../data/profile.json");
  const before = fs.existsSync(profileFile) ? fs.readFileSync(profileFile, "utf8") : undefined;
  try {
    const saved = saveProfile("Test Titular", { "titular.adresa": "Str. X 1", "artist.cnp": "1900101123456", "plata.iban": "RO49AAAA1B31007593840000" });
    assert.deepEqual(saved, { "titular.adresa": "Str. X 1" });
    const c = seed("CREDIDAM", "performer", "Test Titular", "performer");
    assert.ok(claimDocs(c).fields.every((f) => !/cnp|iban/i.test(f.camp)));
  } finally {
    if (before == null) fs.rmSync(profileFile, { force: true });
    else fs.writeFileSync(profileFile, before);
  }
});
