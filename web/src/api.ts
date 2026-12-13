import type { Claim, ClaimDocs, Deadline, HolderProfile, MatchView, PriorClaim, Replay, ReplayMatch, ReplayRow, ScanStatus, SourceSeed, Summary, Track } from "../../server/src/types";

export type { Claim, ClaimDocs, Deadline, HolderProfile, MatchView, PriorClaim, Replay, ReplayMatch, ReplayRow, ScanStatus, SourceSeed, Summary, Track };

/** Datele unei liste OGC încărcate din UI (F3). */
export interface ListUploadMeta {
  ogc: string;
  country: string;
  rightType: SourceSeed["rightType"];
  url?: string;
  publishedAt?: string;
}

export interface Assumptions {
  currency: string;
  perHour: Record<string, number>;
  perPlay: Record<string, number>;
  /** TV/cablu, separat de radio (F7.C); lipsă = tariful de radio. */
  perHourTv?: Record<string, number>;
  perPlayTv?: Record<string, number>;
  spread: [number, number];
  defaultPerformerShare: number;
}

export interface CatalogImport {
  imported: number;
  total: number;
  errors: { line: number; message: string }[];
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

const q = (artist?: string, extra: Record<string, string> = {}) => {
  const p = new URLSearchParams(extra);
  if (artist) p.set("artist", artist);
  const s = p.toString();
  return s ? `?${s}` : "";
};

export const api = {
  summary: (artist?: string) => req<Summary>(`/summary${q(artist)}`),
  matches: (artist?: string, status?: string) => req<MatchView[]>(`/matches${q(artist, status ? { status } : {})}`),
  deadlines: (artist?: string) => req<MatchView[]>(`/deadlines${q(artist)}`),
  confirm: (id: string) => req(`/matches/${encodeURIComponent(id)}/confirm`, { method: "POST" }),
  reject: (id: string) => req(`/matches/${encodeURIComponent(id)}/reject`, { method: "POST" }),
  bulk: (ids: string[], action: "confirm" | "reject") =>
    req<{ changed: number }>("/matches/bulk", { method: "POST", body: JSON.stringify({ ids, action }) }),
  claims: () => req<Claim[]>("/claims"),
  createClaims: (matchIds: string[], artist?: string) =>
    req<Claim[]>("/claims", { method: "POST", body: JSON.stringify({ matchIds, artist }) }),
  approveClaim: (id: string) => req(`/claims/${id}/approve`, { method: "POST" }),
  pdfUrl: (id: string) => `/api/claims/${id}/pdf`,
  csvUrl: (id: string) => `/api/claims/${id}/csv`,
  /** previzualizarea HTML a unui document din template */
  htmlUrl: (id: string, template: string) => `/api/claims/${id}/html?t=${encodeURIComponent(template)}`,
  claimDocs: (id: string) => req<ClaimDocs>(`/claims/${id}/docs`),
  saveProfile: (holder: string, values: HolderProfile) => req<HolderProfile>("/profile", { method: "PUT", body: JSON.stringify({ holder, values }) }),
  scan: (crawl: boolean, mini = false, demo = false) => req("/scan", { method: "POST", body: JSON.stringify({ crawl, mini, demo }) }),
  scanStatus: () => req<ScanStatus>("/scan"),
  /** F13: datele păianjenului pentru o listă și fișierul PDF de sub el */
  replay: (sourceId: string) => req<Replay>(`/sources/${encodeURIComponent(sourceId)}/replay`),
  sourceFileUrl: (sourceId: string) => `/api/sources/${encodeURIComponent(sourceId)}/file`,
  catalog: () => req<Track[]>("/catalog"),
  artists: () => req<string[]>("/artists"),
  assumptions: () => req<Assumptions>("/assumptions"),
  saveAssumptions: (a: Assumptions) => req<Assumptions>("/assumptions", { method: "PUT", body: JSON.stringify(a) }),
  reset: () => req("/reset", { method: "POST" }),
  /** Starea pregătită de `npm run warm` (F11). */
  resetDemo: () => req<{ ok: boolean; rows: number; matches: number; claims: number }>("/reset?demo=1", { method: "POST" }),
  ogcs: () => req<string[]>("/ogcs"),
  seeds: () => req<{ seeds: SourceSeed[] }>("/sources").then((x) => x.seeds),
  uploadList: async (file: File, meta: ListUploadMeta) => {
    const body = new FormData();
    body.append("file", file);
    for (const [k, v] of Object.entries(meta)) if (v) body.append(k, v);
    const res = await fetch("/api/lists/upload", { method: "POST", body });
    const json = (await res.json()) as { started?: boolean; error?: string };
    if (!res.ok) throw new Error(json.error ?? `${res.status}`);
    return json;
  },
  priorClaims: (artist?: string) => req<PriorClaim[]>(`/prior-claims${q(artist)}`),
  deletePriorClaim: (id: string) => req(`/prior-claims/${id}`, { method: "DELETE" }),
  uploadPriorClaim: async (file: File, ogc?: string, artist?: string) => {
    const body = new FormData();
    body.append("file", file);
    if (ogc) body.append("ogc", ogc);
    if (artist) body.append("artist", artist);
    const res = await fetch("/api/prior-claims", { method: "POST", body });
    const json = (await res.json()) as PriorClaim & { error?: string; duplicate?: boolean };
    if (!res.ok) throw new Error(json.error ?? `${res.status}`);
    return json;
  },
  catalogCsvUrl: "/api/catalog.csv",
  importCatalog: async (file: File, replace: boolean) => {
    const body = new FormData();
    body.append("file", file);
    const res = await fetch(`/api/catalog/import${replace ? "?mode=replace" : ""}`, { method: "POST", body });
    const json = (await res.json()) as CatalogImport & { error?: string };
    if (!res.ok) throw Object.assign(new Error(json.error ?? `${res.status}`), { errors: json.errors ?? [] });
    return json;
  },
};

export const fmtMoney = (low: number, high: number, cur: string) => {
  const f = (x: number) => Math.round(x).toLocaleString("ro-RO");
  return Math.round(low) === Math.round(high) ? `${f(low)} ${cur}` : `${f(low)}–${f(high)} ${cur}`;
};
