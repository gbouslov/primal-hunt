import type { Mammoth } from './mammoth';

/** Behavior modes for a herd member. */
export type Mode = 'GRAZE' | 'ALERT' | 'FLEE' | 'CHARGE' | 'WOUNDED' | 'DEAD';

export interface HerdEvent {
  type: 'trample' | 'kill' | 'alert';
  memberIndex: number;
  x: number;
  z: number;
}

/** Sim state for one herd member; the Mammoth instance is render-only. */
export interface Member {
  mammoth: Mammoth;
  x: number;
  z: number;
  yaw: number; // 0 = facing +Z, matches mammoth group rotation.y
  pitch: number; // smoothed terrain-slope body pitch
  speed01: number; // smoothed, fed to mammoth.update
  hp: number;
  mode: Mode;
  alertT: number; // ALERT hold countdown (s)
  fleeT: number; // FLEE countdown (s)
  chargeT: number; // CHARGE give-up countdown (s)
  nearT: number; // continuous time nearest threat has been < 8 m
  deadT: number; // time since death, drives the carcass fold
  trampleCd: number; // min gap between trample events
  entangleT: number; // bolas snare countdown (s), clamps movement without becoming a mode
  wanderPhase: number; // per-member offset for graze wander
  threatDist: number; // nearest threat distance last update (Infinity = none)
  tx: number; // nearest threat position last update
  tz: number;
  fleeX: number; // unit vector to run along when fleeing
  fleeZ: number;
  mired: boolean; // host-only: broken through frozen-lake ice → stuck + vulnerable.
  // NEVER serialized; guests re-derive it from speed≈0 on a thick-ice zone.
}

export function createMember(
  mammoth: Mammoth, x: number, z: number, yaw: number, wanderPhase: number,
): Member {
  return {
    mammoth, x, z, yaw, wanderPhase,
    pitch: 0, speed01: 0, hp: 100, mode: 'GRAZE',
    alertT: 0, fleeT: 0, chargeT: 0, nearT: 0, deadT: 0, trampleCd: 0, entangleT: 0,
    threatDist: Infinity, tx: 0, tz: 0,
    fleeX: Math.sin(yaw), fleeZ: Math.cos(yaw),
    mired: false,
  };
}

// Detection: base radius for an upright walker; stealth (crouch+slow) shrinks it
// to ~10.5m so a patient creep reaches spear range (~25m arc). Sprint = full radius.
// FLEE bursts are short (7s) — the herd repositions instead of leaving the county;
// playtest 2026-06-11 proved 25s contagious flees made the first kill unreachable.
const ALERT_RADIUS = 30;

/** Range over which a threat's fear pressure contributes to the steered flee
 *  vector. Wider than ALERT_RADIUS so a torch held just out of detection range
 *  still bends an already-fleeing herd (the "drive lane"). */
const FEAR_RADIUS = 55;

/** One threat's position + how scary it is (0..1). Mirrors herd.ts Threat. */
export interface ThreatLike { x: number; z: number; fear01?: number; stealth01?: number }

/**
 * STEERABLE FEAR (GAME-DESIGN §2). Fleeing animals run along a fear-weighted sum
 * of away-vectors from every nearby threat — a torch-bearer (fear01≈1) shoves
 * harder than a crouched creeper (≈0.1). Two pressure sources at different angles
 * blend into a controllable DRIVE LANE; one player zig-zagging behind the herd
 * still herds it. Writes the unit flee direction into out.{x,z}.
 *
 * Returns false (leaving `out` untouched) when NO threat carries a fear01 — the
 * caller then keeps its legacy nearest-only away-vector, so default behaviour is
 * byte-identical to before this field existed.
 */
export function fearVector(
  mx: number, mz: number, threats: readonly ThreatLike[], out: { x: number; z: number },
): boolean {
  let any = false, ax = 0, az = 0;
  for (const t of threats) {
    if (t.fear01 === undefined) continue;
    any = true;
    const dx = mx - t.x, dz = mz - t.z;
    const d = Math.hypot(dx, dz);
    if (d > FEAR_RADIUS || d < 1e-3) continue;
    // linear falloff × scariness — close torches dominate, distant walkers nudge.
    const w = (t.fear01 * (FEAR_RADIUS - d)) / (FEAR_RADIUS * d);
    ax += dx * w; az += dz * w;
  }
  if (!any) return false;
  const l = Math.hypot(ax, az);
  if (l > 1e-4) { out.x = ax / l; out.z = az / l; }
  return true;
}
const STEALTH_CUT = 0.65; // stealth01=1 → radius * 0.35
const FLEE_S = 7;

/** Enter FLEE (or its slower WOUNDED variant when hp is low). */
export function enterFlee(m: Member): void {
  if (m.mode === 'DEAD') return;
  m.mode = m.hp < 30 ? 'WOUNDED' : 'FLEE';
  m.fleeT = FLEE_S;
}

export function enterCharge(m: Member): void {
  if (m.mode === 'DEAD') return;
  m.mode = 'CHARGE';
  m.chargeT = 12;
  m.nearT = 0;
}

/**
 * Per-member mode transitions. `dist` = nearest threat distance (Infinity when
 * no threats). Steering/movement live in herd.ts; herd-wide flee contagion too.
 */
export function stepMode(
  m: Member, dt: number, dist: number, onAlert: () => void, stealth01 = 0,
): void {
  if (m.mode === 'DEAD') return;
  m.nearT = dist < 8 ? m.nearT + dt : 0;
  if (m.hp < 30) { // wounded overrides everything but death
    if (m.mode !== 'WOUNDED') enterFlee(m);
    return;
  }
  if (m.mode !== 'CHARGE' && m.nearT >= 2) { // crowded for 2 s = provoked
    enterCharge(m);
    return;
  }
  switch (m.mode) {
    case 'GRAZE':
      if (dist < ALERT_RADIUS * (1 - STEALTH_CUT * stealth01)) {
        m.mode = 'ALERT';
        m.alertT = 1.5;
        onAlert();
      }
      break;
    case 'ALERT':
      if (dist > ALERT_RADIUS + 10) {
        m.mode = 'GRAZE';
        break;
      }
      m.alertT -= dt;
      if (m.alertT <= 0) enterFlee(m);
      break;
    case 'FLEE':
      m.fleeT -= dt;
      if (m.fleeT <= 0) m.mode = 'GRAZE'; // re-alerts next step if threat still near
      break;
    case 'CHARGE':
      m.chargeT -= dt;
      if (m.chargeT <= 0) enterFlee(m); // gave up
      break;
    case 'WOUNDED':
      break; // persistent while hp < 30; speed handled by herd steering
  }
}
