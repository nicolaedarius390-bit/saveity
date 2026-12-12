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
