import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { exportCatalogCsv, importCatalogCsv, mergeCatalog } from "./catalog.js";
import { buildClaimText, claimPdf, holderFor } from "./claims.js";
import { runScan, scan } from "./pipeline.js";
import { coveringPriorClaim, parsePriorClaim, priorClaimsFor } from "./priorClaims.js";
import { fetchCatalog } from "./spotify.js";
import { getState, readJson, resetState, saveState, writeJson } from "./store.js";
import type { Claim, MatchView, SourceSeed, Summary, Track } from "./types.js";
import { deadlineFor, estimate, loadAssumptions, loadDeadlineRules, shareFor, type Assumptions } from "./value.js";

const app = new Hono().basePath("/api");

function isArtistOf(t: Track, artist: string) {
  const a = artist.toLowerCase();
  return [...t.artists, ...t.featured].some((x) => x.toLowerCase() === a);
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
          v.track.featured.some((f) => f.toLowerCase() === artist.toLowerCase()) &&
          !claims.some((cl) => cl.matchIds.includes(v.id) && cl.holderRole === "performer" && cl.holder.toLowerCase() === artist.toLowerCase()),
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

/** Generează câte o cerere pentru fiecare titular: label (UPFR), interpret (CREDIDAM, doar cu mandat), autor. */
app.post("/claims", async (c) => {
  const body = await c.req.json<{ matchIds: string[]; artist?: string }>();
  const s = getState();
  const a = loadAssumptions();
  const rules = loadDeadlineRules();
  const created: Claim[] = [];
  for (const id of body.matchIds) {
    const m = s.matches.find((x) => x.id === id);
    if (!m || m.status === "rejected" || m.status === "pending") continue;
    const row = s.rows.find((r) => r.id === m.rowId)!;
    const track = s.catalog.find((t) => t.id === m.trackId)!;
    // Revendicată deja printr-o cerere veche: nu intră în cererea nouă și nici în scrisoarea AI.
    if (coveringPriorClaim(s.priorClaims, track.id, row.ogc, body.artist)) continue;
    const { holder, role } = holderFor(m, row.rightType, body.artist);
    if (s.claims.some((cl) => cl.matchIds.includes(m.id) && cl.holder === holder)) continue;
    const claim: Claim = {
      id: `c_${Date.now()}_${created.length}`,
      matchIds: [m.id],
      trackId: track.id,
      ogc: row.ogc,
      country: row.country,
      rightType: row.rightType,
      holder,
      holderRole: role,
      share: Math.round(shareFor(track, row.rightType, a) * 100),
      estimate: estimate(row, track, a),
      deadline: deadlineFor(row, rules),
      status: "draft",
      createdAt: new Date().toISOString(),
    };
    claim.coverLetter = await buildClaimText(claim);
    s.claims.push(claim);
    created.push(claim);
  }
  saveState();
  return c.json(created);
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
  const bytes = await claimPdf(cl);
  cl.status = cl.status === "draft" ? "draft" : "exported";
  saveState();
  return new Response(Buffer.from(bytes), {
    headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="cerere-${cl.ogc}-${cl.id}.pdf"` },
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
  const body = await c.req.json<{ crawl?: boolean }>().catch(() => ({ crawl: true }));
  void runScan({ crawl: body.crawl ?? true });
  return c.json({ started: true });
});
app.get("/scan", (c) => c.json(scan));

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
  const names = new Set(getState().catalog.flatMap((t) => [...t.artists, ...t.featured]));
  return c.json([...names].sort((x, y) => x.localeCompare(y)));
});
app.post("/catalog/sync", async (c) => {
  const ids = (process.env.SPOTIFY_ARTIST_IDS ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  if (ids.length === 0) return c.json({ error: "Setează SPOTIFY_ARTIST_IDS în .env" }, 400);
  const tracks = await fetchCatalog(ids, c.req.query("label") || undefined);
  writeJson("catalog.json", tracks);
  getState().catalog = tracks;
  saveState();
  return c.json({ tracks: tracks.length });
});

app.get("/sources", (c) => c.json({ seeds: readJson<SourceSeed[]>("sources.json"), documents: getState().sources }));
app.get("/assumptions", (c) => c.json(loadAssumptions()));
app.put("/assumptions", async (c) => {
  writeJson("assumptions.json", await c.req.json<Assumptions>());
  return c.json(loadAssumptions());
});
app.get("/deadline-rules", (c) => c.json(loadDeadlineRules()));
app.post("/reset", (c) => c.json({ ok: !!resetState() }));

const port = Number(process.env.PORT ?? 3001);
serve({ fetch: app.fetch, port });
console.log(`Royalty Radar API pe http://localhost:${port}/api`);
