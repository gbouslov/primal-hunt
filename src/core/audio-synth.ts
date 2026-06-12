/**
 * WebAudio synthesis recipes — every sound in the game, no asset files.
 * Each recipe writes a finite voice into `out` starting at context time `t`.
 */

export type Recipe = (ctx: AudioContext, out: AudioNode, t: number) => void;

// ---- shared noise buffers (cached per context) ----------------------------

const bufCache = new WeakMap<AudioContext, Map<string, AudioBuffer>>();

export function noiseBuffer(ctx: AudioContext, seconds: number, pink: boolean): AudioBuffer {
  let m = bufCache.get(ctx);
  if (!m) { m = new Map(); bufCache.set(ctx, m); }
  const key = `${pink ? 'p' : 'w'}${seconds}`;
  const hit = m.get(key);
  if (hit) return hit;
  const n = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  if (!pink) {
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  } else {
    // Paul Kellet pink noise approximation
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
  }
  m.set(key, buf);
  return buf;
}

// ---- low-level voice helpers ----------------------------------------------

/** Gain node following an envelope of [dtFromT, value] points (exp ramps). */
export function envGain(ctx: AudioContext, t: number, pts: [number, number][]): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  for (const [dt, v] of pts) g.gain.exponentialRampToValueAtTime(Math.max(v, 0.0001), t + dt);
  return g;
}

interface BurstOpts {
  dur: number; gain: number;
  type: BiquadFilterType; freq: number; q?: number; freqEnd?: number;
  attack?: number;
}

/** Filtered noise burst: noise → biquad → envelope → out. */
export function noiseBurst(ctx: AudioContext, out: AudioNode, t: number, o: BurstOpts): void {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx, 2, false);
  src.loop = true;
  src.loopStart = Math.random() * 1.5; // decorrelate repeats
  const f = ctx.createBiquadFilter();
  f.type = o.type; f.Q.value = o.q ?? 1;
  f.frequency.setValueAtTime(o.freq, t);
  if (o.freqEnd) f.frequency.exponentialRampToValueAtTime(o.freqEnd, t + o.dur);
  const a = o.attack ?? 0.005;
  const g = envGain(ctx, t, [[a, o.gain], [o.dur, 0.0001]]);
  src.connect(f); f.connect(g); g.connect(out);
  src.start(t, Math.random() * 1.5);
  src.stop(t + o.dur + 0.05);
}

interface BlipOpts {
  type: OscillatorType; f0: number; f1: number; dur: number; gain: number;
  attack?: number; lpf?: number;
}

/** Oscillator blip with pitch glide: osc (→ lowpass) → envelope → out. */
export function blip(ctx: AudioContext, out: AudioNode, t: number, o: BlipOpts): void {
  const osc = ctx.createOscillator();
  osc.type = o.type;
  osc.frequency.setValueAtTime(o.f0, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(o.f1, 1), t + o.dur);
  const g = envGain(ctx, t, [[o.attack ?? 0.005, o.gain], [o.dur, 0.0001]]);
  let head: AudioNode = osc;
  if (o.lpf) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = o.lpf;
    osc.connect(f); head = f;
  }
  head.connect(g); g.connect(out);
  osc.start(t); osc.stop(t + o.dur + 0.05);
}

// ---- one-shot recipes ------------------------------------------------------

const rnd = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);

export function footGrass(ctx: AudioContext, out: AudioNode, t: number): void {
  noiseBurst(ctx, out, t, {
    type: 'bandpass', freq: rnd(450, 850), q: 0.8,
    dur: rnd(0.07, 0.11), gain: rnd(0.16, 0.24),
  });
  // soft heel weight
  blip(ctx, out, t, { type: 'sine', f0: rnd(95, 120), f1: 55, dur: 0.07, gain: 0.1 });
}

export function footSnow(ctx: AudioContext, out: AudioNode, t: number): void {
  // crunch = two fast high-band crackles + tiny body
  noiseBurst(ctx, out, t, {
    type: 'bandpass', freq: rnd(2200, 3200), q: 0.6, dur: 0.045, gain: rnd(0.18, 0.26),
  });
  noiseBurst(ctx, out, t + 0.035, {
    type: 'highpass', freq: 1600, q: 0.7, dur: 0.05, gain: rnd(0.1, 0.16),
  });
  blip(ctx, out, t, { type: 'sine', f0: 110, f1: 60, dur: 0.05, gain: 0.07 });
}

export function whoosh(ctx: AudioContext, out: AudioNode, t: number): void {
  noiseBurst(ctx, out, t, {
    type: 'bandpass', freq: 300, freqEnd: 2000, q: 1.4,
    dur: 0.25, gain: 0.4, attack: 0.06,
  });
}

export function thunk(ctx: AudioContext, out: AudioNode, t: number): void {
  blip(ctx, out, t, { type: 'sine', f0: 95, f1: 52, dur: 0.13, gain: 0.7 });
  noiseBurst(ctx, out, t, { type: 'highpass', freq: 2600, dur: 0.015, gain: 0.3, attack: 0.001 });
}

export function fleshHit(ctx: AudioContext, out: AudioNode, t: number): void {
  blip(ctx, out, t, { type: 'sine', f0: 150, f1: 80, dur: 0.16, gain: 0.55 });
  noiseBurst(ctx, out, t, { type: 'lowpass', freq: 520, dur: 0.09, gain: 0.32, attack: 0.002 });
}

/** Single mammoth stomp — also reused by the charge loop. */
export function stomp(ctx: AudioContext, out: AudioNode, t: number): void {
  blip(ctx, out, t, { type: 'sine', f0: rnd(55, 68), f1: 36, dur: 0.22, gain: 0.85 });
  noiseBurst(ctx, out, t, { type: 'lowpass', freq: 220, dur: 0.12, gain: 0.22, attack: 0.002 });
}

/** The showpiece. Detuned saw partials through swept formants + growing vibrato. */
export function trumpet(ctx: AudioContext, out: AudioNode, t: number): void {
  const dur = 1.7;
  const f = rnd(150, 175);
  // overall envelope: bark on, slight settle, hold, release
  const mix = envGain(ctx, t, [[0.07, 0.9], [0.5, 0.62], [1.15, 0.62], [dur, 0.0001]]);
  mix.connect(out);
  // two formant bands sweeping up then settling — the "aaAAOOoo" shape
  const f1 = ctx.createBiquadFilter();
  f1.type = 'bandpass'; f1.Q.value = 3.5;
  f1.frequency.setValueAtTime(480, t);
  f1.frequency.exponentialRampToValueAtTime(1250, t + 0.3);
  f1.frequency.exponentialRampToValueAtTime(650, t + 1.35);
  const f2 = ctx.createBiquadFilter();
  f2.type = 'bandpass'; f2.Q.value = 4.5;
  f2.frequency.setValueAtTime(900, t);
  f2.frequency.exponentialRampToValueAtTime(2300, t + 0.32);
  f2.frequency.exponentialRampToValueAtTime(1150, t + 1.4);
  f1.connect(mix); f2.connect(mix);
  // vibrato that develops over the call
  const vib = ctx.createOscillator();
  vib.frequency.value = 5.6;
  const vibAmt = ctx.createGain();
  vibAmt.gain.setValueAtTime(0, t);
  vibAmt.gain.linearRampToValueAtTime(28, t + 0.8); // cents
  vib.connect(vibAmt);
  vib.start(t); vib.stop(t + dur + 0.1);
  // partials: detuned saws + low square body
  const partials: [number, OscillatorType, number][] = [
    [1, 'sawtooth', 0.5], [1.007, 'sawtooth', 0.36], [0.5, 'square', 0.3],
  ];
  for (const [ratio, type, amp] of partials) {
    const o = ctx.createOscillator();
    o.type = type;
    // rising bellow: under pitch → overshoot → settle
    o.frequency.setValueAtTime(f * ratio * 0.82, t);
    o.frequency.exponentialRampToValueAtTime(f * ratio * 1.38, t + 0.28);
    o.frequency.exponentialRampToValueAtTime(f * ratio, t + 1.3);
    vibAmt.connect(o.detune);
    const g = ctx.createGain();
    g.gain.value = amp;
    o.connect(g); g.connect(f1); g.connect(f2);
    o.start(t); o.stop(t + dur + 0.1);
  }
  // breath through the same formants
  noiseBurst(ctx, f1, t, { type: 'bandpass', freq: 1100, q: 0.5, dur, gain: 0.12, attack: 0.05 });
}

export function hurtGrunt(ctx: AudioContext, out: AudioNode, t: number): void {
  blip(ctx, out, t, {
    type: 'sawtooth', f0: rnd(125, 150), f1: 80, dur: 0.2, gain: 0.32, lpf: 650, attack: 0.01,
  });
  noiseBurst(ctx, out, t, { type: 'bandpass', freq: 700, q: 0.6, dur: 0.12, gain: 0.1 });
}

export function deathSting(ctx: AudioContext, out: AudioNode, t: number): void {
  blip(ctx, out, t, { type: 'sine', f0: 220, f1: 55, dur: 1.3, gain: 0.45, attack: 0.04 });
  blip(ctx, out, t, { type: 'triangle', f0: 110, f1: 28, dur: 1.3, gain: 0.35, attack: 0.04 });
}

/** Butcher tear — retuned 2026-06-11: wetter, layered, no cartoon pitch-pop. */
export function squelch(ctx: AudioContext, out: AudioNode, t: number): void {
  const wob = rnd(0.22, 0.34);
  noiseBurst(ctx, out, t, {
    type: 'lowpass', freq: 620, freqEnd: 130, q: 1.6, dur: wob, gain: 0.42, attack: 0.018,
  });
  noiseBurst(ctx, out, t + 0.04, {
    type: 'bandpass', freq: 360, freqEnd: 150, q: 2.8, dur: wob * 0.9, gain: 0.3, attack: 0.03,
  });
  // sinew-tear crackle
  for (let i = 0; i < 3; i++) {
    noiseBurst(ctx, out, t + rnd(0.02, wob * 0.7), {
      type: 'bandpass', freq: rnd(900, 1400), q: 3, dur: 0.03, gain: 0.08, attack: 0.002,
    });
  }
  blip(ctx, out, t + wob * 0.55, { type: 'sine', f0: 60, f1: 36, dur: 0.09, gain: 0.2 });
}

export function pickupTick(ctx: AudioContext, out: AudioNode, t: number): void {
  blip(ctx, out, t, { type: 'sine', f0: 1300, f1: 1700, dur: 0.045, gain: 0.18, attack: 0.002 });
}

export function uiClick(ctx: AudioContext, out: AudioNode, t: number): void {
  noiseBurst(ctx, out, t, { type: 'highpass', freq: 2400, dur: 0.012, gain: 0.12, attack: 0.001 });
  blip(ctx, out, t, { type: 'square', f0: 620, f1: 560, dur: 0.035, gain: 0.08, attack: 0.002 });
}

/** Retuned 2026-06-11: saw stack → triangles (saws flagged harsh). */
export function winHorn(ctx: AudioContext, out: AudioNode, t: number): void {
  const dur = 2.6;
  const mix = envGain(ctx, t, [[0.55, 0.42], [1.3, 0.38], [dur, 0.0001]]);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 1600; lp.Q.value = 0.5;
  mix.connect(lp); lp.connect(out);
  for (const freq of [220, 277.18, 329.63, 110]) { // A major + sub octave
    for (const det of [-5, 5]) {
      const o = ctx.createOscillator();
      o.type = 'triangle'; o.frequency.value = freq; o.detune.value = det;
      const g = ctx.createGain(); g.gain.value = freq < 200 ? 0.42 : 0.3;
      o.connect(g); g.connect(mix);
      o.start(t); o.stop(t + dur + 0.1);
    }
  }
}

/** Retuned 2026-06-11: saw cluster → triangles, level lifted to compensate. */
export function loseDrone(ctx: AudioContext, out: AudioNode, t: number): void {
  const dur = 3;
  const mix = envGain(ctx, t, [[0.8, 0.5], [1.8, 0.42], [dur, 0.0001]]);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.setValueAtTime(420, t);
  lp.frequency.exponentialRampToValueAtTime(140, t + dur);
  mix.connect(lp); lp.connect(out);
  for (const freq of [62, 63.4, 92.5]) { // beating minor-ish cluster
    const o = ctx.createOscillator();
    o.type = 'triangle'; o.frequency.setValueAtTime(freq, t);
    o.frequency.linearRampToValueAtTime(freq * 0.94, t + dur); // sagging pitch
    o.connect(mix);
    o.start(t); o.stop(t + dur + 0.1);
  }
}

// ---- species feel (EVOLUTION-MODE.md "VOICE" + "EVOLVE MOMENT") -------------

/** Exertion grunt morphing ape→human. formant01: 0 = ape (90-130Hz, breathy),
 *  1 = modern human (180-220Hz, cleaner). Hook on jump/throw/hurt. */
export function speciesGrunt(
  ctx: AudioContext, out: AudioNode, t: number, formant01: number,
): void {
  const k = Math.min(1, Math.max(0, formant01));
  const f0 = rnd(90 + 90 * k, 130 + 90 * k);
  const dur = 0.24 - 0.07 * k; // apes grunt longer
  blip(ctx, out, t, {
    type: 'sawtooth', f0, f1: f0 * 0.62, dur, gain: 0.3,
    lpf: 480 + 720 * k, attack: 0.012, // closed vocal tract opens up the ladder
  });
  // breath layer — heavy ape huff fading toward a clean human "hup"
  noiseBurst(ctx, out, t, {
    type: 'bandpass', freq: 520 + 480 * k, q: 0.5,
    dur: dur * 0.85, gain: 0.04 + 0.14 * (1 - k), attack: 0.008,
  });
}

/** Evolve moment (~1.5s): rising vocal sweep + heartbeat double-thumps. */
export function evolveSting(ctx: AudioContext, out: AudioNode, t: number): void {
  blip(ctx, out, t, {
    type: 'sawtooth', f0: 130, f1: 540, dur: 1.15, gain: 0.26, lpf: 1500, attack: 0.09,
  });
  blip(ctx, out, t, { type: 'sine', f0: 65, f1: 270, dur: 1.15, gain: 0.22, attack: 0.09 });
  // two lub-dubs under the sweep
  for (const [dt, gain] of [[0.12, 0.7], [0.4, 0.45], [0.92, 0.75], [1.2, 0.5]] as const) {
    blip(ctx, out, t + dt, { type: 'sine', f0: 60, f1: 36, dur: 0.13, gain });
  }
}

/** Demotion (~0.5s): descending sag — the ladder pulls you back down. */
export function demoteSting(ctx: AudioContext, out: AudioNode, t: number): void {
  blip(ctx, out, t, {
    type: 'sawtooth', f0: 420, f1: 105, dur: 0.45, gain: 0.3, lpf: 1100, attack: 0.01,
  });
  blip(ctx, out, t, { type: 'sine', f0: 175, f1: 48, dur: 0.5, gain: 0.28, attack: 0.01 });
}

/** Distant corvid: 1–3 raspy descending caws. */
export function corvidCaw(ctx: AudioContext, out: AudioNode, t: number): void {
  const n = 1 + Math.floor(Math.random() * 3);
  for (let i = 0; i < n; i++) {
    const t0 = t + i * rnd(0.22, 0.3);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.Q.value = 2.2;
    bp.frequency.setValueAtTime(rnd(850, 1050), t0);
    const g = envGain(ctx, t0, [[0.025, 0.055], [0.16, 0.0001]]);
    bp.connect(g); g.connect(out);
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(rnd(580, 660), t0);
    o.frequency.exponentialRampToValueAtTime(380, t0 + 0.16);
    o.connect(bp);
    o.start(t0); o.stop(t0 + 0.2);
  }
}
