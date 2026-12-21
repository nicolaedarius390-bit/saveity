import { useEffect, useRef, useState } from "react";

type Theme = "light" | "dark";
const KEY = "saveity-theme";

/** Tema curentă: cea aleasă (salvată în browser) sau, la prima vizită, cea a sistemului. index.html o pune înainte de randare. */
function current(): Theme {
  const t = document.documentElement.dataset.theme;
  return t === "dark" || t === "light" ? t : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** lungimea lănțișorului în repaus (px), cât trebuie tras ca să comute, cât se poate întinde, după cât timp se strânge (ms) */
const REST = 44;
const PULL = 20;
const STRETCH = 46;
const HIDE_AFTER = 4500;
/** distanța dintre bile (px) */
const BEAD = 6.5;

/**
 * Comutatorul de temă din antet: un bec, ca la veioză. Clic pe bec: coboară un lănțișor cu bile, care se leagănă.
 * Tras în jos (sau clic pe mâner, ori Enter): tema se schimbă cu un cerc care crește din mâner peste toată pagina,
 * iar lănțișorul sare înapoi; după câteva secunde fără atingere se strânge singur. Becul e aprins pe tema luminoasă.
 * Cu „reduce mișcarea”, fără animații: tema se schimbă direct.
 */
export default function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(current);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const chain = useRef<SVGSVGElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  /** starea lănțișorului: lungimea și unghiul, cu vitezele lor (arcuri amortizate) */
  const sim = useRef({ len: 0, vLen: 0, ang: 0, vAng: 0, target: REST, drag: null as null | { y0: number; x0: number; len0: number }, idle: 0 });
  const still = typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  function apply(t: Theme) {
    document.documentElement.dataset.theme = t;
    try {
      localStorage.setItem(KEY, t);
    } catch {
      /* fără localStorage, tema ține doar până la reîncărcare */
    }
    setTheme(t);
  }

  /** Schimbă tema prin dizolvare: tema veche se încețoșează și dispare, cea nouă apare clară. */
  function toggle() {
    const next: Theme = current() === "dark" ? "light" : "dark";
    const start = (document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } }).startViewTransition;
    if (still || !start) return apply(next);
    const vt = start.call(document, () => apply(next));
    const root = document.documentElement;
    vt.ready
      .then(() => {
        root.animate(
          { opacity: [1, 0], filter: ["blur(0)", "blur(14px)"] },
          { duration: 600, easing: "ease-in", pseudoElement: "::view-transition-old(root)" },
        );
        root.animate(
          { opacity: [0, 1], filter: ["blur(6px)", "blur(0)"] },
          { duration: 600, easing: "ease-out", pseudoElement: "::view-transition-new(root)" },
        );
      })
      .catch(() => {});
  }

  /** Mânerul a fost tras (sau apăsat): comută, iar lănțișorul sare înapoi. */
  function pulled() {
    toggle();
    const s = sim.current;
    s.vLen -= 160; // un recul mic: mânerul rămâne aproape de locul unde l-ai lăsat
    s.vAng += (Math.random() < 0.5 ? -1 : 1) * 0.5;
    s.idle = performance.now();
  }

  // deschis: coboară (cu un mic balans); se închide la clic în afară, Esc sau după HIDE_AFTER fără atingere
  useEffect(() => {
    if (!open) return;
    const s = sim.current;
    s.len = still ? REST : 0;
    s.vLen = 0;
    s.ang = still ? 0 : 0.08;
    s.vAng = 0;
    s.target = REST;
    s.idle = performance.now();
    let raf = 0;
    let last = performance.now();
    const draw = () => {
      const svg = chain.current;
      const h = handle.current;
      if (!svg || !h) return;
      const len = Math.max(0, s.len);
      // capătul lănțișorului, din punctul de prindere (sus, la mijloc)
      const ex = Math.sin(s.ang) * len;
      const ey = Math.cos(s.ang) * len;
      const n = Math.max(0, Math.floor(len / BEAD));
      let beads = "";
      for (let i = 1; i <= n; i++) {
        const k = (i * BEAD) / Math.max(len, 1);
        // o curbură ușoară: lănțișorul rămâne în urma capătului când se leagănă
        const bow = Math.sin(k * Math.PI) * s.vAng * -1.2;
        beads += `<circle cx="${(30 + ex * k + bow).toFixed(1)}" cy="${(ey * k).toFixed(1)}" r="1.7"/>`;
      }
      svg.innerHTML = `<g fill="currentColor">${beads}</g>`;
      h.style.transform = `translate(${ex.toFixed(1)}px, ${ey.toFixed(1)}px) rotate(${(-s.ang * 57.3).toFixed(1)}deg)`;
    };
    const tick = (now: number) => {
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      if (!s.drag) {
        // arcuri bine amortizate (aproape fără oscilații): mânerul se oprește repede, ca să poată fi nimerit
        s.vLen += ((s.target - s.len) * 220 - s.vLen * 27) * dt;
        s.len += s.vLen * dt;
        s.vAng += (-s.ang * 38 - s.vAng * 10) * dt;
        s.ang += s.vAng * dt;
        if (s.target === REST && now - s.idle > HIDE_AFTER) s.target = 0;
        if (s.target === 0 && s.len < 2) {
          setOpen(false);
          return;
        }
      }
      draw();
      raf = requestAnimationFrame(tick);
    };
    if (still) draw();
    else raf = requestAnimationFrame(tick);
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) s.target = 0;
      if (still && !box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      s.target = 0;
      if (still) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open, still]);

  // trasul de mâner: în jos îl întinde (până la STRETCH), lateral îl înclină; peste PULL, la eliberare, comută
  // mișcarea și eliberarea se ascultă pe fereastră: cursorul iese repede de pe mânerul mic cât trage
  function onDown(e: React.PointerEvent<HTMLButtonElement>) {
    e.preventDefault();
    const s = sim.current;
    s.drag = { y0: e.clientY, x0: e.clientX, len0: s.len };
    s.idle = performance.now();
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (ev.type === "pointercancel") sim.current.drag = null;
      else onUp(ev);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }
  function onMove(e: PointerEvent) {
    const s = sim.current;
    if (!s.drag) return;
    const dy = Math.max(0, e.clientY - s.drag.y0);
    s.len = s.drag.len0 + STRETCH * (1 - Math.exp(-dy / STRETCH)); // tot mai greu de întins
    s.ang = Math.max(-0.6, Math.min(0.6, -(e.clientX - s.drag.x0) / 120));
    s.vLen = s.vAng = 0;
    s.idle = performance.now();
  }
  function onUp(e: PointerEvent) {
    const s = sim.current;
    if (!s.drag) return;
    const moved = Math.abs(e.clientY - s.drag.y0) + Math.abs(e.clientX - s.drag.x0);
    const stretched = s.len - s.drag.len0;
    s.drag = null;
    // un clic simplu pe mâner comută și el
    if (stretched > PULL || moved < 4) pulled();
  }

  const on = theme === "light";
  return (
    <div ref={box} className="relative">
      <button
        className={`grid h-12 w-12 cursor-pointer place-items-center rounded-full border-[1.5px] border-line transition hover:border-fg ${open ? "border-fg" : ""} ${on ? "text-[#f5b301]" : "text-fg"}`}
        onClick={() => {
          if (still) return toggle();
          if (open) sim.current.target = 0;
          else setOpen(true);
        }}
        aria-expanded={open}
        aria-label={`Tema ${on ? "luminoasă" : "întunecată"}: deschide lănțișorul ca s-o schimbi`}
        title="Tema"
      >
        {/* becul: pe tema luminoasă e aprins (plin, cu raze) */}
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={on ? "bulb-on" : ""}>
          <path d="M9 18h6M10 21h4" />
          <path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2V16h5v-.1c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3Z" fill={on ? "currentColor" : "none"} fillOpacity={on ? 0.35 : 0} />
        </svg>
      </button>
      {open && (
        // lănțișorul atârnă din bec: doar mânerul primește clicuri
        <div className="pointer-events-none absolute left-1/2 top-[42px] z-50 h-0 w-[60px] -translate-x-1/2 text-muted">
          <svg ref={chain} width="60" height="140" className="absolute left-0 top-0 overflow-visible" aria-hidden />
          <button
            ref={handle}
            className="pointer-events-auto absolute left-[6px] top-0 flex h-[52px] w-[48px] cursor-grab touch-none items-start justify-center active:cursor-grabbing"
            style={{ transformOrigin: "24px 0" }}
            onPointerDown={onDown}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                pulled();
              }
            }}
            aria-label={`Trage: trece pe tema ${on ? "întunecată" : "luminoasă"}`}
            title={`Trage ca să treci pe tema ${on ? "întunecată" : "luminoasă"}`}
          >
            {/* mânerul: o pară mică de lemn, ca la veioză; zona de apucat e mai mare decât desenul */}
            <svg width="20" height="29" viewBox="0 0 14 20" aria-hidden>
              <path d="M7 1 C7 1 3 7 3 12 a4 4 0 0 0 8 0 C11 7 7 1 7 1Z" fill={on ? "#f5b301" : "var(--neon)"} stroke="currentColor" strokeWidth="1" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}
