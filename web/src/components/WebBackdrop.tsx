import { useEffect, useRef } from "react";

/**
 * Pânzele de păianjen din fundal (lângă „Aurora”): câte o pânză în colțurile ecranului (doar sus pe ecrane înguste)
 * și, pe ecranele late, câte o jumătate de pânză pe marginile din stânga și dreapta.
 * Cursorul mișcat încet întinde firele, mișcat repede le rupe; firele din jurul cursorului se luminează puțin.
 * Un fir rupt se țese singur la loc după HEAL_AFTER secunde, cu strălucirea verde a firului nou.
 * Pe fire aleargă mereu „impulsuri de date”: puncte roz și verzi pornite din colțuri, care merg mai ales spre exterior,
 * pe raze, și uneori pe inele; firul pe care trec se luminează scurt.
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
  /** fir de rază (de la colț spre margine, `a` e capătul dinspre colț); altfel fir de inel */
  spoke: boolean;
  /** când a trecut ultima oară un impuls pe el, și culoarea lui (r,g,b) */
  lit: number;
  litRgb?: string;
}

/**
 * Impulsurile de date: cât de des pornește unul (s), viteza de croazieră (px/s), câte fire parcurge, cât durează dâra (s).
 * Ca un semnal real: pornește încet și se aprinde treptat, încetinește în noduri (uneori zăbovește puțin acolo),
 * iar la capăt nu dispare brusc, ci se stinge pe loc.
 */
const PULSE_EVERY: [number, number] = [0.15, 0.4];
const PULSE_SPEED: [number, number] = [55, 95];
const PULSE_HOPS: [number, number] = [5, 12];
const PULSE_TRAIL = 1.1;
/** cât se aprinde un impuls la pornire și cât se stinge la capăt (s); cât poate zăbovi într-un nod (s) */
const PULSE_FADE_IN = 0.7;
const PULSE_FADE_OUT = 0.9;
const PULSE_LINGER: [number, number] = [0.15, 0.6];
/** cât strălucește firul după ce trece impulsul (s) */
const PULSE_LIT = 1.6;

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
  const link = (a: number, b: number, spoke = false) => segs.push({ a, b, state: 0, t: 0, born: -99, spoke, lit: -99 });
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);
  const base = Math.min(440, Math.max(260, Math.max(W, H) * 0.28));
  // colțul și direcția primei raze (în coordonatele ecranului, cu y în jos); pânza ocupă un sfert de cerc spre interior
  // în colțuri: un sfert de cerc spre interior; pe marginile din stânga și dreapta (ecrane late): o jumătate de cerc
  const corners = [
    { x: 0, y: 0, a0: 0, size: 1, span: Math.PI / 2 },
    { x: W, y: 0, a0: Math.PI / 2, size: 0.85, span: Math.PI / 2 },
    { x: W, y: H, a0: Math.PI, size: 0.75, span: Math.PI / 2 },
    { x: 0, y: H, a0: -Math.PI / 2, size: 0.65, span: Math.PI / 2 },
    { x: 0, y: H * 0.58, a0: -Math.PI / 2, size: 0.42, span: Math.PI },
    { x: W, y: H * 0.42, a0: Math.PI / 2, size: 0.38, span: Math.PI },
  ].slice(0, W < 900 ? 2 : W < 1300 || H < 650 ? 4 : 6);
  for (const c of corners) {
    const R = base * c.size;
    const spokes = c.span > 2 ? 15 : 9;
    const rings = 10;
    const hub = node(c.x, c.y, true);
    const grid: number[][] = [];
    for (let i = 0; i < spokes; i++) {
      const a = c.a0 + 0.07 + ((c.span - 0.14) * i) / (spokes - 1) + (i > 0 && i < spokes - 1 ? rnd(-0.04, 0.04) : 0);
      const row: number[] = [];
      for (let k = 0; k < rings; k++) {
        const r = R * ((k + 1) / rings) ** 1.15 * rnd(0.95, 1.04);
        row.push(node(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r));
      }
      grid.push(row);
    }
    // razele (din colț spre margine) și inelele (între razele vecine)
    for (let i = 0; i < spokes; i++) {
      link(hub, grid[i][0], true);
      for (let k = 0; k < rings - 1; k++) link(grid[i][k], grid[i][k + 1], true);
      if (i < spokes - 1) for (let k = 0; k < rings; k++) link(grid[i][k], grid[i + 1][k]);
    }
  }
  // firele fiecărui nod (pe unde merg impulsurile) și colțurile din care pornesc
  const adj: number[][] = nodes.map(() => []);
  segs.forEach((s, i) => {
    adj[s.a].push(i);
    adj[s.b].push(i);
  });
  const hubs = nodes.map((n, i) => (n.pinned ? i : -1)).filter((i) => i >= 0);
  return { nodes, segs, adj, hubs };
}

interface Pulse {
  /** nodul de pe care a pornit pe firul curent */
  node: number;
  seg: number;
  /** cât a parcurs din firul curent (0–1) */
  f: number;
  speed: number;
  hops: number;
  max: number;
  color: string;
  rgb: string;
  /** când a pornit; când s-a oprit (se stinge pe loc); până când zăbovește în nodul curent */
  born: number;
  died: number;
  hold: number;
  trail: { x: number; y: number; t: number }[];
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
    /** câte cadre la rând a stat pânza nemișcată */
    let restFrames = 0;
    const mouse = { x: -999, y: -999, px: -999, py: -999, at: -99, speed: 0 };
    let pulses: Pulse[] = [];
    let nextPulse = 0;
    const rnd = ([a, b]: [number, number]) => a + Math.random() * (b - a);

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
      pulses = [];
      draw(true);
    };

    const dark = () => document.documentElement.getAttribute("data-theme") === "dark";
    /**
     * Stratul cu pânzele se redesenează doar cât se mișcă ceva (fizică, cursor, fire rupte sau care se refac).
     * Impulsurile sunt pe stratul de deasupra, deci pânza liniștită nu mai e redesenată la fiecare cadru.
     */
    let baseFrames = 2;
    /** strălucirea capului unui impuls, desenată o singură dată (un `shadowBlur` la fiecare cadru costă mult) */
    const sprites = new Map<string, HTMLCanvasElement>();
    const glowSprite = (color: string) => {
      let c = sprites.get(color);
      if (!c) {
        c = document.createElement("canvas");
        c.width = c.height = 32;
        const x = c.getContext("2d")!;
        const r = x.createRadialGradient(16, 16, 0, 16, 16, 16);
        r.addColorStop(0, "rgba(255,255,255,1)");
        r.addColorStop(0.14, "rgba(255,255,255,0.95)");
        r.addColorStop(0.3, color);
        r.addColorStop(1, `${color}00`); // aceeași culoare, transparentă: fără margine gri pe tema luminoasă
        x.fillStyle = r;
        x.fillRect(0, 0, 32, 32);
        sprites.set(color, c);
      }
      return c;
    };
    const draw = (force = false) => {
      const base = force || baseFrames > 0;
      if (base) g.clearRect(0, 0, W, H);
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
      if (base && normal) {
        g.strokeStyle = `rgba(${silk},${isDark ? 0.14 : 0.13})`;
        g.stroke(pathNormal);
      }
      if (base && lit) {
        g.strokeStyle = `rgba(${silk},${isDark ? 0.42 : 0.36})`;
        g.lineWidth = 1.2;
        g.stroke(pathLit);
      }
      if (base) {
        g.lineWidth = 1;
        g.strokeStyle = `rgba(${silk},0.12)`;
        g.stroke(pathLoose);
      }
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
      // impulsurile: firul pe care au trecut, dâra și capul alb
      gg.lineWidth = 1.2;
      for (let si = 0; si < segs.length; si++) {
        const s = segs[si];
        const k = 1 - (clock - s.lit) / PULSE_LIT;
        if (k <= 0 || s.state !== 0) continue;
        const a = P(s.a);
        const b = P(s.b);
        gg.strokeStyle = `rgba(${s.litRgb ?? "255,120,190"},${(0.04 + 0.2 * k) * k})`;
        gg.beginPath();
        gg.moveTo(a.x, a.y);
        gg.lineTo(b.x, b.y);
        gg.stroke();
      }
      gg.lineWidth = 1.6;
      for (const p of pulses) {
        // cât de aprins e: crește la pornire, scade după ce s-a oprit; plus o pâlpâire ușoară
        const env =
          Math.min(1, (clock - p.born) / PULSE_FADE_IN) *
          (p.died < 0 ? 1 : Math.max(0, 1 - (clock - p.died) / PULSE_FADE_OUT)) *
          (0.85 + 0.15 * Math.sin(clock * 9 + p.born * 7));
        gg.strokeStyle = p.color;
        // dâra pe 6 bucăți, fiecare cu transparența ei (mai puține apeluri decât un segment pe cadru)
        const n = p.trail.length;
        const parts = 6;
        for (let q = 0; q < parts; q++) {
          const i0 = Math.floor((q * (n - 1)) / parts);
          const i1 = Math.floor(((q + 1) * (n - 1)) / parts);
          if (i1 <= i0) continue;
          const age = (clock - p.trail[i1].t) / PULSE_TRAIL;
          const alpha = Math.max(0, 1 - age) ** 1.6 * 0.75 * env;
          if (alpha <= 0.01) continue;
          gg.beginPath();
          gg.moveTo(p.trail[i0].x, p.trail[i0].y);
          for (let i = i0 + 1; i <= i1; i++) gg.lineTo(p.trail[i].x, p.trail[i].y);
          gg.globalAlpha = alpha * 0.25; // halou
          gg.lineWidth = 5;
          gg.stroke();
          gg.globalAlpha = alpha;
          gg.lineWidth = 1.6;
          gg.stroke();
        }
        const h = p.trail[n - 1];
        if (!h || env <= 0) continue;
        gg.globalAlpha = env;
        gg.drawImage(glowSprite(p.color), h.x - 8, h.y - 8, 16, 16);
      }
      gg.globalAlpha = 1;
      gg.shadowBlur = 0;
    };

    /** Impulsurile: pornesc din colțuri, merg din fir în fir (mai ales spre exterior), se opresc la un fir rupt. */
    const movePulses = (dt: number) => {
      const { nodes, segs, adj, hubs } = web;
      const P = (i: number) => ({ x: nodes[i].x + nodes[i].dx, y: nodes[i].y + nodes[i].dy });
      const other = (si: number, n: number) => (segs[si].a === n ? segs[si].b : segs[si].a);
      if (clock > nextPulse && hubs.length > 0) {
        nextPulse = clock + rnd(PULSE_EVERY);
        const hub = hubs[Math.floor(Math.random() * hubs.length)];
        const out = adj[hub].filter((i) => segs[i].state === 0);
        if (out.length > 0) {
          pulses.push({
            node: hub,
            seg: out[Math.floor(Math.random() * out.length)],
            f: 0,
            speed: rnd(PULSE_SPEED),
            hops: 0,
            max: Math.floor(rnd(PULSE_HOPS)),
            ...(Math.random() < 0.5 ? { color: NEON[0][0], rgb: "255,20,104" } : { color: NEON[0][1], rgb: "18,240,140" }),
            born: clock,
            died: -1,
            hold: 0,
            trail: [],
          });
        }
      }
      const stop = (p: Pulse) => {
        if (p.died < 0) p.died = clock;
      };
      for (const p of pulses) {
        while (p.trail.length > 1 && clock - p.trail[0].t > PULSE_TRAIL) p.trail.shift();
        if (p.died >= 0 || clock < p.hold) continue;
        const s = segs[p.seg];
        if (s.state !== 0) {
          stop(p); // firul s-a rupt sub el: impulsul se stinge pe loc
          continue;
        }
        const a = P(p.node);
        const b = P(other(p.seg, p.node));
        // încetinește spre noduri și accelerează la mijlocul firului
        const ease = 0.45 + 0.55 * Math.sin(Math.PI * Math.min(1, p.f));
        p.f += (p.speed * ease * dt) / Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
        s.lit = clock;
        s.litRgb = p.rgb;
        const t = Math.min(1, p.f);
        p.trail.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, t: clock });
        if (p.f < 1) continue;
        p.node = other(p.seg, p.node);
        p.f = 0;
        if (++p.hops >= p.max) {
          stop(p);
          continue;
        }
        if (Math.random() < 0.3) p.hold = clock + rnd(PULSE_LINGER);
        const next = adj[p.node].filter((i) => i !== p.seg && segs[i].state === 0);
        if (next.length === 0) {
          stop(p);
          continue;
        }
        // de obicei mai departe pe rază, spre margine; altfel pe un fir oarecare (inel)
        const outward = next.find((i) => segs[i].spoke && segs[i].a === p.node);
        p.seg = outward !== undefined && Math.random() < 0.65 ? outward : next[Math.floor(Math.random() * next.length)];
      }
      pulses = pulses.filter((p) => p.died < 0 || clock - p.died < Math.max(PULSE_FADE_OUT, PULSE_TRAIL));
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
      // pânza liniștită și fără cursor: fizica nu are ce mișca, o sărim
      const calm = restFrames > 30 && clock - mouse.at > 1.6;
      const moving = calm ? 0 : physics(dt);
      restFrames = moving > 0.02 ? 0 : restFrames + 1;
      const busy = heal();
      if (!still) movePulses(dt);
      // stratul cu pânzele: cât se mișcă ceva, plus încă un cadru ca să rămână curat
      if (moving > 0.02 || busy || clock - mouse.at < 1.6) baseFrames = 2;
      draw();
      baseFrames = Math.max(0, baseFrames - 1);
      // se oprește când pânza s-a liniștit și nu mai are nimic de refăcut; o trezește mouse-ul
      // impulsurile țin animația pornită (fără ele, doar cu „reduce mișcarea”, se oprește)
      if (!still || moving > 0.5 || busy || clock - mouse.at < 1.6) awake = 30;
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
    const theme = new MutationObserver(() => draw(true));
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    if (!still) {
      wake();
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
