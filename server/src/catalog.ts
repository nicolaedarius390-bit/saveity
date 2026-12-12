import crypto from "node:crypto";
import Papa from "papaparse";
import { z } from "zod";
import { fold } from "./normalize.js";
import type { Track, Writer } from "./types.js";

// Catalogul labelului din CSV: varianta sigură când Spotify nu merge și singura care aduce autorii.
//
// Coloane (antetul contează, ordinea nu):
//   isrc, title, version, artists, featured, writers, iswc, label, producerShare, album, releaseYear, durationSec, simulated, source
// Listele din celulă se separă cu „;”: artists="Irina Rimes;The Motans". Autorii pot avea cotă: writers="Irina Rimes:50;Denis Roabeș:50".
// Fără cote, autorii primesc părți egale.

export const CATALOG_COLUMNS = [
  "isrc", "title", "version", "artists", "featured", "writers", "iswc", "label",
  "producerShare", "album", "releaseYear", "durationSec", "simulated", "source",
] as const;

const list = (s?: string) => (s ?? "").split(";").map((x) => x.trim()).filter(Boolean);
const optNum = (s?: string) => {
  const t = (s ?? "").trim().replace(",", ".");
  if (!t) return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : Number.NaN;
};

export function normalizeIsrc(s?: string): string {
  return (s ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

function parseWriters(s?: string): Writer[] | undefined {
  const items = list(s).map((w) => {
    const m = w.match(/^(.*?)\s*:\s*([\d.,]+)\s*%?$/);
    return m ? { name: m[1].trim(), share: Number(m[2].replace(",", ".")) } : { name: w, share: Number.NaN };
  });
  if (items.length === 0) return undefined;
  const missing = items.filter((w) => Number.isNaN(w.share));
  if (missing.length === items.length) return items.map((w) => ({ name: w.name, share: Math.round((100 / items.length) * 100) / 100 }));
  if (missing.length > 0) throw new Error(`cote lipsă pentru unii autori: ${missing.map((w) => w.name).join(", ")}`);
  return items;
}

const RowSchema = z.object({
  isrc: z.string().refine((x) => x === "" || /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(x), "ISRC invalid (format: CC-XXX-YY-NNNNN)"),
  title: z.string().min(1, "lipsește titlul"),
  artists: z.array(z.string()).min(1, "lipsește artistul"),
  producerShare: z.number().min(0).max(100),
  releaseYear: z.number().int().min(1900).max(2100).optional(),
  durationSec: z.number().positive().optional(),
});

export interface ImportResult {
  tracks: Track[];
  errors: { line: number; message: string }[];
}

/** Citește CSV-ul. Rândurile greșite nu opresc importul: apar în `errors`, cu numărul liniei. */
export function importCatalogCsv(text: string): ImportResult {
  const parsed = Papa.parse<Record<string, string>>(text.replace(/^﻿/, "").trim(), {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  });
  const tracks: Track[] = [];
  const errors: ImportResult["errors"] = [];
  const seen = new Set<string>();
  parsed.data.forEach((r, i) => {
    const line = i + 2; // antetul e linia 1
    try {
      const isrc = normalizeIsrc(r.isrc);
      const artists = list(r.artists);
      const producerShare = optNum(r.producerShare) ?? 100;
      const releaseYear = optNum(r.releaseYear);
      const durationSec = optNum(r.durationSec);
      const check = RowSchema.safeParse({ isrc, title: (r.title ?? "").trim(), artists, producerShare, releaseYear, durationSec });
      if (!check.success) throw new Error(check.error.issues.map((x) => x.message).join("; "));
      const title = r.title.trim();
      // Fără ISRC, id-ul vine din titlu + artiști + versiune, ca reimportul să nu dubleze piesa.
      const id = isrc
        ? `t_${isrc}`
        : `t_${crypto.createHash("sha1").update(fold(`${title}|${artists.join(",")}|${r.version ?? ""}`)).digest("hex").slice(0, 12)}`;
      if (seen.has(id)) throw new Error(`piesă dublată (${isrc || title})`);
      seen.add(id);
      tracks.push({
        id,
        isrc,
        title,
        version: r.version?.trim() || undefined,
        artists,
        featured: list(r.featured),
        writers: parseWriters(r.writers),
        iswc: r.iswc?.trim() || undefined,
        label: r.label?.trim() || undefined,
        producerShare,
        album: r.album?.trim() || undefined,
        releaseYear,
        durationSec,
        source: r.source?.trim() || "csv",
        simulated: /^(1|true|da|yes)$/i.test(r.simulated ?? "") || undefined,
      });
    } catch (e) {
      errors.push({ line, message: (e as Error).message });
    }
  });
  return { tracks, errors };
}

/** Catalogul înapoi în CSV (același format), ca echipa să-l completeze în Excel. */
export function exportCatalogCsv(tracks: Track[]): string {
  return Papa.unparse({
    fields: [...CATALOG_COLUMNS],
    data: tracks.map((t) => [
      t.isrc, t.title, t.version ?? "", t.artists.join(";"), t.featured.join(";"),
      (t.writers ?? []).map((w) => `${w.name}:${w.share}`).join(";"), t.iswc ?? "", t.label ?? "",
      t.producerShare, t.album ?? "", t.releaseYear ?? "", t.durationSec ?? "", t.simulated ? "1" : "", t.source ?? "",
    ]),
  });
}

/** Unește două cataloage: piesele noi le înlocuiesc pe cele cu același id. */
export function mergeCatalog(current: Track[], incoming: Track[]): Track[] {
  const byId = new Map(current.map((t) => [t.id, t]));
  for (const t of incoming) byId.set(t.id, t);
  return [...byId.values()];
}
