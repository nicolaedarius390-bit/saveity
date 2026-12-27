// Păianjenul din web/src/components/Crawler.tsx (componenta Spider), portat 1:1 în JS simplu pentru video:
// același desen (8 picioare din două segmente, articulații pătrate, cleme la aterizare), același mers pe perechi în diagonală.
// În plus, pentru video: `scale` (crește spre cameră), `thread` (firul de sus), `carry` (ceva agățat sub el).
(() => {
  const CYAN = "#5eead4", YELLOW = "#e8ff3a", PINK = "#ff1468", GREEN = "#12f08c";
  const LEG_ANGLES = [-28, -62, -112, -150, 28, 62, 112, 150].map((d) => (d * Math.PI) / 180);
  const REACH = 64, SPEED = 900;
  const GAIT = [[0, 6], [4, 2], [1, 7], [5, 3]];
  const GAIT_SLOT = 55, STEP_TIME = 0.07;
  const NS = "http://www.w3.org/2000/svg";

  class PromoSpider {
    constructor(host, opts = {}) {
      this.svg = document.createElementNS(NS, "svg");
      this.svg.setAttribute("style", "position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none");
      host.append(this.svg);
      this.color = opts.color ?? CYAN;
      this.target = { x: opts.x ?? 0, y: opts.y ?? 0 };
      this.s = { x: this.target.x, y: this.target.y, heading: opts.heading ?? Math.PI / 2, feet: [] };
      this.ctl = { speed: opts.speed ?? SPEED, heading: null, tuck: 1, raised: [], scale: 1, thread: null, carry: "", glow: 3, onLand: null };
      this.words = opts.words ?? [];
      this.last = performance.now();
      this.s.feet = LEG_ANGLES.map((a) => {
        const x = this.s.x + Math.cos(this.s.heading + a) * REACH, y = this.s.y + Math.sin(this.s.heading + a) * REACH;
        return { x, y, fx: x, fy: y, tx: x, ty: y, t: 1, moving: false, up: false, grip: 0 };
      });
      this.alive = true;
      const loop = (now) => { if (!this.alive) return; this.tick(now); requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    }
    destroy() { this.alive = false; this.svg.remove(); }
    /** mută păianjenul pe loc (fără mers), cu picioarele după el */
    place(x, y) {
      const dx = x - this.s.x, dy = y - this.s.y;
      this.s.x = x; this.s.y = y; this.target = { x, y };
      for (const f of this.s.feet) { f.x += dx; f.y += dy; f.fx += dx; f.fy += dy; f.tx += dx; f.ty += dy; }
    }
    nearestWord(p) {
      let best, bd = 26 * 26;
      for (const w of this.words) {
        const c = { x: w.x + w.w / 2, y: w.y + w.h / 2 };
        const d = (c.x - p.x) ** 2 + (c.y - p.y) ** 2;
        if (d < bd) { bd = d; best = w; }
      }
      return best;
    }
    tick(now) {
      const s = this.s, ctl = this.ctl, tg = this.target;
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      const dx = tg.x - s.x, dy = tg.y - s.y, dist = Math.hypot(dx, dy);
      const step = Math.min(dist, ctl.speed * dt * Math.min(1, dist / 80 + 0.15));
      const turn = (want, rate) => {
        let diff = want - s.heading;
        while (diff > Math.PI) diff -= 2 * Math.PI;
        while (diff < -Math.PI) diff += 2 * Math.PI;
        s.heading += diff * Math.min(1, dt * rate);
      };
      if (dist > 0.5) {
        s.x += (dx / dist) * step; s.y += (dy / dist) * step;
        if (dist > 6 && ctl.heading == null) turn(Math.atan2(dy, dx), 6);
      }
      if (ctl.heading != null) turn(ctl.heading, 8);
      const vx = dist > 0.5 ? (dx / dist) * Math.min(dist, 120) : 0;
      const vy = dist > 0.5 ? (dy / dist) * Math.min(dist, 120) : 0;
      const R = REACH * ctl.tuck;
      const turnLegs = GAIT[Math.floor(now / GAIT_SLOT) % GAIT.length];
      s.feet.forEach((f, i) => {
        if (ctl.raised.includes(i)) {
          const side = LEG_ANGLES[i] > 0 ? 1 : -1;
          const w = s.heading + side * (0.38 + 0.22 * Math.sin(now * 0.02 + (side > 0 ? 0 : 2)));
          const k = Math.min(1, dt * 16);
          f.x += (s.x + Math.cos(w) * REACH * 1.15 - f.x) * k;
          f.y += (s.y + Math.sin(w) * REACH * 1.15 - f.y) * k;
          Object.assign(f, { moving: false, t: 1, up: true });
          return;
        }
        f.up = false;
        f.grip = Math.max(0, f.grip - dt / 0.18);
        const a = s.heading + LEG_ANGLES[i];
        const ix = s.x + Math.cos(a) * R, iy = s.y + Math.sin(a) * R;
        if (f.moving) {
          f.t = Math.min(1, f.t + dt / STEP_TIME);
          if (Math.hypot(f.tx - ix, f.ty - iy) > R * 0.9) { f.tx = ix; f.ty = iy; }
          const e = 1 - (1 - f.t) ** 3;
          const lift = f.t < 0.35 ? f.t / 0.35 : (1 - f.t) / 0.65;
          f.x = f.fx + (f.tx - f.fx) * e;
          f.y = f.fy + (f.ty - f.fy) * e - lift * 7;
          if (f.t >= 1) {
            f.moving = false; f.grip = 1;
            const w = this.nearestWord({ x: f.tx, y: f.ty });
            if (w && ctl.onLand) ctl.onLand(w);
          }
        } else if (Math.hypot(f.x - ix, f.y - iy) > R * 1.25 || (turnLegs.includes(i) && Math.hypot(f.x - ix, f.y - iy) > R * 0.3)) {
          const p = { x: ix + vx * 0.35, y: iy + vy * 0.35 };
          const w = this.nearestWord(p);
          const c = w ? { x: w.x + w.w / 2, y: w.y + w.h / 2 } : p;
          Object.assign(f, { fx: f.x, fy: f.y, tx: c.x, ty: c.y, t: 0, moving: true });
        }
      });
      this.draw();
    }
    draw() {
      const s = this.s, ctl = this.ctl, col = this.color;
      const legs = s.feet.map((f, i) => {
        const a = s.heading + LEG_ANGLES[i];
        const hx = s.x + Math.cos(a) * 7, hy = s.y + Math.sin(a) * 7;
        const mx = (hx + f.x) / 2, my = (hy + f.y) / 2;
        const d = Math.hypot(f.x - hx, f.y - hy);
        const lift = Math.sqrt(Math.max(0, (REACH * 0.62) ** 2 - (d / 2) ** 2)) * 0.9;
        const side = LEG_ANGLES[i] > 0 ? 1 : -1;
        const nx = (-(f.y - hy) / (d || 1)) * side, ny = ((f.x - hx) / (d || 1)) * side;
        const kx = mx + nx * lift * 0.6 - Math.cos(s.heading) * 6, ky = my + ny * lift * 0.6 - Math.sin(s.heading) * 6;
        const lc = f.up ? YELLOW : col;
        let foot = f.up || f.moving ? `<circle cx="${f.x}" cy="${f.y}" r="${f.up ? 2.8 : 1.6}" fill="${lc}"/>` : `<rect x="${f.x - 1.6}" y="${f.y - 1.6}" width="3.2" height="3.2" fill="${lc}"/>`;
        if (!f.moving && !f.up && f.grip > 0) {
          const w = 3 + 3 * f.grip;
          foot += `<path d="M${f.x - w + 1.5},${f.y - 3}h-1.5v6h1.5M${f.x + w - 1.5},${f.y - 3}h1.5v6h-1.5" fill="none" stroke="${lc}" stroke-width="1.1" opacity="${(0.4 + 0.6 * f.grip).toFixed(2)}"/>`;
        }
        return `<polyline points="${hx},${hy} ${kx},${ky} ${f.x},${f.y}" fill="none" stroke="${lc}" stroke-width="1.7" stroke-linejoin="miter"/><rect x="${kx - 2}" y="${ky - 2}" width="4" height="4" fill="${PINK}"/>${foot}`;
      }).join("");
      const deg = (s.heading * 180) / Math.PI;
      const body = `<g transform="translate(${s.x},${s.y}) rotate(${deg})">` +
        `<rect x="-15" y="-5.5" width="26" height="11" rx="5.5" fill="#07090d" stroke="${col}" stroke-width="1.8"/>` +
        `<circle cx="15" cy="0" r="4.5" fill="#07090d" stroke="${col}" stroke-width="1.6"/>` +
        `<circle cx="17" cy="-1.6" r="1" fill="${PINK}"/><circle cx="17" cy="1.6" r="1" fill="${PINK}"/>` +
        `<line x1="-11" y1="0" x2="7" y2="0" stroke="${col}" stroke-width="1" opacity=".5"/></g>`;
      const thread = ctl.thread ? `<line x1="${ctl.thread.x}" y1="${ctl.thread.y}" x2="${s.x}" y2="${s.y}" stroke="${col}" stroke-width="1.2" opacity=".85" style="filter:drop-shadow(0 0 3px ${col})"/>` : "";
      const k = ctl.scale;
      const g = `<g transform="translate(${s.x},${s.y}) scale(${k}) translate(${-s.x},${-s.y})" style="filter:drop-shadow(0 0 ${ctl.glow}px ${col})">${legs}${body}</g>`;
      const carry = typeof ctl.carry === "function" ? ctl.carry(s) : ctl.carry || "";
      this.svg.innerHTML = thread + carry + g;
    }
  }
  window.PromoSpider = PromoSpider;
  window.PROMO_COLORS = { CYAN, YELLOW, PINK, GREEN };
})();
