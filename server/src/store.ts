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
  if (!state) {
    state = fs.existsSync(STATE_FILE) ? (JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) as State) : initialState();
    state.priorClaims ??= [];
  }
  return state;
}

export function saveState(): void {
  if (state) fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

/** Starea de pornire; cu `demo`, starea pregătită de `npm run warm` (dacă există). */
export function resetState(opts: { demo?: boolean } = {}): State {
  if (opts.demo && !fs.existsSync(DEMO_STATE_FILE)) throw new Error("nu există data/demo-state.json; rulează întâi `npm run warm`");
  state = opts.demo ? (JSON.parse(fs.readFileSync(DEMO_STATE_FILE, "utf8")) as State) : initialState();
  state.priorClaims ??= [];
  saveState();
  return state;
}
