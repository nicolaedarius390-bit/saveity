import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

// Baza de date în memorie, deschisă abia la primul apel (după ce setăm variabila).
process.env.DB_FILE = ":memory:";
const { app } = await import("../src/index.js");
const { sentMail } = await import("../src/auth/mailer.js");
const { resetRateLimits } = await import("../src/auth/routes.js");

beforeEach(() => resetRateLimits());

/** Un browser: ține cookie-ul de sesiune între cereri. */
class Browser {
  cookie = "";
  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await app.request(`/api${path}`, {
      method,
      headers: {
        ...(body !== undefined && typeof body !== "string" ? { "content-type": "application/json" } : {}),
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    const set = res.headers.get("set-cookie");
    if (set) {
      const m = /rr_session=([^;]*)/.exec(set);
      if (m) this.cookie = m[1] ? `rr_session=${m[1]}` : "";
    }
    const text = await res.text();
    let json: any;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, json };
  }
}

let n = 0;
const email = (who: string) => `${who}${++n}@exemplu.ro`;
const PASSWORD = "parola-buna-123";

async function signup(who = "ana", orgName = "Label Test") {
  const b = new Browser();
  const e = email(who);
  const r = await b.call("POST", "/auth/signup", { name: "Ana Pop", email: e, password: PASSWORD, orgName });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return { b, email: e, me: r.json };
}

/** Linkul din ultimul email trimis către `to`. */
function lastLink(to: string): URL {
  const mail = [...sentMail].reverse().find((m) => m.to === to);
  assert.ok(mail, `niciun email către ${to}`);
  const line = mail.text.split("\n").find((l) => l.startsWith("http"))!;
  return new URL(line);
}

test("înregistrare: cont, organizație cu rol de proprietar, sesiune; email duplicat și parolă slabă respinse", async () => {
  const { b, email: e, me } = await signup();
  assert.equal(me.user.email, e);
  assert.equal(me.user.emailVerified, false);
  assert.equal(me.org.role, "owner");
  assert.equal(me.org.orgName, "Label Test");
  assert.equal((await b.call("GET", "/auth/me")).status, 200);

  const dup = await new Browser().call("POST", "/auth/signup", { name: "Alt", email: e.toUpperCase(), password: PASSWORD, orgName: "Alt Label" });
  assert.equal(dup.status, 409);
  const weak = await new Browser().call("POST", "/auth/signup", { name: "Alt", email: email("x"), password: "scurta", orgName: "Alt Label" });
  assert.equal(weak.status, 400);
});

test("datele cer logare; logare, delogare, parolă greșită", async () => {
  const anon = new Browser();
  assert.equal((await anon.call("GET", "/summary")).status, 401);

  const { b, email: e } = await signup();
  assert.equal((await b.call("GET", "/summary")).status, 200);
  await b.call("POST", "/auth/logout");
  assert.equal((await b.call("GET", "/summary")).status, 401);

  assert.equal((await b.call("POST", "/auth/login", { email: e, password: "gresita-123456" })).status, 401);
  assert.equal((await b.call("POST", "/auth/login", { email: "nimeni@exemplu.ro", password: PASSWORD })).status, 401);
  const ok = await b.call("POST", "/auth/login", { email: ` ${e.toUpperCase()} `, password: PASSWORD });
  assert.equal(ok.status, 200);
  assert.equal((await b.call("GET", "/summary")).status, 200);
});

test("prea multe încercări de logare: 429", async () => {
  const { email: e } = await signup();
  const b = new Browser();
  const codes: number[] = [];
  for (let i = 0; i < 10; i++) codes.push((await b.call("POST", "/auth/login", { email: e, password: "gresita-123456" })).status);
  assert.equal(codes.at(-1), 429);
  assert.ok(codes.slice(0, 8).every((c) => c === 401));
});

test("confirmarea emailului: retrimiterea face un link nou și îl anulează pe cel vechi; linkul folosit nu dă eroare", async () => {
  const { b, email: e } = await signup();
  const first = lastLink(e).searchParams.get("token");
  const mails = sentMail.filter((m) => m.to === e).length;
  assert.deepEqual((await b.call("POST", "/auth/resend-verification")).json, { sent: true });
  assert.equal(sentMail.filter((m) => m.to === e).length, mails + 1, "a plecat un email nou");
  const token = lastLink(e).searchParams.get("token");
  assert.notEqual(token, first);
  assert.equal((await b.call("POST", "/auth/verify-email", { token: first })).status, 400, "linkul vechi nu mai merge");

  assert.equal((await b.call("POST", "/auth/verify-email", { token })).status, 200);
  assert.equal((await b.call("GET", "/auth/me")).json.user.emailVerified, true);
  // a doua deschidere a aceluiași link (alt tab, StrictMode în dev): tot reușită, nu „link folosit”
  assert.equal((await b.call("POST", "/auth/verify-email", { token })).status, 200);
  // deja confirmat: nu mai pleacă nimic, iar răspunsul o spune
  assert.deepEqual((await b.call("POST", "/auth/resend-verification")).json, { sent: false });
  assert.equal((await b.call("POST", "/auth/verify-email", { token: "inventat" })).status, 400);
});

test("parolă uitată: același răspuns pentru orice email; resetarea închide sesiunile, linkul merge o dată", async () => {
  const { b, email: e } = await signup();
  const anon = new Browser();
  assert.equal((await anon.call("POST", "/auth/forgot-password", { email: "nimeni@exemplu.ro" })).status, 200);
  assert.equal((await anon.call("POST", "/auth/forgot-password", { email: e })).status, 200);
  const token = lastLink(e).searchParams.get("token");
  assert.match(lastLink(e).pathname, /resetare-parola/);

  assert.equal((await anon.call("POST", "/auth/reset-password", { token, password: "scurta" })).status, 400);
  assert.equal((await anon.call("POST", "/auth/reset-password", { token, password: "alta-parola-456" })).status, 200);
  assert.equal((await anon.call("POST", "/auth/reset-password", { token, password: "a-treia-parola-789" })).status, 400);
  assert.equal((await b.call("GET", "/summary")).status, 401, "sesiunea veche e închisă");
  assert.equal((await b.call("POST", "/auth/login", { email: e, password: PASSWORD })).status, 401);
  assert.equal((await b.call("POST", "/auth/login", { email: e, password: "alta-parola-456" })).status, 200);
});

test("schimbarea parolei închide celelalte sesiuni, nu pe cea curentă", async () => {
  const { b, email: e } = await signup();
  const other = new Browser();
  await other.call("POST", "/auth/login", { email: e, password: PASSWORD });
  assert.equal((await b.call("GET", "/account/sessions")).json.length, 2);
  assert.equal((await b.call("POST", "/account/password", { currentPassword: "gresita-123456", newPassword: "noua-parola-1234" })).status, 403);
  assert.equal((await b.call("POST", "/account/password", { currentPassword: PASSWORD, newPassword: "noua-parola-1234" })).status, 200);
  assert.equal((await b.call("GET", "/summary")).status, 200);
  assert.equal((await other.call("GET", "/summary")).status, 401);
});

test("schimbarea emailului: cere parola, se confirmă din noua adresă", async () => {
  const { b, email: e } = await signup();
  const nou = email("nou");
  assert.equal((await b.call("POST", "/account/email", { email: nou, password: "gresita-123456" })).status, 403);
  assert.equal((await b.call("POST", "/account/email", { email: nou, password: PASSWORD })).status, 200);
  const link = lastLink(nou);
  assert.equal((await b.call("POST", "/auth/verify-email", { token: link.searchParams.get("token"), change: true })).status, 200);
  const me = (await b.call("GET", "/auth/me")).json;
  assert.equal(me.user.email, nou);
  assert.equal(me.user.emailVerified, true);
  assert.ok(sentMail.some((m) => m.to === e && /s-a schimbat/.test(m.subject)), "vechea adresă e anunțată");
});

test("organizațiile își văd doar datele lor", async () => {
  const a = await signup("a", "Label A");
  const b = await signup("b", "Label B");
  const csv = "isrc,title,artists\nROAAA2500001,Piesa A,Artist A\n";
  const imp = await a.b.call("POST", "/catalog/import", csv, { "content-type": "text/csv" });
  assert.equal(imp.status, 200, JSON.stringify(imp.json));
  assert.equal((await a.b.call("GET", "/catalog")).json.length, 1);
  assert.equal((await b.b.call("GET", "/catalog")).json.length, 0);
  await a.b.call("PUT", "/assumptions", { currency: "RON", perHour: {}, perPlay: {}, spread: [1, 1], defaultPerformerShare: 0.5 });
  assert.equal((await a.b.call("GET", "/assumptions")).json.currency, "RON");
  assert.notEqual((await b.b.call("GET", "/assumptions")).json.currency, "RON");
});

test("invitație de artist: cont nou din link, vede doar artistul lui, nu poate scana sau administra", async () => {
  const owner = await signup("owner", "Label Inv");
  await owner.b.call("POST", "/catalog/import", "isrc,title,artists\nROBBB2500001,Una,Irina Rimes\nROBBB2500002,Alta,INNA\n", { "content-type": "text/csv" });
  const artistEmail = email("artist");
  const inv = await owner.b.call("POST", "/org/invites", { email: artistEmail, role: "artist", artistName: "Irina Rimes" });
  assert.equal(inv.status, 201, JSON.stringify(inv.json));
  const token = lastLink(artistEmail).searchParams.get("token")!;

  const artist = new Browser();
  const info = await artist.call("GET", `/auth/invites/${token}`);
  assert.equal(info.json.orgName, "Label Inv");
  assert.equal(info.json.hasAccount, false);
  const acc = await artist.call("POST", "/auth/invites/accept", { token, name: "Irina", password: PASSWORD });
  assert.equal(acc.status, 200, JSON.stringify(acc.json));
  assert.equal(acc.json.org.role, "artist");
  assert.equal(acc.json.user.emailVerified, true);
  assert.equal((await artist.call("POST", "/auth/invites/accept", { token, name: "Irina", password: PASSWORD })).status, 404, "o singură dată");

  assert.deepEqual((await artist.call("GET", "/artists")).json, ["Irina Rimes"]);
  assert.deepEqual((await artist.call("GET", "/catalog?artist=INNA")).json.map((t: { title: string }) => t.title), ["Una"]);
  assert.equal((await artist.call("GET", "/summary?artist=INNA")).json.artist, "Irina Rimes");
  assert.equal((await artist.call("POST", "/scan", {})).status, 403);
  assert.equal((await artist.call("POST", "/reset")).status, 403);
  assert.equal((await artist.call("POST", "/org/invites", { email: email("x"), role: "member" })).status, 403);
  const org = (await artist.call("GET", "/org")).json;
  assert.equal(org.invites.length, 0);
  assert.ok(org.members.every((m: { email: string }) => m.email === ""));
});

test("roluri: administratorul nu dă rolul de administrator; proprietarul nu pleacă; transfer; ștergerea contului", async () => {
  const owner = await signup("own", "Label Roluri");
  const adminEmail = email("adm");
  await owner.b.call("POST", "/org/invites", { email: adminEmail, role: "admin" });
  const admin = new Browser();
  await admin.call("POST", "/auth/invites/accept", { token: lastLink(adminEmail).searchParams.get("token"), name: "Adi Min", password: PASSWORD });

  assert.equal((await admin.call("POST", "/org/invites", { email: email("y"), role: "admin" })).status, 403);
  const memEmail = email("mem");
  assert.equal((await admin.call("POST", "/org/invites", { email: memEmail, role: "member" })).status, 201);
  const member = new Browser();
  await member.call("POST", "/auth/invites/accept", { token: lastLink(memEmail).searchParams.get("token"), name: "Mem Bru", password: PASSWORD });
  assert.equal((await member.call("POST", "/org/invites", { email: email("z"), role: "member" })).status, 403);
  assert.equal((await member.call("POST", "/reset")).status, 403, "doar administratorii resetează datele");

  const org = (await owner.b.call("GET", "/org")).json;
  const ownerId = org.members.find((m: { role: string }) => m.role === "owner").userId;
  const adminId = org.members.find((m: { role: string }) => m.role === "admin").userId;
  assert.equal((await admin.call("PATCH", `/org/members/${ownerId}`, { role: "member" })).status, 403);
  assert.equal((await owner.b.call("DELETE", "/org/members/me")).status, 400);
  assert.equal((await owner.b.call("DELETE", "/account", { password: PASSWORD })).status, 409);

  assert.equal((await owner.b.call("POST", "/org/transfer", { userId: adminId, password: PASSWORD })).status, 200);
  assert.equal((await admin.call("GET", "/auth/me")).json.org.role, "owner");
  assert.equal((await owner.b.call("GET", "/auth/me")).json.org.role, "admin");
  assert.equal((await owner.b.call("DELETE", "/account", { password: PASSWORD })).status, 200);
  assert.equal((await owner.b.call("GET", "/auth/me")).status, 401);
  assert.equal((await admin.call("GET", "/org")).json.members.length, 2);
  assert.ok((await admin.call("GET", "/org/audit")).json.some((a: { action: string }) => a.action === "ownership_transferred"));
});

test("invitație pentru un cont existent: trebuie logat cu acea adresă", async () => {
  const owner = await signup("o", "Label Existent");
  const other = await signup("p", "Label Propriu");
  await owner.b.call("POST", "/org/invites", { email: other.email, role: "member" });
  const token = lastLink(other.email).searchParams.get("token");
  assert.equal((await new Browser().call("POST", "/auth/invites/accept", { token })).status, 409);
  assert.equal((await owner.b.call("POST", "/auth/invites/accept", { token })).status, 403, "alt cont logat");
  const ok = await other.b.call("POST", "/auth/invites/accept", { token });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.org.orgName, "Label Existent");
  assert.equal(ok.json.orgs.length, 2);
  const sw = await other.b.call("POST", "/orgs/switch", { orgId: ok.json.orgs.find((o: { orgName: string }) => o.orgName === "Label Propriu").orgId });
  assert.equal(sw.json.org.orgName, "Label Propriu");
});

test("ștergerea organizației cere numele exact și parola", async () => {
  const { b } = await signup("del", "De Șters");
  assert.equal((await b.call("DELETE", "/org", { password: PASSWORD, confirmName: "alt nume" })).status, 400);
  assert.equal((await b.call("DELETE", "/org", { password: PASSWORD, confirmName: "De Șters" })).status, 200);
  const me = (await b.call("GET", "/auth/me")).json;
  assert.equal(me.org, undefined);
  assert.equal((await b.call("GET", "/summary")).json.code, "no_org");
  const created = await b.call("POST", "/orgs", { name: "Noul Label" });
  assert.equal(created.json.org.orgName, "Noul Label");
});

test("CSRF: o cerere din alt site e refuzată", async () => {
  const { b } = await signup();
  const r = await b.call("POST", "/reset", undefined, { origin: "https://rau.example", host: "localhost:5173" });
  assert.equal(r.status, 403);
  const ok = await b.call("POST", "/reset", undefined, { origin: "http://localhost:5173", host: "localhost:5173" });
  assert.equal(ok.status, 200);
});

test("datele doar cât e nevoie: IP-ul din jurnal dispare după 90 de zile, jurnalul după 2 ani", async () => {
  const { run, all } = await import("../src/db.js");
  const { purgeExpired } = await import("../src/auth/service.js");
  const day = 86_400_000;
  const at = new Date("2027-06-01T00:00:00Z");
  const ago = (d: number) => new Date(at.getTime() - d * day).toISOString();
  run("INSERT INTO audit_log (action, ip, at) VALUES ('test.nou', '10.0.0.1', ?)", ago(10));
  run("INSERT INTO audit_log (action, ip, at) VALUES ('test.vechi', '10.0.0.2', ?)", ago(120));
  run("INSERT INTO audit_log (action, ip, at) VALUES ('test.foarte-vechi', '10.0.0.3', ?)", ago(800));
  purgeExpired(at);
  const rows = all<{ action: string; ip: string | null }>("SELECT action, ip FROM audit_log WHERE action LIKE 'test.%' ORDER BY action").map((r) => ({ ...r }));
  assert.deepEqual(rows, [
    { action: "test.nou", ip: "10.0.0.1" },
    { action: "test.vechi", ip: null },
  ]);
});
