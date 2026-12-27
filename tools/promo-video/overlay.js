// stratul cu texte (intro, întrebare, subtitrări, eticheta), din prima versiune a video-ului
(() => {
  const start = () => {
    const css = document.createElement("style");
    css.textContent = `
      #promo-ov { position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; font-family: var(--font-display); color: #fff; }
      #promo-ov .full { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center;
        background: radial-gradient(circle at 50% 45%, #1a2130 0%, #06080c 62%); opacity: 0; transition: opacity .55s ease; padding: 0 220px; }
      #promo-ov .full.on { opacity: 1; }
      #promo-ov .logo { width: 760px; opacity: 0; transform: scale(.86); filter: blur(10px) drop-shadow(0 0 0 rgba(18,240,140,0));
        transition: opacity 1s ease, transform 1.4s cubic-bezier(.2,.8,.2,1), filter 1.2s ease; }
      #promo-ov .on .logo { opacity: 1; transform: scale(1); filter: blur(0) drop-shadow(0 0 38px rgba(18,240,140,.38)); }
      #promo-ov .sub { margin-top: 38px; font-size: 54px; opacity: 0; transform: translateY(18px); transition: opacity .8s ease .7s, transform .8s ease .7s;
        text-shadow: 0 0 26px rgba(18,240,140,.35); }
      #promo-ov .on .sub { opacity: 1; transform: none; }
      #p-intro { background: #030406; transition: opacity .45s ease; }
      #p-intro .stage { position: relative; width: 800px; height: 105px; }
      #p-intro .beam { position: absolute; left: 50%; top: 50%; width: 1300px; height: 4px; margin: -2px 0 0 -650px; border-radius: 4px; opacity: 0;
        background: linear-gradient(90deg, transparent, #ff1f6e 22%, #fff 50%, #12f08c 78%, transparent);
        box-shadow: 0 0 18px 4px rgba(255,255,255,.55), 0 0 60px 14px rgba(18,240,140,.35); }
      #p-intro .bloom { position: absolute; left: 50%; top: 50%; width: 1500px; height: 520px; margin: -260px 0 0 -750px; opacity: 0; border-radius: 50%;
        background: radial-gradient(closest-side, rgba(255,255,255,.55), rgba(18,240,140,.32) 45%, rgba(255,31,110,.14) 72%, transparent); transform: scale(.25, .05); }
      #p-intro .flash { position: absolute; inset: 0; opacity: 0;
        background: radial-gradient(closest-side, rgba(255,255,255,.16), transparent); }
      #p-intro .ilogo { position: absolute; inset: 0; width: 100%; opacity: 0; clip-path: inset(-80px 50% -80px 50%); }
      #p-intro .shine { position: absolute; inset: 0; opacity: 0;
        -webkit-mask-image: url(/saveity-logo.png); -webkit-mask-size: 100% 100%; -webkit-mask-repeat: no-repeat; mask-image: url(/saveity-logo.png); mask-size: 100% 100%; mask-repeat: no-repeat;
        background: linear-gradient(105deg, transparent 38%, rgba(255,255,255,.95) 50%, transparent 62%) 140% 0 / 300% 100% no-repeat; }
      #p-intro .isub { margin-top: 46px; font-size: 56px; height: 70px; letter-spacing: 1px; }
      #p-intro .isub span { display: inline-block; opacity: 0; white-space: pre; }
      #p-intro.on .beam { animation: beam 1.05s cubic-bezier(.3,.7,.2,1) forwards; }
      #p-intro.on .flash { animation: flash .9s ease-out .52s forwards; }
      #p-intro.on .bloom { animation: bloom 1.3s cubic-bezier(.2,.8,.2,1) .45s forwards; }
      #p-intro.on .ilogo { animation: logoIn 1s cubic-bezier(.2,.85,.25,1) .55s forwards, glowPulse 1.2s ease-in-out 1.55s forwards; }
      #p-intro.on .shine { animation: shine .9s cubic-bezier(.45,.1,.3,1) 1.35s forwards; }
      #p-intro.on .isub span { animation: letter .5s cubic-bezier(.2,.8,.2,1) forwards; }
      @keyframes beam { 0% { opacity: 1; transform: scaleX(0) } 50% { opacity: 1; transform: scaleX(1) } 70% { opacity: .7; transform: scaleX(1.06) } 100% { opacity: 0; transform: scaleX(1.12) } }
      @keyframes bloom { 0% { opacity: 0; transform: scale(.25, .05) } 18% { opacity: 1 } 100% { opacity: 0; transform: scale(1.1, 1.25) } }
      @keyframes flash { 0% { opacity: 0 } 18% { opacity: 1 } 100% { opacity: 0 } }
      @keyframes logoIn { 0% { opacity: 0; clip-path: inset(-80px 50% -80px 50%); transform: scale(1.1); filter: blur(12px) brightness(3) }
        35% { opacity: 1 } 100% { opacity: 1; clip-path: inset(-80px -80px -80px -80px); transform: scale(1); filter: blur(0) brightness(1) drop-shadow(0 0 22px rgba(18,240,140,.35)) } }
      @keyframes glowPulse { 0% { filter: drop-shadow(0 0 22px rgba(18,240,140,.35)) } 45% { filter: drop-shadow(0 0 46px rgba(18,240,140,.75)) drop-shadow(0 0 18px rgba(255,31,110,.5)) }
        100% { filter: drop-shadow(0 0 30px rgba(18,240,140,.45)) } }
      @keyframes shine { 0% { opacity: 1; background-position: 140% 0 } 90% { opacity: 1 } 100% { opacity: 0; background-position: -40% 0 } }
      @keyframes letter { 0% { opacity: 0; transform: translateY(14px); filter: blur(8px); text-shadow: 0 0 40px #12f08c }
        60% { opacity: 1; filter: blur(0); text-shadow: 0 0 30px #12f08c, 0 0 12px #fff } 100% { opacity: 1; transform: none; filter: none; text-shadow: 0 0 24px rgba(18,240,140,.4) } }
      #promo-ov .q { font-size: 76px; line-height: 1.22; text-shadow: 0 0 30px rgba(18,240,140,.3); }
      #promo-ov .q span { display: inline-block; opacity: 0; transform: translateY(26px); filter: blur(6px); transition: opacity .45s ease, transform .55s cubic-bezier(.2,.8,.2,1), filter .45s ease; }
      #promo-ov .q span.in { opacity: 1; transform: none; filter: none; }
      #promo-ov .q .accent { color: #12f08c; }
      #promo-ov .small { margin-top: 34px; font: 500 30px Figtree, system-ui; color: #b9c2cf; opacity: 0; transition: opacity .8s ease; }
      #promo-ov .small.in { opacity: 1; }
      #promo-ov .cap { position: absolute; left: 0; right: 0; bottom: 0; height: 330px; display: flex; flex-direction: column; justify-content: flex-end;
        padding: 0 120px 70px; background: linear-gradient(transparent, rgba(4,6,10,.94) 62%); opacity: 0; transition: opacity .5s ease; }
      #promo-ov .cap.on { opacity: 1; }
      #promo-ov .cap b { font-weight: 400; font-size: 62px; text-shadow: 0 0 28px rgba(18,240,140,.38); transform: translateY(16px); transition: transform .6s cubic-bezier(.2,.8,.2,1); }
      #promo-ov .cap.on b { transform: none; }
      #promo-ov .cap small { font: 500 30px Figtree, system-ui; color: #c4ccd8; margin-top: 10px; }
      #promo-ov .tag { position: absolute; top: 34px; right: 40px; background: #c8104f; font: 800 20px Figtree, system-ui; letter-spacing: 1.5px; padding: 8px 16px;
        border-radius: 10px; opacity: 0; transition: opacity .4s ease; }
      #promo-ov .tag.on { opacity: 1; }
      #promo-ov .click { position: absolute; width: 26px; height: 26px; margin: -13px 0 0 -13px; border-radius: 50%; border: 3px solid #12f08c; opacity: 0; }
      #promo-ov .click.go { animation: clk .7s ease-out; }
      @keyframes clk { 0% { opacity: 1; transform: scale(.4) } 100% { opacity: 0; transform: scale(2.6) } }
    `;
    document.head.append(css);
    const ov = document.createElement("div");
    ov.id = "promo-ov";
    ov.innerHTML = `
      <div class="full" id="p-intro"><div class="flash"></div><div class="bloom"></div><div class="stage"><div class="beam"></div><img class="ilogo" src="/saveity-logo.png"><div class="shine"></div></div><div class="isub" id="p-isub"></div></div>
      <div class="full" id="p-q"><div class="q" id="p-qt"></div><div class="small" id="p-qs">UCMR-ADA · UPFR · CREDIDAM publică liste cu piese ai căror titulari nu au fost găsiți.</div></div>
      <div class="full" id="p-out"><img class="logo" src="/saveity-logo.png" style="width:640px"><div class="sub">Găsește-ți banii nerevendicați.</div>
        <div class="small" style="transition-delay:1.1s">Pentru labeluri și artiști independenți</div></div>
      <div class="cap" id="p-cap"><b></b><small></small></div>
      <div class="tag" id="p-tag">DATE DEMONSTRATIVE</div>
      <div class="click" id="p-click"></div>`;
    document.documentElement.append(ov);
    const sub = "pentru artiști și labeluri";
    document.getElementById("p-isub").innerHTML = [...sub].map((ch, i) => '<span style="animation-delay:' + (1.7 + i * 0.026).toFixed(3) + 's">' + ch + '</span>').join("");
    const words = "Piesele tale ți-au fost difuzate. Ai primit tot ce ți se cuvine?".split(" ");
    document.getElementById("p-qt").innerHTML = words.map((w, i) => '<span class="' + (i >= 6 ? "accent" : "") + '">' + w + '</span>').join(" ");
    Object.assign(window.promo, {
      full(id, on) { document.getElementById(id).classList.toggle("on", on); },
      words() { [...document.querySelectorAll("#p-qt span")].forEach((s, i) => setTimeout(() => s.classList.add("in"), 140 + i * 210));
                setTimeout(() => document.getElementById("p-qs").classList.add("in"), 140 + words.length * 210 + 150); },
      outSmall() { document.querySelector("#p-out .small").classList.add("in"); },
      cap(title, sub) { const c = document.getElementById("p-cap"); if (!title) { c.classList.remove("on"); return; }
        c.classList.remove("on"); setTimeout(() => { c.querySelector("b").textContent = title; c.querySelector("small").textContent = sub || ""; c.classList.add("on"); }, title && c.classList.contains("on") ? 260 : 0); },
      tag(on) { document.getElementById("p-tag").classList.toggle("on", on); },
      clickAt(el) { const b = el.getBoundingClientRect(); const c = document.getElementById("p-click"); c.style.left = b.left + b.width / 2 + "px"; c.style.top = b.top + b.height / 2 + "px";
        c.classList.remove("go"); void c.offsetWidth; c.classList.add("go"); el.click(); },
    });
  };
  if (document.body) start(); else addEventListener("DOMContentLoaded", start);
})();
