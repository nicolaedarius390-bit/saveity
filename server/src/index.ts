import fs from "node:fs";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { exportCatalogCsv, importCatalogCsv, mergeCatalog } from "./catalog.js";
import { claimCsv, claimPdf, createClaims } from "./claims.js";
import { runScan, runUpload, scan, type UploadMeta } from "./pipeline.js";
import { claimDocs, claimHtml, isHtml, loadProfiles, NoChrome, saveProfile, templatePdf, templatesFor, TEMPLATES_BY_OGC } from "./requests.js";
import { buildReplay, docFile } from "./replay.js";
import { coveringPriorClaim, parsePriorClaim, priorClaimsFor } from "./priorClaims.js";
import { fold } from "./normalize.js";
import { fetchDeezerCatalog } from "./deezer.js";
import { fetchCatalog } from "./spotify.js";
import { getState, readJson, resetState, saveState, withSession, writeJson } from "./store.js";
import type { HolderProfile, MatchView, SourceSeed, Summary, Track } from "./types.js";
import { deadlineFor, estimate, loadAssumptions, loadDeadlineRules, type Assumptions } from "./value.js";

const app = new Hono().basePath("/api");

// Juriul (prin tunel) trimite cookie-ul saveity_session: fiecare are starea lui; fără cookie, starea comună.
app.use("*", (c, next) => {
  const id = getCookie(c, "saveity_session");
  return withSession(id && /^[\w-]{8,64}$/.test(id) ? id : undefined, () => next());
});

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
      const row = s.rows.find((r) => r.id === m.rowId);
      const track = s.catalog.find((t) => t.id === m.trackId);
      if (!row || !track) return null;
      const prior = coveringPriorClaim(s.priorClaims, track.id, row.ogc, artist);
      return { ...m, row, track, estimate: estimate(row, track, a), deadline: deadlineFor(row, rules), priorClaimId: prior?.id };
    })
    .filter((v): v is MatchView => !!v && (!artist || isArtistOf(v.track, artist)));
}

app.get("/summary", (c) => {
  const artist = c.req.query("artist") || undefined;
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
  const views = matchViews(c.req.query("artist") || undefined).filter((v) => !status || v.status === status);
  return c.json(views.sort((a, b) => b.score - a.score));
});

/** F10.D: mai multe potriviri deodată (ex. toate rândurile aceleiași piese), cu o singură salvare a stării. */
app.post("/matches/bulk", async (c) => {
  const body = await c.req.json<{ ids?: string[]; action?: string }>().catch(() => ({}) as { ids?: string[]; action?: string });
  if (!Array.isArray(body.ids) || (body.action !== "confirm" && body.action !== "reject")) {
    return c.json({ error: "trimite { ids: [...], action: \"confirm\" | \"reject\" }" }, 400);
  }
  const ids = new Set(body.ids);
  const changed = getState().matches.filter((m) => ids.has(m.id) && m.status === "pending");
  for (const m of changed) m.status = body.action === "confirm" ? "confirmed" : "rejected";
  saveState();
  return c.json({ changed: changed.length });
});

app.post("/matches/:id/:action{confirm|reject}", (c) => {
  const m = getState().matches.find((x) => x.id === c.req.param("id"));
  if (!m) return c.json({ error: "potrivire inexistentă" }, 404);
  m.status = c.req.param("action") === "confirm" ? "confirmed" : "rejected";
  saveState();
  return c.json(m);
});

app.get("/deadlines", (c) => {
  const views = matchViews(c.req.query("artist") || undefined).filter((v) => v.status !== "rejected");
  return c.json(
    views.sort((a, b) => (a.deadline.daysLeft ?? Infinity) - (b.deadline.daysLeft ?? Infinity)),
  );
});

app.get("/claims", (c) => c.json(getState().claims));

/** Generează cererile: una per titular (label, interpret cu mandat, autori) + OGC + listă, cu toate piesele ei. */
app.post("/claims", async (c) => {
  const body = await c.req.json<{ matchIds: string[]; artist?: string }>();
  return c.json(await createClaims(body.matchIds, body.artist));
});

app.post("/claims/:id/approve", (c) => {
  const cl = getState().claims.find((x) => x.id === c.req.param("id"));
  if (!cl) return c.json({ error: "cerere inexistentă" }, 404);
  cl.status = "approved";
  saveState();
  return c.json(cl);
});

app.get("/claims/:id/pdf", async (c) => {
  const cl = getState().claims.find((x) => x.id === c.req.param("id"));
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
  const cl = getState().claims.find((x) => x.id === c.req.param("id"));
  const list = cl && TEMPLATES_BY_OGC[cl.ogc]?.filter(isHtml);
  if (!cl || !list) return c.json({ error: "cerere fără template" }, 404);
  const t = list.find((x) => x === c.req.query("t")) ?? list[0];
  return c.html(claimHtml(cl, t));
});

/** Câmpurile de profil ale titularului pentru documentele cererii și ce lipsește încă. */
app.get("/claims/:id/docs", (c) => {
  const cl = getState().claims.find((x) => x.id === c.req.param("id"));
  if (!cl) return c.json({ error: "cerere inexistentă" }, 404);
  return c.json(claimDocs(cl));
});

app.get("/profile", (c) => c.json(loadProfiles()));
/** Profilul unui titular (doar câmpurile „cont”, fără date sensibile). */
app.put("/profile", async (c) => {
  const body = await c.req.json<{ holder?: string; values?: HolderProfile }>().catch(() => ({}) as { holder?: string; values?: HolderProfile });
  if (!body.holder || !body.values) return c.json({ error: "lipsește titularul sau valorile" }, 400);
  return c.json(saveProfile(body.holder, body.values));
});

/** F8.E: anexa cererii ca tabel CSV (un rând per rând de pe listă), pentru OGC-urile care cer Excel. */
app.get("/claims/:id/csv", (c) => {
  const cl = getState().claims.find((x) => x.id === c.req.param("id"));
  if (!cl) return c.json({ error: "cerere inexistentă" }, 404);
  const csv = claimCsv(cl, getState(), loadAssumptions(), loadDeadlineRules());
  return c.body(csv, 200, {
    "content-type": "text/csv; charset=utf-8",
    "content-disposition": `attachment; filename="anexa-${cl.ogc}-${cl.id}.csv"`,
  });
});

/** Cererile depuse deja, în vederea curentă (Label sau artistul ales). */
app.get("/prior-claims", (c) => c.json(priorClaimsFor(getState().priorClaims, c.req.query("artist") || undefined)));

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
    { fileName: file.name, ogc: str("ogc"), artist: str("artist"), knownOgcs },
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
  s.priorClaims = s.priorClaims.filter((pc) => pc.id !== c.req.param("id"));
  if (s.priorClaims.length === before) return c.json({ error: "cerere veche inexistentă" }, 404);
  saveState();
  return c.json({ ok: true });
});

app.get("/ogcs", (c) => {
  const s = getState();
  return c.json([...new Set([...readJson<SourceSeed[]>("sources.json").map((x) => x.ogc), ...s.sources.map((x) => x.ogc)])].sort());
});

app.post("/scan", async (c) => {
  const body = await c.req.json<{ crawl?: boolean; mini?: boolean; demo?: boolean }>().catch(() => ({ crawl: true, mini: false, demo: false }));
  void runScan({ crawl: body.crawl ?? true, mini: body.mini ?? false, demo: body.demo ?? false });
  return c.json({ started: true });
});
app.get("/scan", (c) => c.json(scan));

const UPLOAD_EXT = [".pdf", ".xlsx", ".xls", ".csv", ".html", ".htm"];
const RIGHT_TYPES: UploadMeta["rightType"][] = ["performer", "producer", "author", "mechanical"];

/**
 * F3: o listă OGC încărcată din UI (multipart: file, ogc, country, rightType, url?, publishedAt?, period?).
 * Pornește ca o scanare; progresul se vede pe GET /scan.
 */
app.post("/lists/upload", async (c) => {
  if (scan.running) return c.json({ error: "o scanare rulează deja; încearcă după ce se termină" }, 409);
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
  void runUpload(Buffer.from(await file.arrayBuffer()), file.name, { ogc, country, rightType, url, publishedAt, period: str("period") });
  return c.json({ started: true });
});

app.get("/catalog", (c) => c.json(getState().catalog));
app.get("/catalog.csv", (c) =>
  c.body(exportCatalogCsv(getState().catalog), 200, {
    "content-type": "text/csv; charset=utf-8",
    "content-disposition": 'attachment; filename="catalog.csv"',
  }),
);

/** Import CSV. ?mode=merge (implicit) păstrează piesele existente; ?mode=replace le înlocuiește pe toate. */
app.post("/catalog/import", async (c) => {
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
  writeJson("catalog.json", s.catalog);
  saveState();
  return c.json({ imported: tracks.length, total: s.catalog.length, errors });
});
app.get("/artists", (c) => {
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
  writeJson("catalog.json", s.catalog);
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
  writeJson("assumptions.json", await c.req.json<Assumptions>());
  return c.json(loadAssumptions());
});
app.get("/deadline-rules", (c) => c.json(loadDeadlineRules()));
/** `?demo=1`: încarcă starea pregătită de `npm run warm` (F11), cu potriviri și cereri gata. */
app.post("/reset", (c) => {
  try {
    const s = resetState({ demo: c.req.query("demo") === "1" });
    return c.json({ ok: true, rows: s.rows.length, matches: s.matches.length, claims: s.claims.length });
  } catch (e) {
    return c.json({ ok: false, error: (e as Error).message }, 400);
  }
});

const port = Number(process.env.PORT ?? 3001);
serve({ fetch: app.fetch, port });
console.log(`Royalty Radar API pe http://localhost:${port}/api`);
