import { fold } from "../normalize.js";

// Scraper: transformă tabelele (HTML, Excel, CSV) în câmpuri comune, după numele coloanelor.
// Adaugă aici sinonimele întâlnite în listele reale.

export type Field = "title" | "artist" | "isrc" | "broadcaster" | "plays" | "hours" | "amount";

const SYNONYMS: Record<Field, string[]> = {
  title: ["titlu", "titlul", "titlu piesa", "titlu fonograma", "title", "track", "track title", "titel", "werktitel", "nimi", "kappale", "piesa", "fonograma", "opera"],
  artist: ["artist", "artisti", "interpret", "interpreti", "performer", "artist name", "kunstler", "interpret name", "esittaja"],
  isrc: ["isrc", "cod isrc"],
  broadcaster: ["post", "post radio", "radio", "utilizator", "broadcaster", "station", "sender", "kanava", "canal", "difuzor"],
  plays: ["difuzari", "nr difuzari", "numar difuzari", "plays", "spins", "anzahl", "esityskerrat"],
  hours: ["ore", "durata ore", "hours", "stunden", "tunnit"],
  amount: ["suma", "valoare", "lei", "eur", "amount", "betrag", "summa"],
};

export function mapHeaders(headers: string[]): Partial<Record<Field, number>> {
  const out: Partial<Record<Field, number>> = {};
  headers.forEach((h, i) => {
    const f = fold(h);
    for (const [field, syns] of Object.entries(SYNONYMS) as [Field, string[]][]) {
      if (out[field] != null) continue;
      if (syns.some((s) => f === s || f.startsWith(`${s} `))) out[field] = i;
    }
  });
  return out;
}

export function toNumber(v: unknown): number | undefined {
  if (v == null || v === "") return undefined;
  if (typeof v === "number") return v;
  const s = String(v).replace(/\s/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", ".");
  const n = Number.parseFloat(s);
  return Number.isFinite(n) ? n : undefined;
}

export interface RawRow {
  title: string;
  artist?: string;
  isrc?: string;
  broadcaster?: string;
  plays?: number;
  hours?: number;
  amount?: number;
  page?: number;
  row: number;
}

/** Găsește rândul de antet (primul rând cu o coloană „titlu”) și extrage restul. */
export function rowsFromTable(table: unknown[][]): RawRow[] {
  const headerIdx = table.findIndex((r) => mapHeaders(r.map((c) => String(c ?? ""))).title != null);
  if (headerIdx < 0) return [];
  const cols = mapHeaders(table[headerIdx].map((c) => String(c ?? "")));
  const out: RawRow[] = [];
  for (let i = headerIdx + 1; i < table.length; i++) {
    const r = table[i];
    const get = (f: Field) => (cols[f] != null ? r[cols[f]!] : undefined);
    const title = String(get("title") ?? "").trim();
    if (!title) continue;
    out.push({
      title,
      artist: get("artist") != null ? String(get("artist")).trim() || undefined : undefined,
      isrc: get("isrc") != null ? String(get("isrc")).trim() || undefined : undefined,
      broadcaster: get("broadcaster") != null ? String(get("broadcaster")).trim() || undefined : undefined,
      plays: toNumber(get("plays")),
      hours: toNumber(get("hours")),
      amount: toNumber(get("amount")),
      row: i + 1,
    });
  }
  return out;
}
