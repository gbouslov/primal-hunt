import * as THREE from 'three';

// FeelManager — the moment-to-moment juice layer. Owns global time dilation
// (hitstop + kill slow-mo), camera impulse (recoil kick / swing roll / damage
// tilt), and the hitmarker event stream the HUD crosshair flares from. Pure
// math + one camera quaternion offset; no scene-graph beyond the camera.
//
// The main loop wraps its dt: `dt = feel.scale(dt)` BEFORE simulating, so every
// system (player, weapons, projectiles, bots) slows together. UI/HUD timers run
// on real wall-clock, so the menu stays responsive during slow-mo.

// ---- tunables (one place to dial the whole game's feel) ---------------------
const HITSTOP_SCALE = 0.15; // dt multiplier during a freeze frame
const HITSTOP_ANIMAL_S = 0.05; // animal/melee connect
const HITSTOP_PLAYER_S = 0.07; // PvP body connect
const HITSTOP_HEAD_S = 0.09; // headshot — a beat longer
const KILL_SCALE = 0.35; // dt multiplier on any kill
const KILL_S = 0.11; // duration of the kill savor

const RECOIL_PITCH = -0.8 * (Math.PI / 180); // throw release punch, radians (up-kick)
const RECOIL_DECAY = 14; // 1/s — how fast recoil eases back to zero
const SWING_ROLL = 2.2 * (Math.PI / 180); // melee follow-through roll, radians
const SWING_DECAY = 9; // 1/s
const DAMAGE_TILT = 2.5 * (Math.PI / 180); // tilt toward damage source, radians
const DAMAGE_DECAY = 6; // 1/s — slow ease back
const IMPULSE_RATE = 60; // 1/s — how fast a fresh kick snaps IN before decaying

const LOW_HP = 30; // below this, heartbeat + pulse vignette engage
const HEART_BPM_REST = 70; // heartbeat rate just under LOW_HP
const HEART_BPM_CRIT = 150; // heartbeat rate near death

export type HitKind = 'normal' | 'headshot' | 'kill';

/** HUD wires this to flare the crosshair (and play a tick) per connect. */
export type HitmarkerCb = (kind: HitKind) => void;

/**
 * Global game-feel coordinator. One instance, shared by the active mode loop and
 * the weapon/combat wiring. Everything is a safe no-op until something calls it.
 */
export class FeelManager {
  /** HUD registers here; fires on every confirmed hit/kill. */
  onHitmarker: HitmarkerCb | null = null;
  /** Fires once per heartbeat while hp < 30 — wire a pulse vignette + thump SFX. */
  onHeartbeat: ((intensity: number) => void) | null = null;
  private heartT = 0;

  // time dilation
  private stopT = 0; // remaining hitstop seconds (real time)
  private slowT = 0; // remaining kill slow-mo seconds (real time)

  // camera impulse accumulators (radians) + their live values
  private kickPitch = 0; private kickPitchTarget = 0;
  private rollZ = 0; private rollTarget = 0;
  private tiltPitch = 0; private tiltPitchTarget = 0;
  private tiltYaw = 0; private tiltYawTarget = 0;

  /**
   * Scale a real frame dt into simulation dt. Call ONCE at the top of the loop,
   * pass the real dt; feed the returned value to every sim system. Also advances
   * the dilation timers on real time so freezes end on schedule.
   */
  scale(realDt: number): number {
    let s = 1;
    if (this.stopT > 0) { this.stopT -= realDt; s = HITSTOP_SCALE; }
    else if (this.slowT > 0) { this.slowT -= realDt; s = KILL_SCALE; }
    return realDt * s;
  }

  /** True while any dilation is active (HUD can skip its own ease, etc.). */
  get dilating(): boolean { return this.stopT > 0 || this.slowT > 0; }

  // ---- combat events (call from weapon/PvP wiring) --------------------------

  /** Melee/projectile connected. zone drives hitstop length + crosshair flare. */
  hit(zone: 'head' | 'body', isPlayer: boolean): void {
    this.stopT = Math.max(this.stopT,
      zone === 'head' ? HITSTOP_HEAD_S : isPlayer ? HITSTOP_PLAYER_S : HITSTOP_ANIMAL_S);
    this.onHitmarker?.(zone === 'head' ? 'headshot' : 'normal');
  }

  /**
   * Drive the low-hp heartbeat. Call every frame with current hp (0..100) and the
   * REAL dt. Fires onHeartbeat at a rate that climbs from 70→150 bpm as hp falls
   * to 0; silent at/above 30 hp. intensity 0..1 scales the pulse vignette.
   */
  lowHpPulse(hp: number, realDt: number): void {
    if (hp >= LOW_HP || hp <= 0) { this.heartT = 0; return; }
    const t = 1 - hp / LOW_HP; // 0 at 30hp → 1 near death
    const bpm = HEART_BPM_REST + (HEART_BPM_CRIT - HEART_BPM_REST) * t;
    this.heartT -= realDt;
    if (this.heartT <= 0) {
      this.heartT = 60 / bpm;
      this.onHeartbeat?.(0.4 + 0.6 * t);
    }
  }

  /** A kill landed — kill slow-mo + kill flare. Overrides any active hitstop. */
  kill(): void {
    this.slowT = KILL_S;
    this.stopT = 0; // savor reads better as smooth slow than a freeze
    this.onHitmarker?.('kill');
  }

  // ---- camera impulse (call from input/combat; applied in applyTo) ----------

  /** Throw/loose release punch — view kicks up, eases back over ~70ms. */
  recoilKick(strength = 1): void { this.kickPitchTarget += RECOIL_PITCH * strength; }

  /** Melee swing follow-through — view rolls with the arc, eases back. */
  swingRoll(dir = -1): void { this.rollTarget += SWING_ROLL * dir; }

  /**
   * Damage taken — tilt the view toward the source. srcDir is the world XZ from
   * the player to the attacker; null = unknown (straight back-tilt). yawView is
   * the player's current look yaw, used to project the source into view space.
   */
  damageTilt(srcDir: { x: number; z: number } | null, yawView: number): void {
    if (!srcDir) { this.tiltPitchTarget += DAMAGE_TILT; return; }
    // right = (cos yaw, -sin yaw); forward = (-sin yaw, -cos yaw) in three's XZ.
    const len = Math.hypot(srcDir.x, srcDir.z) || 1;
    const nx = srcDir.x / len, nz = srcDir.z / len;
    const right = nx * Math.cos(yawView) - nz * Math.sin(yawView);
    const fwd = -nx * Math.sin(yawView) - nz * Math.cos(yawView);
    this.tiltYawTarget += DAMAGE_TILT * right; // yaw toward the hit side
    this.tiltPitchTarget += DAMAGE_TILT * Math.max(0, fwd) * 0.6; // nod if frontal
  }

  /**
   * Advance impulses and add them onto the camera quaternion. Call AFTER the
   * player controller has set camera.quaternion for the frame, with the REAL dt
   * (impulses ease on wall-clock so slow-mo doesn't freeze the recoil snap-back).
   */
  applyTo(camera: THREE.Camera, realDt: number): void {
    this.kickPitch = ease(this.kickPitch, this.kickPitchTarget, IMPULSE_RATE, realDt);
    this.kickPitchTarget = ease(this.kickPitchTarget, 0, RECOIL_DECAY, realDt);
    this.rollZ = ease(this.rollZ, this.rollTarget, IMPULSE_RATE, realDt);
    this.rollTarget = ease(this.rollTarget, 0, SWING_DECAY, realDt);
    this.tiltPitch = ease(this.tiltPitch, this.tiltPitchTarget, IMPULSE_RATE, realDt);
    this.tiltPitchTarget = ease(this.tiltPitchTarget, 0, DAMAGE_DECAY, realDt);
    this.tiltYaw = ease(this.tiltYaw, this.tiltYawTarget, IMPULSE_RATE, realDt);
    this.tiltYawTarget = ease(this.tiltYawTarget, 0, DAMAGE_DECAY, realDt);

    const p = this.kickPitch + this.tiltPitch;
    const y = this.tiltYaw;
    const r = this.rollZ;
    if (p === 0 && y === 0 && r === 0) return;
    _e.set(p, y, r, 'YXZ');
    _q.setFromEuler(_e);
    camera.quaternion.multiply(_q); // post-multiply: offsets in camera-local space
  }
}

const _e = new THREE.Euler();
const _q = new THREE.Quaternion();

/** Frame-rate-independent exponential ease toward target. */
function ease(cur: number, target: number, rate: number, dt: number): number {
  return cur + (target - cur) * (1 - Math.exp(-rate * dt));
}

// ---- cold breath fog (proto-human embodiment) -------------------------------
const BREATH_MIN_S = 3, BREATH_MAX_S = 5; // idle puff spacing
const BREATH_LIFE = 1.3; // s a puff drifts before fading out
const BREATH_COUNT = 14; // sprite pool size

/** Soft round alpha sprite for breath puffs (one shared canvas texture). */
function puffTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,0.9)');
  grad.addColorStop(0.5, 'rgba(235,240,245,0.4)');
  grad.addColorStop(1, 'rgba(235,240,245,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Puff { sprite: THREE.Sprite; life: number; vel: THREE.Vector3 }

/**
 * Camera-anchored cold-breath puffs: a soft sprite every few seconds, denser
 * when winded, plus a manual exhale() on sprint/hard-breath. Spawns just below
 * and ahead of the eye, drifts forward+up, fades over BREATH_LIFE.
 */
export class BreathFog {
  private pool: Puff[] = [];
  private live: Puff[] = [];
  private timer = BREATH_MIN_S;

  constructor(private camera: THREE.Camera, scene: THREE.Scene) {
    const tex = puffTexture();
    for (let i = 0; i < BREATH_COUNT; i++) {
      const mat = new THREE.SpriteMaterial({
        map: tex, transparent: true, opacity: 0, depthWrite: false, depthTest: false,
        blending: THREE.NormalBlending, fog: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 19;
      scene.add(sprite);
      this.pool.push({ sprite, life: 0, vel: new THREE.Vector3() });
    }
  }

  /** Manual exhale (sprint stride, jump grunt). Denser = bigger, more visible. */
  exhale(strength = 1): void { this.spawn(strength); }

  /** Call every frame. winded 0..1 raises auto-puff frequency + opacity. */
  update(dt: number, winded = 0): void {
    this.timer -= dt * (1 + winded * 2);
    if (this.timer <= 0) {
      this.timer = BREATH_MIN_S + Math.random() * (BREATH_MAX_S - BREATH_MIN_S);
      this.spawn(0.6 + winded * 0.6);
    }
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i];
      p.life -= dt;
      const k = p.life / BREATH_LIFE;
      if (k <= 0) { p.sprite.visible = false; this.live.splice(i, 1); this.pool.push(p); continue; }
      p.sprite.position.addScaledVector(p.vel, dt);
      const scale = (1 - k) * 0.5 + 0.1; // grows as it dissipates
      p.sprite.scale.setScalar(scale);
      (p.sprite.material as THREE.SpriteMaterial).opacity = Math.sin(k * Math.PI) * 0.55;
    }
  }

  private spawn(strength: number): void {
    const p = this.pool.pop();
    if (!p) return;
    this.camera.getWorldDirection(_fwd);
    this.camera.getWorldPosition(_pos);
    p.sprite.position.copy(_pos).addScaledVector(_fwd, 0.35);
    p.sprite.position.y -= 0.12; // out the mouth, below the eye
    p.vel.copy(_fwd).multiplyScalar(0.5 * strength);
    p.vel.y += 0.25; // warm air rises
    p.life = BREATH_LIFE;
    p.sprite.scale.setScalar(0.1);
    p.sprite.visible = true;
    this.live.push(p);
  }
}

const _fwd = new THREE.Vector3();
const _pos = new THREE.Vector3();
