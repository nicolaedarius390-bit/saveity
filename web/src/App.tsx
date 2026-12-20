import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Link, Navigate, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { accounts, api, ROLE_LABEL } from "./api";
import { useAuth } from "./auth";
import ThemeToggle from "./components/ThemeToggle";
import Background from "./components/Background";
import ContentWebs from "./components/ContentWebs";
import CookieBanner from "./components/CookieBanner";
import LegalFooter from "./components/LegalFooter";
import { applyConsent, trackPage } from "./legal/consent";
import { Accesibilitate, Confidentialitate, CookieUri, InformatiiLegale, Rambursare, Termeni } from "./pages/Legal";
import { AcceptInvite, ForgotPassword, Login, NoOrg, ResetPassword, Signup, VerifyEmail } from "./pages/Autentificare";
import Cereri from "./pages/Cereri";
import Cont from "./pages/Cont";
import Organizatie from "./pages/Organizatie";
import Confirmare from "./pages/Confirmare";
import Panou from "./pages/Panou";
import Potriviri from "./pages/Potriviri";
import Termene from "./pages/Termene";

interface ViewCtx {
  /** undefined = vederea Label; un nume = vederea Artist */
  artist?: string;
  setArtist: (a?: string) => void;
  /** crește la fiecare schimbare de date, ca paginile să se reîncarce */
  version: number;
  bump: () => void;
}

const Ctx = createContext<ViewCtx>({ setArtist: () => {}, version: 0, bump: () => {} });
export const useView = () => useContext(Ctx);

const NAV = [
  ["/", "Panou"],
  ["/potriviri", "Potriviri"],
  ["/confirmare", "Confirmare"],
  ["/cereri", "Cereri"],
  ["/termene", "Termene"],
] as const;

export default function App() {
  const { pathname } = useLocation();
  // statisticile: pornesc doar cu acord (legal/consent.ts); câte o vizualizare la fiecare pagină, doar calea, fără parametri
  useEffect(() => applyConsent(), []);
  useEffect(() => trackPage(pathname), [pathname]);
  return (
    <>
      <Background />
      <Routes>
        {/* paginile legale: publice */}
        <Route path="/termeni" element={<Termeni />} />
        <Route path="/confidentialitate" element={<Confidentialitate />} />
        <Route path="/cookie-uri" element={<CookieUri />} />
        <Route path="/rambursare" element={<Rambursare />} />
        <Route path="/accesibilitate" element={<Accesibilitate />} />
        <Route path="/informatii-legale" element={<InformatiiLegale />} />
        {/* fără cont: logare, înregistrare și linkurile din emailuri */}
        <Route path="/autentificare" element={<Login />} />
        <Route path="/inregistrare" element={<Signup />} />
        <Route path="/parola-uitata" element={<ForgotPassword />} />
        <Route path="/resetare-parola" element={<ResetPassword />} />
        <Route path="/confirmare-email" element={<VerifyEmail />} />
        <Route path="/invitatie" element={<AcceptInvite />} />
        <Route path="*" element={<Protected />} />
      </Routes>
      {/* pânzele mici din colțurile cardurilor și dintre cuvinte, peste conținut */}
      <ContentWebs />
      <CookieBanner />
    </>
  );
}

/** Restul aplicației cere logare și o organizație activă. */
function Protected() {
  const { me } = useAuth();
  const loc = useLocation();
  if (me === undefined) return <div className="relative z-[1] p-10 text-center text-muted">Se încarcă…</div>;
  if (!me) {
    const next = loc.pathname + loc.search;
    return <Navigate to={next === "/" ? "/autentificare" : `/autentificare?next=${encodeURIComponent(next)}`} replace />;
  }
  if (!me.org) return <NoOrg />;
  // schimbarea organizației pornește aplicația de la zero (alte date, altă vedere)
  return <Shell key={me.org.orgId} />;
}

/** Meniul contului din antet: organizațiile, Contul meu, Organizația, Ieși. Se închide ca meniul temei: click în afară, Escape, altă pagină. */
function UserMenu() {
  const { me, setMe, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const org = me!.org!;
  const item = "block w-full rounded-lg px-3 py-2 text-left text-[15px] font-semibold text-muted hover:bg-fg/5 hover:text-fg";
  return (
    <div ref={box} className="relative">
      <button
        className={`flex min-h-10 cursor-pointer items-center gap-2 rounded-full border-[1.5px] px-1.5 py-1.5 sm:px-3 text-[15px] font-semibold transition hover:border-fg ${open ? "border-fg" : "border-transparent bg-white/[0.08]"}`}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Contul: ${me!.user.name}, ${org.orgName}`}
      >
        <span className="grid h-7 w-7 place-items-center rounded-full bg-pink-deep text-[13px] text-[#fff]">{me!.user.name.slice(0, 1).toUpperCase()}</span>
        <span className="hidden max-w-[160px] truncate sm:inline">{org.orgName}</span>
        <span aria-hidden className={`hidden transition sm:inline ${open ? "rotate-180" : ""}`}>▾</span>
      </button>
      {open && (
        <div role="menu" aria-label="Contul" className="theme-menu absolute right-0 top-full z-50 mt-2 w-[280px] rounded-xl border-[1.5px] border-line bg-ink p-1.5 shadow-[0_12px_32px_rgba(0,0,0,.25)]">
          <div className="px-3 py-2">
            <div className="font-semibold">{me!.user.name}</div>
            <div className="truncate text-[13px] text-muted">{me!.user.email}</div>
            <div className="text-[13px] text-muted">
              {ROLE_LABEL[org.role]}
              {org.artistName && `: ${org.artistName}`}
            </div>
          </div>
          {me!.orgs.length > 1 && (
            <div className="border-t border-line py-1">
              <div className="px-3 pt-1 text-xs font-semibold uppercase text-muted">Organizații</div>
              {me!.orgs.map((o) => (
                <button
                  key={o.orgId}
                  role="menuitemradio"
                  aria-checked={o.orgId === org.orgId}
                  className={`${item} ${o.orgId === org.orgId ? "bg-fg/10 text-fg" : ""}`}
                  onClick={async () => {
                    setOpen(false);
                    if (o.orgId !== org.orgId) setMe(await accounts.switchOrg(o.orgId));
                  }}
                >
                  {o.orgId === org.orgId ? "✓ " : ""}
                  {o.orgName}
                </button>
              ))}
            </div>
          )}
          <div className="border-t border-line pt-1">
            <Link role="menuitem" className={item} to="/cont" onClick={() => setOpen(false)}>Contul meu</Link>
            <Link role="menuitem" className={item} to="/organizatie" onClick={() => setOpen(false)}>Organizația și membrii</Link>
            <button role="menuitem" className={item} onClick={() => void logout()}>Ieși din cont</button>
          </div>
        </div>
      )}
    </div>
  );
}

function VerifyBanner() {
  const { me, refresh } = useAuth();
  const [sent, setSent] = useState(false);
  if (!me || me.user.emailVerified) return null;
  const resend = async () => {
    const r = await accounts.resendVerification().catch(() => undefined);
    // deja confirmat (din alt tab): contul reîncărcat ascunde banda
    if (r && !r.sent) return void refresh();
    if (r) setSent(true);
  };
  return (
    <div className="border-b border-line bg-warn/10 px-5 py-2 text-center text-sm">
      Confirmă adresa {me.user.email} din emailul primit.{" "}
      {sent ? (
        <b>Am trimis din nou linkul.</b>
      ) : (
        <button className="font-semibold underline" onClick={() => void resend()}>
          Trimite din nou
        </button>
      )}
    </div>
  );
}

function Shell() {
  const { me } = useAuth();
  const org = me!.org!;
  /** contul cu rolul `artist` vede doar artistul lui */
  const lockedArtist = org.role === "artist" ? org.artistName : undefined;
  const [chosenArtist, setArtist] = useState<string>();
  const artist = lockedArtist ?? chosenArtist;
  const [version, setVersion] = useState(0);
  const [artists, setArtists] = useState<string[]>([]);
  const [pending, setPending] = useState(0);

  useEffect(() => {
    api.artists().then(setArtists).catch(() => {});
  }, [version]);
  useEffect(() => {
    api.summary(artist).then((s) => setPending(s.pending)).catch(() => {});
  }, [artist, version]);

  const seg = (on: boolean) =>
    `min-h-10 cursor-pointer rounded-full px-4 py-2 text-[15px] font-semibold ${on ? "bg-fg text-ink" : "text-muted hover:text-fg"}`;

  return (
    <Ctx.Provider value={{ artist, setArtist, version, bump: () => setVersion((v) => v + 1) }}>
      <div className="relative z-[1] flex min-h-full flex-col">
        <a href="#continut" className="sr-only z-[70] rounded-lg bg-fg px-4 py-2 font-semibold text-ink focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
          Sari la conținut
        </a>
        <VerifyBanner />
        <header className="bg-[radial-gradient(60%_140%_at_0%_0%,rgba(255,20,104,.07),transparent_70%),radial-gradient(60%_140%_at_100%_0%,rgba(18,240,140,.08),transparent_70%),linear-gradient(180deg,light-dark(rgba(236,238,241,.85),rgba(27,31,39,.85)),transparent)]">
          <div className="mx-auto max-w-[1240px] px-5">
            <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
              <NavLink to="/" className="flex items-center" aria-label="Saveity, Panou">
                <img src="/saveity-logo.png" alt="Saveity" className="logo-glow block h-[26px] w-auto rounded-[10px] px-2.5 py-1.5 dark:bg-[#eef0f3]" />
              </NavLink>
              {/* pe telefon: logo, bec și cont pe primul rând; vederea (casa de discuri / artist) pe al doilea */}
              <div className="order-3 flex w-full flex-wrap items-center gap-2 sm:order-none sm:w-auto sm:flex-1 sm:justify-end">
                {lockedArtist ? (
                  <span className="rounded-full bg-white/[0.08] px-4 py-2 text-[15px] font-semibold">Artist: {lockedArtist}</span>
                ) : (
                <div className="flex rounded-full bg-white/[0.08] p-1" role="group" aria-label="Vedere">
                  <button className={seg(!artist)} onClick={() => setArtist(undefined)}>
                    Casa de discuri
                  </button>
                  <button className={seg(!!artist)} onClick={() => setArtist(artist ?? artists[0])}>
                    Artist
                  </button>
                </div>
                )}
                {artist && !lockedArtist && (
                  <select
                    className="min-h-10 rounded-[10px] border-[1.5px] border-line bg-ink px-3 py-2 text-[15px]"
                    value={artist}
                    onChange={(e) => setArtist(e.target.value)}
                    aria-label="Artistul"
                  >
                    {artists.map((a) => (
                      <option key={a}>{a}</option>
                    ))}
                  </select>
                )}
              </div>
              <div className="order-2 flex items-center gap-2 sm:order-none">
                <ThemeToggle />
                <UserMenu />
              </div>
            </div>
            {/* pe telefon meniul se derulează cu degetul; marginea dreaptă se estompează ca să se vadă că mai sunt pagini */}
            <nav className="no-scrollbar -mb-px flex gap-1 overflow-x-auto [mask-image:linear-gradient(90deg,#000_calc(100%-32px),transparent)] sm:[mask-image:none]">
              {NAV.map(([to, label]) => (
                <NavLink
                  key={to}
                  to={to}
                  end={to === "/"}
                  className={({ isActive }) =>
                    `whitespace-nowrap border-b-4 px-2.5 py-3 font-semibold sm:px-3.5 ${isActive ? "border-neon text-fg" : "border-transparent text-muted hover:text-fg"}`
                  }
                >
                  {label}
                  {to === "/confirmare" && pending > 0 && (
                    <b className="ml-1 rounded-full bg-pink-deep px-[7px] text-[13px] text-[#fff]">{pending}</b>
                  )}
                </NavLink>
              ))}
            </nav>
          </div>
        </header>

        <main id="continut" tabIndex={-1} className="mx-auto w-full max-w-[1240px] flex-1 px-5 pb-16 pt-6 outline-none">
          <Routes>
            <Route path="/" element={<Panou />} />
            <Route path="/potriviri" element={<Potriviri />} />
            <Route path="/confirmare" element={<Confirmare />} />
            <Route path="/cereri" element={<Cereri />} />
            <Route path="/termene" element={<Termene />} />
            <Route path="/cont" element={<Cont />} />
            <Route path="/organizatie" element={<Organizatie />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>

        <LegalFooter note="Saveity citește listele publice de fonograme neidentificate (UCMR-ADA, UPFR, CREDIDAM) și catalogul labelului. Datele fictive sunt marcate SIMULAT. Sumele sunt estimări. Revendicarea se depune din contul titularului; aplicația nu colectează bani." />
      </div>
    </Ctx.Provider>
  );
}
