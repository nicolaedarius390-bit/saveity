import { createContext, useContext, useEffect, useState } from "react";
import { NavLink, Route, Routes } from "react-router-dom";
import { api } from "./api";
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

  return (
    <Ctx.Provider value={{ artist, setArtist, version, bump: () => setVersion((v) => v + 1) }}>
      <div className="flex h-full">
        <aside className="flex w-60 shrink-0 flex-col border-r border-line bg-panel/50 p-4">
          <div className="mb-8 flex items-center gap-2 px-2">
            <span className="relative flex h-3 w-3">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-40" />
              <span className="relative inline-flex h-3 w-3 rounded-full bg-accent" />
            </span>
            <span className="text-lg font-semibold tracking-tight">Royalty Radar</span>
          </div>

          <div className="mb-6 grid grid-cols-2 gap-1 rounded-lg border border-line p-1 text-sm">
            <button
              className={`rounded-md py-1 ${!artist ? "bg-white/10 font-medium" : "text-muted"}`}
              onClick={() => setArtist(undefined)}
            >
              Label
            </button>
            <button
              className={`rounded-md py-1 ${artist ? "bg-white/10 font-medium" : "text-muted"}`}
              onClick={() => setArtist(artists[0])}
            >
              Artist
            </button>
          </div>
          {artist && (
            <select
              className="mb-6 rounded-lg border border-line bg-ink px-2 py-1.5 text-sm"
              value={artist}
              onChange={(e) => setArtist(e.target.value)}
            >
              {artists.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          )}

          <nav className="flex flex-col gap-1">
            {NAV.map(([to, label]) => (
              <NavLink
                key={to}
                to={to}
                end={to === "/"}
                className={({ isActive }) =>
                  `flex items-center justify-between rounded-lg px-3 py-2 text-sm ${isActive ? "bg-white/10 font-medium" : "text-muted hover:bg-white/5 hover:text-slate-200"}`
                }
              >
                {label}
                {to === "/confirmare" && pending > 0 && (
                  <span className="rounded-full bg-warn px-1.5 text-[11px] font-semibold text-ink">{pending}</span>
                )}
              </NavLink>
            ))}
          </nav>

          <div className="mt-auto px-2 text-[11px] leading-relaxed text-muted">
            Prototip HackStage 2026. Folosim doar liste publice. Labelul depune cererile din contul lui.
          </div>
        </aside>

        <main className="flex-1 overflow-y-auto p-8">
          <Routes>
            <Route path="/" element={<Panou />} />
            <Route path="/potriviri" element={<Potriviri />} />
            <Route path="/confirmare" element={<Confirmare />} />
            <Route path="/cereri" element={<Cereri />} />
            <Route path="/termene" element={<Termene />} />
          </Routes>
        </main>
      </div>
    </Ctx.Provider>
  );
}
