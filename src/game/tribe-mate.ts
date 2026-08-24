// TribeMate — one solo-hunt companion's brain. A lightweight FSM that follows the
// player, fans out to a flank when a hunt starts, lobs support-tier spears, panics
// from a charging mammoth, can be trampled (down → crawl up, no permadeath), and
// celebrates at the fire. Pose output (x, eyeY, z, yaw, anim) is packed into a
// PlayerState by TribeMates and rendered through the normal RemoteAvatar path.
// Movement constants are borrowed from bot-brain.ts so a mate obeys human speed caps.
//
// PERF: AI decision logic (state transitions, target selection, flank pathing) runs
// at AI_HZ (8Hz) via a dt-accumulator. Movement integration + anim stays per-frame
// driven by the last decision's wish vector. This is the primary tribe-mate CPU save.
import type { Terrain } from '../world/terrain';
import type { Anim } from '../net/protocol';

const WALK = 5.2, SPRINT = 8.6, CROUCH_SPEED = 2.2;
const ACCEL = 30, FRICTION = 11;
const EYE_STAND = 1.7, EYE_CROUCH = 1.05, CROUCH_LERP = 8;
/** AI decision rate. State transitions, target selection, and flank-path recalc
 *  run at this Hz; movement integration stays per-frame for smooth locomotion. */
const AI_HZ = 8;
const AI_DT = 1 / AI_HZ;

/** A mate stays beside/behind the player when following (metres). */
export const FOLLOW_NEAR = 11, FOLLOW_FAR = 19, FOLLOW_SIDE = 8.5, FOLLOW_SLOT_EPS = 3.2;
/** Flank half-angle off the player→target vector (±40°), and stand-off from a herd. */
const FLANK_ANGLE = (40 * Math.PI) / 180, FLANK_STANDOFF = 34;
/** Throw cadence while pressing a hunt (s); damage is applied by TribeMates. */
const THROW_CD = 2.4, THROW_WINDUP = 0.7;
/** A charge within this radius makes a mate panic and scatter. */
const PANIC_RADIUS = 26;
/** Down time after a trample, then a crawl-back-up beat. */
const DOWN_S = 10;

export type MateState =
  | 'follow' | 'flank' | 'press' | 'panic' | 'down' | 'celebrate';

/** What the brain needs each tick — the player's pose + the live hunt context. */
export interface MateCtx {
  terrain: Terrain;
  px: number; pz: number; pyaw: number; // player feet pos + view yaw
  playerCrouched: boolean;
  /** Centroid + member index of the herd being hunted, or null when idle. */
  target: { x: number; z: number; index: number } | null;
  /** A mammoth charging the player (its position), or null. */
  charger: { x: number; z: number } | null;
  celebrating: boolean; // feast-tier reached → arms-up by the fire
  rand: () => number;
  /** Fired when a windup completes; mate's spear connects on `index`. */
  throwAt: (index: number, fromX: number, fromZ: number) => void;
}

export class TribeMate {
  // pose — read by TribeMates.states()
  x = 0; z = 0; feetY = 0; yaw = 0;
  anim: Anim = 'idle';
  state: MateState = 'follow';
  /** 0.3..0.6 while pressing a hunt; 0 otherwise. Pushed into the herd threats. */
  fear01 = 0;

  private vx = 0; private vz = 0;
  private eyeH = EYE_STAND;
  private side: 1 | -1; // which flank this mate takes (set at construction)
  private throwCd = 0; private windupT = -1; private throwIndex = -1;
  private downT = 0;
  private wanderPhase: number;

  // PERF: AI tick throttle — decision-layer accumulator + cached wish vector.
  private aiAcc = 0;      // seconds since last AI tick
  private wishX = 0;      // last decided wish direction (unit or zero)
  private wishZ = 0;
  private capCache = WALK; // speed cap decided by last AI tick
  private crouchCache = false;

  constructor(readonly id: string, readonly name: string, side: 1 | -1, phase: number) {
    this.side = side;
    this.wanderPhase = phase;
  }

  get eyeY(): number { return this.feetY + this.eyeH; }
  get groundSpeed(): number { return Math.hypot(this.vx, this.vz); }
  get isDown(): boolean { return this.state === 'down'; }

  spawnAt(x: number, z: number, groundY: number): void {
    this.x = x; this.z = z; this.feetY = groundY;
    this.vx = this.vz = 0; this.state = 'follow'; this.anim = 'idle';
    this.eyeH = EYE_STAND; this.downT = 0; this.windupT = -1; this.fear01 = 0;
    this.aiAcc = AI_DT; // fire first AI tick immediately
    this.wishX = 0; this.wishZ = 0; this.capCache = WALK; this.crouchCache = false;
  }

  /** External trample event: knock the mate down for DOWN_S, then it crawls up. */
  trample(): void {
    if (this.state === 'down') return;
    this.state = 'down';
    this.downT = DOWN_S;
    this.vx = this.vz = 0;
    this.windupT = -1;
    this.fear01 = 0;
  }

  update(dt: number, ctx: MateCtx): void {
    this.throwCd -= dt;

    if (this.state === 'down') {
      this.downT -= dt;
      this.anim = 'idle'; // RemoteAvatar shows a low, still pose (crawl read)
      this.eyeH += (EYE_CROUCH - this.eyeH) * Math.min(1, CROUCH_LERP * dt);
      this.fear01 = 0;
      if (this.downT <= 0) this.state = 'follow';
      this.integrate(dt, ctx, 0, 0, WALK); // friction-settle in place
      return;
    }

    // --- AI decision layer: runs at AI_HZ (8Hz), not every frame ---
    this.aiAcc += dt;
    if (this.aiAcc >= AI_DT) {
      this.aiAcc -= AI_DT;
      // clamp accumulator so a long hitch doesn't fire multiple ticks
      if (this.aiAcc > AI_DT) this.aiAcc = 0;
      this.tickAI(ctx);
    }

    // --- per-frame: movement integration + smooth facing + eye lerp ---
    // celebrate: face player, no movement (wish is already 0,0 from tickAI)
    if (this.state === 'celebrate') {
      this.faceToward(ctx.px, ctx.pz, dt);
      this.anim = 'idle';
      this.integrate(dt, ctx, 0, 0, WALK);
      this.eyeH += (EYE_STAND - this.eyeH) * Math.min(1, CROUCH_LERP * dt);
      return;
    }

    // per-frame facing + throw advance
    if ((this.state === 'flank' || this.state === 'press') && ctx.target) {
      this.faceToward(ctx.target.x, ctx.target.z, dt);
      this.tryThrow(dt, ctx.target, ctx);
    } else if (this.wishX !== 0 || this.wishZ !== 0) {
      this.faceToward(this.x + this.wishX, this.z + this.wishZ, dt);
    } else if (this.state === 'follow') {
      // close to player — face toward them while loitering
      this.faceToward(ctx.px, ctx.pz, dt);
    }

    const effCap = this.crouchCache ? Math.min(this.capCache, CROUCH_SPEED) : this.capCache;
    this.integrate(dt, ctx, this.wishX, this.wishZ, effCap);
    this.eyeH += ((this.crouchCache ? EYE_CROUCH : EYE_STAND) - this.eyeH) * Math.min(1, CROUCH_LERP * dt);
  }

  /** AI decision tick: state transitions, target/waypoint selection, fear. ~8Hz. */
  private tickAI(ctx: MateCtx): void {
    // --- state selection (priority: panic > celebrate > hunt > follow) ---
    if (ctx.charger && dist(this.x, this.z, ctx.charger.x, ctx.charger.z) < PANIC_RADIUS) {
      this.state = 'panic';
    } else if (ctx.celebrating && !ctx.target) {
      this.state = 'celebrate';
    } else if (ctx.target) {
      this.state = this.state === 'press' || this.state === 'flank' ? this.state : 'flank';
    } else {
      this.state = 'follow';
    }

    this.wishX = 0; this.wishZ = 0;
    this.crouchCache = false;
    this.capCache = WALK;

    switch (this.state) {
      case 'panic': {
        const a = Math.atan2(this.z - ctx.charger!.z, this.x - ctx.charger!.x);
        const weave = Math.sin(this.wanderPhase) * 0.7;
        this.wishX = Math.cos(a + weave); this.wishZ = Math.sin(a + weave);
        this.capCache = SPRINT;
        this.fear01 = 0;
        break;
      }
      case 'celebrate': {
        this.fear01 = 0;
        break;
      }
      case 'flank':
      case 'press': {
        const t = ctx.target!;
        // flank waypoint: STANDOFF out from the herd, offset ±FLANK_ANGLE off the
        // player→target bearing — the pincer half of the drive lane.
        const bear = Math.atan2(t.z - ctx.pz, t.x - ctx.px) + this.side * FLANK_ANGLE;
        const wpx = t.x - Math.cos(bear) * FLANK_STANDOFF;
        const wpz = t.z - Math.sin(bear) * FLANK_STANDOFF;
        const d = dist(this.x, this.z, wpx, wpz);
        if (d > 2.5) {
          this.wishX = (wpx - this.x) / d; this.wishZ = (wpz - this.z) / d;
          this.capCache = d > 12 ? SPRINT : WALK;
          this.state = 'flank';
        } else {
          this.state = 'press'; // in position — pressure + throw
        }
        this.fear01 = 0.45; // 0.3..0.6 band — bends the herd's flee lane (the pincer)
        break;
      }
      case 'follow': {
        this.fear01 = 0;
        if (ctx.playerCrouched) { this.crouchCache = true; this.capCache = CROUCH_SPEED; }
        // Maintain a camera-relative over-the-shoulder slot. The old world-X side
        // offset let a mate stand in the opening sightline; rotate the slot by
        // player yaw so both companions stay beside/behind the player.
        const viewX = Math.sin(ctx.pyaw), viewZ = Math.cos(ctx.pyaw);
        const rightX = Math.cos(ctx.pyaw), rightZ = -Math.sin(ctx.pyaw);
        const anchorX = ctx.px - viewX * FOLLOW_NEAR + rightX * this.side * FOLLOW_SIDE;
        const anchorZ = ctx.pz - viewZ * FOLLOW_NEAR + rightZ * this.side * FOLLOW_SIDE;
        const dp = dist(this.x, this.z, ctx.px, ctx.pz);
        const da = dist(this.x, this.z, anchorX, anchorZ);
        if (dp > FOLLOW_FAR || da > FOLLOW_SLOT_EPS) {
          const d = da || 1;
          this.wishX = (anchorX - this.x) / d; this.wishZ = (anchorZ - this.z) / d;
          this.capCache = dp > FOLLOW_FAR + 8 || da > 7 ? SPRINT : WALK;
        }
        // else: close enough — facing happens in the per-frame path below
        break;
      }
    }
  }

  private tryThrow(dt: number, t: { x: number; z: number; index: number }, ctx: MateCtx): void {
    if (this.windupT >= 0) {
      this.windupT -= dt;
      this.anim = 'throw';
      if (this.windupT <= 0) {
        this.windupT = -1;
        ctx.throwAt(this.throwIndex, this.x, this.z);
        this.throwCd = THROW_CD * (0.8 + 0.5 * ctx.rand());
      }
      return;
    }
    if (this.throwCd <= 0 && this.state === 'press') {
      this.windupT = THROW_WINDUP;
      this.throwIndex = t.index;
    }
  }

  private faceToward(tx: number, tz: number, dt: number): void {
    const desired = Math.atan2(tx - this.x, tz - this.z); // yaw 0 = +Z
    let d = desired - this.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const step = 7 * dt;
    this.yaw += Math.abs(d) <= step ? d : Math.sign(d) * step;
  }

  private integrate(dt: number, ctx: MateCtx, wishX: number, wishZ: number, cap: number): void {
    if (wishX !== 0 || wishZ !== 0) {
      this.vx += wishX * ACCEL * dt; this.vz += wishZ * ACCEL * dt;
    } else {
      const drop = Math.max(1 - FRICTION * dt, 0);
      this.vx *= drop; this.vz *= drop;
    }
    const sp = this.groundSpeed;
    if (sp > cap) { this.vx *= cap / sp; this.vz *= cap / sp; }
    this.x += this.vx * dt; this.z += this.vz * dt;
    this.feetY = ctx.terrain.height(this.x, this.z);
    if (this.state !== 'down' && this.state !== 'celebrate' && this.windupT < 0) {
      const s = this.groundSpeed;
      this.anim = s > 6 ? 'run' : s > 0.4 ? 'walk' : 'idle';
    }
  }
}

function dist(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}
