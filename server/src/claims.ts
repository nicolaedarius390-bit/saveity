import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { coverLetter } from "./ai.js";
import Papa from "papaparse";
import { coveringPriorClaim } from "./priorClaims.js";
import { DATA_DIR, getState, saveState, type State } from "./store.js";
import type { Claim, Deadline, DeadlineRule, Estimate, HolderRole, Match, Track, UnidentifiedRow } from "./types.js";
import { deadlineFor, estimate, loadAssumptions, loadDeadlineRules, shareFor, type Assumptions } from "./value.js";

// Cererea de revendicare. Cifrele și câmpurile le pune codul; doar scrisoarea e scrisă de AI.

export function holderFor(m: Match, rightType: Claim["rightType"], artist?: string): { holder: string; role: HolderRole } {
  const track = getState().catalog.find((t) => t.id === m.trackId)!;
  if (rightType === "producer") return { holder: track.label ?? "Labelul", role: "label" };
  if (rightType === "performer") return { holder: artist ?? track.artists[0], role: "performer" };
  return { holder: track.writers?.map((w) => w.name).join(", ") ?? "Autorii", role: "author" };
}

/** O potrivire gata de cerere: piesa, rândul de pe listă, titularul, cota, valoarea și termenul ei. */
export interface ClaimItem {
  match: Match;
  row: UnidentifiedRow;
  track: Track;
  holder: string;
  role: HolderRole;
  /** 0–100 */
  share: number;
  estimate: Estimate;
  deadline: Deadline;
}

/** Valorile adunate; baza rămâne „din listă” doar dacă toate sunt din listă. */
export function sumEstimates(xs: Estimate[]): Estimate {
  const fromList = xs.every((e) => e.basis === "list_amount");
  return {
    low: xs.reduce((s, e) => s + e.low, 0),
    high: xs.reduce((s, e) => s + e.high, 0),
    currency: xs[0]?.currency ?? "EUR",
    basis: fromList ? "list_amount" : "assumption",
    assumption: fromList ? undefined : `suma a ${xs.length} estimări (detaliile pe fiecare piesă, în Potriviri)`,
  };
}

/** Termenul cel mai apropiat decide pentru toată cererea; fără nicio dată, rămâne regula. */
export function earliestDeadline(xs: Deadline[]): Deadline {
  const dated = xs.filter((d) => d.date).sort((a, b) => a.date!.localeCompare(b.date!));
  return dated[0] ?? xs[0] ?? { date: null, daysLeft: null, rule: "fără regulă" };
}

/**
 * F8: o cerere per titular + OGC + listă, cu toate piesele găsite pe acea listă.
 * Un label depune o singură cerere pe listă, nu câte una pe fiecare difuzare.
 */
export function groupClaims(items: ClaimItem[], now = new Date()): Claim[] {
  const groups = new Map<string, ClaimItem[]>();
  for (const it of items) {
    const key = `${it.holder}\u0000${it.row.ogc}\u0000${it.row.sourceId}`;
    groups.set(key, [...(groups.get(key) ?? []), it]);
  }
  return [...groups.values()].map((g, i) => {
    const first = g[0];
    const shares = [...new Set(g.map((x) => x.share))];
    return {
      id: `c_${now.getTime()}_${i}`,
      matchIds: g.map((x) => x.match.id),
      trackId: first.track.id,
      ogc: first.row.ogc,
      country: first.row.country,
      rightType: first.row.rightType,
      holder: first.holder,
      holderRole: first.role,
      // Cote diferite pe piese: media, iar PDF-ul arată cota fiecărei piese.
      share: shares.length === 1 ? shares[0] : Math.round(g.reduce((s, x) => s + x.share, 0) / g.length),
      estimate: sumEstimates(g.map((x) => x.estimate)),
      deadline: earliestDeadline(g.map((x) => x.deadline)),
      status: "draft",
      createdAt: now.toISOString(),
    };
  });
}

/**
 * Cererile noi din potrivirile alese (automate sau confirmate): una per titular + OGC + listă, cu scrisoarea AI.
 * Sare peste piesele revendicate deja (cerere veche încărcată) și peste cele aflate deja într-o cerere a aceluiași titular.
 */
export async function createClaims(matchIds: string[], artist?: string): Promise<Claim[]> {
  const s = getState();
  const a = loadAssumptions();
  const rules = loadDeadlineRules();
  const items: ClaimItem[] = [];
  for (const id of new Set(matchIds)) {
    const m = s.matches.find((x) => x.id === id);
    if (!m || m.status === "rejected" || m.status === "pending") continue;
    const row = s.rows.find((r) => r.id === m.rowId);
    const track = s.catalog.find((t) => t.id === m.trackId);
    if (!row || !track) continue;
    // Revendicată deja printr-o cerere veche: nu intră în cererea nouă și nici în scrisoarea AI.
    if (coveringPriorClaim(s.priorClaims, track.id, row.ogc, artist)) continue;
    const { holder, role } = holderFor(m, row.rightType, artist);
    if (s.claims.some((cl) => cl.matchIds.includes(m.id) && cl.holder === holder)) continue;
    items.push({
      match: m, row, track, holder, role,
      share: Math.round(shareFor(track, row.rightType, a) * 100),
      estimate: estimate(row, track, a),
      deadline: deadlineFor(row, rules),
    });
  }
  const created: Claim[] = [];
  for (const claim of groupClaims(items)) {
    claim.coverLetter = await buildClaimText(claim);
    s.claims.push(claim);
    created.push(claim);
  }
  saveState();
  return created;
}

export async function buildClaimText(claim: Claim): Promise<string | undefined> {
  const state = getState();
  // O piesă difuzată de mai multe ori apare o singură dată în scrisoare.
  const seen = new Set<string>();
  const tracks = claim.matchIds.flatMap((id) => {
    const m = state.matches.find((x) => x.id === id)!;
    if (seen.has(m.trackId)) return [];
    seen.add(m.trackId);
    const t = state.catalog.find((x) => x.id === m.trackId)!;
    const r = state.rows.find((x) => x.id === m.rowId)!;
    return [{ title: t.title, artists: [...t.artists, ...t.featured].join(", "), isrc: t.isrc, period: r.period }];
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

/** Coloanele anexei CSV (F8.E), în ordinea din tabel. */
export const CLAIM_CSV_COLUMNS = [
  "ID OGC", "Titlu pe listă", "Artist pe listă", "Autori pe listă", "Emisiune", "Post", "Perioada", "Pagina", "Rândul",
  "Piesa din catalog", "Versiune", "Artiști", "ISRC", "ISWC", "Autori în catalog", "Cota %", "Valoare min", "Valoare max",
  "Monedă", "Bază calcul", "Termen", "Scor potrivire", "Sursa",
] as const;

/**
 * Anexa unei cereri ca tabel (pentru OGC-urile care cer Excel): un rând pe fiecare rând de pe listă.
 * Cifrele le pune codul. BOM-ul de la început face ca Excel să citească diacriticele corect.
 */
export function claimCsv(claim: Claim, s: Pick<State, "matches" | "rows" | "catalog">, a: Assumptions, rules: DeadlineRule[]): string {
  const data = claim.matchIds.flatMap((id) => {
    const m = s.matches.find((x) => x.id === id);
    const r = m && s.rows.find((x) => x.id === m.rowId);
    const t = m && s.catalog.find((x) => x.id === m.trackId);
    if (!m || !r || !t) return [];
    const e = estimate(r, t, a);
    const d = deadlineFor(r, rules);
    const num = (x: number) => x.toFixed(2);
    return [[
      r.ref ?? "", r.rawTitle, r.rawArtist ?? "", r.rawAuthor ?? "", r.program ?? "", r.broadcaster ?? "", r.period ?? "",
      r.location.page ?? "", r.location.row ?? "",
      t.title, t.version ?? "", [...t.artists, ...t.featured].join("; "), t.isrc ?? "", t.iswc ?? "",
      (t.writers ?? []).map((w) => `${w.name} (${w.share}%)`).join("; "),
      Math.round(shareFor(t, r.rightType, a) * 100), num(e.low), num(e.high), e.currency,
      e.basis === "list_amount" ? "sumă din listă" : `estimare: ${e.assumption ?? ""}`,
      d.date ?? d.rule, Math.round(m.score * 100), r.location.url,
    ]];
  });
  return "\uFEFF" + Papa.unparse({ fields: [...CLAIM_CSV_COLUMNS], data });
}

/** F8.C: formularul unui OGC, din data/forms/<OGC>.json. Câmpurile cu `from: null` rămân goale (date personale, de mână). */
export interface ClaimForm {
  title: string;
  /** true doar dacă e copia formularului oficial; altfel PDF-ul rămâne marcat MODEL */
  official: boolean;
  source?: string;
  note?: string;
  fields: { label: string; from: "holder" | "holderRole" | "rightType" | "share" | null }[];
  attachments: string[];
}

export function loadForm(ogc: string): ClaimForm | undefined {
  const file = path.join(DATA_DIR, "forms", `${ogc}.json`);
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as ClaimForm) : undefined;
}

const ROLE_RO: Record<string, string> = { label: "label (producător)", performer: "artist interpret", author: "autor" };
const RIGHT_RO: Record<string, string> = { producer: "producător de fonograme", performer: "artist interpret", author: "drept de autor", mechanical: "drept mecanic" };

/** Valoarea unui câmp de formular, luată din cerere; null = de completat de mână. */
export function formValue(claim: Claim, from: ClaimForm["fields"][number]["from"]): string | null {
  switch (from) {
    case "holder": return claim.holder;
    case "holderRole": return ROLE_RO[claim.holderRole] ?? claim.holderRole;
    case "rightType": return RIGHT_RO[claim.rightType] ?? claim.rightType;
    case "share": return `${claim.share}%`;
    default: return null;
  }
}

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

  const form = loadForm(claim.ogc);
  write(form?.official ? `Formularul ${claim.ogc}` : "MODEL – nu este formularul oficial al OGC", { size: 8, color: [0.7, 0.1, 0.1] });
  y -= 10;
  write(`${form?.title ?? "Cerere de revendicare"} – ${claim.ogc} (${claim.country})`, { size: 16, f: bold });
  y -= 6;
  if (form) {
    // F8.C: câmpurile formularului OGC. Datele personale (CNP, IBAN, adresă) rămân de completat de mână.
    if (form.note) write(form.note, { size: 8, color: [0.35, 0.35, 0.35] });
    y -= 4;
    for (const f of form.fields) write(`${f.label}: ${formValue(claim, f.from) ?? "______________________________"}`);
  } else {
    write(`Titular: ${claim.holder} (${ROLE_RO[claim.holderRole] ?? claim.holderRole})`);
    write(`Tip drept: ${RIGHT_RO[claim.rightType] ?? claim.rightType}   Cota revendicată: ${claim.share}%`);
  }
  write(`Valoare: ${money(claim.estimate)}   Termen: ${dl(claim.deadline)}`);
  y -= 10;

  // Piesele o singură dată, cu toate rândurile (difuzările) de pe listă sub ele.
  const byTrack = new Map<string, { m: Match; r: UnidentifiedRow }[]>();
  for (const id of claim.matchIds) {
    const m = state.matches.find((x) => x.id === id)!;
    const r = state.rows.find((x) => x.id === m.rowId)!;
    byTrack.set(m.trackId, [...(byTrack.get(m.trackId) ?? []), { m, r }]);
  }
  const rowsCount = claim.matchIds.length;
  write(claim.rightType === "author" ? "Opere revendicate" : "Fonograme revendicate", { size: 12, f: bold });
  write(`${byTrack.size} ${byTrack.size === 1 ? "piesă" : "piese"}, ${rowsCount} ${rowsCount === 1 ? "rând" : "rânduri"} pe listă`, { size: 9, color: [0.35, 0.35, 0.35] });
  for (const [trackId, uses] of byTrack) {
    const t = state.catalog.find((x) => x.id === trackId)!;
    write(`- ${[...t.artists, ...t.featured].join(", ")} - ${t.title}${t.version ? ` (${t.version})` : ""}   ISRC ${t.isrc || "—"}`, { f: bold });
    for (const { r } of uses) {
      write(`  Pe listă: „${r.rawTitle}”${r.rawArtist ? ` / ${r.rawArtist}` : ""}${r.rawAuthor ? ` / autori: ${r.rawAuthor}` : ""}${r.broadcaster ? `, ${r.broadcaster}` : ""}${r.program ? `, emisiunea „${r.program}”` : ""}${r.period ? `, ${r.period}` : ""}`);
    }
  }
  y -= 10;

  if (claim.coverLetter) {
    write("Scrisoare de însoțire", { size: 12, f: bold });
    write("Generat cu AI – verificați înainte de depunere", { size: 8, color: [0.4, 0.3, 0.7] });
    write(claim.coverLetter);
    y -= 10;
  }

  if (form && form.attachments.length > 0) {
    write(`De atașat (cerute de ${claim.ogc})`, { size: 12, f: bold });
    for (const a of form.attachments) write(`[ ] ${a}`);
    if (form.source) write(`Sursa: ${form.source}`, { size: 8, color: [0.35, 0.35, 0.35] });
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
