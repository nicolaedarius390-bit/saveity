import { all, one, run, tx } from "./db.js";
import type { ScanStatus } from "./types.js";

// Coada de lucrări, în SQLite. Web-ul doar pune lucrări în coadă; procesul worker (worker.ts) le ia una câte una,
// cu un „împrumut” (lease) pe care îl reînnoiește cât lucrează. Un worker oprit brusc lasă împrumutul să expire,
// iar lucrarea revine în coadă (de cel mult `max_attempts` ori).

export type JobKind = "scan" | "upload" | "crawl";
export type JobStatus = "queued" | "running" | "done" | "failed";

export interface ScanPayload {
  crawl?: boolean;
  mini?: boolean;
  demo?: boolean;
  /** „public”: doar listele publice găsite de crawl (scanarea zilnică), fără listele locale din data/lists */
  source?: "all" | "public";
}

export interface UploadPayload {
  /** fișierul încărcat, relativ la data/ (data/uploads/<org>/incoming/...) */
  file: string;
  originalName: string;
  meta: { ogc: string; country: string; rightType: "performer" | "producer" | "author" | "mechanical"; url?: string; publishedAt?: string; period?: string };
}

export interface Job {
  id: number;
  kind: JobKind;
  orgId?: string;
  payload: Record<string, unknown>;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  progress?: ScanStatus;
  error?: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
}

interface JobRow {
  id: number;
  kind: JobKind;
  org_id: string | null;
  payload: string;
  status: JobStatus;
  attempts: number;
  max_attempts: number;
  progress: string | null;
  error: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

const toJob = (r: JobRow): Job => ({
  id: r.id,
  kind: r.kind,
  orgId: r.org_id ?? undefined,
  payload: JSON.parse(r.payload),
  status: r.status,
  attempts: r.attempts,
  maxAttempts: r.max_attempts,
  progress: r.progress ? (JSON.parse(r.progress) as ScanStatus) : undefined,
  error: r.error ?? undefined,
  createdAt: r.created_at,
  startedAt: r.started_at ?? undefined,
  finishedAt: r.finished_at ?? undefined,
});

/** Cât ține împrumutul unei lucrări; worker-ul îl reînnoiește la fiecare 30 s. */
export const LEASE_MS = 5 * 60_000;
const iso = (ms = 0) => new Date(Date.now() + ms).toISOString();

/**
 * Pune o lucrare în coadă. Cu `dedupeKey`, a doua lucrare cu aceeași cheie nu se mai adaugă (crawl-ul zilnic:
 * o singură dată pe zi, oricâte procese ar încerca). Întoarce id-ul sau undefined dacă exista deja.
 */
export function enqueue(
  kind: JobKind,
  orgId: string | undefined,
  payload: object,
  opts: { dedupeKey?: string; runAt?: string; maxAttempts?: number } = {},
): number | undefined {
  const row = one<{ id: number }>(
    `INSERT INTO jobs (kind, org_id, payload, dedupe_key, max_attempts, run_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(dedupe_key) DO NOTHING RETURNING id`,
    kind,
    orgId,
    JSON.stringify(payload),
    opts.dedupeKey,
    opts.maxAttempts ?? 2,
    opts.runAt ?? iso(),
    iso(),
  );
  return row?.id;
}

/**
 * Ia următoarea lucrare de rulat. O organizație are cel mult o lucrare care rulează: scanările ei nu se calcă
 * pe picioare, dar organizațiile diferite merg în paralel pe mai mulți workeri.
 */
export function claimNext(workerId: string): Job | undefined {
  return tx(() => {
    const r = one<JobRow>(
      `SELECT * FROM jobs j WHERE j.status = 'queued' AND j.run_at <= ?
         AND (j.org_id IS NULL OR NOT EXISTS (SELECT 1 FROM jobs r WHERE r.status = 'running' AND r.org_id = j.org_id))
       ORDER BY j.run_at, j.id LIMIT 1`,
      iso(),
    );
    if (!r) return undefined;
    run(
      `UPDATE jobs SET status = 'running', locked_by = ?, locked_until = ?, attempts = attempts + 1,
         started_at = ?, error = NULL WHERE id = ?`,
      workerId,
      iso(LEASE_MS),
      iso(),
      r.id,
    );
    return toJob({ ...r, status: "running", attempts: r.attempts + 1 });
  });
}

/** Reînnoiește împrumutul și salvează progresul (jurnalul scanării, pentru Panou). */
export function heartbeat(id: number, workerId: string, progress?: ScanStatus): boolean {
  return (
    run(
      "UPDATE jobs SET locked_until = ?, progress = COALESCE(?, progress) WHERE id = ? AND status = 'running' AND locked_by = ?",
      iso(LEASE_MS),
      progress ? JSON.stringify(progress) : null,
      id,
      workerId,
    ) > 0
  );
}

export function finish(id: number, workerId: string, result: { error?: string; progress?: ScanStatus }) {
  run(
    `UPDATE jobs SET status = ?, error = ?, progress = COALESCE(?, progress), finished_at = ?, locked_by = NULL, locked_until = NULL
     WHERE id = ? AND locked_by = ?`,
    result.error ? "failed" : "done",
    result.error,
    result.progress ? JSON.stringify(result.progress) : null,
    iso(),
    id,
    workerId,
  );
}

/** Pune înapoi în coadă (worker oprit cu SIGTERM): nu consumă o încercare. */
export function release(id: number, workerId: string) {
  run(
    "UPDATE jobs SET status = 'queued', attempts = MAX(attempts - 1, 0), locked_by = NULL, locked_until = NULL WHERE id = ? AND locked_by = ?",
    id,
    workerId,
  );
}

/**
 * Lucrările al căror worker a dispărut (împrumut expirat): înapoi în coadă, peste un minut, sau „failed”
 * după ultima încercare (o listă care oprește worker-ul de fiecare dată nu-l oprește la infinit).
 */
export function recoverStale(): number {
  const now = iso();
  const failed = run(
    `UPDATE jobs SET status = 'failed', finished_at = ?, locked_by = NULL, locked_until = NULL,
       error = 'worker-ul s-a oprit în timpul lucrării, de prea multe ori'
     WHERE status = 'running' AND locked_until < ? AND attempts >= max_attempts`,
    now,
    now,
  );
  const requeued = run(
    `UPDATE jobs SET status = 'queued', run_at = ?, locked_by = NULL, locked_until = NULL
     WHERE status = 'running' AND locked_until < ?`,
    iso(60_000),
    now,
  );
  return failed + requeued;
}

/** Lucrarea în coadă sau în curs a organizației (cel mult una o lasă web-ul să pună). */
export function activeJob(orgId: string): Job | undefined {
  const r = one<JobRow>("SELECT * FROM jobs WHERE org_id = ? AND status IN ('queued', 'running') ORDER BY id LIMIT 1", orgId);
  return r && toJob(r);
}

/** Ultima scanare sau încărcare a organizației (pentru jurnalul de pe Panou). */
export function latestJob(orgId: string): Job | undefined {
  const r = one<JobRow>("SELECT * FROM jobs WHERE org_id = ? AND kind IN ('scan', 'upload') ORDER BY id DESC LIMIT 1", orgId);
  return r && toJob(r);
}

export function getJob(id: number): Job | undefined {
  const r = one<JobRow>("SELECT * FROM jobs WHERE id = ?", id);
  return r && toJob(r);
}

/** Câte lucrări sunt înaintea acesteia în coadă (pentru „în coadă, al 3-lea”). */
export function queuePosition(id: number): number {
  return one<{ n: number }>("SELECT COUNT(*) AS n FROM jobs WHERE status = 'queued' AND id < ?", id)!.n;
}

/** Ce vede Panoul pe GET /scan: progresul lucrării, cu „în coadă” cât nu a pornit. */
export function scanStatusOf(job: Job | undefined): ScanStatus {
  if (!job) return { running: false, events: [] };
  const p: ScanStatus = job.progress ?? { running: false, events: [] };
  const events = [...(p.events ?? [])];
  if (job.status === "queued") {
    const ahead = queuePosition(job.id);
    events.push({
      at: job.createdAt,
      kind: "info",
      message: ahead > 0 ? `în coadă: pornește după ${ahead} ${ahead === 1 ? "lucrare" : "lucrări"}` : "în coadă: pornește imediat ce e liber un worker",
    });
  }
  if (job.status === "failed" && job.error && !events.some((e) => e.kind === "error")) {
    events.push({ at: job.finishedAt ?? job.createdAt, kind: "error", message: job.error });
  }
  return { ...p, events, running: job.status === "queued" || job.status === "running", queued: job.status === "queued" };
}

/** Curățenie: lucrările terminate de peste 30 de zile. */
export function purgeOldJobs(): number {
  return run("DELETE FROM jobs WHERE status IN ('done', 'failed') AND finished_at < ?", iso(-30 * 24 * 3600_000));
}

/** Pentru teste și diagnoză. */
export function listJobs(): Job[] {
  return all<JobRow>("SELECT * FROM jobs ORDER BY id").map(toJob);
}
