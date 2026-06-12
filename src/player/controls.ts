import * as THREE from 'three';
import { Input } from '../core/input';
import {
  blendNums, DEFAULT_PROFILE, profileNums, type ProfileNums, type SpeciesProfile,
} from './species-profile';
import { Terrain, WORLD_SIZE } from '../world/terrain';

// ---- movement tunables ------------------------------------------------------
const EYE_STAND = 1.7;
const EYE_CROUCH = 1.05;
const CROUCH_LERP = 8; // eye-height ease rate (1/s)
const FULL_CROUCH_EYE = EYE_CROUCH + 0.1; // below this = "fully crouched", no jump
const WALK = 5.2; // m/s
const SPRINT = 8.6;
const CROUCH_SPEED = 2.2;
const ACCEL = 55; // ~0.25s to max speed (was 38) — snappier start, caps unchanged
const AIR_CONTROL = 0.3; // accel fraction while airborne (no air friction)
const FRICTION = 13.2; // grounded only — +20% for a crisper stop (was 11)
const GRAVITY = 24;
const JUMP = 7.6;
const COYOTE_TIME = 0.12; // s of jump grace after leaving the ground
const JUMP_BUFFER = 0.15; // s a jump press is remembered before landing
const GROUND_SNAP = 0.6; // m we stay glued to ground walking downhill
const DIP_FALL_SPEED = 6; // landing dip triggers above this fall speed (m/s)
const DIP_AMOUNT = 0.06; // m
const DIP_TIME = 0.18; // s
const HARD_LANDING = 12; // m/s -> onHardLanding fires
const SEVERE_LANDING = 19; // m/s -> severe flag
const STAMINA_MAX = 100;
const SPRINT_DRAIN = 6.5; // stamina/s — ~15s full sprint (was 12 = ~8s; user playtest: chases unwinnable)
const JUMP_COST = 8;
const REGEN_REST = 24; // stamina/s when idle, after REST_DELAY
const REGEN_WALK = 13; // stamina/s while walking
const REST_DELAY = 1; // s
const SPRINT_MIN = 10; // stamina required to *start* sprinting
const EXHAUST_RECOVER = 14; // stamina to leave exhausted — shorter lockout
const LOW_STAMINA = 25; // 'low' state + breathing-sway threshold
const UPHILL_PENALTY = 0.55; // speed *= 1 - penalty*grade
const DOWNHILL_BOOST = 0.18; // speed *= 1 + boost*grade
const UNWALKABLE = 0.85; // terrain.slope() above this -> forced slide
const SLIDE_SPEED = 6; // m/s downhill while sliding
const SLIDE_INPUT_DAMP = 0.15; // input accel multiplier while sliding
const SLIDE_STEER = 6; // 1/s pull toward downhill slide velocity
const STEP_AHEAD = 0.35; // m ground lookahead in move dir (kills grid stair-step)
const STEP_SMOOTH = 14; // 1/s ground-height ease rate
const BOB_WALK = 0.05;
const BOB_SPRINT = 0.075;
const BREATH_SWAY = 0.018; // m camera sway at zero stamina
const BOUND = WORLD_SIZE / 2 - 12;
const LOOK_SENS = 0.0022; // rad per mouse-pixel (legacy base; ×sensMul at runtime)
const LANDING_FOV_THUMP = 4; // deg FOV punch on a hard landing (eases via targetFovBias)
const THUMP_DECAY = 6; // 1/s — fov-thump ease-back rate
// ---- species feel (EVOLUTION-MODE.md canon) ---------------------------------
const PROFILE_BLEND_S = 0.8; // s — evolve growth: eye/speed/stoop ease time
const LOPE_BOB_FREQ = 0.4; // +40% bob frequency at full lope
const LOPE_SWAY = 0.04; // m lateral camera sway at full lope

export type StaminaState = 'ok' | 'low' | 'exhausted';

/** Quake-lineage FP controller: crouch, coyote jump, stamina, slopes, fall impacts. */
export class PlayerControls {
  position = new THREE.Vector3(0, 0, 8);
  /** True while crouch is intended (KeyC toggle or ControlLeft hold); eye may still be easing. */
  isCrouched = false;
  /** 0..100 — read for the HUD bar. */
  stamina = STAMINA_MAX;
  /** Fires on ok/low/exhausted transitions — wire HUD + breathing audio here. */
  onStaminaState?: (state: StaminaState) => void;
  /** Fires on landings above 12 m/s; severe above 19 m/s. Damage table is main.ts's business. */
  onHardLanding?: (impactSpeed: number, severe: boolean) => void;
  /** Fires the frame a jump launches — wire species grunts here. */
  onJump?: () => void;
  /** Settings: mouse look multiplier (1 = legacy). Read live each frame. */
  sensMul = 1;
  /** Settings: invert vertical look. */
  invertY = false;
  /**
   * Look smoothing factor 0..1 (0 = instant/raw = hunt feel). Higher = heavier
   * camera inertia for early-evolution rungs. Set per rung from evo-wiring, or
   * left 0 in hunt mode. Auto-scales with lope when LOOK_INERTIA_AUTO is unset.
   */
  lookInertia = 0;

  private velocity = new THREE.Vector3();
  private speedMul = 1;
  private staminaRegenMul = 1;
  private smDX = 0; // smoothed mouse delta (look inertia)
  private smDY = 0;
  private fovThump = 0; // transient FOV punch from a hard landing (deg)
  private prof: ProfileNums = profileNums(DEFAULT_PROFILE);
  private profFrom: ProfileNums = profileNums(DEFAULT_PROFILE);
  private profTo: ProfileNums = profileNums(DEFAULT_PROFILE);
  private profBlendT = 1; // 0..1 blend progress; 1 = settled
  private yaw = Math.PI;
  private pitch = 0;
  private grounded = true;
  private sprinting = false;
  private sliding = false;
  private exhausted = false;
  private staminaState: StaminaState = 'ok';
  private eyeHeight = EYE_STAND;
  private crouchToggled = false;
  private prevKeyC = false;
  private prevSpace = false;
  private coyoteT = 0;
  private jumpBufferT = 0;
  private restT = REST_DELAY;
  private dipT = -1; // <0 = no dip active
  private bobPhase = 0;
  private breathPhase = 0;
  private smoothGround: number;

  constructor(
    private camera: THREE.PerspectiveCamera,
    private input: Input,
    private terrain: Terrain,
  ) {
    this.smoothGround = terrain.height(this.position.x, this.position.z);
    this.position.y = this.smoothGround + EYE_STAND;
  }

  private lungeVel = new THREE.Vector3();
  private lungeT = 0;

  /** Melee lunge assist: glide toward dir at `speed` m/s for `dur` seconds.
   *  Horizontal only — keeps the player grounded through the swing. */
  lunge(dir: THREE.Vector3, speed: number, dur: number): void {
    this.lungeVel.set(dir.x, 0, dir.z);
    const len = Math.hypot(this.lungeVel.x, this.lungeVel.z) || 1;
    this.lungeVel.multiplyScalar(speed / len);
    this.lungeT = dur;
  }

  get viewYaw(): number {
    return this.yaw;
  }

  /** One-shot spawn orientation (e.g. face the herd). Not for per-frame steering. */
  setFacing(yaw: number, pitch = 0): void {
    this.yaw = yaw;
    this.pitch = pitch;
  }

  get viewPitch(): number {
    return this.pitch;
  }

  /** Horizontal speed in m/s — drives anim state over the wire. */
  get groundSpeed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  /** Sprint kick (0/+6) + species FOV bias + transient landing thump — add to
   *  base FOV in main.ts (owned there, lerp it). */
  get targetFovBias(): number {
    return (this.sprinting && this.groundSpeed > 4 ? 6 : 0) + this.prof.fov + this.fovThump;
  }

  /**
   * Species feel (EVOLUTION-MODE.md canon): eases eye height, speed caps, jump,
   * bob style, stoop tilt and FOV bias toward the new profile over 0.8s — the
   * smooth ease IS the visible evolve growth. Hunt mode never calls this, so
   * the identity default keeps legacy behavior exactly.
   */
  applySpeciesProfile(p: SpeciesProfile): void {
    this.profFrom = { ...this.prof };
    this.profTo = profileNums(p);
    this.profBlendT = 0;
  }

  setSpeedMul(v: number): void {
    this.speedMul = THREE.MathUtils.clamp(v, 0.1, 3);
  }

  setStaminaRegenMul(v: number): void {
    this.staminaRegenMul = THREE.MathUtils.clamp(v, 0.1, 3);
  }

  private blendProfile(dt: number): void {
    if (this.profBlendT >= 1) return;
    this.profBlendT = Math.min(1, this.profBlendT + dt / PROFILE_BLEND_S);
    blendNums(this.profFrom, this.profTo, this.profBlendT, this.prof);
  }

  update(dt: number): void {
    this.blendProfile(dt);
    const [rawDX, rawDY] = this.input.consumeMouse();
    // Look inertia: early rungs (lope) feel heavier; hunt mode (inertia 0) is raw.
    const inertia = Math.max(this.lookInertia, this.prof.lope * 0.55);
    if (inertia > 0 && dt > 0) {
      const k = 1 - Math.exp(-(1 / (inertia * 0.12 + 0.0001)) * dt);
      this.smDX += (rawDX - this.smDX) * k;
      this.smDY += (rawDY - this.smDY) * k;
    } else { this.smDX = rawDX; this.smDY = rawDY; }
    const sens = LOOK_SENS * this.sensMul;
    this.yaw -= this.smDX * sens;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch - this.smDY * sens * (this.invertY ? -1 : 1), -1.45, 1.45);

    this.updateCrouch(dt);

    // wish direction in yaw space
    const f = (this.input.down('KeyW') ? 1 : 0) - (this.input.down('KeyS') ? 1 : 0);
    const s = (this.input.down('KeyD') ? 1 : 0) - (this.input.down('KeyA') ? 1 : 0);
    const hasInput = !!(f || s);
    const sinY = Math.sin(this.yaw), cosY = Math.cos(this.yaw);
    const wishLen = Math.hypot(f, s) || 1;
    const wishX = (-sinY * f + cosY * s) / wishLen;
    const wishZ = (-cosY * f - sinY * s) / wishLen;

    this.updateSprint(hasInput);
    this.accelerate(wishX, wishZ, hasInput, dt);
    this.updateJump(dt);

    this.velocity.y -= GRAVITY * dt;
    this.position.addScaledVector(this.velocity, dt);
    if (this.lungeT > 0) { // melee lunge glide (additive, decays over its window)
      this.lungeT -= dt;
      this.position.addScaledVector(this.lungeVel, dt);
    }
    this.position.x = THREE.MathUtils.clamp(this.position.x, -BOUND, BOUND);
    this.position.z = THREE.MathUtils.clamp(this.position.z, -BOUND, BOUND);

    this.collideGround(dt);
    this.updateStamina(hasInput, dt);
    this.applyCamera(dt);
    if (this.fovThump !== 0) {
      this.fovThump += (0 - this.fovThump) * Math.min(1, THUMP_DECAY * dt);
      if (Math.abs(this.fovThump) < 0.05) this.fovThump = 0;
    }
  }

  private updateCrouch(dt: number): void {
    const key = this.input.down('KeyC');
    if (key && !this.prevKeyC) this.crouchToggled = !this.crouchToggled;
    this.prevKeyC = key;
    this.isCrouched = this.crouchToggled || this.input.down('ControlLeft');
    // stand-up always allowed; prof.eye eases over 0.8s = the visible evolve growth
    const target = (this.isCrouched ? EYE_CROUCH : EYE_STAND) * this.prof.eye;
    this.eyeHeight += (target - this.eyeHeight) * Math.min(1, CROUCH_LERP * dt);
  }

  private updateSprint(hasInput: boolean): void {
    const held = this.input.down('ShiftLeft') || this.input.down('ShiftRight');
    const want = held && hasInput && !this.isCrouched && !this.exhausted;
    const floor = this.sprinting ? 0 : SPRINT_MIN; // needs >10 to start, drains to 0 once going
    this.sprinting = want && this.stamina > floor;
  }

  private accelerate(wishX: number, wishZ: number, hasInput: boolean, dt: number): void {
    let cap = (this.isCrouched ? CROUCH_SPEED : this.sprinting ? SPRINT : WALK) * this.prof.speed * this.speedMul;
    if (this.grounded && hasInput) {
      const g = this.gradeAlong(wishX, wishZ);
      cap *= g > 0 ? 1 - UPHILL_PENALTY * Math.min(g, 1) : 1 + DOWNHILL_BOOST * Math.min(-g, 1);
    }
    const ctrl = this.grounded ? (this.sliding ? SLIDE_INPUT_DAMP : 1) : AIR_CONTROL;
    if (hasInput) {
      this.velocity.x += wishX * ACCEL * ctrl * dt;
      this.velocity.z += wishZ * ACCEL * ctrl * dt;
    }
    const sp = this.groundSpeed;
    const limit = this.sliding ? Math.max(cap, SLIDE_SPEED + 1) : cap;
    if (sp > limit) { // hard cap airborne too — no bunny-hop speed gain
      this.velocity.x *= limit / sp;
      this.velocity.z *= limit / sp;
    }
    if (!hasInput && this.grounded && !this.sliding) {
      const drop = Math.max(1 - FRICTION * dt, 0); // no friction airborne
      this.velocity.x *= drop;
      this.velocity.z *= drop;
    }
    if (this.sliding) this.steerSlide(dt);
  }

  /** Signed grade (rise/run) of the terrain along a unit horizontal direction. */
  private gradeAlong(dx: number, dz: number): number {
    const e = 0.6;
    const h0 = this.terrain.height(this.position.x, this.position.z);
    const h1 = this.terrain.height(this.position.x + dx * e, this.position.z + dz * e);
    return (h1 - h0) / e;
  }

  /** Unwalkable slope: pull velocity toward straight downhill at SLIDE_SPEED. */
  private steerSlide(dt: number): void {
    const e = 1.5, x = this.position.x, z = this.position.z;
    const gx = (this.terrain.height(x + e, z) - this.terrain.height(x - e, z)) / (2 * e);
    const gz = (this.terrain.height(x, z + e) - this.terrain.height(x, z - e)) / (2 * e);
    const len = Math.hypot(gx, gz) || 1;
    const k = Math.min(1, SLIDE_STEER * dt);
    this.velocity.x += ((-gx / len) * SLIDE_SPEED - this.velocity.x) * k;
    this.velocity.z += ((-gz / len) * SLIDE_SPEED - this.velocity.z) * k;
  }

  private updateJump(dt: number): void {
    const space = this.input.down('Space');
    if (space && !this.prevSpace) this.jumpBufferT = JUMP_BUFFER;
    this.prevSpace = space;
    this.jumpBufferT -= dt;
    this.coyoteT = this.grounded ? COYOTE_TIME : this.coyoteT - dt;
    const fullyCrouched = this.eyeHeight <= FULL_CROUCH_EYE * this.prof.eye;
    if (this.jumpBufferT > 0 && this.coyoteT > 0 && !fullyCrouched && !this.sliding) {
      this.velocity.y = JUMP * this.prof.jump;
      this.grounded = false;
      this.coyoteT = 0;
      this.jumpBufferT = 0;
      this.stamina = Math.max(0, this.stamina - JUMP_COST);
      this.restT = 0;
      this.onJump?.();
    }
  }

  private collideGround(dt: number): void {
    const x = this.position.x, z = this.position.z;
    const groundY = this.terrain.height(x, z);
    const feet = this.position.y - this.eyeHeight;
    const falling = this.velocity.y <= 0;

    if (falling && feet <= groundY) {
      if (!this.grounded) this.land(-this.velocity.y, groundY);
      this.grounded = true;
      this.velocity.y = 0;
    } else if (this.grounded && falling && feet <= groundY + GROUND_SNAP) {
      this.velocity.y = 0; // stay glued walking downhill — no airborne flicker
    } else if (feet > groundY) {
      this.grounded = false;
    }

    this.sliding = this.grounded && this.terrain.slope(x, z) > UNWALKABLE;
    if (this.grounded) this.followGround(groundY, dt);
  }

  /** Micro-step smoothing: ease toward ground sampled ahead to kill grid stair-step. */
  private followGround(groundY: number, dt: number): void {
    let target = groundY;
    const sp = this.groundSpeed;
    if (sp > 0.5) {
      const ax = this.position.x + (this.velocity.x / sp) * STEP_AHEAD;
      const az = this.position.z + (this.velocity.z / sp) * STEP_AHEAD;
      target = (groundY + this.terrain.height(ax, az)) * 0.5;
    }
    this.smoothGround += (target - this.smoothGround) * Math.min(1, STEP_SMOOTH * dt);
    this.smoothGround = THREE.MathUtils.clamp(this.smoothGround, groundY - 0.45, groundY + 0.45);
    this.position.y = this.smoothGround + this.eyeHeight;
  }

  private land(impactSpeed: number, groundY: number): void {
    this.smoothGround = groundY;
    if (impactSpeed > DIP_FALL_SPEED) this.dipT = 0;
    if (impactSpeed > HARD_LANDING) {
      // FOV punches in (negative bias) on a hard landing, then eases back out.
      this.fovThump = -LANDING_FOV_THUMP * (impactSpeed > SEVERE_LANDING ? 1.6 : 1);
      this.onHardLanding?.(impactSpeed, impactSpeed > SEVERE_LANDING);
    }
  }

  private updateStamina(hasInput: boolean, dt: number): void {
    const draining = this.sprinting && this.grounded && this.groundSpeed > 0.5;
    if (draining) {
      this.stamina -= SPRINT_DRAIN * dt;
      this.restT = 0;
    } else {
      this.restT += dt;
      if (hasInput && this.groundSpeed > 0.5) this.stamina += REGEN_WALK * this.staminaRegenMul * dt;
      else if (this.restT >= REST_DELAY) this.stamina += REGEN_REST * this.staminaRegenMul * dt;
    }
    this.stamina = THREE.MathUtils.clamp(this.stamina, 0, STAMINA_MAX);
    if (this.stamina <= 0) this.exhausted = true; // forced walk until recovered
    else if (this.stamina >= EXHAUST_RECOVER) this.exhausted = false;
    const state: StaminaState =
      this.exhausted ? 'exhausted' : this.stamina < LOW_STAMINA ? 'low' : 'ok';
    if (state !== this.staminaState) {
      this.staminaState = state;
      this.onStaminaState?.(state);
    }
  }

  private applyCamera(dt: number): void {
    const moving = this.grounded && this.groundSpeed > 0.5;
    const standF = THREE.MathUtils.clamp(
      (this.eyeHeight - EYE_CROUCH * this.prof.eye) /
      ((EYE_STAND - EYE_CROUCH) * this.prof.eye), 0, 1); // 0 = crouched, no bob
    const freq = (this.sprinting ? 11.5 : 8) * (1 + LOPE_BOB_FREQ * this.prof.lope);
    this.bobPhase = moving ? this.bobPhase + dt * freq : 0;
    const amp = (this.sprinting ? BOB_SPRINT : BOB_WALK) * standF;
    const bob = moving ? Math.sin(this.bobPhase) * amp : 0;
    // quick-lope lateral sway: half bob frequency, along the camera right axis
    const sway = moving ? Math.sin(this.bobPhase * 0.5) * LOPE_SWAY * this.prof.lope * standF : 0;

    let dip = 0;
    if (this.dipT >= 0) {
      this.dipT += dt;
      if (this.dipT >= DIP_TIME) this.dipT = -1;
      else dip = -DIP_AMOUNT * Math.sin((Math.PI * this.dipT) / DIP_TIME);
    }

    this.breathPhase += dt * 2.6; // winded breathing sway below LOW_STAMINA
    const winded = this.stamina < LOW_STAMINA ? 1 - this.stamina / LOW_STAMINA : 0;
    const breath = Math.sin(this.breathPhase) * BREATH_SWAY * winded;

    this.camera.position.copy(this.position).y += bob + dip + breath;
    this.camera.position.x += Math.cos(this.yaw) * sway;
    this.camera.position.z += -Math.sin(this.yaw) * sway;
    // prof.stoop tilts the view down — knuckle-walker hunch on early rungs
    this.camera.quaternion.setFromEuler(
      new THREE.Euler(this.pitch - this.prof.stoop, this.yaw, 0, 'YXZ'));
  }
}
