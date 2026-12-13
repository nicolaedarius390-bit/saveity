import fontkit from "@pdf-lib/fontkit";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { DATA_DIR } from "./store.js";

// Precompletează formularul OFICIAL UCMR-ADA „Declarația operei muzicale” (formular 2025, o pagină, Letter landscape)
// prin text pus la coordonatele câmpurilor: formularul nu are câmpuri AcroForm. Coordonatele și regulile sunt cele din
// completeaza_declaratie_opera.py (scriptul de referință), portate aici ca să nu depindem de Python.
// Semnăturile rămân goale (olograf). CNP-ul nu îl știe aplicația: intră doar IPI-ul, dacă e în catalog.

export const DECLARATIE_FILE = "ucmr-ada-2-declaratia-operei-2025.pdf";
const FONT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "assets", "fonts");

export interface Titular {
  cnp_sau_ipi?: string;
  nume: string;
  procent_executie_publica?: number | string;
  procent_mecanice?: number | string;
}

export interface DeclaratieOpera {
  titlu: string;
  titluri_alternative?: string;
  interpret?: string;
  durata?: string;
  gen_muzical?: string;
  data_creatiei?: string;
  fel_opera?: "individuala" | "comuna" | "colectiva";
  contact_compozitor?: { nume?: string; telefon?: string; email?: string };
  compozitori: Titular[];
  textieri?: Titular[];
  aranjori?: Titular[];
  editori?: Titular[];
  contract_cesiune?: { nr?: string; durata?: string; teritoriu?: string; procent_executie_publica?: string; procent_mecanice?: string };
  teritoriu_colectare?: { romania?: boolean; lume?: boolean; exceptie?: string };
  parti_opera?: { titlu_sau_numar: string; durata?: string }[];
}

// MediaBox-ul formularului e [-14.4, 14.43, 777.6, 626.43]: coordonatele sunt măsurate de sus-stânga
// (pdftotext -bbox) și se convertesc: x_pdf = x + X0, y_pdf = TOP - y
const X0 = -14.4;
const TOP = 626.428;

const POS: Record<string, [number, number]> = {
  "contact_compozitor.nume": [588, 69], "contact_compozitor.telefon": [510, 80], "contact_compozitor.email": [640, 80],
  titlu: [210, 134], titluri_alternative: [190, 148], interpret: [164, 162],
  durata: [656, 134], gen_muzical: [628, 162], data_creatiei: [636, 210],
  "contract_cesiune.nr": [188, 371], "contract_cesiune.durata": [188, 384.5], "contract_cesiune.teritoriu": [188, 397.5],
  "teritoriu_colectare.exceptie": [312, 420],
};
const SMALL = new Set(["gen_muzical", "teritoriu_colectare.exceptie", "contact_compozitor.email"]);
const FEL: Record<string, [number, number]> = { individuala: [584, 197], comuna: [624, 197], colectiva: [671, 197] };
const TERIT: Record<string, [number, number]> = { romania: [164, 420], lume: [208, 420] };
type Grup = "compozitori" | "textieri" | "aranjori" | "editori";
const GRUPURI: Grup[] = ["compozitori", "textieri", "aranjori", "editori"];
// rânduri: [y nume/CNP, y procente]
const ROWS: Record<Grup, [number, number][]> = {
  compozitori: [[211, 211.1], [224.5, 224.4], [237.5, 237.7], [250.5, 251.0]],
  textieri: [[277, 277.2], [290.5, 290.5], [304, 303.8]],
  aranjori: [[330.5, 330.5]],
  editori: [[344.5, 343.8], [358, 357.1]],
};
const CONTRACT_PCT_Y = 370.4;
const X_CNP = 64, X_NUME = 188, X_EXEC = 396, X_MEC = 466;
const PARTI = [262, 279.5, 297, 314.5];
const X_PARTE = 512, X_PARTE_DUR = 695;
// numele semnatarilor, mic, în căsuță (semnătura rămâne olograf)
const SEMN: Record<Grup, [number, number][]> = {
  compozitori: [[56, 503], [56, 521], [195, 485], [195, 503], [195, 521]],
  textieri: [[422, 485], [422, 503], [422, 521]],
  aranjori: [[518, 503], [518, 521]],
  editori: [[588, 511], [658, 503]],
};
export const LIMITE = { compozitori: 4, textieri: 3, aranjori: 1, editori: 2, parti_opera: 4 } as const;

function get(o: unknown, key: string): unknown {
  return key.split(".").reduce<unknown>((d, k) => (d && typeof d === "object" ? (d as Record<string, unknown>)[k] : undefined), o);
}

/** Erorile opresc tipărirea operei; avertismentele se notează (aceleași reguli ca scriptul de referință). */
export function valideaza(op: DeclaratieOpera): { erori: string[]; atentie: string[] } {
  const erori: string[] = [];
  const atentie: string[] = [];
  for (const [k, n] of Object.entries(LIMITE)) {
    const len = ((op as unknown as Record<string, unknown[]>)[k] ?? []).length;
    if (len > n) erori.push(`${k}: ${len} > ${n} rânduri în formular (folosește o declarație suplimentară)`);
  }
  if (op.compozitori.length === 0) erori.push("cel puțin un compozitor");
  if (!op.fel_opera || !(op.fel_opera in FEL)) erori.push("fel_opera trebuie să fie individuala / comuna / colectiva");
  for (const col of ["procent_executie_publica", "procent_mecanice"] as const) {
    const vals = GRUPURI.flatMap((g) => (op[g] ?? []).map((r) => Number(String(r[col] ?? 0).replace(",", "."))));
    if (vals.some(Number.isNaN)) {
      erori.push(`${col}: valoare nenumerică`);
      continue;
    }
    const s = vals.reduce((a, b) => a + b, 0);
    if (Math.abs(s - 100) > 0.01) atentie.push(`suma ${col} = ${s} (așteptat 100; regulă de confirmat cu UCMR-ADA)`);
  }
  for (const g of ["compozitori", "textieri", "aranjori"] as const) {
    for (const r of op[g] ?? []) {
      const v = String(r.cnp_sau_ipi ?? "");
      if (!(/^\d+$/.test(v) && [9, 10, 11, 13].includes(v.length))) atentie.push(`${g}/${r.nume}: CNP (13 cifre) sau IPI (9-11 cifre) de completat`);
    }
  }
  return { erori, atentie };
}

function deseneaza(page: PDFPage, op: DeclaratieOpera, font: PDFFont) {
  const t = (x: number, y: number, s: unknown, size = 8) => {
    if (s == null || s === "") return;
    page.drawText(String(s), { x: x + X0, y: TOP - y, size, font });
  };
  const tr = (x: number, y: number, s: unknown, size = 8) => {
    if (s == null || s === "") return;
    const str = String(s);
    page.drawText(str, { x: x + X0 - font.widthOfTextAtSize(str, size), y: TOP - y, size, font });
  };
  for (const [k, [x, y]] of Object.entries(POS)) t(x, y, get(op, k), SMALL.has(k) ? 7 : 8.5);
  if (op.fel_opera && FEL[op.fel_opera]) t(...FEL[op.fel_opera], "X", 9);
  for (const [k, [x, y]] of Object.entries(TERIT)) if (get(op, `teritoriu_colectare.${k}`) === true) t(x, y, "X", 9);
  for (const g of GRUPURI) {
    (op[g] ?? []).slice(0, ROWS[g].length).forEach((r, i) => {
      const [yn, yp] = ROWS[g][i];
      if (g !== "editori") t(X_CNP, yn, r.cnp_sau_ipi, 7);
      t(X_NUME, yn, r.nume, 8);
      tr(X_EXEC, yp, r.procent_executie_publica, 8);
      tr(X_MEC, yp, r.procent_mecanice, 8);
    });
  }
  tr(X_EXEC, CONTRACT_PCT_Y, op.contract_cesiune?.procent_executie_publica, 8);
  tr(X_MEC, CONTRACT_PCT_Y, op.contract_cesiune?.procent_mecanice, 8);
  (op.parti_opera ?? []).slice(0, PARTI.length).forEach((p, i) => {
    t(X_PARTE, PARTI[i], p.titlu_sau_numar, 7.5);
    t(X_PARTE_DUR, PARTI[i], p.durata, 7.5);
  });
  for (const g of GRUPURI) (op[g] ?? []).slice(0, SEMN[g].length).forEach((r, i) => t(...SEMN[g][i], r.nume, 5.5));
}

/**
 * O pagină pe operă: formularul oficial cu datele puse peste. `strict` (implicit): o operă cu erori de validare
 * aruncă excepție, ca scriptul de referință; altfel se tipărește ce încape și eroarea trece la `atentie`.
 * `simulat`: ștampila SIMULAT pe fiecare pagină.
 */
export async function declaratiiPdf(
  opere: DeclaratieOpera[],
  { strict = true, simulat = false }: { strict?: boolean; simulat?: boolean } = {},
): Promise<{ pdf: PDFDocument; atentie: string[] }> {
  const form = await PDFDocument.load(fs.readFileSync(path.join(DATA_DIR, "templates", DECLARATIE_FILE)));
  const out = await PDFDocument.create();
  out.registerFontkit(fontkit);
  const font = await out.embedFont(fs.readFileSync(path.join(FONT_DIR, "NotoSans-Regular.ttf")), { subset: true });
  // formularul intră o singură dată, ca XObject, și se desenează pe fiecare pagină (nu se copiază per operă)
  const src = form.getPage(0);
  const box = src.getMediaBox();
  const [embedded] = await out.embedPages([src]);
  const atentie: string[] = [];
  for (const [i, op] of opere.entries()) {
    const v = valideaza(op);
    if (v.erori.length && strict) throw new Error(`[opera ${i + 1}: ${op.titlu}] ${v.erori.join("; ")}`);
    atentie.push(...[...v.erori, ...v.atentie].map((w) => `[${op.titlu}] ${w}`));
    const page = out.addPage([box.width, box.height]);
    page.setMediaBox(box.x, box.y, box.width, box.height);
    page.drawPage(embedded); // XObject-ul păstrează coordonatele paginii originale: fără translație
    deseneaza(page, op, font);
    if (simulat) {
      const txt = "SIMULAT – date fictive pentru demonstrație, nu se depune";
      const size = 11;
      const w = font.widthOfTextAtSize(txt, size);
      const x = box.x + (box.width - w) / 2;
      const y = box.y + box.height - 18;
      page.drawRectangle({ x: x - 8, y: y - 5, width: w + 16, height: size + 9, borderColor: rgb(0.8, 0, 0), borderWidth: 1.5, color: rgb(1, 1, 1) });
      page.drawText(txt, { x, y, size, font, color: rgb(0.8, 0, 0) });
    }
  }
  return { pdf: out, atentie };
}
