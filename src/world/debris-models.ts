/**
 * GLB loader helpers for the Debris system.
 * Loads gltfpack-compressed photoscan models and extracts named geometry+material
 * pairs for use with InstancedMesh. Each returned MeshEntry has an optional bbox
 * so callers can normalise scale.
 *
 * Also exports placeWave2() — generic instancer for wave2 GLBs, keeping debris.ts
 * under the 300-line limit.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mulberry32 } from '../core/rng';
import type { Terrain } from './terrain';

export interface MeshEntry {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  bbox: THREE.Box3;
  /** longest axis extent in metres (un-scaled) */
  extent: number;
}

const loader = new GLTFLoader();

function applyAnisotropy(mat: THREE.Material, aniso: number): void {
  if (!(mat instanceof THREE.MeshStandardMaterial)) return;
  for (const key of ['map', 'normalMap', 'roughnessMap', 'aoMap', 'metalnessMap'] as const) {
    const t = mat[key as keyof THREE.MeshStandardMaterial] as THREE.Texture | null;
    if (t) t.anisotropy = aniso;
  }
}

/** Load a GLB and return one MeshEntry per Mesh node found. */
export function loadGLB(url: string): Promise<MeshEntry[]> {
  return new Promise((resolve) => {
    loader.load(
      url,
      (gltf) => {
        const entries: MeshEntry[] = [];
        gltf.scene.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          const geo = obj.geometry as THREE.BufferGeometry;
          geo.computeBoundingBox();
          const bbox = geo.boundingBox!.clone();
          const size = new THREE.Vector3();
          bbox.getSize(size);
          const extent = Math.max(size.x, size.y, size.z);
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => applyAnisotropy(m, 4));
          // Use first material; if multi-material, merge is safe for opaque photoscans
          const mat = mats[0] as THREE.Material;
          entries.push({ geo, mat, bbox, extent });
        });
        resolve(entries);
      },
      undefined,
      (err) => {
        console.warn('[debris-models] failed to load', url, err);
        resolve([]); // graceful degradation
      },
    );
  });
}

/** Scale to target a given metric size from the model's raw extent. */
export function targetScale(entry: MeshEntry, targetM: number): number {
  return entry.extent > 0 ? targetM / entry.extent : 1;
}

// Scratch objects for placeWave2 (not shared with debris.ts scratch set)
const _M = new THREE.Matrix4();
const _Q = new THREE.Quaternion();
const _E = new THREE.Euler();
const _P = new THREE.Vector3();
const _S = new THREE.Vector3();

export interface Wave2PlacedResult {
  mesh: THREE.InstancedMesh;
  count: number;
}

type RngFn = () => number;
type PlaceParams = { targetM: number; sinkFrac: number; tiltMax: number };

/**
 * Generic wave2 GLB instancer.
 * @param url       GLB path
 * @param n         desired instance count
 * @param seed      mulberry32 seed (deterministic)
 * @param accept    (h, slope) => boolean placement predicate
 * @param params    per-instance size/sink/tilt provider (receives rng)
 * @param terrain   height/slope sampler
 * @param meshFn    factory: (geo, mat, capacity) => InstancedMesh
 */
export async function placeWave2(
  url: string,
  n: number,
  seed: number,
  accept: (h: number, slope: number) => boolean,
  params: (rng: RngFn) => PlaceParams,
  terrain: Terrain,
  meshFn: (geo: THREE.BufferGeometry, mat: THREE.Material, n: number) => THREE.InstancedMesh,
): Promise<Wave2PlacedResult[]> {
  const entries = await loadGLB(url);
  if (entries.length === 0) return [];
  const rng = mulberry32(seed);
  const results: Wave2PlacedResult[] = [];

  for (const entry of entries) {
    const mesh = meshFn(entry.geo, entry.mat, n);
    let count = 0;
    for (let i = 0; i < n; i++) {
      // candidate sampling: reject camp clearing (hypot(x, z-8) < 16)
      let x = 0; let z = 0; let h = 0; let found = false;
      for (let attempt = 0; attempt < 32; attempt++) {
        const a = rng() * Math.PI * 2;
        const r = Math.sqrt(rng()) * 500;
        x = Math.cos(a) * r; z = Math.sin(a) * r;
        if (Math.hypot(x, z - 8) < 16) continue;
        h = terrain.height(x, z);
        const s = terrain.slope(x, z);
        if (!accept(h, s)) continue;
        found = true; break;
      }
      if (!found) continue;
      const { targetM, sinkFrac, tiltMax } = params(rng);
      const sc = targetScale(entry, targetM);
      const sink = sc * entry.extent * sinkFrac;
      _E.set((rng() - 0.5) * 2 * tiltMax, rng() * Math.PI * 2, (rng() - 0.5) * 2 * tiltMax);
      _Q.setFromEuler(_E);
      _S.setScalar(sc);
      mesh.setMatrixAt(count++, _M.compose(_P.set(x, h - sink, z), _Q, _S));
    }
    mesh.instanceMatrix.needsUpdate = true;
    results.push({ mesh, count });
  }
  return results;
}
