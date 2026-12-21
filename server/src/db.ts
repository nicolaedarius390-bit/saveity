import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

// Baza de date: SQLite prin modulul inclus în Node (node:sqlite), fără dependențe native.
// Fișierul e data/app.db (ignorat de git); `DB_FILE` îl schimbă (testele folosesc ":memory:").

const here = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_FILE = path.resolve(here, "../../data/app.db");

let conn: DatabaseSync | undefined;

/** Migrațiile, în ordine. `PRAGMA user_version` ține câte au rulat. Nu modifica una veche: adaugă alta. */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    email_verified_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE organizations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE memberships (
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member', 'artist')),
    artist_name TEXT,
    created_at TEXT NOT NULL,
    PRIMARY KEY (org_id, user_id)
  );
  CREATE INDEX memberships_user ON memberships(user_id);

  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    org_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    user_agent TEXT,
    ip TEXT
  );
  CREATE INDEX sessions_user ON sessions(user_id);

  CREATE TABLE tokens (
    token_hash TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('verify_email', 'reset_password', 'change_email')),
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_at TEXT
  );
  CREATE INDEX tokens_user ON tokens(user_id, kind);

  CREATE TABLE invites (
    id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    email TEXT NOT NULL COLLATE NOCASE,
    role TEXT NOT NULL CHECK (role IN ('admin', 'member', 'artist')),
    artist_name TEXT,
    token_hash TEXT NOT NULL UNIQUE,
    invited_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    accepted_at TEXT
  );
  CREATE INDEX invites_org ON invites(org_id);

  -- setările unei organizații (ipotezele de calcul, profilurile titularilor), ca JSON pe cheie
  CREATE TABLE org_settings (
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (org_id, key)
  );

  -- datele de lucru ale organizației (catalog, liste, rânduri, potriviri, cereri), deocamdată ca un document JSON
  CREATE TABLE org_state (
    org_id TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    org_id TEXT REFERENCES organizations(id) ON DELETE CASCADE,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    detail TEXT,
    ip TEXT,
    at TEXT NOT NULL
  );
  CREATE INDEX audit_org ON audit_log(org_id, at);
  `,
  `
  -- coada de lucrări: scanări, liste încărcate, crawl-ul zilnic; le rulează procesul worker (server/src/worker.ts)
  CREATE TABLE jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK (kind IN ('scan', 'upload', 'crawl')),
    org_id TEXT REFERENCES organizations(id) ON DELETE CASCADE,
    payload TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
    dedupe_key TEXT UNIQUE,
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 2,
    run_at TEXT NOT NULL,
    locked_by TEXT,
    locked_until TEXT,
    progress TEXT,
    error TEXT,
    created_at TEXT NOT NULL,
    started_at TEXT,
    finished_at TEXT
  );
  CREATE INDEX jobs_queue ON jobs(status, run_at);
  CREATE INDEX jobs_org ON jobs(org_id, id);

  -- listele publice găsite de crawl, descărcate o singură dată pentru toate organizațiile
  CREATE TABLE public_lists (
    hash TEXT PRIMARY KEY,
    url TEXT NOT NULL,
    seed_id TEXT NOT NULL,
    ogc TEXT NOT NULL,
    country TEXT NOT NULL,
    right_type TEXT NOT NULL,
    format TEXT NOT NULL,
    title TEXT,
    period TEXT,
    published_at TEXT,
    ai_reason TEXT,
    file TEXT NOT NULL,
    fetched_at TEXT NOT NULL
  );
  CREATE INDEX public_lists_url ON public_lists(url);

  -- crește la fiecare salvare: web-ul și worker-ul văd când celălalt a schimbat datele
  ALTER TABLE org_state ADD COLUMN version INTEGER NOT NULL DEFAULT 0;
  `,
  `
  -- rândurile listelor, câte un document JSON pe listă (o listă nu se mai schimbă după ce a fost citită):
  -- org_state rămâne mic (catalog, liste, potriviri, cereri), iar o salvare nu mai rescrie un milion de rânduri
  CREATE TABLE org_rows (
    org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    source_id TEXT NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (org_id, source_id)
  );
  `,
];

function migrate(d: DatabaseSync) {
  const { user_version: done } = d.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let i = done; i < MIGRATIONS.length; i++) {
    d.exec("BEGIN");
    try {
      d.exec(MIGRATIONS[i]);
      d.exec(`PRAGMA user_version = ${i + 1}`);
      d.exec("COMMIT");
    } catch (e) {
      d.exec("ROLLBACK");
      throw e;
    }
  }
}

/** Conexiunea (deschisă la primul apel). */
export function db(): DatabaseSync {
  if (conn) return conn;
  const file = process.env.DB_FILE || DEFAULT_FILE; // gol în .env = fișierul implicit
  if (file !== ":memory:") fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  conn = new DatabaseSync(file);
  // journal_size_limit: după fiecare checkpoint jurnalul WAL se taie la 64 MB, nu rămâne la cât a crescut odată
  conn.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_size_limit = 67108864;");
  migrate(conn);
  if (file !== ":memory:") enableIncrementalVacuum(conn);
  return conn;
}

/**
 * Spațiul eliberat (de ex. rândurile listelor după „Resetează”) rămâne în fișier dacă nu-l dăm înapoi.
 * Cu auto_vacuum = INCREMENTAL, `compactDb` îl dă înapoi discului din oră în oră. Trecerea unei baze vechi pe acest mod
 * cere un VACUUM, o singură dată; el copiază doar datele vii (repede), iar dacă baza e ocupată se reîncearcă la pornirea următoare.
 */
function enableIncrementalVacuum(d: DatabaseSync) {
  const { auto_vacuum } = d.prepare("PRAGMA auto_vacuum").get() as { auto_vacuum: number };
  if (auto_vacuum === 2) return;
  try {
    d.exec("PRAGMA auto_vacuum = INCREMENTAL; VACUUM;");
    d.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } catch (e) {
    console.warn(`[db] compactarea bazei a fost amânată: ${(e as Error).message}`);
  }
}

/** Dă înapoi discului paginile libere și taie jurnalul WAL. Rulează din oră în oră, din server. */
export function compactDb() {
  if (!conn) return;
  try {
    conn.exec("PRAGMA incremental_vacuum; PRAGMA wal_checkpoint(TRUNCATE);");
  } catch {
    // ocupată (o scanare scrie): data viitoare
  }
}

/** Rulează `fn` într-o tranzacție: totul sau nimic. */
export function tx<T>(fn: () => T): T {
  const d = db();
  if (d.isTransaction) return fn();
  d.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    d.exec("COMMIT");
    return out;
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}

type Param = string | number | null | bigint | Uint8Array;

export function one<T>(sql: string, ...params: (Param | undefined)[]): T | undefined {
  return db().prepare(sql).get(...params.map((p) => p ?? null)) as T | undefined;
}

export function all<T>(sql: string, ...params: (Param | undefined)[]): T[] {
  return db().prepare(sql).all(...params.map((p) => p ?? null)) as T[];
}

export function run(sql: string, ...params: (Param | undefined)[]): number {
  return Number(db().prepare(sql).run(...params.map((p) => p ?? null)).changes);
}

/** Închide conexiunea (testele, oprirea serverului). */
export function closeDb() {
  conn?.close();
  conn = undefined;
}
