import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { PDFDocument } from "pdf-lib";
import { render } from "./mustache.js";
import { currentOrg, DATA_DIR, getState, orgSetting, setOrgSetting } from "./store.js";
import type { Claim, ClaimDocField, ClaimDocs, HolderProfile, SourceDocument, Track, UnidentifiedRow } from "./types.js";
import { DECLARATIE_FILE, declaratiiPdf, valideaza, type DeclaratieOpera } from "./ucmrDeclaratie.js";
import { isTv } from "./value.js";

// Cererile din template-urile HTML (data/templates, descrise în campuri.json): codul completează câmpurile din
// cerere, listă, catalog și profilul titularului; Chromium fără fereastră tipărește HTML-ul în PDF, cu CSS-ul lui.
// Datele sensibile (CNP, IBAN, domiciliu, sursa „man”) nu se completează și nu se păstrează: rămân linii de completat de mână.

const TEMPLATE_DIR = path.join(DATA_DIR, "templates");
const PROFILE_FILE = path.join(DATA_DIR, "profile.json");

/**
 * Documentele fiecărui OGC, în ordinea dosarului. UCMR-ADA: fișa de pregătire (1), Declarația operei pe formularul
 * oficial 2025 (2, PDF precompletat de ucmrDeclaratie.ts), verso-ul cu extrasul din partitură (3), fișa suportului audio (4).
 */
export const TEMPLATES_BY_OGC: Record<string, string[]> = {
  "UCMR-ADA": [
    "ucmr-ada-1-pregatire-declaratie-identificare.html",
    DECLARATIE_FILE,
    "ucmr-ada-3-verso-extras-partitura.html",
    "ucmr-ada-4-fisa-continut-suport-audio.html",
  ],
  // UPFR: literele din Politica de repartiție 2026, pct. 3.2.9 (a și d doar când e cazul, vezi templatesFor)
  UPFR: [
    "upfr-0-checklist-dosar.html",
    "upfr-a-actualizare-date.html",
    "upfr-b-date-factura.html",
    "upfr-c-declaratie-proprie-raspundere.html",
    "upfr-d-declaratie-comuna-coproducatori.html",
    "upfr-e-cerere-repartitie.html",
  ],
  // CREDIDAM: punctele din Procedura privind verificarea prestațiilor artistice neidentificate (12.09.2018)
  CREDIDAM: [
    "credidam-0-checklist-dosar.html",
    "credidam-2-declaratie-identificare-prestatii.html",
    "credidam-3a-solicitare-producator.html",
    "credidam-3b-atestare-producator.html",
    "credidam-5-opis-depunere.html",
  ],
};

/** Documentele care intră efectiv în dosarul cererii: unele se depun doar când e cazul. */
const ONLY_IF: Record<string, string> = {
  // pct. 3.2.9 a): doar dacă datele bancare s-au schimbat sau UPFR nu are confirmarea băncii
  "upfr-a-actualizare-date.html": "confirmare_bancara_noua",
  // pct. 3.2.9 d): doar pentru fonogramele în coproducție
  "upfr-d-declaratie-comuna-coproducatori.html": "are_coproductii",
};
export function templatesFor(claim: Claim): string[] {
  const all = TEMPLATES_BY_OGC[claim.ogc] ?? [];
  if (!all.some((t) => ONLY_IF[t])) return all;
  const view = fullView(claim);
  return all.filter((t) => !ONLY_IF[t] || view[ONLY_IF[t]] === true);
}

/** Documentele HTML (cu previzualizare); restul sunt formulare PDF oficiale completate direct. */
export const isHtml = (t: string) => t.endsWith(".html");
/** Verso-ul se tipărește o dată pe operă, nu pe fiecare rând de pe listă (opera poate apărea de mai multe ori). */
const PER_WORK = new Set(["ucmr-ada-3-verso-extras-partitura.html"]);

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
  // în contul unei organizații: profilurile ei (org_settings); în scripturi: data/profile.json
  const own = orgSetting<Record<string, HolderProfile>>("profiles");
  if (own || currentOrg()) return own ?? {};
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
  if (setOrgSetting("profiles", all)) return clean;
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
    // Catalogul nu spune rolul autorului: toți intră la „compozitor”; titularul corectează pe formular înainte de semnare.
    const names = (t: Track) => (t.writers ?? []).map((w) => w.name).join(", ");
    const work = (t: Track, nr: number) => ({
      nr,
      autori: { compozitori: names(t) },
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
      lista: {
        ...listCells(u.row),
        cod_fisier: /\d{4}-\d{3}/.exec(`${u.source?.title ?? ""} ${u.source?.url ?? ""}`)?.[0],
        distributie: u.row.period ?? u.source?.period,
      },
    }));
    v.opere_unice = tracks.map((t, i) => work(t, i + 1));
    v.opere_count = tracks.length;
    v.are_contract_editorial = false;
    // fișa suportului audio: autorii tuturor operelor, o dată fiecare; piesele, câte o pistă
    const writers = new Map(tracks.flatMap((t) => t.writers ?? []).map((w) => [w.name, w]));
    v.autori = [...writers.values()].map((w) => ({ nume: w.name, cnp_sau_ipi: w.ipi, rol: "compozitor" }));
    v.grup_formatie = uniq(tracks.flatMap((t) => t.artists)).join(", ") || undefined;
    v.piste = tracks.map((t, i) => ({ nr: i + 1, titlu: t.title + (t.version ? ` (${t.version})` : ""), durata: mmss(t.durationSec) }));
    // listele OGC sunt chiar difuzări: radio și/sau televiziune
    v.comunicare_publica = uniq(uses.map((u) => (isTv(u.row) ? "televiziune" : "radio"))).join(", ");
    setPath(v, "ucmr.data_notificare", roDate(src?.publishedAt ?? uses[0]?.row.publishedAt));
    setPath(v, "ucmr.url_sursa", src?.url);
  }

  if (claim.ogc === "UPFR") {
    v.fonograme = uses.map((u, i) => ({
      nr: i + 1,
      lista: { ...listCells(u.row), fisier: u.source && fileName(u.source) },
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
    // declarația comună (lit. d): titularul (rândul 1, completat din profil în fullView) și celălalt coproducător, pe care
    // catalogul nu-l numește: rândul lui rămâne de completat. Cotele pe fiecare fonogramă dau 100%.
    const blankCopro = { nume: undefined, cui: undefined, nr_reg_com: undefined, sediu: undefined, adresa_corespondenta: undefined, nr_contract_mandat_upfr: undefined, reprezentant_legal: undefined };
    v.coproducatori = copro.length ? [{ nr: 1, ...blankCopro }, { nr: 2, ...blankCopro }] : [];
    const coproRows = uses.filter((u) => u.track.producerShare < 100);
    v.fonograme_coproductie = coproRows.flatMap((u) => {
      const base = { lista: { id_rand: listCells(u.row).id_rand, titlu: u.row.rawTitle }, catalog: { titlu: u.track.title, isrc: u.track.isrc } };
      return [
        { ...base, coproducator: undefined, cota: u.track.producerShare, titular: true },
        { ...base, coproducator: undefined, cota: 100 - u.track.producerShare },
      ];
    }).map((r, i) => ({ nr: i + 1, ...r }));
    v.fonograme_count = tracks.length;
    v.fonograme_nedeclarate = false;
    v.are_jingle_spot = false;
    setPath(v, "upfr.perioada_lista", uniq([src?.period, ...uses.map((u) => u.row.period)]).join(", ") || undefined);
    setPath(v, "upfr.perioade", get(v, "upfr.perioada_lista"));
    setPath(v, "upfr.data_publicare_lista", roDate(src?.publishedAt));
    setPath(v, "upfr.url_sursa", src?.url);
    setPath(v, "upfr.nume_fisier", src && fileName(src));
    setPath(v, "upfr.email_depunere", "secretariat@upfr.ro");
  }

  if (claim.ogc === "CREDIDAM") {
    // artiștii din catalog (principali + feat.) sunt participanții cunoscuți; funcția și numărul total le confirmă
    // artistul și producătorul (pct. 2-3 din Procedură), deci rămân de completat
    const people = (t: Track) => uniq([...t.artists, ...t.featured]);
    const catalog = (t: Track) => ({ titlu: t.title + (t.version ? ` (${t.version})` : ""), isrc: t.isrc, producator: t.label, an_fixare: t.releaseYear });
    v.prestatii = uses.map((u, i) => ({
      nr: i + 1,
      lista: listCells(u.row),
      catalog: catalog(u.track),
      functie: undefined,
      nr_total_participanti: undefined,
      participanti: people(u.track).map((nume, j) => ({ nr: j + 1, nume, functie: undefined })),
    }));
    v.prestatii_count = uses.length;
    setPath(v, "artist.nume_scena", claim.holder);
    v.alti_participanti = uniq(tracks.flatMap(people).filter((p) => p !== claim.holder)).join(", ") || undefined;
    v.participanti = tracks.flatMap((t) =>
      people(t).map((nume) => ({ prestatie: `${t.title} (${t.isrc})`, nume, functie: undefined, a_depus: nume === claim.holder ? "da (această cerere)" : undefined })),
    );
    v.piste_cd = uses.map((u, i) => ({
      pista: i + 1,
      titlu: catalog(u.track).titlu,
      isrc: u.track.isrc,
      durata: mmss(u.track.durationSec),
      lista_ref: `${listCells(u.row).sursa}${u.row.period ? ` ${u.row.period}` : ""}, rândul ${u.row.location.row}`,
    }));
    const labels = uniq(tracks.map((t) => t.label));
    setPath(v, "producator.nume", labels.join(", ") || undefined);
    v.atestari = labels.map((producator, i) => ({ nr: i + 2, producator, file: undefined }));
    v.contracte = [];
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
  const profiles = loadProfiles();
  for (const [k, val] of Object.entries(profiles[claim.holder] ?? {})) setPath(v, k, val);
  const p = (k: string) => get(v, k) as string | undefined;

  if (claim.ogc === "UPFR") {
    // rândul titularului din declarația comună, din profilul lui
    const [own] = (v.coproducatori ?? []) as Record<string, unknown>[];
    if (own) {
      Object.assign(own, {
        nume: p("titular.nume"), cui: p("titular.cui"), nr_reg_com: p("titular.nr_reg_com"), sediu: p("titular.adresa"),
        adresa_corespondenta: p("titular.adresa_corespondenta") ?? p("titular.adresa"),
        nr_contract_mandat_upfr: p("titular.nr_contract_mandat_upfr"), reprezentant_legal: p("reprezentant.nume"),
      });
    }
    for (const r of (v.fonograme_coproductie ?? []) as Record<string, unknown>[]) if (r.titular) r.coproducator = p("titular.nume");
    // checklist pct. 3.2.9: starea fiecărei litere, din ce știe aplicația
    v.stare = {
      a: v.confirmare_bancara_noua === true ? "comunicare pregătită; confirmarea o emite banca" : "doar dacă datele bancare s-au schimbat",
      b: "după înștiințarea UPFR (factura = valoarea înștiințată)",
      c: "pregătită, de semnat",
      d: v.are_coproductii ? "pregătită, de semnat de toți coproducătorii" : "nu e cazul",
      e: "pregătită, de semnat",
      f: v.are_jingle_spot === true ? "de pregătit cu documentele producătorului" : "nu e cazul",
    };
  }

  if (claim.ogc === "CREDIDAM") {
    // datele producătorului din profilul labelului, dacă labelul și-a completat profilul în aplicație
    const label = p("producator.nume");
    const lp = (label && profiles[label]) || {};
    const lv = (k: string) => (typeof lp[k] === "string" ? (lp[k] as string) : undefined);
    setPath(v, "producator.adresa", lv("titular.adresa"));
    setPath(v, "producator.cui", lv("titular.cui"));
    setPath(v, "producator.email", lv("titular.email"));
    setPath(v, "producator.reprezentant", lv("reprezentant.nume"));
    const multi = ((v.participanti ?? []) as unknown[]).length > 1;
    v.stare = {
      p1: "făcut: listele citite și potrivite",
      p2: "de confirmat funcția și nr. de participanți",
      p3: "de cerut producătorului (3a → 3b)",
      p4: "de consultat ghidul CREDIDAM",
      p5: "la depunere, personal, în original",
      p6: "inclus în declarație",
      p8: multi ? "de verificat: depun toți participanții" : "un singur participant",
      p9: "de verificat declarația de repertoriu",
    };
  }
  return v;
}

/**
 * Datele Declarației operei (formularul oficial UCMR-ADA) pentru fiecare operă din cerere. Cotele vin din catalog și
 * intră la fel la execuție publică și la mecanice; CNP-ul nu îl știe aplicația (rămâne gol), IPI-ul da, dacă e în catalog.
 */
export function declaratieOpere(claim: Claim, now = new Date()): DeclaratieOpera[] {
  const view = fullView(claim, now);
  const works = (view.opere_unice ?? []) as unknown[];
  return works.map((w) => {
    const c = get(w, "catalog") as Record<string, string | undefined>;
    const titulari = ((get(w, "titulari") ?? []) as { nume: string; cnp_sau_ipi?: string; procent?: number }[]).map((t) => ({
      nume: t.nume,
      cnp_sau_ipi: t.cnp_sau_ipi,
      procent_executie_publica: t.procent,
      procent_mecanice: t.procent,
    }));
    return {
      titlu: c.titlu ?? "",
      titluri_alternative: c.titluri_alternative,
      interpret: c.interpret,
      durata: c.durata,
      gen_muzical: get(view, "declaratie.gen_muzical") as string | undefined,
      fel_opera: titulari.length === 0 ? undefined : titulari.length > 1 ? "comuna" : "individuala",
      contact_compozitor: {
        nume: titulari[0]?.nume,
        telefon: get(view, "contact_compozitor.telefon") as string | undefined,
        email: get(view, "contact_compozitor.email") as string | undefined,
      },
      compozitori: titulari,
    };
  });
}

function get(obj: unknown, key: string): unknown {
  return key.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), obj);
}

/** Pentru ecranul Cereri: câmpurile „cont” de completat în profil și ce lipsește încă din cele obligatorii. */
export function claimDocs(claim: Claim): ClaimDocs {
  // câmpurile se cer pentru toate documentele OGC-ului (și cele „doar când e cazul”, ca bifa să poată fi pusă);
  // ce lipsește se numără doar în documentele care intră în dosar
  const all = TEMPLATES_BY_OGC[claim.ogc] ?? [];
  const templates = templatesFor(claim);
  const view = fullView(claim);
  const profile = loadProfiles()[claim.holder] ?? {};
  const fields = new Map<string, ClaimDocField>();
  const missing = new Set<string>();
  for (const t of all) {
    for (const f of specs()[t]?.campuri ?? []) {
      const value = get(view, f.camp) as string | boolean | number | undefined;
      if (f.sursa === "cont" && !f.date_sensibile && !fields.has(f.camp)) {
        // valoarea de pornire: profilul, altfel ce pune codul (numele titularului, persoană juridică pentru label)
        const start = profile[f.camp] ?? (typeof value === "string" || typeof value === "boolean" ? value : undefined);
        fields.set(f.camp, { camp: f.camp, descriere: f.descriere, format: f.format, obligatoriu: !!f.obligatoriu, value: start });
      }
      if (templates.includes(t) && f.obligatoriu && f.format !== "boolean" && (value == null || value === "")) missing.add(f.descriere);
    }
  }
  if (templates.includes(DECLARATIE_FILE)) {
    for (const op of declaratieOpere(claim)) {
      const { erori, atentie } = valideaza(op);
      // fără autori, sumele de 0% sunt același lucru spus de două ori; CNP-ul se scrie oricum de mână
      const hints = atentie.filter((a) => !/CNP/.test(a) && (op.compozitori.length > 0 || !/^suma/.test(a)));
      for (const e of [...erori, ...hints]) missing.add(`Declarația operei „${op.titlu}”: ${e}`);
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
  if (PER_WORK.has(template)) view.opere = view.opere_unice;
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

/**
 * Toate documentele OGC-ului într-un singur PDF, în ordinea dosarului (UPFR: cererea de repartiție, apoi declarația).
 * UCMR-ADA: după fiecare Declarație a operei vine verso-ul ei (extrasul din partitură), gata de tipărit față-verso.
 */
export async function templatePdf(claim: Claim): Promise<Uint8Array> {
  const templates = templatesFor(claim);
  const docs = new Map<string, PDFDocument>();
  await Promise.all(
    templates.map(async (t) => {
      if (isHtml(t)) docs.set(t, await PDFDocument.load(await htmlToPdf(claimHtml(claim, t))));
      else if (t === DECLARATIE_FILE) {
        const simulat = !!claimView(claim).simulat;
        docs.set(t, (await declaratiiPdf(declaratieOpere(claim), { strict: false, simulat })).pdf);
      }
    }),
  );
  const out = await PDFDocument.create();
  const add = async (doc: PDFDocument, idx = doc.getPageIndices()) => {
    for (const p of await out.copyPages(doc, idx)) out.addPage(p);
  };
  const decl = docs.get(DECLARATIE_FILE);
  const verso = [...PER_WORK].map((t) => docs.get(t)).find(Boolean);
  for (const t of templates) {
    const doc = docs.get(t);
    if (!doc) continue;
    if (doc === verso && decl && verso.getPageCount() === decl.getPageCount()) continue; // intercalat mai jos
    if (doc === decl && verso && verso.getPageCount() === decl.getPageCount()) {
      for (const i of decl.getPageIndices()) {
        await add(decl, [i]);
        await add(verso, [i]);
      }
      continue;
    }
    await add(doc);
  }
  return out.save();
}
