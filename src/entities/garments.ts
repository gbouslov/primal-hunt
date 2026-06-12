import * as THREE from 'three';
import type { CavemanAppearance } from './caveman-parts';
import { hairTint, skinTint } from './avatar-loader';
import { buckskinTexture, furMat, hairMat, warpaintTexture } from './garment-textures';
import {
  jag, raggedHem, bone, wpos, attach, wrapLimb, hideBoot, hidePanel, boneNecklace,
  hairCluster, hairLockSpecs, beardLockSpecs, HAIR_WILD,
} from './garment-geo';
import { applySkin } from './skin-material';
import type { SwayKind, SwayTag } from './garment-sway';

// Tag a garment mesh as swayable so SwaySystem.attach() picks it up by
// traversal. Cosmetic secondary motion only — see garment-sway.ts. Returns the
// mesh so it can be chained at attach() call sites.
const sway = <T extends THREE.Object3D>(m: T, kind: SwayKind, over?: Partial<SwayTag>): T => {
  m.userData.sway = { kind, ...over } as SwayTag;
  return m;
};

// buckskinTexture attaches derived PBR maps as ad-hoc props; read them safely.
type PbrTex = THREE.CanvasTexture & { phNormal?: THREE.Texture; phRough?: THREE.Texture };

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
// read darker + heavier (thicker pelts, more soot). Darkened + desaturated vs
// before so the garments read as grimy worn hide, not clean tan fabric.
const HIDE_TONE: Record<string, { base: string; seam: string; foot: string }> = {
  afarensis: { base: '#5c4631', seam: '#2e2114', foot: '#281d10' },
  erectus: { base: '#5f4a33', seam: '#312413', foot: '#2c2011' },
  heidelbergensis: { base: '#675039', seam: '#352716', foot: '#302311' },
  neanderthal: { base: '#574029', seam: '#2c1f12', foot: '#2a2012' },
  sapiens: { base: '#6b5236', seam: '#3a2a18', foot: '#382818' },
};

// Matted-hair / beard colors mirror caveman-parts HAIR_RGB but pushed darker +
// dirtier (ice-age hair is greasy and ashen, never salon-clean).
const HAIR_MASS_HEX: Record<string, string> = {
  black: '#1c140d', brown: '#3a2818', red: '#5e3220', grey: '#6e675c',
};

/**
 * Caveman-ize the RPM rig by RE-SKINNING (never hiding) clothing meshes: outfit
 * top/bottom -> buckskin hide (body is hollow underneath); footwear -> dark
 * leather wrap + inward scale (kills the sneaker read); hair/eyes retinted. Skin
 * is owned by applySkin() (called from dressAvatar). Clones mats per rig.
 */
// Weathered absolute skin hex for applySkin. skinTint is a multiplier vs the RPM
// body base albedo (#d9a886), so abs tone = base*tint; then darken + desaturate
// toward the grimy ash-smeared read the old per-mesh grime pass produced.
const weatheredSkinHex = (a: Required<CavemanAppearance>): string => {
  const c = new THREE.Color('#d9a886').multiply(skinTint(a)).multiplyScalar(0.86);
  const g = (c.r + c.g + c.b) / 3;
  return `#${c.lerp(new THREE.Color(g, g, g), 0.2).getHexString()}`;
};

const restyle = (root: THREE.Object3D, a: Required<CavemanAppearance>): void => {
  const hair = hairTint(a);
  const tone = HIDE_TONE[a.species] ?? HIDE_TONE.sapiens;
  const buckskin = buckskinTexture(tone.base, tone.seam) as PbrTex;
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
      // REALISM Wave-1B: real procedural hide depth (was: maps nulled = flat tan)
      m.normalMap = buckskin.phNormal ?? null;
      m.normalScale = new THREE.Vector2(0.7, 0.7);
      m.roughnessMap = buckskin.phRough ?? null;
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
      m.normalMap = buckskin.phNormal ?? null;
      m.normalScale = new THREE.Vector2(0.8, 0.8);
      m.roughnessMap = buckskin.phRough ?? null;
      m.metalnessMap = null;
      m.metalness = 0;
      m.roughness = 1;
      mesh.material = m;
      // shrink the shoe toward the foot center to soften the chunky sneaker form
      mesh.scale.multiplyScalar(0.9);
    } else if (SKIN.test(name)) {
      return; // skin owned by applySkin() (end of dressAvatar) — skip here
    } else if (/Wolf3D_Hair/.test(name)) {
      // The modern RPM scalp gets darkened + shrunk under the matted hair mass
      // so any peek-through reads as greasy roots, never a contemporary cut.
      const m = mat.clone();
      m.color.copy(hair).multiplyScalar(0.6);
      mesh.material = m;
      mesh.scale.multiplyScalar(0.94);
    } else if (/EyeLeft|EyeRight|Wolf3D_Eye/.test(name)) {
      const m = mat.clone(); // damp the bright sclera so eyes don't glow at night
      m.color.set('#b9b2a6');
      mesh.material = m;
    }
  });
};

/**
 * Matted Ice-Age hair: a dark scalp base-cap (anchored at the glasses-safe crown
 * point — front rim recedes to the hairline ABOVE the eyes) BURIED under a cluster
 * of ~20 overlapping bent matted locks radiating off the crown and hanging down the
 * back + sides at varied lengths/angles. Reads as clumped greasy dreads, not a
 * smooth helmet. Front-center stays clear so eyes never get a fringe (no "glasses").
 */
const addHairMass = (root: THREE.Object3D, a: Required<CavemanAppearance>): void => {
  const head = bone(root, 'Head');
  const neck = bone(root, 'Neck');
  if (!head || !neck) return;
  const hp = wpos(head);
  const mat = hairMat(HAIR_MASS_HEX[a.hairColor] ?? HAIR_MASS_HEX.black);
  const wild = HAIR_WILD[a.species] ?? 0.3;

  // scalp base — a SMALL lumpy skull-cap covering the crown so no bald patches show
  // between locks. Same glasses-safe anchor as before: front rim sits at the
  // hairline (rig eyes at head-local up 0.088 / fwd 0.082); never drapes over eyes.
  const cap = new THREE.SphereGeometry(0.122, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.52);
  cap.scale(1.04, 1.02, 1.06);
  const crownAt = hp.clone().add(new THREE.Vector3(0, 0.082, -0.072));
  attach(head, jag(cap, 0.014), mat, crownAt);

  // matted lock cluster — one merged geometry (1 draw call) of bent hanging locks
  const cluster = hairCluster(hairLockSpecs(wild, a.gender === 'female'), 0.012 + wild * 0.01);
  sway(attach(head, cluster, mat, crownAt.clone().add(new THREE.Vector3(0, 0.02, 0.012))), 'hair');
};

/**
 * Coarse beard mass for male hunters — a ragged wedge hanging off the jaw, not a
 * groomed strap. Skipped for females. Tied to the head bone so it moves with the
 * skull (acceptable for a stiff matted beard).
 */
const addBeard = (root: THREE.Object3D, a: Required<CavemanAppearance>): void => {
  if (a.gender === 'female') return;
  const head = bone(root, 'Head');
  if (!head) return;
  const hp = wpos(head);
  const hex = HAIR_MASS_HEX[a.hairColor] ?? HAIR_MASS_HEX.black;
  const mat = hairMat(hex);
  mat.color.multiplyScalar(0.9);
  const wild = HAIR_WILD[a.species] ?? 0.3;
  // a coarse matted CHIN-STRAP of clumped strands hanging off the jawline. Roots sit
  // BELOW the mouth so the mouth/nose/eyes read clear — locks hang down + slightly
  // forward into a ragged matted wedge, not a groomed strap.
  const specs = beardLockSpecs(hp, wild, a.species === 'neanderthal');
  // beard sways a touch lighter/quicker than scalp hair (shorter, stiffer mass)
  sway(attach(head, hairCluster(specs, 0.01 + wild * 0.008), mat, new THREE.Vector3()),
    'hair', { stiffness: 120, maxAngle: 0.3 });
};

/**
 * Full caveman-ization. Call once on a SkeletonUtils-cloned rig that is NOT yet
 * parented (clone space == world space) and has updateMatrixWorld(true) applied.
 */
export const dressAvatar = (root: THREE.Object3D, a: Required<CavemanAppearance>): void => {
  restyle(root, a);
  // REALISM Wave-1A: upgrade flat skin to the shared SSS physical material.
  applySkin(root, { tone: weatheredSkinHex(a) });
  const hips = bone(root, 'Hips');
  const spine1 = bone(root, 'Spine1');
  const spine2 = bone(root, 'Spine2');
  const neck = bone(root, 'Neck');
  const head = bone(root, 'Head');
  const armL = bone(root, 'LeftArm');
  const armR = bone(root, 'RightArm');
  if (!hips || !spine1 || !spine2 || !neck || !head || !armL || !armR) return;

  addHairMass(root, a);
  addBeard(root, a);

  const hide = furMat('#5a4530');
  const loinHide = furMat('#6b5238');
  const peltFur = furMat(a.species === 'neanderthal' ? '#4a3826' : '#6a543a');
  // Per-species rawness: earlier rungs wear bulky raw pelt, later rungs a trimmer
  // worked-hide cloak (1 = afarensis shaggiest … 0 = sapiens tailored).
  const RAW: Record<string, number> = {
    afarensis: 1, erectus: 0.78, heidelbergensis: 0.55, neanderthal: 0.38, sapiens: 0.2,
  };
  const raw = RAW[a.species] ?? 0.3;
  const mantleMat = raw > 0.5 ? peltFur : hide; // raw=pelt, worked=hide
  const shoulderW = wpos(armL).distanceTo(wpos(armR)) / 2;
  const chest = wpos(spine1).lerp(wpos(spine2), 0.6);
  const hipP = wpos(hips);
  const neckP = wpos(neck);

  // BULK: thick chest/back hide wrap — wider than the body so the hunter reads broad.
  const bandH = (neckP.y - hipP.y) * 0.62;
  const bandGeo = new THREE.CylinderGeometry(shoulderW * 0.98, shoulderW * 1.12, bandH, 18, 4, true);
  bandGeo.scale(1, 1, 0.9);
  raggedHem(jag(bandGeo, 0.02), 0.08);
  attach(spine1, bandGeo, hide,
    chest.clone().setY(hipP.y + bandH * 0.58).setZ(chest.z * 0.5));

  // ASYMMETRY: a BIG shaggy pelt mantle over the RIGHT shoulder jutting past the
  // outline — the main "break the t-shirt collar/sleeve" move. Cowl ring + lumpy
  // overhanging shoulder cap + long ragged back cape to the hip.
  const cowl = new THREE.CylinderGeometry(shoulderW * 0.78, shoulderW * 1.05, bandH * 0.34, 16, 3, true);
  cowl.scale(1.05, 1, 0.95);
  raggedHem(jag(cowl, 0.022), 0.06);
  sway(attach(neck, cowl, mantleMat, neckP.clone().add(new THREE.Vector3(0, -bandH * 0.1, 0))), 'fur');
  // shoulder cap — overhangs the right shoulder so the sleeve line vanishes. Raw
  // rungs get a fatter, lumpier pelt cap; worked rungs a trimmer hide pad.
  const capR = shoulderW * (0.74 + raw * 0.26);
  const shoulderCap = new THREE.SphereGeometry(capR, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.66);
  shoulderCap.scale(1.35, 0.9, 1.15);
  sway(attach(spine2, jag(shoulderCap, 0.02 + raw * 0.012), mantleMat,
    wpos(armR).lerp(neckP, 0.22).add(new THREE.Vector3(shoulderW * 0.12, 0.07, 0))), 'fur');
  // ragged cape sheet over the upper BACK — bowed hard so it drapes (not a plank).
  const cape = new THREE.PlaneGeometry(shoulderW * 2.4, bandH * 0.95, 6, 7);
  const cp = cape.attributes.position; // bow hard around the back + curl the hem fwd
  for (let i = 0; i < cp.count; i++) cp.setZ(i, cp.getZ(i) - Math.abs(cp.getX(i)) + Math.max(0, -cp.getY(i)) * 0.4);
  raggedHem(jag(cape, 0.026), 0.1 + raw * 0.06);
  const capeM = attach(spine2, cape, mantleMat,
    neckP.clone().setZ(chest.z * 0.5 - shoulderW * 0.78).setY(hipP.y + bandH * 0.92));
  capeM.rotateZ(0.14); // slight asymmetric sling
  sway(capeM, 'cape'); // slowest/heaviest drape — tagged AFTER the sling so rest = slung pose
  const strap = new THREE.CylinderGeometry(shoulderW * 0.12, shoulderW * 0.12, bandH * 1.15, 8, 2, true); // chest strap
  const strapM = attach(spine1, strap, hide,
    chest.clone().setY(hipP.y + bandH * 0.6).setZ(chest.z * 0.5 + shoulderW * 0.78));
  strapM.rotation.set(0, 0, 0.62);

  // LAYERED HIDE SKIRT: belted hip band + LONG overlapping ragged hide panels down
  // the thighs (cupped to hug the leg) so the leg reads as wrapped hide, not trousers.
  const loinGeo = new THREE.CylinderGeometry(shoulderW * 0.76, shoulderW * 0.9, 0.2, 16, 3, true);
  loinGeo.scale(1, 1, 0.92);
  raggedHem(jag(loinGeo, 0.012), 0.06);
  attach(hips, loinGeo, loinHide, hipP.clone());
  const r = shoulderW * 0.74; // [angle, width, length] many narrow staggered strips
  const panels: [number, number, number][] = [
    [-0.15, 0.16, 0.42], [0.15, 0.16, 0.38], [Math.PI - 0.15, 0.16, 0.4],
    [Math.PI + 0.15, 0.16, 0.36], [0.85, 0.15, 0.34], [-0.85, 0.15, 0.36],
    [1.7, 0.14, 0.28], [-1.7, 0.14, 0.3], [2.4, 0.13, 0.24], [-2.4, 0.13, 0.26],
  ];
  for (const [ang, w, ln] of panels) {
    // longer panels swing more (bigger maxAngle); each panel sways independently.
    sway(hidePanel(hips, hipP, r, ang, w, ln, loinHide), 'skirt',
      { maxAngle: 0.4 + ln * 0.6 });
  }
  // leather thong belt at the waist
  const belt = new THREE.TorusGeometry(shoulderW * 0.82, 0.022, 7, 22);
  belt.scale(1, 0.7, 0.95);
  attach(hips, belt, new THREE.MeshStandardMaterial({ color: '#2a1d10', roughness: 1 }),
    hipP.clone().add(new THREE.Vector3(0, 0.02, 0)),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)));

  // forearm hide wraps (bracers) + full bound-hide BOOTS that bury the sneaker
  wrapLimb(root, 'LeftForeArm', 'LeftHand', 0.058, hide);
  wrapLimb(root, 'RightForeArm', 'RightHand', 0.058, hide);
  const lash = new THREE.MeshStandardMaterial({ color: '#241a0e', roughness: 1 });
  hideBoot(root, 'LeftLeg', 'LeftFoot', peltFur, lash);
  hideBoot(root, 'RightLeg', 'RightFoot', peltFur, lash);

  boneNecklace(spine2, neckP);

  // neanderthal: heavy fur crown band across the forehead
  if (a.species === 'neanderthal') {
    const headP = wpos(head);
    const crown = new THREE.TorusGeometry(0.088, 0.02, 8, 20);
    crown.scale(1, 0.9, 1);
    attach(head, crown, furMat('#5b4530'),
      headP.clone().add(new THREE.Vector3(0, 0.105, 0.012)),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)));
  }

  // warpaint: bold asymmetric face decal + a daubed chest slash. depthWrite off.
  if (a.warpaint !== 'none') {
    const tex = warpaintTexture(a.warpaint);
    const mat = new THREE.MeshBasicMaterial({
      map: tex, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide,
    });
    const headP = wpos(head);
    attach(head, new THREE.PlaneGeometry(0.15, 0.15),
      mat, headP.clone().add(new THREE.Vector3(0, 0.012, 0.096)));
    attach(spine1, new THREE.PlaneGeometry(0.16, 0.1), mat,
      chest.clone().setY(hipP.y + bandH * 0.62).setZ(chest.z * 0.5 + shoulderW * 0.9)
        .add(new THREE.Vector3(-shoulderW * 0.3, 0, 0)));
  }
};

// Species-morph builders live in garment-morph.ts; re-exported so existing
// `import { addFurShells, addHeadCharacter } from './garments'` callers are unchanged.
export { addFurShells, addHeadCharacter } from './garment-morph';
