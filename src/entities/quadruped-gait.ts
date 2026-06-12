import * as THREE from 'three';
import type { Critter } from './quadruped';

// Shared LIFE-AND-DEATH pose math for the procedural quadrupeds (deer/wolf/hare/
// bison). The gait itself lives in each species' update(); this module owns the
// two beats those updates can't express from speed01 alone:
//   1. FLINCH — a brief jerk away from an impact + gait stumble (non-lethal hits).
//   2. DEATH  — legs buckle, body drops to lying height, momentum tumble, leg
//      kicks, then still. Driven entirely by local timers (deadT/flinchT), never
//      serialized — guests re-derive death from hp<=0 exactly as the host does.
//
// Every per-frame temp is hoisted; this file allocates nothing inside a frame.

const clamp = THREE.MathUtils.clamp;
const sstep = THREE.MathUtils.smoothstep;

/** A species body that can be folded into a carcass and nudged by a flinch. The
 *  pose receiver owns its own joints; the shared driver only feeds it envelopes. */
export interface DeathPosable {
  /**
   * Fold into a carcass.
   * @param collapse 0 standing → 1 fully folded (legs tucked, body on the ground).
   * @param kick 0..1 twitch of one leg (diminishing post-collapse death throes).
   * @param sideSign +1/-1 which flank it rolls onto (deterministic per individual).
   */
  poseDeath(collapse: number, kick: number, sideSign: number): void;
  /**
   * Additive live-hit reaction, layered on top of the normal gait this frame.
   * @param amt 0..1 flinch intensity (decays over the flinch window).
   * @param dirLocalX signed lateral lean (impact pushed it this way in body space).
   */
  poseFlinch(amt: number, dirLocalX: number): void;
}

/** How long the buckle+drop takes, and how far the death-throe kicks ring out. */
const COLLAPSE_S = 0.85;
const KICK_END_S = 2.1;
const FLINCH_S = 0.34; // matches the brief gait-stumble the prompt asks for (~0.3s)

/** Small settle (m) layered on top of the side-roll so the rolled flank rests ON
 *  the grass rather than floating. The ~77° roll about the feet-origin already does
 *  most of the lowering (body center drops as cos(roll)); this is just the fine
 *  rest offset per species silhouette. Origin is at the feet — keep these SMALL or
 *  the body sinks under the terrain. */
export const LYING_DROP = { deer: 0.18, wolf: 0.08, hare: 0.0, bison: 0.16 } as const;
export type CritterKind = keyof typeof LYING_DROP;

/**
 * Advance one carcass a frame. Folds the species body, drops + rolls the GROUP to
 * lying height, and — if it died with momentum — pitches forward and slides a short
 * way along its heading before settling. deadT is the single clock (already on
 * Critter, set to 0 at the moment of death on both host and guest).
 *
 * @param baseY terrain height under the carcass — the y the group rests at. We SET
 *   group.position.y absolutely (baseY - settle); never decrement, or repeated
 *   frames sink the body underground.
 * @param drop fine rest-settle for this species (LYING_DROP[kind]); small.
 * @param momentum 0..1 how fast it was moving when killed (forward tumble + slide).
 */
export function carcassFall(
  c: Critter, group: THREE.Object3D, body: DeathPosable, dt: number,
  baseY: number, drop: number, momentum: number,
): void {
  c.deadT += dt;
  c.speed01 = 0;
  const t = c.deadT;
  const collapse = sstep(clamp(t / COLLAPSE_S, 0, 1), 0, 1); // eased 0→1 buckle
  // Deterministic roll side + slight forward tumble, scaled by how fast it fell.
  const side = Math.sin(c.phase * 1.7) >= 0 ? 1 : -1;
  // One or two diminishing kicks AFTER the body hits the ground.
  let kick = 0;
  if (t > COLLAPSE_S && t < KICK_END_S) {
    const kt = (t - COLLAPSE_S) / (KICK_END_S - COLLAPSE_S); // 0→1
    kick = Math.sin(kt * Math.PI * 3.2) * (1 - kt) * (1 - kt); // 2 throes, fading
  }
  body.poseDeath(collapse, kick, side);

  // GROUP transform: keep terrain pitch fading out, roll onto the side, drop to the
  // ground, and carry a brief momentum slide forward along the original heading.
  const roll = (Math.PI / 2 * 0.86) * side; // ~77°, lands on the flank not flat-back
  const slidePhase = sstep(clamp(t / 0.55, 0, 1), 0, 1); // slide finishes fast
  const slide = momentum * 1.05 * slidePhase; // up to ~1 m forward at full speed
  const pitchFwd = momentum * 0.5 * (collapse * (1 - 0.5 * sstep(t, 0.55, 1.1))); // nose-dive then ease
  group.position.x = c.x + Math.sin(c.yaw) * slide;
  group.position.z = c.z + Math.cos(c.yaw) * slide;
  group.rotation.set(c.pitch * (1 - collapse) + pitchFwd, c.yaw, roll * collapse);
  group.position.y = baseY - drop * collapse; // absolute — re-set each frame, no sink
}

/**
 * Decay the flinch timer and feed the live-hit reaction to the body this frame.
 * Returns the additive yaw nudge (rad) the caller may fold into steering — a hit
 * shoves the animal a hair off its line. Call AFTER the species update() so the
 * flinch lays on top of the gait. No-op (and returns 0) when flinchT <= 0.
 */
export function applyFlinch(
  c: Critter, body: DeathPosable, dt: number, impactDirX: number,
): number {
  if (c.flinchT <= 0) return 0;
  c.flinchT = Math.max(0, c.flinchT - dt);
  const amt = sstep(clamp(c.flinchT / FLINCH_S, 0, 1), 0, 1); // 1 at impact → 0
  // Quick jerk-and-settle envelope: snap, then damped wobble.
  const env = amt * Math.cos((1 - amt) * Math.PI * 2.5);
  body.poseFlinch(amt, impactDirX);
  return env * 0.12 * Math.sign(impactDirX || 1);
}

/** Stamp a flinch on a critter when a non-lethal hit lands. dur defaults to the
 *  standard ~0.34 s window. Local-only field — never goes on the wire. */
export function startFlinch(c: Critter, dur = FLINCH_S): void {
  c.flinchT = Math.max(c.flinchT, dur);
}
