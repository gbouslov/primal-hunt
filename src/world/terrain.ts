import * as THREE from 'three';
import { createNoise2D } from 'simplex-noise';
import { mulberry32, WORLD_SEED } from '../core/rng';
import {
  createTerrainMaterial,
  setTerrainMaterialBlueHour,
  setTerrainMaterialSunDirection,
} from './terrain-material';
import { DEFAULT_WORLD_ID, worldPreset, type WorldPreset } from './worlds';

export const WORLD_SIZE = 1200; // meters, square
const HALF = WORLD_SIZE / 2;
const RES = 256; // grid segments
const BASE_LIFT = 10; // keeps the valley floor positive (~7-12m) for vegetation

/** Glacial steppe heightfield: rolling valley floor ringed by ridged mountains. */
export class Terrain {
  mesh: THREE.Mesh;
  readonly world: WorldPreset;
  private noise: (x: number, y: number) => number;
  private noiseB: (x: number, y: number) => number;

  constructor(opts: { world?: WorldPreset | string } = {}) {
    this.world = typeof opts.world === 'object' ? opts.world : worldPreset(opts.world ?? DEFAULT_WORLD_ID);
    const off = this.world.terrainSeedOffset;
    this.noise = createNoise2D(mulberry32(WORLD_SEED + off));
    this.noiseB = createNoise2D(mulberry32(WORLD_SEED + 7 + off * 3));
    const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, RES, RES);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const splat = new Float32Array(pos.count * 4);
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
      this.splatWeights(x, z, h, splat, i * 4);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('splat', new THREE.BufferAttribute(splat, 4));
    geo.computeVertexNormals();

    this.mesh = new THREE.Mesh(geo, createTerrainMaterial());
    this.mesh.receiveShadow = true;
  }

  setSunDirection(dir: THREE.Vector3): void {
    setTerrainMaterialSunDirection(this.mesh.material, dir);
  }

  setBlueHour(on: boolean): void {
    setTerrainMaterialBlueHour(this.mesh.material, on);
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
    const wp = this.world.terrain;
    const steppe = this.fbm(this.noise, x * 0.0016, z * 0.0016, 4) * 9 * wp.steppeScale;
    const hills = this.fbm(this.noiseB, x * 0.00052 + 31, z * 0.00052 - 17, 4) * 26 * wp.hillScale;
    const r = Math.sqrt(x * x + z * z) / HALF;
    const mRamp = smoothstep(0.52, 1.05, r);
    const ridge = Math.pow(1 - Math.abs(this.fbm(this.noise, x * 0.0011 + 200, z * 0.0011 + 200, 3)), 2);
    const mountains = ridge * 130 * mRamp * wp.mountainScale;
    const bowl = smoothstep(0.0, 0.45, r); // gentle flat camp area at center
    return BASE_LIFT + steppe * (0.35 + 0.65 * bowl) + hills * (0.45 + 0.55 * bowl) + mountains;
  }

  /** Approximate slope (0 = flat, 1 = 45deg+) via central differences. */
  slope(x: number, z: number): number {
    const e = 2.5;
    const dx = (this.height(x + e, z) - this.height(x - e, z)) / (2 * e);
    const dz = (this.height(x, z + e) - this.height(x, z - e)) / (2 * e);
    return Math.min(Math.sqrt(dx * dx + dz * dz), 1.5);
  }

  /** Macro tint only (~35% influence in shader) — splat textures carry detail. */
  private groundColor(x: number, z: number, h: number, out: THREE.Color): void {
    const s = this.slope(x, z);
    const vary = this.fbm(this.noiseB, x * 0.011, z * 0.011, 2) * 0.5 + 0.5;
    const wp = this.world.terrain;
    const grass = tmpA.setRGB(0.27 + 0.05 * vary, 0.32 + 0.05 * vary, 0.27 + 0.05 * vary);
    const rock = tmpB.setRGB(0.33 + 0.04 * vary, 0.36 + 0.04 * vary, 0.42 + 0.04 * vary);
    const snow = tmpC.setRGB(0.88, 0.90, 0.94);
    grass.multiply(tmpTint.setRGB(...wp.grassTint));
    rock.multiply(tmpTint.setRGB(...wp.rockTint));
    snow.multiply(tmpTint.setRGB(...wp.snowTint));

    out.copy(grass);
    out.lerp(rock, smoothstep(0.28, 0.65, s)); // steep = rock
    const snowAmt = smoothstep(40 + vary * 12 + wp.snowLineOffset, 62 + vary * 12 + wp.snowLineOffset, h) * (1 - smoothstep(0.65, 1.05, s));
    out.lerp(snow, snowAmt);
    const patch = smoothstep(0.64, 0.8, this.fbm(this.noise, x * 0.004 + 55, z * 0.004 + 55, 2) * 0.5 + 0.5);
    out.lerp(snow, patch * 0.5 * wp.lowlandSnow * (1 - smoothstep(0.3, 0.6, s))); // lowland snow patches
  }

  /** vec4 splat weights (grass, rock, snow, mud) — mirrors groundColor's bands. */
  private splatWeights(x: number, z: number, h: number, out: Float32Array, o: number): void {
    const s = this.slope(x, z);
    const vary = this.fbm(this.noiseB, x * 0.011, z * 0.011, 2) * 0.5 + 0.5;
    const wp = this.world.terrain;
    let grass = 1, rock = 0, mud = 0;

    const rockW = smoothstep(0.28, 0.65, s); // steep = rock
    grass *= 1 - rockW;
    rock = rockW;

    // Valley-floor wet spots / trampled ground: low altitude + flat + noise pockets.
    const mudNoise = this.fbm(this.noiseB, x * 0.0085 + 91, z * 0.0085 - 44, 2) * 0.5 + 0.5;
    const mudW =
      smoothstep(0.58, 0.74, mudNoise) *
      (1 - smoothstep(12, 20, h)) * // valley floor sits ~7-13m after BASE_LIFT
      (1 - smoothstep(0.25, 0.45, s));
    grass *= 1 - mudW;
    rock *= 1 - mudW;
    mud = mudW;

    // High-altitude snow + lowland snow patches (same thresholds as groundColor).
    const snowHi = smoothstep(40 + vary * 12 + wp.snowLineOffset, 62 + vary * 12 + wp.snowLineOffset, h) * (1 - smoothstep(0.65, 1.05, s));
    const patch =
      smoothstep(0.64, 0.8, this.fbm(this.noise, x * 0.004 + 55, z * 0.004 + 55, 2) * 0.5 + 0.5) *
      0.5 * wp.lowlandSnow * (1 - smoothstep(0.3, 0.6, s));
    const snowW = 1 - (1 - snowHi) * (1 - patch); // sequential-lerp equivalent
    grass *= 1 - snowW;
    rock *= 1 - snowW;
    mud *= 1 - snowW;

    out[o] = grass;
    out[o + 1] = rock;
    out[o + 2] = snowW;
    out[o + 3] = mud;
  }
}

const tmpA = new THREE.Color();
const tmpB = new THREE.Color();
const tmpC = new THREE.Color();
const tmpTint = new THREE.Color();

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
}
