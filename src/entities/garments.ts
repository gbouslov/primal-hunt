import * as THREE from 'three';
import type { CavemanAppearance } from './caveman-parts';
import { hairTint, skinTint } from './avatar-loader';
import { buckskinTexture, furMat, hairMat, warpaintTexture } from './garment-textures';
import { jag, raggedHem, bone, wpos, attach, wrapLimb } from './garment-geo';
import { applySkin } from './skin-material';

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
 * Big matted shoulder-length hair mass: a flattened dome over the crown plus a
 * ragged curtain falling to the shoulders. Head-parented so it follows the neck.
 * This is the #1 fix for the "modern haircut" read — it buries the RPM scalp.
 */
const addHairMass = (root: THREE.Object3D, a: Required<CavemanAppearance>): void => {
  const head = bone(root, 'Head');
  const neck = bone(root, 'Neck');
  if (!head || !neck) return;
  const hp = wpos(head);
  const mat = hairMat(HAIR_MASS_HEX[a.hairColor] ?? HAIR_MASS_HEX.black);

  // crown cap — large lumpy mass over the scalp. Raised + pulled BACK so its front
  // rim recedes to the hairline (rig eyes are at head-local up 0.088 / fwd 0.082);
  // the old centre (up 0.055 / fwd -0.03) draped the front face down to fwd 0.11 at
  // eye height — i.e. a fringe hanging IN FRONT of the eyes, which read as "glasses".
  const cap = new THREE.SphereGeometry(0.135, 14, 11, 0, Math.PI * 2, 0, Math.PI * 0.58);
  cap.scale(1.05, 1.05, 1.08);
  attach(head, jag(cap, 0.018), mat, hp.clone().add(new THREE.Vector3(0, 0.082, -0.072)));

  // back/side curtain — open cone widening downward, ragged hem at the shoulders
  const len = a.gender === 'female' ? 0.34 : 0.24;
  const curtain = new THREE.CylinderGeometry(0.085, 0.16, len, 16, 4, true);
  raggedHem(jag(curtain, 0.02), 0.07);
  attach(head, curtain, mat, hp.clone().add(new THREE.Vector3(0, -len * 0.4, -0.045)));

  // two thick side locks falling beside the cheeks — framing the face, NOT
  // covering it, so the weathered face stays visible (kills the void-face read).
  for (const dx of [-0.092, 0.092]) {
    const lock = new THREE.CylinderGeometry(0.024, 0.04, 0.22, 7, 2, true);
    raggedHem(jag(lock, 0.014), 0.05);
    attach(head, lock, mat, hp.clone().add(new THREE.Vector3(dx, -0.06, -0.01)));
  }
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
  mat.color.multiplyScalar(0.92);
  // beard hangs off the lower jaw/chin only — top radius stays below the mouth so
  // eyes, nose and cheeks read clear (no face-blackout). Tapers to a torn point.
  const len = a.species === 'neanderthal' ? 0.17 : 0.14;
  const beard = new THREE.CylinderGeometry(0.044, 0.07, len, 12, 3, true);
  beard.scale(1.05, 1, 0.55); // flatten hard against the jaw
  raggedHem(jag(beard, 0.018), 0.06);
  attach(head, beard, mat, hp.clone().add(new THREE.Vector3(0, -0.135, 0.02)));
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
  const shoulderW = wpos(armL).distanceTo(wpos(armR)) / 2;
  const chest = wpos(spine1).lerp(wpos(spine2), 0.6);
  const hipP = wpos(hips);
  const neckP = wpos(neck);

  // BULK: thick chest/back hide wrap — wider than the body, ragged hem, so the
  // hunter's silhouette is broad and shaggy instead of body-tight.
  const bandH = (neckP.y - hipP.y) * 0.62;
  const bandGeo = new THREE.CylinderGeometry(
    shoulderW * 0.98, shoulderW * 1.12, bandH, 18, 4, true,
  );
  bandGeo.scale(1, 1, 0.9);
  raggedHem(jag(bandGeo, 0.02), 0.08);
  attach(spine1, bandGeo, hide,
    chest.clone().setY(hipP.y + bandH * 0.58).setZ(chest.z * 0.5));

  // ASYMMETRY: heavy fur mantle slung over the RIGHT shoulder + across the chest
  // diagonally. A big lumpy half-dome cap on the shoulder, then a draping wedge.
  const shoulderCap = new THREE.SphereGeometry(shoulderW * 0.62, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.62);
  shoulderCap.scale(1.15, 0.85, 1.0);
  attach(spine2, jag(shoulderCap, 0.02), peltFur,
    wpos(armR).lerp(neckP, 0.32).add(new THREE.Vector3(0.01, 0.05, 0)));
  // diagonal mantle drape from right shoulder down to left hip, ragged bottom
  const drape = new THREE.CylinderGeometry(shoulderW * 0.5, shoulderW * 0.78, bandH * 0.95, 14, 4, true);
  drape.scale(1.0, 1, 0.85);
  raggedHem(jag(drape, 0.022), 0.09);
  const drapeM = attach(spine1, drape, peltFur,
    chest.clone().setY(hipP.y + bandH * 0.5).setZ(chest.z * 0.5)
      .add(new THREE.Vector3(-shoulderW * 0.12, 0, 0)));
  drapeM.rotateZ(0.22); // tilt the drape across the torso

  // hide bundle / pack lashed to the upper back
  const pack = new THREE.SphereGeometry(shoulderW * 0.55, 12, 9);
  pack.scale(0.95, 1.1, 0.6);
  attach(spine2, jag(pack, 0.018), hide,
    chest.clone().setY(hipP.y + bandH * 0.62).setZ(chest.z * 0.5 - shoulderW * 0.72));

  // LAYERED HIDE SKIRT: thick hip band + long ragged flaps front/back/sides,
  // overlapping at staggered lengths so it reads as torn hide strips, not shorts.
  const loinGeo = new THREE.CylinderGeometry(shoulderW * 0.72, shoulderW * 0.82, 0.16, 16, 3, true);
  loinGeo.scale(1, 1, 0.9);
  raggedHem(jag(loinGeo, 0.012), 0.05);
  attach(hips, loinGeo, loinHide, hipP.clone());
  const flaps: [number, number, number][] = [ // [angle, width, length]
    [0, 0.22, 0.34], [Math.PI, 0.22, 0.30], [1.0, 0.16, 0.26], [-1.0, 0.16, 0.28],
    [2.2, 0.14, 0.22], [-2.2, 0.14, 0.24],
  ];
  for (const [ang, w, ln] of flaps) {
    const flap = new THREE.PlaneGeometry(w, ln, 3, 5);
    raggedHem(jag(flap, 0.016), 0.06);
    const r = shoulderW * 0.7;
    const at = hipP.clone().add(new THREE.Vector3(Math.sin(ang) * r, -ln * 0.5 - 0.02, Math.cos(ang) * r));
    const m = attach(hips, flap, loinHide, at);
    m.rotateY(ang);
  }

  // bulky fur leg wraps (thicker than before) + forearm wraps
  wrapLimb(root, 'LeftForeArm', 'LeftHand', 0.058, hide);
  wrapLimb(root, 'RightForeArm', 'RightHand', 0.058, hide);
  wrapLimb(root, 'LeftLeg', 'LeftFoot', 0.082, peltFur);
  wrapLimb(root, 'RightLeg', 'RightFoot', 0.082, peltFur);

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

  // warpaint: bold asymmetric decal over the face + a couple of stripes on the
  // chest hide. depthTest off so it always sits on the surface it hugs.
  if (a.warpaint !== 'none') {
    const tex = warpaintTexture(a.warpaint);
    const mat = new THREE.MeshBasicMaterial({
      map: tex, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide,
    });
    const headP = wpos(head);
    attach(head, new THREE.PlaneGeometry(0.15, 0.15),
      mat, headP.clone().add(new THREE.Vector3(0, 0.012, 0.096)));
    // diagonal paint slashes daubed across the chest wrap (asymmetric)
    const chestPaint = new THREE.PlaneGeometry(0.16, 0.1);
    attach(spine1, chestPaint, mat,
      chest.clone().setY(hipP.y + bandH * 0.62).setZ(chest.z * 0.5 + shoulderW * 0.9)
        .add(new THREE.Vector3(-shoulderW * 0.3, 0, 0)));
  }
};


// Species-morph builders live in garment-morph.ts; re-exported here so existing
// `import { addFurShells, addHeadCharacter } from './garments'` callers are unchanged.
export { addFurShells, addHeadCharacter } from './garment-morph';
