import * as THREE from 'three';
import { jag } from './garment-geo';
import { skullFleshMaterial } from './skin-material';

// Anatomical cranial-form helpers for addHeadCharacter (garment-morph.ts).
// Every form is a ROUNDED, jagged primitive built in HEAD-LOCAL space (origin =
// head bone, +Z forward / +Y up, the same frame the rig eyes live in at
// ±0.03 / up 0.088 / fwd 0.082). The caller attaches them straight onto the
// Head bone, so we work in local coords and never touch world transforms.
//
// Design rules that keep these reading as flesh, not glued-on boxes:
//  - curved cross-sections (lathe / sphere wedges), never a flat slab face;
//  - heavy per-vertex jag so the silhouette is organic;
//  - brow band sits at up >= 0.10 (ABOVE the eyeline) and is shallow in +Z so it
//    never forms a shelf in front of the eyes (the old "glasses" bug);
//  - widths/heights anchored to the eye spacing (±0.03) so forms frame the face.

export interface SkullMat { flesh: THREE.Material; }

// Re-export so callers can build the shared SSS-matching flesh material directly.
export { skullFleshMaterial } from './skin-material';

/**
 * Resolve whatever `mat` the caller passed into the SHARED SSS skull material
 * matching the face. addHeadCharacter (garment-morph.ts) hands us a plain matte
 * MeshStandardMaterial tinted by the skin hex; we read that tint and swap to the
 * pore-normal + SSS physical material keyed by it, so the brow/jaw/cheek forms
 * blend seamlessly with the SSS face at close range instead of reading matte-flat.
 * Already-physical materials (an explicit skullFleshMaterial pass) are used as-is.
 * One shared material per tone (cached upstream) — no per-instance materials.
 */
const skull = (mat: THREE.Material): THREE.Material => {
  if ((mat as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) return mat;
  const col = (mat as THREE.MeshStandardMaterial).color;
  const hex = col ? `#${col.getHexString()}` : '#9d7355';
  return skullFleshMaterial(hex);
};

/**
 * Supraorbital brow ridge — a curved horizontal bar following the orbital arc,
 * built from a low-segment torus slice (so its front face is convex like a real
 * browbone, not a flat box). Bowed slightly down at the temples. `project` pulls
 * it forward over the eyes; `thick` sets vertical height; `arch` lifts the centre
 * for the double-arched (per-orbit) neanderthal look when > 0.
 */
export const browRidge = (
  project: number, thick: number, arch: number, mat: THREE.Material,
): THREE.Mesh => {
  // a shallow torus arc spanning the two orbits (eyes are at ±0.03 X)
  const geo = new THREE.TorusGeometry(0.04, thick, 6, 18, Math.PI * 1.05);
  // squash front-back so the ring becomes a forward-bulging BAR, not a donut
  geo.scale(1, 0.55, project / 0.026);
  // rotate so the arc opens DOWNWARD (brows hood over the eyes)
  geo.rotateZ(Math.PI);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    // double-arch: dip the bridge of the nose between the two orbital bulges
    const dip = arch * Math.max(0, 1 - Math.abs(x) / 0.018) * 0.009;
    p.setY(i, p.getY(i) - dip);
    // pull temples (outer X) slightly back so the ridge wraps the skull
    p.setZ(i, p.getZ(i) - Math.abs(x) * 0.4);
  }
  jag(geo, 0.003);
  return new THREE.Mesh(geo, skull(mat));
};

/**
 * Sloping / low-flat forehead fill — a thin curved shell capping the area above
 * the brow. `recline` (0 vertical .. 1 strongly sloped-back) tilts it; archaic
 * rungs slope back from the brow, sapiens stays near-vertical (small / no fill).
 */
export const foreheadSlope = (
  recline: number, mat: THREE.Material,
): THREE.Mesh => {
  const geo = new THREE.SphereGeometry(0.05, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
  geo.scale(1.0, 0.42 + recline * 0.22, 0.5);
  jag(geo, 0.0035);
  const m = new THREE.Mesh(geo, skull(mat));
  m.rotation.x = recline * 0.55; // tip the cap backward for the sloping read
  return m;
};

/**
 * Prognathic muzzle — the forward-thrust lower face (sub-nasal jut) of the
 * archaic rungs. A rounded wedge that bulges +Z below the nose, tapering to the
 * cheeks. `project` = how far it juts; `drop` = how low it sits.
 */
export const muzzle = (project: number, mat: THREE.Material): THREE.Mesh => {
  const geo = new THREE.SphereGeometry(0.036, 12, 9);
  geo.scale(0.9, 0.62, 0.55 + project / 0.06);
  // flatten the back half (it fuses into the face, only the front bulges out)
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getZ(i) < 0) p.setZ(i, p.getZ(i) * 0.2);
  jag(geo, 0.0035);
  return new THREE.Mesh(geo, skull(mat));
};

/**
 * Mid-face projection (Neanderthal hallmark): the whole central face — nasal
 * region + cheeks — pulled forward, with a wide nose bulge. A broad rounded
 * shell sitting between brow and mouth. `project` pulls it +Z, `wide` flares the
 * cheek width.
 */
export const midFace = (project: number, wide: number, mat: THREE.Material): THREE.Mesh => {
  // a SHALLOW wide shell hugging the central face, only the front cap bulges out
  const geo = new THREE.SphereGeometry(0.044, 14, 10, 0, Math.PI * 2, Math.PI * 0.16, Math.PI * 0.5);
  geo.scale(0.78 + wide * 0.22, 0.7, 0.42 + project / 0.06);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (p.getZ(i) < 0) p.setZ(i, p.getZ(i) * 0.18); // fuse the back into the face
    // central nasal bulge: push the near-centre verts forward a touch more
    const cx = 1 - Math.min(1, Math.abs(p.getX(i)) / 0.026);
    if (p.getZ(i) > 0) p.setZ(i, p.getZ(i) + cx * 0.006);
  }
  jag(geo, 0.0035);
  return new THREE.Mesh(geo, skull(mat));
};

/**
 * Occipital bun — the rounded bulge at the BACK of the Neanderthal skull. A
 * squashed sphere wedge that protrudes -Z behind the cranium. `size` scales it.
 */
export const occipitalBun = (size: number, mat: THREE.Material): THREE.Mesh => {
  const geo = new THREE.SphereGeometry(size, 12, 9);
  geo.scale(1.15, 0.92, 0.85);
  jag(geo, 0.006);
  return new THREE.Mesh(geo, skull(mat));
};

/**
 * Mandible / jaw — a rounded robust lower-jaw shell hugging the chin line.
 * `width` flares the gonial angle (robust = wide), `chin` projects the chin
 * point forward (sapiens = defined +; neanderthal = receding, pass <= 0).
 */
export const mandible = (width: number, chin: number, mat: THREE.Material): THREE.Mesh => {
  // lower band only — a shallow U-shaped jaw shell hugging the chin/gonial line
  const geo = new THREE.SphereGeometry(0.044, 14, 9, 0, Math.PI * 2, Math.PI * 0.42, Math.PI * 0.5);
  geo.scale(width * 0.92, 0.78, 0.66);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const front = Math.max(0, p.getZ(i)) / 0.044;
    const centre = 1 - Math.min(1, Math.abs(p.getX(i)) / 0.026);
    // chin point: push the lower-front-centre forward (or pull back if receding)
    if (p.getY(i) < 0) p.setZ(i, p.getZ(i) + front * centre * chin);
    if (p.getZ(i) < 0) p.setZ(i, p.getZ(i) * 0.25); // fuse the back into the face
  }
  jag(geo, 0.0035);
  return new THREE.Mesh(geo, skull(mat));
};
