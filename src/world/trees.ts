import * as THREE from 'three';
import { Tree } from '@dgreenheck/ez-tree';

/** Leaf instances cast shadows. Orchestrator: flip to false if fps drops below budget. */
export const LEAVES_CAST_SHADOW = true;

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

/** 5 taiga pine variants, heights 6-14 m, seed-varied density and lean. */
const SPECS: VariantSpec[] = [
  { name: 'pine-small', seed: 1071, height: 6, branches: 24, branchLen: 1.3, leafCount: 9, leafSize: 1.25, lean: 0.06, gnarl: 0.06 },
  { name: 'pine-mid', seed: 2304, height: 8.5, branches: 30, branchLen: 1.7, leafCount: 9, leafSize: 1.45, lean: 0.03, gnarl: 0.05 },
  { name: 'pine-tall', seed: 3911, height: 11, branches: 36, branchLen: 2.1, leafCount: 10, leafSize: 1.55, lean: 0.04, gnarl: 0.05 },
  { name: 'pine-giant', seed: 4583, height: 14, branches: 42, branchLen: 2.5, leafCount: 10, leafSize: 1.7, lean: 0.02, gnarl: 0.04 },
  { name: 'pine-leaning', seed: 5240, height: 9.5, branches: 22, branchLen: 1.9, leafCount: 8, leafSize: 1.5, lean: 0.14, gnarl: 0.12 },
];

const BARK_TINT = 0x8a7a66; // greyer dead-winter bark
const LEAF_TINT = new THREE.Color(0x7c8f84); // grey-green winter spruce (multiplied with needle map; sRGB→linear darkens it ~3x)
const SNOW_TINT = new THREE.Color(0xdce6ec); // light snow dusting on upper canopy

function applySpec(tree: Tree, s: VariantSpec): void {
  tree.loadPreset('Pine Medium');
  const o = tree.options;
  o.seed = s.seed;
  o.bark.tint = BARK_TINT;
  o.bark.textured = true;
  const b = o.branch;
  b.levels = 1;
  b.length[0] = s.height;
  b.length[1] = s.branchLen;
  b.radius[0] = s.height * 0.02;
  b.radius[1] = 0.3; // fraction of parent radius at attach point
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
  l.alphaTest = 0.35;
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
    const snow = THREE.MathUtils.smoothstep(t, 0.6, 1) * 0.45; // visible frost on upper canopy
    c.copy(LEAF_TINT).lerp(SNOW_TINT, snow);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

/** Rebuild ez-tree's Phong materials as Standard PBR, keeping its embedded textures. */
function extractMaterials(tree: Tree): { branchMat: THREE.MeshStandardMaterial; leafMat: THREE.MeshStandardMaterial } {
  const srcB = tree.branchesMesh.material as THREE.MeshPhongMaterial & { roughnessMap?: THREE.Texture };
  const branchMat = new THREE.MeshStandardMaterial({
    map: srcB.map,
    normalMap: srcB.normalMap,
    color: srcB.color.clone(),
    roughness: 0.95,
  });
  if (srcB.roughnessMap) {
    branchMat.roughnessMap = srcB.roughnessMap;
    branchMat.roughness = 1;
  }
  if (srcB.aoMap) {
    srcB.aoMap.channel = 0; // ez-tree geometry only has uv channel 0
    branchMat.aoMap = srcB.aoMap;
  }
  const srcL = tree.leavesMesh.material as THREE.MeshPhongMaterial;
  const leafMat = new THREE.MeshStandardMaterial({
    map: srcL.map, // needle billboard texture, alpha in map
    alphaTest: 0.35, // lower than 0.5 so distant mips keep canopy density
    side: THREE.DoubleSide,
    vertexColors: true, // winter tint + snow baked per-vertex
    roughness: 0.9,
    metalness: 0,
  });
  return { branchMat, leafMat };
}

/** Generate all tree variants once at startup. Budget-guarded: keeps >=4 variants under 2 s. */
export function generateTreeVariants(): TreeVariant[] {
  const t0 = performance.now();
  const out: TreeVariant[] = [];
  for (const spec of SPECS) {
    if (out.length >= 4 && performance.now() - t0 > 1500) break;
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
