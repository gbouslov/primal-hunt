import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Shared geometry helpers for the caveman garment + species-morph builders.
// Split out of garments.ts to keep both that file and garment-morph.ts under the
// 300-line budget. Pure functions; no module state.

/** Per-vertex random jitter — breaks the clean primitive read into rough hide. */
export const jag = (geo: THREE.BufferGeometry, amp: number): THREE.BufferGeometry => {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    p.setXYZ(
      i,
      p.getX(i) + (Math.random() - 0.5) * amp,
      p.getY(i) + (Math.random() - 0.5) * amp,
      p.getZ(i) + (Math.random() - 0.5) * amp,
    );
  }
  geo.computeVertexNormals();
  return geo;
};

/**
 * Ragged hem: pushes the BOTTOM ring of an open cylinder down by random amounts
 * so the garment edge tears into hanging tongues of hide instead of a clean line.
 * Operates on the geometry's lowest-Y vertices (the open bottom rim).
 */
export const raggedHem = (geo: THREE.BufferGeometry, depth: number): THREE.BufferGeometry => {
  const p = geo.attributes.position;
  let minY = Infinity;
  for (let i = 0; i < p.count; i++) minY = Math.min(minY, p.getY(i));
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) - minY < 1e-3) p.setY(i, p.getY(i) - Math.random() * depth);
  }
  geo.computeVertexNormals();
  return geo;
};

export const bone = (root: THREE.Object3D, name: string): THREE.Object3D | null =>
  root.getObjectByName(name) ?? null;

export const wpos = (o: THREE.Object3D): THREE.Vector3 => o.getWorldPosition(new THREE.Vector3());

/** Mesh placed at a clone-space point, then bone-parented keeping transform. */
export const attach = (
  parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material,
  at: THREE.Vector3, quat?: THREE.Quaternion,
): THREE.Mesh => {
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(at);
  if (quat) m.quaternion.copy(quat);
  m.castShadow = true;
  parent.attach(m);
  return m;
};

export const alongBone = (a: THREE.Vector3, b: THREE.Vector3): THREE.Quaternion =>
  new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize(),
  );

export const wrapLimb = (
  root: THREE.Object3D, from: string, to: string, r: number, mat: THREE.Material,
): void => {
  const a = bone(root, from);
  const b = bone(root, to);
  if (!a || !b) return;
  const pa = wpos(a);
  const pb = wpos(b);
  const len = pa.distanceTo(pb);
  const mid = pa.clone().lerp(pb, 0.55);
  const geo = jag(new THREE.CylinderGeometry(r, r * 1.12, len * 0.62, 10, 2, true), 0.006);
  attach(a, geo, mat, mid, alongBone(pa, pb));
};

/**
 * Bound-hide BOOT covering the whole shin + foot — a fat tapered cylinder wrapping
 * the lower leg (flared wide at the calf, snug at the ankle) plus a stubby foot
 * cap, with two cross-lashing rings. Buries the RPM sneaker form so the foot reads
 * as wrapped Ice-Age hide rather than a modern shoe.
 */
export const hideBoot = (
  root: THREE.Object3D, leg: string, foot: string, mat: THREE.Material, lash: THREE.Material,
): void => {
  const a = bone(root, leg);
  const b = bone(root, foot);
  if (!a || !b) return;
  const pa = wpos(a);
  const pb = wpos(b);
  const len = pa.distanceTo(pb);
  const q = alongBone(pa, pb);
  // shin wrap — covers nearly the whole shin, flared at the calf top, snug at ankle
  const shin = jag(new THREE.CylinderGeometry(0.082, 0.058, len * 1.04, 12, 3, true), 0.008);
  raggedHem(shin, 0.035); // torn upper hide rim flopping over the calf
  attach(a, shin, mat, pa.clone().lerp(pb, 0.46), q);
  // foot cap — a bulky rounded hide bundle around the ankle/foot, killing the toe box
  const footCap = jag(new THREE.SphereGeometry(0.075, 12, 9), 0.01);
  footCap.scale(1.0, 0.78, 1.45); // longer front-back than tall, like a wrapped foot
  attach(b, footCap, mat, pb.clone().add(new THREE.Vector3(0, -0.012, 0.028)), q);
  // two lashing rings binding the wrap
  for (const t of [0.34, 0.66]) {
    const ring = new THREE.TorusGeometry(0.07 - t * 0.018, 0.009, 6, 16);
    attach(a, ring, lash, pa.clone().lerp(pb, t), q);
  }
};

/** Bone-tooth necklace: a dark cord ring + three hanging tooth cones, spine2-tied. */
export const boneNecklace = (spine2: THREE.Object3D, neckP: THREE.Vector3): void => {
  const boneMat = new THREE.MeshStandardMaterial({ color: '#d8cdb6', roughness: 0.7 });
  const cordAt = neckP.clone().add(new THREE.Vector3(0, -0.035, 0.012));
  const cord = new THREE.TorusGeometry(0.068, 0.006, 6, 20);
  cord.scale(1, 1, 0.7);
  attach(spine2, cord, new THREE.MeshStandardMaterial({ color: '#3d2f20', roughness: 1 }),
    cordAt, new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2.15, 0, 0)));
  for (const dx of [-0.03, 0, 0.03]) {
    attach(spine2, new THREE.ConeGeometry(0.007, 0.04, 6), boneMat,
      cordAt.clone().add(new THREE.Vector3(dx, -0.038 + Math.abs(dx) * 0.5, 0.038)),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI, 0, 0)));
  }
};

/**
 * One matted HAIR LOCK / dreadlock: a tapered tube (fat root, thin torn tip) bent
 * along its length so it hangs and curls instead of standing straight — the basic
 * unit of clumped Ice-Age hair. Built pointing -Y in local space (root at y=0, tip
 * hanging down), so the caller just rotates the whole lock to aim it off the crown.
 * `bend` sweeps the lower half forward in +Z; `len`/`rootR` set scale; `jagAmp`
 * roughens the surface so it reads as greasy matted strands, not a clean cone.
 */
export const hairLock = (
  len: number, rootR: number, bend: number, jagAmp: number,
): THREE.BufferGeometry => {
  const seg = 5;
  const geo = new THREE.CylinderGeometry(rootR * 0.35, rootR, len, 5, seg, true);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const t = (len / 2 - y) / len; // 0 at top(root) .. 1 at bottom(tip)
    // curl: sweep the lower portion forward, accelerating toward the tip
    p.setZ(i, p.getZ(i) + bend * t * t);
    // slight inward swirl so the lock isn't a straight taper
    p.setX(i, p.getX(i) * (1 - t * 0.25));
  }
  raggedHem(jag(geo, jagAmp), len * 0.18); // torn matted tip
  geo.translate(0, -len / 2, 0); // root to local origin so callers aim from the scalp
  return geo;
};

/** One placed lock: where its root sits, which way it points, how long/thick. */
export interface LockSpec {
  at: THREE.Vector3; dir: THREE.Vector3; len: number; rootR: number; bend: number;
}

/**
 * Merge a set of matted hair LOCKS into ONE geometry (1 draw call per hair mass).
 * Each lock is built hanging -Y in local space then rotated so its -Y axis aligns
 * with `spec.dir` (the hang direction) and translated to `spec.at`. The result is a
 * clumped cluster of overlapping bent strands — the core "matted dreads not smooth
 * helmet" primitive. `jagAmp` controls surface coarseness (wilder rungs = higher).
 */
export const hairCluster = (specs: LockSpec[], jagAmp: number): THREE.BufferGeometry => {
  const down = new THREE.Vector3(0, -1, 0);
  const parts = specs.map((s) => {
    const g = hairLock(s.len, s.rootR, s.bend, jagAmp);
    const q = new THREE.Quaternion().setFromUnitVectors(down, s.dir.clone().normalize());
    g.applyQuaternion(q);
    g.translate(s.at.x, s.at.y, s.at.z);
    return g;
  });
  return mergeGeometries(parts, false) ?? parts[0];
};

// Per-species hair wildness: afarensis/erectus = wilder, fuller, coarser, longer
// matted locks; sapiens = tamer/shorter. Drives lock length, root size, bend.
export const HAIR_WILD: Record<string, number> = {
  afarensis: 1, erectus: 0.82, heidelbergensis: 0.6, neanderthal: 0.42, sapiens: 0.22,
};

/**
 * Crown-hair lock specs: locks radiate from a crown dome and hang down the BACK +
 * SIDES (never the front-center forehead, so the face/eyes stay clear). Azimuth 0 =
 * +Z (face front); roots in the front arc are suppressed and any side-front lock
 * hangs straight DOWN beside the cheeks, never forward (keeps eyes clear).
 */
export const hairLockSpecs = (wild: number, female: boolean): LockSpec[] => {
  const specs: LockSpec[] = [];
  const baseLen = (female ? 0.34 : 0.22) + wild * 0.12;
  const rings = [
    { y: 0.055, rad: 0.118, drop: 0.55, n: 9 },  // upper crown — short, lean out+down
    { y: -0.01, rad: 0.135, drop: 0.78, n: 8 },  // mid — main mass down the back/sides
    { y: -0.06, rad: 0.12, drop: 0.95, n: 6 },   // nape — longest, falls to shoulders
  ];
  for (const ring of rings) {
    for (let i = 0; i < ring.n; i++) {
      // bias azimuth to the BACK (-Z): map i across the rear ~280° arc, skip front
      const az = Math.PI + (i / (ring.n - 1) - 0.5) * Math.PI * 1.56 + (Math.random() - 0.5) * 0.28;
      const sin = Math.sin(az), cos = Math.cos(az);
      const front = cos > 0.62; // near +Z front-center — clamp these hard
      const outZ = front ? Math.min(cos, 0.05) : cos; // kill forward lean on front locks
      specs.push({
        at: new THREE.Vector3(sin * ring.rad, ring.y, cos * ring.rad),
        dir: new THREE.Vector3(sin * 0.5, -ring.drop - Math.random() * 0.2, outZ * 0.5 - 0.18).normalize(),
        len: baseLen * (0.7 + Math.random() * 0.6),
        rootR: 0.026 + Math.random() * 0.018 + wild * 0.006,
        bend: (0.05 + Math.random() * 0.1 + wild * 0.06) * (Math.random() < 0.5 ? 1 : -0.4),
      });
    }
  }
  return specs;
};

/** Beard lock specs hanging off the jawline below the mouth (face stays clear). */
export const beardLockSpecs = (hp: THREE.Vector3, wild: number, neander: boolean): LockSpec[] => {
  const baseLen = (neander ? 0.13 : 0.1) + wild * 0.05;
  const specs: LockSpec[] = [];
  for (let i = 0; i < 9; i++) {
    const t = (i / 8 - 0.5) * 2; // -1 (left jaw) .. +1 (right jaw)
    const fwd = (1 - Math.abs(t) * 0.45) * 0.052; // chin juts forward, jaw recedes
    specs.push({
      at: hp.clone().add(new THREE.Vector3(t * 0.062, -0.105 - Math.abs(t) * 0.012, fwd)),
      dir: new THREE.Vector3(t * 0.18, -1, 0.32).normalize(),
      len: baseLen * (0.7 + Math.random() * 0.6),
      rootR: 0.02 + Math.random() * 0.012 + wild * 0.005,
      bend: 0.03 + Math.random() * 0.05,
    });
  }
  return specs;
};

/**
 * Long ragged hide PANEL hanging from the waist down over the thigh — a flat torn
 * sheet, slightly cupped, that breaks the straight "trouser tube" leg read into
 * wrapped, dangling hide. `ang` orients it around the hip; `len` sets how far down
 * the thigh it falls.
 */
export const hidePanel = (
  hips: THREE.Object3D, hipP: THREE.Vector3, r: number, ang: number,
  w: number, len: number, mat: THREE.Material,
): THREE.Mesh => {
  const plane = new THREE.PlaneGeometry(w, len, 4, 6);
  // cup the panel so it wraps around the leg instead of reading as a flat flag
  const p = plane.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + Math.abs(p.getX(i)) * 1.1);
  raggedHem(jag(plane, 0.014), 0.07);
  const at = hipP.clone().add(new THREE.Vector3(
    Math.sin(ang) * r, -len * 0.5 - 0.01, Math.cos(ang) * r,
  ));
  const m = attach(hips, plane, mat, at);
  m.rotateY(ang);
  return m;
};
