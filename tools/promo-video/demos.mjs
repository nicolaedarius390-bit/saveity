// Cele 4 probe cu păianjenul, înregistrate din aplicația reală (copia de test): node demos.mjs <folder>
import path from "node:path";
import fs from "node:fs";
import { B, LOGIN, api, nameMap, baseInject, openChrome, clip, sleep } from "./common.mjs";

const OUT = process.argv[2];
const only = (process.argv[3] ?? "1234").split("");
fs.mkdirSync(OUT, { recursive: true });
await api("/auth/login", "POST", LOGIN);
console.log("reset:", JSON.stringify(await api("/reset", "POST")));
const map = await nameMap();
const cdp = await openChrome(OUT, 9367, baseInject(map));
const { ev, send } = cdp;
for (const p of ["/potriviri", "/"]) { await send("Page.navigate", { url: B + p }); await sleep(2000); }
await ev(`document.fonts.ready.then(() => 1)`);

// scanarea pornește înainte de prima probă: când începe proba 1, păianjenul citește deja rânduri
await ev(`promo.btn("Scanează").click(); 1`);
await sleep(6800);
await ev(`(() => { const c = document.querySelector("section.crawler"); const b = c.getBoundingClientRect();
  window.scrollTo({ top: Math.max(0, b.top + scrollY - 70) }); promo.zoom(1.22, b.left + b.width / 2, 70); return 1 })()`);
await sleep(1300);

// ——— 1 · după crawler: sare spre cameră, crește și face trecerea la rezultate ———
if (only.includes("1")) {
  console.log("proba 1");
  await clip(cdp, OUT, path.join(OUT, "proba-1-saritura.mp4"), 6, async (at) => {
    await at(2.3);
    console.log("   ", await ev(`(async () => {
      const sp = promo.crawlerSpider(); if (!sp) return "fără păianjen";
      const L = promo.layer;
      const dark = document.createElement("div"); dark.style.cssText = "position:absolute;inset:0;background:#05070a;opacity:0"; L.append(dark);
      const P = new PromoSpider(L, { x: sp.x, y: sp.y, heading: sp.heading, color: PROMO_COLORS.CYAN });
      P.ctl.scale = 1.22; P.ctl.speed = 0; sp.svg.style.visibility = "hidden";
      const anim = (ms, f) => new Promise((res) => { const t0 = performance.now(); const step = (n) => { const k = Math.min(1, (n - t0) / ms); f(k); k < 1 ? requestAnimationFrame(step) : res(); }; requestAnimationFrame(step); });
      // se ghemuiește (picioarele strânse), apoi se întoarce cu fața spre centru
      await anim(380, (k) => { P.ctl.tuck = 1 - 0.32 * Math.sin(k * Math.PI / 2); P.ctl.heading = sp.heading + (Math.PI / 2 - sp.heading) * k; });
      // saltul: arc spre centru, crește exponențial spre cameră
      const x0 = sp.x, y0 = sp.y, x1 = 960, y1 = 600;
      await anim(950, (k) => {
        const e = k * k * (3 - 2 * k);
        P.place(x0 + (x1 - x0) * e, y0 + (y1 - y0) * e - Math.sin(k * Math.PI) * 220);
        P.ctl.tuck = 0.68 + 0.5 * k;
        P.ctl.scale = 1.22 * Math.pow(70, k * k);
        P.ctl.glow = 3 + 10 * k;
        dark.style.opacity = String(Math.max(0, (k - 0.72) / 0.28));
      });
      // sub întuneric: rezultatele
      P.destroy(); sp.svg.style.visibility = "";
      const skip = promo.btn("Sari la rezultate"); if (skip) skip.click();
      promo.zoom(1, 960, 0);
      await new Promise((r) => setTimeout(r, 380));
      const h = [...document.querySelectorAll("h1")].find((x) => /bani/.test(x.textContent));
      if (h) window.scrollTo({ top: h.getBoundingClientRect().top + scrollY - 150 });
      await new Promise((r) => setTimeout(r, 120));
      // pe beat: se deschide un cerc din centru, cu un inel neon
      const ring = document.createElement("div");
      ring.style.cssText = "position:absolute;left:50%;top:50%;border-radius:50%;border:5px solid #12f08c;box-shadow:0 0 40px #12f08c,inset 0 0 30px rgba(18,240,140,.6);transform:translate(-50%,-50%)";
      L.append(ring);
      await anim(720, (k) => {
        const e = 1 - Math.pow(1 - k, 3); const r = e * 1250;
        dark.style.opacity = "1";
        dark.style.webkitMaskImage = dark.style.maskImage = "radial-gradient(circle at 50% 50%, transparent " + r + "px, #000 " + (r + 2) + "px)";
        ring.style.width = ring.style.height = 2 * r + "px"; ring.style.opacity = String(1 - k * 0.9);
      });
      dark.remove(); ring.remove();
      return "ok";
    })()`));
  });
}

// ——— 2 · între scene: coboară pe fir, se agață de imagine și o trage în sus ———
if (only.includes("2")) {
  console.log("proba 2");
  // pornim de pe Panou cu rezultatele (după proba 1 suntem deja acolo)
  await ev(`(() => { promo.zoom(1, 960, 0); const h = [...document.querySelectorAll("h1")].find((x) => /bani/.test(x.textContent)); if (h) window.scrollTo({ top: h.getBoundingClientRect().top + scrollY - 150 }); return 1 })()`);
  await sleep(1500);
  const snap = (await send("Page.captureScreenshot", { format: "jpeg", quality: 95 })).data;
  await clip(cdp, OUT, path.join(OUT, "proba-2-trage-scena.mp4"), 5.2, async (at) => {
    console.log("   ", await ev(`(async () => {
      const L = promo.layer;
      const img = document.createElement("img"); img.src = "data:image/jpeg;base64,${snap}";
      img.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;box-shadow:0 40px 80px rgba(0,0,0,.85),0 2px 0 #12f08c";
      L.append(img); await img.decode();
      // sub poză, scena următoare
      promo.tab("Potriviri").click(); window.scrollTo({ top: 0 });
      const P = new PromoSpider(L, { x: 960, y: -140, heading: Math.PI / 2, color: PROMO_COLORS.CYAN });
      // puncte de sprijin pe poză, ca picioarele să se prindă
      P.words = []; for (let y = 140; y < 700; y += 34) for (let x = 760; x < 1160; x += 46) P.words.push({ x, y, w: 30, h: 14 });
      P.ctl.scale = 2.2; P.ctl.glow = 5; P.ctl.thread = { x: 960, y: -20 }; P.ctl.speed = 620; P.target = { x: 960, y: 420 };
      const anim = (ms, f) => new Promise((res) => { const t0 = performance.now(); const step = (n) => { const k = Math.min(1, (n - t0) / ms); f(k); k < 1 ? requestAnimationFrame(step) : res(); }; requestAnimationFrame(step); });
      await new Promise((r) => setTimeout(r, 1650));
      // se prinde: picioarele se strâng o clipă, firul se întinde
      await anim(420, (k) => { P.ctl.tuck = 1 - 0.18 * Math.sin(k * Math.PI); });
      // trage poza în sus
      await anim(1250, (k) => {
        const e = k < 0.25 ? 0.18 * (k / 0.25) ** 2 : 0.18 + 0.82 * ((k - 0.25) / 0.75) ** 1.6;
        const dy = -e * (1080 + 560);
        img.style.transform = "translateY(" + dy + "px)";
        P.place(960, 420 + dy);
      });
      P.destroy(); img.remove();
      return "ok";
    })()`));
  });
}

// ——— 3 · finalul: coboară cu sigla agățată, se oprește în centru, sigla se aprinde neon ———
if (only.includes("3")) {
  console.log("proba 3");
  await ev(`(() => { const d = document.createElement("div"); d.id = "p3bg";
    d.style.cssText = "position:absolute;inset:0;background:radial-gradient(circle at 50% 45%,#1a2130 0%,#06080c 62%)"; promo.layer.append(d); return 1 })()`);
  await sleep(600);
  await clip(cdp, OUT, path.join(OUT, "proba-3-final-sigla.mp4"), 5.8, async (at) => {
    console.log("   ", await ev(`(async () => {
      const L = promo.layer;
      const P = new PromoSpider(L, { x: 960, y: -260, heading: -Math.PI / 2, color: PROMO_COLORS.CYAN });
      P.ctl.scale = 2.2; P.ctl.glow = 5; P.ctl.thread = { x: 960, y: -20 }; P.ctl.speed = 520; P.ctl.heading = -Math.PI / 2; P.target = { x: 960, y: 300 };
      let lit = 0, swing = 0;
      const LW = 700, LH = LW * 68 / 520;
      P.ctl.carry = (s) => {
        const lx = s.x - LW / 2 + Math.sin(swing) * 18, ly = s.y + 190;
        const glow = lit > 0 ? "drop-shadow(0 0 " + (10 + 34 * lit) + "px rgba(18,240,140," + (0.25 + 0.55 * lit) + ")) drop-shadow(0 0 " + 12 * lit + "px rgba(255,20,104,.45))" : "";
        const f = "grayscale(" + (1 - lit) + ") brightness(" + (0.28 + 0.72 * lit) + ") " + glow;
        return '<line x1="' + s.x + '" y1="' + s.y + '" x2="' + (lx + 70) + '" y2="' + (ly + 6) + '" stroke="#5eead4" stroke-width="1.1" opacity=".8"/>' +
               '<line x1="' + s.x + '" y1="' + s.y + '" x2="' + (lx + LW - 70) + '" y2="' + (ly + 6) + '" stroke="#5eead4" stroke-width="1.1" opacity=".8"/>' +
               '<image href="/saveity-logo.png" x="' + lx + '" y="' + ly + '" width="' + LW + '" height="' + LH + '" style="filter:' + f + '"/>';
      };
      const anim = (ms, f) => new Promise((res) => { const t0 = performance.now(); const step = (n) => { const k = Math.min(1, (n - t0) / ms); f(k); k < 1 ? requestAnimationFrame(step) : res(); }; requestAnimationFrame(step); });
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      await sleep(1500);
      // se oprește cu un mic leagăn
      await anim(1100, (k) => { swing = Math.sin(k * Math.PI * 3) * (1 - k) * 0.9; });
      // sigla se aprinde ca un neon: câteva sclipiri, apoi plin
      for (const [v, ms] of [[0.9, 70], [0.1, 90], [1, 60], [0.25, 120], [1, 0]]) { lit = v; await sleep(ms); }
      const sub = document.createElement("div");
      sub.textContent = "Găsește-ți banii nerevendicați.";
      sub.style.cssText = "position:absolute;left:0;right:0;top:600px;text-align:center;font:400 54px var(--font-display);color:#fff;text-shadow:0 0 26px rgba(18,240,140,.4);opacity:0;transform:translateY(16px);transition:opacity .7s ease,transform .7s ease";
      L.append(sub); requestAnimationFrame(() => { sub.style.opacity = "1"; sub.style.transform = "none"; });
      await sleep(1600);
      return "ok";
    })()`));
  });
  await ev(`promo.layer.innerHTML = ""; 1`);
}

// ——— 4 · potrivirile: aleargă peste tabel și marchează rândurile găsite ———
if (only.includes("4")) {
  console.log("proba 4");
  await ev(`(() => { promo.zoom(1, 960, 0); promo.tab("Potriviri").click(); window.scrollTo({ top: 0 }); return 1 })()`);
  await sleep(1800);
  await clip(cdp, OUT, path.join(OUT, "proba-4-tabel.mp4"), 8.5, async (at) => {
    console.log("   ", await ev(`(async () => {
      const L = promo.layer;
      const rows = [...document.querySelectorAll("table.data tbody tr[tabindex]")].map((r) => ({ el: r, b: r.getBoundingClientRect() })).filter((r) => r.b.bottom < 1040);
      // sprijin pentru picioare: rândurile de text din celule
      const words = [];
      for (const td of document.querySelectorAll("table.data tbody td")) { const rg = document.createRange(); rg.selectNodeContents(td);
        for (const r of rg.getClientRects()) if (r.width > 4 && r.bottom < 1060) words.push({ x: r.left, y: r.top, w: r.width, h: r.height }); }
      const first = rows[0].b;
      const P = new PromoSpider(L, { x: first.left - 120, y: first.top + first.height / 2, heading: 0, color: PROMO_COLORS.CYAN, words });
      P.ctl.speed = 1800; P.ctl.scale = 1.7; P.ctl.glow = 4;
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const mark = (r, fromLeft) => {
        const status = r.el.textContent.includes("de confirmat") ? "#e8ff3a" : "#12f08c";
        const d = document.createElement("div");
        d.style.cssText = "position:absolute;left:" + (r.b.left - 6) + "px;top:" + (r.b.top + 2) + "px;width:" + (r.b.width + 12) + "px;height:" + (r.b.height - 4) + "px;border:1.6px solid " + status +
          ";border-radius:8px;background:" + (status === "#12f08c" ? "rgba(18,240,140,.09)" : "rgba(232,255,58,.07)") + ";box-shadow:0 0 22px " + status + "55, inset 0 0 18px " + status + "22;" +
          "transform-origin:" + (fromLeft ? "left" : "right") + " center;transform:scaleX(0);transition:transform .55s cubic-bezier(.2,.8,.2,1)";
        L.insertBefore(d, L.firstChild); requestAnimationFrame(() => (d.style.transform = "none"));
      };
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i].b, y = r.top + r.height / 2;
        const ltr = i % 2 === 0;
        const xs = ltr ? [r.left + 30, r.right - 40] : [r.right - 40, r.left + 30];
        P.target = { x: xs[0], y };
        while (Math.hypot(P.s.x - xs[0], P.s.y - y) > 18) await sleep(16);
        mark(rows[i], ltr);
        P.target = { x: xs[1], y };
        while (Math.hypot(P.s.x - xs[1], P.s.y - y) > 18) await sleep(16);
      }
      P.target = { x: 1700, y: rows[rows.length - 1].b.bottom + 40 };
      await sleep(900);
      return "ok " + rows.length + " rânduri";
    })()`));
  });
}
cdp.close();
process.exit(0);
