import * as THREE from 'three';
import { Tree } from '@dgreenheck/ez-tree';

/** Leaf instances cast shadows. Orchestrator: flip to false if fps drops below budget. */
export const LEAVES_CAST_SHADOW = false;

export interface TreeVariant {
  name: string;
  branchGeo: THREE.BufferGeometry;
  branchMat: THREE.MeshStandardMaterial;
  leafGeo: THREE.BufferGeometry;
  leafMat: THREE.MeshStandardMaterial;
}

interface VariantSpec {
  name: string;
  seed: number;
  height: number;
  branches: number;
  branchLen: number;
  leafCount: number;
  leafSize: number;
  lean: number;
  gnarl: number;
  trunkRadius: number;
}

/**
 * 7 taiga pine variants, heights 6–16 m.
 * Leaf counts pushed high for crown MASS rather than individual billboard visibility.
 * Larger leaves + more count = solid-looking foliage tier at mid-distance.
 */
const SPECS: VariantSpec[] = [
  // Slim young pine — tight spire, good filler
  { name: 'pine-small',     seed: 1071, height: 6,    branches: 26, branchLen: 1.3, leafCount: 16, leafSize: 1.35, lean: 0.06, gnarl: 0.06, trunkRadius: 0.020 },
  // Classic mid — layered tiers, the archetype
  { name: 'pine-mid',       seed: 2304, height: 8.5,  branches: 32, branchLen: 1.9, leafCount: 18, leafSize: 1.55, lean: 0.03, gnarl: 0.05, trunkRadius: 0.022 },
  // Tall dense — bulky crown mass
  { name: 'pine-tall',      seed: 3911, height: 11,   branches: 38, branchLen: 2.3, leafCount: 20, leafSize: 1.75, lean: 0.04, gnarl: 0.05, trunkRadius: 0.024 },
  // Giant patriarch
  { name: 'pine-giant',     seed: 4583, height: 14,   branches: 44, branchLen: 2.7, leafCount: 22, leafSize: 1.9,  lean: 0.02, gnarl: 0.04, trunkRadius: 0.028 },
  // Wind-bent — one-sided crown
  { name: 'pine-leaning',   seed: 5240, height: 9.5,  branches: 24, branchLen: 2.1, leafCount: 17, leafSize: 1.6,  lean: 0.18, gnarl: 0.14, trunkRadius: 0.022 },
  // Ancient gnarled — sparse but dramatic
  { name: 'pine-ancient',   seed: 6187, height: 15.5, branches: 30, branchLen: 3.1, leafCount: 15, leafSize: 1.8,  lean: 0.05, gnarl: 0.22, trunkRadius: 0.030 },
  // Windswept extreme
  { name: 'pine-windswept', seed: 7392, height: 10,   branches: 22, branchLen: 2.5, leafCount: 15, leafSize: 1.7,  lean: 0.26, gnarl: 0.18, trunkRadius: 0.020 },
];

const MAX_RUNTIME_VARIANTS = 5;

// ---------------------------------------------------------------------------
// Color palette — cold mammoth steppe
// ---------------------------------------------------------------------------

/**
 * Bark: warm-ash grey.
 * vegetation.ts boosts branch instance color by (3.0, 2.5, 1.9) * shade.
 * Final bark target ~0.30,0.24,0.17 linear at shade=0.91.
 * sRGB 0x6b6359.
 */
const BARK_COLOR = 0x6b6359;

/** Steel-blue frosted needles — main mid-crown tone */
const LEAF_TINT  = new THREE.Color(0x5a7a8e);
/** Darker understorey — bottom of canopy, reads as shadow mass */
const LEAF_TINT2 = new THREE.Color(0x4a6858);
/** Snow-dusted crown tips — brighter white-ice */
const SNOW_TINT  = new THREE.Color(0xeef4ff);

// ---------------------------------------------------------------------------
// Procedural two-tone needle cluster texture
// ---------------------------------------------------------------------------

/**
 * Renders three overlapping needle shapes onto a 64x128 canvas.
 * Body: dark blue-green; upper 25%: frost white gradient.
 * Replaces the flat homogeneous rectangle of the default ez-tree atlas.
 */
function buildNeedleTexture(): THREE.CanvasTexture {
  const W = 64, H = 128;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);

  for (let n = 0; n < 3; n++) {
    const cx = W * (0.22 + n * 0.28);
    const bW  = W * 0.17;

    ctx.beginPath();
    ctx.moveTo(cx - bW, H * 0.03);
    ctx.lineTo(cx + bW, H * 0.03);
    ctx.quadraticCurveTo(cx + bW * 0.5, H * 0.58, cx, H * 0.97);
    ctx.quadraticCurveTo(cx - bW * 0.5, H * 0.58, cx - bW, H * 0.03);
    ctx.closePath();

    const grad = ctx.createLinearGradient(cx, H * 0.03, cx, H * 0.97);
    // Stronger dark-to-frost contrast: very dark base → mid blue-green → bright frost
    grad.addColorStop(0.00, 'rgba(42, 62, 52, 0.98)');  // very dark base
    grad.addColorStop(0.20, 'rgba(38, 58, 48, 0.97)');  // even darker mid-body
    grad.addColorStop(0.50, 'rgba(60, 90, 76, 0.92)');  // transition zone
    grad.addColorStop(0.72, 'rgba(140, 180, 200, 0.85)');// frost zone begins
    grad.addColorStop(0.87, 'rgba(200, 225, 238, 0.70)');// bright frost
    grad.addColorStop(1.00, 'rgba(220, 238, 248, 0.00)');// transparent tip
    ctx.fillStyle = grad;
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

let _needleTex: THREE.CanvasTexture | null = null;
function getNeedleTex(): THREE.CanvasTexture {
  if (!_needleTex) _needleTex = buildNeedleTexture();
  return _needleTex;
}

// ---------------------------------------------------------------------------
// Bark textures
// ---------------------------------------------------------------------------
const _loader = new THREE.TextureLoader();
const ROOT_BARK = '/assets/textures/pine_bark';

const barkDiffMap = _loader.load(`${ROOT_BARK}/pine_bark_diff_1k.jpg`);
barkDiffMap.colorSpace = THREE.SRGBColorSpace;
barkDiffMap.wrapS      = THREE.RepeatWrapping;
barkDiffMap.wrapT      = THREE.RepeatWrapping;
barkDiffMap.repeat.set(1, 4);

const barkNorMap = _loader.load(`${ROOT_BARK}/pine_bark_nor_gl_1k.jpg`);
barkNorMap.wrapS  = THREE.RepeatWrapping;
barkNorMap.wrapT  = THREE.RepeatWrapping;
barkNorMap.repeat.set(1, 4);

const barkArmMap = _loader.load(`${ROOT_BARK}/pine_bark_arm_1k.jpg`);
barkArmMap.wrapS  = THREE.RepeatWrapping;
barkArmMap.wrapT  = THREE.RepeatWrapping;
barkArmMap.repeat.set(1, 4);

// ---------------------------------------------------------------------------

function applySpec(tree: Tree, s: VariantSpec): void {
  tree.loadPreset('Pine Medium');
  const o = tree.options;
  o.seed = s.seed;
  o.bark.tint = BARK_COLOR;
  o.bark.textured = true;

  const b = o.branch;
  // Two branch levels: trunk (0) -> primary branches (1) -> sub-branches (2).
  // Level 2 adds organic texture and "layered tier" silhouette at mid-distance.
  // Keep level-2 count low (3) to stay within tri budget — just enough to break
  // the "stick-with-pom-poms" look from single-level branching.
  b.levels = 2;
  b.length[0] = s.height;
  b.length[1] = s.branchLen;
  b.length[2] = s.branchLen * 0.45;  // sub-branch: ~45% of primary length

  b.radius[0] = s.height * s.trunkRadius;
  b.radius[1] = 0.28;
  b.radius[2] = 0.12;

  b.children[0] = s.branches;
  b.children[1] = 3;   // 3 sub-branches per primary — enough for silhouette, not a tri bomb
  b.children[2] = 0;

  b.sections[0] = 10;
  b.sections[1] = 4;
  b.sections[2] = 3;
  b.segments[0] = 8;
  b.segments[1] = 4;
  b.segments[2] = 2;

  b.gnarliness[0] = s.gnarl;
  b.gnarliness[1] = s.gnarl * 0.7;
  b.gnarliness[2] = s.gnarl * 0.4;

  b.force.direction.x = s.lean;
  b.force.direction.y = 1;
  // z component: slight "droop" on primary branches — makes them look weighted by
  // accumulated snow load rather than pointing straight out. Signature cold-pine look.
  b.force.direction.z = -0.04;
  b.force.strength    = 0.03;

  const l = o.leaves;
  // Leaves attach at level 1 (primary branches) for density.
  // Slightly reduce leaf count since sub-branches now add visual complexity.
  l.count        = s.leafCount;
  l.size         = s.leafSize;
  l.sizeVariance = 0.45;  // high variance: breaks up "pom-pom" uniform spherical crown
  l.alphaTest    = 0.35;  // lower: keep more silhouette detail from tapered needle shape
}

/**
 * Three-zone vertex color bake:
 *   Bottom 30% -> LEAF_TINT2 (dark understorey shadow mass)
 *   Middle 40% -> LEAF_TINT  (standard frosted blue-green)
 *   Top 30%    -> SNOW_TINT  (snow load, up to 70% mix at apex)
 */
function addLeafColors(geo: THREE.BufferGeometry): void {
  geo.computeBoundingBox();
  const bb   = geo.boundingBox as THREE.Box3;
  const span = Math.max(bb.max.y - bb.min.y, 1e-3);
  const pos    = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t    = (pos.getY(i) - bb.min.y) / span;
    const midT  = THREE.MathUtils.smoothstep(t, 0.10, 0.38);
    const snowT = THREE.MathUtils.smoothstep(t, 0.65, 1.00) * 0.78;  // heavier snow load
    c.copy(LEAF_TINT2).lerp(LEAF_TINT, midT).lerp(SNOW_TINT, snowT);
    colors[i * 3]     = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function extractMaterials(): { branchMat: THREE.MeshStandardMaterial; leafMat: THREE.MeshStandardMaterial } {
  const branchMat = new THREE.MeshStandardMaterial({
    map:            barkDiffMap,
    normalMap:      barkNorMap,
    normalScale:    new THREE.Vector2(1.8, 1.8),
    roughnessMap:   barkArmMap,
    roughness:      1.0,
    metalnessMap:   barkArmMap,
    metalness:      0.0,
    aoMap:          barkArmMap,
    aoMapIntensity: 0.7,
    color:          new THREE.Color(BARK_COLOR),
  });

  // Subtle backlit emissive — lifted to 0.10 so dark understorey doesn't go dead black.
  const emissiveCol = LEAF_TINT2.clone().multiplyScalar(0.10);
  const leafMat = new THREE.MeshStandardMaterial({
    map:              getNeedleTex(),
    alphaTest:        0.38,  // slightly lower: preserves more of the needle silhouette mid-tones
    side:             THREE.DoubleSide,
    vertexColors:     true,
    roughness:        0.92,
    metalness:        0,
    emissive:         emissiveCol,
    emissiveIntensity: 1.0,
  });
  return { branchMat, leafMat };
}

/** Generate runtime tree variants once at startup. */
export function generateTreeVariants(): TreeVariant[] {
  const t0 = performance.now();
  const out: TreeVariant[] = [];

  for (const spec of SPECS) {
    if (out.length >= MAX_RUNTIME_VARIANTS) break;
    if (out.length >= 3 && performance.now() - t0 > 1800) break;
    const tree = new Tree();
    applySpec(tree, spec);
    tree.generate();
    const branchGeo = tree.branchesMesh.geometry;
    const leafGeo   = tree.leavesMesh.geometry;
    addLeafColors(leafGeo);
    out.push({ name: spec.name, branchGeo, leafGeo, ...extractMaterials() });
  }
  return out;
}
