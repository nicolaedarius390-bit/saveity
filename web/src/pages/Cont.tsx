import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { accounts, type SessionInfo } from "../api";
import { useAuth } from "../auth";
import { Field, fmtDate, Notice, PASSWORD_HINT } from "../components/forms";

// Contul meu: nume, email, parolă, sesiuni deschise, exportul datelor, ștergerea contului.

export function Section({ title, subtitle, children, danger }: { title: string; subtitle?: ReactNode; children: ReactNode; danger?: boolean }) {
  return (
    <section className={`card p-6 ${danger ? "border-[1.5px] border-danger/50" : ""}`}>
      <h2 className={`m-0 text-lg font-extrabold ${danger ? "text-danger" : ""}`}>{title}</h2>
      {subtitle && <p className="mb-0 mt-1 text-sm text-muted">{subtitle}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** Un formular mic cu mesaj de reușită / eroare. */
export function useForm() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const submit = (fn: () => Promise<string | void>) => async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setMsg({});
    try {
      const ok = await fn();
      if (ok) setMsg({ ok });
    } catch (err) {
      setMsg({ error: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const notice = (
    <>
      <Notice>{msg.error}</Notice>
      <Notice kind="ok">{msg.ok}</Notice>
    </>
  );
  return { busy, submit, notice };
}

function browserName(ua?: string) {
  if (!ua) return "browser necunoscut";
  const b = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${b} pe ${os}` : b;
}

export default function Cont() {
  const { me, setMe, refresh } = useAuth();
  const user = me!.user;

  const [name, setName] = useState(user.name);
  const profile = useForm();

  const [email, setEmail] = useState("");
  const [emailPw, setEmailPw] = useState("");
  const emailForm = useForm();

  const [pw, setPw] = useState({ current: "", next: "", repeat: "" });
  const pwForm = useForm();

  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const sessForm = useForm();
  const loadSessions = () => accounts.sessions().then(setSessions).catch(() => {});
  useEffect(() => {
    void loadSessions();
  }, []);

  const [delPw, setDelPw] = useState("");
  const delForm = useForm();
  const verifyForm = useForm();

  return (
    <div className="mx-auto max-w-[760px] space-y-6">
      <h1 className="m-0 text-3xl font-extrabold">Contul meu</h1>

      <Section title="Profil">
        <form className="space-y-4" onSubmit={profile.submit(async () => {
          await accounts.updateProfile(name);
          await refresh();
          return "Numele s-a salvat.";
        })}>
          {profile.notice}
          <Field label="Nume" required value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn-ink" disabled={profile.busy || name.trim() === user.name}>
            Salvează
          </button>
        </form>
      </Section>

      <Section
        title="Email"
        subtitle={
          <>
            Acum: <b className="text-fg">{user.email}</b>{" "}
            {user.emailVerified ? <span className="tag text-accent">confirmat</span> : <span className="tag text-warn">neconfirmat</span>}
          </>
        }
      >
        {!user.emailVerified && (
          <div className="mb-5 space-y-2">
            {verifyForm.notice}
            <button
              className="btn-ghost"
              disabled={verifyForm.busy}
              onClick={() => void verifyForm.submit(async () => {
                const { sent } = await accounts.resendVerification();
                if (!sent) {
                  await refresh();
                  return "Adresa e deja confirmată.";
                }
                return `Am trimis din nou linkul de confirmare la ${user.email}.`;
              })()}
            >
              Trimite din nou linkul de confirmare
            </button>
          </div>
        )}
        <form className="space-y-4" onSubmit={emailForm.submit(async () => {
          await accounts.changeEmail(email, emailPw);
          setEmailPw("");
          return `Am trimis un link de confirmare la ${email}. Adresa se schimbă după ce îl deschizi.`;
        })}>
          {emailForm.notice}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Adresa nouă" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            <Field label="Parola actuală" type="password" autoComplete="current-password" required value={emailPw} onChange={(e) => setEmailPw(e.target.value)} />
          </div>
          <button className="btn-ink" disabled={emailForm.busy}>
            Schimbă adresa
          </button>
        </form>
      </Section>

      <Section title="Parola" subtitle="Schimbarea parolei închide toate celelalte sesiuni.">
        <form className="space-y-4" onSubmit={pwForm.submit(async () => {
          if (pw.next !== pw.repeat) throw new Error("parolele noi nu sunt la fel");
          await accounts.changePassword(pw.current, pw.next);
          setPw({ current: "", next: "", repeat: "" });
          void loadSessions();
          return "Parola s-a schimbat.";
        })}>
          {pwForm.notice}
          <Field label="Parola actuală" type="password" autoComplete="current-password" required value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Parola nouă" type="password" autoComplete="new-password" required minLength={10} hint={PASSWORD_HINT} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
            <Field label="Repetă parola nouă" type="password" autoComplete="new-password" required value={pw.repeat} onChange={(e) => setPw({ ...pw, repeat: e.target.value })} />
          </div>
          <button className="btn-ink" disabled={pwForm.busy}>
            Schimbă parola
          </button>
        </form>
      </Section>

      <Section title="Sesiuni deschise" subtitle="Browserele în care ești logat. Închide-le pe cele pe care nu le recunoști.">
        {sessForm.notice}
        <ul className="m-0 list-none divide-y divide-line p-0">
          {sessions.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <div className="font-semibold">
                  {browserName(s.userAgent)} {s.current && <span className="tag ml-1 text-accent">aceasta</span>}
                </div>
                <div className="text-[13px] text-muted">
                  activ {fmtDate(s.lastSeenAt)} · deschisă {fmtDate(s.createdAt)}
                  {s.ip && ` · ${s.ip}`}
                </div>
              </div>
              {!s.current && (
                <button className="btn-ghost" onClick={() => void sessForm.submit(async () => {
                  await accounts.revokeSession(s.id);
                  await loadSessions();
                })()}>
                  Închide
                </button>
              )}
            </li>
          ))}
        </ul>
        {sessions.length > 1 && (
          <button className="btn-ghost mt-3" onClick={() => void sessForm.submit(async () => {
            const { closed } = await accounts.revokeOtherSessions();
            await loadSessions();
            return `Am închis ${closed} ${closed === 1 ? "sesiune" : "sesiuni"}.`;
          })()}>
            Închide toate celelalte
          </button>
        )}
      </Section>

      <Section title="Datele mele" subtitle="Un fișier JSON cu contul, organizațiile, sesiunile și activitatea ta.">
        <a className="btn-ghost" href={accounts.exportUrl} download>
          Descarcă datele contului
        </a>
      </Section>

      <Section
        danger
        title="Șterge contul"
        subtitle="Contul, sesiunile și organizațiile în care ești singurul membru se șterg definitiv. Dacă ești proprietarul unei organizații cu alți membri, transfer-o întâi."
      >
        <form className="space-y-4" onSubmit={delForm.submit(async () => {
          if (!window.confirm("Ștergi definitiv contul? Nu se mai poate recupera.")) return;
          await accounts.deleteAccount(delPw);
          setMe(null);
        })}>
          {delForm.notice}
          <Field label="Parola, pentru confirmare" type="password" autoComplete="current-password" required value={delPw} onChange={(e) => setDelPw(e.target.value)} />
          <button className="btn border-[1.5px] border-danger text-danger hover:bg-danger/10" disabled={delForm.busy}>
            Șterge contul definitiv
          </button>
        </form>
      </Section>
    </div>
  );
}
