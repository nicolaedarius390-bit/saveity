import { AsyncLocalStorage } from "node:async_hooks";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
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

// Sesiuni pentru juriu (prin tunel): fiecare vizitator are copia lui de stare, salvată în data/sessions/<id>.json
// (ignorat de git), deci rezistă la repornirea serverului. Fără sesiune (localhost), totul merge ca înainte, pe data/state.json.
const session = new AsyncLocalStorage<string>();
const sessions = new Map<string, State>();
/** câte copii stau în memorie; celelalte se recitesc de pe disc la nevoie */
const MAX_SESSIONS = 40;
const SESSION_DIR = path.join(DATA_DIR, "sessions");
const sessionFile = (id: string) => path.join(SESSION_DIR, `${id}.json`);

/** Sesiunea cererii curente (undefined pe localhost). */
export function currentSession(): string | undefined {
  return session.getStore();
}

function remember(id: string, s: State): State {
  sessions.delete(id);
  if (sessions.size >= MAX_SESSIONS) sessions.delete(sessions.keys().next().value!);
  sessions.set(id, s);
  return s;
}

function writeSession(id: string, s: State): void {
  fs.mkdirSync(SESSION_DIR, { recursive: true });
  fs.writeFileSync(sessionFile(id), JSON.stringify(s));
}

/** Rulează `fn` în sesiunea `id` (sau, fără id, pe starea comună). */
export function withSession<T>(id: string | undefined, fn: () => T): T {
  return id ? session.run(id, fn) : fn();
}

function sessionState(id: string): State {
  const s = sessions.get(id);
  if (s) return s;
  // de pe disc (după o repornire sau dacă a ieșit din memorie); altfel, copia stării comune de acum
  const file = sessionFile(id);
  if (fs.existsSync(file)) {
    try {
      const saved = JSON.parse(fs.readFileSync(file, "utf8")) as State;
      saved.priorClaims ??= [];
      return remember(id, saved);
    } catch {
      /* fișier stricat: pornește din nou de la starea comună */
    }
  }
  return remember(id, structuredClone(sharedState()));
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
  const id = session.getStore();
  return id ? sessionState(id) : sharedState();
}

function sharedState(): State {
  if (!state) {
    state = fs.existsSync(STATE_FILE) ? (JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) as State) : initialState();
    state.priorClaims ??= [];
  }
  return state;
}

export function saveState(): void {
  const id = session.getStore();
  if (id) {
    const s = sessions.get(id);
    if (s) writeSession(id, s);
    return;
  }
  if (state) fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

/** Starea de pornire; cu `demo`, starea pregătită de `npm run warm` (dacă există). */
export function resetState(opts: { demo?: boolean } = {}): State {
  if (opts.demo && !fs.existsSync(DEMO_STATE_FILE)) throw new Error("nu există data/demo-state.json; rulează întâi `npm run warm`");
  const id = session.getStore();
  if (id) {
    const s = opts.demo ? (JSON.parse(fs.readFileSync(DEMO_STATE_FILE, "utf8")) as State) : initialState();
    s.priorClaims ??= [];
    remember(id, s);
    writeSession(id, s);
    return s;
  }
  state = opts.demo ? (JSON.parse(fs.readFileSync(DEMO_STATE_FILE, "utf8")) as State) : initialState();
  state.priorClaims ??= [];
  saveState();
  return state;
}
