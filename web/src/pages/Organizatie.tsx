import { useEffect, useState } from "react";
import { accounts, api, ROLE_LABEL, type AuditEntry, type OrgDetails, type OrgInvite, type OrgMember } from "../api";
import { hasRole, useAuth } from "../auth";
import { Field, fmtDate } from "../components/forms";
import { Section, useForm } from "./Cont";

// Organizația activă: nume, membri și roluri, invitații, jurnal, transfer, ștergere.

type AssignRole = OrgInvite["role"];

const ROLE_HELP: Record<AssignRole, string> = {
  admin: "tot ce face un membru, plus membrii și invitațiile",
  member: "scanează liste, confirmă potriviri, face cereri, importă catalogul",
  artist: "vede doar piesele lui și cererile lui, în vederea Artist",
};

const ACTION_LABEL: Record<string, string> = {
  signup: "cont creat",
  org_created: "organizație creată",
  org_renamed: "organizație redenumită",
  invite_sent: "invitație trimisă",
  invite_revoked: "invitație anulată",
  invite_accepted: "invitație acceptată",
  member_role_changed: "rol schimbat",
  member_removed: "membru scos",
  member_left: "membru plecat",
  ownership_transferred: "proprietate transferată",
};

/** Alegerea rolului (și numele de artist, pentru rolul `artist`). */
function RolePicker({ role, artist, onRole, onArtist, artists, allowAdmin }: {
  role: AssignRole;
  artist: string;
  onRole: (r: AssignRole) => void;
  onArtist: (a: string) => void;
  artists: string[];
  allowAdmin: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-3">
      <label className="block">
        <span className="mb-1 block text-sm font-semibold">Rol</span>
        <select className="min-h-11 rounded-[10px] border-[1.5px] border-line bg-ink px-3 py-2" value={role} onChange={(e) => onRole(e.target.value as AssignRole)}>
          {allowAdmin && <option value="admin">{ROLE_LABEL.admin}</option>}
          <option value="member">{ROLE_LABEL.member}</option>
          <option value="artist">{ROLE_LABEL.artist}</option>
        </select>
      </label>
      {role === "artist" && (
        <label className="block min-w-[220px] flex-1">
          <span className="mb-1 block text-sm font-semibold">Numele de artist din catalog</span>
          <input
            className="min-h-11 w-full rounded-[10px] border-[1.5px] border-line bg-ink px-3 py-2"
            list="org-artists"
            required
            value={artist}
            onChange={(e) => onArtist(e.target.value)}
          />
          <datalist id="org-artists">
            {artists.map((a) => (
              <option key={a} value={a} />
            ))}
          </datalist>
        </label>
      )}
    </div>
  );
}

function MemberRow({ m, me, isOwner, isAdmin, artists, onChange }: {
  m: OrgMember;
  me: string;
  isOwner: boolean;
  isAdmin: boolean;
  artists: string[];
  onChange: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [role, setRole] = useState<AssignRole>(m.role === "owner" ? "admin" : m.role);
  const [artist, setArtist] = useState(m.artistName ?? "");
  const form = useForm();
  const self = m.userId === me;
  // ce poate schimba cine se uită: proprietarul pe oricine (nu pe sine), administratorul doar membri și artiști
  const canEdit = !self && m.role !== "owner" && (isOwner || (isAdmin && m.role !== "admin"));

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-semibold">
            {m.name} {self && <span className="text-muted">(tu)</span>}
          </div>
          <div className="text-[13px] text-muted">
            {m.email && `${m.email} · `}
            {ROLE_LABEL[m.role]}
            {m.artistName && `: ${m.artistName}`} · din {fmtDate(m.joinedAt)}
          </div>
        </div>
        {canEdit && !editing && (
          <div className="flex gap-2">
            <button className="btn-ghost" onClick={() => setEditing(true)}>Schimbă rolul</button>
            <button
              className="btn-ghost text-danger"
              onClick={() => void form.submit(async () => {
                if (!window.confirm(`Scoți pe ${m.name} din organizație?`)) return;
                await accounts.removeMember(m.userId);
                onChange();
              })()}
            >
              Scoate
            </button>
          </div>
        )}
      </div>
      {editing && (
        <form
          className="mt-3 space-y-3"
          onSubmit={form.submit(async () => {
            await accounts.changeMember(m.userId, role, role === "artist" ? artist : undefined);
            setEditing(false);
            onChange();
          })}
        >
          <RolePicker role={role} artist={artist} onRole={setRole} onArtist={setArtist} artists={artists} allowAdmin={isOwner} />
          <div className="flex gap-2">
            <button className="btn-ink" disabled={form.busy}>Salvează</button>
            <button type="button" className="btn-ghost" onClick={() => setEditing(false)}>Renunță</button>
          </div>
        </form>
      )}
      <div className="mt-2">{form.notice}</div>
    </li>
  );
}

export default function Organizatie() {
  const { me, setMe, refresh } = useAuth();
  const org = me!.org!;
  const isOwner = org.role === "owner";
  const isAdmin = hasRole(me, "admin");

  const [d, setD] = useState<OrgDetails>();
  const [artists, setArtists] = useState<string[]>([]);
  const [log, setLog] = useState<AuditEntry[]>([]);
  const load = () => {
    accounts.org().then(setD).catch(() => {});
    if (isAdmin) accounts.audit().then(setLog).catch(() => {});
  };
  useEffect(() => {
    load();
    api.artists().then(setArtists).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [org.orgId]);

  const [name, setName] = useState(org.orgName);
  useEffect(() => setName(org.orgName), [org.orgName]);
  const nameForm = useForm();

  const [inv, setInv] = useState<{ email: string; role: AssignRole; artist: string }>({ email: "", role: "member", artist: "" });
  const invForm = useForm();
  const invListForm = useForm();

  const [transfer, setTransfer] = useState({ userId: "", password: "" });
  const transferForm = useForm();
  const [del, setDel] = useState({ name: "", password: "" });
  const delForm = useForm();
  const leaveForm = useForm();

  const candidates = d?.members.filter((m) => m.userId !== me!.user.id && m.role !== "artist") ?? [];

  return (
    <div className="mx-auto max-w-[860px] space-y-6">
      <div>
        <h1 className="m-0 text-3xl font-extrabold">{org.orgName}</h1>
        <p className="mb-0 mt-1 text-muted">
          Rolul tău: <b className="text-fg">{ROLE_LABEL[org.role]}</b>
          {org.artistName && ` (${org.artistName})`}
        </p>
      </div>

      {isAdmin && (
        <Section title="Numele organizației">
          <form className="flex flex-wrap items-end gap-3" onSubmit={nameForm.submit(async () => {
            await accounts.renameOrg(name);
            await refresh();
            return "Numele s-a salvat.";
          })}>
            <div className="min-w-[240px] flex-1">
              <Field label="Nume" required value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <button className="btn-ink" disabled={nameForm.busy || name.trim() === org.orgName}>Salvează</button>
          </form>
          <div className="mt-3">{nameForm.notice}</div>
        </Section>
      )}

      <Section title={`Membri${d ? ` (${d.members.length})` : ""}`}>
        <ul className="m-0 list-none divide-y divide-line p-0">
          {d?.members.map((m) => (
            <MemberRow key={m.userId} m={m} me={me!.user.id} isOwner={isOwner} isAdmin={isAdmin} artists={artists} onChange={load} />
          ))}
        </ul>
      </Section>

      {isAdmin && (
        <Section title="Invită pe cineva" subtitle="Primește pe email un link valabil 7 zile. Fără cont, și-l face din link.">
          <form className="space-y-4" onSubmit={invForm.submit(async () => {
            await accounts.inviteMember(inv.email, inv.role, inv.role === "artist" ? inv.artist : undefined);
            const to = inv.email;
            setInv({ email: "", role: inv.role, artist: "" });
            load();
            return `Invitația a plecat către ${to}.`;
          })}>
            {invForm.notice}
            <Field label="Email" type="email" required value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} />
            <RolePicker
              role={inv.role}
              artist={inv.artist}
              onRole={(role) => setInv({ ...inv, role })}
              onArtist={(artist) => setInv({ ...inv, artist })}
              artists={artists}
              allowAdmin={isOwner}
            />
            <p className="m-0 text-[13px] text-muted">{ROLE_LABEL[inv.role]}: {ROLE_HELP[inv.role]}.</p>
            <button className="btn-primary" disabled={invForm.busy}>Trimite invitația</button>
          </form>

          {d && d.invites.length > 0 && (
            <>
              <h3 className="mb-0 mt-6 text-base font-bold">Invitații în așteptare</h3>
              <div className="mt-2">{invListForm.notice}</div>
              <ul className="m-0 list-none divide-y divide-line p-0">
                {d.invites.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div>
                      <div className="font-semibold">{i.email}</div>
                      <div className="text-[13px] text-muted">
                        {ROLE_LABEL[i.role]}
                        {i.artistName && `: ${i.artistName}`}
                        {i.invitedBy && ` · de la ${i.invitedBy}`} · expiră {fmtDate(i.expiresAt)}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button className="btn-ghost" onClick={() => void invListForm.submit(async () => {
                        await accounts.resendInvite(i.id);
                        load();
                        return `Am retrimis invitația către ${i.email}.`;
                      })()}>
                        Retrimite
                      </button>
                      <button className="btn-ghost text-danger" onClick={() => void invListForm.submit(async () => {
                        await accounts.revokeInvite(i.id);
                        load();
                      })()}>
                        Anulează
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Section>
      )}

      {isAdmin && log.length > 0 && (
        <Section title="Activitate" subtitle="Ultimele schimbări de membri și invitații.">
          <ul className="m-0 max-h-[320px] list-none overflow-y-auto p-0 text-sm">
            {log.map((a, i) => (
              <li key={i} className="flex gap-3 border-b border-line py-2 last:border-0">
                <span className="whitespace-nowrap text-muted">{fmtDate(a.at)}</span>
                <span>
                  <b>{ACTION_LABEL[a.action] ?? a.action}</b>
                  {a.user && ` · ${a.user}`}
                  {a.detail && <span className="text-muted"> · {a.detail}</span>}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {!isOwner && (
        <Section title="Părăsește organizația" subtitle="Pierzi accesul la datele ei. Poți reveni doar cu o invitație nouă.">
          {leaveForm.notice}
          <button
            className="btn-ghost text-danger"
            disabled={leaveForm.busy}
            onClick={() => void leaveForm.submit(async () => {
              if (!window.confirm(`Părăsești ${org.orgName}?`)) return;
              await accounts.leaveOrg();
              await refresh();
            })()}
          >
            Părăsește {org.orgName}
          </button>
        </Section>
      )}

      {isOwner && (
        <Section title="Transferă proprietatea" subtitle="Noul proprietar primește tot controlul; tu rămâi administrator.">
          {candidates.length === 0 ? (
            <p className="m-0 text-sm text-muted">Invită întâi un membru sau un administrator.</p>
          ) : (
            <form className="space-y-4" onSubmit={transferForm.submit(async () => {
              const who = candidates.find((m) => m.userId === transfer.userId);
              if (!window.confirm(`Transferi organizația către ${who?.name}?`)) return;
              await accounts.transfer(transfer.userId, transfer.password);
              setTransfer({ userId: "", password: "" });
              await refresh();
              load();
            })}>
              {transferForm.notice}
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-sm font-semibold">Noul proprietar</span>
                  <select className="min-h-11 w-full rounded-[10px] border-[1.5px] border-line bg-ink px-3 py-2" required value={transfer.userId} onChange={(e) => setTransfer({ ...transfer, userId: e.target.value })}>
                    <option value="">alege…</option>
                    {candidates.map((m) => (
                      <option key={m.userId} value={m.userId}>{m.name} ({m.email})</option>
                    ))}
                  </select>
                </label>
                <Field label="Parola ta" type="password" autoComplete="current-password" required value={transfer.password} onChange={(e) => setTransfer({ ...transfer, password: e.target.value })} />
              </div>
              <button className="btn-ink" disabled={transferForm.busy}>Transferă</button>
            </form>
          )}
        </Section>
      )}

      {isOwner && (
        <Section danger title="Șterge organizația" subtitle="Catalogul, listele, potrivirile, cererile și membrii ei se șterg definitiv.">
          <form className="space-y-4" onSubmit={delForm.submit(async () => {
            await accounts.deleteOrg(del.password, del.name);
            setMe(await accounts.me());
          })}>
            {delForm.notice}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={`Scrie „${org.orgName}”`} required value={del.name} onChange={(e) => setDel({ ...del, name: e.target.value })} />
              <Field label="Parola ta" type="password" autoComplete="current-password" required value={del.password} onChange={(e) => setDel({ ...del, password: e.target.value })} />
            </div>
            <button className="btn border-[1.5px] border-danger text-danger hover:bg-danger/10" disabled={delForm.busy || del.name !== org.orgName}>
              Șterge organizația definitiv
            </button>
          </form>
        </Section>
      )}
    </div>
  );
}
