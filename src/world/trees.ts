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
  height: number; // trunk length, metres
  branches: number; // child branches off the trunk
  branchLen: number; // child branch length, metres
  leafCount: number; // needle cards per branch
  leafSize: number;
  lean: number; // lateral component of growth force (slight trunk lean)
  gnarl: number;
}

/**
 * 7 taiga pine variants, heights 6-16 m, seed-varied density and lean.
 * Two new variants: "ancient" tall-gnarled pine (15-16m) and wind-bent leaning pine.
 */
const SPECS: VariantSpec[] = [
  { name: 'pine-small',   seed: 1071, height: 6,    branches: 24, branchLen: 1.3, leafCount: 9,  leafSize: 1.25, lean: 0.06, gnarl: 0.06 },
  { name: 'pine-mid',     seed: 2304, height: 8.5,  branches: 30, branchLen: 1.7, leafCount: 9,  leafSize: 1.45, lean: 0.03, gnarl: 0.05 },
  { name: 'pine-tall',    seed: 3911, height: 11,   branches: 36, branchLen: 2.1, leafCount: 10, leafSize: 1.55, lean: 0.04, gnarl: 0.05 },
  { name: 'pine-giant',   seed: 4583, height: 14,   branches: 42, branchLen: 2.5, leafCount: 10, leafSize: 1.7,  lean: 0.02, gnarl: 0.04 },
  { name: 'pine-leaning', seed: 5240, height: 9.5,  branches: 22, branchLen: 1.9, leafCount: 8,  leafSize: 1.5,  lean: 0.14, gnarl: 0.12 },
  // Ancient pine: very tall, heavily gnarled, sparse upper crown — distinctive skyline silhouette
  { name: 'pine-ancient', seed: 6187, height: 15.5, branches: 28, branchLen: 2.8, leafCount: 7,  leafSize: 1.65, lean: 0.05, gnarl: 0.18 },
  // Wind-bent pine: strong directional lean, one-sided crown — reads clearly from side angles
  { name: 'pine-windswept', seed: 7392, height: 10, branches: 20, branchLen: 2.2, leafCount: 8,  leafSize: 1.55, lean: 0.22, gnarl: 0.15 },
];
const MAX_RUNTIME_VARIANTS = 3;

/**
 * Frosted blue-green: desaturated cool hue, neither lush nor olive.
 * vegetation.ts multiplies by a per-instance shade (0.82–1.0) before vertex color bake.
 * The branchMat boost col.setRGB(s*3.0, s*2.5, s*1.9) is applied by vegetation, so we
 * pick a bark base color that divided by those multipliers lands on correct bark tone.
 * At shade=1: boost = (3, 2.5, 1.9) * branchMat.color. We want final ~0.28,0.23,0.17
 * (warm-grey bark in linear space). Divide: 0.28/3=0.093, 0.23/2.5=0.092, 0.17/1.9=0.089.
 * Pick uniform ~0.09 which in hex (gamma) ≈ 0x555555 * correction → use 0x7a6e62 sRGB
 * (gamma-correct to linear ~0.19,0.17,0.14); after boost: 0.57,0.42,0.27 — warm tan bark.
 */
const BARK_COLOR = 0x7a6e62;

/**
 * Frosted steel-blue spruce needles — cold steppe, NOT lush summer green.
 * Per ART-DIRECTION: "cold winter steppe", amber vs steel-blue contrast.
 * vegetation.ts multiplies per-instance shade into vertexColors after this bake,
 * so we bake at the "full brightness" anchor; the shade darkens correctly per instance.
 */
const LEAF_TINT = new THREE.Color(0x6b8496);   // desaturated arctic blue-green
const SNOW_TINT = new THREE.Color(0xdce6ec);   // light frost dusting on upper canopy

// ---------------------------------------------------------------------------
// Bark textures: load at module level so images are in-flight before first render.
// TextureLoader.load() returns the Texture object immediately; GPU upload happens
// once the image resolves — this is Three.js standard deferred pattern.
// ---------------------------------------------------------------------------
const _loader = new THREE.TextureLoader();
const ROOT = '/assets/textures/pine_bark';

const barkDiffMap = _loader.load(`${ROOT}/pine_bark_diff_1k.jpg`);
barkDiffMap.colorSpace   = THREE.SRGBColorSpace;
barkDiffMap.wrapS        = THREE.RepeatWrapping;
barkDiffMap.wrapT        = THREE.RepeatWrapping;
// ez-tree branch UVs: U = circumference 0→1, V alternates 0/1 per ring section.
// Each pair of rings = one full V tile. Trunk uses sections[0]=8 → 4 vertical tiles.
// To keep bark scale natural (~0.5m per repeat), we tile 4× vertically.
barkDiffMap.repeat.set(1, 4);

const barkNorMap = _loader.load(`${ROOT}/pine_bark_nor_gl_1k.jpg`);
barkNorMap.wrapS  = THREE.RepeatWrapping;
barkNorMap.wrapT  = THREE.RepeatWrapping;
barkNorMap.repeat.set(1, 4);

const barkArmMap = _loader.load(`${ROOT}/pine_bark_arm_1k.jpg`);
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
  b.levels = 1;
  b.length[0] = s.height;
  b.length[1] = s.branchLen;
  b.radius[0] = s.height * 0.02;
  b.radius[1] = 0.3;
  b.children[0] = s.branches;
  b.children[1] = 0;
  b.sections[0] = 8;
  b.sections[1] = 3;
  b.segments[0] = 6;
  b.segments[1] = 3;
  b.gnarliness[0] = s.gnarl;
  b.gnarliness[1] = 0.1;
  b.force.direction.x = s.lean;
  b.force.direction.y = 1;
  b.force.strength = 0.02;
  const l = o.leaves;
  l.count = s.leafCount;
  l.size = s.leafSize;
  l.sizeVariance = 0.3;
  l.alphaTest = 0.5;  // raised from 0.35 to kill halo fringing on needle billboards
}

/** Bake winter tint + snow dusting into leaf vertex colors (top of canopy whitens). */
function addLeafColors(geo: THREE.BufferGeometry): void {
  geo.computeBoundingBox();
  const bb = geo.boundingBox as THREE.Box3;
  const span = Math.max(bb.max.y - bb.min.y, 1e-3);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - bb.min.y) / span;
    const snow = THREE.MathUtils.smoothstep(t, 0.6, 1) * 0.45;
    c.copy(LEAF_TINT).lerp(SNOW_TINT, snow);
    colors[i * 3]     = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

/**
 * Rebuild ez-tree's Phong materials as Standard PBR.
 * Bark: replace ez-tree's embedded atlas map with our Poly Haven pine_bark 1k diff+nor+arm.
 * Leaves: keep ez-tree's needle billboard alpha map; raise alphaTest, add subtle emissive
 *         so low sun reads through canopy depth instead of silhouetting to pure black.
 */
function extractMaterials(tree: Tree): { branchMat: THREE.MeshStandardMaterial; leafMat: THREE.MeshStandardMaterial } {
  const srcB = tree.branchesMesh.material as THREE.MeshPhongMaterial & { roughnessMap?: THREE.Texture };

  const branchMat = new THREE.MeshStandardMaterial({
    // Poly Haven pine_bark diff replaces ez-tree's tiled atlas — much more readable at 1-2m
    map: barkDiffMap,
    normalMap: barkNorMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    // ARM packs AO(r) + Roughness(g) + Metalness(b) — use as roughnessMap + aoMap
    roughnessMap: barkArmMap,
    roughness: 1.0,
    metalnessMap: barkArmMap,
    metalness: 0.0,
    aoMap: barkArmMap,
    aoMapIntensity: 0.6,
    color: new THREE.Color(BARK_COLOR),
  });
  // If ez-tree also has an AO map on channel 0, we already cover it with the ARM map.
  if (srcB.aoMap) {
    srcB.aoMap.channel = 0;
  }

  const srcL = tree.leavesMesh.material as THREE.MeshPhongMaterial;
  // Needle emissive: leaf color * 0.06 — subtle backlit glow so canopy interiors aren't
  // dead black; keeps the amber-vs-blue contrast but stops full silhouette dropout.
  const emissiveCol = LEAF_TINT.clone().multiplyScalar(0.06);
  const leafMat = new THREE.MeshStandardMaterial({
    map: srcL.map,       // needle billboard texture; alpha in .a of map
    alphaTest: 0.5,      // high enough to kill halo fringing, still keep mid-range mips
    side: THREE.DoubleSide,
    vertexColors: true,  // winter tint + snow baked per-vertex in addLeafColors
    roughness: 0.88,
    metalness: 0,
    emissive: emissiveCol,
    emissiveIntensity: 1.0,
  });
  return { branchMat, leafMat };
}

/** Generate runtime tree variants once at startup. Keep the visual family, cap draw calls. */
export function generateTreeVariants(): TreeVariant[] {
  const t0 = performance.now();
  const out: TreeVariant[] = [];
  for (const spec of SPECS) {
    if (out.length >= MAX_RUNTIME_VARIANTS) break;
    if (out.length >= 2 && performance.now() - t0 > 1200) break;
    const tree = new Tree();
    applySpec(tree, spec);
    tree.generate();
    const branchGeo = tree.branchesMesh.geometry;
    const leafGeo = tree.leavesMesh.geometry;
    addLeafColors(leafGeo);
    out.push({ name: spec.name, branchGeo, leafGeo, ...extractMaterials(tree) });
  }
  return out;
}
