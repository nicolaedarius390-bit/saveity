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
