// Coloana sonoră a video-ului, generată din cod (sinteză, fără eșantioane): muzică + efecte, pe momentele măsurate din video.
// node audio.mjs <ieșire.wav>
import fs from "node:fs";

const SR = 44100, DUR = 61.9, N = Math.ceil(DUR * SR);
const bus = () => [new Float32Array(N), new Float32Array(N)];
const DRUMS = bus(), MUS = bus(), SFX = bus(), REV = bus();
let seed = 12345;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const noise = () => rnd() * 2 - 1;
const TAU = Math.PI * 2;
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

function put(b, i, v, pan = 0, send = 0) {
  if (i < 0 || i >= N) return;
  const a = ((pan + 1) * Math.PI) / 4, l = Math.cos(a) * v, r = Math.sin(a) * v;
  b[0][i] += l; b[1][i] += r;
  if (send) { REV[0][i] += l * send; REV[1][i] += r * send; }
}
/** o voce: gen(tt, k, i) întoarce eșantionul; tt = secunde de la start, k = 0..1 */
function voice(b, t, dur, gen, { pan = 0, send = 0, amp = 1 } = {}) {
  const i0 = Math.round(t * SR), n = Math.round(dur * SR);
  for (let j = 0; j < n; j++) {
    const p = typeof pan === "function" ? pan(j / n) : pan;
    put(b, i0 + j, gen(j / SR, j / n, j) * amp, p, send);
  }
}
class Biquad {
  constructor() { this.x1 = this.x2 = this.y1 = this.y2 = 0; this.set("lp", 1000, 0.7); }
  set(type, f, q) {
    f = Math.max(20, Math.min(f, SR * 0.45));
    const w = (TAU * f) / SR, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q);
    let b0, b1, b2;
    if (type === "lp") { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; }
    else if (type === "hp") { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; }
    else { b0 = al; b1 = 0; b2 = -al; }
    const a0 = 1 + al;
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = (-2 * c) / a0; this.a2 = (1 - al) / a0;
  }
  run(x) { const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2; this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y; return y; }
}
const env = (tt, a, d) => (tt < a ? tt / a : Math.exp(-(tt - a) / d));
const bell = (k) => Math.sin(Math.PI * Math.min(1, Math.max(0, k)));

// ——— instrumente ———
function kick(t, amp = 1) {
  let ph = 0;
  voice(DRUMS, t, 0.5, (tt) => { const f = 45 + 110 * Math.exp(-tt * 28); ph += (TAU * f) / SR; return Math.sin(ph) * Math.exp(-tt * 7) + (tt < 0.004 ? noise() * 0.4 : 0); }, { amp: amp * 0.9 });
  KICKS.push(t);
}
const KICKS = [];
function clap(t, amp = 1) {
  const f = new Biquad(); f.set("bp", 1500, 1.2);
  voice(DRUMS, t, 0.3, (tt) => { const e = [0, 0.011, 0.022].reduce((s, o) => s + (tt >= o ? Math.exp(-(tt - o) / (o === 0.022 ? 0.09 : 0.01)) : 0), 0); return f.run(noise()) * e; }, { amp: amp * 0.55, send: 0.25 });
}
function hat(t, amp = 1, open = false, pan = 0.15) {
  const f = new Biquad(); f.set("hp", 7500, 0.7);
  voice(DRUMS, t, open ? 0.35 : 0.06, (tt) => f.run(noise()) * Math.exp(-tt / (open ? 0.12 : 0.018)), { amp: amp * 0.22, pan });
}
function snare(t, amp = 1) {
  const f = new Biquad(); f.set("bp", 2200, 0.8); let ph = 0;
  voice(DRUMS, t, 0.2, (tt) => { ph += (TAU * 190) / SR; return f.run(noise()) * Math.exp(-tt / 0.05) + Math.sin(ph) * Math.exp(-tt / 0.03) * 0.4; }, { amp: amp * 0.45, send: 0.15 });
}
function crash(t, amp = 1, dur = 2.2) {
  const f = new Biquad(); f.set("hp", 5000, 0.6);
  voice(DRUMS, t, dur, (tt) => f.run(noise()) * Math.exp(-tt / (dur * 0.35)), { amp: amp * 0.3, send: 0.3 });
}
function bass(t, midi, dur, amp = 1, cut = 600) {
  const f = new Biquad(); let ph = 0, ph2 = 0; const fr = mtof(midi);
  voice(MUS, t, dur, (tt, k, j) => {
    if (j % 32 === 0) f.set("lp", cut * (0.6 + 1.6 * Math.exp(-tt * 9)), 1.1);
    ph = (ph + fr / SR) % 1; ph2 = (ph2 + (fr * 1.006) / SR) % 1;
    const e = Math.min(1, tt / 0.005) * Math.min(1, (dur - tt) / 0.02);
    return f.run((2 * ph - 1) + (2 * ph2 - 1) * 0.6 + Math.sin(TAU * ph) * 0.8) * e;
  }, { amp: amp * 0.32 });
}
function pad(t, notes, dur, amp = 1, cut = 1400) {
  for (const m of notes) for (const det of [-0.08, 0, 0.08]) {
    const f = new Biquad(); f.set("lp", cut, 0.6); let ph = rnd(); const fr = mtof(m + det);
    voice(MUS, t, dur, (tt) => { ph = (ph + fr / SR) % 1; const e = Math.min(1, tt / 0.6) * Math.min(1, (dur - tt) / 0.7); return f.run(2 * ph - 1) * e; },
      { amp: (amp * 0.05) / Math.sqrt(notes.length), pan: det * 6, send: 0.35 });
  }
}
/** pluck întunecat pentru arpegiu: două saw-uri dezacordate, filtru închis, rezonant */
function dark(t, midi, amp = 1, cut = 1400, pan = 0, dec = 0.11) {
  const f = new Biquad(); let p1 = rnd(), p2 = rnd(); const fr = mtof(midi);
  voice(MUS, t, dec * 4, (tt, k, j) => {
    if (j % 32 === 0) f.set("lp", 180 + cut * Math.exp(-tt * 22), 3.2);
    p1 = (p1 + fr / SR) % 1; p2 = (p2 + (fr * 1.008) / SR) % 1;
    return f.run((2 * p1 - 1) + (2 * p2 - 1)) * 0.5 * env(tt, 0.002, dec);
  }, { amp: amp * 0.2, pan, send: 0.22 });
}
function pluck(t, midi, amp = 1, cut = 2500, pan = 0, dec = 0.18) {
  const f = new Biquad(); let ph = 0; const fr = mtof(midi);
  voice(MUS, t, dec * 4, (tt, k, j) => {
    if (j % 32 === 0) f.set("lp", 300 + cut * Math.exp(-tt * 14), 2);
    ph = (ph + fr / SR) % 1;
    return f.run((ph < 0.5 ? 1 : -1) * 0.6 + (2 * ph - 1) * 0.5) * env(tt, 0.002, dec);
  }, { amp: amp * 0.16, pan, send: 0.3 });
}
function boom(t, amp = 1, dur = 2.5) {
  let ph = 0; const f = new Biquad(); f.set("lp", 400, 0.7);
  voice(SFX, t, dur, (tt) => { const fr = 32 + 70 * Math.exp(-tt * 6); ph += (TAU * fr) / SR; return Math.sin(ph) * Math.exp(-tt / (dur * 0.3)) + f.run(noise()) * Math.exp(-tt / 0.15) * 0.8; }, { amp: amp * 0.9, send: 0.4 });
}
function whoosh(t, dur, f0, f1, amp = 1, pan0 = 0, pan1 = 0, q = 1.2) {
  const f = new Biquad();
  voice(SFX, t, dur, (tt, k, j) => { if (j % 32 === 0) f.set("bp", f0 * Math.pow(f1 / f0, k), q); return f.run(noise()) * Math.pow(bell(k), 1.5); },
    { amp: amp * 0.5, pan: (k) => pan0 + (pan1 - pan0) * k, send: 0.25 });
}
function riser(t, dur, amp = 1) {
  const f = new Biquad(); let ph = 0;
  voice(SFX, t, dur, (tt, k, j) => { if (j % 32 === 0) f.set("bp", 300 * Math.pow(30, k), 2); ph += (TAU * (120 * Math.pow(8, k))) / SR;
    return (f.run(noise()) * 0.8 + Math.sin(ph) * 0.12 + Math.sin(ph * 1.5) * 0.06) * Math.pow(k, 2); }, { amp: amp * 0.55, send: 0.3 });
}
function tick(t, fr = 2400, amp = 1, pan = 0, dec = 0.012) {
  let ph = 0; voice(SFX, t, dec * 5, (tt) => { ph += (TAU * fr) / SR; return Math.sin(ph) * env(tt, 0.0008, dec); }, { amp: amp * 0.2, pan, send: 0.1 });
}
function zip(t, dur, f0, f1, amp = 1, pan = 0) {
  const f = new Biquad(); let ph = 0;
  voice(SFX, t, dur, (tt, k, j) => { const fr = f0 * Math.pow(f1 / f0, k); if (j % 32 === 0) f.set("bp", fr * 3, 3); ph = (ph + fr / SR) % 1; return f.run(2 * ph - 1 + noise() * 0.3) * bell(k); },
    { amp: amp * 0.35, pan, send: 0.2 });
}
function chime(t, midi, amp = 1, pan = 0) {
  const fr = mtof(midi);
  voice(SFX, t, 1.6, (tt) => [1, 2.76, 5.4].reduce((s, h, n) => s + Math.sin(TAU * fr * h * tt) * Math.exp(-tt / (0.5 / (n + 1))) / (n + 1), 0) * Math.min(1, tt / 0.002),
    { amp: amp * 0.12, pan, send: 0.45 });
}
function click(t, amp = 1) {
  const f = new Biquad(); f.set("bp", 3200, 2);
  voice(SFX, t, 0.04, (tt) => f.run(noise()) * Math.exp(-tt / 0.006) + Math.sin(TAU * 1800 * tt) * Math.exp(-tt / 0.008) * 0.5, { amp: amp * 0.35 });
}
function buzz(t, dur, amp = 1) {
  const f = new Biquad(); f.set("bp", 900, 0.8); let ph = 0;
  voice(SFX, t, dur, (tt) => { ph = (ph + 120 / SR) % 1; return f.run((2 * ph - 1) * 0.7 + noise() * 0.35) * Math.min(1, tt / 0.003) * Math.min(1, (dur - tt) / 0.004); }, { amp: amp * 0.4, send: 0.15 });
}
function hum(t, dur, amp = 1) {
  voice(SFX, t, dur, (tt) => (Math.sin(TAU * 120 * tt) * 0.6 + Math.sin(TAU * 240 * tt) * 0.25 + Math.sin(TAU * 360 * tt) * 0.1) * Math.min(1, tt / 0.05) * Math.min(1, (dur - tt) / 0.8),
    { amp: amp * 0.08 });
}
function servo(t, dur, amp = 1) {
  let ph = 0; voice(SFX, t, dur, (tt, k) => { ph += (TAU * (380 + 260 * Math.sin(k * Math.PI))) / SR; return (Math.sin(ph) + Math.sin(ph * 2.01) * 0.4) * bell(k) * (0.7 + 0.3 * Math.sin(TAU * 38 * tt)); },
    { amp: amp * 0.06 });
}

// ——— muzica: La minor, 120 BPM; drop-ul cade pe impactul păianjenului (18.57 s) ———
const DROP = 18.57, BEAT = 0.5, BAR = 2;
const bar0 = DROP - BAR * 8; // 2.57
const PROG = [ // Am9, Sib maj7(#11), Rem9, Solm9: aceleași acorduri ca mijlocul (synthwave)
  { root: 45, pad: [57, 60, 64, 71], arp: [57, 64, 69, 71, 72] },
  { root: 46, pad: [58, 62, 64, 69], arp: [58, 65, 69, 70, 74] },
  { root: 38, pad: [53, 57, 60, 64], arp: [50, 57, 62, 64, 65] },
  { root: 43, pad: [58, 62, 65, 69], arp: [55, 58, 62, 65, 69] },
];
const STYLE = process.argv[3] || "cinema", ALT = STYLE !== "techno";
const INTRO = process.argv[4] || "clape", PRE = INTRO !== "actual";
/** muzica veche de început e înlocuită de o variantă din intro.mjs până la 17.3 s */
const pre = (t) => PRE && t < 17.3;
const sec = (t) => (t < 17.3 ? "build" : t < DROP ? "gap" : t < 43 ? "main" : t < 50.5 ? "break" : t < 56.15 ? "weave" : "final");

// intro: dronă + pad care crește spre logo
if (!PRE) { pad(0.0, [45, 52, 57], 2.9, 0.9, 700); bass(0.0, 33, 2.8, 0.5, 200); }
for (let b = 0; b < 27; b++) {
  const t = bar0 + b * BAR, ch = PROG[b % 4];
  if (t > 60) break;
  const s = sec(t + 0.01);
  if (t >= 56.0) break; // finalul are acordul lui
  // pad pe tot, mai închis la început și la țesut
  if (s !== "gap" && !(s === "main" && ALT) && !pre(t)) pad(t, ch.pad, BAR + 0.6, s === "main" ? 1 : 0.85, s === "build" ? 700 + (t - bar0) * 90 : s === "weave" ? 800 : 1500);
  for (let q = 0; q < 16; q++) { // 16-imi
    const tq = t + q * (BEAT / 4), sq = sec(tq);
    // arpegiu
    const arpOn = tq >= 4.57 && sq !== "gap" && tq < 56.05 && !(sq === "main" && ALT) && !pre(tq);
    if (arpOn) {
      const cut = sq === "build" ? 300 + (tq - 4.57) * 90 : sq === "main" ? 1500 + 500 * Math.sin(((tq - DROP) / 8) * Math.PI) ** 2 : sq === "break" ? 900 : 600;
      const PAT = [0, -1, 2, 0, 1, -1, 3, 0, -1, 2, 0, 4, 1, -1, 2, 3]; const ni = PAT[q];
      // ultima măsură dinaintea finalului: arpegiul se stinge și se închide treptat, în loc să fie tăiat
      const out = tq > 54.5 ? Math.max(0.15, 1 - (tq - 54.5) / 1.7) : 1;
      if (ni >= 0) dark(tq, ch.arp[ni] + (sq === "weave" ? -12 : 0), (sq === "weave" ? 0.7 : ni === 0 ? 1 : 0.8) * out, cut * (0.5 + 0.5 * out), (q % 2 ? 0.3 : -0.3));
    }
    if (q % 4 === 0) { // pe timp
      if ((tq >= 8.57 && tq < 17.3 && !pre(tq)) || (sq === "main" && !ALT)) kick(tq, sq === "main" ? 1 : 0.55);
      if (sq === "main" && !ALT && (q === 4 || q === 12)) clap(tq);
      if (sq === "main") { if (!ALT) for (const o of [1, 2, 3]) bass(tq + (o * BEAT) / 4, ch.root - 12 + 12 * (o === 3 && q === 12 ? 1 : 0) + 12, BEAT / 4 * 0.8, o === 2 ? 1 : 0.75, 520); }
      else if (tq >= 12.57 && tq < 17.3 && !pre(tq)) bass(tq, ch.root, BEAT * 0.9, 0.6, 500);
      else if (sq === "break" && q === 0) bass(tq, ch.root, BAR * 0.95, 0.7, 380);
    }
    if (q % 4 === 2 && ((tq >= 10.57 && tq < 17.3 && !pre(tq)) || (sq === "main" && !ALT) || sq === "break")) hat(tq, sq === "main" ? 1 : 0.6, q === 14 && sq === "main");
    if (q % 2 === 1 && sq === "main" && !ALT) hat(tq, 0.35, false, -0.2);
  }
}
// linie melodică discretă în a doua parte a groove-ului (de la 26.57)
// în a doua jumătate: o cvintă sus, ținută (atmosferă de film), în loc de melodie
if (!ALT) { pad(26.57, [76, 83], 8.2, 0.45, 2600); pad(34.57, [76, 83], 8.2, 0.45, 2600); }
// tobele de dinaintea drop-ului: rafală care accelerează, apoi liniște (ghemuirea)
for (let t = 15.57, step = 0.25; t < 17.3; t += step, step = Math.max(0.0625, step * 0.9)) snare(t, 0.35 + 0.65 * ((t - 15.57) / 1.73));
crash(DROP, 1.2, 2.6);
crash(26.57, 0.6); crash(34.57, 0.5);
if (PRE) await import("./intro.mjs").then((m) => m.default({ INTRO, DROP, BEAT, BAR, bar0, PROG, MUS, DRUMS, voice, Biquad, noise, rnd, mtof, env, bell, TAU, SR, kick, hat, snare, bass, pad, dark, pluck }));
await import("./styles.mjs").then((m) => m.default({ STYLE, DROP, BEAT, BAR, END: 43, MUS, DRUMS, SFX, voice, put, Biquad, noise, rnd, mtof, env, bell, TAU, SR, kick, clap, hat, snare, crash, bass, pad, dark, pluck }));
// final: acordul mare, lung
pad(56.15, [45, 52, 57], 3.0, 0.8, 500);
bass(56.15, 33, 2.9, 0.5, 160);
pad(59.1, [57, 64, 69, 71, 72], 2.8, 1.5, 2400);
bass(59.1, 33, 2.8, 0.9, 300);
pluck(59.1, 81, 1, 4000, 0, 0.6); pluck(59.1, 88, 0.6, 4000, 0.3, 0.6);

// ——— efectele ———
// intro: raza, flash-ul, sigla, sclipirea, literele
whoosh(0.0, 0.62, 300, 4000, 1.1, -0.5, 0.5, 1.5);
boom(0.57, 1.0, 2.4); crash(0.57, 0.5, 2.0);
whoosh(1.3, 0.6, 3000, 9000, 0.6, -0.4, 0.4, 2);
for (let i = 0; i < 26; i++) tick(1.7 + i * 0.026, 3000 + i * 40, 0.5, -0.6 + i * 0.05);
// întrebarea: suflu + cuvintele
whoosh(3.25, 0.7, 500, 1600, 0.6);
// (fără tic pe fiecare cuvânt al întrebării: suna repetitiv)
whoosh(7.55, 1.0, 200, 900, 0.8, 0, 0, 0.8); // zoom pe crawler
// crawlerul din aplicație: țăcănit discret de citire
for (let t = 8.3; t < 14.9; t += 0.09 + rnd() * 0.08) tick(t, 4200 + rnd() * 1500, 0.25, rnd() * 0.8 - 0.4, 0.006);
// (fără clinchete pe potriviri în crawler: sunau repetitiv)
// subtitrările
for (const t of [9.0, 21.4, 30.0, 36.8, 45.2]) whoosh(t - 0.05, 0.55, 900, 2600, 0.35, -0.2, 0.2, 1.4);
// saltul: pașii (tot mai tari, se apropie), întoarcerea, încărcarea, saltul, impactul, cercul
for (let t = 15.0, n = 0; t < 16.9; t += 0.07, n++) tick(t, 2000 + (n % 2) * 500, 0.35 + 0.9 * ((t - 15) / 1.9), n % 2 ? 0.25 : -0.25, 0.01);
servo(16.9, 0.4, 1.2);
riser(17.3, 1.27, 1.2);
voice(SFX, 17.3, 0.65, (tt, k) => Math.sin(TAU * (90 + 60 * k) * tt) * k * 0.5, { amp: 0.25 });
whoosh(17.95, 0.62, 400, 5000, 1.3, 0, 0, 0.9);
boom(DROP, 1.5, 3.0);
{ const f = new Biquad(); f.set("hp", 2500, 0.7); voice(SFX, DROP, 0.6, (tt) => f.run(noise()) * Math.exp(-tt / 0.08) * (1 + 0.6 * Math.sin(TAU * 31 * tt)), { amp: 0.6, send: 0.4 }); }
whoosh(19.5, 0.7, 6000, 1200, 0.5, -0.4, 0.4, 1.5);
chime(19.6, 81, 0.6); chime(19.68, 88, 0.4, 0.3);
// leagănul: coboară pe fir, firul mătură ecranul, urcă
zip(26.6, 0.7, 900, 250, 0.9);
whoosh(27.5, 1.5, 350, 1800, 1.2, -0.85, 0.85, 1.0);
voice(SFX, 27.5, 1.5, (tt, k) => Math.sin(TAU * (220 + 80 * bell(k)) * tt) * bell(k) * 0.4 + Math.sin(TAU * 440 * tt) * bell(k) * 0.1, { amp: 0.25, pan: (k) => -0.85 + 1.7 * k });
zip(29.0, 0.7, 250, 1100, 0.9, 0.7);
// clicurile din aplicație și confirmările
click(32.4); chime(32.5, 84, 0.35);
click(36.4);
for (const t of [38.0, 39.6, 41.2]) { click(t); chime(t + 0.06, 79, 0.6); chime(t + 0.14, 84, 0.45, 0.2); }
// dizolvarea spre artist
whoosh(44.2, 0.9, 2500, 700, 0.5, 0.3, -0.3, 1.2);
// trecerea la țesut și țesutul siglei
whoosh(50.4, 0.8, 600, 3000, 0.5);
for (let t = 51.1; t < 56.2; t += 0.32 + rnd() * 0.12) zip(t, 0.16 + rnd() * 0.08, 700 + rnd() * 400, 1600 + rnd() * 800, 0.35, rnd() * 0.8 - 0.4);
for (let t = 51.0; t < 56.2; t += 0.11 + rnd() * 0.05) tick(t, 5200 + rnd() * 1200, 0.18, rnd() - 0.5, 0.005);
// trecerea spre final: un singur acord de clape (Re m11), moale, lăsat să sune peste intrarea finalului
{ const keys = (t, m, amp, pan, dec) => { const fr = mtof(m); voice(MUS, t, dec * 2.5, (tt) => (Math.sin(TAU * fr * tt + 1.1 * Math.exp(-tt / 0.4) * Math.sin(TAU * fr * tt)) + 0.25 * Math.sin(TAU * fr * 2 * tt) * Math.exp(-tt / 0.3)) * env(tt, 0.004, dec), { amp: amp * 0.11, pan, send: 0.5 }); };
  [50, 57, 60, 64, 67].forEach((m, j) => keys(54.57 + j * 0.08, m, j === 0 ? 0.8 : 0.65, -0.35 + j * 0.17, 2.6)); }
// finalul: coboară pe fir, se leagănă, neonul pâlpâie și se aprinde
zip(56.3, 1.4, 1000, 300, 0.9);
crash(57.6, 0.0); // (rezervă)
riser(57.65, 1.1, 0.6);
for (const [t, d, a] of [[58.75, 0.06, 1], [58.93, 0.04, 1], [59.1, 0.03, 1]]) buzz(t, d, a);
boom(59.1, 1.1, 2.8);
hum(59.1, 2.8, 1);
chime(59.15, 81, 0.8); chime(59.2, 88, 0.6, 0.3); chime(60.0, 93, 0.35, -0.3);

// ——— mixaj ———
// sidechain: muzica se dă la o parte la fiecare lovitură de tobă mare
const duck = new Float32Array(N).fill(1);
for (const t of KICKS) { const i0 = Math.round(t * SR); for (let j = 0; j < 0.3 * SR && i0 + j < N; j++) duck[i0 + j] = Math.min(duck[i0 + j], 1 - 0.5 * Math.exp(-j / SR / 0.09)); }
// reverb simplu (Freeverb mic)
function reverb(x, off) {
  const combs = [1116, 1188, 1277, 1356, 1422, 1491].map((l) => ({ b: new Float32Array(l + off), i: 0, s: 0 }));
  const aps = [556, 441, 341].map((l) => ({ b: new Float32Array(l + off), i: 0 }));
  const y = new Float32Array(N);
  for (let n = 0; n < N; n++) {
    let o = 0;
    for (const c of combs) { const v = c.b[c.i]; c.s = v * 0.75 + c.s * 0.25; c.b[c.i] = x[n] + c.s * 0.86; c.i = (c.i + 1) % c.b.length; o += v; }
    o /= combs.length;
    for (const a of aps) { const v = a.b[a.i]; const w = o + v * 0.5; a.b[a.i] = w; a.i = (a.i + 1) % a.b.length; o = v - w * 0.5; }
    y[n] = o;
  }
  return y;
}
const RL = reverb(REV[0], 0), RR = reverb(REV[1], 23);
const out = Buffer.alloc(44 + N * 4);
let peak = 0;
const mixed = [new Float32Array(N), new Float32Array(N)];
for (let n = 0; n < N; n++) {
  const t = n / SR;
  const fadeOut = t > 61.0 ? Math.max(0, (61.9 - t) / 0.9) : 1;
  const fadeIn = Math.min(1, t / 0.02);
  for (const c of [0, 1]) {
    const v = (DRUMS[c][n] * 0.62 + MUS[c][n] * duck[n] * 1.9 + SFX[c][n] * 1.0 + (c ? RR : RL)[n] * 0.9) * fadeOut * fadeIn;
    mixed[c][n] = v; peak = Math.max(peak, Math.abs(v));
  }
}
const g = 1.6 / peak; // apoi limitare moale
for (let n = 0; n < N; n++) for (const c of [0, 1]) { const v = Math.tanh(mixed[c][n] * g) * 0.89; out.writeInt16LE(Math.round(v * 32767), 44 + (n * 2 + c) * 2); }
out.write("RIFF", 0); out.writeUInt32LE(36 + N * 4, 4); out.write("WAVE", 8); out.write("fmt ", 12); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(2, 22);
out.writeUInt32LE(SR, 24); out.writeUInt32LE(SR * 4, 28); out.writeUInt16LE(4, 32); out.writeUInt16LE(16, 34); out.write("data", 36); out.writeUInt32LE(N * 4, 40);
fs.writeFileSync(process.argv[2], out);
console.log("gata", (N / SR).toFixed(1), "s, vârf brut", peak.toFixed(2));
