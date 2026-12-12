import assert from "node:assert/strict";
import { test } from "node:test";
import { monthHeading, sniffFormat } from "../src/crawler.js";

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
