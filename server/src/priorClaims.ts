import crypto from "node:crypto";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { normalizeIsrc } from "./catalog.js";
import { fold } from "./normalize.js";
import type { PriorClaim, PriorClaimHit, Track } from "./types.js";

// Cereri depuse deja de label sau de artist. Din PDF-ul vechi aflăm ce piese sunt revendicate deja,
// ca cererile noi să nu le mai cuprindă. Totul se face în cod, fără Claude: o cerere veche are de obicei
// CNP, IBAN și adrese, iar acestea nu se trimit la AI. Din PDF păstrăm doar piesele recunoscute, nu textul.

/** Liniile de text ale PDF-ului, de sus în jos, cu pagina (de la 1). */
export async function pdfLines(buf: Buffer): Promise<{ text: string; page: number }[]> {
  const task = getDocument({ data: new Uint8Array(buf), verbosity: 0 });
  const doc = await task.promise;
  const out: { text: string; page: number }[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const lines = new Map<number, { x: number; str: string }[]>();
    for (const it of content.items) {
      if (!("str" in it) || !it.str.trim()) continue;
      const y = Math.round(it.transform[5] / 2) * 2;
      lines.set(y, [...(lines.get(y) ?? []), { x: it.transform[4], str: it.str }]);
    }
    page.cleanup();
    for (const [, items] of [...lines.entries()].sort((a, b) => b[0] - a[0])) {
      out.push({ text: items.sort((a, b) => a.x - b.x).map((i) => i.str).join(" ").replace(/\s+/g, " ").trim(), page: p });
    }
  }
  await task.destroy();
  return out;
}

const ISRC_RE = /\b[A-Z]{2}[- ]?[A-Z0-9]{3}[- ]?\d{2}[- ]?\d{5}\b/gi;

const hasPhrase = (line: string, phrase: string) => phrase.length > 0 && ` ${line} `.includes(` ${phrase} `);

/** Un titlu scurt sau dintr-un singur cuvânt („Doina”) apare ușor întâmplător: atunci cerem și numele unui artist sau autor. */
const titleIsDistinctive = (folded: string) => folded.split(" ").length >= 2 && folded.length >= 10;

/** Piesele din catalog găsite în textul cererii vechi: după ISRC, altfel după titlu (+ artist sau autor pe aceeași linie ori pe vecine). */
export function findClaimedTracks(lines: { text: string; page: number }[], catalog: Track[]): PriorClaimHit[] {
  const hits = new Map<string, PriorClaimHit>();
  const byIsrc = new Map(catalog.filter((t) => t.isrc).map((t) => [normalizeIsrc(t.isrc), t]));

  // Versiunile aceleiași piese („Te Vas” și „Te Vas (A Cappella)”) au drepturi separate: pe titlu cerem și versiunea potrivită.
  const versionsOf = new Map<string, string[]>();
  for (const t of catalog) if (t.version) versionsOf.set(fold(t.title), [...(versionsOf.get(fold(t.title)) ?? []), fold(t.version)]);

  lines.forEach((l, i) => {
    let isrcOnLine = false;
    for (const m of l.text.matchAll(ISRC_RE)) {
      const t = byIsrc.get(normalizeIsrc(m[0]));
      if (!t) continue;
      isrcOnLine = true;
      if (!hits.has(t.id)) hits.set(t.id, { trackId: t.id, by: "isrc", evidence: `„${t.title}” – ISRC ${t.isrc}`, page: l.page });
    }
    // ISRC-ul spune exact care înregistrare e; titlul de pe aceeași linie nu mai adaugă alte versiuni.
    if (isrcOnLine) return;
    const here = fold(l.text);
    const near = fold([lines[i - 1]?.text, l.text, lines[i + 1]?.text].filter(Boolean).join(" "));
    for (const t of catalog) {
      if (hits.has(t.id)) continue;
      const title = fold(t.title);
      if (!hasPhrase(here, title)) continue;
      if (t.version ? !hasPhrase(near, fold(t.version)) : (versionsOf.get(title) ?? []).some((v) => hasPhrase(near, v))) continue;
      const names = [...t.artists, ...t.featured, ...(t.writers ?? []).map((w) => w.name)];
      const who = names.find((n) => hasPhrase(near, fold(n)));
      if (who) hits.set(t.id, { trackId: t.id, by: "titlu", evidence: `„${t.title}” + ${who}`, page: l.page });
      else if (titleIsDistinctive(title)) hits.set(t.id, { trackId: t.id, by: "titlu", evidence: `„${t.title}”`, page: l.page });
    }
  });
  return [...hits.values()];
}

/** OGC-ul cererii, dacă PDF-ul numește exact unul dintre cele cunoscute. */
export function detectOgc(lines: { text: string }[], ogcs: string[]): string | undefined {
  const text = fold(lines.map((l) => l.text).join(" "));
  const found = ogcs.filter((o) => hasPhrase(text, fold(o)));
  return found.length === 1 ? found[0] : undefined;
}

export async function parsePriorClaim(
  buf: Buffer,
  meta: { fileName: string; ogc?: string; artist?: string; knownOgcs: string[] },
  catalog: Track[],
): Promise<{ claim?: PriorClaim; error?: string }> {
  let lines: { text: string; page: number }[];
  try {
    lines = await pdfLines(buf);
  } catch {
    return { error: "fișierul nu e un PDF care se poate citi" };
  }
  if (lines.length === 0) return { error: "PDF-ul nu are text (e scanat?); deocamdată citim doar PDF-uri cu text" };
  const ogc = meta.ogc || detectOgc(lines, meta.knownOgcs);
  if (!ogc) return { error: "nu am găsit organismul în PDF; alege-l din listă" };
  const hits = findClaimedTracks(lines, catalog);
  return {
    claim: {
      id: `pc_${Date.now()}`,
      fileName: meta.fileName,
      hash: crypto.createHash("sha256").update(buf).digest("hex").slice(0, 16),
      ogc,
      artist: meta.artist,
      hits,
      uploadedAt: new Date().toISOString(),
    },
  };
}

const sameView = (pc: PriorClaim, artist?: string) => fold(pc.artist ?? "") === fold(artist ?? "");

/** Cererea veche care acoperă deja piesa la acest OGC, în vederea curentă (Label sau artistul ales). */
export function coveringPriorClaim(
  priorClaims: PriorClaim[] | undefined,
  trackId: string,
  ogc: string,
  artist?: string,
): PriorClaim | undefined {
  return (priorClaims ?? []).find(
    (pc) => pc.ogc === ogc && sameView(pc, artist) && pc.hits.some((h) => h.trackId === trackId),
  );
}

export const priorClaimsFor = (priorClaims: PriorClaim[] | undefined, artist?: string) =>
  (priorClaims ?? []).filter((pc) => sameView(pc, artist));
