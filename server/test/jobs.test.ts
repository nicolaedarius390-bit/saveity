import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, test } from "node:test";

process.env.DB_FILE = ":memory:";
process.env.AI_OFFLINE = "1";
const { app } = await import("../src/index.js");
const { all, one, run } = await import("../src/db.js");
const jobs = await import("../src/jobs.js");
const { runJob, scheduleDaily, summary } = await import("../src/worker.js");
const { DATA_DIR, forgetOrg, getState, mergeStates, resetState, saveState, withOrg } = await import("../src/store.js");

const PASSWORD = "parola-buna-123";
let n = 0;
const created: string[] = [];

after(() => {
  for (const org of created) fs.rmSync(path.join(DATA_DIR, "uploads", org), { recursive: true, force: true });
});

/** Un cont nou cu organizația lui; întoarce cookie-ul și id-ul organizației. */
async function account() {
  const res = await app.request("/api/auth/signup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Ana Pop", email: `jobs${++n}@exemplu.ro`, password: PASSWORD, orgName: `Label ${n}` }),
  });
  const cookie = /rr_session=[^;]+/.exec(res.headers.get("set-cookie")!)![0];
  const me = (await res.json()) as { org: { orgId: string } };
  created.push(me.org.orgId);
  const call = async (method: string, p: string, body?: BodyInit, type?: string) => {
    const r = await app.request(`/api${p}`, { method, headers: { cookie, ...(type ? { "content-type": type } : {}) }, body });
    return { status: r.status, json: (await r.json()) as any };
  };
  return { orgId: me.org.orgId, call };
}

test("coada: o lucrare în curs pe organizație, organizațiile diferite în paralel, cheia zilei unică", () => {
  const a = jobs.enqueue("scan", undefined, {}, {});
  assert.ok(a);
  run("DELETE FROM jobs");
  run("INSERT INTO organizations (id, name, created_at) VALUES ('org_q1', 'Q1', '2026-01-01'), ('org_q2', 'Q2', '2026-01-01')");
  const first = jobs.enqueue("scan", "org_q1", { mini: true })!;
  const second = jobs.enqueue("scan", "org_q1", {})!;
  const other = jobs.enqueue("upload", "org_q2", {})!;

  const j1 = jobs.claimNext("w1")!;
  assert.equal(j1.id, first);
  assert.deepEqual(j1.payload, { mini: true });
  const j2 = jobs.claimNext("w2")!;
  assert.equal(j2.id, other, "a doua lucrare a lui org_q1 așteaptă; org_q2 merge în paralel");
  assert.equal(jobs.claimNext("w3"), undefined);

  jobs.finish(j1.id, "w1", {});
  assert.equal(jobs.claimNext("w3")!.id, second);
  assert.equal(jobs.getJob(first)!.status, "done");

  assert.ok(jobs.enqueue("crawl", undefined, {}, { dedupeKey: "crawl:2026-12-14" }));
  assert.equal(jobs.enqueue("crawl", undefined, {}, { dedupeKey: "crawl:2026-12-14" }), undefined, "o dată pe zi");
  run("DELETE FROM jobs");
});

test("worker oprit brusc: lucrarea revine în coadă, iar după ultima încercare devine „failed”", () => {
  run("INSERT OR IGNORE INTO organizations (id, name, created_at) VALUES ('org_s', 'S', '2026-01-01')");
  const id = jobs.enqueue("scan", "org_s", {}, { maxAttempts: 2 })!;
  jobs.claimNext("mort");
  run("UPDATE jobs SET locked_until = '2000-01-01T00:00:00.000Z' WHERE id = ?", id);
  assert.equal(jobs.recoverStale(), 1);
  assert.equal(jobs.getJob(id)!.status, "queued");
  assert.equal(jobs.claimNext("w"), undefined, "revine peste un minut, nu imediat");
  run("UPDATE jobs SET run_at = '2000-01-01T00:00:00.000Z' WHERE id = ?", id);
  assert.equal(jobs.claimNext("w")!.attempts, 2);
  run("UPDATE jobs SET locked_until = '2000-01-01T00:00:00.000Z' WHERE id = ?", id);
  jobs.recoverStale();
  const j = jobs.getJob(id)!;
  assert.equal(j.status, "failed");
  assert.match(j.error!, /s-a oprit/);
  assert.equal(jobs.scanStatusOf(j).running, false);
  assert.ok(jobs.scanStatusOf(j).events.some((e) => e.kind === "error"));
  run("DELETE FROM jobs");
});

test("crawl-ul zilnic: după ora stabilită, o singură dată pe zi", () => {
  run("DELETE FROM jobs");
  assert.equal(scheduleDaily(new Date(2026, 11, 14, 2, 0)), undefined, "înainte de ora 4");
  assert.ok(scheduleDaily(new Date(2026, 11, 14, 5, 0)));
  assert.equal(scheduleDaily(new Date(2026, 11, 14, 23, 0)), undefined);
  assert.ok(scheduleDaily(new Date(2026, 11, 15, 4, 30)));
  run("DELETE FROM jobs");
});

test("îmbinarea: confirmarea omului rămâne, potrivirile noi ale worker-ului se adaugă, piesele scoase dispar", () => {
  const track = (id: string) => ({ id, title: id, artists: ["A"], featured: [], producerShare: 100 }) as any;
  const match = (id: string, trackId: string, status: string) => ({ id, rowId: `r_${id}`, trackId, score: 0.8, layer: "fuzzy", reasons: [], status }) as any;
  const base = { sources: [], rows: [], claims: [], priorClaims: [] };
  const web = { ...base, catalog: [track("t1"), track("t2")], matches: [match("m1", "t1", "confirmed")], claims: [{ id: "c1" }] } as any;
  const worker = {
    ...base,
    catalog: [track("t1"), track("t2"), track("t3")],
    sources: [{ id: "doc_1" }],
    rows: [{ id: "row_1" }],
    matchedCatalog: "cat-worker",
    matches: [match("m1", "t1", "pending"), match("m2", "t2", "auto"), match("m3", "t3", "auto")],
  } as any;
  for (const merged of [mergeStates(web, worker, "worker"), mergeStates(worker, web, "web")]) {
    assert.deepEqual(merged.matches.map((m) => `${m.id}:${m.status}`), ["m1:confirmed", "m2:auto"], "t3 nu mai e în catalog");
    assert.equal(merged.sources.length, 1);
    assert.equal(merged.rows.length, 1);
    assert.equal(merged.claims.length, 1);
    assert.equal(merged.catalog.length, 2);
    // amprenta catalogului cu care s-a potrivit e a worker-ului (el potrivește); web-ul nu o pierde la salvare
    assert.equal(merged.matchedCatalog, "cat-worker");
  }
});

test("rândurile listelor stau în org_rows: documentul rămâne mic, se recitesc la fel, Resetează le șterge, un document vechi se mută", async () => {
  const { orgId } = await account();
  const row = (src: string, i: number) => ({ id: `${src}_0_${i}`, sourceId: src, rawTitle: `T${i}` }) as any;
  withOrg(orgId, () => {
    const st = getState();
    st.sources.push({ id: "doc_a" } as any, { id: "doc_b" } as any);
    st.rows.push(row("doc_a", 1), row("doc_a", 2), row("doc_b", 1));
    saveState();
  });
  const doc = JSON.parse(one<{ data: string }>("SELECT data FROM org_state WHERE org_id = ?", orgId)!.data);
  assert.equal(doc.rows.length, 0, "documentul organizației nu mai ține rândurile");
  assert.deepEqual(all<{ source_id: string }>("SELECT source_id FROM org_rows WHERE org_id = ? ORDER BY source_id", orgId).map((r) => r.source_id), ["doc_a", "doc_b"]);
  // altă copie (procesul celălalt): le recitește din baza de date, în aceeași ordine
  forgetOrg(orgId);
  withOrg(orgId, () => assert.deepEqual(getState().rows.map((r) => r.id), ["doc_a_0_1", "doc_a_0_2", "doc_b_0_1"]));
  withOrg(orgId, () => resetState());
  assert.equal(one<{ n: number }>("SELECT COUNT(*) AS n FROM org_rows WHERE org_id = ?", orgId)!.n, 0);
  // un document vechi, cu rândurile în el: la citire se mută în org_rows, iar rândurile rămân aceleași
  run("UPDATE org_state SET data = ? WHERE org_id = ?", JSON.stringify({ catalog: [], sources: [{ id: "doc_v" }], rows: [row("doc_v", 7)], matches: [], claims: [], priorClaims: [] }), orgId);
  forgetOrg(orgId);
  withOrg(orgId, () => assert.deepEqual(getState().rows.map((r) => r.id), ["doc_v_0_7"]));
  assert.equal(JSON.parse(one<{ data: string }>("SELECT data FROM org_state WHERE org_id = ?", orgId)!.data).rows.length, 0);
  assert.equal(one<{ n: number }>("SELECT COUNT(*) AS n FROM org_rows WHERE org_id = ?", orgId)!.n, 1);
});

test("web-ul salvează după worker: nu-i pierde rezultatele", async () => {
  const { orgId } = await account();
  withOrg(orgId, () => {
    getState().catalog.push({ id: "t1", title: "Una", artists: ["A"], featured: [], producerShare: 100 } as any);
    saveState();
  });
  // „worker-ul”, din alt proces: scrie direct în baza de date o listă și o potrivire nouă
  const fromWorker = { ...withOrg(orgId, () => structuredClone(getState())) };
  fromWorker.sources = [{ id: "doc_w" } as any];
  fromWorker.matches = [{ id: "m_w", rowId: "r", trackId: "t1", status: "auto" } as any];
  run("UPDATE org_state SET data = ?, version = version + 1 WHERE org_id = ?", JSON.stringify(fromWorker), orgId);
  // web-ul, cu copia veche din memorie, schimbă numele piesei și salvează
  withOrg(orgId, () => {
    getState().catalog[0].title = "Una (nou)";
    saveState();
    const s = getState();
    assert.equal(s.catalog[0].title, "Una (nou)");
    assert.deepEqual(s.sources.map((x) => x.id), ["doc_w"]);
    assert.deepEqual(s.matches.map((x) => x.id), ["m_w"]);
  });
});

test("lista încărcată: web-ul doar o pune în coadă, worker-ul o citește și potrivește; Panoul vede jurnalul", async () => {
  const { orgId, call } = await account();
  await call("POST", "/catalog/import", "isrc,title,artists\nROJOB2600001,Cântec de Test,Ana Pop\n", "text/csv");

  const csv = "Titlu,Interpret,ISRC,Difuzari\nCantec de Test,Ana Pop,ROJOB2600001,12\nAlta Piesa,Altcineva,,3\n";
  const form = new FormData();
  form.append("file", new File([csv], "lista-test.csv", { type: "text/csv" }));
  form.append("ogc", "UPFR");
  form.append("country", "RO");
  form.append("rightType", "producer");
  const up = await call("POST", "/lists/upload", form);
  assert.equal(up.status, 200, JSON.stringify(up.json));

  // în coadă: nimic citit încă, Panoul vede „în coadă”; a doua scanare și resetarea așteaptă
  const queued = await call("GET", "/scan");
  assert.equal(queued.json.running, true);
  assert.equal(queued.json.queued, true);
  assert.match(queued.json.events.at(-1).message, /în coadă/);
  assert.equal((await call("POST", "/scan", JSON.stringify({ mini: true }), "application/json")).status, 409);
  assert.equal((await call("POST", "/reset")).status, 409);
  assert.equal((await call("GET", "/matches")).json.length, 0);

  // worker-ul
  const job = jobs.claimNext("test-worker")!;
  assert.equal(job.kind, "upload");
  assert.equal(job.orgId, orgId);
  const incoming = path.join(DATA_DIR, (job.payload as { file: string }).file);
  assert.ok(fs.existsSync(incoming));
  const progress = await runJob(job);
  jobs.finish(job.id, "test-worker", { progress });
  assert.ok(!fs.existsSync(incoming), "fișierul din incoming/ se șterge după citire");

  const done = await call("GET", "/scan");
  assert.equal(done.json.running, false);
  assert.ok(done.json.events.some((e: { kind: string }) => e.kind === "done"));
  const matches = (await call("GET", "/matches")).json;
  assert.equal(matches.length, 1, "web-ul vede rezultatul worker-ului");
  assert.equal(matches[0].track.isrc, "ROJOB2600001");
  assert.equal((await call("GET", "/summary")).json.rows, 2);
  assert.equal((await call("POST", "/reset")).status, 200, "după scanare, resetarea merge");
});

test("lucrare eșuată: Panoul vede eroarea", async () => {
  const { orgId, call } = await account();
  jobs.enqueue("upload", orgId, { file: "uploads/nu-exista.csv", originalName: "x.csv", meta: { ogc: "UPFR", country: "RO", rightType: "producer" } });
  const job = jobs.claimNext("w")!;
  await assert.rejects(runJob(job), /nu mai există/);
  jobs.finish(job.id, "w", { error: "fișierul încărcat nu mai există" });
  const st = (await call("GET", "/scan")).json;
  assert.equal(st.running, false);
  assert.match(st.events.at(-1).message, /nu mai există/);
});

test("fără modul demo: „Scanează” trece mereu prin crawler și citește doar listele publice; uneltele de demo sunt refuzate", async () => {
  const { orgId, call } = await account();
  assert.equal((await call("GET", "/auth/me")).json.demo, false);
  run("DELETE FROM jobs WHERE org_id = ?", orgId);
  const r = await call("POST", "/scan", JSON.stringify({ crawl: false, mini: true, demo: true }), "application/json");
  assert.equal(r.status, 200);
  // crawl-ul nu mai e opțional: cererea cu crawl: false tot prin crawler trece
  assert.deepEqual(jobs.getJob(r.json.jobId)!.payload, { crawl: true, source: "public" });
  run("DELETE FROM jobs WHERE org_id = ?", orgId);
  assert.equal((await call("POST", "/reset?demo=1")).status, 403);

  process.env.DEMO_MODE = "1";
  try {
    assert.equal((await call("GET", "/auth/me")).json.demo, true);
    const d = await call("POST", "/scan", JSON.stringify({ crawl: false, mini: true }), "application/json");
    assert.deepEqual(jobs.getJob(d.json.jobId)!.payload, { crawl: false, mini: true, demo: false });
    run("DELETE FROM jobs WHERE org_id = ?", orgId);
    // scanarea obișnuită, și în modul demo, trece prin crawler
    const n = await call("POST", "/scan", JSON.stringify({ crawl: false }), "application/json");
    assert.deepEqual(jobs.getJob(n.json.jobId)!.payload, { crawl: true, mini: false, demo: false });
  } finally {
    delete process.env.DEMO_MODE;
    run("DELETE FROM jobs WHERE org_id = ?", orgId);
  }
});

test("jurnalul worker-ului: rezumatul unei scanări și al crawl-ului", () => {
  const ev = (kind: string, message: string) => ({ at: "", kind, message }) as any;
  const scanJob = { kind: "scan" } as any;
  assert.equal(
    summary(scanJob, { running: false, events: [ev("extract", "a"), ev("extract", "b"), ev("match", "11 potriviri noi (2 de confirmat)"), ev("done", "gata")] }),
    "2 liste citite, 11 potriviri noi (2 de confirmat)",
  );
  assert.equal(summary(scanJob, { running: false, events: [ev("done", "gata")] }), "0 liste citite, nicio potrivire nouă");
  assert.equal(
    summary({ kind: "crawl" } as any, { running: false, events: [ev("done", "crawl terminat: 3 liste noi, 2 organizații puse la scanat")] }),
    "3 liste noi, 2 organizații puse la scanat",
  );
});
