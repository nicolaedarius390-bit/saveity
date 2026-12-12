import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { coverLetter } from "./ai.js";
import { getState } from "./store.js";
import type { Claim, Deadline, Estimate, HolderRole, Match } from "./types.js";

// Cererea de revendicare. Cifrele și câmpurile le pune codul; doar scrisoarea e scrisă de AI.

export function holderFor(m: Match, rightType: Claim["rightType"], artist?: string): { holder: string; role: HolderRole } {
  const track = getState().catalog.find((t) => t.id === m.trackId)!;
  if (rightType === "producer") return { holder: track.label ?? "Labelul", role: "label" };
  if (rightType === "performer") return { holder: artist ?? track.artists[0], role: "performer" };
  return { holder: track.writers?.map((w) => w.name).join(", ") ?? "Autorii", role: "author" };
}

export async function buildClaimText(claim: Claim): Promise<string | undefined> {
  const state = getState();
  const tracks = claim.matchIds.map((id) => {
    const m = state.matches.find((x) => x.id === id)!;
    const t = state.catalog.find((x) => x.id === m.trackId)!;
    const r = state.rows.find((x) => x.id === m.rowId)!;
    return { title: t.title, artists: [...t.artists, ...t.featured].join(", "), isrc: t.isrc, period: r.period };
  });
  try {
    return await coverLetter({ ogc: claim.ogc, holder: claim.holder, holderRole: claim.holderRole, tracks });
  } catch {
    return undefined;
  }
}

// Noto Sans (SIL OFL, server/assets/fonts/OFL.txt): latină cu ă â î ș ț, plus chirilică și greacă.
const FONT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "assets", "fonts");
let fontBytes: { regular: Buffer; bold: Buffer } | undefined;
export function loadFonts() {
  fontBytes ??= {
    regular: fs.readFileSync(path.join(FONT_DIR, "NotoSans-Regular.ttf")),
    bold: fs.readFileSync(path.join(FONT_DIR, "NotoSans-Bold.ttf")),
  };
  return fontBytes;
}

/** ş/ţ cu sedilă devin ș/ț cu virgulă; caracterele pe care fontul nu le are (emoji, CJK) devin varianta fără accent sau dispar. */
export function printable(s: string, font: PDFFont): string {
  const has = new Set(font.getCharacterSet());
  return [...s.replace(/ş/g, "ș").replace(/Ş/g, "Ș").replace(/ţ/g, "ț").replace(/Ţ/g, "Ț")]
    .map((ch) => {
      if (ch === "\n" || has.has(ch.codePointAt(0)!)) return ch;
      const base = ch.normalize("NFKD").replace(/[̀-ͯ]/g, "");
      return [...base].every((c) => has.has(c.codePointAt(0)!)) ? base : "";
    })
    .join("");
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width) {
        out.push(line);
        line = word;
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

const money = (e: Estimate) =>
  e.basis === "list_amount" ? `${e.low.toFixed(2)} ${e.currency}` : `${e.low.toFixed(0)}-${e.high.toFixed(0)} ${e.currency} (estimare)`;
const dl = (d: Deadline) => (d.date ? `${d.date} (${d.daysLeft} zile)` : d.rule);

export async function claimPdf(claim: Claim): Promise<Uint8Array> {
  const state = getState();
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const { regular, bold: boldBytes } = loadFonts();
  // subset: în PDF intră doar literele folosite, nu tot fontul (~600 KB).
  const font = await pdf.embedFont(regular, { subset: true });
  const bold = await pdf.embedFont(boldBytes, { subset: true });
  let page: PDFPage = pdf.addPage([595, 842]);
  let y = 800;
  const write = (t: string, opts: { size?: number; f?: PDFFont; color?: [number, number, number] } = {}) => {
    const size = opts.size ?? 10;
    for (const line of wrap(printable(t, opts.f ?? font), opts.f ?? font, size, 495)) {
      if (y < 60) {
        page = pdf.addPage([595, 842]);
        y = 800;
      }
      page.drawText(line, { x: 50, y, size, font: opts.f ?? font, color: rgb(...(opts.color ?? [0, 0, 0])) });
      y -= size + 4;
    }
  };

  write("MODEL – nu este formularul oficial al OGC", { size: 8, color: [0.7, 0.1, 0.1] });
  y -= 10;
  write(`Cerere de revendicare – ${claim.ogc} (${claim.country})`, { size: 16, f: bold });
  y -= 6;
  write(`Titular: ${claim.holder} (${claim.holderRole})`);
  write(`Tip drept: ${claim.rightType}   Cota revendicată: ${claim.share}%`);
  write(`Valoare: ${money(claim.estimate)}   Termen: ${dl(claim.deadline)}`);
  y -= 10;

  write("Fonograme revendicate", { size: 12, f: bold });
  for (const id of claim.matchIds) {
    const m = state.matches.find((x) => x.id === id)!;
    const t = state.catalog.find((x) => x.id === m.trackId)!;
    const r = state.rows.find((x) => x.id === m.rowId)!;
    write(`- ${[...t.artists, ...t.featured].join(", ")} - ${t.title}${t.version ? ` (${t.version})` : ""}   ISRC ${t.isrc}`, { f: bold });
    write(`  Pe listă: „${r.rawTitle}”${r.rawArtist ? ` / ${r.rawArtist}` : ""}${r.rawAuthor ? ` / autori: ${r.rawAuthor}` : ""}${r.broadcaster ? `, ${r.broadcaster}` : ""}${r.program ? `, emisiunea „${r.program}”` : ""}${r.period ? `, ${r.period}` : ""}`);
  }
  y -= 10;

  if (claim.coverLetter) {
    write("Scrisoare de însoțire", { size: 12, f: bold });
    write("Generat cu AI – verificați înainte de depunere", { size: 8, color: [0.4, 0.3, 0.7] });
    write(claim.coverLetter);
    y -= 10;
  }

  write("Anexă: dovezi", { size: 12, f: bold });
  for (const id of claim.matchIds) {
    const m = state.matches.find((x) => x.id === id)!;
    const r = state.rows.find((x) => x.id === m.rowId)!;
    write(`Sursa: ${r.location.url}${r.location.page ? `, pagina ${r.location.page}` : ""}${r.location.row ? `, rândul ${r.location.row}` : ""}${r.ref ? `, ID ${r.ref}` : ""}`, { size: 8 });
    write(`Potrivire ${Math.round(m.score * 100)}% (${m.layer}): ${m.reasons.join("; ")}`, { size: 8 });
    if (r.simulated) write("[SIMULAT] date fictive pentru demonstrație", { size: 8, color: [0.7, 0.1, 0.1] });
  }
  return pdf.save();
}
