import { fold } from "../normalize.js";

// Scraper: transformă tabelele (HTML, Excel, CSV) în câmpuri comune, după numele coloanelor.
// Adaugă aici sinonimele întâlnite în listele reale.

export type Field =
  | "ref" | "title" | "artist" | "author" | "lyricist" | "isrc" | "broadcaster"
  | "plays" | "hours" | "minutes" | "seconds" | "amount";

const SYNONYMS: Record<Field, string[]> = {
  ref: ["id", "nr", "nr crt", "cod", "cod opera", "nr inregistrare"],
  title: ["titlu", "titlul", "titlu piesa", "titlu fonograma", "title", "track", "track title", "titel", "werktitel", "nimi", "kappale", "piesa", "fonograma", "opera"],
  artist: ["artist", "artisti", "interpret", "interpreti", "performer", "artist name", "kunstler", "interpret name", "esittaja"],
  author: ["autor", "autori", "compozitor", "compozitori", "author", "authors", "composer", "komponist", "urheber", "saveltaja"],
  lyricist: ["textier", "textieri", "lyricist", "texter", "textdichter", "sanoittaja"],
  isrc: ["isrc", "cod isrc"],
  broadcaster: ["post", "post radio", "radio", "utilizator", "broadcaster", "station", "sender", "kanava", "canal", "difuzor"],
  plays: ["difuzari", "nr difuzari", "numar difuzari", "executii", "nr executii", "plays", "spins", "anzahl", "esityskerrat"],
  hours: ["ore", "durata ore", "hours", "stunden", "tunnit"],
  minutes: ["minute", "min", "minutes", "minuten"],
  seconds: ["secunde", "sec", "seconds", "sekunden"],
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
  ref?: string; // ID-ul rândului din listă (dovadă în cerere)
  title: string;
  artist?: string;
  author?: string; // autori + textieri, cum apar în listă
  durationSec?: number; // durata unei difuzări
  isrc?: string;
  broadcaster?: string;
  plays?: number;
  hours?: number;
  amount?: number;
  page?: number;
  row: number;
}

const text = (v: unknown) => (v != null ? String(v).trim() || undefined : undefined);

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
    const minutes = toNumber(get("minutes"));
    const seconds = toNumber(get("seconds"));
    const durationSec = minutes != null || seconds != null ? (minutes ?? 0) * 60 + (seconds ?? 0) : undefined;
    const plays = toNumber(get("plays"));
    // fără coloană de ore: ore = difuzări × durată (o difuzare fără număr = 1)
    const hours = toNumber(get("hours")) ?? (durationSec ? ((plays ?? 1) * durationSec) / 3600 : undefined);
    const authors = [text(get("author")), text(get("lyricist"))].filter(Boolean);
    out.push({
      ref: text(get("ref")),
      title,
      artist: text(get("artist")),
      author: authors.length ? [...new Set(authors)].join(" | ") : undefined,
      isrc: text(get("isrc")),
      broadcaster: text(get("broadcaster")),
      plays,
      hours,
      durationSec,
      amount: toNumber(get("amount")),
      row: i + 1,
    });
  }
  return out;
}
