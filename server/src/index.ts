import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import type { Context } from "hono";
import { pathToFileURL } from "node:url";
import { accountRoutes, authErrors, authRoutes, orgRoutes, orgsRoutes, requireOrg, sameOrigin, type Env } from "./auth/routes.js";
import { purgeExpired, requireRole } from "./auth/service.js";
import { compactDb } from "./db.js";
import { exportCatalogCsv, importCatalogCsv, mergeCatalog } from "./catalog.js";
import { claimCsv, claimPdf, createClaims } from "./claims.js";
import type { UploadMeta } from "./pipeline.js";
import { demoMode } from "./config.js";
import { activeJob, enqueue, latestJob, scanStatusOf, type ScanPayload, type UploadPayload } from "./jobs.js";
import { claimDocs, claimHtml, isHtml, loadProfiles, NoChrome, saveProfile, templatePdf, templatesFor, TEMPLATES_BY_OGC } from "./requests.js";
import { buildReplay, docFile } from "./replay.js";
import { coveringPriorClaim, parsePriorClaim, priorClaimsFor } from "./priorClaims.js";
import { fold } from "./normalize.js";
import { fetchDeezerCatalog } from "./deezer.js";
import { fetchCatalog } from "./spotify.js";
import { DATA_DIR, getState, readJson, rowById, resetState, saveState, setOrgSetting } from "./store.js";
import type { Claim, HolderProfile, MatchView, SourceSeed, Summary, Track } from "./types.js";
import { deadlineFor, estimate, loadAssumptions, loadDeadlineRules, type Assumptions } from "./value.js";

export const app = new Hono<Env>().basePath("/api");

app.onError((err, c) => {
  const handled = authErrors(err, c);
  if (handled) return handled;
  console.error(err);
  return c.json({ error: "eroare internă" }, 500);
});

// Cererile care schimbă ceva vin doar din aplicație (protecție CSRF, peste cookie-ul SameSite=Lax).
app.use("*", sameOrigin);

// Conturile: publice (/auth) sau doar cu logare (/account, /orgs, /org).
app.route("/auth", authRoutes);
app.route("/account", accountRoutes);
app.route("/orgs", orgsRoutes);
app.route("/org", orgRoutes);

// Tot restul: cont logat + organizație activă; datele (catalog, liste, potriviri, cereri) sunt ale organizației.
app.use("*", async (c, next) => {
  if (/^\/api\/(auth|account|orgs?)(\/|$)/.test(c.req.path)) return next();
  return requireOrg(c, next);
});

/**
 * Vederea cererii: un cont cu rolul `artist` vede mereu doar artistul lui, orice ar cere;
 * ceilalți aleg (`?artist=` sau câmpul `artist`), iar lipsa înseamnă vederea Label.
 */
function viewArtist(c: Context<Env>, asked?: unknown): string | undefined {
  const org = c.get("auth").org!;
  if (org.role === "artist") return org.artistName;
  const a = asked === undefined ? c.req.query("artist") : asked;
  return typeof a === "string" && a.trim() ? a.trim() : undefined;
}

/** Cererea e vizibilă în vederea dată: toate piesele ei sunt ale artistului. */
function claimVisible(cl: Claim, artist?: string): boolean {
  if (!artist) return true;
  const s = getState();
  return cl.matchIds.every((id) => {
    const m = s.matches.find((x) => x.id === id);
    const t = m && s.catalog.find((x) => x.id === m.trackId);
    return !!t && isArtistOf(t, artist);
  });
}

function findClaim(c: Context<Env>): Claim | undefined {
  const cl = getState().claims.find((x) => x.id === c.req.param("id"));
  return cl && claimVisible(cl, viewArtist(c)) ? cl : undefined;
}

/** Piesa potrivirii e a artistului vederii (sau vederea e Label). */
function matchVisible(trackId: string, artist?: string): boolean {
  if (!artist) return true;
  const t = getState().catalog.find((x) => x.id === trackId);
  return !!t && isArtistOf(t, artist);
}

/** Același nume indiferent de majuscule, diacritice și ş/ș: „Inna” = „INNA”, „Irina Rimeș” = „Irina Rimes”. */
const sameName = (a: string, b: string) => fold(a) === fold(b);

function isArtistOf(t: Track, artist: string) {
  return [...t.artists, ...t.featured].some((x) => sameName(x, artist));
}

/** Potrivirile îmbogățite cu piesa, rândul, valoarea și termenul. Vederea Artist vede doar piesele lui. */
function matchViews(artist?: string): MatchView[] {
  const s = getState();
  const a = loadAssumptions();
  const rules = loadDeadlineRules();
  return s.matches
    .map((m): MatchView | null => {
      const row = rowById(s, m.rowId);
      const track = s.catalog.find((t) => t.id === m.trackId);
      if (!row || !track) return null;
      const prior = coveringPriorClaim(s.priorClaims, track.id, row.ogc, artist);
      return { ...m, row, track, estimate: estimate(row, track, a), deadline: deadlineFor(row, rules), priorClaimId: prior?.id };
    })
    .filter((v): v is MatchView => !!v && (!artist || isArtistOf(v.track, artist)));
}

app.get("/summary", (c) => {
  const artist = viewArtist(c);
  const all = matchViews(artist).filter((v) => v.status !== "rejected");
  // Piesele revendicate deja (cerere veche încărcată) nu mai sunt bani de găsit.
  const views = all.filter((v) => !v.priorClaimId);
  const claims = getState().claims;
  const byKey = new Map<string, Summary["byCountry"][number]>();
  for (const v of views) {
    const key = `${v.row.country}|${v.row.ogc}`;
    const cur = byKey.get(key) ?? { country: v.row.country, ogc: v.row.ogc, low: 0, high: 0, matches: 0 };
    cur.low += v.estimate.low;
    cur.high += v.estimate.high;
    cur.matches++;
    byKey.set(key, cur);
  }
  const featAlerts = artist
    ? views.filter(
        (v) =>
          v.track.featured.some((f) => sameName(f, artist)) &&
          !claims.some((cl) => cl.matchIds.includes(v.id) && cl.holderRole === "performer" && sameName(cl.holder, artist)),
      ).length
    : 0;
  const summary: Summary = {
    view: artist ? "artist" : "label",
    artist,
    foundLow: views.reduce((s, v) => s + v.estimate.low, 0),
    foundHigh: views.reduce((s, v) => s + v.estimate.high, 0),
    currency: loadAssumptions().currency,
    matches: views.length,
    alreadyClaimed: all.length - views.length,
    pending: views.filter((v) => v.status === "pending").length,
    expiringSoon: views.filter((v) => v.deadline.daysLeft != null && v.deadline.daysLeft < 30).length,
    byCountry: [...byKey.values()].sort((x, y) => y.high - x.high),
    featAlerts,
    sources: getState().sources.length,
    rows: getState().rows.length,
  };
  return c.json(summary);
});

app.get("/matches", (c) => {
  const status = c.req.query("status");
  const views = matchViews(viewArtist(c)).filter((v) => !status || v.status === status);
  return c.json(views.sort((a, b) => b.score - a.score));
});

/** F10.D: mai multe potriviri deodată (ex. toate rândurile aceleiași piese), cu o singură salvare a stării. */
app.post("/matches/bulk", async (c) => {
  const body = await c.req.json<{ ids?: string[]; action?: string }>().catch(() => ({}) as { ids?: string[]; action?: string });
  if (!Array.isArray(body.ids) || (body.action !== "confirm" && body.action !== "reject")) {
    return c.json({ error: "trimite { ids: [...], action: \"confirm\" | \"reject\" }" }, 400);
  }
  const ids = new Set(body.ids);
  const artist = viewArtist(c);
  const changed = getState().matches.filter((m) => ids.has(m.id) && m.status === "pending" && matchVisible(m.trackId, artist));
  for (const m of changed) m.status = body.action === "confirm" ? "confirmed" : "rejected";
  saveState();
  return c.json({ changed: changed.length });
});

app.post("/matches/:id/:action{confirm|reject}", (c) => {
  const m = getState().matches.find((x) => x.id === c.req.param("id"));
  if (!m || !matchVisible(m.trackId, viewArtist(c))) return c.json({ error: "potrivire inexistentă" }, 404);
  m.status = c.req.param("action") === "confirm" ? "confirmed" : "rejected";
  saveState();
  return c.json(m);
});

app.get("/deadlines", (c) => {
  const views = matchViews(viewArtist(c)).filter((v) => v.status !== "rejected");
  return c.json(
    views.sort((a, b) => (a.deadline.daysLeft ?? Infinity) - (b.deadline.daysLeft ?? Infinity)),
  );
});

app.get("/claims", (c) => {
  const artist = viewArtist(c);
  return c.json(getState().claims.filter((cl) => claimVisible(cl, artist)));
});

/** Generează cererile: una per titular (label, interpret cu mandat, autori) + OGC + listă, cu toate piesele ei. */
app.post("/claims", async (c) => {
  const body = await c.req.json<{ matchIds: string[]; artist?: string }>();
  const artist = viewArtist(c, body.artist ?? "");
  const ids = Array.isArray(body.matchIds) ? body.matchIds.filter((id) => {
    const m = getState().matches.find((x) => x.id === id);
    return !!m && matchVisible(m.trackId, artist);
  }) : [];
  return c.json(await createClaims(ids, artist));
});

app.post("/claims/:id/approve", (c) => {
  const cl = findClaim(c);
  if (!cl) return c.json({ error: "cerere inexistentă" }, 404);
  cl.status = "approved";
  saveState();
  return c.json(cl);
});

app.get("/claims/:id/pdf", async (c) => {
  const cl = findClaim(c);
  if (!cl) return c.json({ error: "cerere inexistentă" }, 404);
  let bytes: Uint8Array;
  if (TEMPLATES_BY_OGC[cl.ogc]) {
    // Cererea din template-urile HTML (data/templates). Fără Chromium: HTML-ul, de tipărit din browser.
    try {
      bytes = await templatePdf(cl);
    } catch (e) {
      if (!(e instanceof NoChrome)) throw e;
      const html = templatesFor(cl).filter(isHtml).map((t) => claimHtml(cl, t)).join('<div style="page-break-before:always"></div>');
      return c.html(html.replace("</body>", "<script>print()</script></body>"));
    }
  } else bytes = await claimPdf(cl);
  cl.status = cl.status === "draft" ? "draft" : "exported";
  saveState();
  return new Response(Buffer.from(bytes), {
    headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="cerere-${cl.ogc}-${cl.id}.pdf"` },
  });
});

/** Previzualizarea HTML a unui document din template (?t=numele fișierului; implicit primul). */
app.get("/claims/:id/html", (c) => {
  const cl = findClaim(c);
  const list = cl && TEMPLATES_BY_OGC[cl.ogc]?.filter(isHtml);
  if (!cl || !list) return c.json({ error: "cerere fără template" }, 404);
  const t = list.find((x) => x === c.req.query("t")) ?? list[0];
  return c.html(claimHtml(cl, t));
});

/** Câmpurile de profil ale titularului pentru documentele cererii și ce lipsește încă. */
app.get("/claims/:id/docs", (c) => {
  const cl = findClaim(c);
  if (!cl) return c.json({ error: "cerere inexistentă" }, 404);
  return c.json(claimDocs(cl));
});

app.get("/profile", (c) => {
  const all = loadProfiles();
  if (c.get("auth").org!.role !== "artist") return c.json(all);
  const own = c.get("auth").org!.artistName!;
  return c.json(Object.fromEntries(Object.entries(all).filter(([holder]) => sameName(holder, own))));
});
/** Profilul unui titular (doar câmpurile „cont”, fără date sensibile). */
app.put("/profile", async (c) => {
  const body = await c.req.json<{ holder?: string; values?: HolderProfile }>().catch(() => ({}) as { holder?: string; values?: HolderProfile });
  if (!body.holder || !body.values) return c.json({ error: "lipsește titularul sau valorile" }, 400);
  const org = c.get("auth").org!;
  if (org.role === "artist" && !sameName(body.holder, org.artistName!)) return c.json({ error: "poți completa doar profilul tău" }, 403);
  return c.json(saveProfile(body.holder, body.values));
});

/** F8.E: anexa cererii ca tabel CSV (un rând per rând de pe listă), pentru OGC-urile care cer Excel. */
app.get("/claims/:id/csv", (c) => {
  const cl = findClaim(c);
  if (!cl) return c.json({ error: "cerere inexistentă" }, 404);
  const csv = claimCsv(cl, getState(), loadAssumptions(), loadDeadlineRules());
  return c.body(csv, 200, {
    "content-type": "text/csv; charset=utf-8",
    "content-disposition": `attachment; filename="anexa-${cl.ogc}-${cl.id}.csv"`,
  });
});

/** Cererile depuse deja, în vederea curentă (Label sau artistul ales). */
app.get("/prior-claims", (c) => c.json(priorClaimsFor(getState().priorClaims, viewArtist(c))));

/** PDF-ul unei cereri depuse deja (multipart: file, ogc opțional, artist opțional). Se citește în cod, nu cu AI. */
app.post("/prior-claims", async (c) => {
  const body = await c.req.parseBody();
  const file = body["file"];
  if (!(file instanceof File)) return c.json({ error: "lipsește fișierul (câmpul „file”)" }, 400);
  if (file.size > 30 * 1024 * 1024) return c.json({ error: "fișier prea mare (max. 30 MB)" }, 400);
  const str = (k: string) => (typeof body[k] === "string" && (body[k] as string).trim()) || undefined;
  const s = getState();
  const knownOgcs = [...new Set([...readJson<SourceSeed[]>("sources.json").map((x) => x.ogc), ...s.sources.map((x) => x.ogc)])];
  const { claim, error } = await parsePriorClaim(
    Buffer.from(await file.arrayBuffer()),
    { fileName: file.name, ogc: str("ogc"), artist: viewArtist(c, str("artist") ?? ""), knownOgcs },
    s.catalog,
  );
  if (!claim) return c.json({ error }, 400);
  const dup = s.priorClaims.find((pc) => pc.hash === claim.hash && pc.ogc === claim.ogc && pc.artist === claim.artist);
  if (dup) return c.json({ ...dup, duplicate: true });
  s.priorClaims.push(claim);
  saveState();
  return c.json(claim);
});

app.delete("/prior-claims/:id", (c) => {
  const s = getState();
  const before = s.priorClaims.length;
  const artist = viewArtist(c);
  s.priorClaims = s.priorClaims.filter((pc) => pc.id !== c.req.param("id") || (!!artist && !(pc.artist && sameName(pc.artist, artist))));
  if (s.priorClaims.length === before) return c.json({ error: "cerere veche inexistentă" }, 404);
  saveState();
  return c.json({ ok: true });
});

app.get("/ogcs", (c) => {
  const s = getState();
  return c.json([...new Set([...readJson<SourceSeed[]>("sources.json").map((x) => x.ogc), ...s.sources.map((x) => x.ogc)])].sort());
});

/** O singură lucrare pe organizație în coadă sau în curs (scanare sau listă încărcată). */
function busy(c: Context<Env>) {
  const job = activeJob(c.get("auth").org!.orgId);
  return job ? c.json({ error: job.status === "queued" ? "o scanare așteaptă deja în coadă" : "o scanare rulează deja; încearcă după ce se termină", code: "busy" }, 409) : undefined;
}

/** Scanarea nu mai rulează în procesul web: intră în coadă, iar worker-ul (npm run worker) o ia. */
app.post("/scan", async (c) => {
  requireRole(c.get("auth"), "member");
  const body = await c.req.json<{ crawl?: boolean; mini?: boolean; demo?: boolean }>().catch(() => ({}) as { crawl?: boolean; mini?: boolean; demo?: boolean });
  const conflict = busy(c);
  if (conflict) return conflict;
  // Scanarea trece mereu prin crawler: caută întâi listele noi pe site-urile OGC, apoi le citește.
  // Fără modul demo: doar listele publice (crawl) și cele încărcate de organizație, fără listele locale de demo.
  // În modul demo, „mini demo” și „demo principal” rămân fără crawl (doar listele locale / starea pregătită).
  const payload: ScanPayload = demoMode()
    ? { crawl: !body.mini && !body.demo, mini: body.mini ?? false, demo: body.demo ?? false }
    : { crawl: true, source: "public" };
  const id = enqueue("scan", c.get("auth").org!.orgId, payload);
  return c.json({ started: true, jobId: id });
});
/** Jurnalul ultimei scanări a organizației, din coadă (worker-ul îl scrie la fiecare secundă). */
app.get("/scan", (c) => c.json(scanStatusOf(latestJob(c.get("auth").org!.orgId))));

const UPLOAD_EXT = [".pdf", ".xlsx", ".xls", ".csv", ".html", ".htm"];
const RIGHT_TYPES: UploadMeta["rightType"][] = ["performer", "producer", "author", "mechanical"];

/**
 * F3: o listă OGC încărcată din UI (multipart: file, ogc, country, rightType, url?, publishedAt?, period?).
 * Pornește ca o scanare; progresul se vede pe GET /scan.
 */
app.post("/lists/upload", async (c) => {
  requireRole(c.get("auth"), "member");
  const conflict = busy(c);
  if (conflict) return conflict;
  const body = await c.req.parseBody();
  const file = body["file"];
  if (!(file instanceof File)) return c.json({ error: "lipsește fișierul (câmpul „file”)" }, 400);
  if (file.size > 30 * 1024 * 1024) return c.json({ error: "fișier prea mare (max. 30 MB)" }, 400);
  const ext = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
  if (!UPLOAD_EXT.includes(ext)) return c.json({ error: `format nesuportat (${ext}); merg ${UPLOAD_EXT.join(", ")}` }, 400);
  const str = (k: string) => (typeof body[k] === "string" && (body[k] as string).trim()) || undefined;
  const ogc = str("ogc");
  if (!ogc) return c.json({ error: "alege organismul (OGC)" }, 400);
  const seed = readJson<SourceSeed[]>("sources.json").find((x) => x.ogc === ogc);
  const rightType = (str("rightType") ?? seed?.rightType) as UploadMeta["rightType"] | undefined;
  if (!rightType || !RIGHT_TYPES.includes(rightType)) return c.json({ error: "alege tipul de drept" }, 400);
  const country = (str("country") ?? seed?.country ?? "").toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) return c.json({ error: "țara: cod din 2 litere (RO, DE...)" }, 400);
  const publishedAt = str("publishedAt");
  if (publishedAt && !/^\d{4}-\d{2}-\d{2}$/.test(publishedAt)) return c.json({ error: "data publicării: AAAA-LL-ZZ" }, 400);
  const url = str("url");
  if (url && !/^https?:\/\//.test(url)) return c.json({ error: "adresa listei trebuie să înceapă cu http(s)://" }, 400);
  // fișierul așteaptă worker-ul în data/uploads/<org>/incoming/; worker-ul îl citește și apoi îl șterge
  const orgId = c.get("auth").org!.orgId;
  const rel = `uploads/${orgId}/incoming/${crypto.randomUUID()}${ext}`;
  fs.mkdirSync(path.dirname(path.join(DATA_DIR, rel)), { recursive: true });
  fs.writeFileSync(path.join(DATA_DIR, rel), Buffer.from(await file.arrayBuffer()));
  const payload: UploadPayload = { file: rel, originalName: file.name, meta: { ogc, country, rightType, url, publishedAt, period: str("period") } };
  const id = enqueue("upload", orgId, payload, { maxAttempts: 1 });
  return c.json({ started: true, jobId: id });
});

app.get("/catalog", (c) => {
  const artist = viewArtist(c);
  return c.json(artist ? getState().catalog.filter((t) => isArtistOf(t, artist)) : getState().catalog);
});
app.get("/catalog.csv", (c) => {
  requireRole(c.get("auth"), "member");
  return c.body(exportCatalogCsv(getState().catalog), 200, {
    "content-type": "text/csv; charset=utf-8",
    "content-disposition": 'attachment; filename="catalog.csv"',
  });
});

/** Import CSV. ?mode=merge (implicit) păstrează piesele existente; ?mode=replace le înlocuiește pe toate. */
app.post("/catalog/import", async (c) => {
  requireRole(c.get("auth"), "member");
  const ct = c.req.header("content-type") ?? "";
  let text: string;
  if (ct.includes("multipart/form-data")) {
    const file = (await c.req.parseBody())["file"];
    if (!(file instanceof File)) return c.json({ error: "lipsește fișierul (câmpul „file”)" }, 400);
    text = await file.text();
  } else text = await c.req.text();
  const { tracks, errors } = importCatalogCsv(text);
  if (tracks.length === 0) return c.json({ error: "niciun rând valid", errors }, 400);
  const s = getState();
  const replace = c.req.query("mode") === "replace";
  s.catalog = replace ? tracks : mergeCatalog(s.catalog, tracks);
  // Potrivirile spre piese care nu mai există dispar; deciziile umane pe piesele rămase se păstrează.
  const ids = new Set(s.catalog.map((t) => t.id));
  s.matches = s.matches.filter((m) => ids.has(m.trackId));
  saveState();
  return c.json({ imported: tracks.length, total: s.catalog.length, errors });
});
app.get("/artists", (c) => {
  const org = c.get("auth").org!;
  if (org.role === "artist") return c.json([org.artistName]);
  // Un singur nume per artist: „Inna” și „INNA” din piese diferite apar o dată (prima scriere găsită).
  const names = new Map<string, string>();
  for (const n of getState().catalog.flatMap((t) => [...t.artists, ...t.featured])) {
    const k = fold(n);
    if (k && !names.has(k)) names.set(k, n);
  }
  return c.json([...names.values()].sort((x, y) => x.localeCompare(y, "ro")));
});
/**
 * Catalog din Deezer (implicit; artiștii din data/catalog-artists.json, fără chei) sau Spotify (?source=spotify, SPOTIFY_ARTIST_IDS).
 * ?label=Global păstrează doar albumele labelului. ?mode=replace înlocuiește catalogul; implicit piesele se adaugă.
 */
app.post("/catalog/sync", async (c) => {
  requireRole(c.get("auth"), "member");
  const label = c.req.query("label") || undefined;
  let tracks: Track[];
  try {
    if (c.req.query("source") === "spotify") {
      const ids = (process.env.SPOTIFY_ARTIST_IDS ?? "").split(",").map((x) => x.trim()).filter(Boolean);
      if (ids.length === 0) return c.json({ error: "Setează SPOTIFY_ARTIST_IDS în .env" }, 400);
      tracks = await fetchCatalog(ids, label);
    } else {
      const { artists } = readJson<{ artists: string[] }>("catalog-artists.json");
      tracks = await fetchDeezerCatalog(artists, label);
    }
  } catch (e) {
    return c.json({ error: (e as Error).message }, 502);
  }
  if (tracks.length === 0) return c.json({ error: "nicio piesă găsită (verifică artiștii și filtrul pe label)" }, 400);
  const s = getState();
  // La aceeași piesă câștigă ce e deja în catalog (CSV-ul are autorii, pe care Deezer și Spotify nu-i dau).
  s.catalog = c.req.query("mode") === "replace" ? tracks : mergeCatalog(tracks, s.catalog);
  const ids = new Set(s.catalog.map((t) => t.id));
  s.matches = s.matches.filter((m) => ids.has(m.trackId));
  saveState();
  return c.json({ imported: tracks.length, total: s.catalog.length });
});

/** F13: datele pentru păianjenul de pe Panou (paginile, rândurile potrivite cu poziția lor, potrivirile). */
app.get("/sources/:id/replay", async (c) => {
  const replay = await buildReplay(c.req.param("id"));
  return replay ? c.json(replay) : c.json({ error: "lista nu există" }, 404);
});

/** Fișierul PDF al listei, pentru pagina reală de sub păianjen. */
app.get("/sources/:id/file", (c) => {
  const doc = getState().sources.find((d) => d.id === c.req.param("id"));
  const file = doc && doc.format === "pdf" ? docFile(doc) : undefined;
  if (!file) return c.json({ error: "fișierul listei nu e pe disc" }, 404);
  return new Response(fs.readFileSync(file), { headers: { "content-type": "application/pdf", "cache-control": "private, max-age=3600" } });
});

app.get("/sources", (c) => c.json({ seeds: readJson<SourceSeed[]>("sources.json"), documents: getState().sources }));
app.get("/assumptions", (c) => c.json(loadAssumptions()));
app.put("/assumptions", async (c) => {
  requireRole(c.get("auth"), "member");
  setOrgSetting("assumptions", await c.req.json<Assumptions>());
  return c.json(loadAssumptions());
});
app.get("/deadline-rules", (c) => c.json(loadDeadlineRules()));
/** `?demo=1`: încarcă starea pregătită de `npm run warm` (F11), cu potriviri și cereri gata. */
app.post("/reset", (c) => {
  requireRole(c.get("auth"), "admin");
  if (c.req.query("demo") === "1" && !demoMode()) return c.json({ error: "starea de demo merge doar în modul demo (DEMO_MODE=1)", code: "forbidden" }, 403);
  // resetarea în timpul unei scanări ar fi suprascrisă de rezultatul ei
  const conflict = busy(c);
  if (conflict) return conflict;
  try {
    const s = resetState({ demo: c.req.query("demo") === "1" });
    return c.json({ ok: true, rows: s.rows.length, matches: s.matches.length, claims: s.claims.length });
  } catch (e) {
    return c.json({ ok: false, error: (e as Error).message }, 400);
  }
});

// Pornit direct (npm run dev / start), nu importat din teste.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 3001);
  serve({ fetch: app.fetch, port });
  const hourly = () => {
    purgeExpired();
    compactDb();
  };
  hourly();
  setInterval(hourly, 3600_000).unref();
  console.log(`Royalty Radar API pe http://localhost:${port}/api`);
}
