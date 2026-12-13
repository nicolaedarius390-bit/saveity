import { useEffect, useRef, useState } from "react";

type Theme = "light" | "dark";
const KEY = "saveity-theme";

/** Tema curentă: cea aleasă (salvată în browser) sau, la prima vizită, cea a sistemului. index.html o pune înainte de randare. */
function current(): Theme {
  const t = document.documentElement.dataset.theme;
  return t === "dark" || t === "light" ? t : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/**
 * Comutatorul de temă din antet: un buton mic, rotund, cu un bec desenat din contur. La apăsare coboară
 * un meniu cu două rânduri: Light mode (bulină albă) și Dark mode (bulină neagră). Se închide la clic în afară sau Esc.
 */
export default function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(current);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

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

  function choose(t: Theme) {
    document.documentElement.dataset.theme = t;
    try {
      localStorage.setItem(KEY, t);
    } catch {
      /* fără localStorage, tema ține doar până la reîncărcare */
    }
    setTheme(t);
    setOpen(false);
  }

  const option = (t: Theme, label: string, dot: string) => (
    <button
      role="menuitemradio"
      aria-checked={theme === t}
      onClick={() => choose(t)}
      className={`flex w-full items-center justify-between gap-6 rounded-lg px-3 py-2 text-left text-[14px] font-semibold ${theme === t ? "bg-fg/10 text-fg" : "text-muted hover:bg-fg/5 hover:text-fg"}`}
    >
      {label}
      <span className={`h-3.5 w-3.5 rounded-full border-[1.5px] border-line ${dot}`} />
    </button>
  );

  return (
    <div ref={box} className="relative">
      <button
        className={`grid h-10 w-10 cursor-pointer place-items-center rounded-full border-[1.5px] border-line text-fg transition hover:border-fg ${open ? "border-fg" : ""}`}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Tema: luminoasă sau întunecată"
        title="Tema"
      >
        {/* becul, doar din contur */}
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M9 18h6M10 21h4" />
          <path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2V16h5v-.1c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3Z" />
        </svg>
      </button>
      {open && (
        <div role="menu" aria-label="Tema" className="theme-menu absolute right-0 top-full z-50 mt-2 min-w-[180px] rounded-xl border-[1.5px] border-line bg-ink p-1.5 shadow-[0_12px_32px_rgba(0,0,0,.25)]">
          {option("light", "Light mode", "bg-[#fff]")}
          {option("dark", "Dark mode", "bg-[#000]")}
        </div>
      )}
    </div>
  );
}
