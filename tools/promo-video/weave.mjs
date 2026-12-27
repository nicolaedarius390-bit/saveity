// Filmează țesutul siglei din crawler (doar la prima scanare după reset): node weave.mjs <folder> <mp4>
import fs from "node:fs";
import { B, LOGIN, api, nameMap, baseInject, openChrome, clip, sleep } from "./common.mjs";
const OUT = process.argv[2], MP4 = process.argv[3]; fs.mkdirSync(OUT, { recursive: true });
await api("/auth/login", "POST", LOGIN);
console.log("reset:", JSON.stringify(await api("/reset", "POST")));
const cdp = await openChrome(OUT, 9372, baseInject(await nameMap()));
const { ev, send } = cdp;
await send("Page.navigate", { url: B + "/" }); await sleep(3000);
await ev(`document.fonts.ready.then(() => 1)`);
await ev(`promo.btn("Scanează").click(); 1`);
await sleep(250);
await ev(`(() => { const c = document.querySelector("section.crawler"); const b = c.getBoundingClientRect();
  window.scrollTo({ top: Math.max(0, b.top + scrollY - 70) }); const m = document.querySelector("main#continut"); m.style.transition = "none";
  const r = c.getBoundingClientRect(), mr = m.getBoundingClientRect(); const s = 1.75; const x = r.left + 0.49 * r.width - mr.left, y = r.top + 0.33 * r.height - mr.top; m.style.transformOrigin = "0 0"; m.style.transform = "translate(" + (960 - mr.left - s * x) + "px," + (520 - mr.top - s * y) + "px) scale(" + s + ")"; return 1 })()`);
await clip(cdp, OUT, MP4, 7, async (at) => {
  for (let i = 1; i <= 7; i++) { await at(i); console.log(i, await ev(`(document.querySelector("section.crawler")?.textContent.match(/Se încarcă[^.]{0,30}|Sari la rezultate/)?.[0]) ?? ""`)); }
});
cdp.close(); process.exit(0);
