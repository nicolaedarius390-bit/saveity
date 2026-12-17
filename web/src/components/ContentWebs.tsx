import { useEffect, useRef } from "react";

/**
 * Pânze mici prin conținut, ca păianjenii din casă: în colțurile de sus ale cardurilor și panourilor,
 * câte un fir care atârnă între două cuvinte dintr-un titlu și câte un fir între rândurile unui paragraf.
 * Sunt desenate pe un strat peste conținut, care nu primește clicuri; se lipesc de elementele lor (derulare, redimensionare,
 * schimbarea paginii). Ca pânzele din fundal: cursorul repede le rupe, încet le întinde, iar un fir rupt se țese singur
 * la loc după HEAL_AFTER secunde. Crawler-ul principal (.crawler) nu primește pânze: acolo repară păianjenul.
 */

interface Node {
  /** locul de repaus, în pixeli față de colțul elementului */
  x: number;
  y: number;
  dx: number;
  dy: number;
  vx: number;
  vy: number;
  /** prins de perete sau de cuvânt: nu se mișcă */
  pin: boolean;
}
interface Seg {
  a: number;
  b: number;
  /** 0 întreg, 1 rupt (de la `t`), 2 se țese la loc (de la `t`) */
  state: 0 | 1 | 2;
  t: number;
  born: number;
}
interface Piece {
  el: Element;
  /** ce pânză e pe element (un element poate avea mai multe: câte una pe colț) */
  key: string;
  w: number;
  h: number;
  nodes: Node[];
  segs: Seg[];
}
interface Pt {
  x: number;
  y: number;
}

const HEAL_AFTER = 5;
const HEAL_TIME = 0.6;
const GLOW = 1.4;
const CUT_SPEED = 320;
/** cardurile și panourile: clasa .card, fundalul de panou sau colțurile rotunjite */
const PANELS =
  '.card, [class*="bg-panel"], [class*="rounded-2xl"], [class*="rounded-xl"], [class*="rounded-lg"], [class*="rounded-[14px]"], [class*="rounded-[10px]"]';
/** câte elemente de fiecare fel primesc pânze (din cele de pe pagină) */
/** pânze în colțurile cardurilor: oprite; pornește-le cu true */
const CARD_WEBS = false;
const MAX = { panels: 32, headings: 12, paragraphs: 10 };

/** un număr „aleator” stabil pentru un element (aceeași pânză la fiecare reconstruire) */
function hashOf(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
const seeded = (seed: number) => () => {
  seed = (Math.imul(seed ^ (seed >>> 15), 2246822507) + 0x9e3779b9) >>> 0;
  return seed / 4294967296;
};

function blank(el: Element): Piece {
  const r = el.getBoundingClientRect();
  return { el, key: "", w: r.width, h: r.height, nodes: [], segs: [] };
}
const addNode = (p: Piece, x: number, y: number, pin: boolean) => p.nodes.push({ x, y, dx: 0, dy: 0, vx: 0, vy: 0, pin }) - 1;
const addSeg = (p: Piece, a: number, b: number) => p.segs.push({ a, b, state: 0, t: 0, born: -99 });

/** Colțul cu pânză al unui card: oricare din cele 4, cele de sus mai des (ca în casă: sus, unde nu ajunge nimeni). */
function cornersFor(rnd: () => number): number[] {
  // câte o pânză pe card (mai multe colțuri pe același card arătau prea încărcat)
  // 0 stânga-sus, 1 dreapta-sus, 2 dreapta-jos, 3 stânga-jos; greutăți: sus de trei ori mai des
  // 2 (dreapta-jos) rămâne în listă ca restul cardurilor să-și păstreze colțul, dar nu mai primește pânză:
  // acolo stă de obicei conținutul (Liste și catalog, Jurnal și scanare, Potriviri găsite)
  const pool = [0, 0, 0, 1, 1, 1, 2, 3];
  const c = pool[Math.floor(rnd() * pool.length)];
  return c === 2 ? [] : [c];
}

/** Pânza din colț: firele exterioare stau lipite de cei doi pereți, cele dinăuntru se lasă puțin spre colț. */
function cornerWeb(el: Element, rnd: () => number, corner: number): Piece {
  const p = blank(el);
  p.key = `corner${corner}`;
  const R = Math.max(20, Math.min(58, p.w * 0.2, p.h * 0.4)) * (0.8 + rnd() * 0.35);
  // puțin înăuntru, ca firele să nu iasă din colțul rotunjit al cardului
  const inset = p.h < 80 ? 5 : 8;
  const o = [
    { x: inset, y: inset },
    { x: p.w - inset, y: inset },
    { x: p.w - inset, y: p.h - inset },
    { x: inset, y: p.h - inset },
  ][corner];
  const a0 = [0, Math.PI / 2, Math.PI, -Math.PI / 2][corner];
  const spokes = 5;
  const rings = 4;
  const hub = addNode(p, o.x, o.y, true);
  const grid: number[][] = [];
  for (let i = 0; i < spokes; i++) {
    const edge = i === 0 || i === spokes - 1;
    const a = a0 + ((Math.PI / 2) * i) / (spokes - 1);
    const row: number[] = [];
    for (let k = 0; k < rings; k++) {
      // inelele nu sunt drepte: se lasă puțin spre colț, ca o pânză veche
      const r = R * ((k + 1) / rings) * (edge ? 1 : 0.86 + rnd() * 0.1);
      row.push(addNode(p, o.x + Math.cos(a) * r, o.y + Math.sin(a) * r, edge));
    }
    grid.push(row);
  }
  for (let i = 0; i < spokes; i++) {
    addSeg(p, hub, grid[i][0]);
    for (let k = 0; k < rings - 1; k++) addSeg(p, grid[i][k], grid[i][k + 1]);
    if (i < spokes - 1) for (let k = 0; k < rings; k++) if (rnd() > 0.12) addSeg(p, grid[i][k], grid[i + 1][k]);
  }
  return p;
}

/** Un fir între două puncte (de la un cuvânt la altul), lăsat puțin sub greutatea lui; capetele sunt prinse. */
function thread(el: Element, a: Pt, b: Pt, sag: number): Piece {
  const p = blank(el);
  const n = 7;
  let prev = -1;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const id = addNode(p, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t + Math.sin(Math.PI * t) * sag, i === 0 || i === n);
    if (prev >= 0) addSeg(p, prev, id);
    prev = id;
  }
  return p;
}

/** Chenarele cuvintelor din element, în pixeli față de colțul lui. */
function wordRects(el: Element): DOMRect[] {
  const base = el.getBoundingClientRect();
  const out: DOMRect[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let t = walker.nextNode(); t && out.length < 200; t = walker.nextNode()) {
    const text = t.textContent ?? "";
    const re = /\S+/g;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      range.setStart(t, m.index);
      range.setEnd(t, m.index + m[0].length);
      const r = range.getClientRects()[0];
      if (r && r.width > 0) out.push(new DOMRect(r.left - base.left, r.top - base.top, r.width, r.height));
    }
  }
  return out;
}

/** Fir între două cuvinte vecine de pe același rând dintr-un titlu. */
function headingThread(el: Element, rnd: () => number): Piece | null {
  const words = wordRects(el);
  const pairs: [DOMRect, DOMRect][] = [];
  for (let i = 0; i + 1 < words.length; i++) {
    const [a, b] = [words[i], words[i + 1]];
    const gap = b.left - a.right;
    if (Math.abs(a.top - b.top) < 4 && gap > 2 && gap < 40) pairs.push([a, b]);
  }
  if (!pairs.length) return null;
  const [a, b] = pairs[Math.floor(rnd() * pairs.length)];
  // de la ultima literă a primului cuvânt la prima literă a celui de-al doilea, cam la jumătatea înălțimii
  return thread(el, { x: a.right - 4, y: a.top + a.height * 0.5 }, { x: b.left + 4, y: b.top + b.height * 0.6 }, 8 + rnd() * 5);
}

/** Fir de la un cuvânt de pe un rând la cuvântul de dedesubt, în spațiul dintre rânduri. */
function paragraphThread(el: Element, rnd: () => number): Piece | null {
  const words = wordRects(el);
  const pairs: [DOMRect, DOMRect][] = [];
  for (let i = 0; i < words.length; i++) {
    const a = words[i];
    const below = words.find((b) => b.top > a.top + a.height * 0.6 && b.top < a.top + a.height * 1.9 && Math.abs(b.left + b.width / 2 - (a.left + a.width / 2)) < 50);
    if (below) pairs.push([a, below]);
  }
  if (!pairs.length) return null;
  const [a, b] = pairs[Math.floor(rnd() * pairs.length)];
  const x1 = a.left + a.width * (0.3 + rnd() * 0.4);
  const x2 = b.left + b.width * (0.3 + rnd() * 0.4);
  return thread(el, { x: x1, y: a.bottom - 2 }, { x: x2, y: b.top + 2 }, 2);
}

function crosses(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number) {
  const d = (x2 - x1) * (y4 - y3) - (y2 - y1) * (x4 - x3);
  if (!d) return false;
  const u = ((x3 - x1) * (y4 - y3) - (y3 - y1) * (x4 - x3)) / d;
  const v = ((x3 - x1) * (y2 - y1) - (y3 - y1) * (x2 - x1)) / d;
  return u >= 0 && u <= 1 && v >= 0 && v <= 1;
}

export default function ContentWebs() {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = canvas.current!;
    const g = cv.getContext("2d");
    if (!g) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let W = 0;
    let H = 0;
    let pieces: Piece[] = [];
    let clock = 0;
    let raf = 0;
    let last = 0;
    let awake = 0;
    const mouse = { x: -999, y: -999, px: -999, py: -999, at: -99 };

    /** Alege elementele cu pânze; păstrează pânzele (și firele rupte) elementelor care au rămas la fel. */
    const scan = () => {
      const root = document.getElementById("root");
      if (!root) return;
      const outside = (el: Element) => !el.closest(".crawler, [role=dialog], .theme-menu");
      const pick = <T extends Element>(list: T[], max: number) => list.filter(outside).slice(0, max);
      const panels = pick(
        [...root.querySelectorAll(PANELS)].filter((el) => {
          const r = el.getBoundingClientRect();
          // data-no-web: cardul nu primește pânză în colț (de ex. Jurnal scanare, unde colțul e ocupat)
          return r.width >= 140 && r.height >= 56 && !el.hasAttribute("data-no-web");
        }),
        MAX.panels,
      );
      const headings = pick([...root.querySelectorAll("h1, h2")], MAX.headings);
      const paragraphs = pick(
        [...root.querySelectorAll("p")].filter((el) => {
          const r = el.getBoundingClientRect();
          return r.height > parseFloat(getComputedStyle(el).lineHeight || "20") * 1.6;
        }),
        MAX.paragraphs,
      );
      const old = new Map<Element, Piece[]>();
      for (const p of pieces) old.set(p.el, [...(old.get(p.el) ?? []), p]);
      const next: Piece[] = [];
      const seedOf = (el: Element, r: DOMRect, salt = "") => seeded(hashOf((el.textContent ?? "").slice(0, 60) + el.tagName + Math.round(r.width) + salt));
      /** păstrează pânza (cu firele rupte) dacă elementul are aceeași mărime; altfel o face din nou */
      const make = (el: Element, key: string, build: (rnd: () => number) => Piece | null, salt = "") => {
        const r = el.getBoundingClientRect();
        const kept = old.get(el)?.find((p) => p.key === key);
        if (kept && Math.abs(kept.w - r.width) < 6 && Math.abs(kept.h - r.height) < 6) return next.push(kept);
        const p = build(seedOf(el, r, salt));
        if (p) next.push(p);
      };
      // pânzele din colțurile cardurilor au fost scoase (17 dec): rămân doar firele dintre cuvinte și dintre rânduri
      if (CARD_WEBS) panels.forEach((el) => {
        const r = el.getBoundingClientRect();
        for (const c of cornersFor(seedOf(el, r, "colturi"))) make(el, `corner${c}`, (rnd) => cornerWeb(el, rnd, c), String(c));
      });
      headings.forEach((el) => make(el, "", (rnd) => headingThread(el, rnd)));
      paragraphs.forEach((el) => make(el, "", (rnd) => paragraphThread(el, rnd)));
      pieces = next;
      wake();
    };

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      W = window.innerWidth;
      H = window.innerHeight;
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      scan();
    };

    const draw = () => {
      g.clearRect(0, 0, W, H);
      const dark = document.documentElement.getAttribute("data-theme") === "dark";
      const silk = dark ? "200,255,244" : "30,40,55";
      const fresh = dark ? "18,240,140" : "8,148,90";
      const near = clock - mouse.at < 1.5;
      const normal = new Path2D();
      const lit = new Path2D();
      const loose = new Path2D();
      const glow: [Pt, Pt, number][] = [];
      for (const p of pieces) {
        // elementul a ieșit din pagină (alt ecran): poziția lui ar fi (0,0), adică pânza ar apărea în colțul ecranului
        if (!p.el.isConnected) continue;
        const r = p.el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        if (r.bottom < -60 || r.top > H + 60 || r.right < -60 || r.left > W + 60) continue;
        const P = (i: number): Pt => ({ x: r.left + p.nodes[i].x + p.nodes[i].dx, y: r.top + p.nodes[i].y + p.nodes[i].dy });
        for (const s of p.segs) {
          const a = P(s.a);
          const b = P(s.b);
          if (s.state === 1) {
            const sw = Math.sin(clock * 4 + s.a) * 2;
            loose.moveTo(a.x, a.y);
            loose.quadraticCurveTo(a.x + (b.x - a.x) * 0.3, a.y + 3, a.x + (b.x - a.x) * 0.2 + sw, a.y + 7);
            loose.moveTo(b.x, b.y);
            loose.quadraticCurveTo(b.x + (a.x - b.x) * 0.3, b.y + 3, b.x + (a.x - b.x) * 0.2 - sw, b.y + 7);
          } else if (s.state === 2) {
            const k = Math.min(1, (clock - s.t) / HEAL_TIME);
            glow.push([a, { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }, 1]);
          } else if (clock - s.born < GLOW) {
            glow.push([a, b, 1 - (clock - s.born) / GLOW]);
          } else {
            const close = near && Math.min(Math.hypot(a.x - mouse.x, a.y - mouse.y), Math.hypot(b.x - mouse.x, b.y - mouse.y)) < 90;
            const path = close ? lit : normal;
            path.moveTo(a.x, a.y);
            path.lineTo(b.x, b.y);
          }
        }
      }
      g.lineCap = "round";
      g.lineWidth = 0.9;
      g.strokeStyle = `rgba(${silk},${dark ? 0.3 : 0.28})`;
      g.stroke(normal);
      g.lineWidth = 1.1;
      g.strokeStyle = `rgba(${silk},${dark ? 0.6 : 0.5})`;
      g.stroke(lit);
      g.lineWidth = 0.9;
      g.strokeStyle = `rgba(${silk},0.22)`;
      g.stroke(loose);
      g.lineWidth = 1.3;
      for (const [a, b, k] of glow) {
        g.strokeStyle = `rgba(${fresh},${(0.25 + 0.6 * k).toFixed(2)})`;
        g.beginPath();
        g.moveTo(a.x, a.y);
        g.lineTo(b.x, b.y);
        g.stroke();
      }
    };

    /** Elasticitatea, cursorul (rupe / împinge) și refacerea; întoarce true cât mai e ceva în mișcare. */
    const step = (dt: number) => {
      let busy = false;
      const mx = mouse.x - mouse.px;
      const my = mouse.y - mouse.py;
      const moved = Math.hypot(mx, my);
      const fast = mouse.px > -900 && moved > 0.5 && moved / Math.max(dt, 1e-3) > CUT_SPEED;
      const slow = mouse.px > -900 && moved > 0.5 && !fast;
      for (const p of pieces) {
        if (!p.el.isConnected) continue;
        const r = p.el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        if (r.bottom < -60 || r.top > H + 60) continue;
        const { nodes, segs } = p;
        // cursorul în coordonatele elementului
        const x1 = mouse.px - r.left;
        const y1 = mouse.py - r.top;
        const x2 = mouse.x - r.left;
        const y2 = mouse.y - r.top;
        const fx = new Float32Array(nodes.length);
        const fy = new Float32Array(nodes.length);
        const linked = new Uint8Array(nodes.length);
        for (const s of segs) {
          const a = nodes[s.a];
          const b = nodes[s.b];
          if (s.state === 0 && fast && crosses(x1, y1, x2, y2, a.x + a.dx, a.y + a.dy, b.x + b.dx, b.y + b.dy)) {
            s.state = 1;
            s.t = clock;
            for (const n of [a, b]) if (!n.pin) {
              n.vx += (mx / moved) * 90;
              n.vy += (my / moved) * 90;
            }
          }
          if (s.state === 1 && clock - s.t > HEAL_AFTER) [s.state, s.t] = [2, clock];
          else if (s.state === 2 && clock - s.t > HEAL_TIME) [s.state, s.born] = [0, clock];
          if (s.state !== 0 || clock - s.born < GLOW) busy = true;
          if (s.state !== 0) continue;
          linked[s.a] = linked[s.b] = 1;
          fx[s.a] += 45 * (b.dx - a.dx);
          fy[s.a] += 45 * (b.dy - a.dy);
          fx[s.b] += 45 * (a.dx - b.dx);
          fy[s.b] += 45 * (a.dy - b.dy);
        }
        nodes.forEach((n, i) => {
          if (n.pin) return;
          if (slow) {
            const px = n.x + n.dx - x2;
            const py = n.y + n.dy - y2;
            const d = Math.hypot(px, py);
            if (d < 26 && d > 0.1) {
              const w = (1 - d / 26) ** 2 * 3000 * dt;
              n.vx += (px / d) * w;
              n.vy += (py / d) * w;
            }
          }
          const k = linked[i] ? 120 : 14;
          n.vx += (fx[i] - k * n.dx - 5 * n.vx) * dt;
          n.vy += (fy[i] - k * n.dy - 5 * n.vy + (linked[i] ? 0 : 160)) * dt;
          n.dx += n.vx * dt;
          n.dy += n.vy * dt;
          if (Math.abs(n.vx) + Math.abs(n.vy) > 0.5) busy = true;
        });
      }
      mouse.px = mouse.x;
      mouse.py = mouse.y;
      return busy;
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      clock += dt;
      const busy = still ? false : step(dt);
      draw();
      if (busy || clock - mouse.at < 1.6) awake = 30;
      if (--awake > 0) raf = requestAnimationFrame(tick);
      else raf = 0;
    };
    function wake() {
      if (raf) return;
      last = performance.now();
      awake = 3;
      raf = requestAnimationFrame(tick);
    }

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      if (mouse.px < -900) [mouse.px, mouse.py] = [e.clientX, e.clientY];
      [mouse.x, mouse.y, mouse.at] = [e.clientX, e.clientY, clock];
      wake();
    };
    const onLeave = () => {
      mouse.x = mouse.y = mouse.px = mouse.py = -999;
    };

    resize();
    let resizeTimer = 0;
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(resize, 150);
    };
    // pagina se schimbă (alt ecran, date încărcate): alege din nou elementele. Prima dată imediat, în cadrul următor
    // (ca pânzele să apară odată cu pagina, fără senzația de lag), apoi încă o dată după ce s-a liniștit pagina
    // (datele care vin de la server adaugă carduri). Schimbările din crawler (își rescrie SVG-ul la fiecare cadru) nu contează.
    let lastScan = 0;
    let scanFrame = 0;
    let trailTimer = 0;
    const scanNow = () => {
      lastScan = performance.now();
      scan();
    };
    const dom = new MutationObserver((records) => {
      const relevant = records.some((r) => {
        const el = r.target instanceof Element ? r.target : r.target.parentElement;
        return !el?.closest(".crawler");
      });
      if (!relevant) return;
      // pânzele elementelor scoase din pagină dispar imediat, nu abia la următoarea alegere
      const gone = pieces.filter((p) => !p.el.isConnected);
      if (gone.length) {
        pieces = pieces.filter((p) => p.el.isConnected);
        wake();
      }
      if (!scanFrame && performance.now() - lastScan > 120) {
        scanFrame = requestAnimationFrame(() => {
          scanFrame = 0;
          scanNow();
        });
      }
      window.clearTimeout(trailTimer);
      trailTimer = window.setTimeout(scanNow, 200);
    });
    const root = document.getElementById("root");
    if (root) dom.observe(root, { childList: true, subtree: true });
    const theme = new MutationObserver(wake);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", wake, { passive: true, capture: true });
    if (!still) {
      window.addEventListener("pointermove", onMove, { passive: true });
      document.documentElement.addEventListener("pointerleave", onLeave);
    }
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(resizeTimer);
      window.clearTimeout(trailTimer);
      cancelAnimationFrame(scanFrame);
      dom.disconnect();
      theme.disconnect();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", wake, { capture: true });
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return <canvas ref={canvas} aria-hidden="true" className="pointer-events-none fixed inset-0 z-[2] h-full w-full" />;
}
