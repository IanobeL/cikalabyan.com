// Warm retro procedural sound, ported unchanged from design/motion-board.html v4 (approved 2026-10-19).
// DESIGN-GUIDELINE.md §8: no audio files, starts only after the player interacts, one on/off control.
import { motion } from './motion.js';

export const SFX = (() => {
  // Quiet, soft-topped table sounds. Everything gets a little stone-room air; grand moments go through `hall`
  // for a long tail. Each civilization has its own instrument, mode and gesture.
  let ctx = null, lp = null, hall = null, noise = null, on = true, bus = null, out = null, vol = 1;
  function impulse(sec, decay) {
    // Early reflections, then a dense exponential tail, decorrelated per channel for width.
    const n = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      let s = 11 + ch * 7;
      for (let i = 0; i < n; i++) { s = (s * 16807) % 2147483647; d[i] = ((s / 2147483647) * 2 - 1) * Math.pow(1 - i / n, decay) * 0.6; }
      [0.011, 0.019, 0.027, 0.041].forEach((sec2, j) => { d[Math.floor((sec2 + ch * 0.003) * ctx.sampleRate)] += 0.5 - j * 0.1; });
    }
    return b;
  }
  function init() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    out = ctx.createGain(); out.gain.value = 0.5 * vol;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -20; comp.ratio.value = 3; comp.attack.value = 0.01; comp.release.value = 0.3;
    lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3000; lp.Q.value = 0.5;
    const verb = ctx.createConvolver(); verb.buffer = impulse(3.2, 3.6);
    const warm = ctx.createBiquadFilter(); warm.type = 'lowpass'; warm.frequency.value = 2400;
    const room = ctx.createGain(); room.gain.value = 0.14;
    const hallSend = ctx.createGain(); hallSend.gain.value = 0.5;
    hall = ctx.createGain();
    lp.connect(comp); lp.connect(room); room.connect(verb);
    hall.connect(lp); hall.connect(hallSend); hallSend.connect(verb);
    verb.connect(warm); warm.connect(comp); comp.connect(out); out.connect(ctx.destination);
    const len = ctx.sampleRate;
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    let s = 7;
    for (let i = 0; i < len; i++) { s = (s * 16807) % 2147483647; d[i] = (s / 2147483647) * 2 - 1; }
    return true;
  }
  function grand(fn) { const b = bus; bus = hall; try { fn(); } finally { bus = b; } }
  function route(node, pan) {
    if (!pan || !ctx.createStereoPanner) { node.connect(bus || lp); return; }
    const p = ctx.createStereoPanner(); p.pan.value = pan; node.connect(p); p.connect(bus || lp);
  }
  function env(g, t, a, peak, dcy) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dcy); }
  function tone(type, f0, f1, t, a, dcy, peak, pan) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + a + dcy);
    env(g, t, a, peak, dcy); o.connect(g); route(g, pan); o.start(t); o.stop(t + a + dcy + 0.05);
  }
  function nz(t, dcy, peak, type, f0, f1, q, a = 0.004) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise; s.loop = true; f.type = type; f.frequency.setValueAtTime(f0, t);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + a + dcy);
    f.Q.value = q || 0.8; env(g, t, a, peak, dcy);
    s.connect(f); f.connect(g); route(g); s.start(t, Math.random() * 0.6); s.stop(t + a + dcy + 0.05);
  }
  // Detuned saw pairs through an opening filter: brass and horn.
  function brass(t, notes, peak = 0.05, dur = 0.8, cut = 1300, a = 0.05) {
    notes.forEach((f, i) => {
      const f2 = ctx.createBiquadFilter(), g = ctx.createGain();
      f2.type = 'lowpass'; f2.frequency.setValueAtTime(cut * 0.3, t); f2.frequency.linearRampToValueAtTime(cut, t + a + 0.03); f2.frequency.linearRampToValueAtTime(cut * 0.5, t + dur * 0.75);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      [1, 1.004].forEach((m) => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f * m; o.connect(f2); o.start(t); o.stop(t + dur + 0.05); });
      f2.connect(g); route(g, notes.length > 1 ? (i / (notes.length - 1) - 0.5) * 0.5 : 0);
    });
  }
  // Voices: saws through vowel formants with a slow vibrato. 'ah' is open and bright, 'oo' dark and hollow.
  const VOWEL = { ah: [730, 1090, 2440], oo: [300, 870, 2240], oh: [570, 840, 2410] };
  function choir(t, notes, peak, a, dur, vowel = 'ah') {
    notes.forEach((f, i) => {
      const g = ctx.createGain(), lfo = ctx.createOscillator(), depth = ctx.createGain();
      lfo.frequency.value = 4.6 + i * 0.3; depth.gain.value = f * 0.005; lfo.connect(depth);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.setValueAtTime(peak, t + dur * 0.55); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      VOWEL[vowel].forEach((fm, j) => {
        const bp = ctx.createBiquadFilter(), k = ctx.createGain();
        bp.type = 'bandpass'; bp.frequency.value = fm; bp.Q.value = 6; k.gain.value = [1, 0.5, 0.18][j];
        [0.997, 1.003].forEach((m) => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f * m; depth.connect(o.frequency); o.connect(bp); o.start(t); o.stop(t + dur + 0.05); });
        bp.connect(k); k.connect(g);
      });
      lfo.start(t); lfo.stop(t + dur + 0.05);
      route(g, (i % 2 ? 0.3 : -0.3));
    });
  }
  function pad(t, notes, peak, a, dcy, type = 'sine') { notes.forEach((f, i) => { tone(type, f, f, t, a, dcy, peak, -0.3); tone(type, f * 1.003, f * 1.003, t, a, dcy, peak * 0.8, 0.3 - i * 0.01); }); }
  function bell(f, t, dcy, peak, pan = 0) { [[1, 1], [2.76, 0.4], [5.4, 0.18]].forEach(([m, k]) => tone('sine', f * m, f * m, t, 0.003, dcy / m ** 0.4, peak * k, pan)); }
  function harp(f, t, peak, pan = 0) { tone('triangle', f, f, t, 0.004, 0.9, peak, pan); tone('sine', f * 2, f * 2, t, 0.003, 0.35, peak * 0.3, pan); }
  function marimba(f, t, peak, pan = 0) { tone('sine', f, f, t, 0.003, 0.42, peak, pan); tone('sine', f * 3.9, f * 3.9, t, 0.002, 0.06, peak * 0.4, pan); }
  function drop(f, t, peak, pan = 0) { tone('sine', f, f * 1.7, t, 0.004, 0.09, peak, pan); }
  function sub(t, f0, f1, dcy, peak) { tone('sine', f0, f1, t, 0.006, dcy, peak); }
  function timp(t, f, peak, dcy = 0.9) { tone('sine', f, f * 0.94, t, 0.004, dcy, peak); tone('sine', f * 1.5, f * 1.45, t, 0.004, dcy * 0.5, peak * 0.35); nz(t, 0.08, peak * 0.4, 'lowpass', 420); }
  function gong(t, f, peak, dcy) { [[1, 1], [1.52, 0.6], [2.27, 0.45], [2.98, 0.3], [4.1, 0.18]].forEach(([m, k], i) => tone('sine', f * m, f * m * 0.998, t, 0.02 + i * 0.01, dcy / (1 + i * 0.2), peak * k, (i % 2 ? 0.25 : -0.25))); }
  function riser(t, dur, peak) { nz(t, 0.06, peak, 'bandpass', 260, 3200, 1.4, dur); }
  function shimmer(t, dur, peak) { nz(t, dur, peak, 'highpass', 6200, null, 0.7, dur * 0.3); }

  // Spells. p shifts the pitch: 1 for your cast, 0.75 (a fourth down) for the opponent's reveal.
  const CAST = {
    // Light: glass bells rising in D Lydian over an open choir.
    light: (t, p) => { [587.3, 740, 880, 1108.7, 1318.5].forEach((f, i) => bell(f * p, t + i * 0.075, 1.5, 0.04, -0.4 + i * 0.2)); choir(t, [293.7 * p, 370 * p, 440 * p], 0.016, 0.3, 1.6, 'ah'); shimmer(t, 1.0, 0.03); },
    // Water: a harp ripple in D Dorian, droplets and one slow wave.
    water: (t, p) => { [293.7, 440, 587.3, 659.3, 880, 659.3, 587.3].forEach((f, i) => harp(f * p, t + i * 0.06, 0.06, i % 2 ? 0.35 : -0.35)); [1050, 1320, 990].forEach((f, i) => drop(f * p, t + 0.15 + i * 0.13, 0.04, (i - 1) * 0.5)); nz(t, 0.7, 0.09, 'bandpass', 300 * p, 1100 * p, 0.9, 0.3); pad(t + 0.1, [196 * p, 293.7 * p, 392 * p], 0.012, 0.25, 1.2); },
    // Darkness: a hollow choir in A minor, a low gong and a half-step sigh down.
    darkness: (t, p) => { choir(t, [110 * p, 130.8 * p, 164.8 * p], 0.022, 0.25, 1.7, 'oo'); gong(t, 82.4 * p, 0.09, 2.2); tone('triangle', 329.6 * p, 329.6 * p, t + 0.2, 0.05, 0.35, 0.035); tone('triangle', 311.1 * p, 311.1 * p, t + 0.55, 0.05, 0.7, 0.035); nz(t, 0.9, 0.05, 'bandpass', 700, 340, 2, 0.25); },
    // Fire: a timpani hit, two brass stabs in D Mixolydian and a short roar.
    fire: (t, p) => { timp(t, 73.4 * p, 0.5); brass(t + 0.02, [146.8 * p, 220 * p, 293.7 * p], 0.04, 0.45); brass(t + 0.2, [130.8 * p, 196 * p, 261.6 * p, 329.6 * p], 0.042, 1.1); nz(t, 0.5, 0.18, 'lowpass', 180, 1500, 0.8, 0.12); for (let i = 0; i < 7; i++) nz(t + 0.15 + Math.random() * 0.4, 0.015, 0.05, 'bandpass', 1400 + Math.random() * 1600, null, 3); },
    // Nature: marimba pentatonic in G, a low horn fifth and a frame drum.
    nature: (t, p) => { [392, 440, 587.3, 659.3, 784].forEach((f, i) => marimba(f * p, t + i * 0.075, 0.08, -0.4 + i * 0.2)); brass(t + 0.05, [196 * p, 293.7 * p], 0.028, 1.3, 700, 0.18); timp(t, 110 * p, 0.25, 0.4); nz(t, 0.7, 0.05, 'bandpass', 900, 500, 0.9, 0.25); },
    // Three to five civilizations, one shared sound: a prism cascade up and back over choir, brass and timpani.
    rainbow: (t, p) => { [523.3, 659.3, 784, 1046.5, 1318.5, 1568, 2093, 1568, 1318.5].forEach((f, i) => bell(f * p, t + i * 0.045, 1.1, 0.03, Math.sin(i * 0.8) * 0.5)); choir(t, [261.6 * p, 329.6 * p, 392 * p], 0.014, 0.25, 1.7, 'ah'); brass(t + 0.1, [130.8 * p, 196 * p], 0.03, 1.5); timp(t, 65.4 * p, 0.35); shimmer(t, 1.2, 0.03); }
  };
  // Evolution: a deep landing, then a longer fanfare in the civilization's voice.
  const EVOLVE = {
    light: (t) => { choir(t, [293.7, 370, 440, 587.3], 0.02, 0.15, 2.4, 'ah'); [1174.7, 1480, 1760, 2349.3].forEach((f, i) => bell(f, t + 0.15 + i * 0.1, 1.8, 0.03, -0.45 + i * 0.3)); shimmer(t + 0.1, 1.6, 0.035); },
    water: (t) => { [293.7, 329.6, 392, 440, 523.3, 587.3, 659.3, 784, 880, 1046.5, 1174.7].forEach((f, i) => harp(f, t + i * 0.035, 0.05, -0.5 + i * 0.1)); pad(t + 0.3, [293.7, 440, 587.3, 659.3], 0.016, 0.3, 2.0, 'triangle'); nz(t, 1.4, 0.08, 'bandpass', 250, 1100, 0.9, 0.4); },
    darkness: (t) => { gong(t, 55, 0.14, 3.2); choir(t + 0.05, [73.4, 110, 146.8, 174.6], 0.024, 0.35, 2.6, 'oo'); brass(t + 0.2, [73.4, 103.8], 0.03, 2.0, 500, 0.3); },
    fire: (t) => { [0, 0.07, 0.14, 0.21].forEach((d, i) => timp(t + d, 73.4, 0.18 + i * 0.07, 0.4)); brass(t + 0.3, [146.8, 220, 293.7], 0.045, 0.3); brass(t + 0.48, [196, 293.7, 392], 0.048, 0.3); brass(t + 0.66, [220, 293.7, 440, 587.3], 0.05, 1.7); nz(t + 0.6, 0.8, 0.15, 'lowpass', 160, 1300, 0.8, 0.12); },
    nature: (t) => { brass(t, [196], 0.05, 0.45, 900, 0.08); brass(t + 0.32, [293.7], 0.05, 0.45, 900, 0.08); brass(t + 0.64, [196, 293.7, 392], 0.045, 1.9, 900, 0.1); timp(t, 98, 0.35, 0.5); timp(t + 0.64, 98, 0.45, 0.7); [784, 880, 1174.7].forEach((f, i) => marimba(f, t + 0.7 + i * 0.08, 0.05, -0.3 + i * 0.3)); },
    rainbow: (t) => {
      timp(t, 65.4, 0.4); brass(t, [130.8, 164.8, 196], 0.04, 0.45);
      timp(t + 0.26, 87.3, 0.42); brass(t + 0.26, [174.6, 220, 261.6], 0.045, 0.45);
      timp(t + 0.52, 65.4, 0.55); brass(t + 0.52, [196, 261.6, 329.6, 392], 0.052, 2.0); choir(t + 0.52, [261.6, 329.6, 392, 523.3], 0.016, 0.3, 2.2, 'ah');
      [1046.5, 1318.5, 1568, 2093, 2637].forEach((f, i) => bell(f, t + 0.55 + i * 0.06, 1.6, 0.026, Math.sin(i) * 0.5)); shimmer(t + 0.5, 1.6, 0.03);
    }
  };
  // Two civilizations: 10 pair sounds, each what the two elements make together (fire + water = steam).
  // Keys use 光 水 闇 火 自 order. `big` is the evolution version: longer, with a fanfare layer.
  const CIV_ORDER = ['light', 'water', 'darkness', 'fire', 'nature'];
  const rnd = (a, b) => a + Math.random() * (b - a);
  function chirp(t, f, peak, pan = 0) { tone('sine', f, f * 1.25, t, 0.005, 0.05, peak, pan); tone('sine', f * 1.1, f * 1.35, t + 0.07, 0.005, 0.05, peak * 0.8, pan); }
  function ping(t, f, peak) { [0, 0.34, 0.68].forEach((d, i) => tone('sine', f, f, t + d, 0.004, 0.5, peak * 0.5 ** i, i % 2 ? 0.4 : -0.2)); }
  function creak(t, dur, peak) { let x = t, gap = 0.03; while (x < t + dur) { nz(x, 0.012, peak, 'bandpass', rnd(360, 500), null, 9); x += gap; gap = Math.min(0.05, Math.max(0.012, gap * rnd(0.85, 1.2))); } }
  function patter(t, dur, n, peak) { for (let i = 0; i < n; i++) drop(rnd(1000, 2800), t + rnd(0, dur), peak * rnd(0.5, 1), rnd(-0.6, 0.6)); }
  function crackles(t, dur, n, peak) { for (let i = 0; i < n; i++) nz(t + rnd(0, dur), 0.015, peak, 'bandpass', rnd(1300, 3000), null, 3); }
  const PAIR = {
    // 光水 holy spring: a bright harp ripple over rising droplets and a rainbow mist.
    'light+water': (t, p, big) => {
      [587.3, 740, 880, 1108.7, 1318.5, 1760].forEach((f, i) => harp(f * p, t + i * 0.05, 0.045, -0.5 + i * 0.2));
      [1320, 1760, 1480, 1975].forEach((f, i) => drop(f * p, t + 0.12 + i * 0.11, 0.035, i % 2 ? 0.4 : -0.4));
      shimmer(t, 1.2, 0.035); choir(t + 0.05, [440 * p, 554.4 * p, 659.3 * p], 0.012, 0.35, 1.6, 'ah');
      if (big) { [1174.7, 1480, 1760, 2349.3].forEach((f, i) => bell(f, t + 0.5 + i * 0.09, 1.6, 0.028, -0.45 + i * 0.3)); pad(t + 0.3, [293.7, 440, 587.3, 740], 0.014, 0.4, 2.0, 'triangle'); }
    },
    // 光闇 eclipse: a bright D major chord swallowed by a low minor choir, two close tones beating, then a corona ring.
    'light+darkness': (t, p, big) => {
      [587.3, 740, 880].forEach((f, i) => bell(f * p, t + i * 0.03, 1.0, 0.035, -0.3 + i * 0.3));
      choir(t + 0.25, [146.8 * p, 174.6 * p, 220 * p], 0.022, 0.4, 1.8, 'oo');
      tone('sine', 293.7 * p, 293.7 * p, t + 0.2, 0.3, 1.4, 0.028, -0.4); tone('sine', 296.5 * p, 296.5 * p, t + 0.2, 0.3, 1.4, 0.028, 0.4);
      bell(2349.3 * p, t + 1.1, 1.4, 0.022);
      if (big) { gong(t, 73.4, 0.1, 2.8); brass(t + 0.3, [73.4, 110, 146.8], 0.03, 2.2, 600, 0.3); [1174.7, 1760, 2349.3].forEach((f, i) => bell(f, t + 1.3 + i * 0.08, 1.5, 0.026, -0.3 + i * 0.3)); }
    },
    // 光火 sunburst: radiant brass in D major under a high choir, bells flaring on top.
    'light+fire': (t, p, big) => {
      brass(t, [146.8 * p, 220 * p, 293.7 * p, 370 * p], 0.034, 1.3, 1600, 0.12);
      choir(t + 0.05, [587.3 * p, 740 * p, 880 * p], 0.011, 0.2, 1.5, 'ah'); shimmer(t, 1.3, 0.045);
      [1174.7, 1480, 1760].forEach((f, i) => bell(f * p, t + 0.1 + i * 0.06, 1.2, 0.03, -0.3 + i * 0.3));
      if (big) { timp(t, 73.4, 0.5); brass(t + 0.35, [196, 293.7, 392, 493.9], 0.045, 2.0, 1800); [1568, 1975.5, 2349.3, 2637].forEach((f, i) => bell(f, t + 0.4 + i * 0.06, 1.4, 0.024, -0.45 + i * 0.3)); }
    },
    // 光自 blossom: marimba opening upward in sunlight, birds answering, soft bells.
    'light+nature': (t, p, big) => {
      [587.3, 659.3, 784, 880, 1174.7].forEach((f, i) => marimba(f * p, t + i * 0.07, 0.07, -0.4 + i * 0.2));
      chirp(t + 0.25, 2400 * p, 0.03, -0.5); chirp(t + 0.42, 2800 * p, 0.025, 0.5); chirp(t + 0.7, 2600 * p, 0.022, -0.2);
      [1568, 2093].forEach((f, i) => bell(f * p, t + 0.4 + i * 0.12, 1.0, 0.02, i ? 0.3 : -0.3)); pad(t, [293.7 * p, 440 * p], 0.012, 0.25, 1.3);
      if (big) { brass(t + 0.2, [196, 293.7], 0.04, 1.8, 900, 0.12); choir(t + 0.2, [392, 493.9, 587.3], 0.012, 0.3, 2.0, 'ah'); chirp(t + 1.0, 3000, 0.022, 0.4); chirp(t + 1.2, 2500, 0.02, -0.4); }
    },
    // 水闇 abyss: a muffled low choir, a sonar ping fading into the deep, slow bubbles.
    'water+darkness': (t, p, big) => {
      choir(t, [110 * p, 130.8 * p, 164.8 * p], 0.02, 0.4, 1.8, 'oo'); ping(t + 0.1, 880 * p, 0.035);
      for (let i = 0; i < 5; i++) drop(rnd(300, 520) * p, t + 0.3 + i * rnd(0.12, 0.2), 0.03, rnd(-0.5, 0.5));
      sub(t, 55 * p, 45 * p, 1.4, 0.25);
      if (big) { gong(t, 41, 0.12, 3.2); tone('sine', 220, 180, t + 0.3, 0.3, 0.8, 0.03, -0.3); tone('sine', 180, 250, t + 1.1, 0.25, 0.9, 0.028, 0.3); }
    },
    // 水火 steam: a sizzle, a rising hiss, bubbling underneath and a soft kettle whistle at the top.
    'water+fire': (t, p, big) => {
      nz(t, 0.25, 0.2, 'highpass', 4000, null, 0.7, 0.003); nz(t + 0.05, 0.6, 0.12, 'bandpass', 1500, 5000, 1.2, 0.35);
      for (let i = 0; i < 8; i++) drop(rnd(380, 800) * p, t + rnd(0, 0.6), 0.028, rnd(-0.5, 0.5));
      tone('sine', 1700 * p, 1900 * p, t + 0.45, 0.15, 0.5, 0.022); brass(t, [146.8 * p, 220 * p], 0.02, 1.0, 900, 0.15);
      if (big) { timp(t, 73.4, 0.45); nz(t + 0.6, 0.5, 0.2, 'bandpass', 800, 4000, 0.8, 0.05); brass(t + 0.6, [146.8, 220, 293.7, 349.2], 0.04, 1.6); }
    },
    // 水自 rain on leaves: a patter of drops, a calm marimba line and wind through the trees.
    'water+nature': (t, p, big) => {
      patter(t, 1.2, 26, 0.024); [392, 440, 523.3, 587.3].forEach((f, i) => marimba(f * p, t + 0.1 + i * 0.12, 0.055, -0.3 + i * 0.2));
      nz(t, 1.3, 0.05, 'bandpass', 500, 300, 0.6, 0.5); pad(t, [196 * p, 293.7 * p], 0.012, 0.3, 1.3);
      if (big) { nz(t + 0.2, 1.6, 0.25, 'lowpass', 90, 200, 0.7, 0.25); sub(t + 0.2, 50, 40, 1.2, 0.3); brass(t + 0.4, [196, 293.7, 392], 0.038, 1.8, 800, 0.12); patter(t + 1.0, 1.0, 16, 0.02); }
    },
    // 闇火 hellfire: a low roar, dark brass grinding a half step, embers and a tritone.
    'darkness+fire': (t, p, big) => {
      nz(t, 0.9, 0.22, 'lowpass', 100, 900, 0.8, 0.25); brass(t + 0.05, [73.4 * p, 110 * p, 146.8 * p, 155.6 * p], 0.032, 1.4, 900, 0.1);
      crackles(t + 0.1, 0.8, 10, 0.05); tone('triangle', 207.7 * p, 207.7 * p, t + 0.3, 0.1, 0.8, 0.03);
      if (big) { [0, 0.07, 0.14, 0.21].forEach((d, i) => timp(t + d, 55, 0.2 + i * 0.07, 0.4)); choir(t + 0.3, [73.4, 110, 146.8], 0.02, 0.35, 2.2, 'oo'); gong(t + 0.3, 55, 0.1, 2.6); }
    },
    // 闇自 venom: creaking wood, a slithering hiss, a minor line sinking and a sour low drone.
    'darkness+nature': (t, p, big) => {
      creak(t, 0.7, 0.11); nz(t + 0.2, 0.7, 0.06, 'bandpass', 3000, 2200, 3, 0.2);
      [659.3, 587.3, 523.3, 493.9, 440].forEach((f, i) => marimba(f * p, t + 0.15 + i * 0.09, 0.05, 0.4 - i * 0.2));
      tone('triangle', 98 * p, 98 * p, t, 0.3, 1.4, 0.03, -0.3); tone('triangle', 103.8 * p, 103.8 * p, t, 0.3, 1.4, 0.025, 0.3);
      if (big) { choir(t + 0.2, [98, 116.5, 146.8], 0.022, 0.35, 2.2, 'oo'); brass(t + 0.3, [49, 73.4], 0.03, 2.0, 500, 0.3); creak(t + 1.0, 0.6, 0.09); }
    },
    // 火自 volcano: a deep earth rumble, an eruption, falling rocks and a low power fifth.
    'fire+nature': (t, p, big) => {
      nz(t, 1.2, 0.28, 'lowpass', 60, 140, 0.7, 0.35); sub(t, 45, 38, 1.4, 0.32);
      sub(t + 0.35, 90, 40, 0.6, 0.5); nz(t + 0.35, 0.5, 0.24, 'lowpass', 300, 2000, 0.8, 0.02);
      for (let i = 0; i < 6; i++) nz(t + 0.5 + rnd(0, 0.6), 0.03, 0.1, 'lowpass', rnd(900, 1500));
      brass(t + 0.35, [98 * p, 146.8 * p, 196 * p], 0.034, 1.2, 1000);
      if (big) { timp(t + 0.35, 49, 0.6); brass(t + 0.8, [146.8, 220, 293.7, 392], 0.045, 1.8); sub(t + 1.0, 80, 40, 0.5, 0.4); nz(t + 1.0, 0.4, 0.18, 'lowpass', 300, 1800, 0.8, 0.02); }
    }
  };
  function voice(kind, civs, t, p) {
    if (civs.length === 2) { const [a, b] = [...civs].sort((x, y) => CIV_ORDER.indexOf(x) - CIV_ORDER.indexOf(y)); PAIR[a + '+' + b](t, p, kind === 'evolve'); return; }
    (kind === 'evolve' ? EVOLVE : CAST)[civs.length === 1 ? civs[0] : 'rainbow'](t, p);
  }
  const C = {
    swish: (t) => nz(t, 0.16, 0.2, 'bandpass', 800, 2300, 1.1),
    // Page turns: the swish stretched to a one-second sweep (user choice 2026-10-27).
    page: (t) => nz(t, 1, 0.2, 'bandpass', 800, 2300, 1.1),
    tick: (t) => { tone('triangle', 1250, 900, t, 0.002, 0.03, 0.06); nz(t, 0.016, 0.06, 'highpass', 2600); },
    click: (t) => { const p = 0.9 + Math.random() * 0.2; tone('triangle', 560 * p, 340 * p, t, 0.002, 0.05, 0.12); nz(t, 0.022, 0.13, 'bandpass', 1500 * p, 1000, 2.2); },
    tock: (t) => { const p = 0.9 + Math.random() * 0.2; tone('triangle', 760 * p, 520 * p, t, 0.002, 0.05, 0.1); nz(t, 0.02, 0.1, 'bandpass', 2000 * p, 1400, 2.2); },
    slide: (t) => { nz(t, 0.14, 0.07, 'bandpass', 420, 900, 1.2, 0.02); tone('triangle', 300, 260, t + 0.13, 0.002, 0.04, 0.05); },
    thunk: (t) => { sub(t, 150, 62, 0.22, 0.42); nz(t, 0.06, 0.16, 'lowpass', 800); },
    chime: (t) => [587.3, 740, 880].forEach((f, i) => { tone('triangle', f, f, t + i * 0.07, 0.006, 0.4, 0.08, -0.2 + i * 0.2); tone('sine', f * 2, f * 2, t + i * 0.07, 0.006, 0.2, 0.016); }),
    hichime: (t) => [880, 1108.7, 1318.5].forEach((f, i) => tone('triangle', f, f, t + i * 0.06, 0.004, 0.3, 0.055)),
    crackle: (t) => { for (let i = 0; i < 14; i++) nz(t + Math.random() * 0.34, 0.012 + Math.random() * 0.02, 0.06 + Math.random() * 0.06, 'bandpass', 1100 + Math.random() * 1800, null, 3); },
    crack: (t) => { nz(t, 0.08, 0.28, 'highpass', 1600); tone('triangle', 300, 120, t, 0.002, 0.09, 0.065); },
    shards: (t) => grand(() => { for (let i = 0; i < 5; i++) { const f = 1600 + Math.random() * 1300; tone('triangle', f, f * 0.97, t + i * 0.04, 0.002, 0.14, 0.032, Math.random() - 0.5); } }),
    wax: (t) => { sub(t, 112, 46, 0.34, 0.62); nz(t, 0.09, 0.2, 'lowpass', 460); },
    // Block: a heavy shield planted on stone. Sub drop, stone-and-wood body, a dull iron ring, then the weight settles.
    block: (t) => grand(() => {
      sub(t, 72, 30, 0.8, 0.9); nz(t, 0.28, 0.45, 'lowpass', 600, 120, 0.9); nz(t, 0.05, 0.18, 'bandpass', 900, 600, 1.4);
      [[176, 0.8, 0.06], [263, 0.65, 0.04], [397, 0.5, 0.025]].forEach(([f, d, k]) => tone('triangle', f, f * 0.99, t, 0.004, d, k));
      sub(t + 0.08, 55, 34, 0.45, 0.4);
    }),
    trigger: (t) => grand(() => { C.wax(t); brass(t + 0.06, [146.8, 220, 293.7], 0.042, 1.1); }),
    drum: (t) => { timp(t, 92, 0.7, 0.5); },
    vs: (t) => grand(() => { C.drum(t); brass(t + 0.03, [110, 164.8, 220], 0.05, 1.3); }),
    whoosh: (t) => nz(t, 0.3, 0.18, 'lowpass', 260, 1200, 0.7),
    rise: (t) => riser(t, 0.38, 0.1),
    // Placement: quiet signatures, one per kind of creature (see placeFx).
    heavy: (t) => { sub(t, 58, 34, 0.45, 0.5); nz(t, 0.2, 0.18, 'lowpass', 300, 120, 0.8); },
    prismfx: (t) => grand(() => [1318.5, 1568, 2093].forEach((f, i) => bell(f, t + i * 0.05, 0.7, 0.018, -0.3 + i * 0.3))),
    breath: (t) => { nz(t, 0.35, 0.1, 'lowpass', 200, 700, 0.8, 0.15); tone('triangle', 82, 70, t, 0.1, 0.4, 0.05); crackles(t + 0.1, 0.3, 4, 0.03); },
    guard: (t) => grand(() => { tone('triangle', 330, 328, t, 0.003, 0.35, 0.04); tone('triangle', 495, 492, t, 0.003, 0.28, 0.025); sub(t, 120, 80, 0.12, 0.2); }),
    fortify: (t) => grand(() => {
      [120, 140, 165].forEach((f, i) => { sub(t + i * 0.12, f, f * 0.6, 0.14, 0.4); nz(t + i * 0.12, 0.06, 0.16, 'lowpass', 700); });
      for (let i = 0; i < 7; i++) nz(t + 0.42 + i * 0.03, 0.015, 0.06, 'bandpass', rnd(2500, 3800), null, 6);
      sub(t + 0.66, 70, 38, 0.4, 0.55); nz(t + 0.66, 0.12, 0.2, 'lowpass', 500);
    }),
    backrow: (t) => grand(() => { nz(t, 0.2, 0.1, 'bandpass', 380, 760, 1.2, 0.03); tone('triangle', 196, 185, t + 0.2, 0.003, 0.32, 0.09); sub(t + 0.2, 98, 70, 0.3, 0.28); tone('triangle', 294, 290, t + 0.32, 0.003, 0.4, 0.05); }),
    scroll: (t) => { nz(t, 0.3, 0.14, 'bandpass', 560, 1600, 0.9); C.tock(t + 0.01); C.tock(t + 0.27); },
    coin: (t) => { tone('triangle', 1800, 1800, t, 0.002, 0.08, 0.045); tone('triangle', 2400, 2400, t + 0.05, 0.002, 0.12, 0.04); },
    tear: (t) => { for (let i = 0; i < 8; i++) nz(t + i * 0.025, 0.03, 0.18, 'bandpass', 1400 + i * 200, null, 1.5); },
    // Battle: steel meets steel and keeps ringing. Inharmonic partials in slightly detuned pairs beat slowly
    // over a long tail, with a low boom underneath.
    clash: (t) => grand(() => {
      nz(t, 0.14, 0.3, 'bandpass', 2400, 800, 1); sub(t, 80, 42, 0.9, 0.5);
      [[311, 2.4, 0.04], [498, 2.0, 0.034], [871, 1.6, 0.026], [1302, 1.3, 0.019], [1897, 1.0, 0.013], [2615, 0.8, 0.008]].forEach(([f, d, k], i) => {
        tone('sine', f, f * 0.996, t, 0.003, d, k, -0.3 + i * 0.12); tone('sine', f * 1.004, f, t, 0.003, d * 0.9, k * 0.7, 0.3 - i * 0.12);
      });
    }),
    crumble: (t) => { for (let i = 0; i < 6; i++) nz(t + i * 0.06, 0.07, 0.16, 'lowpass', 680 - i * 70); },
    smoke: (t) => nz(t, 0.45, 0.16, 'bandpass', 360, 850, 0.7),
    glint: (t) => grand(() => { tone('triangle', 2093, 2093, t, 0.002, 0.16, 0.035, -0.3); tone('triangle', 2637, 2637, t + 0.05, 0.002, 0.2, 0.03, 0.3); }),
    victory: (t) => grand(() => { [523.3, 659.3, 784, 1046.5].forEach((f, i) => tone('triangle', f, f, t + i * 0.11, 0.006, 0.5, 0.075)); brass(t + 0.44, [261.6, 329.6, 392], 0.042, 1.4); timp(t + 0.44, 65.4, 0.4); }),
    defeat: (t) => grand(() => [392, 349.2, 311.1, 233.1].forEach((f, i) => tone('triangle', f, f * 0.99, t + i * 0.2, 0.01, 0.5, 0.07)))
  };
  function ready() {
    if (!on || motion.skipping || !init()) return false;
    if (ctx.state === 'suspended') ctx.resume();
    return true;
  }
  return {
    play(name, delayMs = 0) {
      if (!C[name] || !ready()) return;
      C[name](ctx.currentTime + 0.01 + delayMs / 1000);
    },
    // kind: 'cast' | 'reveal' | 'evolve'. One sound per civilization, one per 2-civilization pair (10, fused elements),
    // one shared for 3 to 5 civilizations.
    civ(kind, civs, delayMs = 0) {
      if (!ready()) return;
      const t = ctx.currentTime + 0.01 + delayMs / 1000;
      grand(() => {
        if (kind === 'evolve') { timp(t, 55, 0.6, 1.1); sub(t, 66, 32, 1.0, 0.7); nz(t, 0.32, 0.28, 'lowpass', 420, 110, 0.9); voice('evolve', civs, t + 0.05, 1); }
        else if (kind === 'reveal') { sub(t, 60, 38, 0.5, 0.4); nz(t, 0.08, 0.15, 'lowpass', 400); voice('reveal', civs, t + 0.08, 0.75); }
        else voice('cast', civs, t, 1);
      });
    },
    set enabled(v) { on = v; },
    get enabled() { return on; },
    /** Master volume 0..1 (the approved mix is 1). */
    set volume(v) { vol = Math.max(0, Math.min(1, Number(v) || 0)); if (out) out.gain.value = 0.5 * vol; },
    get volume() { return vol; },
    /** Call from a user gesture so the context may start (autoplay policy). */
    unlock() { if (on) init(); }
  };
})();
export const sfx = (n, d) => SFX.play(n, d);
