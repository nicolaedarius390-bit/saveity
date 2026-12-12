import { fold } from "../normalize.js";

// Scraper: transformă tabelele (HTML, Excel, CSV) în câmpuri comune, după numele coloanelor.
// Adaugă aici sinonimele întâlnite în listele reale.

export type Field =
  | "ref" | "title" | "artist" | "author" | "lyricist" | "isrc" | "broadcaster" | "program"
  | "plays" | "hours" | "minutes" | "seconds" | "duration" | "amount";

const SYNONYMS: Record<Field, string[]> = {
  ref: ["id", "nr", "nr crt", "cod", "cod opera", "nr inregistrare", "usage data id"],
  title: ["titlu", "titlul", "titlu piesa", "titlu fonograma", "title", "track", "track title", "titel", "werktitel", "nimi", "kappale", "piesa", "fonograma", "opera", "titlupiesa"],
  artist: ["artist", "artisti", "interpret", "interpreti", "artistp", "performer", "artist name", "kunstler", "interpret name", "esittaja"],
  author: ["autor", "autori", "compozitor", "compozitori", "author", "authors", "composer", "komponist", "urheber", "saveltaja"],
  lyricist: ["textier", "textieri", "lyricist", "texter", "textdichter", "sanoittaja"],
  isrc: ["isrc", "cod isrc"],
  broadcaster: ["post", "post radio", "radio", "utilizator", "broadcaster", "station", "sender", "kanava", "canal", "difuzor"],
  program: ["emisiune", "emisiunea", "program", "programme", "show", "sendung", "ohjelma"],
  plays: ["difuzari", "nr difuzari", "numar difuzari", "executii", "nr executii", "plays", "spins", "anzahl", "esityskerrat"],
  hours: ["ore", "durata ore", "hours", "stunden", "tunnit"],
  minutes: ["minute", "min", "minutes", "minuten", "mindifuz"],
  seconds: ["secunde", "sec", "seconds", "sekunden", "secdifuz"],
  // durata unei piese ca „hh:mm:ss” sau oră Excel (UPFR: „Durata (hh:min:sec)”)
  duration: ["durata", "duration", "dauer", "kesto"],
  amount: ["suma", "valoare", "lei", "eur", "amount", "betrag", "summa"],
};

export function mapHeaders(headers: string[]): Partial<Record<Field, number>> {
  const out: Partial<Record<Field, number>> = {};
  headers.forEach((h, i) => {
    const f = fold(h);
    for (const [field, syns] of Object.entries(SYNONYMS) as [Field, string[]][]) {
      if (out[field] != null) continue;
      if (syns.some((s) => f === s || f.startsWith(`${s} `))) {
        out[field] = i;
        break; // o coloană = un singur câmp („Durata ore” e ore, nu și durată)
      }
    }
  });
  return out;
}

/** Durata în secunde: oră Excel (Date pe 1899-12-30 sau fracție de zi), „hh:mm:ss” / „mm:ss”, sau secunde. */
export function toSeconds(v: unknown): number | undefined {
  if (v == null || v === "") return undefined;
  if (v instanceof Date) {
    const s = Math.round((v.getTime() - Date.UTC(1899, 11, 30)) / 1000);
    return s >= 0 && s < 86400 ? s : undefined;
  }
  if (typeof v === "number") return v > 0 && v < 1 ? Math.round(v * 86400) : v >= 1 ? Math.round(v) : undefined;
  const parts = String(v).trim().split(":").map((x) => Number(x.replace(",", ".")));
  if (parts.length < 2 || parts.length > 3 || parts.some((x) => !Number.isFinite(x))) return toNumber(v);
  return Math.round(parts.reduce((acc, x) => acc * 60 + x, 0));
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
  program?: string; // emisiunea în care s-a difuzat (dovadă suplimentară)
  plays?: number;
  hours?: number;
  amount?: number;
  page?: number;
  row: number;
}

const text = (v: unknown) => (v != null ? String(v).trim() || undefined : undefined);

/** Valori care înseamnă „lipsă” (CREDIDAM scrie „Farainfo | Farainfo”, adică „fără info”, la toate rândurile). */
const PLACEHOLDERS = new Set(["farainfo", "fara info", "fara informatii", "necunoscut", "necunoscuti", "unknown", "n a", "na", "nedefinit", "anonim"]);

/** Numele de persoane fără valorile de umplutură; undefined dacă nu rămâne nimic. */
export function personText(v: unknown): string | undefined {
  const parts = (text(v) ?? "").split("|").map((p) => p.trim()).filter((p) => p && fold(p) && !PLACEHOLDERS.has(fold(p)));
  return parts.length ? [...new Set(parts)].join(" | ") : undefined;
}

/**
 * Emisiunea, fără repetiții. UCMR-ADA scrie același nume de mai multe ori, plus o variantă „X (Y)” care doar le combină:
 * „Protevelion 2026 | Revelion 2025 | Protevelion 2026 (revelion 2025)” → „Protevelion 2026 | Revelion 2025”.
 */
export function cleanProgram(v: unknown): string | undefined {
  let raw = text(v) ?? "";
  // Celula e înaltă și în PDF se mai prind capete din rândurile vecine (8 din 3.431 pe lista 2026-160):
  // „Toamna 2016) Protevelion…” la început, „…(la Maruta 2026) Atletico Textila” sau „… (concert Irina” la final.
  const firstOpen = raw.indexOf("(");
  const firstClose = raw.indexOf(")");
  if (firstClose >= 0 && (firstOpen < 0 || firstClose < firstOpen)) raw = raw.slice(firstClose + 1);
  raw = raw.replace(/\)\s+[^()]*$/, ")");
  if (raw.lastIndexOf("(") > raw.lastIndexOf(")")) raw = raw.slice(0, raw.lastIndexOf("|") < 0 ? 0 : raw.lastIndexOf("|"));

  const parts = raw.split("|").map((p) => p.trim()).filter(Boolean);
  const seen = new Set(parts.map(fold));
  // părțile simple, fără varianta combinată „X (Y)” (altfel orice parte ar părea finalul ei)
  const plain = parts.filter((p) => !/\([^()]*\)$/.test(p)).map(fold);
  const out: string[] = [];
  const kept = new Set<string>();
  for (const p of parts) {
    const f = fold(p);
    const m = p.match(/^(.*?)\s*\(([^()]*)\)$/);
    if (m && seen.has(fold(m[1])) && seen.has(fold(m[2]))) continue;
    if (kept.has(f)) continue;
    // un fragment care e doar finalul altei părți („Descantatele” lângă „Concert Irina Rimes Descantatele”)
    if (plain.some((o) => o !== f && o.endsWith(` ${f}`))) continue;
    kept.add(f);
    out.push(p);
  }
  return out.length ? out.join(" | ") : undefined;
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
    const minutes = toNumber(get("minutes"));
    const seconds = toNumber(get("seconds"));
    const durationSec =
      minutes != null || seconds != null ? (minutes ?? 0) * 60 + (seconds ?? 0) : toSeconds(get("duration"));
    const plays = toNumber(get("plays"));
    // fără coloană de ore: ore = difuzări × durată (o difuzare fără număr = 1)
    const hours = toNumber(get("hours")) ?? (durationSec ? ((plays ?? 1) * durationSec) / 3600 : undefined);
    const authors = [personText(get("author")), personText(get("lyricist"))].filter(Boolean);
    out.push({
      ref: text(get("ref")),
      title,
      artist: personText(get("artist")),
      author: authors.length ? [...new Set(authors)].join(" | ") : undefined,
      isrc: text(get("isrc")),
      broadcaster: text(get("broadcaster")),
      program: cleanProgram(get("program")),
      plays,
      hours,
      durationSec,
      amount: toNumber(get("amount")),
      row: i + 1,
    });
  }
  return out;
}
