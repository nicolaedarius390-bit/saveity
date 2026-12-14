import { AsyncLocalStorage } from "node:async_hooks";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { one, run } from "./db.js";
import type { Claim, Match, PriorClaim, SourceDocument, Track, UnidentifiedRow } from "./types.js";

const here = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.resolve(here, "../../data");
/** `STATE_FILE` din mediu îl folosește `npm run warm`, ca să pregătească demo-ul fără să atingă starea de lucru. */
const STATE_FILE = process.env.STATE_FILE ? path.resolve(process.env.STATE_FILE) : path.join(DATA_DIR, "state.json");
/** Starea pregătită pentru demo (F11): o scanare bună, cu potriviri și cereri; o încarcă `POST /api/reset?demo=1`. */
export const DEMO_STATE_FILE = path.join(DATA_DIR, "demo-state.json");

export function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), "utf8")) as T;
}

export function writeJson(file: string, value: unknown): void {
  const p = path.join(DATA_DIR, file);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(value, null, 2));
}

export interface State {
  catalog: Track[];
  sources: SourceDocument[];
  rows: UnidentifiedRow[];
  matches: Match[];
  claims: Claim[];
  /** cereri depuse deja (PDF încărcat); doar piesele recunoscute, fără textul PDF-ului */
  priorClaims: PriorClaim[];
}

let state: State | null = null;

// Fiecare organizație (label) are datele ei, în SQLite (tabelul org_state). Cererea web rulează în contextul
// organizației contului logat (`withOrg`); fără context (scripturile npm: reset, warm), starea e data/state.json.
const orgContext = new AsyncLocalStorage<string>();
const orgStates = new Map<string, State>();
/** câte stări de organizații stau în memorie; celelalte se recitesc din baza de date la nevoie */
const MAX_CACHED = 40;

/** Organizația cererii curente (undefined în scripturi). */
export function currentOrg(): string | undefined {
  return orgContext.getStore();
}

/** Rulează `fn` pe datele organizației `id` (sau, fără id, pe starea din data/state.json). */
export function withOrg<T>(id: string | undefined, fn: () => T): T {
  return id ? orgContext.run(id, fn) : fn();
}

function remember(id: string, s: State): State {
  orgStates.delete(id);
  if (orgStates.size >= MAX_CACHED) orgStates.delete(orgStates.keys().next().value!);
  orgStates.set(id, s);
  return s;
}

function writeOrgState(id: string, s: State): void {
  run(
    `INSERT INTO org_state (org_id, data, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(org_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
    id,
    JSON.stringify(s),
    new Date().toISOString(),
  );
}

/** O organizație nouă pornește fără catalog și fără liste: labelul își importă catalogul. */
export function emptyState(): State {
  return { catalog: [], sources: [], rows: [], matches: [], claims: [], priorClaims: [] };
}

function orgState(id: string): State {
  const cached = orgStates.get(id);
  if (cached) return cached;
  const row = one<{ data: string }>("SELECT data FROM org_state WHERE org_id = ?", id);
  if (row) {
    const saved = JSON.parse(row.data) as State;
    saved.priorClaims ??= [];
    return remember(id, saved);
  }
  return remember(id, emptyState());
}

/** Scoate organizația din memorie (după ștergere). */
export function forgetOrg(id: string): void {
  orgStates.delete(id);
}

export function initialState(): State {
  return {
    catalog: readJson<Track[]>("catalog.json"),
    sources: [],
    rows: [],
    matches: [],
    claims: [],
    priorClaims: [],
  };
}

export function getState(): State {
  const id = orgContext.getStore();
  return id ? orgState(id) : sharedState();
}

function sharedState(): State {
  if (!state) {
    state = fs.existsSync(STATE_FILE) ? (JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) as State) : initialState();
    state.priorClaims ??= [];
  }
  return state;
}

export function saveState(): void {
  const id = orgContext.getStore();
  if (id) {
    const s = orgStates.get(id);
    if (s) writeOrgState(id, s);
    return;
  }
  if (state) fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

function loadDemoState(): State {
  const s = JSON.parse(fs.readFileSync(DEMO_STATE_FILE, "utf8")) as State;
  s.priorClaims ??= [];
  return s;
}

/**
 * Starea de pornire. Pentru o organizație: șterge listele, potrivirile și cererile, dar păstrează catalogul.
 * Cu `demo`, starea pregătită de `npm run warm` (dacă există), cu catalogul ei.
 */
export function resetState(opts: { demo?: boolean } = {}): State {
  if (opts.demo && !fs.existsSync(DEMO_STATE_FILE)) throw new Error("nu există data/demo-state.json; rulează întâi `npm run warm`");
  const id = orgContext.getStore();
  if (id) {
    const s = opts.demo ? loadDemoState() : { ...emptyState(), catalog: orgState(id).catalog };
    remember(id, s);
    writeOrgState(id, s);
    return s;
  }
  state = opts.demo ? loadDemoState() : initialState();
  saveState();
  return state;
}

// ——— setările organizației (ipoteze, profiluri): JSON pe cheie, în org_settings ———

export function orgSetting<T>(key: string): T | undefined {
  const id = orgContext.getStore();
  if (!id) return undefined;
  const row = one<{ value: string }>("SELECT value FROM org_settings WHERE org_id = ? AND key = ?", id, key);
  return row ? (JSON.parse(row.value) as T) : undefined;
}

/** Salvează setarea pentru organizația curentă; întoarce false în afara unei organizații (scripturi). */
export function setOrgSetting(key: string, value: unknown): boolean {
  const id = orgContext.getStore();
  if (!id) return false;
  run(
    `INSERT INTO org_settings (org_id, key, value) VALUES (?, ?, ?)
     ON CONFLICT(org_id, key) DO UPDATE SET value = excluded.value`,
    id,
    key,
    JSON.stringify(value),
  );
  return true;
}
