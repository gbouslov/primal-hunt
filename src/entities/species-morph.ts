import * as THREE from 'three';
import type { RealisticAvatar } from './realistic-avatar';
import { clampRung, rungData } from '../game/species-ladder';
import { addFurShells, addHeadCharacter } from './garments';

/**
 * SpeciesMorph — makes the 11 hominin rungs VISIBLY distinct on a single
 * RealisticAvatar so "others SEE your rung at a glance" (EVOLUTION-MODE canon).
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
    const stoop = rungData(r).stoop;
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
    state.toStoop = rungData(to).stoop;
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

/** Extra breadth (X/Z) for the cold-adapted, barrel-chested rungs. */
const BREADTH: Record<number, number> = { 7: 1.13, 8: 1.1 };

/** Forward-bend radians per bone at stoop=1; spine forward (+), arms/gaze (-). */
const STOOP_BONES: readonly [string, number][] = [
  ['Spine', 0.18], ['Spine1', 0.16], ['Spine2', 0.12],
  ['Neck', 0.1], ['Head', -0.16],
  ['LeftArm', -0.22], ['RightArm', -0.22],
];

const scaleFor = (rung: number): THREE.Vector3 => {
  const h = rungData(clampRung(rung)).heightScale;
  const b = BREADTH[rung] ?? 1;
  return new THREE.Vector3(h * b, h, h * b);
};

/** Build fur + head parts with the rig at neutral scale so they stay
 *  proportional once the per-rung stature scale is applied. */
const buildAtNeutralScale = (avatar: RealisticAvatar, rung: number): THREE.Object3D[] => {
  const saved = avatar.group.scale.clone();
  avatar.group.scale.set(1, 1, 1);
  avatar.group.updateMatrixWorld(true);
  const root = avatar.group;
  const d = rungData(clampRung(rung));
  const prim = THREE.MathUtils.clamp((10 - rung) / 9, 0, 1);
  const parts: THREE.Object3D[] = [
    ...addFurShells(root, d.furCoverage),
    ...addHeadCharacter(root, prim),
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
