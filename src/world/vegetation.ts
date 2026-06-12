import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, WORLD_SEED } from '../core/rng';
import { Terrain, WORLD_SIZE } from './terrain';

const TREES = 1100;
const ROCKS = 700;
const TUFTS = 9000;

/** Instanced pines, boulders, and dry-grass tufts scattered deterministically. */
export function buildVegetation(scene: THREE.Scene, terrain: Terrain): void {
  const rng = mulberry32(WORLD_SEED + 1);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();

  // --- Pines: trunk + 3 cone tiers merged into one geometry
  const trunk = new THREE.CylinderGeometry(0.16, 0.34, 2.4, 6);
  trunk.translate(0, 1.2, 0);
  const tiers: THREE.BufferGeometry[] = [trunk];
  for (let t = 0; t < 3; t++) {
    const cone = new THREE.ConeGeometry(1.9 - t * 0.55, 2.6, 8);
    cone.translate(0, 2.6 + t * 1.7, 0);
    tiers.push(cone);
  }
  const pineGeo = mergeGeometries(tiers);
  const pineMat = new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true });
  const pines = new THREE.InstancedMesh(pineGeo, pineMat, TREES);
  pines.castShadow = true;
  pines.receiveShadow = true;

  let placed = 0;
  let guard = 0;
  while (placed < TREES && guard++ < TREES * 30) {
    const x = (rng() * 2 - 1) * (WORLD_SIZE / 2 - 20);
    const z = (rng() * 2 - 1) * (WORLD_SIZE / 2 - 20);
    const h = terrain.height(x, z);
    if (h < 2 || h > 58 || terrain.slope(x, z) > 0.5) continue;
    if (Math.sqrt(x * x + z * z) < 30) continue; // keep camp clearing open
    const s = 0.8 + rng() * 1.5;
    q.setFromAxisAngle(up, rng() * Math.PI * 2);
    m.compose(new THREE.Vector3(x, h - 0.1, z), q, new THREE.Vector3(s, s * (0.9 + rng() * 0.3), s));
    pines.setMatrixAt(placed, m);
    col.setHSL(0.33 + rng() * 0.03, 0.32 + rng() * 0.15, 0.16 + rng() * 0.07);
    pines.setColorAt(placed, col);
    placed++;
  }
  pines.count = placed;
  scene.add(pines);

  // --- Boulders: jittered icosahedron
  const rockGeo = new THREE.IcosahedronGeometry(1, 1);
  const rp = rockGeo.attributes.position as THREE.BufferAttribute;
  const jr = mulberry32(WORLD_SEED + 2);
  for (let i = 0; i < rp.count; i++) {
    rp.setXYZ(i, rp.getX(i) * (0.75 + jr() * 0.5), rp.getY(i) * (0.6 + jr() * 0.5), rp.getZ(i) * (0.75 + jr() * 0.5));
  }
  rockGeo.computeVertexNormals();
  const rockMat = new THREE.MeshStandardMaterial({ roughness: 0.98, flatShading: true });
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, ROCKS);
  rocks.castShadow = true;
  rocks.receiveShadow = true;

  placed = 0;
  guard = 0;
  while (placed < ROCKS && guard++ < ROCKS * 30) {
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
  const blade = new THREE.BufferGeometry();
  const verts: number[] = [];
  const br = mulberry32(WORLD_SEED + 3);
  for (let b = 0; b < 5; b++) {
    const a = (b / 5) * Math.PI * 2 + br() * 0.6;
    const lean = 0.25 + br() * 0.3;
    const hgt = 0.5 + br() * 0.4;
    const dx = Math.cos(a), dz = Math.sin(a);
    verts.push(-dx * 0.04, 0, -dz * 0.04, dx * 0.04, 0, dz * 0.04, dx * lean, hgt, dz * lean);
  }
  blade.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  blade.computeVertexNormals();
  const tuftMat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 1 });
  const tufts = new THREE.InstancedMesh(blade, tuftMat, TUFTS);

  placed = 0;
  guard = 0;
  while (placed < TUFTS && guard++ < TUFTS * 20) {
    const x = (rng() * 2 - 1) * (WORLD_SIZE / 2 - 10);
    const z = (rng() * 2 - 1) * (WORLD_SIZE / 2 - 10);
    const h = terrain.height(x, z);
    if (h < 1 || h > 50 || terrain.slope(x, z) > 0.55) continue;
    const s = 0.7 + rng() * 1.1;
    q.setFromAxisAngle(up, rng() * Math.PI * 2);
    m.compose(new THREE.Vector3(x, h, z), q, new THREE.Vector3(s, s, s));
    tufts.setMatrixAt(placed, m);
    col.setHSL(0.11 + rng() * 0.04, 0.45 + rng() * 0.2, 0.32 + rng() * 0.12);
    tufts.setColorAt(placed, col);
    placed++;
  }
  tufts.count = placed;
  scene.add(tufts);
}
