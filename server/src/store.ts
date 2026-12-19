import { AsyncLocalStorage } from "node:async_hooks";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { all, one, run, tx } from "./db.js";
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
  /**
   * Amprenta catalogului cu care s-au potrivit ultima dată rândurile (`catalogKey` în pipeline). Cât e aceeași,
   * scanarea potrivește doar rândurile listelor noi; dacă s-a schimbat catalogul, le verifică din nou pe toate.
   */
  matchedCatalog?: string;
}

let state: State | null = null;

// Fiecare organizație (label) are datele ei, în SQLite (tabelul org_state). Cererea web rulează în contextul
// organizației contului logat (`withOrg`); fără context (scripturile npm: reset, warm), starea e data/state.json.
const orgContext = new AsyncLocalStorage<string>();
const orgStates = new Map<string, State>();
/** versiunea din baza de date pe care se bazează copia din memorie (org_state.version) */
const versions = new Map<string, number>();

/**
 * Cine scrie din acest proces. Web-ul și worker-ul salvează amândoi datele aceleiași organizații; dacă celălalt a
 * salvat între timp, salvarea îmbină (vezi `mergeStates`) în loc să suprascrie.
 */
let writer: "web" | "worker" = "web";
export function setStateWriter(w: "web" | "worker") {
  writer = w;
}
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

function remember(id: string, s: State, version?: number): State {
  if (version !== undefined) versions.set(id, version);
  orgStates.delete(id);
  if (orgStates.size >= MAX_CACHED) {
    const old = orgStates.keys().next().value!;
    orgStates.delete(old);
    rowCache.delete(old);
  }
  orgStates.set(id, s);
  return s;
}

// ——— rândurile listelor: în org_rows, câte unul pe listă; în memorie, `state.rows` le are pe toate, ca înainte ———

/**
 * Rândurile citite deja din org_rows, pe listă. O listă nu se mai schimbă după citire, așa că după o salvare a
 * celuilalt proces se citesc din baza de date doar rândurile listelor noi, nu tot milionul.
 */
const rowCache = new Map<string, Map<string, UnidentifiedRow[]>>();

/** Rândurile listelor `sources`, în ordinea listelor: din memorie, din `known` (copia de acum) sau din org_rows. */
function rowsFor(id: string, sources: SourceDocument[], known: UnidentifiedRow[] = []): UnidentifiedRow[] {
  let cache = rowCache.get(id);
  if (!cache) rowCache.set(id, (cache = new Map()));
  const missing = sources.map((s) => s.id).filter((sid) => !cache.has(sid));
  if (missing.length > 0 && known.length > 0) {
    const want = new Set(missing);
    const grouped = new Map<string, UnidentifiedRow[]>();
    for (const r of known) {
      if (!want.has(r.sourceId)) continue;
      let g = grouped.get(r.sourceId);
      if (!g) grouped.set(r.sourceId, (g = []));
      g.push(r);
    }
    for (const [sid, g] of grouped) cache.set(sid, g);
  }
  const stillMissing = sources.map((s) => s.id).filter((sid) => !cache.has(sid));
  if (stillMissing.length > 0) {
    const marks = stillMissing.map(() => "?").join(",");
    for (const r of all<{ source_id: string; data: string }>(`SELECT source_id, data FROM org_rows WHERE org_id = ? AND source_id IN (${marks})`, id, ...stillMissing)) {
      cache.set(r.source_id, JSON.parse(r.data) as UnidentifiedRow[]);
    }
  }
  const out: UnidentifiedRow[] = [];
  for (const s of sources) for (const r of cache.get(s.id) ?? []) out.push(r);
  return out;
}

/**
 * Scrie starea și întoarce noua versiune. Documentul din org_state e fără rânduri; rândurile unei liste noi se scriu
 * o singură dată în org_rows, iar ale listelor care nu mai sunt (după „Resetează”) se șterg.
 */
function writeOrgState(id: string, s: State): number {
  return tx(() => {
    const stored = new Set(all<{ source_id: string }>("SELECT source_id FROM org_rows WHERE org_id = ?", id).map((r) => r.source_id));
    const current = new Set(s.sources.map((x) => x.id));
    for (const sid of stored) {
      if (current.has(sid)) continue;
      run("DELETE FROM org_rows WHERE org_id = ? AND source_id = ?", id, sid);
      rowCache.get(id)?.delete(sid);
    }
    const fresh = new Set([...current].filter((sid) => !stored.has(sid)));
    if (fresh.size > 0) {
      const grouped = new Map<string, UnidentifiedRow[]>([...fresh].map((sid) => [sid, []]));
      for (const r of s.rows) grouped.get(r.sourceId)?.push(r);
      for (const [sid, rows] of grouped) run("INSERT OR REPLACE INTO org_rows (org_id, source_id, data) VALUES (?, ?, ?)", id, sid, JSON.stringify(rows));
    }
    const row = one<{ version: number }>(
      `INSERT INTO org_state (org_id, data, updated_at, version) VALUES (?, ?, ?, 1)
       ON CONFLICT(org_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, version = org_state.version + 1
       RETURNING version`,
      id,
      JSON.stringify({ ...s, rows: [] }),
      new Date().toISOString(),
    )!;
    versions.set(id, row.version);
    return row.version;
  });
}

/**
 * Îmbinarea când web-ul și worker-ul au salvat amândoi. Worker-ul deține listele și rândurile (le adaugă scanarea);
 * web-ul deține catalogul, cererile, cererile vechi și deciziile omului pe potriviri. Potrivirile: ale celui care
 * salvează acum, plus cele noi ale celuilalt; deciziile web-ului câștigă. Potrivirile spre piese scoase din catalog dispar.
 */
export function mergeStates(db: State, mine: State, who: "web" | "worker"): State {
  const web = who === "web" ? mine : db;
  const worker = who === "web" ? db : mine;
  const ids = new Set(web.matches.map((m) => m.id));
  const tracks = new Set(web.catalog.map((t) => t.id));
  return {
    ...web,
    sources: worker.sources,
    rows: worker.rows,
    matchedCatalog: worker.matchedCatalog,
    matches: [...web.matches, ...worker.matches.filter((m) => !ids.has(m.id))].filter((m) => tracks.has(m.trackId)),
  };
}

/** La începutul unei cereri web: dacă worker-ul a salvat între timp, copia din memorie se aruncă și se recitește. */
export function syncOrgState(id: string): void {
  if (!orgStates.has(id)) return;
  const row = one<{ version: number }>("SELECT version FROM org_state WHERE org_id = ?", id);
  if (row && row.version !== versions.get(id)) orgStates.delete(id);
}

/** O organizație nouă pornește fără catalog și fără liste: labelul își importă catalogul. */
export function emptyState(): State {
  return { catalog: [], sources: [], rows: [], matches: [], claims: [], priorClaims: [] };
}

function orgState(id: string): State {
  const cached = orgStates.get(id);
  if (cached) return cached;
  const row = one<{ data: string; version: number }>("SELECT data, version FROM org_state WHERE org_id = ?", id);
  if (row) {
    const saved = JSON.parse(row.data) as State;
    saved.priorClaims ??= [];
    // un document vechi are rândurile în el: le mută o dată în org_rows (versiunea rămâne aceeași, conținutul e același)
    if (saved.rows?.length) {
      const legacy = saved.rows;
      tx(() => {
        const grouped = new Map<string, UnidentifiedRow[]>();
        for (const r of legacy) {
          let g = grouped.get(r.sourceId);
          if (!g) grouped.set(r.sourceId, (g = []));
          g.push(r);
        }
        for (const [sid, rows] of grouped) run("INSERT OR REPLACE INTO org_rows (org_id, source_id, data) VALUES (?, ?, ?)", id, sid, JSON.stringify(rows));
        run("UPDATE org_state SET data = ? WHERE org_id = ? AND version = ?", JSON.stringify({ ...saved, rows: [] }), id, row.version);
      });
    }
    saved.rows = rowsFor(id, saved.sources, saved.rows ?? []);
    return remember(id, saved, row.version);
  }
  return remember(id, emptyState(), 0);
}

/** Scoate organizația din memorie (după ștergere). */
export function forgetOrg(id: string): void {
  orgStates.delete(id);
  versions.delete(id);
  rowCache.delete(id);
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

/**
 * Rândul după id, printr-un index (listele reale au peste un milion de rânduri: `rows.find` pe fiecare potrivire
 * lua ~14 s pentru câteva sute de potriviri). Indexul se reface singur când lista de rânduri se schimbă.
 */
const rowIndexes = new WeakMap<UnidentifiedRow[], { length: number; map: Map<string, UnidentifiedRow> }>();
export function rowById(s: Pick<State, "rows">, id: string): UnidentifiedRow | undefined {
  let ix = rowIndexes.get(s.rows);
  // se reface doar când lista a crescut. Nu compara cu `map.size`: id-urile dublate (aceeași listă citită de două ori)
  // îl țin mai mic decât lista, iar indexul s-ar reface la fiecare apel (pagina Panou stătea blocată minute întregi).
  if (!ix || ix.length !== s.rows.length) {
    const map = new Map<string, UnidentifiedRow>();
    for (const r of s.rows) if (!map.has(r.id)) map.set(r.id, r); // primul, ca rows.find
    ix = { length: s.rows.length, map };
    rowIndexes.set(s.rows, ix);
  }
  return ix.map.get(id);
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
    if (!s) return;
    tx(() => {
      // doar versiunea întâi: documentul (sute de MB la listele mari) se citește numai dacă trebuie îmbinat
      const cur = one<{ version: number }>("SELECT version FROM org_state WHERE org_id = ?", id);
      if (cur && cur.version !== (versions.get(id) ?? 0)) {
        // celălalt proces a salvat între timp: îmbinăm, nu suprascriem
        const data = one<{ data: string }>("SELECT data FROM org_state WHERE org_id = ?", id)!.data;
        const merged = mergeStates(JSON.parse(data) as State, s, writer);
        merged.priorClaims ??= [];
        // documentul din baza de date e fără rânduri: rândurile listelor îmbinate vin din memorie sau din org_rows
        merged.rows = rowsFor(id, merged.sources, s.rows);
        remember(id, merged);
        writeOrgState(id, merged);
      } else writeOrgState(id, s);
    });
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
