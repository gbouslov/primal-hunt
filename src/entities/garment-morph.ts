import * as THREE from 'three';
import { jag, bone, wpos, attach, alongBone } from './garment-geo';
import { furMat } from './garment-textures';
import {
  browRidge, foreheadSlope, muzzle, midFace, occipitalBun, mandible,
} from './garment-skull';

// Species-morph extensions (consumed by src/entities/species-morph.ts).
// Both builders read CURRENT world transforms, so the caller MUST invoke them
// while the rig sits at neutral scale (group.scale === 1,1,1); SpeciesMorph
// then applies the per-rung stature scale, and these parts scale with the body.

/** Inflated fur cylinder hugging a bone segment — body hair, not clothing. */
const furShell = (
  root: THREE.Object3D, from: string, to: string, r: number, mat: THREE.Material,
): THREE.Mesh | null => {
  const a = bone(root, from);
  const b = bone(root, to);
  if (!a || !b) return null;
  const pa = wpos(a);
  const pb = wpos(b);
  const mid = pa.clone().lerp(pb, 0.5);
  const geo = jag(new THREE.CylinderGeometry(r, r * 1.05, pa.distanceTo(pb) * 0.94, 10, 2, true), 0.012);
  return attach(a, geo, mat, mid, alongBone(pa, pb));
};

/**
 * Body-hair fur shells whose extent follows ladder `furCoverage` (1 = full
 * pelt, 0 = bare). Returns the meshes added so the caller can remove them.
 */
export const addFurShells = (
  root: THREE.Object3D, coverage: number, toneHex = '#5c4631',
): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  if (coverage <= 0.02) return out;
  const mat = furMat(toneHex);
  const push = (m: THREE.Mesh | null): void => { if (m) out.push(m); };

  if (coverage > 0.6) { // legs — only the hairiest rungs keep a full pelt
    push(furShell(root, 'LeftUpLeg', 'LeftLeg', 0.085, mat));
    push(furShell(root, 'RightUpLeg', 'RightLeg', 0.085, mat));
    push(furShell(root, 'LeftLeg', 'LeftFoot', 0.062, mat));
    push(furShell(root, 'RightLeg', 'RightFoot', 0.062, mat));
  }
  if (coverage > 0.65) { // forearms
    push(furShell(root, 'LeftForeArm', 'LeftHand', 0.052, mat));
    push(furShell(root, 'RightForeArm', 'RightHand', 0.052, mat));
  }
  if (coverage > 0.3) { // upper arms / shoulders
    push(furShell(root, 'LeftArm', 'LeftForeArm', 0.06, mat));
    push(furShell(root, 'RightArm', 'RightForeArm', 0.06, mat));
  }
  if (coverage > 0.45) { // chest + back torso shell
    const spine1 = bone(root, 'Spine1');
    const neck = bone(root, 'Neck');
    const hips = bone(root, 'Hips');
    const armL = bone(root, 'LeftArm');
    const armR = bone(root, 'RightArm');
    if (spine1 && neck && hips && armL && armR) {
      const shoulderW = wpos(armL).distanceTo(wpos(armR)) / 2;
      const hipP = wpos(hips);
      const h = (wpos(neck).y - hipP.y) * 0.78;
      const geo = new THREE.CylinderGeometry(shoulderW * 0.92, shoulderW * 0.78, h, 16, 3, true);
      geo.scale(1, 1, 0.86);
      push(attach(spine1, jag(geo, 0.014), mat, wpos(spine1).setY(hipP.y + h * 0.55)));
    }
  }
  if (coverage > 0.8) { // neck/scalp ruff for the most archaic rungs
    const head = bone(root, 'Head');
    if (head) {
      const ruff = new THREE.SphereGeometry(0.12, 12, 8, 0, Math.PI * 2, Math.PI * 0.35, Math.PI * 0.5);
      push(attach(head, jag(ruff, 0.01), mat, wpos(head).add(new THREE.Vector3(0, -0.02, -0.02))));
    }
  }
  return out;
};

/**
 * Per-species cranial profile, keyed by the exact preset `primitiveness` value
 * (afarensis 1.0 / neanderthal 0.85 / erectus 0.6 / heidelbergensis 0.5;
 * sapiens 0.0 is the no-op rung). Five hand-tuned skulls — NOT a formula —
 * because the species differ in shape, not just intensity (Neanderthal is the
 * MOST robust yet not the most primitive). Each form is a rounded, jagged,
 * skin-blended shell, never a clean box; all sit ABOVE / around the eyeline.
 */
interface SkullProfile {
  brow: { project: number; thick: number; arch: number; up: number };
  forehead: number;          // 0 = none(vertical) .. 1 = strong slope-back
  muzzle: number;            // prognathic sub-nasal jut (0 = none)
  midFace: { project: number; wide: number } | null; // Neanderthal mid-face
  bun: number;               // occipital bun radius (0 = none)
  jaw: { width: number; chin: number; drop: number }; // chin<0 = receding
}

const SKULLS: { key: number; p: SkullProfile }[] = [
  // afarensis — small low cranium, heavy hooding brow, strong muzzle, sloping brow
  { key: 1.0, p: {
    brow: { project: 0.02, thick: 0.012, arch: 0, up: 0.1 }, forehead: 0.95,
    muzzle: 0.045, midFace: null, bun: 0, jaw: { width: 1.0, chin: 0.003, drop: -0.052 },
  } },
  // erectus — strong CONTINUOUS brow bar, low flat forehead, some prognathism
  { key: 0.6, p: {
    brow: { project: 0.022, thick: 0.012, arch: 0, up: 0.102 }, forehead: 0.7,
    muzzle: 0.025, midFace: null, bun: 0, jaw: { width: 1.05, chin: 0.005, drop: -0.05 },
  } },
  // heidelbergensis — tall broad face, heavy but FLATTER brow, big jaw
  { key: 0.5, p: {
    brow: { project: 0.018, thick: 0.011, arch: 0, up: 0.105 }, forehead: 0.45,
    muzzle: 0.01, midFace: null, bun: 0, jaw: { width: 1.18, chin: 0.009, drop: -0.052 },
  } },
  // neanderthal — STRONGEST: double-arched brow, mid-face projection, occipital
  // bun, wide nose, robust jaw, RECEDING chin
  { key: 0.85, p: {
    brow: { project: 0.026, thick: 0.013, arch: 1, up: 0.104 }, forehead: 0.35,
    muzzle: 0, midFace: { project: 0.022, wide: 0.4 }, bun: 0.055,
    jaw: { width: 1.2, chin: -0.005, drop: -0.058 },
  } },
];

const profileFor = (primitiveness: number): SkullProfile | null => {
  let best = SKULLS[0];
  let bestD = Infinity;
  for (const s of SKULLS) {
    const d = Math.abs(s.key - primitiveness);
    if (d < bestD) { bestD = d; best = s; }
  }
  return bestD < 0.08 ? best.p : null; // no match (e.g. sapiens 0.0) -> no-op
};

/**
 * Adds per-species cranial character (brow ridge, forehead slope, muzzle / mid-
 * face projection, occipital bun, mandible) onto the Head bone. `primitiveness`
 * selects the species profile; `skinHex` tints the flesh material so the forms
 * read as continuations of the face, not glued-on boxes. sapiens (primitiveness
 * ~0) no-ops, which is correct — a modern flat brow + vertical forehead needs no
 * additive geometry. Returns added meshes for disposal.
 */
export const addHeadCharacter = (
  root: THREE.Object3D, primitiveness: number, skinHex = '#9d7355', furHex = '#4a3526',
): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  const head = bone(root, 'Head');
  if (!head || primitiveness <= 0.02) return out;
  const prof = profileFor(primitiveness);
  if (!prof) return out;
  const hp = wpos(head);
  const hq = head.getWorldQuaternion(new THREE.Quaternion());
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(hq);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(hq);
  // flesh material close to the SSS skin tone so added forms blend in. Warm,
  // matte-ish, with a faint sheen — a flesh continuation, not a flat panel.
  const flesh = new THREE.MeshStandardMaterial({
    color: skinHex, roughness: 0.78, metalness: 0,
  });

  // local-frame placement helper: forms are built in head-local space, then
  // positioned at hp + fwd*z + up*y and oriented with the head.
  const place = (m: THREE.Mesh, fz: number, uy: number, tilt = 0): void => {
    m.position.copy(hp).addScaledVector(fwd, fz).addScaledVector(up, uy);
    m.quaternion.copy(hq);
    if (tilt) m.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), tilt));
    m.castShadow = true;
    head.attach(m);
    out.push(m);
  };

  // brow ridge — sits ABOVE the eyeline (up >= 0.10), hoods slightly forward,
  // never a +Z shelf in front of the eyes.
  const b = prof.brow;
  const browM = browRidge(b.project, b.thick, b.arch, flesh);
  place(browM, 0.062, b.up, 0.08);

  // forehead slope/fill above the brow (archaic = receding; flatter rungs less)
  if (prof.forehead > 0.05) {
    const fh = foreheadSlope(prof.forehead, flesh);
    place(fh, 0.022, 0.13, 0.1);
  }

  // mid-face projection (Neanderthal) OR prognathic muzzle (archaic rungs)
  if (prof.midFace) {
    const mf = midFace(prof.midFace.project, prof.midFace.wide, flesh);
    place(mf, 0.05, 0.018);
  } else if (prof.muzzle > 0) {
    const mz = muzzle(prof.muzzle, flesh);
    place(mz, 0.056, -0.03);
  }

  // occipital bun — rounded bulge at the BACK of the skull (Neanderthal)
  if (prof.bun > 0) {
    const bun = occipitalBun(prof.bun, flesh);
    place(bun, -0.078, 0.042);
  }

  // robust mandible — receding chin for Neanderthal, defined for the rest
  const j = prof.jaw;
  const jaw = mandible(j.width, j.chin, flesh);
  place(jaw, 0.046, j.drop);

  if (primitiveness > 0.5) { // low receding fur skull-cap (smaller-cranium read)
    const cap = new THREE.SphereGeometry(0.1, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.62);
    cap.scale(1.02, 0.95, 1.12);
    const capMesh = new THREE.Mesh(jag(cap, 0.008), furMat(furHex));
    place(capMesh, -0.02, 0.04);
  }
  return out;
};
