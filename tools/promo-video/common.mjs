// Uneltele comune pentru înregistrări: contul de test, numele inventate, Chrome prin CDP, captura cadrelor, codarea MP4.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const FFMPEG = process.env.FFMPEG || "ffmpeg";
export const B = process.env.PROMO_URL || "http://localhost:5180";
/** contul de test din copia de filmare (nu unul real): PROMO_EMAIL și PROMO_PASS */
export const LOGIN = { email: process.env.PROMO_EMAIL || "", password: process.env.PROMO_PASS || "" };
export const W = 1920, H = 1080;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HERE = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Z]:)/, "$1");

let cookie = "";
export async function api(p, method = "GET", body) {
  const r = await fetch(B + "/api" + p, { method, headers: { "content-type": "application/json", origin: B, cookie }, body: body && JSON.stringify(body) });
  const sc = r.headers.get("set-cookie");
  if (sc) cookie = sc.split(";")[0];
  return r.json().catch(() => ({}));
}

/** numele artiștilor reali din catalogul demo → nume inventate (doar pe ecran) */
export async function nameMap() {
  const cat = await api("/catalog");
  const items = Array.isArray(cat) ? cat : cat.catalog ?? cat.items ?? [];
  const freq = new Map();
  for (const t of items) for (const k of ["artists", "featured"]) for (const n of [t[k]].flat().filter(Boolean).flatMap((v) => String(v).split(/,| feat\. | ft\. | & /))) {
    const s = n.trim();
    if (s) freq.set(s, (freq.get(s) ?? 0) + 1);
  }
  const FIRST = ["Mara", "Nord", "Ilia", "Vesna", "Tavi", "Echo", "Rami", "Kora", "Lio", "Sava", "Dara", "Oren", "Nila", "Remi", "Tara", "Vio", "Ada", "Luca", "Mira", "Zori"];
  const LAST = ["Vale", "Lumen", "Sora", "Dor", "Mor", "Lune", "Stel", "Vint", "Marin", "Ardea", "Nox", "Rivo", "Selin", "Torra", "Aster"];
  const map = {};
  [...freq].sort((a, b) => b[1] - a[1]).forEach(([n], i) => (map[n] = `${FIRST[i % FIRST.length]} ${LAST[Math.floor(i / FIRST.length) % LAST.length]}`));
  map["Ina"] = map["INNA"];
  return map;
}

/** scriptul de bază pus în fiecare pagină: înlocuirea numelor, uneltele de demo ascunse, păianjenul, stratul pentru video */
export function baseInject(map) {
  const engine = fs.readFileSync(path.join(HERE, "spider-engine.js"), "utf8");
  return `${engine}
(() => {
  const MAP = ${JSON.stringify(map)};
  const fold = (s) => s.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLowerCase();
  const byKey = new Map(Object.entries(MAP).map(([k, v]) => [fold(k), v]));
  const cls = (ch) => ({ a: "[aăâ]", i: "[iî]", s: "[sșş]", t: "[tțţ]" })[ch.toLowerCase()] ?? ch.replace(/[.*+?^\${}()|[\\]\\\\]/g, "\\\\$&");
  const alts = Object.keys(MAP).sort((a, b) => b.length - a.length).map((k) => [...k].map(cls).join(""));
  const re = new RegExp("(?<![\\\\p{L}\\\\p{N}])(" + alts.join("|") + ")(?![\\\\p{L}\\\\p{N}])", "giu");
  const fix = (node) => {
    if (node.nodeType === 3) { const v = node.nodeValue; if (v && re.test(v)) { re.lastIndex = 0; node.nodeValue = v.replace(re, (m) => byKey.get(fold(m)) ?? m); } re.lastIndex = 0; return; }
    if (node.nodeType !== 1 || node.closest?.("#promo-layer")) return;
    const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT); const list = []; while (w.nextNode()) list.push(w.currentNode); list.forEach(fix);
  };
  const hideDemo = () => { for (const el of document.querySelectorAll("label, button")) { const t = el.textContent.trim();
    if (t === "mini demo" || t === "demo principal" || t === "Resetează" || t === "Resetează la demo") el.style.display = "none"; } };
  const start = () => {
    fix(document.body); hideDemo();
    new MutationObserver((ms) => { for (const m of ms) { if (m.type === "characterData") fix(m.target); m.addedNodes.forEach(fix); } hideDemo(); })
      .observe(document.body, { subtree: true, childList: true, characterData: true });
    const css = document.createElement("style");
    // zoom doar pe conținut (main), fără will-change: altfel fundalul fix (pânzele) se întinde pe toată pagina
    css.textContent = "main#continut { transition: transform 1.1s cubic-bezier(.22,.8,.26,1); }" +
      "#promo-layer { position: fixed; inset: 0; z-index: 2147483100; pointer-events: none; }";
    document.head.append(css);
    const layer = document.createElement("div"); layer.id = "promo-layer"; document.documentElement.append(layer);
    window.promo = {
      layer,
      zoom(scale, ox, oy) { const m = document.querySelector("main#continut") || document.getElementById("root"); m.style.transformOrigin = ox + "px " + oy + "px"; m.style.transform = scale === 1 ? "" : "scale(" + scale + ")"; },
      /** derulare lină, cu accelerare și frânare (fără smucituri) */
      scroll(y, ms = 1400) { const y0 = scrollY, t0 = performance.now(); return new Promise((res) => { const f = (n) => { const k = Math.min(1, (n - t0) / ms); const e = k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; window.scrollTo(0, y0 + (y - y0) * e); k < 1 ? requestAnimationFrame(f) : res(1); }; requestAnimationFrame(f); }); },
      btn(text) { return [...document.querySelectorAll("button, a")].find((x) => x.textContent.trim() === text); },
      tab(text) { return [...document.querySelectorAll("nav a, header a")].find((x) => x.textContent.trim().startsWith(text)); },
      /** poziția pe ecran a păianjenului din crawler (corpul lui), sau null */
      crawlerSpider() {
        for (const svg of document.querySelectorAll("section.crawler svg")) {
          const body = [...svg.querySelectorAll("g[transform]")].find((g) => /rotate\\(/.test(g.getAttribute("transform")));
          if (body) { const r = body.getBoundingClientRect(); const m = /rotate\\(([-\\d.]+)/.exec(body.getAttribute("transform"));
            return { svg, x: r.left + r.width / 2, y: r.top + r.height / 2, heading: (parseFloat(m[1]) * Math.PI) / 180 }; }
        }
        return null;
      },
    };
  };
  if (document.body) start(); else addEventListener("DOMContentLoaded", start);
})();`;
}

/** Chrome fără fereastră, cu CDP; `rec` adună cadrele cât `recording` e adevărat */
export async function openChrome(outDir, port, inject) {
  const chrome = spawn(process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe", [
    "--headless=new", `--remote-debugging-port=${port}`, "--remote-allow-origins=*", `--user-data-dir=${outDir}/prof`, "--hide-scrollbars",
    `--window-size=${W},${H}`, "--force-device-scale-factor=1", "about:blank",
  ]);
  let target;
  for (let i = 0; i < 40 && !target; i++) { await sleep(250); try { target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json(); } catch {} }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pend = new Map();
  const rec = { on: false, frames: [] };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pend.has(d.id)) { pend.get(d.id)(d.result ?? d.error); pend.delete(d.id); return; }
    if (d.method === "Page.screencastFrame") { send("Page.screencastFrameAck", { sessionId: d.params.sessionId }); if (rec.on) rec.frames.push({ t: d.params.metadata.timestamp, data: d.params.data }); }
    if (d.method === "Runtime.exceptionThrown") console.log("eroare în pagină:", d.params.exceptionDetails.exception?.description?.slice(0, 300));
  };
  const ev = async (e) => (await send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }))?.result?.value;
  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await send("Network.setCookie", { name: "rr_session", value: cookie.split("=").slice(1).join("="), domain: "localhost", path: "/", httpOnly: true });
  await send("Page.navigate", { url: B + "/autentificare" });
  await sleep(1200);
  await ev(`localStorage.setItem("saveity-theme","dark"); localStorage.setItem("saveity-consent", JSON.stringify({v:1,analytics:false,at:new Date().toISOString()})); 1`);
  await send("Page.addScriptToEvaluateOnNewDocument", { source: inject });
  await send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  return { send, ev, rec, close: () => { ws.close(); chrome.kill(); } };
}

/** Înregistrează `dur` secunde cât rulează `fn(at)`, apoi codează în MP4 (30 fps constant) */
export async function clip(cdp, outDir, mp4, dur, fn) {
  const fdir = path.join(outDir, "frames-" + path.basename(mp4, ".mp4"));
  fs.rmSync(fdir, { recursive: true, force: true });
  fs.mkdirSync(fdir, { recursive: true });
  cdp.rec.frames = [];
  await sleep(200);
  cdp.rec.on = true;
  const T0 = Date.now() / 1000;
  const at = async (sec) => { const w = T0 + sec - Date.now() / 1000; if (w > 0) await sleep(w * 1000); };
  await fn(at);
  await at(dur + 0.3);
  cdp.rec.on = false;
  // un cadru nou garantat la început: ultimul de dinainte de start, mutat la start
  const fr = cdp.rec.frames.filter((f) => f.t > T0);
  if (!fr.length || fr[0].t > T0 + 0.05) {
    const shot = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 92 });
    fr.unshift({ t: T0, data: shot.data });
  }
  const list = [];
  fr.forEach((f, i) => {
    const name = `f${String(i).padStart(5, "0")}.jpg`;
    fs.writeFileSync(path.join(fdir, name), Buffer.from(f.data, "base64"));
    const next = fr[i + 1]?.t ?? T0 + dur + 0.3;
    list.push(`file '${name}'`, `duration ${Math.max(0.001, next - Math.max(f.t, T0)).toFixed(4)}`);
  });
  list.push(`file 'f${String(fr.length - 1).padStart(5, "0")}.jpg'`);
  fs.writeFileSync(path.join(fdir, "list.txt"), list.join("\n"));
  const r = spawnSync(FFMPEG, ["-y", "-f", "concat", "-safe", "0", "-i", "list.txt", "-t", String(dur),
    "-vf", `fps=30,scale=${W}:${H}:flags=lanczos,format=yuv420p`, "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-movflags", "+faststart", mp4], { cwd: fdir, encoding: "utf8" });
  console.log(r.status === 0 ? `  → ${path.basename(mp4)} (${fr.length} cadre)` : r.stderr.slice(-800));
}
