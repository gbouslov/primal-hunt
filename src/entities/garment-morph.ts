import * as THREE from 'three';
import { jag, bone, wpos, attach, alongBone } from './garment-geo';
import { furMat } from './garment-textures';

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
 * Brow ridge + heavy jaw + receding fur scalp, all scaled by `primitiveness`
 * (1 = archaic Sahelanthropus, ~0 = modern sapiens). Returns added meshes.
 */
export const addHeadCharacter = (
  root: THREE.Object3D, primitiveness: number, skinHex = '#9d7355', furHex = '#4a3526',
): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  const head = bone(root, 'Head');
  if (!head || primitiveness <= 0.02) return out;
  const hp = wpos(head);
  const hq = head.getWorldQuaternion(new THREE.Quaternion());
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(hq);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(hq);
  const skin = new THREE.MeshStandardMaterial({ color: skinHex, roughness: 0.85 });

  // Supraorbital brow ridge — a thin horizontal band sitting just ABOVE the eyes
  // (rig eyes are at head-local up 0.088 / fwd 0.082). Earlier it was a deep block
  // (fwd 0.092, up 0.055, depth up to 0.065) centred ON/below the eyeline that, in
  // the dark hair frame, read as "glasses". Now: above the brow, shallow, no shelf.
  const brow = new THREE.Mesh(
    jag(new THREE.BoxGeometry(0.092, 0.012 + 0.012 * primitiveness, 0.016 + 0.012 * primitiveness), 0.003),
    skin,
  );
  brow.position.copy(hp).addScaledVector(fwd, 0.082).addScaledVector(up, 0.102);
  brow.quaternion.copy(hq).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.05));
  brow.castShadow = true;
  head.attach(brow);
  out.push(brow);

  // heavy / prognathic jaw
  const jaw = new THREE.Mesh(
    jag(new THREE.BoxGeometry(0.092 + 0.02 * primitiveness, 0.05, 0.05 + 0.04 * primitiveness), 0.004),
    skin,
  );
  jaw.position.copy(hp).addScaledVector(fwd, 0.06).addScaledVector(up, -0.055);
  jaw.quaternion.copy(hq);
  jaw.castShadow = true;
  head.attach(jaw);
  out.push(jaw);

  if (primitiveness > 0.5) { // low receding fur skull-cap (smaller-cranium read)
    const cap = new THREE.SphereGeometry(0.1, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.62);
    cap.scale(1.02, 0.95, 1.12);
    const capMesh = new THREE.Mesh(jag(cap, 0.008), furMat(furHex));
    capMesh.position.copy(hp).addScaledVector(up, 0.04).addScaledVector(fwd, -0.02);
    capMesh.quaternion.copy(hq);
    capMesh.castShadow = true;
    head.attach(capMesh);
    out.push(capMesh);
  }
  return out;
};
