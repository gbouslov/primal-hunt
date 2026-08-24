import * as THREE from 'three';
import { mulberry32, WORLD_SEED } from '../core/rng';
import { Terrain, WORLD_SIZE } from './terrain';
import { DEFAULT_WORLD_ID, worldPreset, type WorldPreset } from './worlds';
const treesReady = import('./trees'); // fetch starts at page load, resolves before world boot

const TREES = 700;
const ROCKS = 450;
const TUFTS = 5500;

/** Instanced ez-tree taiga pines, boulders, and dry-grass tufts scattered deterministically. */
export async function buildVegetation(
  scene: THREE.Scene, terrain: Terrain, opts: { world?: WorldPreset | string } = {},
): Promise<void> {
  const { generateTreeVariants, LEAVES_CAST_SHADOW } = await treesReady;
  const world = typeof opts.world === 'object' ? opts.world : worldPreset(opts.world ?? DEFAULT_WORLD_ID);
  const rng = mulberry32(WORLD_SEED + 1 + world.terrainSeedOffset);
  const treeTarget = Math.round(TREES * world.vegetation.trees);
  const rockTarget = Math.round(ROCKS * world.vegetation.rocks);
  const tuftTarget = Math.round(TUFTS * world.vegetation.tufts);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const tilt = new THREE.Quaternion();
  const tiltAxis = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();

  // --- Taiga pines: ez-tree variants, one InstancedMesh per variant per part
  const variants = generateTreeVariants();
  const buckets = variants.map(() => ({ matrices: [] as THREE.Matrix4[], shades: [] as number[] }));

  let placed = 0;
  let guard = 0;
  while (placed < treeTarget && guard++ < treeTarget * 30) {
    const x = (rng() * 2 - 1) * (WORLD_SIZE / 2 - 20);
    const z = (rng() * 2 - 1) * (WORLD_SIZE / 2 - 20);
    const h = terrain.height(x, z);
    if (h < 2 || h > 58 || terrain.slope(x, z) > 0.5) continue;
    if (Math.sqrt(x * x + z * z) < 30) continue; // keep camp clearing open
    const v = Math.floor(rng() * variants.length) % variants.length;
    const s = 0.85 + rng() * 0.4; // variants carry intrinsic 6-14m heights
    q.setFromAxisAngle(up, rng() * Math.PI * 2);
    const a = rng() * Math.PI * 2;
    tilt.setFromAxisAngle(tiltAxis.set(Math.cos(a), 0, Math.sin(a)), rng() * 0.06);
    q.premultiply(tilt); // slight per-instance lean
    m.compose(new THREE.Vector3(x, h - 0.15, z), q, new THREE.Vector3(s, s, s));
    buckets[v].matrices.push(m.clone());
    buckets[v].shades.push(0.82 + rng() * 0.18);
    placed++;
  }

  for (let v = 0; v < variants.length; v++) {
    const { matrices, shades } = buckets[v];
    if (matrices.length === 0) continue;
    const branches = new THREE.InstancedMesh(variants[v].branchGeo, variants[v].branchMat, matrices.length);
    const leaves = new THREE.InstancedMesh(variants[v].leafGeo, variants[v].leafMat, matrices.length);
    branches.castShadow = true;
    branches.receiveShadow = true;
    leaves.castShadow = LEAVES_CAST_SHADOW;
    leaves.receiveShadow = true;
    for (let i = 0; i < matrices.length; i++) {
      branches.setMatrixAt(i, matrices[i]);
      leaves.setMatrixAt(i, matrices[i]);
      // Leaves: neutral grey shade (original behavior)
      col.setScalar(shades[i]);
      leaves.setColorAt(i, col);
      // Trunks: warm bark-brown — 3× boost so trunks read as bark-brown, not
      // near-black silhouettes. Instance color multiplies the material's BARK_TINT
      // (0x8a7a66 ≈ 0.54,0.48,0.40 linear); ×2.8-3.2 lifts the diffuse to a
      // visible warm bark tone at mid-distance without IBL on PBR.
      col.setRGB(shades[i] * 3.0, shades[i] * 2.5, shades[i] * 1.9);
      branches.setColorAt(i, col);
    }
    scene.add(branches);
    scene.add(leaves);
  }

  // --- Boulders: jittered icosahedron
  const rockGeo = new THREE.IcosahedronGeometry(1, 1);
  const rp = rockGeo.attributes.position as THREE.BufferAttribute;
  const jr = mulberry32(WORLD_SEED + 2);
  for (let i = 0; i < rp.count; i++) {
    rp.setXYZ(i, rp.getX(i) * (0.75 + jr() * 0.5), rp.getY(i) * (0.6 + jr() * 0.5), rp.getZ(i) * (0.75 + jr() * 0.5));
  }
  rockGeo.computeVertexNormals();
  const rockMat = new THREE.MeshStandardMaterial({ roughness: 0.98, flatShading: true });
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockTarget);
  rocks.castShadow = true;
  rocks.receiveShadow = true;

  placed = 0;
  guard = 0;
  while (placed < rockTarget && guard++ < rockTarget * 30) {
    const x = (rng() * 2 - 1) * (WORLD_SIZE / 2 - 10);
    const z = (rng() * 2 - 1) * (WORLD_SIZE / 2 - 10);
    const h = terrain.height(x, z);
    if (terrain.slope(x, z) > 1.1) continue;
    const s = 0.4 + rng() * rng() * 3.2;
    q.setFromAxisAngle(up, rng() * Math.PI * 2);
    m.compose(new THREE.Vector3(x, h + s * 0.15, z), q, new THREE.Vector3(s, s * (0.7 + rng() * 0.5), s));
    rocks.setMatrixAt(placed, m);
    const g = 0.36 + rng() * 0.14;
    rocks.setColorAt(placed, col.setRGB(g, g * 0.97, g * 0.92));
    placed++;
  }
  rocks.count = placed;
  scene.add(rocks);

  // --- Dry grass tufts: fan of 5 thin triangles, double-sided
  // Color: frosted pale-straw (desaturated, cool) — HSL hue ~0.11 (yellow) was
  // reading as neon gold. Fix: push hue toward 0.09-0.10, slash saturation to
  // 0.12-0.18, raise lightness to 0.44-0.54.  Smaller scale cap (max ×0.8 vs ×1.1)
  // so they read as clumps rather than spikes. No emissive — roughness=1 is correct.
  const blade = new THREE.BufferGeometry();
  const verts: number[] = [];
  const br = mulberry32(WORLD_SEED + 3);
  for (let b = 0; b < 5; b++) {
    const a = (b / 5) * Math.PI * 2 + br() * 0.6;
    const lean = 0.20 + br() * 0.25; // slightly less lean so tips don't spike out
    const hgt = 0.38 + br() * 0.28; // shorter — straw clump, not caltrop
    const dx = Math.cos(a), dz = Math.sin(a);
    verts.push(-dx * 0.035, 0, -dz * 0.035, dx * 0.035, 0, dz * 0.035, dx * lean, hgt, dz * lean);
  }
  blade.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  blade.computeVertexNormals();
  const tuftMat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 1 });
  const tufts = new THREE.InstancedMesh(blade, tuftMat, tuftTarget);

  placed = 0;
  guard = 0;
  while (placed < tuftTarget && guard++ < tuftTarget * 20) {
    const x = (rng() * 2 - 1) * (WORLD_SIZE / 2 - 10);
    const z = (rng() * 2 - 1) * (WORLD_SIZE / 2 - 10);
    const h = terrain.height(x, z);
    if (h < 1 || h > 50 || terrain.slope(x, z) > 0.55) continue;
    const s = 0.55 + rng() * 0.8; // smaller max — keeps them as clumps, not spires
    q.setFromAxisAngle(up, rng() * Math.PI * 2);
    m.compose(new THREE.Vector3(x, h, z), q, new THREE.Vector3(s, s, s));
    tufts.setMatrixAt(placed, m);
    // Frosted pale-straw: hue 0.09-0.10 (cool wheat), sat 0.12-0.18, light 0.44-0.54
    col.setHSL(0.09 + rng() * 0.025, 0.12 + rng() * 0.08, 0.44 + rng() * 0.10);
    tufts.setColorAt(placed, col);
    placed++;
  }
  tufts.count = placed;
  scene.add(tufts);
}
