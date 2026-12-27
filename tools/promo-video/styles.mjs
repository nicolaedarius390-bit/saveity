// Direcțiile pentru mijlocul video-ului (de la drop până la 43 s). „techno” e în audio.mjs; aici celelalte.
export default function styles(X) {
  const { STYLE, DROP, BEAT, BAR, END, MUS, DRUMS, voice, Biquad, noise, rnd, mtof, env, bell, TAU, SR, kick, clap, hat, snare, crash, pad } = X;
  const bars = Math.ceil((END - DROP) / BAR);

  // ——— instrumente în plus ———
  /** coardă scurtă (staccato): saw-uri dezacordate, filtru mediu */
  const stac = (t, m, amp = 1, pan = 0) => {
    const f = new Biquad(); f.set("lp", 2200, 0.9); const fr = mtof(m); let a = rnd(), b = rnd(), c = rnd();
    voice(MUS, t, 0.32, (tt) => { a = (a + fr / SR) % 1; b = (b + (fr * 1.006) / SR) % 1; c = (c + (fr * 0.994) / SR) % 1;
      return f.run(2 * a - 1 + 2 * b - 1 + 2 * c - 1) * Math.min(1, tt / 0.006) * Math.exp(-tt / 0.09); }, { amp: amp * 0.1, pan, send: 0.3 });
  };
  /** „braam”: alamă joasă de trailer, cu filtrul care se deschide */
  const braam = (t, root, dur = 2.6, amp = 1) => {
    for (const [m, g] of [[root - 12, 1], [root, 0.8], [root + 7, 0.5]]) for (const det of [-0.12, 0, 0.12]) {
      const f = new Biquad(); const fr = mtof(m + det); let p = rnd();
      voice(MUS, t, dur, (tt, k, j) => { if (j % 32 === 0) f.set("lp", 120 + 1400 * Math.sin(Math.min(1, tt / 0.5) * Math.PI / 2) * Math.exp(-tt / 1.2), 1.4);
        p = (p + fr / SR) % 1; return Math.tanh(f.run(2 * p - 1) * 2) * Math.min(1, tt / 0.05) * Math.min(1, (dur - tt) / 0.5) * g; }, { amp: amp * 0.13, pan: det * 4, send: 0.45 });
    }
  };
  /** tobă mare (taiko): corp jos + zgomot */
  const taiko = (t, amp = 1) => {
    let ph = 0; const f = new Biquad(); f.set("lp", 900, 0.7);
    voice(DRUMS, t, 1.2, (tt) => { ph += (TAU * (60 + 90 * Math.exp(-tt * 18))) / SR; return Math.sin(ph) * Math.exp(-tt / 0.28) + f.run(noise()) * Math.exp(-tt / 0.05) * 0.7; }, { amp: amp * 0.85, send: 0.5 });
  };
  /** 808: sinus jos, lung, cu alunecare și ușor saturat */
  const b808 = (t, m, dur, amp = 1, slideTo = null) => {
    let ph = 0; const f0 = mtof(m), f1 = slideTo == null ? f0 : mtof(slideTo);
    voice(MUS, t, dur, (tt, k) => { const fr = f0 * Math.pow(f1 / f0, Math.min(1, Math.max(0, (k - 0.55) / 0.3))) * (1 + 0.5 * Math.exp(-tt * 40)); ph += (TAU * fr) / SR;
      return Math.tanh(Math.sin(ph) * 2.2) * Math.min(1, tt / 0.003) * Math.min(1, (dur - tt) / 0.03) * (0.55 + 0.45 * Math.exp(-tt / 0.6)); }, { amp: amp * 0.38 });
  };
  /** clopoțel întunecat / pian electric (FM simplu) */
  const bellP = (t, m, amp = 1, pan = 0, dec = 0.6) => {
    const fr = mtof(m);
    voice(MUS, t, dec * 3, (tt) => Math.sin(TAU * fr * tt + 1.6 * Math.exp(-tt / 0.25) * Math.sin(TAU * fr * 3.5 * tt)) * env(tt, 0.003, dec), { amp: amp * 0.13, pan, send: 0.4 });
  };
  const rim = (t, amp = 1) => { const f = new Biquad(); f.set("bp", 1700, 6); voice(DRUMS, t, 0.05, (tt) => f.run(noise() + Math.sin(TAU * 820 * tt)) * Math.exp(-tt / 0.01), { amp: amp * 0.4, pan: 0.2, send: 0.2 }); };
  /** stab de acord cu ecou (dub) */
  const stab = (t, notes, amp = 1, echoes = 4) => {
    for (let e = 0; e <= echoes; e++) for (const m of notes) {
      const f = new Biquad(); const fr = mtof(m); let p = rnd(); const g = Math.pow(0.5, e), tt0 = t + e * BEAT * 0.75;
      voice(MUS, tt0, 0.4, (tt, k, j) => { if (j % 32 === 0) f.set("lp", (1600 - e * 250) * Math.exp(-tt * 6) + 200, 2); p = (p + fr / SR) % 1; return f.run(2 * p - 1) * env(tt, 0.003, 0.12); },
        { amp: (amp * 0.09 * g) / notes.length * 2, pan: e % 2 ? 0.45 : -0.45, send: 0.35 });
    }
  };
  const snareBig = (t, amp = 1) => { snare(t, amp * 1.2); const f = new Biquad(); f.set("bp", 1200, 0.6); voice(DRUMS, t, 0.45, (tt) => f.run(noise()) * (tt < 0.28 ? 1 : Math.exp(-(tt - 0.28) / 0.02)) * Math.exp(-tt / 0.4), { amp: amp * 0.35, send: 0.6 }); };

  // ——— direcțiile ———
  if (STYLE === "cinematic") {
    // trailer: braam-uri pe fiecare 2 măsuri, ostinato de coarde pe optimi, taiko; Am – Am – F – E (major, din minorul armonic)
    const CH = [{ r: 45, o: [57, 60, 64] }, { r: 45, o: [57, 60, 64] }, { r: 41, o: [53, 57, 60] }, { r: 40, o: [52, 56, 59] }];
    for (let b = 0; b < bars; b++) {
      const t = DROP + b * BAR, c = CH[b % 4];
      if (b % 2 === 0) braam(t, c.r, BAR * 2 - 0.1, b === 0 ? 1.3 : 1);
      else if (b % 4 === 3) braam(t, CH[3].r, BAR, 0.8);
      const OST = [0, 0, 1, 0, 2, 0, 1, 2];
      for (let q = 0; q < 8; q++) stac(t + q * BEAT / 2, c.o[OST[q]] + 12 * (q % 4 === 3 ? 1 : 0), q % 2 ? 0.75 : 1, q % 2 ? 0.3 : -0.3);
      taiko(t, 1); taiko(t + 3 * BEAT / 2, 0.55); taiko(t + 2 * BEAT, 0.8);
      if (b % 4 === 3) for (let k = 0; k < 4; k++) taiko(t + 3 * BEAT + k * BEAT / 4, 0.4 + k * 0.15);
      if (b >= 4) pad(t, [76, 81], BAR + 0.3, 0.5, 3000);
    }
  }
  if (STYLE === "minimal") {
    // deep / minimal: mult spațiu; kick moale, rim, hat pe contratimp, sub-bas lung, stab-uri Am9 cu ecou
    const CH = [{ r: 45, n: [57, 60, 64, 67, 71] }, { r: 45, n: [57, 60, 64, 67, 71] }, { r: 41, n: [53, 57, 60, 64, 67] }, { r: 43, n: [55, 59, 62, 66, 69] }];
    for (let b = 0; b < bars; b++) {
      const t = DROP + b * BAR, c = CH[b % 4];
      for (let q = 0; q < 4; q++) { kick(t + q * BEAT, 0.75); hat(t + q * BEAT + BEAT / 2, 0.7); }
      for (const q of [3, 7, 11, 14]) if ((q + b) % 3) rim(t + q * BEAT / 4, 0.6);
      const sub = new Biquad(); let ph = 0; const fr = mtof(c.r - 12);
      voice(MUS, t, BAR, (tt) => { ph += (TAU * fr) / SR; return Math.sin(ph) * Math.min(1, tt / 0.02) * Math.min(1, (BAR - tt) / 0.05); }, { amp: 0.3 });
      stab(t + BEAT * 0.75, c.n.slice(0, 4), 1, 4);
      if (b % 2 === 1) stab(t + BEAT * 2.5, c.n.slice(1), 0.7, 3);
    }
  }
  if (STYLE === "synthwave") {
    // synthwave întunecat: bas pe optimi, tobă mare cu reverb pe 2 și 4, pad lat, arpegiu lent pe optimi; Am – F – Dm – E
    // Am9 – Sib maj7(#11) – Rem9 – Solm9: fără Fa și Mi; Sib (treapta frigică) dă culoarea întunecată, Solm întoarce spre La ca un pas în sus
    const CH = [{ r: 45, p: [57, 60, 64, 71] }, { r: 46, p: [58, 62, 64, 69] }, { r: 38, p: [53, 57, 60, 64] }, { r: 43, p: [58, 62, 65, 69] }];
    for (let b = 0; b < bars; b++) {
      const t = DROP + b * BAR, c = CH[b % 4];
      pad(t, c.p, BAR + 0.5, 1.3, 2000);
      for (let q = 0; q < 8; q++) X.bass(t + q * BEAT / 2, c.r - 12 + (q % 2 ? 12 : 0), BEAT / 2 * 0.85, q % 2 ? 0.7 : 1, 700);
      for (let q = 0; q < 4; q++) { kick(t + q * BEAT, q % 2 ? 0.7 : 1); if (q % 2) snareBig(t + q * BEAT); }
      for (let q = 0; q < 8; q++) hat(t + q * BEAT / 2 + BEAT / 4, 0.5);
      for (let q = 0; q < 8; q++) X.dark(t + q * BEAT / 2, c.p[[0, 2, 1, 3, 0, 2, 3, 1][q]] + 12, 0.7, 2400, q % 2 ? 0.4 : -0.4, 0.22);
    }
  }
  if (STYLE === "trap") {
    // trap întunecat (half-time): 808 cu alunecări, hi-hat pe 16-imi cu rafale, clap pe 3, clopoțel minor; Am – Am – F – E
    const CH = [45, 45, 41, 40];
    const MEL = [[0, 81], [0.75, 76], [1.5, 79], [2, 80], [3, 76], [3.5, 74]]; // în bătăi; Sol# dă culoarea de minor armonic
    for (let b = 0; b < bars; b++) {
      const t = DROP + b * BAR, r = CH[b % 4];
      // 808: lovituri sincopate, ultima alunecă spre acordul următor
      b808(t, r - 12, BEAT * 1.4, 1);
      b808(t + BEAT * 1.75, r - 12, BEAT * 1.0, 0.8);
      b808(t + BEAT * 3, r - 12, BEAT * 0.95, 0.9, CH[(b + 1) % 4] - 12);
      for (const k of [0, 1.75]) kick(t + k * BEAT, 0.6);
      clap(t + 2 * BEAT, 1.1); snare(t + 2 * BEAT, 0.6);
      for (let q = 0; q < 16; q++) {
        const tq = t + q * BEAT / 4;
        if ((b % 2 === 1 && q === 13) || (b % 4 === 3 && q === 6)) { for (let r2 = 0; r2 < 4; r2++) hat(tq + r2 * BEAT / 16, 0.45 + r2 * 0.1, false, 0.3); continue; }
        if (b % 4 === 1 && q >= 8 && q < 12) { for (let r3 = 0; r3 < 3; r3++) hat(tq + r3 * BEAT / 12, 0.5, false, -0.3); continue; }
        hat(tq, q % 2 ? 0.45 : 0.75, false, 0.25);
      }
      if (b % 2 === 0) for (const [bt, m] of MEL) bellP(t + bt * BEAT, m - 12, 1, 0.15, 0.5);
      pad(t, [57, 60, 64].map((m) => m + (r - 45)), BAR + 0.3, 0.55, 900);
    }
  }
  // ——— direcții care continuă clapele de la început (aceleași acorduri ca intro-ul) ———
  const KCH = [{ r: 45, n: [57, 60, 64, 71] }, { r: 46, n: [57, 62, 64, 69] }, { r: 38, n: [53, 57, 60, 64, 67] }, { r: 43, n: [58, 62, 65, 69, 74] }];
  const keys = (t, m, amp = 1, pan = 0, dec = 1.4) => { const fr = mtof(m);
    voice(MUS, t, dec * 2.5, (tt) => (Math.sin(TAU * fr * tt + 1.1 * Math.exp(-tt / 0.4) * Math.sin(TAU * fr * tt)) + 0.25 * Math.sin(TAU * fr * 2 * tt) * Math.exp(-tt / 0.3)) * env(tt, 0.004, dec), { amp: amp * 0.11, pan, send: 0.45 }); };
  const roll = (t, n, amp = 1, dec = 1.6, gap = 0.05) => n.forEach((m, i) => keys(t + i * gap, m, (i === 0 ? 1 : 0.8) * amp, -0.35 + (i * 0.7) / n.length, dec));
  const sub = (t, m, dur, amp = 1) => { let p = 0; const fr = mtof(m); voice(MUS, t, dur, (tt) => { p += (TAU * fr) / SR; return Math.sin(p) * Math.min(1, tt / 0.01) * Math.min(1, (dur - tt) / 0.04); }, { amp: amp * 0.34 }); };
  const snap = (t, amp = 1) => { const f = new Biquad(); f.set("bp", 2400, 1.6); voice(DRUMS, t, 0.25, (tt) => f.run(noise()) * (Math.exp(-tt / 0.012) + 0.4 * Math.exp(-tt / 0.07)), { amp: amp * 0.5, send: 0.45 }); };
  const softKick = (t, amp = 1) => { let ph = 0; voice(DRUMS, t, 0.4, (tt) => { ph += (TAU * (48 + 70 * Math.exp(-tt * 30))) / SR; return Math.sin(ph) * Math.exp(-tt / 0.13); }, { amp: amp * 0.85 }); X.KICKS?.push(t); };
  const crackle = (t, dur) => voice(DRUMS, t, dur, () => (rnd() < 0.0009 ? noise() * 3 : 0) + noise() * 0.004, { amp: 0.5 });
  const swing = (q) => (q % 2 ? 0.07 : 0); // 16-imi împinse (swing)

  if (STYLE === "soul") {
    // neo-soul întunecat, half-time: kick moale, snap pe 3, hi-hat cu swing, clapele pe ritm, sub-bas, fraze de clape
    crackle(DROP, END - DROP);
    for (let b = 0; b < bars; b++) {
      const t = DROP + b * BAR, c = KCH[b % 4];
      softKick(t, 1); softKick(t + 1.5 * BEAT, 0.6); if (b % 2) softKick(t + 3.5 * BEAT, 0.5);
      snap(t + 2 * BEAT, 1);
      for (let q = 0; q < 8; q++) hat(t + q * BEAT / 2 + swing(q) * BEAT, q % 2 ? 0.35 : 0.55, false, 0.2);
      roll(t, c.n, 0.9, 1.3, 0.035); roll(t + 2.5 * BEAT, c.n.slice(1), 0.55, 0.5, 0.02);
      sub(t, c.r - 12, 1.4 * BEAT, 1); sub(t + 1.5 * BEAT, c.r - 12, 1.9 * BEAT, 0.8);
      if (b % 2 === 1) [[0.5, 76], [1, 74], [1.5, 72]].forEach(([o, m]) => keys(t + (2 + o) * BEAT + swing(1) * BEAT, m + (b % 4 === 3 ? -2 : 0), 0.5, 0.35, 0.8));
    }
  }
  if (STYLE === "cinema") {
    // cinematic cu clape: ostinato de clape pe optimi, coarde joase lungi, tobe mari rare, crescendo
    for (let b = 0; b < bars; b++) {
      const t = DROP + b * BAR, c = KCH[b % 4], k = b / bars;
      const OST = [0, 2, 1, 3, 0, 2, 1, 2];
      for (let q = 0; q < 8; q++) keys(t + q * BEAT / 2, c.n[OST[q] % c.n.length] + 12 * (q === 7 ? 1 : 0), q % 2 ? 0.55 : 0.75, q % 2 ? 0.3 : -0.3, 0.45);
      pad(t, [c.r - 12, c.r - 5, c.r], BAR + 0.4, 1.2, 600 + 900 * k);
      sub(t, c.r - 12, BAR * 0.95, 0.8);
      softKick(t, 1); softKick(t + 2.5 * BEAT, 0.7);
      if (b % 2 === 1) snareBig(t + 3 * BEAT, 0.8);
      if (b >= 4) for (let q = 0; q < 4; q++) hat(t + q * BEAT + BEAT / 2, 0.45);
    }
  }
  if (STYLE === "garage") {
    // UK garage întunecat (2-step): kick sincopat, snare pe 2 și 4, hi-hat cu swing, stab-uri de clape cu ecou, sub-bas
    for (let b = 0; b < bars; b++) {
      const t = DROP + b * BAR, c = KCH[b % 4];
      softKick(t, 1); softKick(t + 2.75 * BEAT, 0.8); if (b % 2) softKick(t + 1.75 * BEAT, 0.5);
      snap(t + BEAT, 0.9); snap(t + 3 * BEAT, 0.9); X.snare(t + BEAT, 0.3); X.snare(t + 3 * BEAT, 0.3);
      for (let q = 0; q < 16; q++) if (q % 4) hat(t + q * BEAT / 4 + swing(q) * BEAT * 0.5, q % 2 ? 0.3 : 0.55, false, q % 2 ? 0.3 : -0.1);
      for (const [o, g] of [[0.5, 0.9], [1.25, 0.6], [2.5, 0.8], [3.25, 0.5]]) { roll(t + o * BEAT, c.n, g, 0.25, 0.01); roll(t + (o + 0.75) * BEAT, c.n, g * 0.35, 0.2, 0.01); }
      sub(t, c.r - 12, 0.9 * BEAT, 1); sub(t + 1.5 * BEAT, c.r - 12, 0.6 * BEAT, 0.8); sub(t + 2.75 * BEAT, c.r - 12 + (b % 2 ? 12 : 0), 1.1 * BEAT, 0.9);
      pad(t, c.n.map((m) => m + 12), BAR + 0.3, 0.45, 1800);
    }
  }
  if (STYLE === "downtempo") {
    // downtempo / electronic chill: kick pe 1 și 3, snap departe pe 2 și 4, arpegiu de clape pe 16-imi, pad și sub-bas
    for (let b = 0; b < bars; b++) {
      const t = DROP + b * BAR, c = KCH[b % 4];
      softKick(t, 1); softKick(t + 2 * BEAT, 0.8); snap(t + BEAT, 0.7); snap(t + 3 * BEAT, 0.7);
      for (let q = 0; q < 8; q++) hat(t + q * BEAT / 2 + BEAT / 4, 0.4, false, 0.25);
      const AR = [0, 1, 2, 3, 1, 2, 3, 4, 2, 3, 4, 3, 2, 1, 2, 3];
      for (let q = 0; q < 16; q++) { const n = c.n[AR[q] % c.n.length] + (AR[q] >= c.n.length ? 12 : 0); keys(t + q * BEAT / 4, n + 12, q % 4 === 0 ? 0.6 : 0.4, Math.sin(q) * 0.5, 0.35); }
      roll(t, c.n, 0.5, 1.8, 0.04);
      pad(t, c.n, BAR + 0.4, 0.7, 1300);
      sub(t, c.r - 12, BAR * 0.97, 0.9);
    }
  }
}
