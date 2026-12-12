import fs from "node:fs";
import path from "node:path";
import { importCatalogCsv, mergeCatalog } from "./catalog.js";
import { DATA_DIR, readJson, writeJson } from "./store.js";
import type { Track } from "./types.js";

// npm run catalog:import -- [fișier.csv] [--replace]
// Implicit: data/catalog.csv, unit cu data/catalog.json. Apoi `npm run reset` (sau Resetează în UI) și Scanează.

const args = process.argv.slice(2);
const replace = args.includes("--replace");
const file = path.resolve(process.env.INIT_CWD ?? process.cwd(), args.find((a) => !a.startsWith("--")) ?? path.join(DATA_DIR, "catalog.csv"));
const { tracks, errors } = importCatalogCsv(fs.readFileSync(file, "utf8"));
for (const e of errors) console.error(`linia ${e.line}: ${e.message}`);
if (tracks.length === 0) {
  console.error("Niciun rând valid; catalogul nu s-a schimbat.");
  process.exit(1);
}
const catalog = replace ? tracks : mergeCatalog(readJson<Track[]>("catalog.json"), tracks);
writeJson("catalog.json", catalog);
console.log(`${tracks.length} piese importate din ${path.basename(file)}${errors.length ? `, ${errors.length} rânduri cu erori` : ""}. Catalog: ${catalog.length} piese.`);
console.log("Pasul următor: npm run reset, apoi Scanează.");
