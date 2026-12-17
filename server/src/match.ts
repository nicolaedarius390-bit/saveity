import { fold, normalizeRow, splitArtists } from "./normalize.js";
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
  const x = cleanIsrc(a);
  const y = cleanIsrc(b);
  return x && y ? isrcDiff(x, y) : Infinity;
}

/** ISRC-ul fără separatori, cu majuscule; undefined dacă nu are 12 caractere. */
function cleanIsrc(s?: string): string | undefined {
  if (!s) return undefined;
  const x = s.replace(/[^A-Z0-9]/gi, "").toUpperCase();
  return x.length === 12 ? x : undefined;
}

function isrcDiff(x: string, y: string): number {
  let d = 0;
  for (let i = 0; i < 12; i++) if (x[i] !== y[i]) d++;
  return d;
}

/** fold() cu memorie: la mii de rânduri × mii de piese, aceleași titluri și nume se pliază de milioane de ori. */
const foldCache = new Map<string, string>();
function f(s: string): string {
  let v = foldCache.get(s);
  if (v === undefined) {
    if (foldCache.size > 500_000) foldCache.clear();
    v = fold(s);
    foldCache.set(s, v);
  }
  return v;
}

/** Sub acest titlu, scoreFuzzy plafonează orice scor sub REVIEW_THRESHOLD (vezi regulile de la final). */
const TITLE_GATE = 0.8;

/** Similaritatea titlurilor: Jaro-Winkler penalizat când lungimile diferă mult („Up” nu seamănă cu „Upm Rcal1062...”). */
export function titleSimilarity(a: string, b: string): number {
  const x = f(a);
  const y = f(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const ratio = Math.min(x.length, y.length) / Math.max(x.length, y.length);
  return jaroWinkler(x, y) * Math.sqrt(ratio);
}

/** Cheia unui nume, indiferent de ordine: „Rimes Irina” = „Irina Rimes”. */
const nameKeyCache = new Map<string, string>();
function nameKey(s: string): string {
  let v = nameKeyCache.get(s);
  if (v === undefined) {
    if (nameKeyCache.size > 500_000) nameKeyCache.clear();
    v = f(s).split(" ").filter(Boolean).sort().join(" ");
    nameKeyCache.set(s, v);
  }
  return v;
}

/** Autorii dintr-o listă de opere: „Sacultan Maxim / Rimes Irina | ...” → nume separate. */
export function splitAuthors(raw?: string): string[] {
  if (!raw) return [];
  return [...new Set(raw.split(/\s*[/|;]\s*/).flatMap((x) => splitArtists(x)).map((x) => x.trim()).filter(Boolean))];
}

/** Nume identic (după fold, în orice ordine) = 1. Nume apropiat („Ina” ~ „INNA”) primește doar credit parțial, ca să ajungă la confirmare. */
/** Membrii unui act cu separator („Magnat & Feoctist” → Magnat, Feoctist); pentru un singur nume, lista e goală. */
const NO_ACTS: string[] = [];
const membersOf = (name: string) => {
  const parts = splitArtists(name, NO_ACTS);
  return parts.length > 1 ? parts : [];
};

function nameOverlap(rowNames: string[], trackNames: string[]): { score: number; matched: string[]; near: string[] } {
  // Un act („Magnat & Feoctist”) se potrivește și cu membrii lui scriși separat, în ambele sensuri.
  const keys = [...new Set(trackNames.flatMap((t) => [t, ...membersOf(t)]).map(nameKey).filter(Boolean))];
  const names = rowNames.filter((r) => nameKey(r));
  if (names.length === 0 || keys.length === 0) return { score: 0, matched: [], near: [] };
  const matched: string[] = [];
  const near: string[] = [];
  let total = 0;
  for (const r of names) {
    const k = nameKey(r);
    const members = membersOf(r);
    if (keys.includes(k) || (members.length > 0 && members.every((m) => keys.includes(nameKey(m))))) {
      matched.push(r);
      total += 1;
      continue;
    }
    let best = Math.max(0, ...keys.map((t) => jaroWinkler(t, k)));
    // Nume lipite pe un rând („Irima Rimes Damian Draghici”): căutăm fiecare nume din catalog în ferestrele
    // de cuvinte consecutive, de aceeași lungime ca numele.
    if (best < 0.85) {
      const words = f(r).split(" ").filter(Boolean); // ordinea reală (nameKey sortează cuvintele)
      for (const t of keys) {
        const n = t.split(" ").length;
        if (n < 2 || n >= words.length) continue;
        for (let i = 0; i + n <= words.length; i++) best = Math.max(best, jaroWinkler(t, nameKey(words.slice(i, i + n).join(" "))));
      }
    }
    if (best >= 0.85) {
      near.push(r);
      total += best * 0.7;
    }
  }
  return { score: total / names.length, matched, near };
}

/**
 * Prefiltru (F6): cu zeci de mii de rânduri și mii de piese, nu comparăm fiecare rând cu fiecare piesă.
 * Un rând ajunge la scorul fuzzy doar cu piesele cu care are un cuvânt comun în titlu, artiști sau autori.
 * Cheia e începutul cuvântului (3 litere), ca greșelile de tipar de la coada cuvântului („Hutulca”/„Hutulka”) să treacă.
 * Fără prefiltru, o potrivire pierdută ar avea nevoie de titlu ≥ 0,8 similar fără niciun cuvânt cu același început.
 */
const KEY_LEN = 3;
const STOP = new Set([
  "a", "al", "ale", "cu", "de", "din", "si", "in", "la", "pe", "pt", "un", "o",
  "the", "of", "and", "to", "on", "my", "me", "you", "feat", "ft", "featuring", "x", "vs",
  "remix", "edit", "mix", "version", "original", "live", "radio", "extended", "acoustic", "instrumental",
]);

export function tokenKeys(texts: (string | undefined)[]): Set<string> {
  const keys = new Set<string>();
  for (const t of texts) {
    if (!t) continue;
    for (const w of fold(t).split(" ")) {
      if (w.length < 2 || STOP.has(w) || /^\d+$/.test(w)) continue;
      keys.add(w.slice(0, KEY_LEN));
    }
  }
  return keys;
}

export class CatalogIndex {
  private byKey = new Map<string, Track[]>();
  /** ISRC-urile catalogului curățate o singură dată (`cleanIsrc`), în ordinea catalogului */
  readonly isrcs: (string | undefined)[];
  constructor(readonly catalog: Track[]) {
    this.isrcs = catalog.map((t) => cleanIsrc(t.isrc));
    for (const t of catalog) {
      const keys = tokenKeys([t.title, ...t.artists, ...t.featured, ...(t.writers ?? []).map((w) => w.name)]);
      for (const k of keys) {
        const list = this.byKey.get(k);
        if (list) list.push(t);
        else this.byKey.set(k, [t]);
      }
    }
  }
  /** Piesele care au cel puțin un cuvânt comun cu rândul (titlul brut îl include și pe artistul lipit). */
  candidates(row: UnidentifiedRow, n: NormalizedText): Track[] {
    const keys = tokenKeys([row.rawTitle, row.rawArtist, row.rawAuthor, n.title, ...n.artists, ...n.featured]);
    const out = new Set<Track>();
    for (const k of keys) for (const t of this.byKey.get(k) ?? []) out.add(t);
    return [...out];
  }
}

export interface Scored {
  track: Track;
  score: number;
  layer: MatchLayer;
  reasons: string[];
}

/** Fără artist și fără autori în rând, titlul singur trebuie să fie aproape identic, și tot decide un om. */
const TITLE_ONLY_MIN = 0.92;
const TITLE_ONLY_SCORE = 0.7;
/** Titluri care apar la sute de artiști: fără niciun nume pe rând nu le legăm de nicio piesă. */
const GENERIC_TITLES = new Set(["intro", "outro", "interlude", "skit", "untitled", "bonus track", "prelude", "reprise", "instrumental", "theme", "jingle"]);

export function scoreFuzzy(n: NormalizedText, row: UnidentifiedRow, track: Track): Scored {
  const reasons: string[] = [];
  const titleSim = titleSimilarity(n.title, track.title);
  reasons.push(`titlu ${Math.round(titleSim * 100)}% similar („${n.title}” ~ „${track.title}”)`);

  const rowVersion = n.version ? fold(n.version) : "";
  const trackVersion = track.version ? fold(track.version) : "";
  const versionOk = rowVersion === trackVersion;
  const versionReason = rowVersion || trackVersion
    ? versionOk ? `aceeași versiune (${n.version})` : `versiune diferită (${n.version ?? "original"} vs ${track.version ?? "original"})`
    : null;

  const rowArtists = [...n.artists, ...n.featured];
  const rowAuthors = splitAuthors(row.rawAuthor);
  if (rowArtists.length === 0 && rowAuthors.length === 0) {
    if (versionReason) reasons.push(versionReason);
    if (GENERIC_TITLES.has(f(n.title))) {
      reasons.push(`titlu generic („${n.title}”) fără artist sau autor: nu e o potrivire`);
      return { track, score: 0, layer: "fuzzy", reasons };
    }
    reasons.push("lista nu are artist sau autor: potrivire doar pe titlu (de verificat)");
    const score = titleSim >= TITLE_ONLY_MIN && versionOk ? TITLE_ONLY_SCORE * titleSim : titleSim * 0.5;
    return { track, score, layer: "fuzzy", reasons };
  }

  const parts: { w: number; v: number }[] = [{ w: 0.5, v: titleSim }];
  let anyPerson = false;
  const performers = [...track.artists, ...track.featured];
  const people = [...performers, ...(track.writers ?? []).map((w) => w.name)];

  if (rowArtists.length > 0) {
    const ov = nameOverlap(rowArtists, people);
    parts.push({ w: 0.3, v: ov.score });
    anyPerson ||= ov.matched.length + ov.near.length > 0;
    if (ov.matched.length > 0) reasons.push(`artist găsit în catalog: ${ov.matched.join(", ")}`);
    if (ov.near.length > 0) reasons.push(`artist scris aproape la fel: ${ov.near.join(", ")} (de verificat)`);
    if (ov.matched.length + ov.near.length === 0) reasons.push("niciun artist din rând nu apare la piesă");
  }
  if (rowAuthors.length > 0) {
    // Lista de opere dă autorii; ajunge să găsim unul dintre ei printre autorii sau artiștii piesei.
    const ov = nameOverlap(rowAuthors, people);
    const v = ov.matched.length > 0 ? 1 : ov.near.length > 0 ? 0.6 : 0;
    anyPerson ||= v > 0;
    parts.push({ w: rowArtists.length > 0 ? 0.15 : 0.3, v });
    if (ov.matched.length > 0) reasons.push(`autor găsit în catalog: ${ov.matched.join(", ")}`);
    else if (ov.near.length > 0) reasons.push(`autor scris aproape la fel: ${ov.near.join(", ")} (de verificat)`);
    else reasons.push("niciun autor din rând nu apare la piesă");
  }

  parts.push({ w: 0.1, v: versionOk ? 1 : 0.3 });
  if (versionReason) reasons.push(versionReason);

  const totalW = parts.reduce((s, p) => s + p.w, 0);
  let score = parts.reduce((s, p) => s + p.w * p.v, 0) / totalW;
  // Titlul trebuie să semene oricum: aceiași artiști pe altă piesă nu înseamnă aceeași operă.
  if (titleSim < TITLE_GATE) score = Math.min(score, REVIEW_THRESHOLD - 0.05);
  // Rândul are nume, dar niciunul nu e al piesei: titlul identic nu ajunge. Pe listele reale, așa arătau
  // aproape toate potrivirile false: „Vorbește Lumea” (muzica emisiunii, autori Adela Popescu…) legată de piesa
  // Antoniei, „Intro” de DJ Fastcut de „Intro” al lui The Motans. Când catalogul n-are autorii piesei (Deezer nu-i dă),
  // o operă scrisă de altcineva decât interpretul se pierde aici: de completat `writers` în CSV (F2.D).
  if (!anyPerson) score = Math.min(score, REVIEW_THRESHOLD - 0.05);
  // ISRC diferit pe rând: altă înregistrare (altă versiune, altă lansare). Decide un om, chiar dacă restul se potrivește.
  if (row.isrc && track.isrc && isrcDistance(row.isrc, track.isrc) > 1) {
    score = Math.min(score, AUTO_THRESHOLD - 0.05);
    reasons.push(`ISRC diferit (${row.isrc} pe listă, ${track.isrc} în catalog): poate fi altă înregistrare`);
  }
  // O versiune diferită (Radio Edit vs original) e de obicei altă înregistrare, cu alt ISRC: decide un om.
  if (!versionOk) score = Math.min(score, AUTO_THRESHOLD - 0.05);
  return { track, score, layer: "fuzzy", reasons };
}

export function bestCandidates(
  row: UnidentifiedRow,
  n: NormalizedText,
  catalog: Track[],
  limit = 3,
  index?: CatalogIndex,
  /** Scorul minim cerut. De la REVIEW_THRESHOLD în sus, piesele cu titlul sub TITLE_GATE nu mai sunt punctate deloc. */
  minScore = REVIEW_THRESHOLD - 0.1,
): Scored[] {
  // Stratul 1: ISRC. Exact = sigur. Un caracter diferit = acceptat doar dacă și titlul seamănă.
  if (row.isrc) {
    // distanța față de fiecare piesă; cu indexul, ISRC-urile catalogului sunt deja curățate (același rezultat, fără regex)
    const mine = cleanIsrc(row.isrc);
    const dist = index && index.catalog === catalog
      ? (_t: Track, i: number) => (mine && index.isrcs[i] ? isrcDiff(mine, index.isrcs[i]!) : Infinity)
      : (t: Track) => isrcDistance(row.isrc, t.isrc);
    const exact = catalog.find((t, i) => dist(t, i) === 0);
    if (exact) return [{ track: exact, score: 1, layer: "isrc", reasons: [`ISRC identic (${exact.isrc})`] }];
    const typo = catalog
      .filter((t, i) => dist(t, i) === 1)
      .map((t) => ({ t, sim: titleSimilarity(n.title, t.title) }))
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
  // Stratul 2: fuzzy, doar pe piesele care trec de prefiltru (ISRC-ul de mai sus caută în tot catalogul)
  const gate = minScore >= REVIEW_THRESHOLD;
  return (index ? index.candidates(row, n) : catalog)
    .filter((t) => !gate || titleSimilarity(n.title, t.title) >= TITLE_GATE)
    .map((t) => scoreFuzzy(n, row, t))
    .filter((s) => s.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export function knownArtists(catalog: Track[]): string[] {
  return [...new Set(catalog.flatMap((t) => [...t.artists, ...t.featured]))];
}

/** Straturile 1 și 2. Stratul 3 (Claude) rulează după, pe potrivirile „pending” (vezi ai.ts). */
export function matchRows(rows: UnidentifiedRow[], catalog: Track[]): { matches: Match[]; needsSplit: UnidentifiedRow[] } {
  const out = { matches: [] as Match[], needsSplit: [] as UnidentifiedRow[] };
  matchInto(rows, catalog, knownArtists(catalog), new CatalogIndex(catalog), out, new Map());
  return out;
}

/** câte rânduri potrivește `matchRowsAsync` între două pauze (~0,1 s de lucru) */
const ROWS_PER_SLICE = 1000;

/**
 * Ca `matchRows` (același rezultat, în aceeași ordine), dar pe bucăți, cu o pauză între ele: la un milion de rânduri
 * potrivirea durează zeci de secunde, iar între bucăți worker-ul apucă să trimită progresul (altfel Panoul pare blocat).
 */
export async function matchRowsAsync(
  rows: UnidentifiedRow[],
  catalog: Track[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ matches: Match[]; needsSplit: UnidentifiedRow[] }> {
  const out = { matches: [] as Match[], needsSplit: [] as UnidentifiedRow[] };
  const known = knownArtists(catalog);
  const index = new CatalogIndex(catalog);
  const memo: Memo = new Map();
  for (let i = 0; i < rows.length; i += ROWS_PER_SLICE) {
    matchInto(rows.slice(i, i + ROWS_PER_SLICE), catalog, known, index, out, memo);
    onProgress?.(Math.min(rows.length, i + ROWS_PER_SLICE), rows.length);
    await new Promise((r) => setImmediate(r));
  }
  return out;
}

/**
 * Rezultatul potrivirii pentru un text de rând (titlu, artist, autori, ISRC). Aceeași piesă apare de mii de ori în
 * listele radio, cu exact același text: o calculăm o dată. Potrivirea depinde doar de câmpurile din cheie, deci
 * rezultatul e identic cu cel calculat rând cu rând.
 */
type Memo = Map<string, { split: boolean; n: NormalizedText; best?: ReturnType<typeof bestCandidates>[number] }>;

function matchInto(
  rows: UnidentifiedRow[],
  catalog: Track[],
  known: ReturnType<typeof knownArtists>,
  index: CatalogIndex,
  { matches, needsSplit }: { matches: Match[]; needsSplit: UnidentifiedRow[] },
  memo: Memo,
): void {
  for (const row of rows) {
    const key = `${row.rawTitle}\u0000${row.rawArtist ?? ""}\u0000${row.rawAuthor ?? ""}\u0000${row.isrc ?? ""}`;
    let hit = memo.get(key);
    if (!hit) {
      const n = normalizeRow(row.rawTitle, row.rawArtist, known);
      const [best] = bestCandidates(row, n, catalog, 3, index, REVIEW_THRESHOLD);
      hit = { split: !!n.needsSplit && !row.isrc, n, best: best && best.score >= REVIEW_THRESHOLD ? best : undefined };
      memo.set(key, hit);
    }
    if (hit.split) needsSplit.push(row);
    const { best, n } = hit;
    if (!best) continue;
    matches.push({
      id: `m_${row.id}_${best.track.id}`,
      rowId: row.id,
      trackId: best.track.id,
      score: round(best.score),
      layer: best.layer,
      reasons: [...best.reasons],
      status: best.score >= AUTO_THRESHOLD ? "auto" : "pending",
      normalized: { title: n.title, artists: [...n.artists], featured: [...n.featured], version: n.version },
    });
  }
}

function round(x: number): number {
  return Math.round(x * 1000) / 1000;
}
