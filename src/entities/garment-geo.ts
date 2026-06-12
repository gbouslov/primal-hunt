import * as THREE from 'three';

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
 * Long ragged hide PANEL hanging from the waist down over the thigh — a flat torn
 * sheet, slightly cupped, that breaks the straight "trouser tube" leg read into
 * wrapped, dangling hide. `ang` orients it around the hip; `len` sets how far down
 * the thigh it falls.
 */
export const hidePanel = (
  hips: THREE.Object3D, hipP: THREE.Vector3, r: number, ang: number,
  w: number, len: number, mat: THREE.Material,
): void => {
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
};
