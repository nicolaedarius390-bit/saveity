import type { NormalizedText } from "./types.js";

// Chirilică (rusă, bulgară, ucraineană, sârbă) → latină, simplificat pentru potrivire.
const CYRILLIC: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "i",
  к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f",
  х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sht", ъ: "a", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
  і: "i", ї: "i", є: "e", ґ: "g", ј: "j", љ: "lj", њ: "nj", ћ: "c", ђ: "dj", џ: "dz",
};

// Etichetele de versiune, de la cea mai lungă la cea mai scurtă.
const VERSION_TAGS = [
  "radio edit", "extended mix", "original mix", "club mix", "acoustic version", "live version",
  "a cappella", "acappella", "acapella", "instrumental", "unplugged", "extended", "acoustic",
  "remix", "remastered", "live", "edit", "version",
];

const FEAT_SPLIT = /\s+(?:feat\.?|ft\.?|featuring|with|vs\.?|x|&|si|și|și)\s+|\s*[,|]\s*/i;

export function transliterate(s: string): string {
  return [...s].map((ch) => {
    const lower = ch.toLowerCase();
    const t = CYRILLIC[lower];
    if (t === undefined) return ch;
    return ch === lower ? t : t.charAt(0).toUpperCase() + t.slice(1);
  }).join("");
}

/** Litere mici, fără diacritice (ş/ș, ţ/ț), fără chirilică, fără punctuație. */
export function fold(s: string): string {
  return transliterate(s)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[’'`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function stripLeadingNumber(s: string): string {
  return s.replace(/^\s*\d{1,3}\s*[.)\-:]?\s+/, "");
}

/** Scoate eticheta de versiune din titlu: "Te Vas (A Cappella)" → { title: "Te Vas", version: "A Cappella" }. */
const VERSION_RES = VERSION_TAGS.map((tag) => ({
  tag,
  re: new RegExp(`[\\s\\-–(\\[]*\\b${tag.replace(" ", "\\s*")}\\b[)\\]]*\\s*$`, "i"),
}));

export function extractVersion(title: string): { title: string; version?: string } {
  let t = title;
  for (const { tag, re } of VERSION_RES) {
    if (re.test(t)) {
      t = t.replace(re, "").trim();
      return { title: t, version: titleCase(tag) };
    }
  }
  return { title: t.trim() };
}

/** "INNA feat. Sean Paul" → ["INNA", "Sean Paul"] */
export function splitArtists(s: string): string[] {
  return s
    .split(FEAT_SPLIT)
    .map((a) => a.trim())
    .filter(Boolean);
}

/** Mută "(feat. X)" din titlu în lista de invitați. */
export function extractFeatFromTitle(title: string): { title: string; featured: string[] } {
  const re = /[\s(\[]+(?:feat\.?|ft\.?|featuring)\s+([^)\]]+)[)\]]?/i;
  const m = title.match(re);
  if (!m) return { title, featured: [] };
  return { title: title.replace(re, "").trim(), featured: splitArtists(m[1]) };
}

/**
 * Încearcă să despartă un câmp care conține și artistul și titlul ("37 Inna Te Vas A Cappella"),
 * folosind numele de artiști cunoscute din catalog. Întoarce null dacă nu găsește niciun artist la început.
 */
/** Numele de artiști pliate o singură dată pe listă (aceeași listă e folosită pentru zeci de mii de rânduri). */
const foldedArtists = new WeakMap<string[], { artist: string; words: number; key: string }[]>();
function foldArtists(knownArtists: string[]) {
  let v = foldedArtists.get(knownArtists);
  if (!v) {
    v = knownArtists.map((artist) => {
      const aw = fold(artist).split(" ").filter(Boolean);
      return { artist, words: aw.length, key: aw.join(" ") };
    });
    foldedArtists.set(knownArtists, v);
  }
  return v;
}

export function splitWithKnownArtists(
  text: string,
  knownArtists: string[],
): { artist: string; rest: string } | null {
  const words = stripLeadingNumber(text).trim().split(/\s+/);
  const foldedWords = words.map(fold);
  let best: { artist: string; len: number } | null = null;
  for (const { artist, words: n, key } of foldArtists(knownArtists)) {
    if (n === 0 || n >= words.length) continue;
    const prefix = foldedWords.slice(0, n).join(" ");
    if (prefix === key && (!best || n > best.len)) {
      best = { artist, len: n };
    }
  }
  if (!best) return null;
  const rest = words.slice(best.len).join(" ").replace(/^[\s\-–:]+/, "");
  return { artist: best.artist, rest };
}

export interface NormalizeResult extends NormalizedText {
  /** true dacă nu am putut separa artistul de titlu și e nevoie de Claude. */
  needsSplit: boolean;
}

export function normalizeRow(
  rawTitle: string,
  rawArtist: string | undefined,
  knownArtists: string[],
): NormalizeResult {
  let titleText = stripLeadingNumber(rawTitle.trim());
  let artistText = rawArtist?.trim() ?? "";
  let needsSplit = false;

  if (!artistText) {
    const dash = titleText.match(/^(.+?)\s+[-–]\s+(.+)$/);
    if (dash) {
      artistText = dash[1];
      titleText = dash[2];
    } else {
      const known = splitWithKnownArtists(titleText, knownArtists);
      if (known) {
        artistText = known.artist;
        titleText = known.rest;
      } else {
        needsSplit = true;
      }
    }
  }

  const featInTitle = extractFeatFromTitle(titleText);
  const { title, version } = extractVersion(featInTitle.title);
  const allArtists = splitArtists(artistText);

  return {
    title,
    version,
    artists: allArtists.slice(0, 1),
    featured: [...allArtists.slice(1), ...featInTitle.featured],
    needsSplit,
  };
}

function titleCase(s: string): string {
  return s.replace(/\b\w/g, (c) => c.toUpperCase());
}
