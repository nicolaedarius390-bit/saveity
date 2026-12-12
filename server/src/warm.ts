// F11: pregătește demo-ul fără internet.
//   npm run warm            → scanare pe listele din data/lists, potrivire cu AI, cereri cu scrisori
//   npm run warm -- --crawl → plus crawl-ul live (descarcă listele noi; demo-state.json iese mult mai mare)
//   npm run warm -- --mini  → doar listele marcate `demo` în data/lists/index.json (`npm run lists:demo`); rapid
// Rezultatul: data/demo-state.json (încărcat pe scenă cu „Resetează la demo” sau POST /api/reset?demo=1)
// și răspunsurile Claude salvate în data/cache/ai/, ca serverul să meargă apoi cu AI_OFFLINE=1.
// Starea de lucru (data/state.json) nu se atinge.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(here, "../../data");
// Înainte de orice import din store: toate salvările merg în demo-state.json.
process.env.STATE_FILE = path.join(dataDir, "demo-state.json");

const crawl = process.argv.includes("--crawl");
const mini = process.argv.includes("--mini");
const cacheDir = path.join(dataDir, "cache", "ai");
const cacheCount = () => (fs.existsSync(cacheDir) ? fs.readdirSync(cacheDir).filter((f) => f.endsWith(".json")).length : 0);
const before = cacheCount();

const { resetState, getState } = await import("./store.js");
const { runScan, scan } = await import("./pipeline.js");
const { createClaims } = await import("./claims.js");

if (process.env.AI_OFFLINE === "1") console.warn("Atenție: AI_OFFLINE=1, deci nu se adaugă nimic nou în cache. Rulează fără el.");

resetState();
console.log(`Scanez${crawl ? " (cu crawl live)" : ""}${mini ? " (mini demo)" : ""}…`);
await runScan({ crawl, mini });

const s = getState();
const ready = s.matches.filter((m) => m.status === "auto" || m.status === "confirmed").map((m) => m.id);
console.log(`Generez cererile din ${ready.length} potriviri…`);
const claims = await createClaims(ready);

const skipped = scan.events.filter((e) => /sărit|AI_OFFLINE|nu găsesc/.test(e.message));
const noLetter = claims.filter((c) => !c.coverLetter).length;
const size = fs.statSync(process.env.STATE_FILE).size;

console.log("");
console.log(`Gata: data/demo-state.json (${(size / 1048576).toFixed(1)} MB)`);
console.log(`  ${s.sources.length} liste, ${s.rows.length} rânduri, ${s.matches.length} potriviri (${s.matches.filter((m) => m.status === "pending").length} de confirmat), ${claims.length} cereri`);
console.log(`  cache AI: ${cacheCount()} răspunsuri (${cacheCount() - before} noi)`);
if (skipped.length > 0 || noLetter > 0) {
  console.log(`  Atenție: ${skipped.length} pași AI săriți, ${noLetter} cereri fără scrisoare. Verifică \`claude\` (logat?) și rulează din nou.`);
}
if (size > 50 * 1048576) console.log("  Atenție: fișierul e mare pentru git; rulează fără --crawl.");
console.log("Pe scenă: AI_OFFLINE=1 în .env, `npm run dev`, apoi „Resetează la demo” pe Panou.");
