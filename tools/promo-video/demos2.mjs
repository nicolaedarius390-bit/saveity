// Trei variante pentru trecerea „coboară pe fir între scene”: node demos2.mjs <folder> [ABC]
import path from "node:path";
import fs from "node:fs";
import { B, LOGIN, api, nameMap, baseInject, openChrome, clip, sleep } from "./common.mjs";

const OUT = process.argv[2];
const only = (process.argv[3] ?? "ABC").split("");
fs.mkdirSync(OUT, { recursive: true });
await api("/auth/login", "POST", LOGIN);
const map = await nameMap();
const cdp = await openChrome(OUT, 9368, baseInject(map));
const { ev, send } = cdp;
const toPanou = async () => {
  await send("Page.navigate", { url: B + "/" });
  await sleep(2600);
  await ev(`(() => { const h = [...document.querySelectorAll("h1")].find((x) => /bani/.test(x.textContent)); if (h) window.scrollTo({ top: h.getBoundingClientRect().top + scrollY - 150 }); return 1 })()`);
  await sleep(1200);
  return (await send("Page.captureScreenshot", { format: "jpeg", quality: 95 })).data;
};
await ev(`document.fonts.ready.then(() => 1)`);

// partea comună, în pagină: poza scenei de acum peste tot, iar dedesubt scena următoare
const prelude = (snap) => `
  const L = promo.layer;
  const img = document.createElement("img"); img.src = "data:image/jpeg;base64,${snap}";
  img.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%";
  L.append(img); await img.decode();
  promo.tab("Potriviri").click(); window.scrollTo({ top: 0 });
  const anim = (ms, f) => new Promise((res) => { const t0 = performance.now(); const step = (n) => { const k = Math.min(1, (n - t0) / ms); f(k); k < 1 ? requestAnimationFrame(step) : res(); }; requestAnimationFrame(step); });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const NS = "http://www.w3.org/2000/svg";
  const fx = document.createElementNS(NS, "svg"); fx.setAttribute("style", "position:absolute;inset:0;width:100%;height:100%;overflow:visible"); L.append(fx);
`;

// ——— 2A · leagănul: firul mătură ecranul, în urma lui apare scena următoare ———
if (only.includes("A")) {
  console.log("2A");
  const snap = await toPanou();
  await clip(cdp, OUT, path.join(OUT, "proba-2A-leagan.mp4"), 4.6, async () => {
    console.log("   ", await ev(`(async () => { ${prelude(snap)}
      const A = { x: 960, y: -420 }, LEN = 1080;
      const P = new PromoSpider(L, { x: 960, y: -300, heading: -Math.PI / 2, color: PROMO_COLORS.CYAN });
      P.ctl.scale = 2.2; P.ctl.glow = 6; P.ctl.speed = 0; P.ctl.heading = -Math.PI / 2;
      // coboară în stânga, pe fir (pornește din colțul de sus-stânga al pendulului)
      const pos = (th) => ({ x: A.x + Math.sin(th) * LEN, y: A.y + Math.cos(th) * LEN });
      const th0 = -0.95, th1 = 0.95;
      const clipOld = (p) => {
        // linia firului, prelungită de sus până jos; vechea scenă rămâne doar în dreapta ei
        const dx = p.x - A.x, dy = p.y - A.y;
        const xAt = (y) => A.x + (dx * (y - A.y)) / dy;
        const xt = xAt(0), xb = xAt(1080 + 300);
        img.style.clipPath = "polygon(" + xt + "px 0, 2400px 0, 2400px 1400px, " + xb + "px 1400px)";
        fx.innerHTML = '<line x1="' + xt + '" y1="0" x2="' + xb + '" y2="1380" stroke="#5eead4" stroke-width="3" style="filter:drop-shadow(0 0 10px #5eead4) drop-shadow(0 0 26px #12f08c)"/>';
      };
      P.ctl.thread = { x: A.x, y: A.y };
      // intră din stânga-sus, coborând pe fir până la amplitudine
      await anim(700, (k) => { const e = 1 - (1 - k) ** 3; const L2 = 200 + (LEN - 200) * e; const p = { x: A.x + Math.sin(th0) * L2, y: A.y + Math.cos(th0) * L2 }; P.place(p.x, p.y); clipOld(pos(th0)); });
      await wait(200);
      // leagănul: stânga → dreapta, mai repede la mijloc
      await anim(1500, (k) => { const e = 0.5 - 0.5 * Math.cos(k * Math.PI); const th = th0 + (th1 - th0) * e; const p = pos(th); P.place(p.x, p.y); P.ctl.heading = Math.atan2(A.y - p.y, A.x - p.x); clipOld(p); });
      img.remove(); fx.innerHTML = "";
      // urcă pe fir și iese din cadru
      await anim(700, (k) => { const e = k * k; const p = pos(th1); P.place(p.x + (A.x - p.x) * e * 0.3, p.y - e * 900); });
      P.destroy(); fx.remove();
      return "ok";
    })()`));
  });
}

// ——— 2B · coconul: firele prind colțurile, scena se strânge într-un cocon și urcă ———
if (only.includes("B")) {
  console.log("2B");
  const snap = await toPanou();
  await clip(cdp, OUT, path.join(OUT, "proba-2B-cocon.mp4"), 4.8, async () => {
    console.log("   ", await ev(`(async () => { ${prelude(snap)}
      const P = new PromoSpider(L, { x: 960, y: -160, heading: -Math.PI / 2, color: PROMO_COLORS.CYAN });
      P.ctl.scale = 2.2; P.ctl.glow = 6; P.ctl.thread = { x: 960, y: -20 }; P.ctl.speed = 900; P.ctl.heading = -Math.PI / 2; P.target = { x: 960, y: 470 };
      await wait(900);
      // aruncă fire spre colțuri și margini
      const pts = [[0, 0], [960, 0], [1920, 0], [1920, 540], [1920, 1080], [960, 1080], [0, 1080], [0, 540]];
      await anim(420, (k) => {
        fx.innerHTML = pts.map(([x, y]) => { const ex = 960 + (x - 960) * k, ey = 470 + (y - 470) * k;
          return '<line x1="960" y1="470" x2="' + ex + '" y2="' + ey + '" stroke="#5eead4" stroke-width="2" style="filter:drop-shadow(0 0 6px #5eead4)"/>'; }).join("");
      });
      await wait(150);
      // strânge: scena se micșorează spre păianjen și se răsucește; firele se scurtează odată cu ea
      img.style.transformOrigin = "960px 470px"; img.style.borderRadius = "0";
      await anim(900, (k) => {
        const e = k * k * (3 - 2 * k), s = 1 - 0.94 * e;
        img.style.transform = "rotate(" + 200 * e + "deg) scale(" + s + ")";
        img.style.borderRadius = 50 * e + "%"; img.style.filter = "brightness(" + (1 - 0.5 * e) + ")";
        const spin = 200 * e * Math.PI / 180;
        fx.innerHTML = pts.map(([x, y]) => { const dx = (x - 960) * s, dy = (y - 470) * s; const rx = dx * Math.cos(spin) - dy * Math.sin(spin), ry = dx * Math.sin(spin) + dy * Math.cos(spin);
          return '<line x1="960" y1="470" x2="' + (960 + rx) + '" y2="' + (470 + ry) + '" stroke="#5eead4" stroke-width="2" style="filter:drop-shadow(0 0 6px #5eead4)"/>'; }).join("") +
          // fire înfășurate în spirală peste cocon
          Array.from({ length: 7 }, (_, i) => '<ellipse cx="960" cy="' + (470 + 150 * s) + '" rx="' + (140 * s + 26) + '" ry="' + (60 * s + 12) + '" transform="rotate(' + (i * 26 + 300 * e) + ' 960 ' + (470 + 150 * s) + ')" fill="none" stroke="#5eead4" stroke-width="1.3" opacity="' + (0.25 + 0.5 * e) + '"/>').join("");
      });
      // urcă cu coconul agățat
      const cocoon = fx.innerHTML;
      await anim(800, (k) => { const e = k * k; const dy = -e * 900;
        P.place(960, 470 + dy);
        img.style.transform = "translateY(" + dy + "px) rotate(200deg) scale(.06)";
        fx.setAttribute("style", fx.getAttribute("style").replace(/transform:[^;]*;?/, "") + ";transform:translateY(" + dy + "px)");
      });
      P.destroy(); img.remove(); fx.remove();
      return "ok";
    })()`));
  });
}

// ——— 2C · impactul: cade pe fir, ecranul crapă ca o pânză și se prăbușește ———
if (only.includes("C")) {
  console.log("2C");
  const snap = await toPanou();
  await clip(cdp, OUT, path.join(OUT, "proba-2C-impact.mp4"), 4.4, async () => {
    console.log("   ", await ev(`(async () => { ${prelude(snap)}
      const P = new PromoSpider(L, { x: 960, y: -200, heading: Math.PI / 2, color: PROMO_COLORS.CYAN });
      P.ctl.scale = 2.4; P.ctl.glow = 6; P.ctl.thread = { x: 960, y: -20 }; P.ctl.speed = 0; P.ctl.heading = Math.PI / 2;
      // cădere rapidă (accelerată), cu o mică săritură la oprire
      await anim(560, (k) => P.place(960, -200 + 740 * k * k));
      await anim(260, (k) => P.place(960, 540 - Math.sin(k * Math.PI) * 26));
      // impactul: un flash, apoi crăpăturile ca o pânză (spițe + inele)
      const C = { x: 960, y: 540 };
      const spokes = Array.from({ length: 11 }, (_, i) => (i / 11) * Math.PI * 2 + 0.2);
      const flash = document.createElement("div"); flash.style.cssText = "position:absolute;inset:0;background:radial-gradient(circle at 50% 50%,rgba(255,255,255,.55),rgba(18,240,140,.2) 30%,transparent 60%)";
      L.append(flash);
      await anim(380, (k) => {
        flash.style.opacity = String(1 - k);
        const R = 1300 * (1 - (1 - k) ** 3);
        let d = spokes.map((a) => '<line x1="960" y1="540" x2="' + (960 + Math.cos(a) * R) + '" y2="' + (540 + Math.sin(a) * R) + '"/>').join("");
        for (const r of [90, 200, 340, 520, 760]) if (r < R) d += '<polygon points="' + spokes.map((a, i) => { const rr = r * (0.92 + 0.16 * ((i * 7) % 5) / 5); return (960 + Math.cos(a) * rr) + "," + (540 + Math.sin(a) * rr); }).join(" ") + '"/>';
        fx.innerHTML = '<g fill="none" stroke="#e8fff6" stroke-width="2.2" style="filter:drop-shadow(0 0 6px #12f08c) drop-shadow(0 0 14px #12f08c)">' + d + "</g>";
      });
      flash.remove();
      await wait(250);
      // ecranul se rupe pe felii (între spițe) și cade
      const parts = spokes.map((a, i) => {
        const b = spokes[(i + 1) % spokes.length] + (i === spokes.length - 1 ? Math.PI * 2 : 0);
        const piece = img.cloneNode(); const far = 2600;
        piece.style.clipPath = "polygon(960px 540px," + (960 + Math.cos(a) * far) + "px " + (540 + Math.sin(a) * far) + "px," + (960 + Math.cos((a + b) / 2) * far) + "px " + (540 + Math.sin((a + b) / 2) * far) + "px," + (960 + Math.cos(b) * far) + "px " + (540 + Math.sin(b) * far) + "px)";
        L.insertBefore(piece, fx); return { piece, a: (a + b) / 2, spin: (i % 2 ? 1 : -1) * (8 + (i * 5) % 9), delay: (i * 37) % 160 };
      });
      img.remove();
      const cracks = fx.innerHTML;
      await anim(1100, (k) => {
        parts.forEach((p) => { const t = Math.max(0, (k * 1100 - p.delay) / 940); const g = t * t;
          p.piece.style.transform = "translate(" + Math.cos(p.a) * 140 * t + "px," + (Math.sin(p.a) * 140 * t + 1500 * g) + "px) rotate(" + p.spin * t + "deg)";
          p.piece.style.opacity = String(1 - Math.max(0, t - 0.7) / 0.3); });
        fx.style.opacity = String(1 - k);
      });
      parts.forEach((p) => p.piece.remove());
      // păianjenul urcă înapoi pe fir
      await anim(600, (k) => P.place(960, 540 - 900 * k * k));
      P.destroy(); fx.remove();
      return "ok";
    })()`));
  });
}
cdp.close();
process.exit(0);
