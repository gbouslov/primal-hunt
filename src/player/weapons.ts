import * as THREE from 'three';
import type { Terrain } from '../world/terrain';
import type { RigState } from './fp-rig';
import type { FeelManager } from '../core/feel';
import { MeleeController, type MeleeHit, type MeleeIntersectFn } from './melee';
import { ProjectileField } from './projectiles';
import {
  DEFS, SLOTS, WEAPON_HUD,
  type IntersectFn, type MeleeDef, type WeaponCallbacks, type WeaponKind, type WeaponOptions,
} from './weapon-meshes';

export type {
  AnyProjectileKind, EvoProjectileKind, IntersectFn, MeleeDef, ProjectileKind,
  WeaponCallbacks, WeaponHit, WeaponKind, WeaponOptions,
} from './weapon-meshes';
export { EVOLUTION_TIERS } from './weapon-meshes';
export type { MeleeHit, MeleeIntersectFn } from './melee';

/** What the HUD needs to render a truthful weapon/ammo read for ANY weapon. */
export interface WeaponHudState {
  name: string; // SPEAR / ATLATL / CLUB …
  ammoLabel: string; // pip-row header (SPEARS / DARTS / STONES)
  carried: number; // current ammo (Infinity for sling/rock/club)
  max: number; // pool cap (Infinity for unlimited)
  infinite: boolean; // unlimited → ∞, no pips
  melee: boolean; // pure melee — no ammo/pips, swing glyph
  sticks: boolean; // thrown projectile is retrievable
}
/** Reticle states the HUD reacts to. 'aim' tightens; 'empty' warns; 'idle' = faint dot. */
export type ReticleState = 'idle' | 'aim' | 'draw' | 'empty';
/**
 * HUD sink — the WeaponSystem PUSHES truthful weapon/ammo/reticle state here on every
 * change (switch/throw/pickup/aim). main.ts wires it with `weapons.bindHud(hud)`; if
 * left null nothing breaks (legacy session-pip path still drives the spear count).
 */
export interface WeaponHudSink {
  setWeapon(s: WeaponHudState): void; // switch / pickup / throw → name + ammo
  setReticle(state: ReticleState, drawPhase: number): void; // per-frame aim read
  flashWeapon(name: string): void; // weapon-switch name flash
}

/** The HUD registers itself here so a freshly-built WeaponSystem auto-binds with no
 *  main.ts wiring. An explicit `weapons.bindHud(sink)` always overrides this. */
let activeHudSink: WeaponHudSink | null = null;
export function registerWeaponHud(sink: WeaponHudSink | null): void { activeHudSink = sink; }

// ---- tunables (weapon stats live in DEFS, weapon-meshes.ts) ----
const GRAVITY = 16; // m/s^2 default — DEFS[w].gravity overrides (arrow flies flatter at 10)
const SPAWN_FWD = 0.4; // m ahead of the camera
const RELEASE_S = 0.18; // forward-snap duration (mirrors the rig)
const RECOVER_S = 0.255; // -15% from 0.3 — snappier throw recovery (de-clunk)
const LUNGE_SPEED = 2.2; // m/s velocity added toward a lunge target
const LUNGE_S = 0.12; // s the lunge velocity is applied for
const SWITCH_S = 0.4; // lower/raise animation; weapon swaps at the midpoint
const SPIN_BASE = 4; // sling whirl rad/s at spin start
const SPIN_MAX = 18; // sling whirl rad/s at full speed
const SPIN_RAMP_S = 0.8; // matches the sling windup
const MAX_HOLD_S = 1.2; // windup/draw auto-releases at full power past this (no infinite hold)
const AIM_FOV_PINCH = 6; // deg the FOV narrows while aiming (zoom-in tension)
/** Unaimed LMB tap with any throwable = quick short-range bash (LMB always does something). */
const BASH: MeleeDef = { range: 1.5, arcRad: 0.8, swingS: 0.3, pose: 'swing' };

const [v1, v2, v3, vAxis] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

/** Mode wiring (evolution gun-game) reshapes the arsenal without touching hunt defaults. */
export interface WeaponConfig {
  allowed?: WeaponKind[]; // Digit1..Digit9/Digit0 slot list
  current?: WeaponKind; // instant equip, no lower/raise (evolve moment swaps live)
  ammoOverrides?: Partial<Record<WeaponKind, number>>; // e.g. { woodenSpear: Infinity }
  accuracyErrorRad?: number; // error cone half-angle applied on launch (early rungs ±5°)
  throwSpeedMul?: number; // launch speed multiplier (early rungs 0.85 — weaker shoulders)
}

const perWeapon = <T,>(f: (w: WeaponKind) => T): Record<WeaponKind, T> =>
  Object.fromEntries((Object.keys(DEFS) as WeaponKind[]).map((w) => [w, f(w)])) as Record<WeaponKind, T>;

/**
 * Full arsenal state machine. Aim (RMB/KeyF) + hold LMB + release = throw; LMB alone
 * always acts: melee weapons swing, throwables bash, dry weapons punch, the bow draws.
 * Ballistics live in ProjectileField, strikes in MeleeController.
 */
export class WeaponSystem {
  private weaponK: WeaponKind = 'spear';
  private pendingW: WeaponKind | null = null;
  private switchT = 0;
  private slots: WeaponKind[] = SLOTS.slice();
  private ammoMap = perWeapon((w) => DEFS[w].maxCarry);
  private cooldowns = perWeapon(() => 0);
  private heldT = 0; // seconds LMB has been held while aiming (windup / bow-draw gate)
  private aimT = 0; // seconds spent aiming (FOV-pinch ramp)
  private spin = 0; // sling whirl phase, radians — exposed for audio whoosh cadence
  private errRad = 0; // accuracy error cone (species feel — configure())
  private speedMul = 1; // launch speed multiplier (species feel — configure())
  private throwPowerMul = 1; // temporary launch boost (WELL-FED feast buff)
  private rmb = false;
  private lmb = false;
  private wantThrow = false;
  private phase: 'idle' | 'release' | 'recover' = 'idle';
  private phaseT = 0;
  private intersectFn: IntersectFn | null = null;
  private meleeFn: MeleeIntersectFn | null = null;
  private hud: WeaponHudSink | null = null;
  private lastReticle: ReticleState | null = null;
  private wheelAccum = 0; // mousewheel notches accumulate; flips a slot at ±1
  private melee = new MeleeController();
  private field: ProjectileField;
  private feel: FeelManager | null = null;
  /** Wiring applies a lunge glide toward dir. Speed/dur are the WeaponSystem's
   *  tunables (LUNGE_SPEED/LUNGE_S) — wiring just calls player.lunge(dir, s, d). */
  onLunge: ((dir: THREE.Vector3, speed: number, dur: number) => void) | null = null;
  private bufferedMd: MeleeDef | null = null; // queued swing def for the buffer re-fire
  private bufferedAs: WeaponKind | undefined;
  private onDown: (e: MouseEvent) => void;
  private onUp: (e: MouseEvent) => void;
  private onWheel: (e: WheelEvent) => void;
  private onStrike = (w: WeaponKind, hit: MeleeHit | null): void => {
    if (hit) {
      this.cb.onMeleeHit?.(hit.targetId, hit.point, w);
      this.feel?.hit('body', true); // melee connect = hitstop + crosshair flare
    }
  };

  constructor(
    private camera: THREE.Camera,
    terrain: Terrain,
    scene: THREE.Scene,
    private canvas: HTMLElement,
    private cb: WeaponCallbacks = {},
    private opts: WeaponOptions = {},
  ) {
    this.field = new ProjectileField(terrain, scene, cb, {
      intersect: () => this.intersectFn, ammoOf: (w) => this.ammoMap[w],
      capOf: (w) => DEFS[w].maxCarry, addAmmo: (w) => ++this.ammoMap[w],
    });
    this.onDown = (e) => {
      if (this.opts.isActive && !this.opts.isActive()) return;
      if (e.button === 2) this.rmb = true;
      if (e.button === 0) this.lmbPress();
    };
    this.onUp = (e) => {
      if (e.button === 2) this.rmb = false;
      if (e.button === 0) {
        if (this.lmb) {
          const def = DEFS[this.weaponK];
          if (this.canThrow && this.heldT >= def.windupS) this.wantThrow = true;
          else if (def.jab && this.aiming) this.tryMelee(def.jab); // short aimed tap = jab
        }
        this.lmb = false;
      }
    };
    // Mousewheel cycles the slot list (<0.3s, obvious via the switch flash).
    this.onWheel = (e) => {
      if (this.opts.isActive && !this.opts.isActive()) return;
      if (this.switchT > 0) return; // mid-switch — ignore until the swap settles
      this.wheelAccum += e.deltaY;
      const NOTCH = 40; // px per wheel detent (browser-typical)
      while (Math.abs(this.wheelAccum) >= NOTCH) {
        const dir = this.wheelAccum > 0 ? 1 : -1;
        this.wheelAccum -= dir * NOTCH;
        this.cycleSlot(dir);
      }
    };
    canvas.addEventListener('mousedown', this.onDown);
    window.addEventListener('mouseup', this.onUp); // releases can land off-canvas
    canvas.addEventListener('wheel', this.onWheel, { passive: true });
    canvas.addEventListener('contextmenu', stopCtx);
    if (activeHudSink) this.bindHud(activeHudSink); // auto-bind the live HUD (no main.ts wiring needed)
  }

  /** Step the equipped slot by +/-1 with wrap, kicking off the lower/raise switch. */
  private cycleSlot(dir: number): void {
    if (this.phase !== 'idle' || this.melee.active) return;
    const cur = this.slots.indexOf(this.weaponK);
    const i = ((cur < 0 ? 0 : cur) + dir + this.slots.length) % this.slots.length;
    const next = this.slots[i];
    if (next === this.weaponK) return;
    this.switchT = SWITCH_S;
    this.pendingW = next;
    this.heldT = this.spin = 0;
  }

  /** LMB down — every weapon responds in every state (playtest directive). */
  private lmbPress(): void {
    const def = DEFS[this.weaponK];
    if (def.melee) return this.tryMelee(def.melee); // club/fists swing, aim or not
    const ammo = this.ammoMap[this.weaponK] > 0;
    if (ammo && (this.aiming || def.draw)) { this.lmb = true; return; } // windup / bow draw
    if (ammo) return this.tryMelee(def.jab ?? BASH); // unaimed tap = quick bash
    this.tryMelee(DEFS.bareHands.melee!, 'bareHands'); // dry weapon = punch (hunt fallback too)
  }

  private get aiming(): boolean { return this.rmb || (this.opts.isAimKeyDown?.() ?? false); }

  private get canThrow(): boolean {
    const def = DEFS[this.weaponK];
    return def.projectile !== null && (this.aiming || !!def.draw) // bow: LMB-hold IS the aim
      && this.phase === 'idle' && this.switchT <= 0 && !this.melee.active
      && this.cooldowns[this.weaponK] <= 0 && this.ammoMap[this.weaponK] > 0;
  }

  /** Drives FPRig.update — single source of truth for viewmodel pose. */
  get rigState(): RigState {
    if (this.switchT > 0) return 'switch';
    if (this.melee.active) return this.melee.pose!; // 'swing' | 'jab'
    if (this.phase === 'release') return 'release';
    if (this.phase === 'recover') return 'recover';
    if (this.weaponK === 'sling' && this.cooldowns.sling > 0) return 'reload';
    if (this.ammoMap[this.weaponK] === 0) return 'empty';
    if (this.lmb && this.canThrow) return 'windup';
    if (this.aiming) return 'aim';
    return 'carry';
  }

  get currentWeapon(): WeaponKind { return this.weaponK; }

  /** Current weapon's ammo (Infinity for sling/rock/club/...). */
  get carried(): number { return this.ammoMap[this.weaponK]; }

  /** Sling whirl phase in radians (audio whoosh per 2π) — OR bow drawPhase 0..1 while
   *  drawing, so the existing fpRig.update(..., spinPhase) call animates the nock too. */
  get spinPhase(): number { return DEFS[this.weaponK].draw ? this.drawPhase : this.spin; }

  /** Bow draw 0..1 (heldT / maxS while drawing; 0 otherwise). Feed HUD + rig. */
  get drawPhase(): number {
    const d = DEFS[this.weaponK].draw;
    return d && this.lmb && this.canThrow ? Math.min(this.heldT / d.maxS, 1) : 0;
  }

  /** 0..1 progress of the active melee swing (FX/audio curve input). */
  get meleePhase(): number { return this.melee.phase; }

  get stuckCount(): number { return this.field.stuckCount; }

  ammo(weapon: WeaponKind): number { return this.ammoMap[weapon]; }

  /** Herd registers its segment-vs-targets test here (may be set after construction). UNCHANGED. */
  setIntersect(fn: IntersectFn | null): void { this.intersectFn = fn; }

  /** PvP/bot owner registers the melee arc test (club swings, spear jabs, fists, bashes). */
  setMeleeIntersect(fn: MeleeIntersectFn | null): void { this.meleeFn = fn; }

  /** Wire the HUD so it shows a truthful weapon name + ammo for EVERY weapon. */
  bindHud(sink: WeaponHudSink | null): void {
    this.hud = sink;
    this.pushWeapon(); // initial paint
  }

  /** Snapshot for the HUD: equipped weapon's name, ammo, pool cap + semantics. */
  get weaponHudState(): WeaponHudState {
    const info = WEAPON_HUD[this.weaponK];
    return {
      name: info.name, ammoLabel: info.ammoLabel,
      carried: this.ammoMap[this.weaponK], max: DEFS[this.weaponK].maxCarry,
      infinite: info.infinite, melee: info.melee, sticks: info.sticks,
    };
  }

  /** Push the current weapon/ammo to the HUD (call after any ammo/equip change). */
  private pushWeapon(flash = false): void {
    if (!this.hud) return;
    this.hud.setWeapon(this.weaponHudState);
    if (flash) this.hud.flashWeapon(WEAPON_HUD[this.weaponK].name);
  }

  /** Wire the global FeelManager for hitstop + recoil kick on connect/release. */
  setFeel(feel: FeelManager | null): void { this.feel = feel; }

  setThrowPowerMul(v: number): void {
    this.throwPowerMul = THREE.MathUtils.clamp(v, 0.1, 3);
  }

  /** Evolution-mode arsenal reshape: slots, instant equip, ammo, accuracy/speed feel. */
  configure(cfg: WeaponConfig): void {
    if (cfg.allowed?.length) this.slots = cfg.allowed.slice();
    for (const [w, n] of Object.entries(cfg.ammoOverrides ?? {})) this.ammoMap[w as WeaponKind] = n!;
    if (cfg.accuracyErrorRad !== undefined) this.errRad = cfg.accuracyErrorRad;
    if (cfg.throwSpeedMul !== undefined) this.speedMul = cfg.throwSpeedMul;
    if (!cfg.current || cfg.current === this.weaponK) return;
    this.weaponK = cfg.current;
    this.pendingW = null;
    this.switchT = this.heldT = this.spin = 0;
    this.melee.cancel();
    this.cb.onSwitch?.(this.weaponK);
    this.pushWeapon(true); // evolution rung swap → HUD name + ammo + flash
  }

  /** External ammo grant (e.g. spear/dart recovered from a carcass). True if accepted. */
  grantAmmo(kind: 'spear' | 'dart' | 'woodenSpear' | 'heavySpear' | 'arrow'): boolean {
    const w: WeaponKind = kind === 'dart' ? 'atlatl' : kind === 'arrow' ? 'bow' : kind;
    if (this.ammoMap[w] >= DEFS[w].maxCarry) return false;
    this.ammoMap[w]++;
    this.cb.onPickup?.(kind, this.ammoMap[w]);
    return true;
  }

  /** Legacy alias kept so the SpearSystem migration is a rename. */
  grantSpear(): boolean { return this.grantAmmo('spear'); }

  /** Test/debug hook: launches the currently equipped projectile through the real
   *  projectile field without depending on browser pointer-lock event routing. */
  devThrowForTest(): boolean {
    const def = DEFS[this.weaponK];
    if (!def.projectile || this.ammoMap[this.weaponK] <= 0) return false;
    if (this.switchT > 0 || this.phase !== 'idle' || this.melee.active || this.cooldowns[this.weaponK] > 0) return false;
    this.throwProjectile();
    return true;
  }

  update(dt: number): void {
    this.updateSwitch(dt);
    // Aim-time ramps the FOV pinch; collapses fast when not aiming.
    const aimingNow = this.aiming || (DEFS[this.weaponK].draw && this.lmb);
    this.aimT = aimingNow ? Math.min(this.aimT + dt, 0.12) : Math.max(0, this.aimT - dt * 3);
    for (const w of Object.keys(this.cooldowns) as WeaponKind[]) this.cooldowns[w] = Math.max(0, this.cooldowns[w] - dt);
    this.updateWindup(dt);
    if (this.wantThrow) { this.wantThrow = false; this.throwProjectile(); }
    this.melee.update(dt, this.camera, this.meleeFn, this.onStrike, (req) => {
      this.onLunge?.(req.dir, LUNGE_SPEED, LUNGE_S); // wiring: player.lunge(...)
      this.feel?.swingRoll(-1); // follow-through roll
    });
    // Buffered re-fire: a click during the recovery tail queues the next swing.
    if (!this.melee.active && this.melee.takeBuffered() && this.bufferedMd) {
      this.cooldowns[this.weaponK] = 0; // clear so the queued swing starts now
      this.tryMelee(this.bufferedMd, this.bufferedAs);
    }
    if (this.phase !== 'idle') {
      this.phaseT -= dt;
      if (this.phaseT <= 0) {
        const recover = this.phase === 'release' && this.ammoMap[this.weaponK] > 0;
        this.phase = recover ? 'recover' : 'idle';
        this.phaseT = recover ? RECOVER_S : 0;
      }
    }
    this.field.update(dt);
    const ammoBefore = this.ammoMap[this.weaponK];
    this.field.checkPickup(this.camera.getWorldPosition(v2));
    if (this.ammoMap[this.weaponK] !== ammoBefore) this.pushWeapon(); // walk-over pickup → HUD
    this.syncReticle();
  }

  /** Per-frame reticle read for the HUD: idle dot / tight aim / draw / empty warn. */
  private syncReticle(): void {
    if (!this.hud) return;
    const empty = !DEFS[this.weaponK].melee && this.ammoMap[this.weaponK] <= 0;
    const drawing = !!DEFS[this.weaponK].draw && this.lmb && this.canThrow;
    const state: ReticleState = empty && this.aiming ? 'empty'
      : drawing ? 'draw'
      : this.aiming || (DEFS[this.weaponK].draw && this.lmb) ? 'aim'
      : 'idle';
    if (state !== this.lastReticle) { this.lastReticle = state; }
    this.hud.setReticle(state, this.drawPhase);
  }

  /** Starts a strike if idle + off cooldown. `as` = report/animate as another weapon (punch). */
  private tryMelee(md: MeleeDef, as?: WeaponKind): void {
    const def = DEFS[this.weaponK];
    // Mid-swing click: route to the controller so it can buffer the next swing
    // (input buffering — the de-clunk that makes melee feel responsive).
    if (this.melee.active) { this.bufferedMd = md; this.bufferedAs = as; this.melee.start(as ?? this.weaponK, md); return; }
    if (this.switchT > 0 || this.phase !== 'idle' || this.cooldowns[this.weaponK] > 0) return;
    if (md === def.jab && this.ammoMap[this.weaponK] <= 0) return; // last spear thrown = nothing to jab with
    if (!this.melee.start(as ?? this.weaponK, md)) return;
    this.bufferedMd = md; this.bufferedAs = as; // remember for a buffered re-fire
    this.cooldowns[this.weaponK] = Math.max(def.cooldownS, 0.15);
    this.heldT = 0;
    this.cb.onMeleeSwing?.(as ?? this.weaponK);
  }

  private updateSwitch(dt: number): void {
    if (this.switchT <= 0 && this.phase === 'idle' && !this.melee.active && this.opts.isKeyDown) {
      for (let i = 0; i < this.slots.length; i++) {
        const code = i === 9 ? 'Digit0' : `Digit${i + 1}`;
        if (this.slots[i] !== this.weaponK && this.opts.isKeyDown(code)) {
          this.switchT = SWITCH_S;
          this.pendingW = this.slots[i];
          this.heldT = this.spin = 0;
          break;
        }
      }
    }
    if (this.switchT > 0) {
      this.switchT -= dt;
      if (this.pendingW && this.switchT <= SWITCH_S / 2) {
        this.weaponK = this.pendingW; // swap at the bottom of the lower/raise arc
        this.pendingW = null;
        this.cb.onSwitch?.(this.weaponK);
        this.pushWeapon(true); // HUD: new name + ammo + switch flash
      }
    }
  }

  private updateWindup(dt: number): void {
    if (this.lmb && this.canThrow) {
      this.heldT += dt;
      if (this.weaponK === 'sling') {
        const rate = SPIN_BASE + (SPIN_MAX - SPIN_BASE) * Math.min(this.heldT / SPIN_RAMP_S, 1);
        this.spin += rate * dt;
      }
      // Auto-release at full power so a held mouse never stalls (de-clunk).
      if (this.heldT >= MAX_HOLD_S && this.heldT >= DEFS[this.weaponK].windupS) {
        this.lmb = false;
        this.wantThrow = true;
      }
    } else if (!this.wantThrow) {
      this.heldT = this.spin = 0;
    }
  }

  /** Aim/draw FOV pinch in degrees (0..-AIM_FOV_PINCH over 0.12s) — wiring adds
   *  this to targetFovBias for the zoom-in tension. */
  get aimFovPinch(): number {
    return -AIM_FOV_PINCH * (this.aimT / 0.12);
  }

  private throwProjectile(): void {
    const def = DEFS[this.weaponK];
    if (!def.projectile) return;
    let speed = def.speed;
    let power = 1; // forwarded to onHitAny — bow damage scales with draw
    if (def.draw) {
      power = THREE.MathUtils.clamp((this.heldT - def.draw.minS) / (def.draw.maxS - def.draw.minS), 0, 1);
      speed = def.draw.minSpeed + (def.draw.maxSpeed - def.draw.minSpeed) * power;
    }
    speed *= this.speedMul * this.throwPowerMul;
    if (this.ammoMap[this.weaponK] !== Infinity) this.ammoMap[this.weaponK]--;
    this.cooldowns[this.weaponK] = def.cooldownS;
    this.heldT = this.spin = 0;
    const dir = this.camera.getWorldDirection(v1);
    if (def.lobUp > 0) dir.setY(dir.y + def.lobUp).normalize();
    if (this.errRad > 0) jitter(dir, this.errRad); // species feel: early rungs miss
    const pos = this.camera.getWorldPosition(v2).addScaledVector(dir, SPAWN_FWD);
    const curve = def.curveAccel // throwing stick: drifts left in flight
      ? { axis: vAxis.set(0, 1, 0).cross(dir).normalize(), accel: def.curveAccel }
      : undefined;
    this.field.launch(def.projectile, pos, v3.copy(dir).multiplyScalar(speed), {
      gravity: def.gravity ?? GRAVITY, curve, spinRad: def.spinRad, power,
    });
    this.phase = 'release';
    this.phaseT = RELEASE_S;
    // Release punch: bows kick harder at full draw; throws a flat kick.
    this.feel?.recoilKick(def.draw ? 0.6 + 0.7 * power : 1);
    this.cb.onThrow?.(def.projectile, this.ammoMap[this.weaponK]);
    this.pushWeapon(); // HUD ammo drop (pips tell the truth for every weapon)
  }

  dispose(): void {
    this.canvas.removeEventListener('mousedown', this.onDown);
    window.removeEventListener('mouseup', this.onUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('contextmenu', stopCtx);
    this.field.dispose();
  }
}

/** Random deflection within a cone of half-angle maxRad around dir (in place). */
function jitter(dir: THREE.Vector3, maxRad: number): void {
  const axis = v2.set(0, 1, 0).cross(dir);
  if (axis.lengthSq() < 1e-6) axis.set(1, 0, 0);
  axis.normalize().applyAxisAngle(dir, Math.random() * Math.PI * 2);
  dir.applyAxisAngle(axis, maxRad * Math.sqrt(Math.random()));
}

function stopCtx(e: Event): void { e.preventDefault(); }
