import assert from "node:assert/strict";
import { test } from "node:test";
import { download, monthHeading, sniffFormat } from "../src/crawler.js";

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
