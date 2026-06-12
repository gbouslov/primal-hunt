import * as THREE from 'three';
import type { Species } from '../net/protocol';
// Shared caches: proportions, geometry (per species+gender), materials (per
// appearance hash). Nothing is mutated after creation, so sharing is safe.

export type Gender = 'male' | 'female';
export type HairColor = 'black' | 'brown' | 'red' | 'grey';
export type Warpaint = 'none' | 'ochre' | 'ash';

/** Plain-JSON avatar customization — safe to send over the wire as-is. */
export type CavemanAppearance = {
  species: Species;
  gender: Gender;
  skinTone: number; // 0 (light) .. 4 (dark), index into per-species ramp
  hairColor?: HairColor; // default: species-typical (sapiens black, neanderthal red)
  warpaint?: Warpaint; // default 'none'
};

export const DEFAULT_APPEARANCE: CavemanAppearance = {
  species: 'sapiens', gender: 'male', skinTone: 2, warpaint: 'none',
};
export const resolveAppearance = (a: Partial<CavemanAppearance>): Required<CavemanAppearance> => {
  const species = a.species ?? DEFAULT_APPEARANCE.species;
  return {
    species,
    gender: a.gender ?? 'male',
    skinTone: THREE.MathUtils.clamp(Math.round(a.skinTone ?? 2), 0, 4),
    hairColor: a.hairColor ?? (species === 'neanderthal' ? 'red' : 'black'),
    warpaint: a.warpaint ?? 'none',
  };
};
// ---------- proportions ----------

export interface SpeciesCfg {
  height: number; eye: number;
  hipY: number; hipHalf: number; thigh: number; shin: number;
  torsoLen: number; torsoW: number; torsoD: number;
  shoulderHalf: number; upperArm: number; foreArm: number;
  headR: number; neck: number; limbR: number;
  skin: number; beardFull: number; brow: number; occiput: number;
}

const BASE_CFG: Record<Species, SpeciesCfg> = {
  // 1.05 m — tiny, deep-stooped ape build; longest arms (knuckle reach), heaviest brow.
  afarensis: {
    height: 1.18, eye: 1.08, hipY: 0.62, hipHalf: 0.085, thigh: 0.30, shin: 0.27,
    torsoLen: 0.40, torsoW: 1.05, torsoD: 0.82, shoulderHalf: 0.165,
    upperArm: 0.26, foreArm: 0.25, headR: 0.092, neck: 0.035, limbR: 1.05,
    skin: 0x8a6a4c, beardFull: 0.7, brow: 1.0, occiput: 0.4,
  },
  // 1.65 m — the first true runner; near-modern, slight stoop, sparse fur, moderate brow.
  erectus: {
    height: 1.65, eye: 1.53, hipY: 0.86, hipHalf: 0.10, thigh: 0.42, shin: 0.40,
    torsoLen: 0.50, torsoW: 1.04, torsoD: 0.80, shoulderHalf: 0.205,
    upperArm: 0.30, foreArm: 0.25, headR: 0.10, neck: 0.045, limbR: 1.02,
    skin: 0x996f4f, beardFull: 0.85, brow: 0.7, occiput: 0.3,
  },
  // 1.75 m — tall, broad-shouldered spear bruiser; upright, trace fur, strong brow.
  heidelbergensis: {
    height: 1.75, eye: 1.63, hipY: 0.90, hipHalf: 0.108, thigh: 0.43, shin: 0.41,
    torsoLen: 0.51, torsoW: 1.10, torsoD: 0.86, shoulderHalf: 0.225,
    upperArm: 0.30, foreArm: 0.255, headR: 0.106, neck: 0.045, limbR: 1.08,
    skin: 0xa87c58, beardFull: 1.0, brow: 0.8, occiput: 0.5,
  },
  // 1.65 m — barrel chest (1.25x), short shins/forearms, brow ridge + occipital bun.
  neanderthal: {
    height: 1.65, eye: 1.53, hipY: 0.83, hipHalf: 0.115, thigh: 0.41, shin: 0.35,
    torsoLen: 0.50, torsoW: 1.25, torsoD: 0.98, shoulderHalf: 0.245,
    upperArm: 0.29, foreArm: 0.215, headR: 0.108, neck: 0.04, limbR: 1.18,
    skin: 0xa06a48, beardFull: 1.15, brow: 1, occiput: 1,
  },
  // 1.78 m — lean frame, longer shins/forearms, light brow, narrow chest.
  sapiens: {
    height: 1.78, eye: 1.66, hipY: 0.92, hipHalf: 0.10, thigh: 0.43, shin: 0.42,
    torsoLen: 0.52, torsoW: 1.0, torsoD: 0.78, shoulderHalf: 0.205,
    upperArm: 0.30, foreArm: 0.26, headR: 0.105, neck: 0.05, limbR: 1.0,
    skin: 0xb5805a, beardFull: 0.85, brow: 0.3, occiput: 0,
  },
};
const cfgCache = new Map<string, SpeciesCfg>();

/** Female: 0.93 linear scale, narrower shoulders, wider hip ratio, no beard. */
export const cavemanCfg = (species: Species, gender: Gender): SpeciesCfg => {
  const key = `${species}:${gender}`;
  const hit = cfgCache.get(key);
  if (hit) return hit;
  const b = BASE_CFG[species];
  const cfg: SpeciesCfg = gender === 'male' ? b : {
    ...b,
    height: b.height * 0.93, eye: b.eye * 0.93, hipY: b.hipY * 0.93,
    hipHalf: b.hipHalf * 0.93 * 1.12, thigh: b.thigh * 0.93, shin: b.shin * 0.93,
    torsoLen: b.torsoLen * 0.93, torsoW: b.torsoW * 0.90, torsoD: b.torsoD * 0.92,
    shoulderHalf: b.shoulderHalf * 0.93 * 0.86,
    upperArm: b.upperArm * 0.93, foreArm: b.foreArm * 0.93,
    headR: b.headR * 0.97, neck: b.neck * 0.93, limbR: b.limbR * 0.88,
    beardFull: 0, brow: b.brow * 0.6,
  };
  cfgCache.set(key, cfg);
  return cfg;
};

// ---------- materials ----------

export interface CavemanMats {
  skin: THREE.MeshStandardMaterial; beard: THREE.MeshStandardMaterial;
  hair: THREE.MeshStandardMaterial;
  hide: THREE.MeshStandardMaterial; trim: THREE.MeshStandardMaterial;
  leather: THREE.MeshStandardMaterial; bone: THREE.MeshStandardMaterial;
  eye: THREE.MeshStandardMaterial;
}
// [lightest, darkest] anchors — lerped by skinTone/4. Mirrors avatar-loader
// SKIN_RAMPS endpoints so the procedural Caveman matches the rigged avatar.
const SKIN_RAMP: Record<Species, [number, number]> = {
  afarensis: [0xa07a56, 0x4d3a29],
  erectus: [0xb08560, 0x583e2c],
  heidelbergensis: [0xbd9168, 0x5c422f],
  neanderthal: [0xd09a78, 0x6b4530], // ruddier
  sapiens: [0xd9a886, 0x5a3a24],
};
const HAIR_RGB: Record<HairColor, number> = {
  black: 0x241a12, brown: 0x4a3322, red: 0x7a4326, grey: 0x8a8378,
};

let noiseTex: THREE.Texture | null | undefined;
/** 128px deterministic grain canvas — gives hide garments a fur-stubble read. */
const hideNoise = (): THREE.Texture | null => {
  if (noiseTex !== undefined) return noiseTex;
  if (typeof document === 'undefined') return (noiseTex = null); // node / tests
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(128, 128);
  let s = 7;
  const rnd = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 165 + rnd() * 90;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  noiseTex = new THREE.CanvasTexture(cv);
  noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping;
  noiseTex.repeat.set(3, 3);
  return noiseTex;
};

const std = (color: THREE.ColorRepresentation, roughness: number): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ color, roughness });
let common: Pick<CavemanMats, 'hide' | 'trim' | 'leather' | 'bone' | 'eye'> | null = null;
const commonMats = (): NonNullable<typeof common> => {
  if (common) return common;
  const tex = hideNoise();
  const hide = std(0x6b4a33, 0.97);
  hide.map = tex;
  hide.bumpMap = tex;
  hide.bumpScale = 0.6;
  const trim = std(0x4a3526, 0.95);
  trim.map = tex;
  common = {
    hide, trim, leather: std(0x5b4330, 0.92),
    bone: std(0xd8cdb8, 0.55), eye: std(0x14100c, 0.3),
  };
  return common;
};

const matsCache = new Map<string, CavemanMats>();
/** Per-appearance materials, cached by hash — never mutated, safe to share. */
export const cavemanMats = (a: Required<CavemanAppearance>): CavemanMats => {
  const key = `${a.species}:${a.skinTone}:${a.hairColor}`;
  let m = matsCache.get(key);
  if (!m) {
    const [light, dark] = SKIN_RAMP[a.species];
    const skin = new THREE.Color(light).lerp(new THREE.Color(dark), a.skinTone / 4);
    const hair = new THREE.Color(HAIR_RGB[a.hairColor]);
    const beard = hair.clone().multiplyScalar(0.82);
    m = { ...commonMats(), skin: std(skin, 0.9), hair: std(hair, 0.85), beard: std(beard, 0.85) };
    matsCache.set(key, m);
  }
  return m;
};

const paintCache = new Map<string, THREE.MeshStandardMaterial>();
export const warpaintMat = (kind: Exclude<Warpaint, 'none'>): THREE.MeshStandardMaterial => {
  const m = paintCache.get(kind) ?? std(kind === 'ochre' ? 0xb4562b : 0xc9c2b6, 0.95);
  paintCache.set(kind, m);
  return m;
};

// ---------- geometry ----------

type Geo = THREE.BufferGeometry;
export interface CavemanGeo {
  torso: Geo; wrap: Geo; trim: Geo; loin: Geo; flap: Geo;
  strap: Geo | null; pelt: Geo | null; necklace: Geo | null; tooth: Geo | null;
  head: Geo; brow: Geo; occiput: Geo | null; hair: Geo; hairBack: Geo | null;
  beard: Geo | null; nose: Geo; eyeball: Geo; paintFace: Geo; paintArm: Geo;
  upperArm: Geo; foreArm: Geo; hand: Geo; thigh: Geo; shin: Geo; foot: Geo; footWrap: Geo;
}

const lathe = (pts: [number, number][], seg: number, sx: number, sz: number): THREE.BufferGeometry => {
  const geo = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  geo.scale(sx, 1, sz);
  return geo;
};

/** Capsule with joint centers baked at y=0 (top) and y=-len (bottom). */
const limbGeo = (r: number, len: number): THREE.BufferGeometry => {
  const geo = new THREE.CapsuleGeometry(r, len, 3, 9);
  geo.translate(0, -len / 2, 0);
  return geo;
};

type V3 = [number, number, number];
const ball = (r: number, w: number, h: number, s: V3, t: V3): THREE.BufferGeometry => {
  const geo = new THREE.SphereGeometry(r, w, h);
  geo.scale(s[0], s[1], s[2]);
  geo.translate(t[0], t[1], t[2]);
  return geo;
};

// Torso lathe profile: [radius, t] with t scaled to torsoLen (0 = hip top).
const TORSO_PTS: [number, number][] = [
  [0.05, -0.14], [0.135, -0.05], [0.150, 0.04], [0.141, 0.18], [0.149, 0.40],
  [0.162, 0.60], [0.168, 0.78], [0.152, 0.90], [0.10, 1.0], [0.05, 1.03],
];
// Hide wrap: same silhouette inflated ~1.5 cm, hips to upper chest.
const WRAP_PTS: [number, number][] = [
  [0.09, -0.02], [0.164, 0.07], [0.156, 0.18], [0.163, 0.42],
  [0.176, 0.62], [0.182, 0.80], [0.158, 0.90], [0.08, 0.93],
];
const LOIN_PTS: [number, number][] = [
  [0.148, 0.10], [0.180, 0.0], [0.198, -0.12], [0.150, -0.18],
];

const geoCache = new Map<string, CavemanGeo>();

export const cavemanGeo = (species: Species, gender: Gender): CavemanGeo => {
  const key = `${species}:${gender}`;
  const hit = geoCache.get(key);
  if (hit) return hit;
  const c = cavemanCfg(species, gender);
  const scaleT = (pts: [number, number][]): [number, number][] =>
    pts.map(([r, t]) => [r, t * c.torsoLen]); // radius is scaled inside lathe()
  const hc = c.headR * 1.45; // skull center above neck pivot

  const head = ball(c.headR, 16, 12, [0.92, 1.12, 1.02], [0, hc, 0]);
  const brow = new THREE.BoxGeometry(c.headR * 0.95, 0.020 + 0.020 * c.brow, 0.05 + 0.02 * c.brow);
  brow.rotateX(0.25);
  brow.translate(0, hc + c.headR * 0.32, c.headR * (0.62 + 0.08 * c.brow));
  const occiput = c.occiput > 0
    ? ball(c.headR * 0.82, 10, 8, [0.95, 0.92, 1.18], [0, hc + c.headR * 0.05, -c.headR * 0.55])
    : null;
  // Full ellipsoid nudged up-back: its intersection with the skull ellipsoid
  // forms a smooth high hairline; the face emerges clean at the front.
  const hair = ball(c.headR, 14, 10, [0.97, 1.08, 1.0], [0, hc + 0.015, -0.022]);
  const hairBack = gender === 'female'
    ? ball(c.headR * 0.85, 10, 8, [0.85, 1.75, 0.7], [0, hc - c.headR * 0.55, -c.headR * 0.58])
    : null;
  const beard = c.beardFull > 0
    ? ball(c.headR * 0.66 * c.beardFull, 10, 8, [0.85, 1.1, 0.7], [0, hc - c.headR * 0.72, c.headR * 0.5])
    : null;
  const nose = ball(0.016, 6, 5, [0.8, 1.25, 1.05], [0, hc - c.headR * 0.08, c.headR * 1.0]);

  // warpaint: band across the eyes + ring around each upper arm
  const paintFace = new THREE.SphereGeometry(c.headR * 1.005, 12, 3, Math.PI / 2 - 0.85, 1.7, 1.28, 0.36);
  paintFace.scale(0.94, 1.12, 1.04);
  paintFace.translate(0, hc, 0);
  const paintArm = new THREE.TorusGeometry(0.056 * c.limbR + 0.006, 0.012, 4, 10);
  paintArm.rotateX(Math.PI / 2);
  paintArm.translate(0, -c.upperArm * 0.45, 0);

  const trim = new THREE.TorusGeometry(0.178, 0.017, 5, 16);
  trim.rotateX(Math.PI / 2);
  trim.scale(c.torsoW, 1, c.torsoD);
  trim.translate(0, 0.80 * c.torsoLen, 0);
  const flap = new THREE.BoxGeometry(0.13, 0.20, 0.024);
  flap.rotateX(-0.1);
  flap.translate(0, -0.20, 0.17 * c.torsoD);

  let strap: Geo | null = null;
  let necklace: Geo | null = null;
  let tooth: Geo | null = null;
  if (species === 'sapiens') {
    strap = new THREE.TorusGeometry(0.205, 0.02, 5, 18);
    strap.rotateX(Math.PI / 2);
    strap.scale(c.torsoW * 0.92, 1, c.torsoD * 1.05);
    strap.rotateZ(0.55);
    strap.translate(0, 0.60 * c.torsoLen, 0);
    necklace = new THREE.TorusGeometry(0.085, 0.011, 4, 14);
    necklace.rotateX(Math.PI / 2 + 0.6);
    necklace.translate(0, c.torsoLen - 0.025, 0.05);
    tooth = new THREE.ConeGeometry(0.012, 0.05, 5);
    tooth.rotateX(Math.PI);
  }
  let pelt: Geo | null = null;
  if (species === 'neanderthal') { // shoulder fur dome
    pelt = new THREE.SphereGeometry(c.shoulderHalf + 0.06, 14, 6, 0, Math.PI * 2, 0, Math.PI * 0.55);
    pelt.scale(1, 0.42, 0.70);
    pelt.translate(0, c.torsoLen - 0.03, 0);
  }

  const foot = new THREE.BoxGeometry(0.10 * c.limbR, 0.07, 0.24);
  foot.translate(0, -0.035, 0.06);
  const footWrap = new THREE.BoxGeometry(0.105 * c.limbR, 0.10, 0.125);
  footWrap.translate(0, 0.01, 0.01);
  const hand = new THREE.SphereGeometry(0.05 * c.limbR, 8, 6);
  hand.scale(0.7, 1.3, 0.55);

  const geo: CavemanGeo = {
    torso: lathe(scaleT(TORSO_PTS), 20, c.torsoW, c.torsoD),
    wrap: lathe(scaleT(WRAP_PTS), 16, c.torsoW, c.torsoD),
    trim, loin: lathe(LOIN_PTS, 14, c.torsoW, c.torsoD), flap,
    strap, pelt, necklace, tooth,
    head, brow, occiput, hair, hairBack, beard, nose,
    eyeball: new THREE.SphereGeometry(0.014, 6, 5),
    paintFace, paintArm,
    upperArm: limbGeo(0.056 * c.limbR, c.upperArm),
    foreArm: limbGeo(0.047 * c.limbR, c.foreArm),
    hand,
    thigh: limbGeo(0.078 * c.limbR, c.thigh),
    shin: limbGeo(0.058 * c.limbR, c.shin),
    foot, footWrap,
  };
  geoCache.set(key, geo);
  return geo;
};
