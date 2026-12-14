import type {
  AccountUser,
  AuditEntry,
  Claim,
  ClaimDocs,
  Deadline,
  HolderProfile,
  InviteInfo,
  MatchView,
  Me,
  OrgDetails,
  OrgInvite,
  OrgMember,
  OrgMembership,
  PriorClaim,
  Replay,
  ReplayMatch,
  ReplayRow,
  Role,
  ScanStatus,
  SessionInfo,
  SourceSeed,
  Summary,
  Track,
} from "../../server/src/types";

export type {
  AccountUser,
  AuditEntry,
  Claim,
  ClaimDocs,
  Deadline,
  HolderProfile,
  InviteInfo,
  MatchView,
  Me,
  OrgDetails,
  OrgInvite,
  OrgMember,
  OrgMembership,
  PriorClaim,
  Replay,
  ReplayMatch,
  ReplayRow,
  Role,
  ScanStatus,
  SessionInfo,
  SourceSeed,
  Summary,
  Track,
};

/** O eroare de la server, cu mesajul lui (în română) și codul (no_session, forbidden...). */
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

/** Sesiunea a expirat sau contul a ieșit: aplicația trimite la logare. */
export const UNAUTHORIZED_EVENT = "rr:unauthorized";

async function check(res: Response): Promise<Response> {
  if (res.ok) return res;
  const text = await res.text();
  let json: { error?: string; code?: string; errors?: unknown } = {};
  try {
    json = JSON.parse(text);
  } catch {
    /* text simplu */
  }
  if (res.status === 401 && !res.url.includes("/api/auth/")) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  throw Object.assign(new ApiError(json.error ?? (text || `eroare ${res.status}`), res.status, json.code), json.errors ? { errors: json.errors } : {});
}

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
  const res = await check(
    await fetch(`/api${path}`, {
      ...init,
      headers: { "content-type": "application/json", ...init?.headers },
    }),
  );
  return (await res.json()) as T;
}

const send = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });

/** Conturi: logare, înregistrare, contul meu, organizația. */
export const accounts = {
  me: () => req<Me>("/auth/me"),
  login: (email: string, password: string) => req<Me>("/auth/login", send("POST", { email, password })),
  signup: (b: { name: string; email: string; password: string; orgName: string }) => req<Me>("/auth/signup", send("POST", b)),
  logout: () => req("/auth/logout", send("POST")),
  verifyEmail: (token: string, change: boolean) => req("/auth/verify-email", send("POST", { token, change })),
  resendVerification: () => req<{ sent: boolean }>("/auth/resend-verification", send("POST")),
  forgotPassword: (email: string) => req("/auth/forgot-password", send("POST", { email })),
  resetPassword: (token: string, password: string) => req("/auth/reset-password", send("POST", { token, password })),
  invite: (token: string) => req<InviteInfo>(`/auth/invites/${encodeURIComponent(token)}`),
  acceptInvite: (b: { token: string; name?: string; password?: string }) => req<Me>("/auth/invites/accept", send("POST", b)),

  updateProfile: (name: string) => req<AccountUser>("/account", send("PATCH", { name })),
  changePassword: (currentPassword: string, newPassword: string) => req("/account/password", send("POST", { currentPassword, newPassword })),
  changeEmail: (email: string, password: string) => req("/account/email", send("POST", { email, password })),
  sessions: () => req<SessionInfo[]>("/account/sessions"),
  revokeSession: (id: string) => req(`/account/sessions/${encodeURIComponent(id)}`, send("DELETE")),
  revokeOtherSessions: () => req<{ closed: number }>("/account/sessions/revoke-others", send("POST")),
  exportUrl: "/api/account/export",
  deleteAccount: (password: string) => req("/account", send("DELETE", { password })),

  createOrg: (name: string) => req<Me>("/orgs", send("POST", { name })),
  switchOrg: (orgId: string) => req<Me>("/orgs/switch", send("POST", { orgId })),
  org: () => req<OrgDetails>("/org"),
  renameOrg: (name: string) => req<OrgDetails>("/org", send("PATCH", { name })),
  deleteOrg: (password: string, confirmName: string) => req("/org", send("DELETE", { password, confirmName })),
  inviteMember: (email: string, role: OrgInvite["role"], artistName?: string) => req<OrgInvite>("/org/invites", send("POST", { email, role, artistName })),
  resendInvite: (id: string) => req<OrgInvite>(`/org/invites/${encodeURIComponent(id)}/resend`, send("POST")),
  revokeInvite: (id: string) => req(`/org/invites/${encodeURIComponent(id)}`, send("DELETE")),
  changeMember: (userId: string, role: OrgInvite["role"], artistName?: string) =>
    req<OrgDetails>(`/org/members/${encodeURIComponent(userId)}`, send("PATCH", { role, artistName })),
  removeMember: (userId: string) => req(`/org/members/${encodeURIComponent(userId)}`, send("DELETE")),
  leaveOrg: () => req("/org/members/me", send("DELETE")),
  transfer: (userId: string, password: string) => req<OrgDetails>("/org/transfer", send("POST", { userId, password })),
  audit: () => req<AuditEntry[]>("/org/audit"),
};

export const ROLE_LABEL: Record<Role, string> = { owner: "Proprietar", admin: "Administrator", member: "Membru", artist: "Artist" };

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
    const res = await check(await fetch("/api/lists/upload", { method: "POST", body }));
    return (await res.json()) as { started?: boolean };
  },
  priorClaims: (artist?: string) => req<PriorClaim[]>(`/prior-claims${q(artist)}`),
  deletePriorClaim: (id: string) => req(`/prior-claims/${id}`, { method: "DELETE" }),
  uploadPriorClaim: async (file: File, ogc?: string, artist?: string) => {
    const body = new FormData();
    body.append("file", file);
    if (ogc) body.append("ogc", ogc);
    if (artist) body.append("artist", artist);
    const res = await check(await fetch("/api/prior-claims", { method: "POST", body }));
    return (await res.json()) as PriorClaim & { duplicate?: boolean };
  },
  catalogCsvUrl: "/api/catalog.csv",
  importCatalog: async (file: File, replace: boolean) => {
    const body = new FormData();
    body.append("file", file);
    const res = await check(await fetch(`/api/catalog/import${replace ? "?mode=replace" : ""}`, { method: "POST", body }));
    return (await res.json()) as CatalogImport;
  },
};

export const fmtMoney = (low: number, high: number, cur: string) => {
  const f = (x: number) => Math.round(x).toLocaleString("ro-RO");
  return Math.round(low) === Math.round(high) ? `${f(low)} ${cur}` : `${f(low)}–${f(high)} ${cur}`;
};
