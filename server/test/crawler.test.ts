import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { crawl, dayDate, download, lastModifiedDate, monthHeading, sniffFormat } from "../src/crawler.js";
import type { SourceSeed } from "../src/types.js";

test("monthHeading: „Iunie 2026” devine prima zi a lunii", () => {
  assert.equal(monthHeading("Iunie 2026"), "2026-06-01");
  assert.equal(monthHeading("  Decembrie 2025 "), "2025-12-01");
  assert.equal(monthHeading("Declarația de identificare"), undefined);
  assert.equal(monthHeading("Descarcă 2026-160"), undefined);
});

test("sniffFormat: formatul se află din primii octeți, nu din adresă", () => {
  assert.equal(sniffFormat(Buffer.from("%PDF-1.4\n...")), "pdf");
  assert.equal(sniffFormat(Buffer.from([0x50, 0x4b, 0x03, 0x04])), "xlsx");
  assert.equal(sniffFormat(Buffer.from("<!DOCTYPE html><html>")), "html");
  assert.equal(sniffFormat(Buffer.from("Nr,Titlu,Artist\n1,Soapta,Irina Rimes")), "csv");
  assert.throws(() => sniffFormat(Buffer.from([0xd0, 0xcf, 0x11, 0xe0])), /xls/);
});

// download: reîncercări (F4). Un fetch simulat, fără rețea.

function fakeFetch(responses: (() => Response | Promise<Response>)[]) {
  let i = 0;
  const f = (async () => responses[Math.min(i++, responses.length - 1)]()) as unknown as typeof fetch;
  return { f, calls: () => i };
}
const pdf = () => new Response("%PDF-1.4 ok", { headers: { "content-length": "11" } });

test("download: conexiunea ruptă se reîncearcă, iar a doua încercare reușește", async () => {
  const retries: string[] = [];
  const { f, calls } = fakeFetch([() => Promise.reject(new TypeError("terminated")), pdf]);
  const buf = await download("https://x/a", { fetchImpl: f, retryDelayMs: 0, onRetry: (m) => retries.push(m) });
  assert.equal(buf.toString(), "%PDF-1.4 ok");
  assert.equal(calls(), 2);
  assert.match(retries[0], /încercarea 1 din 3.*terminated/);
});

test("download: fișierul mai scurt decât Content-Length e tratat ca rupere", async () => {
  const short = () => new Response("%PDF", { headers: { "content-length": "11" } });
  const { f, calls } = fakeFetch([short, pdf]);
  assert.equal((await download("https://x/a", { fetchImpl: f, retryDelayMs: 0 })).length, 11);
  assert.equal(calls(), 2);
});

test("download: 404 nu se reîncearcă; după 3 rupturi eroarea ajunge la apelant", async () => {
  const nf = fakeFetch([() => new Response("nu", { status: 404 })]);
  await assert.rejects(download("https://x/a", { fetchImpl: nf.f }), /HTTP 404/);
  assert.equal(nf.calls(), 1);
  const broken = fakeFetch([() => Promise.reject(new TypeError("terminated"))]);
  await assert.rejects(download("https://x/a", { fetchImpl: broken.f, tries: 3, retryDelayMs: 0 }), /terminated/);
  assert.equal(broken.calls(), 3);
});

test("lastModifiedDate: antetul HTTP devine data ISO", () => {
  assert.equal(lastModifiedDate("Wed, 26 Aug 2026 11:02:25 GMT"), "2026-08-26");
  assert.equal(lastModifiedDate("nu e o dată"), undefined);
  assert.equal(lastModifiedDate(null), undefined);
});

// F4.C/D: sursele UPFR și CREDIDAM din data/sources.json, pe o pagină ca cea reală, cu fetch simulat.

const seeds = JSON.parse(
  fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../data/sources.json"), "utf8"),
) as SourceSeed[];

async function crawlFake(seed: SourceSeed, html: string, lastModified: Record<string, string>) {
  const real = globalThis.fetch;
  const heads: string[] = [];
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/robots.txt")) return new Response("nu există", { status: 404 });
    if (init?.method === "HEAD") {
      heads.push(url);
      const key = Object.keys(lastModified).find((k) => decodeURIComponent(url).endsWith(k));
      return new Response(null, { headers: key ? { "last-modified": lastModified[key] } : {} });
    }
    return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
  }) as typeof fetch;
  try {
    return { found: await crawl(seed, () => {}), heads };
  } finally {
    globalThis.fetch = real;
  }
}

test("crawl UPFR: doar listele de fonograme (fără videograme), datate din Last-Modified", async () => {
  const seed = seeds.find((s) => s.id === "upfr")!;
  assert.equal(seed.enabled, true);
  const html = `<table>
    <tr><td>Q2 2026</td><td><a href="/playlist/2026/fonograme in curs de indentificare Q2 2026.xlsx">Vizualizeaza</a></td></tr>
    <tr><td>Q2 2026</td><td><a href="/playlist/2026/videograme in curs de indentificare Q2 2026.xlsx">Vizualizeaza</a></td></tr>
    <tr><td>Q1 2025</td><td><a href="/playlist/2025/RESTLIST Q1 2025-AUDIO.xlsx">Vizualizeaza</a></td></tr>
    <tr><td></td><td><a href="/ro/wp-content/uploads/2023/03/REGULAMENT.pdf">Regulament</a></td></tr></table>`;
  const { found, heads } = await crawlFake(seed, html, {
    "Q2 2026.xlsx": "Wed, 26 Aug 2026 11:02:25 GMT",
    "RESTLIST Q1 2025-AUDIO.xlsx": "Tue, 15 Apr 2025 08:00:00 GMT",
  });
  const names = found.map((c) => decodeURIComponent(c.url).split("/").pop());
  assert.deepEqual(names, ["fonograme in curs de indentificare Q2 2026.xlsx", "RESTLIST Q1 2025-AUDIO.xlsx"]);
  assert.deepEqual(found.map((c) => c.publishedAt), ["2026-08-26", "2025-04-15"]);
  assert.equal(found[0].format, null); // formatul se află din primii octeți la descărcare
  assert.equal(heads.length, 2);
});

test("crawl CREDIDAM: listele RADIO și TV, fără documentul de procedură", async () => {
  const seed = seeds.find((s) => s.id === "credidam")!;
  assert.equal(seed.enabled, true);
  const html = `<p>Pentru identificare <a href="http://credidam.ro/wp/wp-content/uploads/2018/10/Verificare-Prestatii-Artistice-Neidentificate.doc">click aici</a></p>
    <p>Iunie 2026: <a href="http://credidam.ro/wp/wp-content/uploads/2026/11/Iun-2026-RADIO.xlsx">click aici</a>
    <a href="http://credidam.ro/wp/wp-content/uploads/2026/11/Iun-2026-TV.xlsx">click aici</a></p>`;
  const { found } = await crawlFake(seed, html, { "Iun-2026-RADIO.xlsx": "Mon, 09 Nov 2026 14:24:43 GMT" });
  assert.deepEqual(found.map((c) => c.url.split("/").pop()), ["Iun-2026-RADIO.xlsx", "Iun-2026-TV.xlsx"]);
  assert.equal(found[0].publishedAt, "2026-11-09");
  assert.equal(found[1].publishedAt, undefined); // fără Last-Modified: termenul arată „lipsește data publicării”
});

test("crawl CREDIDAM: data scrisă lângă link are prioritate; fără ea nu se mai face nicio cerere HEAD", async () => {
  const seed = seeds.find((s) => s.id === "credidam")!;
  const html = `<p>Radio, 15.09.2026 (Q4 2025 – Q1 2026): <a href="http://credidam.ro/wp/wp-content/uploads/2026/11/Iun-2026-RADIO.xlsx">click aici</a></p>
    <p><a href="http://credidam.ro/wp/wp-content/uploads/2021/09/TV-iunie-2021.xlsx"><img src="x.png"></a></p>`;
  const { found, heads } = await crawlFake(seed, html, { "Iun-2026-RADIO.xlsx": "Mon, 09 Nov 2026 14:24:43 GMT" });
  // linkul-imagine fără text nu e o listă afișată
  assert.deepEqual(found.map((c) => c.url.split("/").pop()), ["Iun-2026-RADIO.xlsx"]);
  assert.equal(found[0].publishedAt, "2026-09-15");
  assert.deepEqual(heads, []);
});

// F4.E: data publicării din Last-Modified, când pagina nu o scrie

test("download: întoarce și Last-Modified, ca dată de rezervă", async () => {
  const withDate = () => new Response("%PDF-1.4 ok", { headers: { "content-length": "11", "last-modified": "Fri, 03 Jul 2026 10:00:00 GMT" } });
  const buf = await download("https://x/a", { fetchImpl: fakeFetch([withDate]).f });
  assert.equal(buf.lastModified, "2026-07-03");
  assert.equal((await download("https://x/a", { fetchImpl: fakeFetch([pdf]).f })).lastModified, undefined);
});

// UPFR și CREDIDAM scriu data lângă link, nu ca titlu de lună

test("dayDate: data din rândul de tabel, chiar cu celulele lipite în text", () => {
  assert.equal(dayDate("26.08.2026T22026RADIO-TVNOUVizualizeaza"), "2026-08-26");
  assert.equal(dayDate("Radio, 15.09.2026 (Q4 2025 – Q1 2026), click aici"), "2026-09-15");
  assert.equal(dayDate("5.3.2026"), "2026-03-05");
  assert.equal(dayDate("cod 2026-160"), undefined);
  assert.equal(dayDate("32.13.2026"), undefined);
  assert.equal(dayDate("ID 126.08.20261"), undefined);
});
