import { useEffect, useRef, type ReactNode } from "react";

/**
 * „Surse scanate” ca fir de mătase: un fir vertical care strălucește, câte un cocon care se leagănă pentru fiecare
 * organism, un păianjen mic care urcă și coboară pe fir, iar bara de sumă e un fir de pânză verde cu o picătură de rouă
 * la capăt (restul, până la 100%, e un fir punctat abia vizibil). Cu „reduce mișcarea” totul stă pe loc.
 */
export interface SilkItem {
  key: string;
  title: ReactNode;
  sub: ReactNode;
  /** cât din bară e plin (0–1) */
  share: number;
  value: ReactNode;
}

// picioarele păianjenului mic: 4 pe fiecare parte, unghiuri față de fir
const LEGS = [-1, 1].flatMap((side) => [0.5, 1.2, 1.9, 2.6].map((a) => `M0 0l${(side * Math.sin(a) * 6).toFixed(1)} ${(-Math.cos(a) * 6).toFixed(1)}l${side * 2} 2.5`)).join("");

export default function SilkSources({ items }: { items: SilkItem[] }) {
  const box = useRef<HTMLDivElement>(null);
  const spider = useRef<SVGGElement>(null);
  const drop = useRef<SVGLineElement>(null);
  const silk = useRef<SVGPathElement>(null);

  useEffect(() => {
    const el = box.current!;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let h = el.offsetHeight;
    const layout = () => {
      h = el.offsetHeight;
      silk.current?.setAttribute("d", `M11 -10Q15 ${h / 2} 11 ${h}`);
    };
    layout();
    const ro = new ResizeObserver(layout);
    ro.observe(el);
    let raf = 0;
    let t = 0;
    let last = performance.now();
    const place = () => {
      const y = (Math.sin(t) * 0.5 + 0.5) * Math.max(0, h - 16) + 4;
      spider.current?.setAttribute("transform", `translate(11 ${y.toFixed(1)})`);
      drop.current?.setAttribute("y1", (-y - 10).toFixed(1));
    };
    const tick = (now: number) => {
      t += Math.min(0.05, (now - last) / 1000) * 0.6;
      last = now;
      place();
      raf = requestAnimationFrame(tick);
    };
    if (still) place();
    else raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  return (
    <div ref={box} className="silk-sources relative py-1 pl-[52px]">
      <svg className="pointer-events-none absolute left-0 top-0 h-full w-[52px] overflow-visible" aria-hidden>
        <path ref={silk} className="silk-line" fill="none" strokeWidth="1.2" />
        <g ref={spider}>
          <line ref={drop} className="silk-drop" x1="0" y1="-10" x2="0" y2="0" strokeWidth="0.8" />
          <path d={LEGS} className="silk-legs" fill="none" strokeWidth="0.9" />
          <circle r="3.2" className="silk-body" strokeWidth="1.3" />
        </g>
      </svg>
      {items.map((it, i) => {
        const k = Math.max(0, Math.min(1, it.share));
        return (
          <div key={it.key} className="relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3">
            <span className="silk-cocoon" style={{ animationDelay: `${-i * 0.9}s` }} aria-hidden />
            <div className="min-w-0">
              {it.title} {it.sub}
              <div className="relative mt-1.5 h-2.5">
                <svg className="block h-2.5 w-full overflow-visible" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden>
                  <path className="silk-strand" d={`M0 5Q${k * 50} 9.5 ${k * 100} 5`} fill="none" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
                  <path className="silk-rest" d={`M${k * 100} 5Q${(k * 100 + 100) / 2} 8 100 5`} fill="none" strokeWidth="1.1" strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />
                </svg>
                {k > 0 && <span className="silk-dew" style={{ left: `${k * 100}%` }} aria-hidden />}
              </div>
            </div>
            <span className="whitespace-nowrap font-extrabold">{it.value}</span>
          </div>
        );
      })}
    </div>
  );
}
