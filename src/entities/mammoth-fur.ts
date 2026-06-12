import * as THREE from 'three';
import { mulberry32, WORLD_SEED } from '../core/rng';

/** Woolly mammoth coat: reddish-brown guard hair over darker under-wool. */
const PALETTE = ['#5a3a22', '#644126', '#6e4a2a', '#7a5230', '#4a2f1c', '#71492d'];
const BASE_COAT = '#69452a';

interface FurTextures {
  color: THREE.CanvasTexture;
  alpha: THREE.CanvasTexture;
}

let cached: FurTextures | null = null;

/** Deterministic strand-noise textures shared by every mammoth instance. */
export function furTextures(): FurTextures {
  if (cached) return cached;
  const S = 512;
  const rng = mulberry32(WORLD_SEED + 777);

  // alpha = strand reach: shell i discards texels below its height ratio,
  // so strand density thins naturally toward the outer shells.
  const ac = document.createElement('canvas');
  ac.width = ac.height = S;
  const actx = ac.getContext('2d')!;
  actx.fillStyle = '#000';
  actx.fillRect(0, 0, S, S);
  for (let i = 0; i < 30000; i++) {
    const v = 0.28 + 0.72 * Math.pow(rng(), 0.65);
    const g = Math.floor(v * 255);
    actx.fillStyle = `rgb(${g},${g},${g})`;
    const w = rng() < 0.22 ? 2 : 1;
    const h = rng() < 0.3 ? 3 : w; // occasional vertical streak = combed hair
    actx.fillRect(Math.floor(rng() * S), Math.floor(rng() * S), w, h);
  }

  const cc = document.createElement('canvas');
  cc.width = cc.height = S;
  const cctx = cc.getContext('2d')!;
  cctx.fillStyle = BASE_COAT;
  cctx.fillRect(0, 0, S, S);
  cctx.globalAlpha = 0.07; // low-frequency mottling
  for (let i = 0; i < 380; i++) {
    cctx.fillStyle = PALETTE[Math.floor(rng() * PALETTE.length)];
    cctx.beginPath();
    cctx.arc(rng() * S, rng() * S, 8 + rng() * 30, 0, Math.PI * 2);
    cctx.fill();
  }
  cctx.globalAlpha = 0.5; // per-strand hue speckle
  for (let i = 0; i < 22000; i++) {
    cctx.fillStyle = PALETTE[Math.floor(rng() * PALETTE.length)];
    cctx.fillRect(Math.floor(rng() * S), Math.floor(rng() * S), 1, rng() < 0.3 ? 3 : 1);
  }
  cctx.globalAlpha = 1;

  const color = new THREE.CanvasTexture(cc);
  color.wrapS = color.wrapT = THREE.RepeatWrapping;
  color.colorSpace = THREE.SRGBColorSpace;
  const alpha = new THREE.CanvasTexture(ac);
  alpha.wrapS = alpha.wrapT = THREE.RepeatWrapping;
  cached = { color, alpha };
  return cached;
}

/**
 * One MeshStandardMaterial per shell layer (shared across all body parts and
 * all mammoths — geometry carries a per-vertex `furLen` attribute). The vertex
 * shader extrudes along the normal, droops long hair, and wind-jitters the
 * outer layers. All shells share one shader program (same cache key).
 */
export class FurMaterialSet {
  readonly materials: THREE.MeshStandardMaterial[] = [];
  private timeU = { value: 0 };
  private windU = { value: 1 };

  constructor(shells = 10) {
    const { color, alpha } = furTextures();
    for (let i = 1; i <= shells; i++) {
      const r = i / shells;
      const m = new THREE.MeshStandardMaterial({
        map: color,
        alphaMap: alpha,
        alphaTest: 0.03 + 0.93 * r,
        roughness: 0.92,
        metalness: 0,
        color: new THREE.Color().setScalar(0.45 + 0.55 * r), // darker under-wool inside
      });
      const timeU = this.timeU;
      const windU = this.windU;
      m.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = timeU;
        shader.uniforms.uWind = windU;
        shader.uniforms.uShell = { value: r };
        shader.vertexShader =
          'uniform float uTime;\nuniform float uWind;\nuniform float uShell;\nattribute float furLen;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            float fOff = uShell * furLen;
            transformed += normal * fOff;
            transformed.y -= 0.38 * fOff * uShell; // gravity droop on long guard hair
            float w = fOff * uShell * uWind;
            transformed.x += sin(uTime * 2.0 + position.y * 1.9 + position.z * 2.7) * 0.16 * w;
            transformed.z += cos(uTime * 1.5 + position.x * 3.1 + position.y * 1.3) * 0.11 * w;`,
          );
      };
      m.customProgramCacheKey = () => 'mammothFur';
      this.materials.push(m);
    }
  }

  setTime(t: number): void {
    this.timeU.value = t;
  }

  /** 0 = dead calm, 1 = default breeze, >1 = storm. */
  setWind(strength: number): void {
    this.windU.value = strength;
  }
}

/**
 * Adds shell meshes as children of a fur-carrying base mesh (they inherit its
 * transform and articulation). stride 2/3 = fewer layers for cheap parts.
 */
export function addFurShells(mesh: THREE.Mesh, fur: FurMaterialSet, stride = 1): void {
  const geo = mesh.geometry;
  if (!geo.boundingSphere) {
    geo.computeBoundingSphere();
    geo.boundingSphere!.radius += 0.45; // shells extrude outward of base hull
  }
  for (let i = fur.materials.length - 1; i >= 0; i -= stride) {
    const shell = new THREE.Mesh(geo, fur.materials[i]);
    shell.castShadow = false;
    shell.receiveShadow = false;
    mesh.add(shell);
  }
}

/** Dark hide visible at trunk tip, eyes rim, and through thin fur. */
export function makeSkinMaterial(): THREE.MeshStandardMaterial {
  const { color } = furTextures();
  return new THREE.MeshStandardMaterial({
    map: color,
    color: 0x6b5642, // tints the fur map darker — reads as packed under-wool
    roughness: 1,
    metalness: 0,
  });
}

/** Aged ivory with subtle roughness variation along the tusk. */
export function makeIvoryMaterial(): THREE.MeshStandardMaterial {
  const S = 64;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d')!;
  const rng = mulberry32(WORLD_SEED + 991);
  const img = ctx.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const v = 110 + Math.floor(rng() * 70); // roughness 0.43..0.7 banding
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const rough = new THREE.CanvasTexture(cv);
  rough.wrapS = rough.wrapT = THREE.RepeatWrapping;
  rough.repeat.set(1, 6);
  return new THREE.MeshStandardMaterial({
    color: 0xe8dcc2,
    roughness: 0.55,
    roughnessMap: rough,
    metalness: 0,
  });
}
