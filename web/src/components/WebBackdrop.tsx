import { useEffect, useRef } from "react";

/**
 * Pânzele de păianjen din fundal (lângă „Aurora”): în colțurile ecranului (doar sus pe ecrane înguste) și, pe ecranele
 * late, pe marginile din stânga și dreapta. „Neorganizate”, dar întinse: în fiecare loc 2 pânze mari suprapuse pe margine, rotite diferit, cu raze
 * rupte, inele strâmbe și fire lipsă, plus fire rătăcite între ele.
 * Cursorul mișcat încet întinde firele, mișcat repede le rupe; firele din jurul cursorului se luminează puțin.
 * Un fir rupt se țese singur la loc după HEAL_AFTER secunde, cu strălucirea verde a firului nou.
 * Pânza-logo din crawler (Crawler.tsx) e separată: pe aceea o repară doar păianjenul.
 * Fundalul nu primește clicuri: mouse-ul se citește din `window`. Animația se oprește când nu se mișcă nimic,
 * iar cu „reduce mișcarea” pânzele stau pe loc și nu se rup.
 */

interface Node {
  /** locul de repaus */
  x: number;
  y: number;
  /** deplasarea elastică față de locul de repaus */
  dx: number;
  dy: number;
  vx: number;
  vy: number;
  /** nodul din colț (ancora) nu se mișcă */
  pinned: boolean;
}
interface Seg {
  a: number;
  b: number;
  /** 0 întreg, 1 rupt (de la `t`), 2 se țese la loc (de la `t`) */
  state: 0 | 1 | 2;
  t: number;
  /** când a fost refăcut ultima oară (pentru strălucire) */
  born: number;
}

/** după câte secunde se reface singur un fir rupt, cât durează țesutul lui, cât strălucește firul nou */
const HEAL_AFTER = 5;
const HEAL_TIME = 0.6;
const GLOW = 1.4;
/** peste viteza asta (px/s) cursorul rupe firele; sub ea doar le împinge */
const CUT_SPEED = 320;
/** culorile firului refăcut: cele din logo (roz și verde neon), plus treceri între ele */
const NEON: [string, string][] = [
  ["#ff1468", "#12f08c"],
  ["#12f08c", "#ff1468"],
  ["#ff1468", "#ff5ca1"],
  ["#12f08c", "#7dffc4"],
];

function buildWebs(W: number, H: number) {
  const nodes: Node[] = [];
  const segs: Seg[] = [];
  const node = (x: number, y: number, pinned = false) => nodes.push({ x, y, dx: 0, dy: 0, vx: 0, vy: 0, pinned }) - 1;
  const link = (a: number, b: number) => segs.push({ a, b, state: 0, t: 0, born: -99 });
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);
  const chance = (p: number) => Math.random() < p;
  const base = Math.min(560, Math.max(320, Math.max(W, H) * 0.36));

  /**
   * O pânză rotundă, „veche”: raze neregulate (unele mai scurte), inele strâmbe și distanțate inegal,
   * câteva fire de inel lipsă. Întoarce nodurile de pe margine (capătul fiecărei raze), pentru firele rătăcite.
   */
  const orb = (cx: number, cy: number, a0: number, span: number, R: number, pinHub: boolean): number[] => {
    const spokes = Math.max(4, Math.round((span / (Math.PI / 2)) * rnd(5, 7)));
    const rings = Math.round(rnd(5, 8));
    const hub = node(cx, cy, pinHub);
    // distanța inelelor: nu egală, unele mai înghesuite
    const steps: number[] = [];
    let acc = 0;
    for (let k = 0; k < rings; k++) steps.push((acc += rnd(0.8, 1.25)));
    const grid: number[][] = [];
    const edge: number[] = [];
    for (let i = 0; i < spokes; i++) {
      const raw = a0 + (span * (i + rnd(-0.3, 0.3))) / Math.max(1, spokes - 1);
      // pânza prinsă în colț sau pe margine: nicio rază pe marginea ecranului. Acolo ar fi o linie dreaptă pe care
      // cursorul n-o poate tăia (două bare perpendiculare în colț).
      const a = pinHub ? Math.min(a0 + span - 0.12, Math.max(a0 + 0.12, raw)) : raw;
      const len = chance(0.25) ? Math.round(rings * rnd(0.45, 0.85)) : rings; // unele raze rupte de mult
      const row: number[] = [];
      for (let k = 0; k < len; k++) {
        const r = R * (steps[k] / acc) * rnd(0.94, 1.05);
        const wob = rnd(-0.025, 0.025);
        row.push(node(cx + Math.cos(a + wob) * r, cy + Math.sin(a + wob) * r));
      }
      grid.push(row);
      if (row.length) edge.push(row[row.length - 1]);
    }
    for (let i = 0; i < spokes; i++) {
      if (grid[i].length) link(hub, grid[i][0]);
      for (let k = 0; k < grid[i].length - 1; k++) link(grid[i][k], grid[i][k + 1]);
      if (i < spokes - 1) {
        const n = Math.min(grid[i].length, grid[i + 1].length);
        for (let k = 0; k < n; k++) {
          if (chance(0.1)) continue; // fir de inel lipsă
          // uneori inelul sare pe inelul vecin: pânza arată cârpită
          const k2 = chance(0.05) ? Math.min(n - 1, k + 1) : k;
          link(grid[i][k], grid[i + 1][k2]);
        }
      }
    }
    return edge;
  };

  // ancorele: colțurile ecranului (sfert de cerc spre interior) și, pe ecranele late, mijlocul marginilor (jumătate de cerc)
  const anchors = [
    { x: 0, y: 0, a0: 0, size: 1, span: Math.PI / 2 },
    { x: W, y: 0, a0: Math.PI / 2, size: 0.9, span: Math.PI / 2 },
    { x: W, y: H, a0: Math.PI, size: 0.8, span: Math.PI / 2 },
    { x: 0, y: H, a0: -Math.PI / 2, size: 0.7, span: Math.PI / 2 },
    { x: 0, y: H * 0.58, a0: -Math.PI / 2, size: 0.45, span: Math.PI },
    { x: W, y: H * 0.42, a0: Math.PI / 2, size: 0.42, span: Math.PI },
  ].slice(0, W < 900 ? 2 : W < 1300 || H < 650 ? 4 : 6);
  const pin = (x: number, y: number) => node(Math.min(W, Math.max(0, x)), Math.min(H, Math.max(0, y)), true);

  for (const c of anchors) {
    // pânza principală, prinsă în colț
    const edges = [...orb(c.x, c.y, c.a0 + rnd(-0.05, 0.05), c.span, base * c.size, true)];
    // 1–2 pânze mai mici peste ea, mutate și rotite: puse una peste alta, fără ordine
    const extra = 1;
    for (let j = 0; j < extra; j++) {
      const mid = c.a0 + c.span / 2 + rnd(-c.span / 3, c.span / 3);
      const off = base * c.size * rnd(0.45, 0.75);
      const cx = c.x + Math.cos(mid) * off;
      const cy = c.y + Math.sin(mid) * off;
      const R = base * c.size * rnd(0.55, 0.8);
      const span = c.span * rnd(0.7, 1.3) + (chance(0.4) ? Math.PI / 2 : 0);
      const outer = orb(cx, cy, mid - span / 2 + rnd(-0.3, 0.3), span, R, false);
      edges.push(...outer);
      // pânza mică e legată de margine cu 2 fire lungi, ca să nu plutească
      for (let g = 0; g < 2; g++) {
        const from = outer[Math.floor(Math.random() * outer.length)];
        if (from === undefined) continue;
        const toward = chance(0.5) ? { x: nodes[from].x, y: c.y } : { x: c.x, y: nodes[from].y };
        link(from, pin(toward.x + rnd(-40, 40), toward.y + rnd(-40, 40)));
      }
    }
    // fire rătăcite: între două puncte de pe margini, unele lungi, unele care atârnă libere
    for (let k = 0; k < 2; k++) {
      const p = edges[Math.floor(Math.random() * edges.length)];
      const q = edges[Math.floor(Math.random() * edges.length)];
      if (p === undefined || q === undefined || p === q) continue;
      if (chance(0.35)) {
        // un fir care atârnă: două bucăți, capătul liber
        const m = node(nodes[p].x + rnd(-25, 25), nodes[p].y + rnd(20, 60));
        link(p, m);
      } else link(p, q);
    }
  }
  return { nodes, segs };
}

/** Segmentul p1–p2 taie segmentul p3–p4? */
function crosses(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number) {
  const d = (x2 - x1) * (y4 - y3) - (y2 - y1) * (x4 - x3);
  if (!d) return false;
  const u = ((x3 - x1) * (y4 - y3) - (y3 - y1) * (x4 - x3)) / d;
  const v = ((x3 - x1) * (y2 - y1) - (y3 - y1) * (x2 - x1)) / d;
  return u >= 0 && u <= 1 && v >= 0 && v <= 1;
}

export default function WebBackdrop() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const glowCanvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = canvas.current!;
    const cg = glowCanvas.current!;
    const g = cv.getContext("2d");
    /** stratul de deasupra „scrim”-ului: doar firele care se refac, ca neonul să nu fie stins de el */
    const gg = cg.getContext("2d");
    if (!g || !gg) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let W = 0;
    let H = 0;
    let web = buildWebs(1, 1);
    let clock = 0;
    let raf = 0;
    let last = 0;
    /** câte cadre mai desenăm după ultima mișcare (pânza se liniștește singură) */
    let awake = 0;
    const mouse = { x: -999, y: -999, px: -999, py: -999, at: -99, speed: 0 };

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      W = window.innerWidth;
      H = window.innerHeight;
      for (const c of [cv, cg]) {
        c.width = Math.round(W * dpr);
        c.height = Math.round(H * dpr);
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      gg.setTransform(dpr, 0, 0, dpr, 0, 0);
      web = buildWebs(W, H);
      draw();
    };

    const dark = () => document.documentElement.getAttribute("data-theme") === "dark";
    const draw = () => {
      g.clearRect(0, 0, W, H);
      gg.clearRect(0, 0, W, H);
      const { nodes, segs } = web;
      const P = (i: number) => ({ x: nodes[i].x + nodes[i].dx, y: nodes[i].y + nodes[i].dy });
      const isDark = dark();
      const silk = isDark ? "200,255,244" : "20,30,45";
      const nearMouse = clock - mouse.at < 1.5;
      let normal = false;
      let lit = false;
      /** firele care se țes la loc (`tip`: vârful care crește) sau abia refăcute (`k` scade spre 0) */
      const glowing: { a: { x: number; y: number }; b: { x: number; y: number }; k: number; i: number; tip: boolean }[] = [];
      g.lineCap = "round";
      const pathNormal = new Path2D();
      const pathLit = new Path2D();
      const pathLoose = new Path2D();
      for (let si = 0; si < segs.length; si++) {
        const s = segs[si];
        const a = P(s.a);
        const b = P(s.b);
        if (s.state === 1) {
          // rupt: două capete care atârnă
          const sw = Math.sin(clock * 4 + s.a) * 3;
          pathLoose.moveTo(a.x, a.y);
          pathLoose.quadraticCurveTo(a.x + (b.x - a.x) * 0.3, a.y + 4, a.x + (b.x - a.x) * 0.22 + sw, a.y + 10);
          pathLoose.moveTo(b.x, b.y);
          pathLoose.quadraticCurveTo(b.x + (a.x - b.x) * 0.3, b.y + 4, b.x + (a.x - b.x) * 0.22 - sw, b.y + 10);
          continue;
        }
        if (s.state === 2) {
          // se țese la loc: firul crește de la un capăt la celălalt
          const k = Math.min(1, (clock - s.t) / HEAL_TIME);
          glowing.push({ a, b: { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }, k: 1, i: si, tip: k < 1 });
          continue;
        }
        const age = clock - s.born;
        if (age < GLOW) {
          glowing.push({ a, b, k: 1 - age / GLOW, i: si, tip: false });
          continue;
        }
        const close =
          nearMouse && Math.min(Math.hypot(a.x - mouse.x, a.y - mouse.y), Math.hypot(b.x - mouse.x, b.y - mouse.y)) < 110;
        const p = close ? pathLit : pathNormal;
        p.moveTo(a.x, a.y);
        p.lineTo(b.x, b.y);
        if (close) lit = true;
        else normal = true;
      }
      g.lineWidth = 1;
      if (normal) {
        g.strokeStyle = `rgba(${silk},${isDark ? 0.14 : 0.13})`;
        g.stroke(pathNormal);
      }
      if (lit) {
        g.strokeStyle = `rgba(${silk},${isDark ? 0.42 : 0.36})`;
        g.lineWidth = 1.2;
        g.stroke(pathLit);
      }
      g.lineWidth = 1;
      g.strokeStyle = `rgba(${silk},0.12)`;
      g.stroke(pathLoose);
      // firul refăcut: neon în culorile logoului (roz → verde, în sensuri alternate), pe stratul de deasupra:
      // un halou larg și estompat, firul colorat și un miez alb subțire, ca un tub de neon
      gg.lineCap = "round";
      for (const s of glowing) {
        const [c1, c2] = NEON[s.i % NEON.length];
        const grad = gg.createLinearGradient(s.a.x, s.a.y, s.b.x + 0.01, s.b.y + 0.01);
        grad.addColorStop(0, c1);
        grad.addColorStop(1, c2);
        const line = () => {
          gg.beginPath();
          gg.moveTo(s.a.x, s.a.y);
          gg.lineTo(s.b.x, s.b.y);
          gg.stroke();
        };
        gg.strokeStyle = grad;
        gg.shadowColor = s.i % 2 ? c2 : c1;
        gg.globalAlpha = 0.55 * s.k;
        gg.lineWidth = 6;
        gg.shadowBlur = 22;
        line();
        gg.globalAlpha = 0.35 + 0.65 * s.k;
        gg.lineWidth = 2;
        gg.shadowBlur = 10;
        line();
        gg.strokeStyle = "#ffffff";
        gg.globalAlpha = 0.75 * s.k;
        gg.lineWidth = 0.7;
        gg.shadowBlur = 0;
        line();
        if (s.tip) {
          // vârful care țese: o scânteie albă
          gg.globalAlpha = 1;
          gg.shadowBlur = 16;
          gg.shadowColor = "#ffffff";
          gg.fillStyle = "#ffffff";
          gg.beginPath();
          gg.arc(s.b.x, s.b.y, 2.2, 0, Math.PI * 2);
          gg.fill();
        }
      }
      gg.globalAlpha = 1;
      gg.shadowBlur = 0;
    };

    /** Elasticitatea: arc spre locul de repaus + legătura cu vecinii prin firele întregi; capetele libere atârnă. */
    const physics = (dt: number) => {
      const { nodes, segs } = web;
      const fx = new Float32Array(nodes.length);
      const fy = new Float32Array(nodes.length);
      const linked = new Uint8Array(nodes.length);
      for (const s of segs) {
        if (s.state !== 0) continue;
        const a = nodes[s.a];
        const b = nodes[s.b];
        linked[s.a] = linked[s.b] = 1;
        fx[s.a] += 45 * (b.dx - a.dx);
        fy[s.a] += 45 * (b.dy - a.dy);
        fx[s.b] += 45 * (a.dx - b.dx);
        fy[s.b] += 45 * (a.dy - b.dy);
      }
      let moving = 0;
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        if (n.pinned) continue;
        const k = linked[i] ? 120 : 14;
        n.vx += (fx[i] - k * n.dx - 5 * n.vx) * dt;
        n.vy += (fy[i] - k * n.dy - 5 * n.vy + (linked[i] ? 0 : 200)) * dt;
        n.dx += n.vx * dt;
        n.dy += n.vy * dt;
        moving = Math.max(moving, Math.abs(n.vx) + Math.abs(n.vy));
      }
      return moving;
    };

    /** Cursorul: repede rupe firele pe care le taie, încet le împinge din cale. */
    const cursor = (dt: number) => {
      if (mouse.px < -900) return;
      const { nodes, segs } = web;
      const mx = mouse.x - mouse.px;
      const my = mouse.y - mouse.py;
      const moved = Math.hypot(mx, my);
      mouse.speed = moved / Math.max(dt, 1e-3);
      if (moved < 0.5) return;
      if (mouse.speed > CUT_SPEED) {
        for (const s of segs) {
          if (s.state !== 0) continue;
          const a = nodes[s.a];
          const b = nodes[s.b];
          if (!crosses(mouse.px, mouse.py, mouse.x, mouse.y, a.x + a.dx, a.y + a.dy, b.x + b.dx, b.y + b.dy)) continue;
          s.state = 1;
          s.t = clock;
          for (const n of [a, b]) {
            if (n.pinned) continue;
            n.vx += (mx / moved) * 120;
            n.vy += (my / moved) * 120;
          }
        }
      } else {
        for (const n of nodes) {
          if (n.pinned) continue;
          const px = n.x + n.dx - mouse.x;
          const py = n.y + n.dy - mouse.y;
          const d = Math.hypot(px, py);
          if (d > 40 || d < 0.1) continue;
          const w = (1 - d / 40) ** 2 * 4200 * dt;
          n.vx += (px / d) * w;
          n.vy += (py / d) * w;
        }
      }
    };

    /** Firele rupte se țes singure la loc după HEAL_AFTER secunde. Întoarce true cât mai are ce reface sau străluci. */
    const heal = () => {
      let busy = false;
      for (const s of web.segs) {
        if (s.state === 1) {
          busy = true;
          if (clock - s.t > HEAL_AFTER) {
            s.state = 2;
            s.t = clock;
          }
        } else if (s.state === 2) {
          busy = true;
          if (clock - s.t > HEAL_TIME) {
            s.state = 0;
            s.born = clock;
          }
        } else if (clock - s.born < GLOW) busy = true;
      }
      return busy;
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      clock += dt;
      cursor(dt);
      mouse.px = mouse.x;
      mouse.py = mouse.y;
      const moving = physics(dt);
      const busy = heal();
      draw();
      // se oprește când pânza s-a liniștit și nu mai are nimic de refăcut; o trezește mouse-ul
      if (moving > 0.5 || busy || clock - mouse.at < 1.6) awake = 30;
      if (--awake > 0) raf = requestAnimationFrame(tick);
      else raf = 0;
    };
    const wake = () => {
      if (raf) return;
      last = performance.now();
      awake = 30;
      raf = requestAnimationFrame(tick);
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return; // pe telefon degetul derulează pagina, nu rupe pânza
      if (mouse.px < -900) {
        mouse.px = e.clientX;
        mouse.py = e.clientY;
      }
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      mouse.at = clock;
      wake();
    };
    const onLeave = () => {
      mouse.x = mouse.y = mouse.px = mouse.py = -999;
      wake();
    };

    resize();
    let resizeTimer = 0;
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(resize, 150);
    };
    window.addEventListener("resize", onResize);
    // tema (data-theme pe <html>) schimbă culoarea firelor
    const theme = new MutationObserver(draw);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    if (!still) {
      window.addEventListener("pointermove", onMove, { passive: true });
      document.documentElement.addEventListener("pointerleave", onLeave);
    }
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(resizeTimer);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      theme.disconnect();
    };
  }, []);

  // pânza, apoi stratul care întunecă coloana de conținut, apoi neonul firelor care se refac (peste el)
  return (
    <>
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" />
      <div className="content-scrim" />
      <canvas ref={glowCanvas} className="absolute inset-0 h-full w-full" />
    </>
  );
}
