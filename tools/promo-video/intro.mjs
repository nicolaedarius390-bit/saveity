// Variante pentru muzica de început (0 – 17.3 s), până la saltul păianjenului. Aceleași acorduri ca mijlocul (PROG).
export default function intro(X) {
  const { INTRO, BEAT, BAR, bar0, PROG, MUS, DRUMS, voice, Biquad, noise, rnd, mtof, env, TAU, SR, kick, hat, pad, dark } = X;
  const END = 17.3;
  const barsUntil = (t) => Math.ceil((t - bar0) / BAR);

  const subPulse = (t, m, dur, amp = 1, cut = 400) => {
    const f = new Biquad(); f.set("lp", cut, 1.2); let a = rnd(), b = rnd(); const fr = mtof(m);
    voice(MUS, t, dur, (tt) => { a = (a + fr / SR) % 1; b = (b + (fr * 1.007) / SR) % 1; return f.run(2 * a - 1 + 2 * b - 1) * env(tt, 0.004, dur * 0.45); }, { amp: amp * 0.22 });
  };
  const heart = (t, amp = 1) => {
    for (const [o, g] of [[0, 1], [0.22, 0.6]]) { let ph = 0; voice(DRUMS, t + o, 0.35, (tt) => { ph += (TAU * (42 + 40 * Math.exp(-tt * 25))) / SR; return Math.sin(ph) * Math.exp(-tt / 0.11); }, { amp: amp * g * 0.8 }); }
  };
  const keys = (t, m, amp = 1, pan = 0, dec = 1.4) => {
    const fr = mtof(m);
    voice(MUS, t, dec * 2.5, (tt) => (Math.sin(TAU * fr * tt + 1.1 * Math.exp(-tt / 0.4) * Math.sin(TAU * fr * tt)) + 0.25 * Math.sin(TAU * fr * 2 * tt) * Math.exp(-tt / 0.3)) * env(tt, 0.004, dec),
      { amp: amp * 0.11, pan, send: 0.5 });
  };
  const rim = (t, amp = 1, pan = 0.25) => { const f = new Biquad(); f.set("bp", 2600, 5); voice(DRUMS, t, 0.04, (tt) => f.run(noise()) * Math.exp(-tt / 0.008), { amp: amp * 0.35, pan, send: 0.15 }); };
  const swell = (t, dur, notes, amp = 1) => {
    for (const m of notes) { const f = new Biquad(); let p = rnd(); const fr = mtof(m);
      voice(MUS, t, dur, (tt, k, j) => { if (j % 32 === 0) f.set("lp", 250 + 2200 * k * k, 0.9); p = (p + fr / SR) % 1; return f.run(2 * p - 1) * Math.pow(k, 2) * Math.min(1, (1 - k) / 0.03); },
        { amp: (amp * 0.08) / Math.sqrt(notes.length), send: 0.4 }); }
  };
  const tom = (t, amp = 1) => { let ph = 0; voice(DRUMS, t, 0.6, (tt) => { ph += (TAU * (85 + 60 * Math.exp(-tt * 14))) / SR; return Math.sin(ph) * Math.exp(-tt / 0.2); }, { amp: amp * 0.6, send: 0.45 }); };

  // intro comun: dronă joasă pe La și un pad care crește spre sigla de la 0.57 s
  pad(0, [45, 52, 57], bar0 + 0.6, 0.9, 600);
  { const f = new Biquad(); f.set("lp", 140, 0.8); let p = 0; voice(MUS, 0, bar0 + 0.4, (tt) => { p = (p + 55 / SR) % 1; return f.run(2 * p - 1) * Math.min(1, tt / 0.3); }, { amp: 0.35 }); }

  for (let b = 0; b < barsUntil(END); b++) {
    const t = bar0 + b * BAR, ch = PROG[b % 4];
    if (t >= END) break;
    const k = (t - bar0) / (END - bar0); // 0 → 1 pe parcursul construcției

    if (INTRO === "puls") {
      // trailer tehnic: bas pulsat pe optimi + bătăi de inimă, o notă înaltă care se deschide
      pad(t, ch.pad, BAR + 0.5, 0.7, 500 + 900 * k);
      for (let q = 0; q < 8; q++) { const tq = t + (q * BEAT) / 2; if (tq < END && tq >= 3.6) subPulse(tq, ch.root - 12, BEAT * 0.45, q % 2 ? 0.7 : 1, 260 + 700 * k); }
      if (t >= 6.5) heart(t, 0.6 + 0.4 * k), heart(t + BAR / 2, 0.5 + 0.4 * k);
      if (t >= 10.5) pad(t, [76], BAR + 0.3, 0.35 + 0.4 * k, 1500 + 2500 * k);
    }
    if (INTRO === "secventa") {
      // synthwave: secvențiator pe 16-imi care se deschide treptat, kick pe 1 și 3 de la jumătate
      const SEQ = [0, 0, 12, 0, 7, 0, 12, 10, 0, 0, 12, 0, 7, 12, 10, 7];
      for (let q = 0; q < 16; q++) { const tq = t + (q * BEAT) / 4; if (tq < END && tq >= 2.9) dark(tq, ch.root + SEQ[q], q % 4 === 0 ? 1 : 0.75, 250 + 2200 * k * k, q % 2 ? 0.25 : -0.25, 0.09); }
      if (t >= 6.5) pad(t, ch.pad, BAR + 0.5, 0.6 + 0.5 * k, 800 + 1400 * k);
      if (t >= 10.5) { kick(t, 0.6); kick(t + 2 * BEAT, 0.6); }
      if (t >= 12.5) for (let q = 0; q < 4; q++) hat(t + q * BEAT + BEAT / 2, 0.5);
    }
    if (INTRO === "atmosfera") {
      // cinematic, fără ritm la început: pad-uri care respiră, umflături inverse spre fiecare măsură, ceas care accelerează, tobe joase
      pad(t, ch.pad, BAR + 0.6, 0.9, 700 + 1300 * k);
      if (t >= 2.5) swell(t + BAR - 1.2, 1.2, ch.pad.map((m) => m + 12), 0.6 + 0.6 * k);
      if (t >= 6.5) { const step = t >= 12.5 ? BEAT / 4 : BEAT / 2; for (let tq = t; tq < t + BAR && tq < END; tq += step) rim(tq, 0.45 + 0.4 * k); }
      if (t >= 10.5) { tom(t, 0.7 + 0.3 * k); tom(t + BEAT * 1.5, 0.5); }
      if (t >= 12.5) tom(t + BEAT * 3, 0.6), tom(t + BEAT * 3.5, 0.7);
    }
  }
  if (INTRO === "clape") {
    // puține acorduri, lăsate să sune; fiecare cu altă culoare, cu note-răspuns în spațiile dintre ele
    const CH = [
      { t: bar0, root: 45, n: [57, 64, 71, 72] },            // La (cvintă + 9 + 3 sus, departe): aceeași culoare, mai vagă
      { t: bar0 + 4, root: 46, n: [58, 65, 69, 76] },        // Si♭ lidian fără terță: Si♭ – Fa – La – Mi
      { t: bar0 + 8, root: 38, n: [50, 57, 67, 72] },        // Re în cvarte: Re – La – Sol – Do
      { t: bar0 + 12, root: 43, n: [55, 62, 69, 72] },       // Sol sus2/4: Sol – Re – La – Do, deschis spre salt
    ];
    const fog = (t, m, amp, pan, dec) => { const fr = mtof(m); voice(MUS, t, dec * 2.5, (tt) => (Math.sin(TAU * fr * tt + 0.55 * Math.exp(-tt / 0.6) * Math.sin(TAU * fr * tt)) + 0.15 * Math.sin(TAU * fr * 2 * tt) * Math.exp(-tt / 0.4)) * Math.min(1, tt / 0.04) * Math.exp(-tt / dec), { amp: amp * 0.1, pan, send: 0.7 }); };
    const roll = (t, notes, amp = 1, dec = 3.6) => notes.forEach((m, i) => fog(t + i * 0.13, m, (i === 0 ? 1 : 0.8) * amp, -0.35 + (i * 0.7) / notes.length, dec));
    for (const c of CH) roll(c.t, c.n);
    // răspunsuri: câte o frază scurtă în aer, între acorduri
    const ANS = [[bar0 + 2.25, 76, 0.55], [bar0 + 2.75, 74, 0.5], [bar0 + 6.5, 81, 0.45], [bar0 + 6.9, 79, 0.4], [bar0 + 7.3, 76, 0.4],
                 [bar0 + 10.25, 72, 0.5], [bar0 + 10.75, 70, 0.45], [bar0 + 11.25, 69, 0.5]];
    for (const [t, m, g] of ANS) fog(t, m, g * 0.85, 0.35, 1.8);
    // sub-basul intră la crawler și urmează acordurile
    for (const c of CH) { const t0 = Math.max(c.t, 8.57); const t1 = Math.min(c.t + 4, END); if (t1 <= t0) continue;
      let p = 0; const fr = mtof(c.root - 12), d = t1 - t0;
      voice(MUS, t0, d, (tt) => { p += (TAU * fr) / SR; return Math.sin(p) * Math.min(1, tt / 0.4) * Math.min(1, (d - tt) / 0.08); }, { amp: 0.26 }); }
    // tic-tac rar (pe timpi), apoi un pad care crește spre salt
    for (let t = bar0 + 8; t < END; t += BEAT) rim(t, 0.5 + 0.3 * ((t - 10.57) / 6.7));
    pad(bar0 + 12, [58, 62, 65, 69], END - bar0 - 12 + 0.3, 0.7, 900);
  }
}
