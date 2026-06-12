// BotBrain — perception/decision/movement for one host-simulated bot. Outputs a
// human pose (x, eyeY, z, yaw, pitch, anim); BotManager packs it into PlayerState
// so bots ride the same wire + remote-avatar path as real players.
import type { Terrain } from '../world/terrain';
import type { Anim } from '../net/protocol';

// movement constants MIRRORED from src/player/controls.ts — bots obey human speed caps.
const WALK = 5.2, SPRINT = 8.6, CROUCH_SPEED = 2.2, ACCEL = 38, AIR_CONTROL = 0.3;
const FRICTION = 11, GRAVITY = 24, JUMP = 7.6, EYE_STAND = 1.7, EYE_CROUCH = 1.05, CROUCH_LERP = 8;
// behavior: 140° FOV, 60m sight, 6-step terrain LOS, 3s target memory, staggered rescans,
// flee under 30hp then regroup after ~8s, 5% deliberate misses, hop on 10% of gap-closes.
const FOV_COS = Math.cos((140 * Math.PI) / 360), SIGHT_SQ = 3600, LOS_STEPS = 6;
const MEMORY_S = 3, PERCEPT_DT = 0.12, FLEE_HP = 30, REGROUP_S = 8, REFLEE_COOLDOWN_S = 10;
const AVOID_SLOPE = 0.6, DELIBERATE_MISS = 0.05, JUMP_ON_CLOSE = 0.1;

export type WeaponClass = 'rock' | 'melee' | 'sling' | 'stick' | 'spear' | 'atlatl' | 'bow';
export type TierDef = { cls: WeaponClass; range: number; windup: number; cooldown: number };

/** rung 1-11 (EVOLUTION-MODE.md ladder) → [class, preferred range m, windup s, cooldown s]. */
export const TIERS: readonly TierDef[] = ([
  ['rock', 12, 0.55, 1.6], ['rock', 12, 0.55, 1.5], ['melee', 2.4, 0.35, 1.0],
  ['sling', 25, 0.9, 1.9], ['stick', 20, 0.6, 1.6], ['spear', 18, 0.7, 1.7],
  ['spear', 18, 0.7, 1.6], ['spear', 16, 0.8, 1.8], ['atlatl', 30, 0.9, 2.0],
  ['bow', 30, 1.1, 2.1], ['rock', 12, 0.55, 1.6],
] as [WeaponClass, number, number, number][]).map(
  ([cls, range, windup, cooldown]) => ({ cls, range, windup, cooldown }));

/** 5-rung ladder v2 hp: heidelbergensis +15, neanderthal +30 (species-ladder.ts). */
export const maxHpForTier = (t: number): number => (t === 3 ? 115 : t === 4 ? 130 : 100);

/** Aim cone σ in radians: 4° at rung 1 → ~1.5° at rung 5, scaled by the accuracy trait. */
export const aimSigma = (tier: number, accuracy: number): number =>
  ((4 - (tier - 1) * 0.625) * (1.25 - 0.5 * accuracy) * Math.PI) / 180;

/** Personality from mulberry32: aggression 0.3-0.9, accuracy 0-1, reaction 0.25-0.45s
 *  lock-on delay, turnRate rad/s aim slew, strafePeriod s between orbit flips. */
export type Traits =
  { aggression: number; accuracy: number; reaction: number; turnRate: number; strafePeriod: number };

export type TargetInfo = { id: string; x: number; y: number; z: number; speed: number };

export type BrainCtx = {
  terrain: Terrain;
  arena: { cx: number; cz: number; r: number };
  candidates: TargetInfo[]; // every attackable actor this frame (humans + live bots)
  rand: () => number;
  attack: (bot: BotBrain, targetId: string) => void; // fires when a windup completes
};

// shared steering scratch — single-threaded host sim, zero allocs in the update loop
let wishX = 0, wishZ = 0, cap = WALK;

export class BotBrain {
  // pose — read by BotManager.states()
  x = 0; z = 0; feetY = 0; yaw = 0; pitch = 0;
  anim: Anim = 'idle';
  hp = 100; maxHp = 100; tier = 1;
  alive = true;
  respawnT = 0; // counted down by BotManager while dead

  private vx = 0; private vz = 0; private vy = 0; private grounded = true;
  private eyeH = EYE_STAND;
  private mode: 'wander' | 'engage' | 'flee' = 'wander';
  private targetId: string | null = null; private pendingId: string | null = null;
  private reactT = 0; private memT = 0; private perceptT: number;
  private fleeT = 0; private fleeCdT = 0; private fleePhase = 0;
  private fleeDirX = 1; private fleeDirZ = 0;
  private wpX = 0; private wpZ = 0; private hasWp = false; private pauseT = 0;
  private windupT = -1; private cooldownT = 0;
  private aimErrYaw = 0; private aimErrPitch = 0;
  private strafeSign = 1; private strafeT = 0; private crouchT = 0;
  private closeRolled = false; private wantJump = false;

  constructor(readonly id: string, readonly traits: Traits, phase: number) {
    this.perceptT = (phase % 8) * (PERCEPT_DT / 8); // stagger perception scans across bots
  }

  get eyeY(): number { return this.feetY + this.eyeH; }
  get groundSpeed(): number { return Math.hypot(this.vx, this.vz); }

  update(dt: number, ctx: BrainCtx): void {
    if (!this.alive) return;
    this.cooldownT -= dt; this.crouchT -= dt; this.strafeT -= dt;
    this.pauseT -= dt; this.fleeCdT -= dt; this.memT -= dt; this.perceptT -= dt;
    if (this.memT <= 0) this.targetId = null;
    if (this.pendingId && (this.reactT -= dt) <= 0) { // human reaction delay elapsed
      this.targetId = this.pendingId; this.pendingId = null; this.memT = MEMORY_S;
    }
    if (this.perceptT <= 0) { this.perceptT += PERCEPT_DT; this.perceive(ctx); }
    this.chooseMode(dt, ctx);
    wishX = 0; wishZ = 0; cap = WALK;
    if (this.mode === 'wander') this.wander(dt, ctx);
    else if (this.mode === 'flee') this.flee(dt);
    else this.engage(ctx);
    this.steerFixups(ctx);
    if (this.mode === 'engage') this.combat(dt, ctx);
    else this.windupT = -1;
    this.integrate(dt, ctx);
    const sp = this.groundSpeed;
    this.anim = this.windupT >= 0 ? 'throw' : sp > 6 ? 'run' : sp > 0.4 ? 'walk' : 'idle';
  }

  private perceive(ctx: BrainCtx): void {
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    let best: TargetInfo | null = null, bestD2 = SIGHT_SQ;
    for (let i = 0; i < ctx.candidates.length; i++) {
      const c = ctx.candidates[i];
      if (c.id === this.id) continue;
      const dx = c.x - this.x, dz = c.z - this.z, d2 = dx * dx + dz * dz;
      if (d2 >= bestD2) continue;
      const d = Math.sqrt(d2) || 0.001;
      // the current target is tracked without the FOV gate (we know where it went)
      if (c.id !== this.targetId && (fx * dx + fz * dz) / d < FOV_COS) continue;
      if (!los(ctx.terrain, this.x, this.eyeY, this.z, c.x, c.y, c.z)) continue;
      best = c; bestD2 = d2;
    }
    if (!best) return;
    if (best.id === this.targetId) this.memT = MEMORY_S; // still in sight — refresh memory
    else if (!this.targetId && this.pendingId !== best.id) {
      this.pendingId = best.id; this.reactT = this.traits.reaction; // delayed lock-on
    } else if (this.targetId && bestD2 < 100 && this.pendingId !== best.id) {
      this.pendingId = best.id; this.reactT = this.traits.reaction * 0.7; // 10m rusher
    }
  }

  private chooseMode(dt: number, ctx: BrainCtx): void {
    if (this.mode === 'flee') {
      this.fleeT -= dt; this.fleePhase += dt * 3.2;
      if (this.fleeT > 0) return;
      this.fleeCdT = REFLEE_COOLDOWN_S; // regroup: rejoin the fight even while hurt
    } else if (this.hp < FLEE_HP && this.fleeCdT <= 0) {
      this.mode = 'flee';
      this.fleeT = REGROUP_S * (0.75 + 0.5 * ctx.rand());
      this.fleePhase = ctx.rand() * 6.28;
      const t = findIn(ctx, this.targetId);
      if (t) {
        const d = Math.hypot(t.x - this.x, t.z - this.z) || 1;
        this.fleeDirX = (this.x - t.x) / d; this.fleeDirZ = (this.z - t.z) / d;
      }
      return;
    }
    this.mode = this.targetId ? 'engage' : 'wander';
  }

  private wander(dt: number, ctx: BrainCtx): void {
    if (this.pauseT > 0) return; // idle look-around — humans stand still sometimes
    const dx = this.wpX - this.x, dz = this.wpZ - this.z, d = Math.hypot(dx, dz);
    if (!this.hasWp || d < 2.5) {
      this.pickWaypoint(ctx);
      if (ctx.rand() < 0.2) this.pauseT = 0.5 + ctx.rand() * 1.5;
      return;
    }
    wishX = dx / d; wishZ = dz / d; cap = WALK * 0.85; // unhurried patrol pace
    this.turnToward(Math.atan2(-wishX, -wishZ), dt, 3.5);
    this.pitch *= Math.max(0, 1 - 4 * dt);
  }

  private pickWaypoint(ctx: BrainCtx): void {
    const { cx, cz, r } = ctx.arena;
    for (let i = 0; i < 4; i++) {
      const a = ctx.rand() * Math.PI * 2, d = 15 + ctx.rand() * 40;
      let nx = this.x + Math.sin(a) * d, nz = this.z + Math.cos(a) * d;
      const cr = Math.hypot(nx - cx, nz - cz);
      if (cr > r * 0.85) { // bend the point back inside the hunt-horn ring
        nx = cx + ((nx - cx) / cr) * r * 0.6; nz = cz + ((nz - cz) / cr) * r * 0.6;
      }
      if (ctx.terrain.slope(nx, nz) > AVOID_SLOPE) continue; // don't path up cliffs
      this.wpX = nx; this.wpZ = nz; this.hasWp = true;
      return;
    }
    this.wpX = cx; this.wpZ = cz; this.hasWp = true; // fallback: drift to camp valley
  }

  private engage(ctx: BrainCtx): void {
    const t = findIn(ctx, this.targetId);
    if (!t) return; // target left the roster (died) — memory expires shortly
    const dx = t.x - this.x, dz = t.z - this.z, d = Math.hypot(dx, dz) || 0.001;
    const ux = dx / d, uz = dz / d, range = TIERS[this.tier - 1].range;
    if (this.strafeT <= 0) {
      this.strafeSign = -this.strafeSign;
      this.strafeT = this.traits.strafePeriod * (0.7 + 0.6 * ctx.rand());
    }
    if (d > range * 1.25) { // close the gap
      wishX = ux; wishZ = uz;
      cap = d > range * 2 && this.traits.aggression > 0.45 ? SPRINT : WALK;
      if (!this.closeRolled && this.grounded) {
        this.closeRolled = true;
        if (ctx.rand() < JUMP_ON_CLOSE) this.wantJump = true; // gap-close hop
      }
    } else { // orbit at preferred range; back off when crowded
      this.closeRolled = false;
      const back = d < range * 0.65 ? -0.9 : 0;
      wishX = ux * back - uz * this.strafeSign * 0.9;
      wishZ = uz * back + ux * this.strafeSign * 0.9;
      const wl = Math.hypot(wishX, wishZ) || 1;
      wishX /= wl; wishZ /= wl; cap = WALK;
    }
  }

  private flee(dt: number): void {
    const a = Math.sin(this.fleePhase) * 0.8; // serpentine weave while sprinting away
    wishX = this.fleeDirX * Math.cos(a) - this.fleeDirZ * Math.sin(a);
    wishZ = this.fleeDirX * Math.sin(a) + this.fleeDirZ * Math.cos(a);
    cap = SPRINT;
    this.turnToward(Math.atan2(-wishX, -wishZ), dt, 6); // look where you run
  }

  /** Arena-edge pullback (hunt-horn zone outside) + steep-slope avoidance on wish dir. */
  private steerFixups(ctx: BrainCtx): void {
    const dx = this.x - ctx.arena.cx, dz = this.z - ctx.arena.cz, d = Math.hypot(dx, dz);
    const edge = ctx.arena.r * 0.92;
    if (d > edge) {
      const w = Math.min(1, (d - edge) / (ctx.arena.r * 0.08));
      wishX = wishX * (1 - w) - (dx / d) * w; wishZ = wishZ * (1 - w) - (dz / d) * w;
    }
    if (wishX === 0 && wishZ === 0) return;
    if (ctx.terrain.slope(this.x + wishX * 4, this.z + wishZ * 4) <= AVOID_SLOPE) return;
    const a = Math.atan2(wishX, wishZ); // veer ±55°, pick the gentler side
    const s1 = ctx.terrain.slope(this.x + Math.sin(a + 0.96) * 4, this.z + Math.cos(a + 0.96) * 4);
    const s2 = ctx.terrain.slope(this.x + Math.sin(a - 0.96) * 4, this.z + Math.cos(a - 0.96) * 4);
    const b = s1 <= s2 ? a + 0.96 : a - 0.96;
    wishX = Math.sin(b); wishZ = Math.cos(b);
  }

  private combat(dt: number, ctx: BrainCtx): void {
    const t = findIn(ctx, this.targetId);
    if (!t) return;
    const dx = t.x - this.x, dz = t.z - this.z, d = Math.hypot(dx, dz) || 0.001;
    const def = TIERS[this.tier - 1], aiming = this.windupT >= 0;
    const desired = Math.atan2(-dx, -dz) + (aiming ? this.aimErrYaw : 0);
    this.turnToward(desired, dt, this.traits.turnRate);
    const lob = def.cls !== 'melee' && d > 15 ? 0.1 + d * 0.004 : 0; // arc the throw
    const pDes = Math.atan2(t.y - this.eyeY, d) + lob + (aiming ? this.aimErrPitch : 0);
    this.pitch += (Math.max(-1, Math.min(1, pDes)) - this.pitch) * Math.min(1, 6 * dt);
    if (aiming) {
      this.windupT -= dt;
      if (this.windupT <= 0) {
        this.windupT = -1;
        ctx.attack(this, t.id); // mode logic rolls pHit — see INTEGRATION-bots.md
        this.cooldownT = def.cooldown * (0.8 + 0.5 * ctx.rand()) * (1.35 - 0.5 * this.traits.aggression);
      }
      return;
    }
    const visible = this.memT > MEMORY_S - 0.3; // refreshed each scan while in sight
    if (this.cooldownT > 0 || !visible || d > def.range * 1.2) return;
    if (Math.abs(wrapPi(desired - this.yaw)) > 0.35) return; // don't shoot mid-turn
    this.windupT = def.windup * (0.85 + 0.3 * ctx.rand());
    const sigma = aimSigma(this.tier, this.traits.accuracy) * (ctx.rand() < DELIBERATE_MISS ? 4 : 1);
    this.aimErrYaw = gauss(ctx.rand) * sigma;
    this.aimErrPitch = gauss(ctx.rand) * sigma * 0.6;
  }

  private integrate(dt: number, ctx: BrainCtx): void {
    const crouched = this.crouchT > 0 && this.mode !== 'flee';
    const speedCap = crouched ? Math.min(cap, CROUCH_SPEED) : cap;
    const ctrl = this.grounded ? 1 : AIR_CONTROL;
    if (wishX !== 0 || wishZ !== 0) {
      this.vx += wishX * ACCEL * ctrl * dt; this.vz += wishZ * ACCEL * ctrl * dt;
    } else if (this.grounded) {
      const drop = Math.max(1 - FRICTION * dt, 0);
      this.vx *= drop; this.vz *= drop;
    }
    const sp = this.groundSpeed;
    if (sp > speedCap) { this.vx *= speedCap / sp; this.vz *= speedCap / sp; } // human hard cap
    this.x += this.vx * dt; this.z += this.vz * dt;
    const ground = ctx.terrain.height(this.x, this.z);
    if (this.grounded && this.wantJump) { this.vy = JUMP; this.grounded = false; }
    this.wantJump = false;
    if (this.grounded) {
      this.feetY = ground;
    } else {
      this.vy -= GRAVITY * dt; this.feetY += this.vy * dt;
      if (this.vy <= 0 && this.feetY <= ground) { this.feetY = ground; this.vy = 0; this.grounded = true; }
    }
    this.eyeH += ((crouched ? EYE_CROUCH : EYE_STAND) - this.eyeH) * Math.min(1, CROUCH_LERP * dt);
  }

  private turnToward(desired: number, dt: number, rate: number): void {
    const d = wrapPi(desired - this.yaw), step = rate * dt;
    this.yaw += Math.abs(d) <= step ? d : Math.sign(d) * step;
  }

  /** Incoming-fire awareness: long-range (>25m) shots make bots duck 30% of the time. */
  noticeShotFrom(sx: number, sz: number, rand: () => number): void {
    if (!this.alive) return;
    if (Math.hypot(sx - this.x, sz - this.z) > 25 && this.mode !== 'flee' && rand() < 0.3)
      this.crouchT = 1 + rand() * 1.2;
    if (!this.targetId && this.mode !== 'flee') {
      this.wpX = sx; this.wpZ = sz; this.hasWp = true; this.pauseT = 0; // investigate
    }
  }

  /** @returns true if lethal. Caller (BotManager) owns death events + respawn timing. */
  damage(amount: number, fromDirX: number, fromDirZ: number, rand: () => number): boolean {
    if (!this.alive) return false;
    this.hp -= amount;
    if (this.hp <= 0) { this.hp = 0; this.alive = false; return true; }
    const d = Math.hypot(fromDirX, fromDirZ) || 1;
    this.fleeDirX = fromDirX / d; this.fleeDirZ = fromDirZ / d; // travel dir points away
    if (!this.targetId) this.yaw = Math.atan2(fromDirX, fromDirZ) + (rand() - 0.5) * 0.5;
    return false;
  }

  spawnAt(x: number, z: number, groundY: number): void {
    this.x = x; this.z = z; this.feetY = groundY;
    this.vx = this.vz = this.vy = 0; this.grounded = true;
    this.maxHp = maxHpForTier(this.tier); this.hp = this.maxHp; this.alive = true;
    this.mode = 'wander'; this.targetId = this.pendingId = null;
    this.memT = this.fleeT = this.crouchT = 0;
    this.windupT = -1; this.cooldownT = 1; // brief grace before the first attack
    this.hasWp = false; this.eyeH = EYE_STAND; this.pitch = 0; this.anim = 'idle';
  }

  setTier(tier: number): void {
    this.tier = Math.max(1, Math.min(11, Math.round(tier)));
    this.maxHp = maxHpForTier(this.tier);
    this.hp = Math.min(this.hp, this.maxHp);
  }
}

function findIn(ctx: BrainCtx, id: string | null): TargetInfo | null {
  if (!id) return null;
  for (let i = 0; i < ctx.candidates.length; i++)
    if (ctx.candidates[i].id === id) return ctx.candidates[i];
  return null;
}

/** True when no terrain bulge crosses the eye-to-eye sight line (6-step sample). */
function los(t: Terrain, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
  for (let i = 1; i < LOS_STEPS; i++) {
    const f = i / LOS_STEPS;
    if (t.height(x0 + (x1 - x0) * f, z0 + (z1 - z0) * f) > y0 + (y1 - y0) * f) return false;
  }
  return true;
}

function wrapPi(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function gauss(rand: () => number): number {
  return Math.sqrt(-2 * Math.log(1 - rand() || 1e-9)) * Math.cos(Math.PI * 2 * rand());
}
