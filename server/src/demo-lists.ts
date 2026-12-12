import fs from "node:fs";
import path from "node:path";
import { sniffFormat } from "./crawler.js";
import { extract } from "./extract/index.js";
import { matchRows } from "./match.js";
import { DATA_DIR, readJson, writeJson } from "./store.js";
import type { Track, UnidentifiedRow } from "./types.js";

// npm run lists:demo
// Marchează în data/lists/index.json cu `demo: true` listele care au măcar o potrivire cu catalogul (fără AI).
// Doar acestea intră în scanarea „mini demo” (bifa de pe Panou, `npm run warm -- --mini`).
// Rulează din nou după ce schimbi catalogul sau adaugi liste.

interface Entry { file: string; ogc: string; country: string; rightType: UnidentifiedRow["rightType"]; demo?: boolean }

const catalog = readJson<Track[]>("catalog.json");
const index = readJson<Entry[]>("lists/index.json");
for (const l of index) {
  const file = path.join(DATA_DIR, "lists", l.file);
  if (!fs.existsSync(file)) {
    console.log(`${l.file}: lipsește din data/lists, nu intră`);
    delete l.demo;
    continue;
  }
  const buf = fs.readFileSync(file);
  const ex = await extract(sniffFormat(buf), buf, `${l.ogc} ${l.country}`);
  const rows: UnidentifiedRow[] = ex.rows.map((r, i) => ({
    id: `r${i}`, sourceId: l.file, ogc: l.ogc, country: l.country, rightType: l.rightType,
    rawTitle: r.title, rawArtist: r.artist, rawAuthor: r.author, isrc: r.isrc, location: { url: l.file, page: r.page, row: r.row },
  }));
  const n = matchRows(rows, catalog).matches.filter((m) => m.status !== "rejected").length;
  if (n > 0) l.demo = true;
  else delete l.demo;
  console.log(`${n > 0 ? "DA " : "nu "} ${l.file}: ${rows.length} rânduri, ${n} potriviri`);
}
writeJson("lists/index.json", index);
console.log(`Mini demo: ${index.filter((l) => l.demo).length} din ${index.length} liste.`);
