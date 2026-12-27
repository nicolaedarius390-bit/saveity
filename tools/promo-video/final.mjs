// Video-ul complet, cu păianjenul: intro → întrebare → crawler → (1) saltul → rezultate → (2A) leagăn → potriviri
// → confirmare → (2A, invers) → artist → (3) finalul cu sigla. node final.mjs <folder> <fișier.mp4>
import fs from "node:fs";
import path from "node:path";
import { B, LOGIN, api, nameMap, baseInject, openChrome, clip, sleep } from "./common.mjs";

const OUT = process.argv[2], MP4 = process.argv[3];
const DUR = 57.2;
const HERE = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Z]:)/, "$1");
fs.mkdirSync(OUT, { recursive: true });
await api("/auth/login", "POST", LOGIN);
console.log("reset:", JSON.stringify(await api("/reset", "POST")));
const map = await nameMap();
const inject = baseInject(map) + "\n" + fs.readFileSync(path.join(HERE, "overlay.js"), "utf8");
const cdp = await openChrome(OUT, 9369, inject);
const { ev, send } = cdp;
for (const p of ["/potriviri", "/confirmare", "/"]) { await send("Page.navigate", { url: B + p }); await sleep(2000); }
await ev(`document.fonts.ready.then(() => 1)`);

// ——— bucățile din pagină ———
const ANIM = `const anim = (ms, f) => new Promise((res) => { const t0 = performance.now(); const step = (n) => { const k = Math.min(1, (n - t0) / ms); f(k); k < 1 ? requestAnimationFrame(step) : res(); }; requestAnimationFrame(step); });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));`;

const JUMP = `(async () => { ${ANIM}
  const sp = promo.crawlerSpider(); if (!sp) return "fără păianjen";
  const L = promo.layer;
  const dim = document.createElement("div"); dim.style.cssText = "position:absolute;inset:0;background:radial-gradient(circle at 50% 55%,rgba(5,7,10,.25),rgba(5,7,10,.8));opacity:0"; L.append(dim);
  const dark = document.createElement("div"); dark.style.cssText = "position:absolute;inset:0;background:#05070a;opacity:0"; L.append(dark);
  const P = new PromoSpider(L, { x: sp.x, y: sp.y, heading: sp.heading, color: PROMO_COLORS.CYAN });
  P.words = []; for (let y = 40; y < 1080; y += 38) for (let x = 30; x < 1920; x += 52) P.words.push({ x: x + ((y / 38) % 2) * 26, y, w: 26, h: 12 });
  P.ctl.scale = 1.22; P.ctl.speed = 520; sp.svg.style.visibility = "hidden";
  // 1. iese din chenarul listei și vine spre centru, tot mai mare (se apropie de cameră)
  P.target = { x: 960, y: 600 };
  await anim(1700, (k) => { const e = k * k * (3 - 2 * k); P.ctl.scale = 1.22 + 2.3 * e; P.ctl.glow = 3 + 3 * e; dim.style.opacity = String(e); });
  while (Math.hypot(P.s.x - 960, P.s.y - 600) > 6) await wait(16);
  P.place(960, 600); P.ctl.speed = 0;
  // 2. se întoarce cu fața spre cameră
  const h0 = P.s.heading; let hT = Math.PI / 2; while (hT - h0 > Math.PI) hT -= 2 * Math.PI; while (h0 - hT > Math.PI) hT += 2 * Math.PI;
  await anim(380, (k) => { P.ctl.heading = h0 + (hT - h0) * (1 - (1 - k) ** 3); });
  // 3. se ghemuiește (anticipare)
  await anim(520, (k) => { const e = Math.sin(k * Math.PI / 2); P.ctl.tuck = 1 - 0.42 * e; P.ctl.scale = 3.52 - 0.35 * e; P.ctl.glow = 6 + 6 * e; });
  await wait(130);
  // 4. saltul în cameră: picioarele se desfac, crește exponențial
  await anim(780, (k) => {
    const e = k * k;
    P.place(960, 600 - Math.sin(k * Math.PI) * 120 + 40 * k);
    P.ctl.tuck = 0.58 + 0.75 * Math.min(1, k * 1.6); P.ctl.scale = 3.17 * Math.pow(26, e); P.ctl.glow = Math.min(12, 40 / P.ctl.scale);
  });
  // 5. impact cu „lentila”: flash și tremur, apoi întuneric
  const flash = document.createElement("div"); flash.style.cssText = "position:absolute;inset:0;background:radial-gradient(circle at 50% 50%,rgba(230,255,245,.85),rgba(18,240,140,.35) 45%,transparent 75%)"; L.append(flash);
  await anim(420, (k) => {
    const a = 26 * (1 - k); L.style.transform = "translate(" + (Math.sin(k * 61) * a) + "px," + (Math.cos(k * 47) * a) + "px)";
    flash.style.opacity = String(1 - k); dark.style.opacity = String(Math.min(1, k * 1.6));
  });
  L.style.transform = ""; flash.remove();
  P.destroy(); dim.remove(); sp.svg.style.visibility = "";
  const skip = promo.btn("Sari la rezultate"); if (skip) skip.click();
  promo.zoom(1, 960, 0);
  await wait(380);
  const h = [...document.querySelectorAll("h1")].find((x) => /bani/.test(x.textContent));
  if (h) window.scrollTo({ top: h.getBoundingClientRect().top + scrollY - 150 });
  await wait(120);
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
  return "salt ok";
})()`;

/** 2A: leagănul; dir = 1 (stânga → dreapta) sau -1; `next` = codul care pune scena următoare sub poză */
const SWING = (snap, dir, next) => `(async () => { ${ANIM}
  const L = promo.layer;
  const img = document.createElement("img"); img.src = "data:image/jpeg;base64,${snap}";
  img.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%";
  L.append(img); await img.decode();
  const NS = "http://www.w3.org/2000/svg";
  const fx = document.createElementNS(NS, "svg"); fx.setAttribute("style", "position:absolute;inset:0;width:100%;height:100%;overflow:visible"); L.append(fx);
  const nextDone = (async () => { ${next} })();
  const A = { x: 960, y: -420 }, LEN = 1080, dir = ${dir};
  const P = new PromoSpider(L, { x: 960, y: -300, heading: -Math.PI / 2, color: PROMO_COLORS.CYAN });
  P.ctl.scale = 2.2; P.ctl.glow = 6; P.ctl.speed = 0; P.ctl.heading = -Math.PI / 2; P.ctl.thread = { x: A.x, y: A.y };
  const pos = (th) => ({ x: A.x + Math.sin(th) * LEN, y: A.y + Math.cos(th) * LEN });
  const th0 = -0.95 * dir, th1 = 0.95 * dir;
  const clipOld = (p) => {
    const dx = p.x - A.x, dy = p.y - A.y;
    const xAt = (y) => A.x + (dx * (y - A.y)) / dy;
    const xt = xAt(0), xb = xAt(1380);
    img.style.clipPath = dir > 0 ? "polygon(" + xt + "px 0, 2400px 0, 2400px 1400px, " + xb + "px 1400px)" : "polygon(-500px 0, " + xt + "px 0, " + xb + "px 1400px, -500px 1400px)";
    fx.innerHTML = '<line x1="' + xt + '" y1="0" x2="' + xb + '" y2="1380" stroke="#5eead4" stroke-width="3" style="filter:drop-shadow(0 0 10px #5eead4) drop-shadow(0 0 26px #12f08c)"/>';
  };
  await anim(700, (k) => { const e = 1 - (1 - k) ** 3; const L2 = 200 + (LEN - 200) * e; P.place(A.x + Math.sin(th0) * L2, A.y + Math.cos(th0) * L2); clipOld(pos(th0)); });
  await nextDone;
  await wait(200);
  await anim(1500, (k) => { const e = 0.5 - 0.5 * Math.cos(k * Math.PI); const p = pos(th0 + (th1 - th0) * e); P.place(p.x, p.y); P.ctl.heading = Math.atan2(A.y - p.y, A.x - p.x); clipOld(p); });
  img.remove(); fx.innerHTML = "";
  await anim(700, (k) => { const e = k * k; const p = pos(th1); P.place(p.x + (A.x - p.x) * e * 0.3, p.y - e * 900); });
  P.destroy(); fx.remove();
  return "leagăn ok";
})()`;

/** dizolvare: poza scenei de acum se stinge, dedesubt e deja scena următoare */
const FADE = (snap, next) => `(async () => { ${ANIM}
  const L = promo.layer;
  const img = document.createElement("img"); img.src = "data:image/jpeg;base64,${snap}";
  img.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%";
  L.append(img); await img.decode();
  ${next}
  await wait(150);
  await anim(800, (k) => { img.style.opacity = String(1 - k * k * (3 - 2 * k)); });
  img.remove();
  return "dizolvare ok";
})()`;

const FINALE = `(async () => { ${ANIM}
  const L = promo.layer;
  const bg = document.createElement("div");
  bg.style.cssText = "position:absolute;inset:0;background:radial-gradient(circle at 50% 45%,#1a2130 0%,#06080c 62%);opacity:0;transition:opacity .6s ease";
  L.append(bg); requestAnimationFrame(() => (bg.style.opacity = "1"));
  await wait(650);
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
  await wait(1500);
  await anim(1100, (k) => { swing = Math.sin(k * Math.PI * 3) * (1 - k) * 0.9; });
  for (const [v, ms] of [[0.9, 70], [0.1, 90], [1, 60], [0.25, 120], [1, 0]]) { lit = v; await wait(ms); }
  const mk = (text, top, font, color, delay) => { const d = document.createElement("div"); d.textContent = text;
    d.style.cssText = "position:absolute;left:0;right:0;top:" + top + "px;text-align:center;font:" + font + ";color:" + color + ";text-shadow:0 0 26px rgba(18,240,140,.35);opacity:0;transform:translateY(16px);transition:opacity .7s ease " + delay + "s,transform .7s ease " + delay + "s";
    L.append(d); requestAnimationFrame(() => { d.style.opacity = "1"; d.style.transform = "none"; }); };
  mk("Găsește-ți banii nerevendicați.", 600, "400 56px var(--font-display)", "#fff", 0);
  mk("Pentru labeluri și artiști independenți", 690, "500 30px Figtree, system-ui", "#b9c2cf", 0.9);
  return "final ok";
})()`;

// ——— înainte de start: ecran negru, scanarea pornește sub el ———
await ev(`document.getElementById("p-intro").style.transition = "none"; document.getElementById("p-intro").style.opacity = "1"; 1`);
await sleep(900);
await ev(`promo.btn("Scanează").click(); 1`);
await sleep(1400);

await clip(cdp, OUT, MP4, DUR, async (at) => {
  const log = (s) => console.log("  ", s);
  // intro + întrebare
  await ev(`promo.full("p-intro", true); 1`);
  await at(3.3); await ev(`promo.full("p-q", true); 1`);
  await at(3.6); await ev(`const pi = document.getElementById("p-intro"); pi.style.transition = ""; pi.style.opacity = ""; promo.full("p-intro", false); promo.words(); 1`);
  // crawlerul (zoom sub întrebare)
  await at(7.6); log(await ev(`(() => { const c = document.querySelector("section.crawler"); if (!c) return "fără crawler"; const b = c.getBoundingClientRect();
    window.scrollTo({ top: Math.max(0, b.top + scrollY - 70) }); promo.zoom(1.22, b.left + b.width / 2, 70); return "zoom ok" })()`));
  await at(8.3); await ev(`promo.full("p-q", false); 1`);
  await at(9.0); await ev(`promo.cap("Crawlerul citește listele publice", "și le compară, rând cu rând, cu catalogul tău"); promo.tag(true); 1`);
  // (1) saltul spre cameră → rezultate
  await at(14.6); await ev(`promo.cap(""); 1`);
  await at(15.0); log(await ev(JUMP));
  await at(21.4); await ev(`promo.cap("11 potriviri · 629 de rânduri citite", "suma estimată, pe fiecare organism, din listele publice"); 1`);
  // (2A) leagăn → potriviri
  await at(26); await ev(`promo.cap(""); 1`);
  await at(26.6);
  let snap = (await send("Page.captureScreenshot", { format: "jpeg", quality: 95 })).data;
  log(await ev(SWING(snap, 1, `promo.tab("Potriviri").click(); window.scrollTo({ top: 0 }); await wait(300);`)));
  await at(30); await ev(`promo.cap("Fiecare piesă, cu dovada de pe listă", "rândul brut al organismului, lângă piesa din catalog"); 1`);
  await at(31); await ev(`promo.scroll(260, 1300); 1`);
  await at(32.4); log(await ev(`(() => { const r = document.querySelector("table.data tbody tr[tabindex]"); if (r) promo.clickAt(r); return r ? "rând deschis" : "fără rând" })()`));
  await at(33.4); await ev(`promo.scroll(560, 1800); 1`);
  // confirmare (trecere simplă)
  await at(35.8); await ev(`promo.cap(""); 1`);
  await at(35.6); await ev(`promo.scroll(0, 900).then(() => promo.clickAt(promo.tab("Confirmare"))); 1`);
  await at(36.8); await ev(`promo.cap("Un om confirmă. AI-ul doar propune.", "potrivirile nesigure trec pe la tine înainte de orice cerere"); 1`);
  for (const s of [38.0, 39.6, 41.2]) { await at(s); await ev(`(() => { const b = promo.btn("Confirmă potrivirea"); if (b) promo.clickAt(b); return 1 })()`); }
  // (2A, invers) → artist
  await at(42.6); await ev(`promo.cap(""); 1`);
  await at(43.2);
  snap = (await send("Page.captureScreenshot", { format: "jpeg", quality: 95 })).data;
  log(await ev(FADE(snap, `promo.tab("Panou").click(); window.scrollTo({ top: 0 }); await wait(350);
    const a = promo.btn("Artist"); if (a) a.click(); await wait(300);
    const sel = [...document.querySelectorAll("select")].find((x) => [...x.options].some((o) => o.text.trim() === ${JSON.stringify(map["INNA"])}));
    if (sel) { const o = [...sel.options].find((o) => o.text.trim() === ${JSON.stringify(map["INNA"])}); const idx = o.index; o.textContent = "INNA";
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(sel, o.value); sel.dispatchEvent(new Event("change", { bubbles: true }));
      setInterval(() => { const s2 = [...document.querySelectorAll("select")].find((x) => x.options.length === sel.options.length); if (s2 && s2.selectedIndex !== idx) s2.selectedIndex = idx; }, 50); }
    await wait(250);`)));
  await at(45.2); await ev(`promo.cap("Casa de discuri sau artist", "labelul vede tot catalogul; artistul, doar piesele lui"); 1`);
  // (3) finalul cu sigla
  await at(50.4); await ev(`promo.cap(""); promo.tag(false); 1`);
  await at(50.8); log(await ev(FINALE));
});
cdp.close();
process.exit(0);
