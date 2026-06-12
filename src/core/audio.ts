import {
  type Recipe, noiseBuffer, corvidCaw, deathSting, demoteSting, evolveSting, fleshHit,
  footGrass, footSnow, hurtGrunt, loseDrone, pickupTick, speciesGrunt, squelch, stomp,
  thunk, trumpet, uiClick, whoosh, winHorn,
} from './audio-synth';

// ---- tunables --------------------------------------------------------------
const MASTER_VOLUME = 0.8;
const AMBIENT_VOLUME = 0.5;
const REF_DIST = 10; // metres before 1/d attenuation kicks in
const STEP_MIN_INTERVAL = 0.22; // s — internal footstep rate limit
const CHIRP_MIN_S = 20, CHIRP_MAX_S = 60;
const STOMP_PERIOD_MS = 330; // charge-loop footfall cadence

export type SoundName =
  | 'whoosh' | 'thunk' | 'fleshHit' | 'trumpet' | 'stomp' | 'hurt' | 'death'
  | 'squelch' | 'pickup' | 'uiClick' | 'win' | 'lose';

interface SoundDef { make: Recipe; maxDist: number }

const SOUNDS: Record<SoundName, SoundDef> = {
  whoosh: { make: whoosh, maxDist: 60 },
  thunk: { make: thunk, maxDist: 60 },
  fleshHit: { make: fleshHit, maxDist: 60 },
  trumpet: { make: trumpet, maxDist: 220 },
  stomp: { make: stomp, maxDist: 60 },
  hurt: { make: hurtGrunt, maxDist: 60 },
  death: { make: deathSting, maxDist: Infinity },
  squelch: { make: squelch, maxDist: 60 },
  pickup: { make: pickupTick, maxDist: Infinity },
  uiClick: { make: uiClick, maxDist: Infinity },
  win: { make: winHorn, maxDist: Infinity },
  lose: { make: loseDrone, maxDist: Infinity },
};

export interface Pos2 { x: number; z: number }

/**
 * All game audio, fully synthesized. Singleton: GameAudio.get().
 * Every method is a safe no-op until init() runs (call it from a user gesture,
 * or call attachGestureInit() once at boot).
 */
export class GameAudio {
  private static instance: GameAudio | null = null;
  static get(): GameAudio {
    return (GameAudio.instance ??= new GameAudio());
  }

  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private listener = { x: 0, z: 0, yaw: 0 };
  private lastStep = -1;
  private stepSide = 1;
  private ambientOn = false;
  private ambientNodes: AudioNode[] = [];
  private chirpTimer: ReturnType<typeof setTimeout> | null = null;
  private charge: { pan: StereoPannerNode; gain: GainNode; timer: ReturnType<typeof setInterval> } | null = null;
  private chargePos: Pos2 | null = null;

  /** Create/resume the AudioContext. Must originate from a user gesture. */
  init(): void {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.knee.value = 24;
      comp.ratio.value = 4;
      this.master = this.ctx.createGain();
      this.master.gain.value = MASTER_VOLUME;
      this.master.connect(comp);
      comp.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  /** One-time listeners that init audio on the first click/keypress. */
  attachGestureInit(): void {
    const once = (): void => {
      this.init();
      window.removeEventListener('pointerdown', once);
      window.removeEventListener('keydown', once);
    };
    window.addEventListener('pointerdown', once);
    window.addEventListener('keydown', once);
  }

  setListener(x: number, z: number, yaw: number): void {
    this.listener.x = x; this.listener.z = z; this.listener.yaw = yaw;
  }

  /** Play a one-shot, optionally positioned in world XZ. */
  play(name: SoundName, pos?: Pos2): void {
    if (!this.ctx) return;
    const def = SOUNDS[name];
    const sp = this.spatial(pos, def.maxDist);
    if (!sp) return; // out of range
    const out = this.voice(sp.gain, sp.pan);
    def.make(this.ctx, out, this.ctx.currentTime + 0.01);
  }

  /** Rate-limited footstep with subtle L/R alternation. */
  footstep(surface: 'grass' | 'snow'): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastStep < STEP_MIN_INTERVAL) return;
    this.lastStep = now;
    this.stepSide = -this.stepSide;
    const out = this.voice(1, this.stepSide * 0.12);
    (surface === 'snow' ? footSnow : footGrass)(this.ctx, out, now + 0.01);
  }

  // ---- species feel (evolution mode) ----------------------------------------

  /** Exertion grunt: formant01 0 = ape (low, breathy) → 1 = modern human.
   *  Local player omits pos; remote players pass world XZ for panning. */
  grunt(formant01: number, pos?: Pos2): void {
    if (!this.ctx) return;
    const sp = this.spatial(pos, 60);
    if (!sp) return;
    speciesGrunt(this.ctx, this.voice(sp.gain, sp.pan), this.ctx.currentTime + 0.01, formant01);
  }

  /** Evolve moment: rising vocal sweep + heartbeat (local, unpositioned). */
  evolveSting(): void {
    if (!this.ctx) return;
    evolveSting(this.ctx, this.voice(1, 0), this.ctx.currentTime + 0.01);
  }

  /** Demotion: short descending sag (local, unpositioned). */
  demoteSting(): void {
    if (!this.ctx) return;
    demoteSting(this.ctx, this.voice(1, 0), this.ctx.currentTime + 0.01);
  }

  // ---- ambient bed ----------------------------------------------------------

  startAmbient(): void {
    if (!this.ctx || this.ambientOn) return;
    this.ambientOn = true;
    const ctx = this.ctx;
    const bed = ctx.createGain();
    bed.gain.setValueAtTime(0.0001, ctx.currentTime);
    bed.gain.exponentialRampToValueAtTime(AMBIENT_VOLUME, ctx.currentTime + 3);
    bed.connect(this.master);
    this.ambientNodes.push(bed);
    // two decorrelated wind voices for stereo width
    this.windVoice(bed, -0.55, 1.0, 0.05);
    this.windVoice(bed, 0.55, 0.91, 0.073);
    this.scheduleChirp();
  }

  stopAmbient(): void {
    if (!this.ctx || !this.ambientOn) return;
    this.ambientOn = false;
    if (this.chirpTimer) { clearTimeout(this.chirpTimer); this.chirpTimer = null; }
    for (const n of this.ambientNodes) n.disconnect();
    this.ambientNodes.length = 0;
  }

  private windVoice(bed: AudioNode, pan: number, rate: number, lfoHz: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(ctx, 4, true);
    src.loop = true;
    src.playbackRate.value = rate; // decorrelates the two voices
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 340; lp.Q.value = 0.4;
    const g = ctx.createGain(); g.gain.value = 0.55;
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    src.connect(lp); lp.connect(g); g.connect(p); p.connect(bed);
    // slow LFOs: gusts move the filter cutoff and swell the level together
    const lfo = ctx.createOscillator();
    lfo.frequency.value = lfoHz;
    const toFreq = ctx.createGain(); toFreq.gain.value = 170;
    const toGain = ctx.createGain(); toGain.gain.value = 0.2;
    lfo.connect(toFreq); toFreq.connect(lp.frequency);
    lfo.connect(toGain); toGain.connect(g.gain);
    lfo.start(); src.start(0, Math.random() * 3);
    this.ambientNodes.push(src, lfo);
  }

  private scheduleChirp(): void {
    if (!this.ambientOn) return;
    const wait = (CHIRP_MIN_S + Math.random() * (CHIRP_MAX_S - CHIRP_MIN_S)) * 1000;
    this.chirpTimer = setTimeout(() => {
      if (this.ctx && this.ambientOn) {
        const out = this.voice(0.7, Math.random() * 1.6 - 0.8);
        corvidCaw(this.ctx, out, this.ctx.currentTime + 0.01);
      }
      this.scheduleChirp();
    }, wait);
  }

  // ---- mammoth charge loop ----------------------------------------------------

  /** Repeating stomps + sub rumble while a mammoth charges. Call every frame. */
  chargeLoop(on: boolean, pos?: Pos2): void {
    if (!this.ctx) return;
    this.chargePos = pos ?? null;
    if (on && !this.charge) {
      const ctx = this.ctx;
      const pan = ctx.createStereoPanner();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(pan); pan.connect(this.master);
      // continuous sub rumble
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(ctx, 4, true);
      src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 85;
      const rg = ctx.createGain(); rg.gain.value = 0.9;
      src.connect(lp); lp.connect(rg); rg.connect(gain);
      src.start();
      const timer = setInterval(() => {
        if (!this.ctx || !this.charge) return;
        stomp(this.ctx, this.charge.gain, this.ctx.currentTime + 0.02);
      }, STOMP_PERIOD_MS);
      this.charge = { pan, gain, timer };
    }
    if (!on && this.charge) {
      clearInterval(this.charge.timer);
      const { gain, pan } = this.charge;
      gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15);
      setTimeout(() => { gain.disconnect(); pan.disconnect(); }, 800);
      this.charge = null;
      return;
    }
    if (this.charge) { // track the charger's position
      const sp = this.spatial(this.chargePos ?? undefined, SOUNDS.stomp.maxDist);
      const t = this.ctx.currentTime;
      this.charge.gain.gain.setTargetAtTime(sp ? sp.gain * 0.6 : 0, t, 0.08);
      this.charge.pan.pan.setTargetAtTime(sp ? sp.pan : 0, t, 0.08);
    }
  }

  // ---- internals --------------------------------------------------------------

  /** Equal-power pan + 1/d attenuation. null = inaudible (beyond maxDist). */
  private spatial(pos: Pos2 | undefined, maxDist: number): { pan: number; gain: number } | null {
    if (!pos) return { pan: 0, gain: 1 };
    const dx = pos.x - this.listener.x;
    const dz = pos.z - this.listener.z;
    const d = Math.hypot(dx, dz);
    if (d > maxDist) return null;
    const att = Math.min(1, REF_DIST / Math.max(d, 0.001));
    const edge = Math.min(1, (maxDist - d) / (maxDist * 0.15)); // soft outer fade
    if (d < 1) return { pan: 0, gain: 1 };
    // listener right vector for yaw (three.js convention: yaw=0 faces -Z)
    const pan = (dx * Math.cos(this.listener.yaw) - dz * Math.sin(this.listener.yaw)) / d;
    return { pan: Math.max(-0.85, Math.min(0.85, pan)), gain: att * edge };
  }

  private voice(gain: number, pan: number): AudioNode {
    const ctx = this.ctx!;
    const g = ctx.createGain(); g.gain.value = gain;
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    g.connect(p); p.connect(this.master);
    setTimeout(() => { g.disconnect(); p.disconnect(); }, 6000); // longest voice ~3s
    return g;
  }
}
