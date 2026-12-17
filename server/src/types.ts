// Contractul de date comun pentru server și web. Web-ul importă tipurile de aici.

export type RightType = "performer" | "producer" | "author" | "mechanical";
export type HolderRole = "label" | "performer" | "author";

export interface Writer {
  name: string;
  ipi?: string;
  share: number; // procent 0-100
}

export interface Track {
  id: string;
  isrc: string;
  title: string;
  artists: string[]; // artiști principali
  featured: string[]; // artiști invitați (feat.)
  version?: string; // "Remix", "A Cappella", "Live"...
  durationSec?: number;
  album?: string;
  label?: string;
  releaseYear?: number;
  iswc?: string;
  writers?: Writer[];
  producerShare: number; // cota labelului pe master, procent 0-100
  source?: string; // de unde vine: "spotify", "csv", numele fișierului...
  simulated?: boolean;
}

export type SourceFormat = "html" | "xlsx" | "csv" | "pdf";

export interface SourceSeed {
  id: string;
  ogc: string; // CREDIDAM, UPFR, GVL, Gramex...
  country: string; // cod ISO: RO, DE, FI...
  rightType: RightType;
  startUrls: string[];
  keywords: string[];
  enabled: boolean;
  /** Regex pentru linkurile de descărcare fără extensie (ex. „download\.php\?cod=”); formatul se află din conținut. */
  documentLinkPattern?: string;
  /** Câte liste noi descarcă o scanare, cele mai recente întâi (un site poate avea sute). */
  maxDocuments?: number;
  note?: string;
}

export interface SourceDocument {
  id: string;
  seedId: string;
  url: string;
  format: SourceFormat;
  ogc: string;
  country: string;
  rightType: RightType;
  title?: string;
  period?: string;
  publishedAt?: string; // ISO; de aici se calculează termenul
  hash: string;
  fetchedAt: string;
  isUnidentifiedList: boolean;
  aiReason?: string;
  /** Fișierul listei, relativ la data/ (ex. „lists/ucmr-ada_2026-160.pdf”); din el păianjenul redă pagina. */
  file?: string;
  simulated?: boolean;
}

export interface RowLocation {
  url: string;
  page?: number;
  row?: number;
}

export interface UnidentifiedRow {
  id: string;
  sourceId: string;
  ogc: string;
  country: string;
  rightType: RightType;
  ref?: string; // ID-ul rândului în lista OGC
  rawTitle: string;
  rawArtist?: string;
  rawAuthor?: string; // autori / textieri, în listele de opere (UCMR-ADA)
  isrc?: string;
  broadcaster?: string;
  program?: string; // emisiunea, dacă lista o are (UCMR-ADA: „Emisiune”)
  plays?: number;
  hours?: number;
  durationSec?: number;
  amount?: number;
  currency?: string;
  period?: string;
  publishedAt?: string;
  location: RowLocation;
  simulated?: boolean;
}

export interface NormalizedText {
  title: string;
  artists: string[];
  featured: string[];
  version?: string;
}

export type MatchLayer = "isrc" | "fuzzy" | "llm";
export type MatchStatus = "auto" | "pending" | "confirmed" | "rejected";

export interface Match {
  id: string;
  rowId: string;
  trackId: string;
  score: number; // 0-1
  layer: MatchLayer;
  reasons: string[];
  status: MatchStatus;
  normalized: NormalizedText;
}

export interface Estimate {
  low: number;
  high: number;
  currency: string;
  basis: "list_amount" | "assumption";
  assumption?: string;
}

export interface DeadlineRule {
  country: string;
  ogc: string;
  rightType: RightType;
  years: number | null; // null = dreptul nu se pierde
  note: string;
}

export interface Deadline {
  date: string | null;
  daysLeft: number | null;
  rule: string;
}

export interface Claim {
  id: string;
  matchIds: string[];
  trackId: string;
  ogc: string;
  country: string;
  rightType: RightType;
  holder: string;
  holderRole: HolderRole;
  share: number;
  estimate: Estimate;
  deadline: Deadline;
  status: "draft" | "approved" | "exported";
  coverLetter?: string; // generat cu AI
  createdAt: string;
}

/** Profilul unui titular (sursa „cont” din data/templates/campuri.json): câmp → valoare, ex. „titular.adresa”. Fără date sensibile. */
export type HolderProfile = Record<string, string | boolean>;

export interface ClaimDocField {
  camp: string;
  descriere: string;
  format?: string;
  obligatoriu: boolean;
  value?: string | boolean;
}

/** Documentele unei cereri făcute din template-uri: câmpurile de profil și ce lipsește încă. */
export interface ClaimDocs {
  /** gol = OGC fără template (PDF-ul generic) */
  templates: string[];
  fields: ClaimDocField[];
  /** descrierile câmpurilor obligatorii încă goale (inclusiv cele de completat de mână) */
  missing: string[];
}

/** O piesă găsită într-o cerere depusă deja. */
export interface PriorClaimHit {
  trackId: string;
  by: "isrc" | "titlu";
  /** ce s-a potrivit, scris din datele catalogului (nu textul PDF-ului, care poate avea date personale) */
  evidence: string;
  page: number;
}

/** O cerere depusă deja de label sau artist, încărcată ca PDF. Piesele din ea nu mai intră în cereri noi la același OGC. */
export interface PriorClaim {
  id: string;
  fileName: string;
  hash: string;
  ogc: string;
  /** undefined = cererea labelului (vederea Label); altfel artistul (vederea Artist) */
  artist?: string;
  hits: PriorClaimHit[];
  uploadedAt: string;
}

export interface ScanEvent {
  at: string;
  kind: "crawl" | "found" | "extract" | "match" | "done" | "error" | "info";
  message: string;
}

export interface ScanStatus {
  running: boolean;
  startedAt?: string;
  finishedAt?: string;
  events: ScanEvent[];
  /** Câte liste și rânduri are aplicația acum; crește în timpul scanării (Panou îl arată live). */
  progress?: { sources: number; rows: number };
  /**
   * Cât din lucrare s-a terminat (0–100), estimat pe etape: listele locale, crawl-ul, listele publice, potrivirea.
   * Nu scade niciodată; 100 abia la final. Lipsă = nu se știe (Panoul arată doar bara care alunecă).
   */
  percent?: number;
  /** Listele citite de această scanare, în ordine; păianjenul de pe Panou le redă una după alta (F13). */
  sourceIds?: string[];
  /** Scanarea „demo principal”: rezultatele vin din data/demo-state.json, iar păianjenul le redă în ritm rapid. */
  demo?: boolean;
  /** Lucrarea așteaptă în coadă un worker (`running` e tot true: Panoul continuă să întrebe). */
  queued?: boolean;
}

// Păianjenul de pe Panou (F13): reluarea citirii unei liste, din datele reale ale scanării

/** Chenarul unui rând pe pagina PDF, în coordonatele PDF (originea jos-stânga): [x0, y0, x1, y1]. */
export type RowBox = [number, number, number, number];

export interface ReplayRow {
  id: string;
  /** pagina PDF (de la 1) sau, la XLSX/CSV/HTML, pagina de tabel desenat (câte `Replay.rowsPerPage` rânduri) */
  page: number;
  box?: RowBox;
  ref?: string;
  title: string;
  artist?: string;
  author?: string;
  isrc?: string;
  broadcaster?: string;
  amount?: number;
}

export interface ReplayMatch {
  id: string;
  rowId: string;
  status: MatchStatus;
  score: number;
  layer: MatchLayer;
  /** primele motive ale potrivirii („ISRC identic”, „titlu identic”...) */
  reasons: string[];
  track: { id: string; title: string; artists: string[]; isrc: string };
  estimate: { low: number; high: number; currency: string };
}

export interface Replay {
  source: { id: string; ogc: string; country: string; title?: string; format: SourceFormat; url: string; simulated?: boolean };
  /** true = pagina PDF reală se poate randa din `GET /api/sources/:id/file`; altfel tabel desenat */
  pdf: boolean;
  rowCount: number;
  pageCount: number;
  /** la tabelul desenat: câte rânduri are o pagină */
  rowsPerPage: number;
  /** paginile pe care se oprește păianjenul: prima și cele cu potriviri */
  pages: number[];
  /** rândurile potrivite (PDF) sau toate rândurile paginilor din `pages` (tabel desenat) */
  rows: ReplayRow[];
  matches: ReplayMatch[];
}

// Rânduri îmbogățite pe care le trimite API-ul către web

export interface MatchView extends Match {
  row: UnidentifiedRow;
  track: Track;
  estimate: Estimate;
  deadline: Deadline;
  /** id-ul cererii vechi care acoperă deja piesa la acest OGC, în vederea cerută */
  priorClaimId?: string;
}

export interface Summary {
  view: "label" | "artist";
  artist?: string;
  foundLow: number;
  foundHigh: number;
  currency: string;
  matches: number;
  /** potriviri acoperite de cereri depuse deja; nu intră în sume și nici în celelalte numere */
  alreadyClaimed: number;
  pending: number;
  expiringSoon: number; // sub 30 de zile
  byCountry: { country: string; ogc: string; low: number; high: number; matches: number }[];
  featAlerts: number; // piese unde artistul e invitat și partea lui nu e revendicată
  sources: number;
  rows: number;
}

// ——— Conturi (server/src/auth/) ———

/**
 * Rolul în organizație: `owner` (proprietarul: tot, plus ștergerea organizației și transferul),
 * `admin` (și membrii, invitațiile), `member` (lucrează pe date), `artist` (vede doar piesele lui, în vederea Artist).
 */
export type Role = "owner" | "admin" | "member" | "artist";

export interface AccountUser {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  createdAt: string;
}

export interface OrgMembership {
  orgId: string;
  orgName: string;
  role: Role;
  /** pentru rolul `artist`: numele de artist din catalog, singurul pe care îl vede */
  artistName?: string;
}

/** GET /api/auth/me */
export interface Me {
  user: AccountUser;
  /** organizația activă (lipsă = contul nu e în nicio organizație) */
  org?: OrgMembership;
  orgs: OrgMembership[];
  /** instanța rulează în modul demo (DEMO_MODE=1): Panoul arată uneltele de demo */
  demo: boolean;
}

export interface OrgMember {
  userId: string;
  name: string;
  email: string;
  role: Role;
  artistName?: string;
  joinedAt: string;
}

export interface OrgInvite {
  id: string;
  email: string;
  role: Exclude<Role, "owner">;
  artistName?: string;
  invitedBy?: string;
  createdAt: string;
  expiresAt: string;
}

export interface OrgDetails {
  id: string;
  name: string;
  createdAt: string;
  members: OrgMember[];
  invites: OrgInvite[];
}

/** O sesiune deschisă (un browser logat). */
export interface SessionInfo {
  id: string;
  current: boolean;
  createdAt: string;
  lastSeenAt: string;
  userAgent?: string;
  ip?: string;
}

/** Ce vede cine deschide linkul unei invitații. */
export interface InviteInfo {
  orgName: string;
  email: string;
  role: Exclude<Role, "owner">;
  artistName?: string;
  invitedBy?: string;
  /** există deja un cont cu acest email (trebuie doar să se logheze) */
  hasAccount: boolean;
}

export interface AuditEntry {
  at: string;
  action: string;
  user?: string;
  detail?: string;
}
