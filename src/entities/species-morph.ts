import * as THREE from 'three';
import type { RealisticAvatar } from './realistic-avatar';
import { clampRung, rungData } from '../game/species-ladder';
import { addFurShells, addHeadCharacter } from './garments';

/**
 * SpeciesMorph — makes the FIVE hominin rungs VISIBLY distinct on a single
 * RealisticAvatar so "others SEE your rung at a glance" (EVOLUTION-MODE canon).
 *
 * Each rung is HAND-TUNED via a per-species preset table (PRESETS below), not a
 * formula interpolated across rungs — five species, five deliberate looks:
 *   1 afarensis       — SHORTEST + slimmest, full fur, deepest stoop, archaic skull
 *   2 erectus         — TALL + lean (first striding runner), sparse fur, slight stoop
 *   3 heidelbergensis — TALLEST + broad, trace fur, heavy brow, upright
 *   4 neanderthal     — SHORT but WIDEST (barrel chest 1.22×), NO fur, upright-heavy
 *   5 sapiens         — medium + lean modern baseline, hairless, modern skull
 *
 * STATURE IS VISUAL-ONLY. The lineup/3rd-person silhouette is driven by a
 * per-species `statureMul` × `breadth` applied to `group.scale` here; the
 * GAMEPLAY camera eye height + PvP hitbox come from ladder `heightScale` in
 * species-profile.ts/controls.ts and are NOT touched by this file. That lets us
 * push the silhouette spread far wider than the (gameplay-constrained) ladder
 * eye heights — afarensis can read truly small and neander truly barrel-wide
 * without making the afarensis camera unplayably low or the neander hitbox huge.
 *
 * Four layered techniques, all composed from OUTSIDE realistic-avatar.ts (the
 * one exception is its `onAfterUpdate` hook, used here for per-frame stoop):
 *   1. Stature   — whole-`group` scale from ladder `heightScale` + X/Z breadth
 *                  for the stocky rungs (Neanderthal/Denisovan). Whole-model
 *                  scale is skinning-safe (FACTS.md); no bone-level scaling.
 *   2. Stoop     — additive forward bend on Spine/Neck (+ arms swung forward),
 *                  layered on top of the clip pose EVERY frame via onAfterUpdate.
 *   3. Fur       — bone-parented fur shells whose coverage follows ladder
 *                  `furCoverage` (full pelt rung 1 -> bare rung 10). garments.ts.
 *   4. Head      — brow-ridge + jaw + receding fur cap, scaled by rung
 *                  ("primitiveness" 1 at rung 1, gone by rung 10). garments.ts.
 *
 * Apply once per rung change; transition() tweens stature + stoop over time
 * (fur/head swap discretely at the start of the tween).
 */
export class SpeciesMorph {
  /** Set a rung instantly (rebuilds fur/head, snaps stature + stoop). */
  static apply(avatar: RealisticAvatar, rung: number): void {
    const r = clampRung(rung);
    const prev = STATE.get(avatar);
    if (prev) disposeParts(prev.parts);

    const parts = buildAtNeutralScale(avatar, r);
    const scale = scaleFor(r);
    const stoop = stoopFor(r);
    const state: MorphState = {
      rung: r, parts, bones: collectBones(avatar),
      fromScale: scale.clone(), toScale: scale.clone(), curScale: scale.clone(),
      fromStoop: stoop, toStoop: stoop, curStoop: stoop,
      t: 0, dur: 0,
    };
    STATE.set(avatar, state);
    avatar.group.scale.copy(scale);
    avatar.onAfterUpdate = (dt) => step(avatar, state, dt);
  }

  /** Tween from one rung to another over `duration` seconds (stature + stoop
   *  animate; fur/head are rebuilt for the destination rung up-front). */
  static transition(avatar: RealisticAvatar, fromRung: number, toRung: number, duration: number): void {
    const to = clampRung(toRung);
    let state = STATE.get(avatar);
    if (!state) {
      this.apply(avatar, fromRung);
      state = STATE.get(avatar)!;
    }
    const savedScale = state.curScale.clone();
    disposeParts(state.parts);
    state.parts = buildAtNeutralScale(avatar, to);
    avatar.group.scale.copy(savedScale);

    state.fromScale.copy(state.curScale);
    state.toScale.copy(scaleFor(to));
    state.fromStoop = state.curStoop;
    state.toStoop = stoopFor(to);
    state.rung = to;
    state.bones = collectBones(avatar);
    state.t = 0;
    state.dur = Math.max(0.0001, duration);
  }

  /** Detach the morph from an avatar (stops the per-frame hook, frees parts). */
  static clear(avatar: RealisticAvatar): void {
    const state = STATE.get(avatar);
    if (!state) return;
    disposeParts(state.parts);
    avatar.onAfterUpdate = null;
    avatar.group.scale.set(1, 1, 1);
    STATE.delete(avatar);
  }
}

// --- internals -------------------------------------------------------------

interface MorphState {
  rung: number;
  parts: THREE.Object3D[];
  bones: Map<string, THREE.Object3D>;
  fromScale: THREE.Vector3; toScale: THREE.Vector3; curScale: THREE.Vector3;
  fromStoop: number; toStoop: number; curStoop: number;
  t: number; dur: number;
}

const lerp = THREE.MathUtils.lerp;
const sm = (t: number): number => t * t * (3 - 2 * t);

const STATE = new WeakMap<RealisticAvatar, MorphState>();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _qd = new THREE.Quaternion();
const _right = new THREE.Vector3();

/** Per-species hand-tuned morph preset (keyed by rung).
 *  `statureMul` — VISUAL height multiplier on top of ladder `heightScale` so the
 *    silhouette spread is wider than the (gameplay-constrained) eye heights. The
 *    EFFECTIVE visual body height = ladder.heightScale × statureMul:
 *      afarensis 0.62×1.26≈0.78 (shortest)   erectus 0.97×1.04≈1.01 (tall-lean)
 *      heidel    1.03×1.10≈1.13 (TALLEST)     neander 0.976×0.95≈0.93 (short)
 *      sapiens   1.047×0.955≈1.00 (baseline). Range stays ~0.78..1.13 — believable
 *    humans, no dwarf, no giant. Gameplay eye height is untouched (ladder-sourced).
 *  `stoopMul` — per-species multiplier on the ladder `stoop` (extra visual hunch
 *    for the ape-ish/striding rungs without changing camera stoop feel).
 *  `breadth` scales X/Z on top of stature (barrel chest); `primitiveness` drives
 *  garments.ts head character (brow ridge + prognathic jaw + receding fur cap),
 *  0 = modern. Fur coverage stays sourced from the ladder so feel/visual agree. */
type MorphPreset = {
  statureMul: number; breadth: number; stoopMul: number;
  primitiveness: number; furTone: string; furHead: string; skin: string;
};
const PRESETS: Record<number, MorphPreset> = {
  // afarensis — shortest, slimmest, deepest stoop (most ape-like posture)
  1: { statureMul: 1.26, breadth: 0.92, stoopMul: 1.0, primitiveness: 1.0, furTone: '#5c4631', furHead: '#4a3526', skin: '#8a6a4c' },
  // erectus — first tall striding runner: tall + lean, carries forward hunch
  2: { statureMul: 1.04, breadth: 0.95, stoopMul: 1.5, primitiveness: 0.6, furTone: '#5f4a33', furHead: '#4d3829', skin: '#996f4f' },
  // heidelbergensis — TALLEST + broad-shouldered, fully upright
  3: { statureMul: 1.10, breadth: 1.12, stoopMul: 0.0, primitiveness: 0.5, furTone: '#675039', furHead: '#52402d', skin: '#a87c58' },
  // neanderthal — SHORT but WIDEST (barrel chest), upright-but-heavy
  4: { statureMul: 0.95, breadth: 1.22, stoopMul: 0.3, primitiveness: 0.85, furTone: '#6b5236', furHead: '#574029', skin: '#b48a64' },
  // sapiens — medium, lean modern baseline, upright
  5: { statureMul: 0.955, breadth: 1.0, stoopMul: 0.0, primitiveness: 0.0, furTone: '#6c543a', furHead: '#4a3526', skin: '#9d7355' },
};
const presetFor = (rung: number): MorphPreset => PRESETS[clampRung(rung)];

/** Forward-bend radians per bone at stoop=1; spine forward (+), arms/gaze (-). */
const STOOP_BONES: readonly [string, number][] = [
  ['Spine', 0.18], ['Spine1', 0.16], ['Spine2', 0.12],
  ['Neck', 0.1], ['Head', -0.16],
  ['LeftArm', -0.22], ['RightArm', -0.22],
];

const scaleFor = (rung: number): THREE.Vector3 => {
  const p = presetFor(rung);
  const h = rungData(clampRung(rung)).heightScale * p.statureMul; // VISUAL height only
  const b = p.breadth;
  return new THREE.Vector3(h * b, h, h * b);
};

/** Per-species VISUAL stoop = ladder stoop × preset stoopMul (camera stoop in
 *  species-profile.ts still uses the raw ladder stoop — this is silhouette-only). */
const stoopFor = (rung: number): number =>
  rungData(clampRung(rung)).stoop * presetFor(rung).stoopMul;

/** Build fur + head parts with the rig at neutral scale so they stay
 *  proportional once the per-rung stature scale is applied. */
const buildAtNeutralScale = (avatar: RealisticAvatar, rung: number): THREE.Object3D[] => {
  const saved = avatar.group.scale.clone();
  avatar.group.scale.set(1, 1, 1);
  avatar.group.updateMatrixWorld(true);
  const root = avatar.group;
  const d = rungData(clampRung(rung));
  const p = presetFor(rung);
  const parts: THREE.Object3D[] = [
    ...addFurShells(root, d.furCoverage, p.furTone),
    ...addHeadCharacter(root, p.primitiveness, p.skin, p.furHead),
  ];
  avatar.group.scale.copy(saved);
  return parts;
};

const collectBones = (avatar: RealisticAvatar): Map<string, THREE.Object3D> => {
  const m = new Map<string, THREE.Object3D>();
  for (const [name] of STOOP_BONES) {
    const b = avatar.group.getObjectByName(name);
    if (b) m.set(name, b);
  }
  return m;
};

const disposeParts = (parts: THREE.Object3D[]): void => {
  for (const p of parts) {
    p.parent?.remove(p);
    (p as THREE.Mesh).geometry?.dispose();
  }
};

/** World-axis additive bone rotation — robust to the rig's joint orientations
 *  (same construction as RealisticAvatar.rotateBoneWorld). */
const rotateWorld = (b: THREE.Object3D | undefined, axis: THREE.Vector3, angle: number): void => {
  if (!b?.parent || angle === 0) return;
  const pq = b.parent.getWorldQuaternion(_q1);
  const q = _q2.setFromAxisAngle(axis, angle);
  const delta = _qd.copy(pq).invert().multiply(q).multiply(pq);
  b.quaternion.premultiply(delta);
  b.updateMatrixWorld(true);
};

/** Per-frame: advance the tween, write stature scale, layer the stoop pose. */
const step = (avatar: RealisticAvatar, state: MorphState, dt: number): void => {
  if (state.dur > 0) {
    state.t = Math.min(state.dur, state.t + dt);
    const k = sm(state.t / state.dur);
    state.curStoop = lerp(state.fromStoop, state.toStoop, k);
    state.curScale.lerpVectors(state.fromScale, state.toScale, k);
    if (state.t >= state.dur) state.dur = 0;
  }
  avatar.group.scale.copy(state.curScale);

  if (state.curStoop > 0.001) {
    const right = _right.set(1, 0, 0).applyQuaternion(avatar.group.getWorldQuaternion(_q1)).clone();
    for (const [name, k] of STOOP_BONES) rotateWorld(state.bones.get(name), right, k * state.curStoop);
  }
};
