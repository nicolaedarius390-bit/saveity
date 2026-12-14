import type { Context, MiddlewareHandler } from "hono";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { syncOrgState, withOrg } from "../store.js";
import * as auth from "./service.js";
import { AuthError, type AuthContext, type RequestMeta } from "./service.js";

// Rutele contului: /api/auth (public: înregistrare, logare, linkuri din email, invitații),
// /api/account (contul meu), /api/org (organizația activă: membri, invitații), /api/orgs (organizațiile mele).

export type Env = { Variables: { auth: AuthContext } };

export const COOKIE = "rr_session";

function secureCookies() {
  return process.env.NODE_ENV === "production" || (process.env.APP_URL ?? "").startsWith("https://");
}

function setSessionCookie(c: Context, token: string) {
  setCookie(c, COOKIE, token, {
    path: "/",
    httpOnly: true,
    sameSite: "Lax",
    secure: secureCookies(),
    maxAge: auth.SESSION_DAYS * 24 * 3600,
  });
}

export function meta(c: Context): RequestMeta {
  const fwd = process.env.TRUST_PROXY === "1" ? c.req.header("x-forwarded-for")?.split(",")[0].trim() : undefined;
  const env = c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined;
  return { ip: fwd ?? env?.incoming?.socket?.remoteAddress, userAgent: c.req.header("user-agent") };
}

async function body(c: Context): Promise<Record<string, unknown>> {
  const b = await c.req.json().catch(() => ({}));
  return b && typeof b === "object" ? (b as Record<string, unknown>) : {};
}

// ——— limită de încercări (în memorie; ajunge pentru un singur proces) ———

const hits = new Map<string, { n: number; reset: number }>();
function limit(key: string, max: number, windowMs: number) {
  const t = Date.now();
  const h = hits.get(key);
  if (!h || h.reset < t) {
    hits.set(key, { n: 1, reset: t + windowMs });
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset < t) hits.delete(k);
    return;
  }
  if (++h.n > max) {
    const min = Math.ceil((h.reset - t) / 60_000);
    throw new AuthError(429, `prea multe încercări; mai încearcă peste ${min} ${min === 1 ? "minut" : "minute"}`, "rate_limited");
  }
}
const MIN15 = 15 * 60_000;
/** Doar pentru teste. */
export function resetRateLimits() {
  hits.clear();
}

/** Erorile contului ies ca JSON { error, code } cu statusul lor. */
export function authErrors(err: Error, c: Context) {
  if (err instanceof AuthError) return c.json({ error: err.message, code: err.code }, err.status);
  return undefined;
}

// ——— protecție ———

/**
 * Cereri care schimbă ceva (POST, PUT, PATCH, DELETE) doar din aceeași origine: browserul trimite `Origin`,
 * care trebuie să fie gazda cererii (prin proxy-ul Vite sau domeniul aplicației) sau APP_URL.
 */
export const sameOrigin: MiddlewareHandler = async (c, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(c.req.method)) return next();
  const origin = c.req.header("origin");
  if (origin) {
    let host: string;
    try {
      host = new URL(origin).host;
    } catch {
      return c.json({ error: "origine invalidă", code: "bad_origin" }, 403);
    }
    const allowed = [c.req.header("host"), c.req.header("x-forwarded-host"), process.env.APP_URL && new URL(process.env.APP_URL).host];
    if (!allowed.includes(host)) return c.json({ error: "cerere din alt site", code: "bad_origin" }, 403);
  } else if (c.req.header("sec-fetch-site") === "cross-site") {
    return c.json({ error: "cerere din alt site", code: "bad_origin" }, 403);
  }
  return next();
};

function session(c: Context): AuthContext | undefined {
  const ctx = auth.sessionFromToken(getCookie(c, COOKIE));
  if (ctx?.renewed) setSessionCookie(c, getCookie(c, COOKIE)!);
  return ctx;
}

/** Contul logat (altfel 401). Pune `auth` pe context. */
export const requireUser: MiddlewareHandler<Env> = async (c, next) => {
  const ctx = session(c);
  if (!ctx) {
    deleteCookie(c, COOKIE, { path: "/" });
    return c.json({ error: "trebuie să te autentifici", code: "no_session" }, 401);
  }
  c.set("auth", ctx);
  return next();
};

/** Contul logat și o organizație activă; restul cererii rulează pe datele organizației. */
export const requireOrg: MiddlewareHandler<Env> = async (c, next) => {
  const ctx = session(c);
  if (!ctx) {
    deleteCookie(c, COOKIE, { path: "/" });
    return c.json({ error: "trebuie să te autentifici", code: "no_session" }, 401);
  }
  if (!ctx.org) return c.json({ error: "contul nu e în nicio organizație", code: "no_org" }, 403);
  c.set("auth", ctx);
  const orgId = ctx.org.orgId;
  return withOrg(orgId, () => {
    // worker-ul poate fi salvat datele între timp (o scanare terminată): copia din memorie se recitește
    syncOrgState(orgId);
    return next();
  });
};

// ——— /api/auth ———

export const authRoutes = new Hono<Env>();

authRoutes.post("/signup", async (c) => {
  const m = meta(c);
  limit(`signup:${m.ip}`, 10, 60 * 60_000);
  const { token } = await auth.signup(await body(c), m);
  setSessionCookie(c, token);
  return c.json(auth.me(auth.sessionFromToken(token)!), 201);
});

authRoutes.post("/login", async (c) => {
  const m = meta(c);
  const b = await body(c);
  limit(`login-ip:${m.ip}`, 30, MIN15);
  limit(`login:${String(b.email ?? "").trim().toLowerCase()}`, 8, MIN15);
  const token = await auth.login(b, m);
  setSessionCookie(c, token);
  return c.json(auth.me(auth.sessionFromToken(token)!));
});

authRoutes.post("/logout", (c) => {
  const ctx = session(c);
  if (ctx) auth.logout(ctx.sessionId);
  deleteCookie(c, COOKIE, { path: "/" });
  return c.json({ ok: true });
});

authRoutes.get("/me", requireUser, (c) => c.json(auth.me(c.get("auth"))));

authRoutes.post("/verify-email", async (c) => {
  limit(`token:${meta(c).ip}`, 30, MIN15);
  const b = await body(c);
  if (b.change) auth.confirmEmailChange(b.token);
  else auth.verifyEmail(b.token);
  return c.json({ ok: true });
});

authRoutes.post("/resend-verification", requireUser, (c) => {
  const ctx = c.get("auth");
  limit(`verify:${ctx.user.id}`, 3, MIN15);
  // deja confirmat (ex. din alt tab): nu pleacă alt email, iar aplicația își reîncarcă contul
  return c.json({ sent: auth.sendVerification(ctx.user.id) });
});

authRoutes.post("/forgot-password", async (c) => {
  const b = await body(c);
  limit(`forgot-ip:${meta(c).ip}`, 10, MIN15);
  limit(`forgot:${String(b.email ?? "").trim().toLowerCase()}`, 3, MIN15);
  auth.forgotPassword(b);
  return c.json({ ok: true });
});

authRoutes.post("/reset-password", async (c) => {
  limit(`token:${meta(c).ip}`, 30, MIN15);
  await auth.resetPassword(await body(c), meta(c));
  deleteCookie(c, COOKIE, { path: "/" });
  return c.json({ ok: true });
});

authRoutes.get("/invites/:token", (c) => {
  limit(`token:${meta(c).ip}`, 60, MIN15);
  return c.json(auth.inviteInfo(c.req.param("token")));
});

authRoutes.post("/invites/accept", async (c) => {
  limit(`token:${meta(c).ip}`, 30, MIN15);
  const result = await auth.acceptInvite(session(c), await body(c), meta(c));
  if (result.token) setSessionCookie(c, result.token);
  return c.json(auth.me(auth.sessionFromToken(result.token ?? getCookie(c, COOKIE))!));
});

// ——— /api/account ———

export const accountRoutes = new Hono<Env>();
accountRoutes.use("*", requireUser);

accountRoutes.patch("/", async (c) => c.json(auth.updateProfile(c.get("auth").user.id, await body(c))));

accountRoutes.post("/password", async (c) => {
  const ctx = c.get("auth");
  limit(`password:${ctx.user.id}`, 10, MIN15);
  await auth.changePassword(ctx.user.id, ctx.sessionId, await body(c));
  return c.json({ ok: true });
});

accountRoutes.post("/email", async (c) => {
  const ctx = c.get("auth");
  limit(`email:${ctx.user.id}`, 5, MIN15);
  await auth.requestEmailChange(ctx.user.id, await body(c));
  return c.json({ ok: true });
});

accountRoutes.get("/sessions", (c) => c.json(auth.listSessions(c.get("auth").user.id, c.get("auth").sessionId)));
accountRoutes.delete("/sessions/:id", (c) => {
  auth.revokeSession(c.get("auth").user.id, c.req.param("id"));
  return c.json({ ok: true });
});
accountRoutes.post("/sessions/revoke-others", (c) => c.json({ closed: auth.revokeOtherSessions(c.get("auth").user.id, c.get("auth").sessionId) }));

accountRoutes.get("/export", (c) =>
  c.body(JSON.stringify(auth.exportAccount(c.get("auth").user.id), null, 2), 200, {
    "content-type": "application/json; charset=utf-8",
    "content-disposition": 'attachment; filename="saveity-cont.json"',
  }),
);

accountRoutes.delete("/", async (c) => {
  const ctx = c.get("auth");
  limit(`delete:${ctx.user.id}`, 5, MIN15);
  await auth.deleteAccount(ctx.user.id, await body(c));
  deleteCookie(c, COOKIE, { path: "/" });
  return c.json({ ok: true });
});

// ——— /api/orgs (organizațiile mele) ———

export const orgsRoutes = new Hono<Env>();
orgsRoutes.use("*", requireUser);

orgsRoutes.post("/", async (c) => {
  const ctx = c.get("auth");
  auth.createOrg(ctx.user.id, ctx.sessionId, await body(c));
  return c.json(auth.me(auth.sessionFromToken(getCookie(c, COOKIE))!), 201);
});

orgsRoutes.post("/switch", async (c) => {
  const ctx = c.get("auth");
  auth.switchOrg(ctx.user.id, ctx.sessionId, (await body(c)).orgId);
  return c.json(auth.me(auth.sessionFromToken(getCookie(c, COOKIE))!));
});

// ——— /api/org (organizația activă) ———

export const orgRoutes = new Hono<Env>();
orgRoutes.use("*", requireUser);
orgRoutes.use("*", async (c, next) => {
  if (!c.get("auth").org) return c.json({ error: "contul nu e în nicio organizație", code: "no_org" }, 403);
  return next();
});

orgRoutes.get("/", (c) => {
  const ctx = c.get("auth");
  const d = auth.orgDetails(ctx.org!.orgId);
  // artiștii nu văd invitațiile și emailurile celorlalți
  if (ctx.org!.role === "artist") return c.json({ ...d, invites: [], members: d.members.map((m) => ({ ...m, email: "" })) });
  return c.json(d);
});

orgRoutes.patch("/", async (c) => {
  auth.renameOrg(c.get("auth"), await body(c));
  return c.json(auth.orgDetails(c.get("auth").org!.orgId));
});

orgRoutes.delete("/", async (c) => {
  const ctx = c.get("auth");
  limit(`delete-org:${ctx.user.id}`, 5, MIN15);
  await auth.deleteOrg(ctx, await body(c));
  return c.json({ ok: true });
});

orgRoutes.post("/invites", async (c) => {
  const ctx = c.get("auth");
  limit(`invite:${ctx.user.id}`, 30, 60 * 60_000);
  return c.json(auth.invite(ctx, await body(c)), 201);
});
orgRoutes.post("/invites/:id/resend", (c) => {
  const ctx = c.get("auth");
  limit(`invite:${ctx.user.id}`, 30, 60 * 60_000);
  return c.json(auth.resendInvite(ctx, c.req.param("id")));
});
orgRoutes.delete("/invites/:id", (c) => {
  auth.revokeInvite(c.get("auth"), c.req.param("id"));
  return c.json({ ok: true });
});

orgRoutes.patch("/members/:userId", async (c) => {
  auth.changeMember(c.get("auth"), c.req.param("userId"), await body(c));
  return c.json(auth.orgDetails(c.get("auth").org!.orgId));
});
orgRoutes.delete("/members/:userId", (c) => {
  const ctx = c.get("auth");
  const id = c.req.param("userId") === "me" ? ctx.user.id : c.req.param("userId");
  auth.removeMember(ctx, id);
  return c.json({ ok: true });
});
orgRoutes.post("/transfer", async (c) => {
  await auth.transferOwnership(c.get("auth"), await body(c));
  return c.json(auth.orgDetails(c.get("auth").org!.orgId));
});

orgRoutes.get("/audit", (c) => c.json(auth.orgAudit(c.get("auth"))));
