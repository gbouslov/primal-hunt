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
