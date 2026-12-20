import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { all, one } from "./db.js";
import { claimNext, enqueue, finish, heartbeat, purgeOldJobs, recoverStale, release, type Job, type ScanPayload, type UploadPayload } from "./jobs.js";
import { refreshPublicLists, resetScanStatus, runScan, runUpload, scanStatusFor, setScanLogListener } from "./pipeline.js";
import { DATA_DIR, forgetOrg, setStateWriter, withOrg } from "./store.js";
import type { ScanStatus } from "./types.js";

// Procesul worker: rulează lucrările din coadă (scanări, liste încărcate, crawl-ul zilnic), separat de serverul web,
// ca o listă PDF de zeci de MB să nu oprească răspunsurile pentru toată lumea.
//   npm run worker            (pornit și de `npm run dev`)
// Mai mulți workeri (mai multe procese `npm run worker`) iau lucrări în paralel, câte una pe organizație.
//
// Crawl-ul zilnic: o dată pe zi, după ora CRAWL_HOUR (implicit 4, ora serverului), caută listele noi pe site-urile
// OGC, le descarcă o singură dată pentru toți și pune în coadă câte o scanare pentru fiecare organizație cu catalog.
// CRAWL_DAILY=0 îl oprește.

const WORKER_ID = `${os.hostname()}:${process.pid}`;
const POLL_MS = Number(process.env.WORKER_POLL_MS ?? 1500);
const PROGRESS_MS = 1000;
const CRAWL_DAILY = process.env.CRAWL_DAILY !== "0";
const CRAWL_HOUR = Number(process.env.CRAWL_HOUR || 4);

const copy = (s: ScanStatus): ScanStatus => JSON.parse(JSON.stringify(s));
/** Data locală AAAA-LL-ZZ (cheia crawl-ului zilnic). */
const today = () => new Date().toLocaleDateString("sv-SE");

/** Starea unei lucrări fără organizație (crawl-ul): același format de jurnal ca o scanare. */
function globalStatus(): ScanStatus {
  return { running: true, startedAt: new Date().toISOString(), events: [] };
}

/** Rulează o lucrare. Aruncă o eroare dacă n-a reușit (lucrarea devine „failed”). `status` primește jurnalul pe parcurs. */
export async function runJob(job: Job, status: () => ScanStatus = () => scanStatusFor(job.orgId)): Promise<ScanStatus> {
  if (job.kind === "crawl") return runCrawl(job);
  if (!job.orgId) throw new Error(`lucrarea ${job.kind} nu are organizație`);
  const orgId = job.orgId;
  return withOrg(orgId, async () => {
    // datele de acum din baza de date (web-ul le-a putut schimba de la ultima lucrare)
    forgetOrg(orgId);
    resetScanStatus(orgId);
    if (job.kind === "scan") {
      const p = job.payload as ScanPayload;
      await runScan({ crawl: !!p.crawl, mini: !!p.mini, demo: !!p.demo, source: p.source });
    } else {
      const p = job.payload as unknown as UploadPayload;
      const file = path.resolve(DATA_DIR, p.file);
      if (!file.startsWith(DATA_DIR + path.sep) || !fs.existsSync(file)) throw new Error("fișierul încărcat nu mai există");
      await runUpload(fs.readFileSync(file), p.originalName, p.meta);
      fs.rmSync(file, { force: true });
    }
    const s = copy(status());
    if (!s.events.some((e) => e.kind === "done")) {
      throw Object.assign(new Error([...s.events].reverse().find((e) => e.kind === "error")?.message ?? "lucrarea nu s-a terminat"), { status: s });
    }
    return s;
  });
}

let crawlStatus: ScanStatus | undefined;

async function runCrawl(_job: Job): Promise<ScanStatus> {
  const s = (crawlStatus = globalStatus());
  const say = (kind: ScanStatus["events"][number]["kind"], message: string) => {
    s.events.push({ at: new Date().toISOString(), kind, message });
    console.log(`[crawl:${kind}] ${message}`);
  };
  const added = await refreshPublicLists(say);
  // Fiecare organizație cu catalog își citește listele noi cu catalogul ei (o scanare pe zi, oricâți workeri).
  const orgs =
    added > 0
      ? all<{ org_id: string }>("SELECT org_id FROM org_state WHERE json_array_length(data, '$.catalog') > 0").map((r) => r.org_id)
      : [];
  for (const org of orgs) enqueue("scan", org, { source: "public" } satisfies ScanPayload, { dedupeKey: `daily-scan:${org}:${today()}` });
  say("done", `crawl terminat: ${added} liste noi${orgs.length ? `, ${orgs.length} organizații puse la scanat` : ""}`);
  s.running = false;
  s.finishedAt = new Date().toISOString();
  return s;
}

/** Programul zilnic: pune crawl-ul în coadă o dată pe zi, după CRAWL_HOUR (cheia zilei îl face unic). */
export function scheduleDaily(now = new Date()): number | undefined {
  if (!CRAWL_DAILY || now.getHours() < CRAWL_HOUR) return undefined;
  return enqueue("crawl", undefined, {}, { dedupeKey: `crawl:${now.toLocaleDateString("sv-SE")}` });
}

/** Numele organizației pentru jurnal (id-ul, dacă între timp a fost ștearsă). */
function orgName(id: string): string {
  return one<{ name: string }>("SELECT name FROM organizations WHERE id = ?", id)?.name ?? id;
}

/** O linie cu rezultatul: potrivirile noi la scanare, listele noi la crawl. */
export function summary(job: Job, s: ScanStatus): string {
  const last = (kind: string) => [...s.events].reverse().find((e) => e.kind === kind)?.message;
  if (job.kind === "crawl") return last("done")?.replace(/^crawl terminat: /, "") ?? "terminat";
  const lists = s.events.filter((e) => e.kind === "extract").length;
  const matches = last("match") ?? "nicio potrivire nouă";
  return `${lists} ${lists === 1 ? "listă citită" : "liste citite"}, ${matches}`;
}

let current: Job | undefined;
let stopping = false;

/** O lucrare, cu împrumutul reînnoit și progresul salvat la fiecare secundă (Panoul îl citește din coadă). */
async function work(job: Job) {
  current = job;
  const status = () => (job.kind === "crawl" ? crawlStatus ?? globalStatus() : scanStatusFor(job.orgId));
  const beat = setInterval(() => {
    if (!heartbeat(job.id, WORKER_ID, copy(status()))) console.warn(`[worker] lucrarea ${job.id} nu mai e a mea (împrumut expirat?)`);
  }, PROGRESS_MS);
  // fiecare linie de jurnal se scrie imediat: citirea unui PDF mare ține procesul ocupat zeci de secunde,
  // timp în care intervalul de mai sus nu apucă să ruleze
  setScanLogListener((orgId) => {
    if (orgId === job.orgId) heartbeat(job.id, WORKER_ID, copy(status()));
  });
  const label = `${job.kind}#${job.id}${job.orgId ? ` (${orgName(job.orgId)})` : ""}`;
  console.log(`[worker] pornesc ${label}, încercarea ${job.attempts}/${job.maxAttempts}`);
  try {
    const progress = await runJob(job, status);
    finish(job.id, WORKER_ID, { progress });
    console.log(`[worker] gata ${label}: ${summary(job, progress)}`);
  } catch (e) {
    const err = e as Error & { status?: ScanStatus };
    finish(job.id, WORKER_ID, { error: err.message, progress: err.status ?? copy(status()) });
    console.error(`[worker] eșuat ${label}: ${err.message}`);
  } finally {
    clearInterval(beat);
    setScanLogListener(() => {});
    current = undefined;
  }
}

async function main() {
  setStateWriter("worker");
  // Oprire curată: lucrarea în curs revine în coadă (fără să piardă o încercare), apoi procesul iese.
  for (const sig of ["SIGINT", "SIGTERM"] as const) {
    process.on(sig, () => {
      stopping = true;
      if (current) {
        release(current.id, WORKER_ID);
        console.log(`[worker] oprit: lucrarea ${current.id} revine în coadă`);
      }
      process.exit(0);
    });
  }
  console.log(`[worker] ${WORKER_ID} pornit${CRAWL_DAILY ? `; crawl zilnic după ora ${CRAWL_HOUR}` : "; crawl zilnic oprit (CRAWL_DAILY=0)"}`);
  let lastHousekeeping = 0;
  while (!stopping) {
    if (Date.now() - lastHousekeeping > 60_000) {
      lastHousekeeping = Date.now();
      const recovered = recoverStale();
      if (recovered) console.log(`[worker] ${recovered} lucrări rămase de la un worker oprit: înapoi în coadă`);
      purgeOldJobs();
      if (scheduleDaily()) console.log(`[worker] crawl-ul zilnic pus în coadă (${today()})`);
    }
    const job = claimNext(WORKER_ID);
    if (job) await work(job);
    else await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
