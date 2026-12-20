import { demoMode } from "../config.js";
import { all, one, run, tx } from "../db.js";
import { forgetOrg } from "../store.js";
import type { AccountUser, AuditEntry, InviteInfo, Me, OrgDetails, OrgInvite, OrgMember, OrgMembership, Role, SessionInfo } from "../types.js";
import { burnPasswordCheck, hashPassword, newId, newToken, tokenHash, verifyPassword } from "./crypto.js";
import { appUrl, mails, sendMail } from "./mailer.js";

// Tot ce ține de conturi: înregistrare, logare, sesiuni, email, parolă, organizații, membri, invitații.
// Rutele HTTP sunt în routes.ts; aici doar regulile și baza de date.

export class AuthError extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 429,
    message: string,
    public code = "error",
  ) {
    super(message);
  }
}

const HOUR = 3600_000;
const DAY = 24 * HOUR;
export const SESSION_DAYS = 30;
const TTL = { verify_email: 48 * HOUR, reset_password: HOUR, change_email: DAY, invite: 7 * DAY };

export const ROLE_LABEL: Record<Role, string> = { owner: "proprietar", admin: "administrator", member: "membru", artist: "artist" };

const now = () => new Date().toISOString();
const later = (ms: number) => new Date(Date.now() + ms).toISOString();

export interface RequestMeta {
  ip?: string;
  userAgent?: string;
}

// ——— validare ———

export function normEmail(raw: unknown): string {
  const email = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new AuthError(400, "adresa de email nu e validă");
  return email;
}

function cleanName(raw: unknown, what = "numele"): string {
  const name = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if (name.length < 2 || name.length > 100) throw new AuthError(400, `${what}: între 2 și 100 de caractere`);
  return name;
}

export const PASSWORD_MIN = 10;
function checkPassword(raw: unknown, email?: string): string {
  const pw = typeof raw === "string" ? raw : "";
  if (pw.length < PASSWORD_MIN) throw new AuthError(400, `parola: cel puțin ${PASSWORD_MIN} caractere`);
  if (pw.length > 200) throw new AuthError(400, "parola: cel mult 200 de caractere");
  if (email && pw.toLowerCase().includes(email.split("@")[0]) && email.split("@")[0].length >= 4) {
    throw new AuthError(400, "parola nu poate conține adresa de email");
  }
  return pw;
}

function checkRole(raw: unknown): Exclude<Role, "owner"> {
  if (raw === "admin" || raw === "member" || raw === "artist") return raw;
  throw new AuthError(400, "rol necunoscut (admin, member sau artist)");
}

function artistFor(role: Role, raw: unknown): string | undefined {
  if (role !== "artist") return undefined;
  return cleanName(raw, "numele de artist");
}

// ——— rânduri din baza de date ———

interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  email_verified_at: string | null;
  created_at: string;
}

interface MembershipRow {
  org_id: string;
  org_name: string;
  role: Role;
  artist_name: string | null;
}

const toUser = (u: UserRow): AccountUser => ({
  id: u.id,
  email: u.email,
  name: u.name,
  emailVerified: !!u.email_verified_at,
  createdAt: u.created_at,
});

const toMembership = (m: MembershipRow): OrgMembership => ({
  orgId: m.org_id,
  orgName: m.org_name,
  role: m.role,
  artistName: m.artist_name ?? undefined,
});

function userById(id: string): UserRow {
  const u = one<UserRow>("SELECT * FROM users WHERE id = ?", id);
  if (!u) throw new AuthError(401, "contul nu mai există", "no_session");
  return u;
}

export function membershipsOf(userId: string): OrgMembership[] {
  return all<MembershipRow>(
    `SELECT m.org_id, o.name AS org_name, m.role, m.artist_name
     FROM memberships m JOIN organizations o ON o.id = m.org_id
     WHERE m.user_id = ? ORDER BY m.created_at`,
    userId,
  ).map(toMembership);
}

function membership(orgId: string, userId: string): OrgMembership | undefined {
  const m = one<MembershipRow>(
    `SELECT m.org_id, o.name AS org_name, m.role, m.artist_name
     FROM memberships m JOIN organizations o ON o.id = m.org_id WHERE m.org_id = ? AND m.user_id = ?`,
    orgId,
    userId,
  );
  return m && toMembership(m);
}

export function audit(orgId: string | undefined, userId: string | undefined, action: string, detail?: string, ip?: string) {
  run("INSERT INTO audit_log (org_id, user_id, action, detail, ip, at) VALUES (?, ?, ?, ?, ?, ?)", orgId, userId, action, detail, ip, now());
}

// ——— sesiuni ———

export interface AuthContext {
  user: AccountUser;
  sessionId: string;
  org?: OrgMembership;
  /** cookie-ul trebuie trimis din nou (expirarea s-a prelungit) */
  renewed: boolean;
}

function createSession(userId: string, orgId: string | undefined, meta: RequestMeta): string {
  const { token, hash } = newToken();
  const t = now();
  run(
    `INSERT INTO sessions (id, token_hash, user_id, org_id, created_at, last_seen_at, expires_at, user_agent, ip)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId("ses"),
    hash,
    userId,
    orgId,
    t,
    t,
    later(SESSION_DAYS * DAY),
    meta.userAgent?.slice(0, 300),
    meta.ip,
  );
  return token;
}

/** Sesiunea din cookie: utilizatorul și organizația activă. Expirarea se prelungește cel mult o dată pe oră. */
export function sessionFromToken(token: string | undefined): AuthContext | undefined {
  if (!token || token.length > 100) return undefined;
  const s = one<{ id: string; user_id: string; org_id: string | null; expires_at: string; last_seen_at: string }>(
    "SELECT id, user_id, org_id, expires_at, last_seen_at FROM sessions WHERE token_hash = ?",
    tokenHash(token),
  );
  if (!s) return undefined;
  if (s.expires_at < now()) {
    run("DELETE FROM sessions WHERE id = ?", s.id);
    return undefined;
  }
  const u = one<UserRow>("SELECT * FROM users WHERE id = ?", s.user_id);
  if (!u) return undefined;
  // organizația activă: cea din sesiune, dacă utilizatorul e încă membru; altfel prima lui
  let org = s.org_id ? membership(s.org_id, u.id) : undefined;
  if (!org) {
    org = membershipsOf(u.id)[0];
    run("UPDATE sessions SET org_id = ? WHERE id = ?", org?.orgId, s.id);
  }
  const renewed = Date.now() - Date.parse(s.last_seen_at) > HOUR;
  if (renewed) run("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?", now(), later(SESSION_DAYS * DAY), s.id);
  return { user: toUser(u), sessionId: s.id, org, renewed };
}

export function me(ctx: AuthContext): Me {
  return { user: ctx.user, org: ctx.org, orgs: membershipsOf(ctx.user.id), demo: demoMode() };
}

export function logout(sessionId: string) {
  run("DELETE FROM sessions WHERE id = ?", sessionId);
}

export function listSessions(userId: string, currentId: string): SessionInfo[] {
  return all<{ id: string; created_at: string; last_seen_at: string; user_agent: string | null; ip: string | null }>(
    "SELECT id, created_at, last_seen_at, user_agent, ip FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY last_seen_at DESC",
    userId,
    now(),
  ).map((s) => ({
    id: s.id,
    current: s.id === currentId,
    createdAt: s.created_at,
    lastSeenAt: s.last_seen_at,
    userAgent: s.user_agent ?? undefined,
    ip: s.ip ?? undefined,
  }));
}

export function revokeSession(userId: string, id: string) {
  if (run("DELETE FROM sessions WHERE id = ? AND user_id = ?", id, userId) === 0) throw new AuthError(404, "sesiunea nu există");
}

export function revokeOtherSessions(userId: string, keepId: string): number {
  return run("DELETE FROM sessions WHERE user_id = ? AND id != ?", userId, keepId);
}

// ——— tokenuri de o singură folosință (email, parolă) ———

type TokenKind = "verify_email" | "reset_password" | "change_email";

function issueToken(kind: TokenKind, userId: string, email?: string): string {
  // un singur link valabil de fiecare fel: cel vechi nu mai merge
  run("DELETE FROM tokens WHERE user_id = ? AND kind = ? AND used_at IS NULL", userId, kind);
  const { token, hash } = newToken();
  run(
    "INSERT INTO tokens (token_hash, kind, user_id, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
    hash,
    kind,
    userId,
    email,
    now(),
    later(TTL[kind]),
  );
  return token;
}

/**
 * Linkul din email, folosit o singură dată. `alreadyDone` spune dacă un link deja folosit și-a făcut efectul
 * (ex. emailul e confirmat): atunci a doua deschidere (alt tab, browserul care reîncarcă) nu e o eroare.
 */
function useToken(
  kind: TokenKind,
  token: unknown,
  alreadyDone?: (t: { user_id: string; email: string | null }) => boolean,
): { user_id: string; email: string | null; repeat?: boolean } {
  const t = typeof token === "string" && token.length < 100 ? one<{ user_id: string; email: string | null; expires_at: string; used_at: string | null }>(
    "SELECT user_id, email, expires_at, used_at FROM tokens WHERE token_hash = ? AND kind = ?",
    tokenHash(token),
    kind,
  ) : undefined;
  if (t?.used_at && alreadyDone?.(t)) return { ...t, repeat: true };
  if (!t || t.used_at) throw new AuthError(400, "linkul nu e valid sau a fost deja folosit", "bad_token");
  if (t.expires_at < now()) throw new AuthError(400, "linkul a expirat; cere unul nou", "expired_token");
  run("UPDATE tokens SET used_at = ? WHERE token_hash = ?", now(), tokenHash(token as string));
  return t;
}

// ——— înregistrare, logare ———

export async function signup(
  body: { name?: unknown; email?: unknown; password?: unknown; orgName?: unknown },
  meta: RequestMeta,
): Promise<{ token: string; userId: string }> {
  const name = cleanName(body.name);
  const email = normEmail(body.email);
  const password = checkPassword(body.password, email);
  const orgName = cleanName(body.orgName ?? name, "numele organizației");
  const hash = await hashPassword(password);
  return tx(() => {
    if (one("SELECT 1 FROM users WHERE email = ?", email)) throw new AuthError(409, "există deja un cont cu acest email", "email_taken");
    const userId = newId("usr");
    const orgId = newId("org");
    const t = now();
    run("INSERT INTO users (id, email, name, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)", userId, email, name, hash, t, t);
    run("INSERT INTO organizations (id, name, created_at) VALUES (?, ?, ?)", orgId, orgName, t);
    run("INSERT INTO memberships (org_id, user_id, role, created_at) VALUES (?, ?, 'owner', ?)", orgId, userId, t);
    audit(orgId, userId, "signup", email, meta.ip);
    sendVerification(userId);
    return { token: createSession(userId, orgId, meta), userId };
  });
}

export async function login(body: { email?: unknown; password?: unknown }, meta: RequestMeta): Promise<string> {
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const u = email ? one<UserRow>("SELECT * FROM users WHERE email = ?", email) : undefined;
  if (!u) {
    await burnPasswordCheck(password);
    throw new AuthError(401, "email sau parolă greșită", "bad_credentials");
  }
  if (!(await verifyPassword(password, u.password_hash))) {
    audit(undefined, u.id, "login_failed", undefined, meta.ip);
    throw new AuthError(401, "email sau parolă greșită", "bad_credentials");
  }
  audit(undefined, u.id, "login", undefined, meta.ip);
  return createSession(u.id, membershipsOf(u.id)[0]?.orgId, meta);
}

// ——— email ———

/** Trimite linkul de confirmare. Întoarce false dacă emailul e deja confirmat (nu mai pleacă nimic). */
export function sendVerification(userId: string): boolean {
  const u = userById(userId);
  if (u.email_verified_at) return false;
  const token = issueToken("verify_email", u.id, u.email);
  sendMail(mails.verify(u.email, u.name, appUrl(`/confirmare-email?token=${token}`)));
  return true;
}

export function verifyEmail(token: unknown) {
  const t = useToken("verify_email", token, (t) => {
    const u = one<UserRow>("SELECT * FROM users WHERE id = ?", t.user_id);
    return !!u?.email_verified_at && (!t.email || t.email === u.email);
  });
  if (t.repeat) return;
  const u = userById(t.user_id);
  // linkul e pentru adresa de atunci; dacă între timp s-a schimbat, nu confirmă noua adresă
  if (t.email && t.email !== u.email) throw new AuthError(400, "linkul e pentru o adresă veche", "bad_token");
  run("UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?), updated_at = ? WHERE id = ?", now(), now(), u.id);
}

export async function requestEmailChange(userId: string, body: { email?: unknown; password?: unknown }) {
  const u = userById(userId);
  if (!(await verifyPassword(typeof body.password === "string" ? body.password : "", u.password_hash))) {
    throw new AuthError(403, "parola nu e corectă", "bad_password");
  }
  const email = normEmail(body.email);
  if (email === u.email) throw new AuthError(400, "e deja adresa contului");
  if (one("SELECT 1 FROM users WHERE email = ?", email)) throw new AuthError(409, "există deja un cont cu acest email", "email_taken");
  const token = issueToken("change_email", u.id, email);
  sendMail(mails.changeEmail(email, u.name, appUrl(`/confirmare-email?token=${token}&change=1`)));
}

export function confirmEmailChange(token: unknown) {
  tx(() => {
    const t = useToken("change_email", token, (t) => one<UserRow>("SELECT * FROM users WHERE id = ?", t.user_id)?.email === t.email);
    if (t.repeat) return;
    const u = userById(t.user_id);
    const email = t.email!;
    if (one("SELECT 1 FROM users WHERE email = ? AND id != ?", email, u.id)) throw new AuthError(409, "există deja un cont cu acest email", "email_taken");
    run("UPDATE users SET email = ?, email_verified_at = ?, updated_at = ? WHERE id = ?", email, now(), now(), u.id);
    audit(undefined, u.id, "email_changed", `${u.email} → ${email}`);
    sendMail(mails.emailChanged(u.email, u.name, email));
  });
}

// ——— parolă ———

/** Trimite linkul de resetare dacă există contul. Răspunsul e același oricum, ca să nu se afle cine are cont. */
export function forgotPassword(body: { email?: unknown }) {
  let email: string;
  try {
    email = normEmail(body.email);
  } catch {
    return;
  }
  const u = one<UserRow>("SELECT * FROM users WHERE email = ?", email);
  if (!u) return;
  const token = issueToken("reset_password", u.id);
  sendMail(mails.reset(u.email, u.name, appUrl(`/resetare-parola?token=${token}`)));
}

/** Parolă nouă din linkul de resetare. Toate sesiunile se închid; emailul e considerat confirmat (linkul a ajuns acolo). */
export async function resetPassword(body: { token?: unknown; password?: unknown }, meta: RequestMeta) {
  const peek = typeof body.token === "string" ? one<{ user_id: string }>("SELECT user_id FROM tokens WHERE token_hash = ? AND kind = 'reset_password'", tokenHash(body.token)) : undefined;
  const email = peek ? one<{ email: string }>("SELECT email FROM users WHERE id = ?", peek.user_id)?.email : undefined;
  const password = checkPassword(body.password, email);
  const hash = await hashPassword(password);
  tx(() => {
    const t = useToken("reset_password", body.token);
    run("UPDATE users SET password_hash = ?, email_verified_at = COALESCE(email_verified_at, ?), updated_at = ? WHERE id = ?", hash, now(), now(), t.user_id);
    run("DELETE FROM sessions WHERE user_id = ?", t.user_id);
    run("DELETE FROM tokens WHERE user_id = ? AND kind = 'reset_password'", t.user_id);
    audit(undefined, t.user_id, "password_reset", undefined, meta.ip);
  });
}

export async function changePassword(userId: string, sessionId: string, body: { currentPassword?: unknown; newPassword?: unknown }) {
  const u = userById(userId);
  if (!(await verifyPassword(typeof body.currentPassword === "string" ? body.currentPassword : "", u.password_hash))) {
    throw new AuthError(403, "parola actuală nu e corectă", "bad_password");
  }
  const hash = await hashPassword(checkPassword(body.newPassword, u.email));
  run("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?", hash, now(), userId);
  revokeOtherSessions(userId, sessionId);
  audit(undefined, userId, "password_changed");
  sendMail(mails.passwordChanged(u.email, u.name));
}

export function updateProfile(userId: string, body: { name?: unknown }): AccountUser {
  run("UPDATE users SET name = ?, updated_at = ? WHERE id = ?", cleanName(body.name), now(), userId);
  return toUser(userById(userId));
}

// ——— ștergerea contului și exportul datelor (GDPR) ———

export async function deleteAccount(userId: string, body: { password?: unknown }) {
  const u = userById(userId);
  if (!(await verifyPassword(typeof body.password === "string" ? body.password : "", u.password_hash))) {
    throw new AuthError(403, "parola nu e corectă", "bad_password");
  }
  tx(() => {
    for (const m of membershipsOf(userId)) {
      if (m.role !== "owner") continue;
      const others = one<{ n: number }>("SELECT COUNT(*) AS n FROM memberships WHERE org_id = ? AND user_id != ?", m.orgId, userId)!.n;
      if (others > 0) {
        throw new AuthError(409, `ești proprietarul organizației „${m.orgName}”, care mai are membri: transferă-o întâi altcuiva`, "owner_with_members");
      }
      run("DELETE FROM organizations WHERE id = ?", m.orgId);
      forgetOrg(m.orgId);
    }
    run("DELETE FROM users WHERE id = ?", userId);
  });
}

export function exportAccount(userId: string) {
  const u = userById(userId);
  return {
    exportedAt: now(),
    user: toUser(u),
    organizations: membershipsOf(userId),
    sessions: listSessions(userId, ""),
    activity: all<{ at: string; action: string; detail: string | null; ip: string | null }>(
      "SELECT at, action, detail, ip FROM audit_log WHERE user_id = ? ORDER BY at DESC LIMIT 500",
      userId,
    ),
  };
}

// ——— organizații ———

export function createOrg(userId: string, sessionId: string, body: { name?: unknown }): OrgMembership {
  const name = cleanName(body.name, "numele organizației");
  const orgId = newId("org");
  tx(() => {
    run("INSERT INTO organizations (id, name, created_at) VALUES (?, ?, ?)", orgId, name, now());
    run("INSERT INTO memberships (org_id, user_id, role, created_at) VALUES (?, ?, 'owner', ?)", orgId, userId, now());
    run("UPDATE sessions SET org_id = ? WHERE id = ?", orgId, sessionId);
    audit(orgId, userId, "org_created", name);
  });
  return membership(orgId, userId)!;
}

export function switchOrg(userId: string, sessionId: string, orgId: unknown): OrgMembership {
  const m = typeof orgId === "string" ? membership(orgId, userId) : undefined;
  if (!m) throw new AuthError(404, "nu ești membru în această organizație");
  run("UPDATE sessions SET org_id = ? WHERE id = ?", m.orgId, sessionId);
  return m;
}

export function orgDetails(orgId: string): OrgDetails {
  const o = one<{ id: string; name: string; created_at: string }>("SELECT * FROM organizations WHERE id = ?", orgId);
  if (!o) throw new AuthError(404, "organizația nu există");
  const members = all<{ user_id: string; name: string; email: string; role: Role; artist_name: string | null; created_at: string }>(
    `SELECT m.user_id, u.name, u.email, m.role, m.artist_name, m.created_at
     FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = ?
     ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'member' THEN 2 ELSE 3 END, u.name`,
    orgId,
  ).map((m): OrgMember => ({ userId: m.user_id, name: m.name, email: m.email, role: m.role, artistName: m.artist_name ?? undefined, joinedAt: m.created_at }));
  const invites = all<{ id: string; email: string; role: OrgInvite["role"]; artist_name: string | null; inviter: string | null; created_at: string; expires_at: string }>(
    `SELECT i.id, i.email, i.role, i.artist_name, u.name AS inviter, i.created_at, i.expires_at
     FROM invites i LEFT JOIN users u ON u.id = i.invited_by
     WHERE i.org_id = ? AND i.accepted_at IS NULL AND i.expires_at > ? ORDER BY i.created_at DESC`,
    orgId,
    now(),
  ).map((i): OrgInvite => ({
    id: i.id,
    email: i.email,
    role: i.role,
    artistName: i.artist_name ?? undefined,
    invitedBy: i.inviter ?? undefined,
    createdAt: i.created_at,
    expiresAt: i.expires_at,
  }));
  return { id: o.id, name: o.name, createdAt: o.created_at, members, invites };
}

export function renameOrg(actor: AuthContext, body: { name?: unknown }) {
  requireRole(actor, "admin");
  const name = cleanName(body.name, "numele organizației");
  run("UPDATE organizations SET name = ? WHERE id = ?", name, actor.org!.orgId);
  audit(actor.org!.orgId, actor.user.id, "org_renamed", name);
}

const RANK: Record<Role, number> = { artist: 0, member: 1, admin: 2, owner: 3 };

/** Rolul minim pentru o acțiune. `artist` e cel mai restrâns, `owner` cel mai larg. */
export function requireRole(ctx: AuthContext, min: Role) {
  if (!ctx.org) throw new AuthError(403, "nu ești în nicio organizație", "no_org");
  if (RANK[ctx.org.role] < RANK[min]) throw new AuthError(403, "rolul tău nu permite această acțiune", "forbidden");
}

/** Cine poate da sau lua un rol: proprietarul orice (în afară de proprietar), administratorul doar `member` și `artist`. */
function canAssign(actor: Role, role: Role) {
  return role !== "owner" && (actor === "owner" || (actor === "admin" && (role === "member" || role === "artist")));
}

// ——— invitații ———

export function invite(actor: AuthContext, body: { email?: unknown; role?: unknown; artistName?: unknown }): OrgInvite {
  requireRole(actor, "admin");
  const orgId = actor.org!.orgId;
  const email = normEmail(body.email);
  const role = checkRole(body.role);
  const artistName = artistFor(role, body.artistName);
  if (!canAssign(actor.org!.role, role)) throw new AuthError(403, "doar proprietarul poate invita administratori", "forbidden");
  if (one("SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = ? AND u.email = ?", orgId, email)) {
    throw new AuthError(409, "persoana e deja membră", "already_member");
  }
  const { token, hash } = newToken();
  const id = newId("inv");
  tx(() => {
    // o invitație nouă pentru același email o înlocuiește pe cea veche
    run("DELETE FROM invites WHERE org_id = ? AND email = ? AND accepted_at IS NULL", orgId, email);
    run(
      `INSERT INTO invites (id, org_id, email, role, artist_name, token_hash, invited_by, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      orgId,
      email,
      role,
      artistName,
      hash,
      actor.user.id,
      now(),
      later(TTL.invite),
    );
    audit(orgId, actor.user.id, "invite_sent", `${email} (${role}${artistName ? `: ${artistName}` : ""})`);
  });
  sendMail(mails.invite(email, actor.user.name, actor.org!.orgName, ROLE_LABEL[role], appUrl(`/invitatie?token=${token}`)));
  return orgDetails(orgId).invites.find((i) => i.id === id)!;
}

export function resendInvite(actor: AuthContext, inviteId: string) {
  requireRole(actor, "admin");
  const i = one<{ email: string; role: OrgInvite["role"]; artist_name: string | null }>(
    "SELECT email, role, artist_name FROM invites WHERE id = ? AND org_id = ? AND accepted_at IS NULL",
    inviteId,
    actor.org!.orgId,
  );
  if (!i) throw new AuthError(404, "invitația nu există");
  return invite(actor, { email: i.email, role: i.role, artistName: i.artist_name });
}

export function revokeInvite(actor: AuthContext, inviteId: string) {
  requireRole(actor, "admin");
  if (run("DELETE FROM invites WHERE id = ? AND org_id = ? AND accepted_at IS NULL", inviteId, actor.org!.orgId) === 0) {
    throw new AuthError(404, "invitația nu există");
  }
  audit(actor.org!.orgId, actor.user.id, "invite_revoked", inviteId);
}

interface InviteRow {
  id: string;
  org_id: string;
  org_name: string;
  email: string;
  role: OrgInvite["role"];
  artist_name: string | null;
  inviter: string | null;
  expires_at: string;
  accepted_at: string | null;
}

function inviteByToken(token: unknown): InviteRow {
  const i = typeof token === "string" && token.length < 100 ? one<InviteRow>(
    `SELECT i.id, i.org_id, o.name AS org_name, i.email, i.role, i.artist_name, u.name AS inviter, i.expires_at, i.accepted_at
     FROM invites i JOIN organizations o ON o.id = i.org_id LEFT JOIN users u ON u.id = i.invited_by
     WHERE i.token_hash = ?`,
    tokenHash(token),
  ) : undefined;
  if (!i || i.accepted_at) throw new AuthError(404, "invitația nu e validă sau a fost deja folosită", "bad_token");
  if (i.expires_at < now()) throw new AuthError(400, "invitația a expirat; cere una nouă", "expired_token");
  return i;
}

export function inviteInfo(token: unknown): InviteInfo {
  const i = inviteByToken(token);
  return {
    orgName: i.org_name,
    email: i.email,
    role: i.role,
    artistName: i.artist_name ?? undefined,
    invitedBy: i.inviter ?? undefined,
    hasAccount: !!one("SELECT 1 FROM users WHERE email = ?", i.email),
  };
}

/**
 * Acceptarea invitației. Logat cu adresa invitată → intră în organizație. Fără cont → contul se face acum
 * (emailul e confirmat: invitația a ajuns acolo). Cu cont, dar nelogat → trebuie să se logheze întâi.
 * Întoarce tokenul sesiunii noi, dacă s-a făcut una.
 */
export async function acceptInvite(
  ctx: AuthContext | undefined,
  body: { token?: unknown; name?: unknown; password?: unknown },
  meta: RequestMeta,
): Promise<{ token?: string; orgId: string }> {
  const i = inviteByToken(body.token);
  const join = (userId: string) => {
    if (!membership(i.org_id, userId)) {
      run("INSERT INTO memberships (org_id, user_id, role, artist_name, created_at) VALUES (?, ?, ?, ?, ?)", i.org_id, userId, i.role, i.artist_name, now());
    }
    run("UPDATE invites SET accepted_at = ? WHERE id = ?", now(), i.id);
    run("UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ? AND email = ?", now(), userId, i.email);
    audit(i.org_id, userId, "invite_accepted", `${i.email} (${i.role})`, meta.ip);
  };
  if (ctx) {
    if (ctx.user.email !== i.email) {
      throw new AuthError(403, `invitația e pentru ${i.email}; ești logat cu ${ctx.user.email}`, "wrong_account");
    }
    tx(() => {
      join(ctx.user.id);
      run("UPDATE sessions SET org_id = ? WHERE id = ?", i.org_id, ctx.sessionId);
    });
    return { orgId: i.org_id };
  }
  if (one("SELECT 1 FROM users WHERE email = ?", i.email)) {
    throw new AuthError(409, "ai deja cont cu această adresă: autentifică-te, apoi deschide din nou linkul", "login_required");
  }
  const name = cleanName(body.name);
  const hash = await hashPassword(checkPassword(body.password, i.email));
  return tx(() => {
    const userId = newId("usr");
    run("INSERT INTO users (id, email, name, password_hash, email_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)", userId, i.email, name, hash, now(), now(), now());
    join(userId);
    return { token: createSession(userId, i.org_id, meta), orgId: i.org_id };
  });
}

// ——— membri ———

function memberRole(orgId: string, userId: string): Role {
  const m = membership(orgId, userId);
  if (!m) throw new AuthError(404, "nu e membru al organizației");
  return m.role;
}

export function changeMember(actor: AuthContext, userId: string, body: { role?: unknown; artistName?: unknown }) {
  requireRole(actor, "admin");
  const orgId = actor.org!.orgId;
  if (userId === actor.user.id) throw new AuthError(400, "nu îți poți schimba singur rolul");
  const current = memberRole(orgId, userId);
  const role = checkRole(body.role);
  const artistName = artistFor(role, body.artistName);
  if (!canAssign(actor.org!.role, current) || !canAssign(actor.org!.role, role)) {
    throw new AuthError(403, current === "owner" ? "proprietarul nu poate fi schimbat (doar prin transfer)" : "doar proprietarul poate da sau lua rolul de administrator", "forbidden");
  }
  run("UPDATE memberships SET role = ?, artist_name = ? WHERE org_id = ? AND user_id = ?", role, artistName, orgId, userId);
  audit(orgId, actor.user.id, "member_role_changed", `${userId}: ${current} → ${role}${artistName ? ` (${artistName})` : ""}`);
}

/** Scoate un membru; pe sine = părăsește organizația (proprietarul nu poate, decât după transfer). */
export function removeMember(actor: AuthContext, userId: string) {
  if (!actor.org) throw new AuthError(403, "nu ești în nicio organizație", "no_org");
  const orgId = actor.org.orgId;
  const role = memberRole(orgId, userId);
  if (userId === actor.user.id) {
    if (role === "owner") throw new AuthError(400, "proprietarul nu poate părăsi organizația: transfer-o întâi sau șterge-o");
  } else {
    requireRole(actor, "admin");
    if (!canAssign(actor.org.role, role)) throw new AuthError(403, "nu poți scoate acest membru", "forbidden");
  }
  tx(() => {
    run("DELETE FROM memberships WHERE org_id = ? AND user_id = ?", orgId, userId);
    run("UPDATE sessions SET org_id = NULL WHERE user_id = ? AND org_id = ?", userId, orgId);
    audit(orgId, actor.user.id, userId === actor.user.id ? "member_left" : "member_removed", userId);
  });
}

export async function transferOwnership(actor: AuthContext, body: { userId?: unknown; password?: unknown }) {
  requireRole(actor, "owner");
  const orgId = actor.org!.orgId;
  const target = typeof body.userId === "string" ? body.userId : "";
  if (target === actor.user.id) throw new AuthError(400, "ești deja proprietarul");
  const role = memberRole(orgId, target);
  if (role === "artist") throw new AuthError(400, "un artist nu poate deveni proprietar; schimbă-i întâi rolul");
  if (!(await verifyPassword(typeof body.password === "string" ? body.password : "", userById(actor.user.id).password_hash))) {
    throw new AuthError(403, "parola nu e corectă", "bad_password");
  }
  tx(() => {
    run("UPDATE memberships SET role = 'owner', artist_name = NULL WHERE org_id = ? AND user_id = ?", orgId, target);
    run("UPDATE memberships SET role = 'admin' WHERE org_id = ? AND user_id = ?", orgId, actor.user.id);
    audit(orgId, actor.user.id, "ownership_transferred", target);
  });
}

export async function deleteOrg(actor: AuthContext, body: { password?: unknown; confirmName?: unknown }) {
  requireRole(actor, "owner");
  const org = actor.org!;
  if (typeof body.confirmName !== "string" || body.confirmName.trim() !== org.orgName) {
    throw new AuthError(400, "scrie exact numele organizației ca să confirmi");
  }
  if (!(await verifyPassword(typeof body.password === "string" ? body.password : "", userById(actor.user.id).password_hash))) {
    throw new AuthError(403, "parola nu e corectă", "bad_password");
  }
  run("DELETE FROM organizations WHERE id = ?", org.orgId);
  forgetOrg(org.orgId);
  audit(undefined, actor.user.id, "org_deleted", org.orgName);
}

export function orgAudit(actor: AuthContext): AuditEntry[] {
  requireRole(actor, "admin");
  return all<{ at: string; action: string; name: string | null; detail: string | null }>(
    `SELECT a.at, a.action, u.name, a.detail FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.org_id = ? ORDER BY a.at DESC, a.id DESC LIMIT 200`,
    actor.org!.orgId,
  ).map((a) => ({ at: a.at, action: a.action, user: a.name ?? undefined, detail: a.detail ?? undefined }));
}

/** Câte zile păstrăm IP-ul din jurnalul de activitate (securitate); după aceea rămâne doar acțiunea. */
export const AUDIT_IP_DAYS = 90;
/** Câte zile păstrăm jurnalul de activitate al organizației. */
export const AUDIT_KEEP_DAYS = 730;

/** Curățenie periodică: sesiuni și linkuri expirate; IP-urile și jurnalul vechi (păstrăm datele doar cât e nevoie). */
export function purgeExpired(at = new Date()) {
  const t = at.toISOString();
  const daysAgo = (d: number) => new Date(at.getTime() - d * 86_400_000).toISOString();
  run("DELETE FROM sessions WHERE expires_at < ?", t);
  run("DELETE FROM tokens WHERE expires_at < ? OR used_at IS NOT NULL", t);
  run("DELETE FROM invites WHERE accepted_at IS NULL AND expires_at < ?", t);
  run("UPDATE audit_log SET ip = NULL WHERE ip IS NOT NULL AND at < ?", daysAgo(AUDIT_IP_DAYS));
  run("DELETE FROM audit_log WHERE at < ?", daysAgo(AUDIT_KEEP_DAYS));
}
