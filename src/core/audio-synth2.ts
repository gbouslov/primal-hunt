/**
 * Audio-polish synthesis recipes (additive companion to audio-synth.ts) —
 * wolves, deer, ice, archery, melee, gore, evolve choir. No asset files.
 */

import { blip, envGain, noiseBurst } from './audio-synth';

const rnd = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);

// ---- wolves -----------------------------------------------------------------

/** Low menacing growl: detuned saws through a closed throat, flutter LFO grows. */
export function wolfGrowl(ctx: AudioContext, out: AudioNode, t: number): void {
  const dur = rnd(1.1, 1.5);
  const mix = envGain(ctx, t, [[0.12, 0.5], [dur * 0.75, 0.4], [dur, 0.0001]]);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 340; lp.Q.value = 1.2;
  lp.connect(mix); mix.connect(out);
  const f = rnd(70, 86);
  for (const [ratio, det, amp] of [[1, 0, 0.5], [1.012, 7, 0.35], [0.5, 0, 0.25]] as const) {
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f * ratio, t);
    o.frequency.exponentialRampToValueAtTime(f * ratio * 0.88, t + dur);
    o.detune.value = det;
    const g = ctx.createGain(); g.gain.value = amp;
    o.connect(g); g.connect(lp);
    o.start(t); o.stop(t + dur + 0.05);
  }
  // menace LFO — throat flutter that speeds up and deepens over the growl
  const lfo = ctx.createOscillator();
  lfo.frequency.setValueAtTime(17, t);
  lfo.frequency.linearRampToValueAtTime(26, t + dur);
  const lg = ctx.createGain();
  lg.gain.setValueAtTime(0.06, t);
  lg.gain.linearRampToValueAtTime(0.2, t + dur * 0.8);
  lfo.connect(lg); lg.connect(mix.gain);
  lfo.start(t); lfo.stop(t + dur + 0.05);
  // breath rasp through the same throat
  noiseBurst(ctx, lp, t, { type: 'bandpass', freq: 420, q: 0.5, dur, gain: 0.1, attack: 0.08 });
}

/** Sharp single bark with chest body. */
export function wolfBark(ctx: AudioContext, out: AudioNode, t: number): void {
  const f = rnd(310, 380);
  blip(ctx, out, t, { type: 'sawtooth', f0: f, f1: f * 0.42, dur: 0.16, gain: 0.42, lpf: 1100, attack: 0.004 });
  noiseBurst(ctx, out, t, { type: 'bandpass', freq: 900, q: 0.7, dur: 0.1, gain: 0.16, attack: 0.003 });
  blip(ctx, out, t, { type: 'sine', f0: 140, f1: 70, dur: 0.12, gain: 0.2 });
}

/** Jaw snap: two fast clicks + tooth-on-flesh body. */
export function biteSnap(ctx: AudioContext, out: AudioNode, t: number): void {
  noiseBurst(ctx, out, t, { type: 'highpass', freq: 2800, dur: 0.025, gain: 0.45, attack: 0.001 });
  noiseBurst(ctx, out, t + 0.03, { type: 'highpass', freq: 1900, dur: 0.03, gain: 0.3, attack: 0.001 });
  blip(ctx, out, t, { type: 'sine', f0: 240, f1: 90, dur: 0.07, gain: 0.35, attack: 0.002 });
}

// ---- deer ---------------------------------------------------------------------

/** Alarm snort — forceful nasal exhale, carries far. */
export function deerSnort(ctx: AudioContext, out: AudioNode, t: number): void {
  noiseBurst(ctx, out, t, {
    type: 'bandpass', freq: rnd(750, 950), freqEnd: 320, q: 0.6, dur: 0.2, gain: 0.5, attack: 0.004,
  });
  noiseBurst(ctx, out, t + 0.02, { type: 'highpass', freq: 1400, dur: 0.07, gain: 0.14, attack: 0.002 });
  blip(ctx, out, t, { type: 'sine', f0: 150, f1: 95, dur: 0.1, gain: 0.07 });
}

/** Single hoof beat — sequenced into a 4-beat gallop by audio-loops.ts. */
export function hoof(ctx: AudioContext, out: AudioNode, t: number): void {
  blip(ctx, out, t, { type: 'sine', f0: rnd(150, 190), f1: 65, dur: 0.07, gain: rnd(0.3, 0.42), attack: 0.002 });
  noiseBurst(ctx, out, t, { type: 'lowpass', freq: 650, dur: 0.04, gain: 0.12, attack: 0.001 });
}

// ---- ice ----------------------------------------------------------------------

/** Slow stick-slip groan wandering downward, with micro-ticks. */
export function iceCreak(ctx: AudioContext, out: AudioNode, t: number): void {
  blip(ctx, out, t, {
    type: 'sawtooth', f0: rnd(520, 840), f1: rnd(110, 180), dur: rnd(0.45, 0.8), gain: 0.13, lpf: 1300, attack: 0.12,
  });
  blip(ctx, out, t + 0.05, { type: 'sawtooth', f0: rnd(300, 420), f1: 90, dur: 0.5, gain: 0.07, lpf: 700, attack: 0.15 });
  const n = 2 + Math.floor(Math.random() * 3);
  for (let i = 0; i < n; i++) {
    noiseBurst(ctx, out, t + rnd(0.05, 0.5), { type: 'highpass', freq: 2200, dur: 0.015, gain: 0.06, attack: 0.001 });
  }
}

/** Sharp crack + the dispersive "pew" tail lake ice is famous for. */
export function iceCrack(ctx: AudioContext, out: AudioNode, t: number): void {
  noiseBurst(ctx, out, t, { type: 'highpass', freq: 2400, dur: 0.04, gain: 0.5, attack: 0.001 });
  blip(ctx, out, t + 0.01, {
    type: 'square', f0: rnd(1300, 1700), f1: 160, dur: 0.3, gain: 0.1, lpf: 2400, attack: 0.002,
  });
  blip(ctx, out, t, { type: 'sine', f0: 210, f1: 55, dur: 0.28, gain: 0.5, attack: 0.002 });
  noiseBurst(ctx, out, t + 0.02, { type: 'lowpass', freq: 320, dur: 0.45, gain: 0.16, attack: 0.01 });
}

// ---- archery --------------------------------------------------------------------

/** Wood stick-slip creak: rising train of tension ticks + bending-limb tone. */
export function bowDraw(ctx: AudioContext, out: AudioNode, t: number): void {
  const n = 6;
  for (let i = 0; i < n; i++) {
    const dt = (i / n) * 0.42 + rnd(0, 0.02);
    noiseBurst(ctx, out, t + dt, {
      type: 'bandpass', freq: 700 + i * 160 + rnd(-60, 60), q: 6, dur: 0.035, gain: 0.1 + i * 0.012, attack: 0.002,
    });
  }
  blip(ctx, out, t, { type: 'triangle', f0: 78, f1: 118, dur: 0.5, gain: 0.06, attack: 0.08 });
}

/** String release twang: detuned plucked pair + release click + stave thump. */
export function bowLoose(ctx: AudioContext, out: AudioNode, t: number): void {
  for (const det of [-6, 6]) {
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(rnd(225, 250), t);
    o.frequency.exponentialRampToValueAtTime(170, t + 0.16);
    o.detune.value = det;
    const g = envGain(ctx, t, [[0.004, 0.22], [0.2, 0.0001]]);
    o.connect(g); g.connect(out);
    o.start(t); o.stop(t + 0.25);
  }
  noiseBurst(ctx, out, t, { type: 'highpass', freq: 2000, dur: 0.02, gain: 0.18, attack: 0.001 });
  blip(ctx, out, t, { type: 'sine', f0: 110, f1: 70, dur: 0.08, gain: 0.12 });
}

/** Faster, airier than the spear whoosh — fletching cutting air. */
export function arrowWhoosh(ctx: AudioContext, out: AudioNode, t: number): void {
  noiseBurst(ctx, out, t, {
    type: 'bandpass', freq: 1100, freqEnd: 3400, q: 2.2, dur: 0.18, gain: 0.26, attack: 0.02,
  });
}

// ---- melee ----------------------------------------------------------------------

/** Heavy arm/club swing through air — lower and thicker than projectile whoosh. */
export function meleeWhoosh(ctx: AudioContext, out: AudioNode, t: number): void {
  noiseBurst(ctx, out, t, {
    type: 'bandpass', freq: rnd(220, 300), freqEnd: 950, q: 1.3, dur: 0.16, gain: 0.38, attack: 0.03,
  });
}

/** Club connecting: deep thud + wood knock + dirt slap. */
export function clubThud(ctx: AudioContext, out: AudioNode, t: number): void {
  blip(ctx, out, t, { type: 'sine', f0: rnd(68, 80), f1: 38, dur: 0.18, gain: 0.85, attack: 0.002 });
  blip(ctx, out, t, { type: 'square', f0: 170, f1: 95, dur: 0.05, gain: 0.1, lpf: 500 });
  noiseBurst(ctx, out, t, { type: 'lowpass', freq: 340, dur: 0.08, gain: 0.3, attack: 0.001 });
}

/** Bare-knuckle smack: slap transient + fist body. */
export function punchSmack(ctx: AudioContext, out: AudioNode, t: number): void {
  noiseBurst(ctx, out, t, { type: 'bandpass', freq: rnd(800, 1000), q: 0.8, dur: 0.055, gain: 0.42, attack: 0.001 });
  blip(ctx, out, t, { type: 'sine', f0: 185, f1: 85, dur: 0.09, gain: 0.38, attack: 0.002 });
}

/** Bone-break crunch for big hits: crackle cluster over a wet low crunch. */
export function boneCrunch(ctx: AudioContext, out: AudioNode, t: number): void {
  const n = 4 + Math.floor(Math.random() * 3);
  for (let i = 0; i < n; i++) {
    noiseBurst(ctx, out, t + i * rnd(0.018, 0.032), {
      type: 'highpass', freq: rnd(1500, 2800), dur: rnd(0.02, 0.045), gain: rnd(0.2, 0.34), attack: 0.001,
    });
  }
  noiseBurst(ctx, out, t, { type: 'lowpass', freq: 520, freqEnd: 150, dur: 0.22, gain: 0.4, attack: 0.004 });
  blip(ctx, out, t + 0.01, { type: 'sine', f0: 130, f1: 55, dur: 0.16, gain: 0.4 });
}

// ---- evolve choir ------------------------------------------------------------------

/** Choir-ish riser (~1.5s) layered under evolveSting: detuned triangle voices
 *  through an "oo"→"ah" formant sweep, lifting in pitch as they peak. */
export function evolveChoir(ctx: AudioContext, out: AudioNode, t: number): void {
  const dur = 1.5;
  const mix = envGain(ctx, t, [[0.55, 0.16], [1.15, 0.2], [dur, 0.0001]]);
  const formant = ctx.createBiquadFilter();
  formant.type = 'bandpass'; formant.Q.value = 1.1;
  formant.frequency.setValueAtTime(620, t);
  formant.frequency.exponentialRampToValueAtTime(1150, t + dur);
  const dry = ctx.createGain(); dry.gain.value = 0.35;
  mix.connect(formant); formant.connect(out);
  mix.connect(dry); dry.connect(out);
  const chord: [number, number][] = [[220, 0.3], [277.18, 0.26], [329.63, 0.24], [440, 0.16], [554.37, 0.1]];
  for (const [freq, amp] of chord) {
    for (const det of [-7, 7]) {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(freq * 0.985, t);
      o.frequency.linearRampToValueAtTime(freq * 1.04, t + dur);
      o.detune.value = det;
      const g = ctx.createGain(); g.gain.value = amp;
      o.connect(g); g.connect(mix);
      o.start(t); o.stop(t + dur + 0.1);
    }
  }
  // air above the voices
  noiseBurst(ctx, formant, t, { type: 'bandpass', freq: 1500, q: 1.5, dur, gain: 0.05, attack: 0.4 });
}

/** Camp-side victory roar: layered low voices, hand claps, and a chesty drum hit. */
export function tribeRoar(ctx: AudioContext, out: AudioNode, t: number): void {
  const dur = 1.05;
  const mix = envGain(ctx, t, [[0.05, 0.65], [0.45, 0.52], [dur, 0.0001]]);
  const throat = ctx.createBiquadFilter();
  throat.type = 'bandpass'; throat.frequency.value = 520; throat.Q.value = 0.8;
  mix.connect(throat); throat.connect(out);
  mix.connect(out);
  for (let i = 0; i < 9; i++) {
    const o = ctx.createOscillator();
    o.type = i % 3 === 0 ? 'sawtooth' : 'triangle';
    o.frequency.setValueAtTime(rnd(115, 190), t + i * 0.025);
    o.frequency.exponentialRampToValueAtTime(rnd(75, 120), t + dur);
    o.detune.value = rnd(-20, 20);
    const g = ctx.createGain(); g.gain.value = rnd(0.07, 0.12);
    o.connect(g); g.connect(mix);
    o.start(t + i * 0.025); o.stop(t + dur + 0.08);
  }
  blip(ctx, out, t, { type: 'sine', f0: 92, f1: 44, dur: 0.28, gain: 0.72, attack: 0.002 });
  for (let i = 0; i < 4; i++) {
    noiseBurst(ctx, out, t + 0.14 + i * 0.13, {
      type: 'bandpass', freq: rnd(900, 1350), q: 1.2, dur: 0.045, gain: 0.16, attack: 0.002,
    });
  }
}
