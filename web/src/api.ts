import type { Claim, Deadline, MatchView, ScanStatus, Summary } from "../../server/src/types";

export type { Claim, Deadline, MatchView, ScanStatus, Summary };

export interface Assumptions {
  currency: string;
  perHour: Record<string, number>;
  perPlay: Record<string, number>;
  spread: [number, number];
  defaultPerformerShare: number;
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
  claims: () => req<Claim[]>("/claims"),
  createClaims: (matchIds: string[], artist?: string) =>
    req<Claim[]>("/claims", { method: "POST", body: JSON.stringify({ matchIds, artist }) }),
  approveClaim: (id: string) => req(`/claims/${id}/approve`, { method: "POST" }),
  pdfUrl: (id: string) => `/api/claims/${id}/pdf`,
  scan: (crawl: boolean) => req("/scan", { method: "POST", body: JSON.stringify({ crawl }) }),
  scanStatus: () => req<ScanStatus>("/scan"),
  artists: () => req<string[]>("/artists"),
  assumptions: () => req<Assumptions>("/assumptions"),
  saveAssumptions: (a: Assumptions) => req<Assumptions>("/assumptions", { method: "PUT", body: JSON.stringify(a) }),
  reset: () => req("/reset", { method: "POST" }),
};

export const fmtMoney = (low: number, high: number, cur: string) => {
  const f = (x: number) => Math.round(x).toLocaleString("ro-RO");
  return Math.round(low) === Math.round(high) ? `${f(low)} ${cur}` : `${f(low)}–${f(high)} ${cur}`;
};
