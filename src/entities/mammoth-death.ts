import * as THREE from 'three';
import type { Mammoth } from './mammoth';

// Staged AAA mammoth death — DETERMINISTIC from deadT alone. Host and guests both
// tick applyDead from their local deadT, so the collapse (and the once-per-stage
// audio/VFX beats) compute identically without any new wire traffic. The carcass
// folds locally and survives host migration (the existing carcass contract).
//
// Timeline (seconds since death):
//   STAGGER 0.00–0.70  lurch + head drop + pained bellow
//   BUCKLE  0.70–1.40  front legs fold, body pitches down, hind legs give
//   TOPPLE  1.40–2.40  full sideways fall to ~88° roll + drop barrel onto ground
//   IMPACT  @ ~2.05    dust burst + thud + heavy footfall (camera-shake reuse)
//   SETTLE  2.40–3.20  small bounce overshoot, then still

const clamp = THREE.MathUtils.clamp;
const sstep = THREE.MathUtils.smoothstep;

const T_STAGGER = 0.70;
const T_BUCKLE = 1.40;
const T_TOPPLE = 2.40;
const T_IMPACT = 2.05; // contact moment inside the topple (audio/dust/shake)
const T_SETTLE = 3.20;
const ROLL = 1.52; // ~87° final sideways roll
// The group origin is at the FEET (ground level). Rolling ~88° around that pivot
// already swings the barrel down to near ground level, so only a small settle drop
// is needed to seat the flank ON the ground (too much buries the barrel).
const REST_DROP = 0.18;

export type DeathBeat = 'bellow' | 'impact';

/** Per-member death-fold state. Pure data; the herd owns one per carcass. */
export interface DeathState {
  beats: number; // bitmask of DeathBeat indices already fired (deterministic latch)
  rollSign: number; // -1 or +1 — which side it topples toward (from member identity)
}

export function makeDeathState(rollSign: number): DeathState {
  return { beats: 0, rollSign: rollSign >= 0 ? 1 : -1 };
}

const BELLOW = 1, IMPACT_BIT = 2;

/**
 * Drive one carcass's collapse from deadT. Sets group rotation (death roll/pitch
 * layered on the frozen yaw) + a downward translate so the barrel rests on ground,
 * and poses the rig (leg fold, trunk flop, limp) via mammoth.setDeathStage. Calls
 * `beat(kind, x,y,z)` once as each audio/VFX threshold is crossed (deterministic —
 * fires identically on host and guests since both tick the same deadT).
 *
 * @param wasMoving the member had forward speed at death (gates the stagger lurch).
 * @param groundY terrain height under the carcass (group origin sits at feet).
 * @param mired carcass is chest-deep in a broken-ice hole — damp the sideways roll
 *   and skip the rest-drop (the caller's sinkDead owns y), but keep buckle/flop.
 */
export function foldDeath(
  m: Mammoth, st: DeathState, deadT: number, yaw: number, pitch: number,
  groundY: number, wasMoving: boolean,
  beat: (kind: DeathBeat, x: number, y: number, z: number) => void,
  mired = false,
): void {
  const g = m.group;
  const sign = st.rollSign;

  // ---- STAGGER (0–0.7): a moving animal lurches 1–2 decaying half-steps, head drops.
  const staggerK = clamp(deadT / T_STAGGER, 0, 1);
  const lurch = wasMoving ? (1 - staggerK) * Math.sin(deadT * 14) * 0.06 : 0;

  // ---- BUCKLE (0.7–1.4): front knees fold, body pitches forward/down ~15°, hind give.
  const buckleK = sstep(deadT, T_STAGGER, T_BUCKLE);
  const pitchDown = buckleK * 0.26; // ~15° nose-down as the front collapses

  // ---- TOPPLE (1.4–2.4): roll to ~88° AND drop the barrel onto the ground.
  const toppleRaw = clamp((deadT - T_BUCKLE) / (T_TOPPLE - T_BUCKLE), 0, 1);
  const topple = toppleRaw * toppleRaw * (3 - 2 * toppleRaw); // ease-in-out
  // accelerate the back half so the fall reads as gravity, not a lerp
  const fall = topple < 0.5 ? topple : 0.5 + (topple - 0.5) * 1.0;

  // ---- SETTLE (2.4–3.2): a small bounce overshoot then still.
  const settleK = clamp((deadT - T_TOPPLE) / (T_SETTLE - T_TOPPLE), 0, 1);
  const bounce = settleK < 1 ? Math.sin(settleK * Math.PI) * Math.exp(-settleK * 4) * 0.07 : 0;

  // mired: it's wedged in a hole — slump forward, only a slight side-list (no full roll).
  const rollMax = mired ? ROLL * 0.32 : ROLL;
  const roll = (fall * rollMax - bounce) * sign;
  const totalPitch = pitch * (1 - topple) + pitchDown * (1 - topple * 0.6) + lurch * 0.4
    + (mired ? fall * 0.25 : 0); // mired pitches face-down into the slush
  g.rotation.set(totalPitch, yaw, roll);

  // drop so the barrel rests ON the ground once fully toppled (origin = feet at groundY).
  // Mired carcasses keep their sink y (caller's sinkDead runs after) — skip the drop.
  if (!mired) g.position.y = groundY - (fall * REST_DROP - bounce * 0.5);

  // rig fold: front-leg fold, hind give, trunk flop with momentum lag, limp slacken.
  m.setDeathStage(staggerK, buckleK, fall, settleK, sign, deadT, wasMoving);

  // ---- deterministic beats (latch once each) ------------------------------------
  if (!(st.beats & BELLOW) && deadT >= 0.05) {
    st.beats |= BELLOW;
    beat('bellow', g.position.x, g.position.y, g.position.z);
  }
  if (!(st.beats & IMPACT_BIT) && deadT >= T_IMPACT) {
    st.beats |= IMPACT_BIT;
    beat('impact', g.position.x, groundY, g.position.z);
  }
}
