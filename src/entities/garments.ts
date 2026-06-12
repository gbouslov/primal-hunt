import * as THREE from 'three';
import type { CavemanAppearance } from './caveman-parts';
import { hairTint, skinTint } from './avatar-loader';

// Caveman-izes a cloned RPM rig: hides modern outfit meshes, retints skin and
// hair, and attaches procedural fur garments rigidly to bones (acceptable
// deformation for hide wraps). All construction happens in clone space, before
// the rig is parented into the game — Object3D.attach() keeps transforms right.

// RPM bodies are HOLLOW under clothes — the Wolf3D_Body skin mesh has ZERO
// geometry across the thigh/shin band (Y 0.3-0.7) and stops below the neck, so
// the outfit meshes ARE the legs/torso surface. Hiding them punches holes
// (floating boots, hollow thighs, neck gap). So we never hide clothing; we
// re-skin Outfit_Top/Bottom as buckskin hide and Footwear as a leather wrap.
const OUTFIT = /Outfit_Top|Outfit_Bottom/;
const FOOTWEAR = /Outfit_Footwear/;
const HIDE = /Glasses/; // only true accessories get culled
const SKIN = /Wolf3D_Body|Wolf3D_Skin|Wolf3D_Head/;

// Per-species hide palette: [base albedo, seam/stitch line]. Neanderthal hides
// read darker + heavier (thicker pelts, more soot).
const HIDE_TONE: Record<string, { base: string; seam: string; foot: string }> = {
  sapiens: { base: '#8a6843', seam: '#523c25', foot: '#46341f' },
  neanderthal: { base: '#6b4f33', seam: '#3a2917', foot: '#322516' },
};

const buckskinCache = new Map<string, THREE.CanvasTexture>();

/**
 * Mottled tan-brown buckskin: blotchy hide albedo with darker stitch seam lines.
 * Cached per base+seam so both species share one canvas each. roughness 0.95.
 */
const buckskinTexture = (base: string, seam: string): THREE.CanvasTexture => {
  const cacheKey = `${base}|${seam}`;
  const hit = buckskinCache.get(cacheKey);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);
  // mottling: soft overlapping blotches lighter + darker than base
  const bc = new THREE.Color(base);
  for (let i = 0; i < 260; i++) {
    const lighten = Math.random() < 0.5;
    const k = 0.78 + Math.random() * 0.34;
    const col = bc.clone().multiplyScalar(lighten ? Math.min(1.3, k + 0.15) : k);
    ctx.fillStyle = `rgba(${(col.r * 255) | 0},${(col.g * 255) | 0},${(col.b * 255) | 0},0.22)`;
    const r = 6 + Math.random() * 26;
    ctx.beginPath();
    ctx.arc(Math.random() * 256, Math.random() * 256, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // stitch seams: a few dashed darker lines (hide panels sewn together)
  ctx.strokeStyle = seam;
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 6]);
  for (const seg of [[40, 0, 64, 256], [200, 0, 176, 256], [0, 96, 256, 120]]) {
    ctx.beginPath();
    ctx.moveTo(seg[0], seg[1]);
    ctx.lineTo(seg[2], seg[3]);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  buckskinCache.set(cacheKey, tex);
  return tex;
};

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

/**
 * Caveman-ize the RPM rig by RE-SKINNING (never hiding) clothing meshes:
 *  - Outfit_Top/Bottom -> buckskin hide (the body is hollow underneath them)
 *  - Outfit_Footwear   -> dark leather wrap + subtle inward scale (kills the
 *    modern-sneaker silhouette) so feet read as bound hide, not trainers
 *  - skin/hair/eyes retinted as before
 * Clones materials per rig so caching across instances stays safe.
 */
const restyle = (root: THREE.Object3D, a: Required<CavemanAppearance>): void => {
  const skin = skinTint(a);
  const hair = hairTint(a);
  const tone = HIDE_TONE[a.species] ?? HIDE_TONE.sapiens;
  const buckskin = buckskinTexture(tone.base, tone.seam);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const name = `${mesh.name}|${mat?.name ?? ''}`;
    if (HIDE.test(name)) { mesh.visible = false; return; }
    if (OUTFIT.test(name)) {
      const m = mat.clone(); // hide garment — keeps the geometry, swaps the look
      m.map = buckskin;
      m.color.set('#ffffff'); // let the texture carry the tone, no double-tint
      m.normalMap = null;
      m.roughnessMap = null;
      m.metalnessMap = null;
      m.metalness = 0;
      m.roughness = 0.95;
      // sit behind the fur overlays so the procedural pelts win z-fights
      m.polygonOffset = true;
      m.polygonOffsetFactor = 1;
      m.polygonOffsetUnits = 1;
      mesh.material = m;
    } else if (FOOTWEAR.test(name)) {
      const m = mat.clone();
      m.map = buckskin;
      m.color.set(tone.foot);
      m.normalMap = null;
      m.roughnessMap = null;
      m.metalnessMap = null;
      m.metalness = 0;
      m.roughness = 1;
      mesh.material = m;
      // shrink the shoe toward the foot center to soften the chunky sneaker form
      mesh.scale.multiplyScalar(0.9);
    } else if (SKIN.test(name)) {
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

// ---------------------------------------------------------------------------
// Species-morph extensions (consumed by src/entities/species-morph.ts).
// Both builders read CURRENT world transforms, so the caller MUST invoke them
// while the rig sits at neutral scale (group.scale === 1,1,1); SpeciesMorph
// then applies the per-rung stature scale, and these parts scale with the body.
// ---------------------------------------------------------------------------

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

  // protruding brow ridge — heavier with primitiveness
  const brow = new THREE.Mesh(
    jag(new THREE.BoxGeometry(0.135, 0.018 + 0.03 * primitiveness, 0.035 + 0.03 * primitiveness), 0.004),
    skin,
  );
  brow.position.copy(hp).addScaledVector(fwd, 0.092).addScaledVector(up, 0.055);
  brow.quaternion.copy(hq).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.2));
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
