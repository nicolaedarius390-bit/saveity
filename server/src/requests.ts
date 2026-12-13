import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { PDFDocument } from "pdf-lib";
import { render } from "./mustache.js";
import { DATA_DIR, getState } from "./store.js";
import type { Claim, ClaimDocField, ClaimDocs, HolderProfile, SourceDocument, Track, UnidentifiedRow } from "./types.js";
import { isTv } from "./value.js";

// Cererile din template-urile HTML (data/templates, descrise în campuri.json): codul completează câmpurile din
// cerere, listă, catalog și profilul titularului; Chromium fără fereastră tipărește HTML-ul în PDF, cu CSS-ul lui.
// Datele sensibile (CNP, IBAN, domiciliu, sursa „man”) nu se completează și nu se păstrează: rămân linii de completat de mână.

const TEMPLATE_DIR = path.join(DATA_DIR, "templates");
const PROFILE_FILE = path.join(DATA_DIR, "profile.json");

/** Template-urile fiecărui OGC, în ordinea în care intră în PDF. */
export const TEMPLATES_BY_OGC: Record<string, string[]> = {
  "UCMR-ADA": ["ucmr-ada-cerere-identificare.html"],
  UPFR: ["upfr-cerere-repartitie.html", "upfr-declaratie-proprie-raspundere.html"],
  CREDIDAM: ["credidam-cerere-verificare.html"],
};

interface FieldSpec {
  camp: string;
  sursa?: string;
  descriere: string;
  obligatoriu?: boolean;
  format?: string;
  date_sensibile?: boolean;
  tip?: string;
  campuri?: FieldSpec[];
}
interface TemplateSpec {
  ogc: string;
  campuri: FieldSpec[];
  liste?: Record<string, FieldSpec[]>;
}

let specCache: Record<string, TemplateSpec> | undefined;
function specs(): Record<string, TemplateSpec> {
  specCache ??= JSON.parse(fs.readFileSync(path.join(TEMPLATE_DIR, "campuri.json"), "utf8")).template_uri;
  return specCache!;
}

// ——— profilul titularului (sursa „cont”): data/profile.json, pe numele titularului ———

export function loadProfiles(): Record<string, HolderProfile> {
  return fs.existsSync(PROFILE_FILE) ? JSON.parse(fs.readFileSync(PROFILE_FILE, "utf8")) : {};
}

/** Salvează doar câmpurile „cont” cunoscute; datele sensibile nu ajung pe disc oricum ar veni cererea. */
export function saveProfile(holder: string, values: HolderProfile): HolderProfile {
  const allowed = new Map(Object.values(specs()).flatMap((t) => t.campuri.filter((f) => f.sursa === "cont" && !f.date_sensibile).map((f) => [f.camp, f])));
  const clean: HolderProfile = {};
  for (const [k, v] of Object.entries(values)) {
    const f = allowed.get(k);
    if (!f) continue;
    if (f.format === "boolean") clean[k] = v === true;
    else if (typeof v === "string" && v.trim()) clean[k] = v.trim().slice(0, 300);
  }
  const all = loadProfiles();
  all[holder] = clean;
  fs.writeFileSync(PROFILE_FILE, JSON.stringify(all, null, 2) + "\n");
  return clean;
}

// ——— formate ———

/** ZZ.LL.AAAA dintr-o dată ISO (sau o dată deja în acest format). */
export function roDate(iso?: string | null): string | undefined {
  if (!iso) return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
}
const pad = (n: number) => String(n).padStart(2, "0");
const mmss = (s?: number) => (s == null ? undefined : `${pad(Math.floor(s / 60))}:${pad(Math.round(s % 60))}`);
const hhmmss = (s?: number) => (s == null ? undefined : `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(Math.round(s % 60))}`);
const fileName = (d: SourceDocument) => {
  try {
    const base = decodeURIComponent(new URL(d.url).pathname.split("/").pop() ?? "");
    if (/\.\w{2,4}$/.test(base)) return base;
  } catch {
    /* „încărcată manual: …” nu e URL */
  }
  return d.file ? path.basename(d.file) : d.title;
};
const uniq = <T>(xs: (T | undefined)[]) => [...new Set(xs.filter((x): x is T => x != null && x !== ""))];

function setPath(obj: Record<string, unknown>, key: string, value: unknown) {
  const parts = key.split(".");
  let o = obj;
  for (const p of parts.slice(0, -1)) o = (o[p] ??= {}) as Record<string, unknown>;
  o[parts[parts.length - 1]] = value;
}

// ——— datele unei cereri ———

interface Use {
  row: UnidentifiedRow;
  track: Track;
  source?: SourceDocument;
}

function usesOf(claim: Claim): Use[] {
  const s = getState();
  return claim.matchIds.flatMap((id) => {
    const m = s.matches.find((x) => x.id === id);
    const row = m && s.rows.find((r) => r.id === m.rowId);
    const track = m && s.catalog.find((t) => t.id === m.trackId);
    if (!row || !track) return [];
    return [{ row, track, source: s.sources.find((d) => d.id === row.sourceId) }];
  });
}

const listCells = (r: UnidentifiedRow) => ({
  id_rand: r.ref ?? r.location.row,
  rand: r.location.row,
  titlu: r.rawTitle,
  autor: r.rawAuthor,
  interpret: r.rawArtist,
  artist: r.rawArtist,
  minute: r.durationSec != null ? Math.floor(r.durationSec / 60) : undefined,
  secunde: r.durationSec != null ? pad(Math.round(r.durationSec % 60)) : undefined,
  executii: r.plays,
  post: r.broadcaster,
  perioada: r.period,
  tip_utilizare: isTv(r) ? "TV" : "Radio",
  sursa: isTv(r) ? "TV" : "Radio",
});

/** Câmpurile completate de cod pentru template-urile unui OGC (fără profil). */
export function claimView(claim: Claim, now = new Date()): Record<string, unknown> {
  const uses = usesOf(claim);
  const src = uses[0]?.source;
  const tracks = [...new Map(uses.map((u) => [u.track.id, u.track])).values()];
  const v: Record<string, unknown> = {
    data_cererii: roDate(now.toISOString()),
    data_descarcare_lista: roDate(src?.fetchedAt),
    termen_revendicare: roDate(claim.deadline.date),
    simulat: uses.some((u) => u.row.simulated || u.source?.simulated),
  };
  // „Autorii” / „Labelul” sunt numele de rezervă din holderFor (catalog fără autori / label): în cerere rămân linie goală.
  setPath(v, "titular.nume", /^(Autorii|Labelul)$/.test(claim.holder) ? undefined : claim.holder);
  setPath(v, "titular.este_persoana_juridica", claim.holderRole === "label");
  setPath(v, "este_mostenitor", false);

  if (claim.ogc === "UCMR-ADA") {
    const work = (t: Track, nr: number) => ({
      nr,
      catalog: {
        titlu: t.title,
        titluri_alternative: t.version,
        durata: mmss(t.durationSec),
        interpret: [...t.artists, ...t.featured].join(", "),
        iswc: t.iswc,
        isrc: t.isrc,
      },
      contact_compozitor: { nume: t.writers?.[0]?.name },
      titulari: (t.writers ?? []).map((w) => ({ nume: w.name, cnp_sau_ipi: w.ipi, procent: w.share })),
      editori: [],
    });
    v.opere = uses.map((u, i) => ({
      ...work(u.track, i + 1),
      lista: { ...listCells(u.row), cod_fisier: /\d{4}-\d{3}/.exec(`${u.source?.title ?? ""} ${u.source?.url ?? ""}`)?.[0] },
    }));
    v.opere_unice = tracks.map((t, i) => work(t, i + 1));
    v.opere_count = tracks.length;
    v.are_contract_editorial = false;
    setPath(v, "ucmr.data_notificare", roDate(src?.publishedAt ?? uses[0]?.row.publishedAt));
    setPath(v, "ucmr.url_sursa", src?.url);
  }

  if (claim.ogc === "UPFR") {
    v.fonograme = uses.map((u, i) => ({
      nr: i + 1,
      lista: listCells(u.row),
      catalog: {
        titlu: u.track.title + (u.track.version ? ` (${u.track.version})` : ""),
        artist: [...u.track.artists, ...u.track.featured].join(", "),
        isrc: u.track.isrc,
        durata: hhmmss(u.track.durationSec),
        an_start_protectie: u.track.releaseYear,
        cota_drept: u.track.producerShare,
      },
    }));
    const copro = tracks.filter((t) => t.producerShare < 100);
    v.coproductii = copro.map((t) => ({ isrc: t.isrc, cota: 100 - t.producerShare }));
    v.are_coproductii = copro.length > 0;
    v.fonograme_count = tracks.length;
    v.fonograme_nedeclarate = false;
    v.are_jingle_spot = false;
    setPath(v, "upfr.perioada_lista", uniq([src?.period, ...uses.map((u) => u.row.period)]).join(", ") || undefined);
    setPath(v, "upfr.data_publicare_lista", roDate(src?.publishedAt));
    setPath(v, "upfr.url_sursa", src?.url);
    setPath(v, "upfr.nume_fisier", src && fileName(src));
    setPath(v, "upfr.email_depunere", "secretariat@upfr.ro");
  }

  if (claim.ogc === "CREDIDAM") {
    v.prestatii = uses.map((u, i) => ({
      nr: i + 1,
      lista: listCells(u.row),
      catalog: { titlu: u.track.title, isrc: u.track.isrc, producator: u.track.label },
    }));
    setPath(v, "artist.nume_scena", claim.holder);
    const sources = uniq(uses.map((u) => u.source));
    setPath(v, "credidam.liste_consultate", uniq(uses.map((u) => `${listCells(u.row).sursa}${u.row.period ? ` ${u.row.period}` : ""}`)).join(", "));
    setPath(v, "credidam.url_sursa", uniq(sources.map((d) => d.url)).join(", ") || undefined);
    setPath(v, "credidam.fisiere", uniq(sources.map(fileName)).join(", ") || undefined);
  }
  return v;
}

/** Vederea completă: câmpurile din cod, peste care vine profilul titularului (ce a completat el în aplicație). */
export function fullView(claim: Claim, now = new Date()): Record<string, unknown> {
  const v = claimView(claim, now);
  for (const [k, val] of Object.entries(loadProfiles()[claim.holder] ?? {})) setPath(v, k, val);
  return v;
}

function get(obj: unknown, key: string): unknown {
  return key.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), obj);
}

/** Pentru ecranul Cereri: câmpurile „cont” de completat în profil și ce lipsește încă din cele obligatorii. */
export function claimDocs(claim: Claim): ClaimDocs {
  const templates = TEMPLATES_BY_OGC[claim.ogc] ?? [];
  const view = fullView(claim);
  const profile = loadProfiles()[claim.holder] ?? {};
  const fields = new Map<string, ClaimDocField>();
  const missing = new Set<string>();
  for (const t of templates) {
    for (const f of specs()[t]?.campuri ?? []) {
      const value = get(view, f.camp) as string | boolean | number | undefined;
      if (f.sursa === "cont" && !f.date_sensibile && !fields.has(f.camp)) {
        // valoarea de pornire: profilul, altfel ce pune codul (numele titularului, persoană juridică pentru label)
        const start = profile[f.camp] ?? (typeof value === "string" || typeof value === "boolean" ? value : undefined);
        fields.set(f.camp, { camp: f.camp, descriere: f.descriere, format: f.format, obligatoriu: !!f.obligatoriu, value: start });
      }
      if (f.obligatoriu && f.format !== "boolean" && (value == null || value === "")) missing.add(f.descriere);
    }
  }
  return { templates, fields: [...fields.values()], missing: [...missing] };
}

// ——— HTML și PDF ———

const BLANK = '<span class="rr-gol"></span>';
const EXTRA_CSS = `<style>
  /* Royalty Radar: valorile completate se tipăresc simplu; doar golurile rămân marcate, de completat de mână. */
  .ph { background: none; }
  /* A4 cu margini 18 mm lasă 174 mm; body-ul de 180 mm și codurile lungi (ISRC, URL) împingeau tabelele late peste margine. */
  @media print { body { max-width: none; } }
  th, td { overflow-wrap: break-word; hyphens: auto; }
  .note { overflow-wrap: anywhere; }
  /* tabelele cu 10+ coloane (Anexa 1 UCMR-ADA, CREDIDAM, UPFR): literă mai mică, ca ISRC-ul să încapă întreg */
  table:has(th:nth-child(10)) { font-size: 7.5pt; }
  table:has(th:nth-child(10)) th, table:has(th:nth-child(10)) td { padding: 2px 3px; }
  .rr-gol { display: inline-block; min-width: 34mm; height: 1em; border-bottom: 1px dotted #333; background: #fff6c2; vertical-align: -2px; }
  td .rr-gol { min-width: 8mm; }
  .rr-simulat { border: 2px solid #c00; color: #c00; font: bold 10pt sans-serif; padding: 4px 8px; margin-bottom: 12px; text-align: center; }
</style>`;

export function claimHtml(claim: Claim, template: string, now = new Date()): string {
  const view = fullView(claim, now);
  let html = render(fs.readFileSync(path.join(TEMPLATE_DIR, template), "utf8"), view, () => BLANK);
  html = html.replace("</head>", `${EXTRA_CSS}</head>`);
  if (view.simulat) html = html.replace(/<body[^>]*>/, (b) => `${b}<div class="rr-simulat">SIMULAT – date fictive pentru demonstrație, nu se depune</div>`);
  return html;
}

/** Chromium pentru tipărire: CHROME_PATH, apoi browserele instalate de Playwright, apoi cele din sistem. */
export function findChrome(): string | undefined {
  const env = process.env.CHROME_PATH;
  if (env && fs.existsSync(env)) return env;
  const pw = path.join(os.homedir(), ".cache", "ms-playwright");
  if (fs.existsSync(pw)) {
    for (const dir of fs.readdirSync(pw).sort().reverse()) {
      for (const rel of ["chrome-headless-shell-linux64/chrome-headless-shell", "chrome-linux64/chrome", "chrome-linux/chrome"]) {
        const p = path.join(pw, dir, rel);
        if (fs.existsSync(p)) return p;
      }
    }
  }
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    for (const name of ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "chrome"]) {
      const p = path.join(dir, name);
      if (fs.existsSync(p)) return p;
    }
  }
  return undefined;
}

export class NoChrome extends Error {}

export async function htmlToPdf(html: string): Promise<Uint8Array> {
  const chrome = findChrome();
  if (!chrome) throw new NoChrome("nu găsesc Chromium pentru tipărire (setează CHROME_PATH)");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rr-cerere-"));
  try {
    const src = path.join(dir, "cerere.html");
    const out = path.join(dir, "cerere.pdf");
    fs.writeFileSync(src, html);
    await promisify(execFile)(
      chrome,
      ["--headless", "--disable-gpu", "--no-sandbox", "--no-pdf-header-footer", `--print-to-pdf=${out}`, `file://${src}`],
      { timeout: 60_000 },
    );
    return fs.readFileSync(out);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** Toate documentele OGC-ului într-un singur PDF (UPFR: cererea de repartiție, apoi declarația). */
export async function templatePdf(claim: Claim): Promise<Uint8Array> {
  const parts = await Promise.all((TEMPLATES_BY_OGC[claim.ogc] ?? []).map((t) => htmlToPdf(claimHtml(claim, t))));
  if (parts.length === 1) return parts[0];
  const out = await PDFDocument.create();
  for (const bytes of parts) {
    const doc = await PDFDocument.load(bytes);
    for (const p of await out.copyPages(doc, doc.getPageIndices())) out.addPage(p);
  }
  return out.save();
}
