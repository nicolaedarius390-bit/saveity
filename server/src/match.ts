import { fold, normalizeRow } from "./normalize.js";
import type { Match, MatchLayer, NormalizedText, Track, UnidentifiedRow } from "./types.js";

export const AUTO_THRESHOLD = 0.9;
export const REVIEW_THRESHOLD = 0.6;

export function jaroWinkler(a: string, b: string): number {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const range = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aMatch = new Array(a.length).fill(false);
  const bMatch = new Array(b.length).fill(false);
  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    const start = Math.max(0, i - range);
    const end = Math.min(i + range + 1, b.length);
    for (let j = start; j < end; j++) {
      if (bMatch[j] || a[i] !== b[j]) continue;
      aMatch[i] = bMatch[j] = true;
      matches++;
      break;
    }
  }
  if (matches === 0) return 0;
  let k = 0;
  let transpositions = 0;
  for (let i = 0; i < a.length; i++) {
    if (!aMatch[i]) continue;
    while (!bMatch[k]) k++;
    if (a[i] !== b[k]) transpositions++;
    k++;
  }
  const m = matches;
  const jaro = (m / a.length + m / b.length + (m - transpositions / 2) / m) / 3;
  let prefix = 0;
  while (prefix < 4 && a[prefix] === b[prefix]) prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}

/** ISRC identic sau cu un singur caracter diferit (greșeală de tipar). */
export function isrcDistance(a?: string, b?: string): number {
  if (!a || !b) return Infinity;
  const x = a.replace(/[^A-Z0-9]/gi, "").toUpperCase();
  const y = b.replace(/[^A-Z0-9]/gi, "").toUpperCase();
  if (x.length !== 12 || y.length !== 12) return Infinity;
  let d = 0;
  for (let i = 0; i < 12; i++) if (x[i] !== y[i]) d++;
  return d;
}

/** Nume identic (după fold) = 1. Nume apropiat („Ina” ~ „INNA”) primește doar credit parțial, ca să ajungă la confirmare. */
function artistOverlap(rowArtists: string[], track: Track): { score: number; matched: string[]; near: string[] } {
  const trackNames = [...track.artists, ...track.featured].map(fold);
  const rowNames = rowArtists.map(fold).filter(Boolean);
  if (rowNames.length === 0) return { score: 0, matched: [], near: [] };
  const matched: string[] = [];
  const near: string[] = [];
  let total = 0;
  for (const r of rowNames) {
    if (trackNames.includes(r)) {
      matched.push(r);
      total += 1;
      continue;
    }
    const best = Math.max(0, ...trackNames.map((t) => jaroWinkler(t, r)));
    if (best >= 0.85) {
      near.push(r);
      total += best * 0.7;
    }
  }
  return { score: total / rowNames.length, matched, near };
}

export interface Scored {
  track: Track;
  score: number;
  layer: MatchLayer;
  reasons: string[];
}

export function scoreFuzzy(n: NormalizedText, row: UnidentifiedRow, track: Track): Scored {
  const reasons: string[] = [];
  const titleSim = jaroWinkler(fold(n.title), fold(track.title));
  reasons.push(`titlu ${Math.round(titleSim * 100)}% similar („${n.title}” ~ „${track.title}”)`);

  const parts: { w: number; v: number }[] = [{ w: 0.5, v: titleSim }];

  const rowArtists = [...n.artists, ...n.featured];
  if (rowArtists.length > 0) {
    const ov = artistOverlap(rowArtists, track);
    parts.push({ w: 0.3, v: ov.score });
    if (ov.matched.length > 0) reasons.push(`artist găsit în catalog: ${ov.matched.join(", ")}`);
    if (ov.near.length > 0) reasons.push(`artist scris aproape la fel: ${ov.near.join(", ")} (de verificat)`);
    if (ov.matched.length + ov.near.length === 0) reasons.push("niciun artist din rând nu apare la piesă");
  }

  const rowVersion = n.version ? fold(n.version) : "";
  const trackVersion = track.version ? fold(track.version) : "";
  const versionOk = rowVersion === trackVersion;
  parts.push({ w: 0.1, v: versionOk ? 1 : 0.3 });
  if (rowVersion || trackVersion) {
    reasons.push(versionOk ? `aceeași versiune (${n.version})` : `versiune diferită (${n.version ?? "original"} vs ${track.version ?? "original"})`);
  }

  // Ponderile se redistribuie când lipsesc artiștii (titlu + versiune rămân).
  const totalW = parts.reduce((s, p) => s + p.w, 0);
  let score = parts.reduce((s, p) => s + p.w * p.v, 0) / totalW;
  // O versiune diferită (Radio Edit vs original) e de obicei altă înregistrare, cu alt ISRC: decide un om.
  if (!versionOk) score = Math.min(score, AUTO_THRESHOLD - 0.05);
  void row;
  return { track, score, layer: "fuzzy", reasons };
}

export function bestCandidates(
  row: UnidentifiedRow,
  n: NormalizedText,
  catalog: Track[],
  limit = 3,
): Scored[] {
  // Stratul 1: ISRC. Exact = sigur. Un caracter diferit = acceptat doar dacă și titlul seamănă.
  if (row.isrc) {
    const exact = catalog.find((t) => isrcDistance(row.isrc, t.isrc) === 0);
    if (exact) return [{ track: exact, score: 1, layer: "isrc", reasons: [`ISRC identic (${exact.isrc})`] }];
    const typo = catalog
      .filter((t) => isrcDistance(row.isrc, t.isrc) === 1)
      .map((t) => ({ t, sim: jaroWinkler(fold(n.title), fold(t.title)) }))
      .filter((x) => x.sim >= 0.9)
      .sort((a, b) => b.sim - a.sim)[0];
    if (typo) {
      return [{
        track: typo.t,
        score: 0.95,
        layer: "isrc",
        reasons: [
          `ISRC diferă printr-un singur caracter (${row.isrc} vs ${typo.t.isrc}), probabil greșeală de tipar`,
          `titlul confirmă („${n.title}” ~ „${typo.t.title}”)`,
        ],
      }];
    }
  }
  // Stratul 2: fuzzy
  return catalog
    .map((t) => scoreFuzzy(n, row, t))
    .filter((s) => s.score >= REVIEW_THRESHOLD - 0.1)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export function knownArtists(catalog: Track[]): string[] {
  return [...new Set(catalog.flatMap((t) => [...t.artists, ...t.featured]))];
}

/** Straturile 1 și 2. Stratul 3 (Claude) rulează după, pe potrivirile „pending” (vezi ai.ts). */
export function matchRows(rows: UnidentifiedRow[], catalog: Track[]): { matches: Match[]; needsSplit: UnidentifiedRow[] } {
  const known = knownArtists(catalog);
  const matches: Match[] = [];
  const needsSplit: UnidentifiedRow[] = [];
  for (const row of rows) {
    const n = normalizeRow(row.rawTitle, row.rawArtist, known);
    if (n.needsSplit && !row.isrc) needsSplit.push(row);
    const [best] = bestCandidates(row, n, catalog);
    if (!best || best.score < REVIEW_THRESHOLD) continue;
    matches.push({
      id: `m_${row.id}_${best.track.id}`,
      rowId: row.id,
      trackId: best.track.id,
      score: round(best.score),
      layer: best.layer,
      reasons: best.reasons,
      status: best.score >= AUTO_THRESHOLD ? "auto" : "pending",
      normalized: { title: n.title, artists: n.artists, featured: n.featured, version: n.version },
    });
  }
  return { matches, needsSplit };
}

function round(x: number): number {
  return Math.round(x * 1000) / 1000;
}
