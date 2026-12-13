import { createContext, useContext, useEffect, useState } from "react";
import { NavLink, Route, Routes } from "react-router-dom";
import { api } from "./api";
import ThemeToggle from "./components/ThemeToggle";
import Background from "./components/Background";
import Cereri from "./pages/Cereri";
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
  const [artist, setArtist] = useState<string>();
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
      <Background />
      <div className="relative z-[1] flex min-h-full flex-col">
        <header className="bg-[radial-gradient(60%_140%_at_0%_0%,rgba(255,20,104,.07),transparent_70%),radial-gradient(60%_140%_at_100%_0%,rgba(18,240,140,.08),transparent_70%),linear-gradient(180deg,light-dark(rgba(236,238,241,.85),rgba(27,31,39,.85)),transparent)]">
          <div className="mx-auto max-w-[1240px] px-5">
            <div className="flex flex-wrap items-center justify-between gap-3 py-3.5">
              <NavLink to="/" className="flex items-center" aria-label="Saveity, Panou">
                <img src="/saveity-logo.png" alt="Saveity" className="block h-[26px] w-auto rounded-[10px] px-2.5 py-1.5 dark:bg-[#eef0f3]" />
              </NavLink>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex rounded-full bg-white/[0.08] p-1" role="group" aria-label="Vedere">
                  <button className={seg(!artist)} onClick={() => setArtist(undefined)}>
                    Casa de discuri
                  </button>
                  <button className={seg(!!artist)} onClick={() => setArtist(artist ?? artists[0])}>
                    Artist
                  </button>
                </div>
                {artist && (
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
                <ThemeToggle />
              </div>
            </div>
            <nav className="-mb-px flex gap-1 overflow-x-auto">
              {NAV.map(([to, label]) => (
                <NavLink
                  key={to}
                  to={to}
                  end={to === "/"}
                  className={({ isActive }) =>
                    `whitespace-nowrap border-b-4 px-3.5 py-3 font-semibold ${isActive ? "border-neon text-fg" : "border-transparent text-muted hover:text-fg"}`
                  }
                >
                  {label}
                  {to === "/confirmare" && pending > 0 && (
                    <b className="ml-1 rounded-full bg-pink px-[7px] text-[13px] text-[#fff]">{pending}</b>
                  )}
                </NavLink>
              ))}
            </nav>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1240px] flex-1 px-5 pb-16 pt-6">
          <Routes>
            <Route path="/" element={<Panou />} />
            <Route path="/potriviri" element={<Potriviri />} />
            <Route path="/confirmare" element={<Confirmare />} />
            <Route path="/cereri" element={<Cereri />} />
            <Route path="/termene" element={<Termene />} />
          </Routes>
        </main>

        <footer className="border-t border-line py-5 text-sm text-muted">
          <div className="mx-auto max-w-[1240px] px-5">
            Saveity citește listele publice de fonograme neidentificate (UCMR-ADA, UPFR, CREDIDAM) și catalogul labelului.
            Datele fictive sunt marcate SIMULAT. Revendicarea se depune din contul titularului; aplicația nu colectează bani.
          </div>
        </footer>
      </div>
    </Ctx.Provider>
  );
}
