import * as THREE from 'three';
import type { CavemanAppearance } from './caveman-parts';
import { hairTint, skinTint } from './avatar-loader';

// Caveman-izes a cloned RPM rig: hides modern outfit meshes, retints skin and
// hair, and attaches procedural fur garments rigidly to bones (acceptable
// deformation for hide wraps). All construction happens in clone space, before
// the rig is parented into the game — Object3D.attach() keeps transforms right.

const HIDE = /Outfit_Top|Outfit_Bottom|Glasses/;
const SKIN = /Wolf3D_Body|Wolf3D_Skin|Wolf3D_Head/;

let furTex: THREE.CanvasTexture | null = null;

/** Greyscale vertical-streak noise; tinted per garment via material.color. */
const furTexture = (): THREE.CanvasTexture => {
  if (furTex) return furTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#8a8a8a';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 2200; i++) {
    const v = 90 + Math.floor(Math.random() * 110);
    ctx.strokeStyle = `rgb(${v},${v - 8},${v - 16})`;
    ctx.lineWidth = 1;
    const x = Math.random() * 128;
    const y = Math.random() * 128;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (Math.random() - 0.5) * 3, y + 4 + Math.random() * 9);
    ctx.stroke();
  }
  furTex = new THREE.CanvasTexture(c);
  furTex.wrapS = furTex.wrapT = THREE.RepeatWrapping;
  return furTex;
};

const furMat = (hex: string): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({
  color: hex, map: furTexture(), bumpMap: furTexture(), bumpScale: 0.6,
  roughness: 0.98, side: THREE.DoubleSide,
});

const jag = (geo: THREE.BufferGeometry, amp: number): THREE.BufferGeometry => {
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

const bone = (root: THREE.Object3D, name: string): THREE.Object3D | null =>
  root.getObjectByName(name) ?? null;

const wpos = (o: THREE.Object3D): THREE.Vector3 => o.getWorldPosition(new THREE.Vector3());

/** Mesh placed at a clone-space point, then bone-parented keeping transform. */
const attach = (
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

const alongBone = (a: THREE.Vector3, b: THREE.Vector3): THREE.Quaternion =>
  new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize(),
  );

const wrapLimb = (root: THREE.Object3D, from: string, to: string, r: number, mat: THREE.Material): void => {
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

const warpaintTexture = (kind: 'ochre' | 'ash'): THREE.CanvasTexture => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.strokeStyle = kind === 'ochre' ? 'rgba(181,85,42,0.85)' : 'rgba(150,150,150,0.8)';
  ctx.lineWidth = 7;
  for (const y of [18, 34, 50]) {
    ctx.beginPath();
    ctx.moveTo(4, y);
    ctx.quadraticCurveTo(32, y - 6, 60, y);
    ctx.stroke();
  }
  return new THREE.CanvasTexture(c);
};

/** Hide modern clothes, retint skin/hair/footwear. Clones materials per rig. */
const restyle = (root: THREE.Object3D, a: Required<CavemanAppearance>): void => {
  const skin = skinTint(a);
  const hair = hairTint(a);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const name = `${mesh.name}|${mat?.name ?? ''}`;
    if (HIDE.test(name)) { mesh.visible = false; return; }
    if (SKIN.test(name)) {
      const m = mat.clone();
      m.color.multiply(skin);
      m.roughness = Math.min(1, m.roughness + 0.15);
      mesh.material = m;
    } else if (/Wolf3D_Hair/.test(name)) {
      const m = mat.clone();
      m.color.copy(hair);
      mesh.material = m;
    } else if (/EyeLeft|EyeRight|Wolf3D_Eye/.test(name)) {
      const m = mat.clone(); // damp the bright sclera so eyes don't glow at night
      m.color.set('#b9b2a6');
      mesh.material = m;
    } else if (/Outfit_Footwear/.test(name)) {
      const m = mat.clone(); // keep shoes (feet may be culled under them), as leather wraps
      m.color.set('#4a3826');
      m.map = null;
      m.roughness = 1;
      mesh.material = m;
    }
  });
};

/**
 * Full caveman-ization. Call once on a SkeletonUtils-cloned rig that is NOT yet
 * parented (clone space == world space) and has updateMatrixWorld(true) applied.
 */
export const dressAvatar = (root: THREE.Object3D, a: Required<CavemanAppearance>): void => {
  restyle(root, a);
  const hips = bone(root, 'Hips');
  const spine1 = bone(root, 'Spine1');
  const spine2 = bone(root, 'Spine2');
  const neck = bone(root, 'Neck');
  const head = bone(root, 'Head');
  const armL = bone(root, 'LeftArm');
  const armR = bone(root, 'RightArm');
  if (!hips || !spine1 || !spine2 || !neck || !head || !armL || !armR) return;

  const hide = furMat('#6d543a');
  const loinHide = furMat('#7d6244');
  const shoulderW = wpos(armL).distanceTo(wpos(armR)) / 2;
  const chest = wpos(spine1).lerp(wpos(spine2), 0.6);
  const hipP = wpos(hips);
  const neckP = wpos(neck);

  // torso hide band — spine1-parented so it follows lean/twist
  const bandH = (neckP.y - hipP.y) * 0.5;
  const bandGeo = new THREE.CylinderGeometry(
    shoulderW * 0.74, shoulderW * 0.88, bandH, 18, 3, true,
  );
  bandGeo.scale(1, 1, 0.82); // torsos are deeper than wide is wrong — flatten
  attach(spine1, jag(bandGeo, 0.014), hide,
    chest.clone().setY(hipP.y + bandH * 0.62).setZ(chest.z * 0.5));

  // one-shoulder pelt draped over the right shoulder
  const peltAt = wpos(armR).lerp(neckP, 0.3).add(new THREE.Vector3(0, 0.02, 0));
  attach(spine2, jag(new THREE.SphereGeometry(shoulderW * 0.42, 12, 8,
    0, Math.PI * 2, 0, Math.PI * 0.55), 0.012), hide, peltAt);

  // loincloth: hip band + front/back flaps
  const loinGeo = new THREE.CylinderGeometry(shoulderW * 0.6, shoulderW * 0.64, 0.12, 16, 2, true);
  loinGeo.scale(1, 1, 0.85);
  attach(hips, jag(loinGeo, 0.008), loinHide, hipP.clone());
  for (const dz of [1, -1]) {
    attach(hips, jag(new THREE.PlaneGeometry(0.16, 0.24, 3, 4), 0.014), loinHide,
      hipP.clone().add(new THREE.Vector3(0, -0.15, dz * shoulderW * 0.48)));
  }

  // forearm + shin wraps
  wrapLimb(root, 'LeftForeArm', 'LeftHand', 0.047, hide);
  wrapLimb(root, 'RightForeArm', 'RightHand', 0.047, hide);
  wrapLimb(root, 'LeftLeg', 'LeftFoot', 0.062, loinHide);
  wrapLimb(root, 'RightLeg', 'RightFoot', 0.062, loinHide);

  // bone-tooth necklace
  const boneMat = new THREE.MeshStandardMaterial({ color: '#d8cdb6', roughness: 0.7 });
  const cordAt = neckP.clone().add(new THREE.Vector3(0, -0.035, 0.012));
  const cord = new THREE.TorusGeometry(0.068, 0.006, 6, 20);
  cord.scale(1, 1, 0.7);
  attach(spine2, cord,
    new THREE.MeshStandardMaterial({ color: '#3d2f20', roughness: 1 }),
    cordAt, new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2.15, 0, 0)));
  for (const dx of [-0.03, 0, 0.03]) {
    attach(spine2, new THREE.ConeGeometry(0.007, 0.04, 6), boneMat,
      cordAt.clone().add(new THREE.Vector3(dx, -0.038 + Math.abs(dx) * 0.5, 0.038)),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI, 0, 0)));
  }

  // neanderthal: heavy fur crown band across the forehead
  if (a.species === 'neanderthal') {
    const headP = wpos(head);
    const crown = new THREE.TorusGeometry(0.088, 0.02, 8, 20);
    crown.scale(1, 0.9, 1);
    attach(head, crown, furMat('#5b4530'),
      headP.clone().add(new THREE.Vector3(0, 0.105, 0.012)),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)));
  }

  // warpaint: stripe decal floating just off the cheeks/nose
  if (a.warpaint !== 'none') {
    const tex = warpaintTexture(a.warpaint);
    const mat = new THREE.MeshBasicMaterial({
      map: tex, transparent: true, opacity: 0.85, depthWrite: false,
    });
    const headP = wpos(head);
    attach(head, new THREE.PlaneGeometry(0.1, 0.1),
      mat, headP.clone().add(new THREE.Vector3(0, 0.034, 0.094)));
  }
};
