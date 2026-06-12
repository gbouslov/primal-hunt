/**
 * GLB loader helpers for the Debris system.
 * Loads gltfpack-compressed photoscan models and extracts named geometry+material
 * pairs for use with InstancedMesh. Each returned MeshEntry has an optional bbox
 * so callers can normalise scale.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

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
