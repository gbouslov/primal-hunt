import * as THREE from 'three';
import { createNoise2D } from 'simplex-noise';
import { mulberry32, WORLD_SEED } from '../core/rng';

export const WORLD_SIZE = 1200; // meters, square
const HALF = WORLD_SIZE / 2;
const RES = 256; // grid segments

/** Glacial steppe heightfield: rolling valley floor ringed by ridged mountains. */
export class Terrain {
  mesh: THREE.Mesh;
  private noise = createNoise2D(mulberry32(WORLD_SEED));
  private noiseB = createNoise2D(mulberry32(WORLD_SEED + 7));

  constructor() {
    const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, RES, RES);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const h = this.height(x, z);
      pos.setY(i, h);
      this.groundColor(x, z, h, c);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.96,
      metalness: 0,
      map: makeDetailTexture(),
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.receiveShadow = true;
  }

  private fbm(noise: (x: number, y: number) => number, x: number, z: number, octaves: number): number {
    let amp = 1, freq = 1, sum = 0, norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amp * noise(x * freq, z * freq);
      norm += amp;
      amp *= 0.5;
      freq *= 2.07;
    }
    return sum / norm;
  }

  /** Exact analytic height — identical on every peer; safe to call per-frame. */
  height(x: number, z: number): number {
    const steppe = this.fbm(this.noise, x * 0.0016, z * 0.0016, 4) * 9;
    const hills = this.fbm(this.noiseB, x * 0.00052 + 31, z * 0.00052 - 17, 4) * 26;
    const r = Math.sqrt(x * x + z * z) / HALF;
    const mRamp = smoothstep(0.52, 1.05, r);
    const ridge = Math.pow(1 - Math.abs(this.fbm(this.noise, x * 0.0011 + 200, z * 0.0011 + 200, 3)), 2);
    const mountains = ridge * 130 * mRamp;
    const bowl = smoothstep(0.0, 0.45, r); // gentle flat camp area at center
    return steppe * (0.35 + 0.65 * bowl) + hills * (0.45 + 0.55 * bowl) + mountains;
  }

  /** Approximate slope (0 = flat, 1 = 45deg+) via central differences. */
  slope(x: number, z: number): number {
    const e = 2.5;
    const dx = (this.height(x + e, z) - this.height(x - e, z)) / (2 * e);
    const dz = (this.height(x, z + e) - this.height(x, z - e)) / (2 * e);
    return Math.min(Math.sqrt(dx * dx + dz * dz), 1.5);
  }

  private groundColor(x: number, z: number, h: number, out: THREE.Color): void {
    const s = this.slope(x, z);
    const vary = this.fbm(this.noiseB, x * 0.011, z * 0.011, 2) * 0.5 + 0.5;
    const grass = tmpA.setRGB(0.32 + 0.10 * vary, 0.36 + 0.08 * vary, 0.20 + 0.04 * vary);
    const rock = tmpB.setRGB(0.40 + 0.06 * vary, 0.38 + 0.05 * vary, 0.35 + 0.04 * vary);
    const snow = tmpC.setRGB(0.88, 0.90, 0.94);

    out.copy(grass);
    out.lerp(rock, smoothstep(0.35, 0.75, s)); // steep = rock
    const snowAmt = smoothstep(52 + vary * 14, 78 + vary * 14, h) * (1 - smoothstep(0.5, 0.9, s));
    out.lerp(snow, snowAmt);
    const patch = smoothstep(0.62, 0.78, this.fbm(this.noise, x * 0.004 + 55, z * 0.004 + 55, 2) * 0.5 + 0.5);
    out.lerp(snow, patch * 0.5 * (1 - smoothstep(0.3, 0.6, s))); // lowland snow patches
  }
}

const tmpA = new THREE.Color();
const tmpB = new THREE.Color();
const tmpC = new THREE.Color();

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
}

/** Tiling grayscale grain so the ground has texture at eye level (pre-splatting). */
function makeDetailTexture(): THREE.Texture {
  const s = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(s, s);
  const rng = mulberry32(WORLD_SEED + 99);
  for (let i = 0; i < s * s; i++) {
    const v = 205 + Math.floor(rng() * 50);
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(420, 420);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
