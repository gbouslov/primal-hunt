/**
 * Continuous positional loops (gallop, mammoth idle bed). Same plumbing as the
 * chargeLoop pattern in audio.ts: input → level → pan → master, per-frame follow().
 */

import { noiseBuffer } from './audio-synth';
import { hoof } from './audio-synth2';

export interface SpatialSample { pan: number; gain: number }

export class PosLoop {
  readonly input: GainNode; // recipes/beds write here
  private readonly level: GainNode; // spatial follow target
  private readonly pan: StereoPannerNode;
  private nodes: AudioNode[] = [];
  private srcs: (AudioBufferSourceNode | OscillatorNode)[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private ctx: AudioContext, master: AudioNode) {
    this.input = ctx.createGain();
    this.level = ctx.createGain(); this.level.gain.value = 0;
    this.pan = ctx.createStereoPanner();
    this.input.connect(this.level); this.level.connect(this.pan); this.pan.connect(master);
  }

  track(...n: AudioNode[]): void { this.nodes.push(...n); }
  trackSrc(...s: (AudioBufferSourceNode | OscillatorNode)[]): void { this.srcs.push(...s); }
  startTick(ms: number, fn: () => void): void { this.timer = setInterval(fn, ms); }

  /** Per-frame spatial update; null = inaudible. */
  follow(sp: SpatialSample | null, mul: number): void {
    const t = this.ctx.currentTime;
    this.level.gain.setTargetAtTime(sp ? sp.gain * mul : 0, t, 0.08);
    this.pan.pan.setTargetAtTime(sp ? sp.pan : 0, t, 0.08);
  }

  /** Fade out, then stop sources and tear the graph down. */
  stop(): void {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    this.level.gain.setTargetAtTime(0, this.ctx.currentTime, 0.12);
    const nodes = [...this.nodes, this.input, this.level, this.pan];
    const srcs = [...this.srcs];
    this.nodes.length = 0; this.srcs.length = 0;
    setTimeout(() => {
      for (const s of srcs) { try { s.stop(); } catch { /* never started or already stopped */ } }
      for (const n of nodes) n.disconnect();
    }, 700);
  }
}

/** 4-beat deer gallop cycle (~115 cycles/min). follow() with the deer pos per frame. */
export function buildGallop(ctx: AudioContext, master: AudioNode): PosLoop {
  const loop = new PosLoop(ctx, master);
  const tick = (): void => {
    const t = ctx.currentTime + 0.02;
    for (const dt of [0, 0.11, 0.22, 0.34]) hoof(ctx, loop.input, t + dt);
  };
  tick();
  loop.startTick(520, tick);
  return loop;
}

/** Mammoth breathing/rumble idle bed — very low; cap maxDist ~30m at the call site. */
export function buildMammothIdle(ctx: AudioContext, master: AudioNode): PosLoop {
  const loop = new PosLoop(ctx, master);
  // sub rumble
  const rumble = ctx.createBufferSource();
  rumble.buffer = noiseBuffer(ctx, 4, true);
  rumble.loop = true;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 55; lp.Q.value = 0.7;
  const rg = ctx.createGain(); rg.gain.value = 0.5;
  rumble.connect(lp); lp.connect(rg); rg.connect(loop.input);
  // breath air swelling with a slow LFO (~5.5s per breath) shared with the rumble
  const breath = ctx.createBufferSource();
  breath.buffer = noiseBuffer(ctx, 4, true);
  breath.loop = true; breath.playbackRate.value = 0.9;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass'; bp.frequency.value = 280; bp.Q.value = 0.8;
  const bg = ctx.createGain(); bg.gain.value = 0.17;
  breath.connect(bp); bp.connect(bg); bg.connect(loop.input);
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.18;
  const toBreath = ctx.createGain(); toBreath.gain.value = 0.15;
  const toRumble = ctx.createGain(); toRumble.gain.value = 0.18;
  lfo.connect(toBreath); toBreath.connect(bg.gain);
  lfo.connect(toRumble); toRumble.connect(rg.gain);
  rumble.start(0, Math.random() * 3); breath.start(0, Math.random() * 3); lfo.start();
  loop.track(lp, rg, bp, bg, toBreath, toRumble);
  loop.trackSrc(rumble, breath, lfo);
  return loop;
}
