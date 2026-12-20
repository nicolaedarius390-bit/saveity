import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { accounts, ROLE_LABEL, type InviteInfo } from "../api";
import { useAuth } from "../auth";
import { AuthShell, Field, Notice, PASSWORD_HINT } from "../components/forms";

// Ecranele fără cont: logare, înregistrare, parolă uitată, resetare, confirmarea emailului, invitație, fără organizație.

/** Unde se întoarce după logare: doar căi din aplicație (nu alt site). */
function nextPath(params: URLSearchParams) {
  const n = params.get("next") ?? "/";
  return n.startsWith("/") && !n.startsWith("//") ? n : "/";
}

function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run, setError };
}

export function Login() {
  const { me, setMe } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { busy, error, run } = useSubmit();
  if (me) return <Navigate to={nextPath(params)} replace />;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      setMe(await accounts.login(email, password));
      navigate(nextPath(params), { replace: true });
    });
  };

  return (
    <AuthShell
      title="Intră în cont"
      subtitle="Banii nerevendicați ai labelului, în listele organismelor de gestiune colectivă."
      footer={
        <>
          Nu ai cont? <Link className="font-semibold text-fg underline" to="/inregistrare">Creează unul</Link>
        </>
      }
    >
      <form className="space-y-4" onSubmit={submit}>
        <Notice>{error}</Notice>
        <Field label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field label="Parola" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <button className="btn-primary w-full" disabled={busy}>
          {busy ? "Intru…" : "Intră"}
        </button>
        <div className="text-center text-sm">
          <Link className="text-muted underline" to={`/parola-uitata${email ? `?email=${encodeURIComponent(email)}` : ""}`}>
            Ai uitat parola?
          </Link>
        </div>
      </form>
    </AuthShell>
  );
}

export function Signup() {
  const { me, setMe } = useAuth();
  const navigate = useNavigate();
  const [f, setF] = useState({ name: "", email: "", password: "", orgName: "" });
  const [terms, setTerms] = useState(false);
  const { busy, error, run } = useSubmit();
  if (me) return <Navigate to="/" replace />;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      setMe(await accounts.signup(f));
      navigate("/", { replace: true });
    });
  };

  return (
    <AuthShell
      title="Creează cont"
      subtitle="Contul tău și organizația (labelul sau proiectul) în care lucrezi. Colegii și artiștii îi inviți apoi."
      footer={
        <>
          Ai deja cont? <Link className="font-semibold text-fg underline" to="/autentificare">Intră</Link>
        </>
      }
    >
      <form className="space-y-4" onSubmit={submit}>
        <Notice>{error}</Notice>
        <Field label="Numele tău" autoComplete="name" required value={f.name} onChange={set("name")} />
        <Field label="Email" type="email" autoComplete="email" required value={f.email} onChange={set("email")} />
        <Field label="Parola" type="password" autoComplete="new-password" required minLength={10} hint={PASSWORD_HINT} value={f.password} onChange={set("password")} />
        <Field label="Numele labelului sau al organizației" required value={f.orgName} onChange={set("orgName")} placeholder="ex. Casa de discuri X" />
        <label className="flex items-start gap-2 text-sm text-muted">
          <input type="checkbox" className="mt-1" checked={terms} onChange={(e) => setTerms(e.target.checked)} required />
          <span>
            Accept{" "}
            <Link to="/termeni" target="_blank" className="underline">
              Termenii și condițiile
            </Link>
            . Am citit că Saveity doar găsește piesele și pregătește cererile: nu le depune în numele meu, nu încasează bani, iar
            sumele sunt estimări. Datele mele sunt prelucrate conform{" "}
            <Link to="/confidentialitate" target="_blank" className="underline">
              Politicii de confidențialitate
            </Link>
            .
          </span>
        </label>
        <button className="btn-primary w-full" disabled={busy || !terms}>
          {busy ? "Creez contul…" : "Creează contul"}
        </button>
      </form>
    </AuthShell>
  );
}

export function ForgotPassword() {
  const [params] = useSearchParams();
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useSubmit();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await accounts.forgotPassword(email);
      setSent(true);
    });
  };

  return (
    <AuthShell title="Parolă uitată" subtitle="Îți trimitem pe email un link pentru o parolă nouă." footer={<Link className="underline" to="/autentificare">Înapoi la logare</Link>}>
      {sent ? (
        <Notice kind="ok">Dacă există un cont pentru {email}, linkul a plecat. E valabil o oră.</Notice>
      ) : (
        <form className="space-y-4" onSubmit={submit}>
          <Notice>{error}</Notice>
          <Field label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <button className="btn-primary w-full" disabled={busy}>
            Trimite linkul
          </button>
        </form>
      )}
    </AuthShell>
  );
}

export function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [done, setDone] = useState(false);
  const { busy, error, run, setError } = useSubmit();
  const { setMe } = useAuth();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (password !== repeat) return setError("parolele nu sunt la fel");
    void run(async () => {
      await accounts.resetPassword(token, password);
      setMe(null); // toate sesiunile s-au închis
      setDone(true);
    });
  };

  return (
    <AuthShell title="Parolă nouă" footer={<Link className="underline" to="/autentificare">Înapoi la logare</Link>}>
      {!token ? (
        <Notice>Linkul nu e complet. Deschide-l din nou din email sau cere altul.</Notice>
      ) : done ? (
        <div className="space-y-4">
          <Notice kind="ok">Parola s-a schimbat. Toate sesiunile vechi s-au închis.</Notice>
          <Link className="btn-primary w-full" to="/autentificare">
            Intră cu parola nouă
          </Link>
        </div>
      ) : (
        <form className="space-y-4" onSubmit={submit}>
          <Notice>
            {error}
            {error && /link/.test(error) && (
              <>
                {" "}
                <Link className="underline" to="/parola-uitata">Cere alt link</Link>
              </>
            )}
          </Notice>
          <Field label="Parola nouă" type="password" autoComplete="new-password" required minLength={10} hint={PASSWORD_HINT} value={password} onChange={(e) => setPassword(e.target.value)} />
          <Field label="Repetă parola" type="password" autoComplete="new-password" required value={repeat} onChange={(e) => setRepeat(e.target.value)} />
          <button className="btn-primary w-full" disabled={busy}>
            Salvează parola
          </button>
        </form>
      )}
    </AuthShell>
  );
}

export function VerifyEmail() {
  const [params] = useSearchParams();
  const { me, refresh } = useAuth();
  const token = params.get("token") ?? "";
  const change = params.get("change") === "1";
  const [state, setState] = useState<{ ok?: boolean; error?: string }>({});
  // linkul se trimite o singură dată, chiar dacă React rulează efectul de două ori (StrictMode în dev)
  const sentFor = useRef<string>(undefined);

  useEffect(() => {
    if (!token) return setState({ error: "Linkul nu e complet." });
    if (sentFor.current === token) return;
    sentFor.current = token;
    accounts
      .verifyEmail(token, change)
      .then(() => {
        setState({ ok: true });
        void refresh();
      })
      .catch((e: Error) => setState({ error: e.message }));
  }, [token, change, refresh]);

  return (
    <AuthShell title={change ? "Noua adresă de email" : "Confirmarea emailului"}>
      {state.ok ? (
        <div className="space-y-4">
          <Notice kind="ok">{change ? "Contul folosește acum noua adresă." : "Adresa de email e confirmată."}</Notice>
          <Link className="btn-primary w-full" to={me ? "/" : "/autentificare"}>
            {me ? "Mergi la Panou" : "Intră în cont"}
          </Link>
        </div>
      ) : state.error ? (
        <Notice>{state.error}</Notice>
      ) : (
        <p className="text-muted">Verific linkul…</p>
      )}
    </AuthShell>
  );
}

export function AcceptInvite() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const { me, setMe, logout } = useAuth();
  const navigate = useNavigate();
  const [info, setInfo] = useState<InviteInfo>();
  const [loadError, setLoadError] = useState<string>();
  const [f, setF] = useState({ name: "", password: "" });
  const { busy, error, run } = useSubmit();

  useEffect(() => {
    if (!token) return setLoadError("Linkul nu e complet.");
    accounts.invite(token).then(setInfo).catch((e: Error) => setLoadError(e.message));
  }, [token]);

  const accept = (body: { name?: string; password?: string } = {}) =>
    run(async () => {
      setMe(await accounts.acceptInvite({ token, ...body }));
      navigate("/", { replace: true });
    });

  const here = `/invitatie?token=${encodeURIComponent(token)}`;
  const role = info && `${ROLE_LABEL[info.role]}${info.artistName ? ` (${info.artistName})` : ""}`;

  return (
    <AuthShell
      title={info ? `Invitație în ${info.orgName}` : "Invitație"}
      subtitle={info && <>{info.invitedBy ? `${info.invitedBy} te invită` : "Ești invitat"} cu rolul „{role}”, pe adresa {info.email}.</>}
    >
      {loadError ? (
        <Notice>{loadError}</Notice>
      ) : !info || me === undefined ? (
        <p className="text-muted">Verific invitația…</p>
      ) : me ? (
        me.user.email === info.email ? (
          <div className="space-y-4">
            <Notice>{error}</Notice>
            <button className="btn-primary w-full" disabled={busy} onClick={() => void accept()}>
              Intră în {info.orgName}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <Notice kind="info">
              Ești logat ca {me.user.email}, dar invitația e pentru {info.email}.
            </Notice>
            <button className="btn-ghost w-full" onClick={() => void logout()}>
              Ieși și continuă ca {info.email}
            </button>
          </div>
        )
      ) : info.hasAccount ? (
        <div className="space-y-4">
          <Notice kind="info">Ai deja cont cu {info.email}. Intră în cont, apoi acceptă invitația.</Notice>
          <Link className="btn-primary w-full" to={`/autentificare?next=${encodeURIComponent(here)}`}>
            Intră în cont
          </Link>
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void accept(f);
          }}
        >
          <Notice>{error}</Notice>
          <Field label="Email" value={info.email} disabled />
          <Field label="Numele tău" autoComplete="name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <Field label="Alege o parolă" type="password" autoComplete="new-password" required minLength={10} hint={PASSWORD_HINT} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
          <button className="btn-primary w-full" disabled={busy}>
            Creează contul și intră
          </button>
        </form>
      )}
    </AuthShell>
  );
}

/** Contul nu e în nicio organizație (a fost scos sau a șters-o): face una nouă. */
export function NoOrg() {
  const { me, setMe, logout } = useAuth();
  const [name, setName] = useState("");
  const { busy, error, run } = useSubmit();
  return (
    <AuthShell
      title="Nu ești în nicio organizație"
      subtitle="Creează una nouă sau cere unui administrator o invitație."
      footer={
        <button className="underline" onClick={() => void logout()}>
          Ieși din cont ({me?.user.email})
        </button>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => setMe(await accounts.createOrg(name)));
        }}
      >
        <Notice>{error}</Notice>
        <Field label="Numele organizației" required value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn-primary w-full" disabled={busy}>
          Creează organizația
        </button>
      </form>
    </AuthShell>
  );
}
