import * as THREE from 'three';
import { mulberry32, WORLD_SEED } from '../core/rng';
import type { Terrain } from './terrain';
import { WORLD_SIZE } from './terrain';
import { DEFAULT_WORLD_ID, worldPreset, type WorldPreset } from './worlds';
import { WorldQuality } from './world-quality';

const WIND_YAW = 0.62;
const SNOW_BASE = 300;
const DARK_BASE = 210;
const SHRUB_BASE = 980;

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const P = new THREE.Vector3();
const S = new THREE.Vector3();
const C = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

interface TrackedMesh {
  mesh: THREE.InstancedMesh;
  full: number;
}

function patchTexture(seed: number): THREE.CanvasTexture {
  const size = 128;
  const rng = mulberry32(WORLD_SEED + seed);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const lobes = Array.from({ length: 7 }, () => ({
    x: rng() * 2 - 1,
    y: rng() * 2 - 1,
    r: 0.22 + rng() * 0.34,
    w: 0.35 + rng() * 0.8,
  }));

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x / (size - 1)) * 2 - 1;
      const ny = (y / (size - 1)) * 2 - 1;
      const radial = 1 - THREE.MathUtils.smoothstep(Math.hypot(nx, ny * 1.35), 0.28, 1.0);
      let broken = 0;
      for (const l of lobes) {
        const d = Math.hypot((nx - l.x) / l.r, (ny - l.y) / (l.r * 0.75));
        broken += (1 - THREE.MathUtils.smoothstep(d, 0.1, 1.0)) * l.w;
      }
      const alpha = THREE.MathUtils.clamp(radial * 0.62 + broken * 0.16, 0, 1);
      const i = (y * size + x) * 4;
      img.data[i] = 255;
      img.data[i + 1] = 255;
      img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function patchGeometry(): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(1, 1, 1, 1);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function shrubGeometry(): THREE.BufferGeometry {
  const verts: number[] = [];
  const rng = mulberry32(WORLD_SEED + 724);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + (rng() - 0.5) * 0.4;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const w = 0.035 + rng() * 0.045;
    const h = 0.58 + rng() * 0.62;
    const lean = 0.18 + rng() * 0.34;
    verts.push(
      -dz * w, 0.01, dx * w,
      dz * w, 0.01, -dx * w,
      dx * lean, h, dz * lean,
    );
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.computeVertexNormals();
  return geo;
}

function skipCamp(x: number, z: number): boolean {
  return Math.hypot(x, z - 8) < 20;
}

function candidate(
  rng: () => number,
  i: number,
  count: number,
  zMin = 34,
  zMax = 260,
): { x: number; z: number } {
  if (i < count * 0.42) {
    return {
      x: (rng() - 0.5) * 170,
      z: zMin + rng() * (zMax - zMin),
    };
  }
  const a = rng() * Math.PI * 2;
  const r = 24 + Math.sqrt(rng()) * (WORLD_SIZE * 0.42);
  return { x: Math.cos(a) * r, z: Math.sin(a) * r };
}

/** Immediate first-minute ground composition: wind-cut snow sheets, damp hollows,
 *  and low sage/scrub clusters. The high-detail GLB debris streams later; this
 *  layer makes the first playable vista look authored instead of empty. */
export class GroundVignettes {
  readonly group = new THREE.Group();
  private tracked: TrackedMesh[] = [];
  private density = 1;
  readonly counts = { snow: 0, dark: 0, shrubs: 0 };

  constructor(scene: THREE.Scene, private terrain: Terrain, opts: { world?: WorldPreset | string } = {}) {
    const world = typeof opts.world === 'object' ? opts.world : worldPreset(opts.world ?? DEFAULT_WORLD_ID);
    this.group.name = 'GroundVignettes';
    scene.add(this.group);

    this.placePatches('snow', Math.round(SNOW_BASE * (0.74 + world.terrain.lowlandSnow * 0.22)), world);
    this.placePatches('dark', Math.round(DARK_BASE * (0.82 + world.vegetation.rocks * 0.12)), world);
    this.placeShrubs(Math.round(SHRUB_BASE * (0.65 + world.vegetation.tufts * 0.22 + world.vegetation.grass * 0.13)), world);

    WorldQuality.register({
      key: 'ground_vignettes.density', label: 'Ground Vignettes', kind: 'slider',
      min: 0, max: 1, step: 0.05, def: 1,
      set: (v: number) => {
        this.density = v;
        for (const t of this.tracked) t.mesh.count = Math.max(0, Math.floor(t.full * v));
      },
      get: () => this.density,
    });
  }

  devState(): { snow: number; dark: number; shrubs: number } {
    return { ...this.counts };
  }

  private track(mesh: THREE.InstancedMesh, count: number): void {
    mesh.count = Math.max(0, Math.floor(count * this.density));
    this.tracked.push({ mesh, full: count });
  }

  private placePatches(kind: 'snow' | 'dark', target: number, world: WorldPreset): void {
    const geo = patchGeometry();
    const mat = new THREE.MeshBasicMaterial({
      map: patchTexture(kind === 'snow' ? 931 : 977),
      transparent: true,
      depthWrite: false,
      alphaTest: 0.025,
      opacity: kind === 'snow' ? 0.86 : 0.46,
      side: THREE.DoubleSide,
      fog: true,
      vertexColors: true,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, target);
    mesh.renderOrder = -2;
    this.group.add(mesh);

    const rng = mulberry32(WORLD_SEED + world.terrainSeedOffset + (kind === 'snow' ? 801 : 853));
    let placed = 0;
    let guard = 0;
    while (placed < target && guard++ < target * 24) {
      const p = candidate(rng, placed, target, kind === 'snow' ? 24 : 42, kind === 'snow' ? 310 : 230);
      if (skipCamp(p.x, p.z)) continue;
      const h = this.terrain.height(p.x, p.z);
      const s = this.terrain.slope(p.x, p.z);
      if (h < 1 || h > (kind === 'snow' ? 52 : 32) || s > (kind === 'snow' ? 0.32 : 0.24)) continue;

      const long = (kind === 'snow' ? 7.5 : 4.2) + rng() * (kind === 'snow' ? 19 : 11);
      const short = (kind === 'snow' ? 1.6 : 1.2) + rng() * (kind === 'snow' ? 5.8 : 3.8);
      Q.setFromAxisAngle(UP, WIND_YAW + (rng() - 0.5) * (kind === 'snow' ? 0.75 : Math.PI));
      M.compose(P.set(p.x, h + (kind === 'snow' ? 0.026 : 0.018), p.z), Q, S.set(long, 1, short));
      mesh.setMatrixAt(placed, M);

      if (kind === 'snow') {
        C.setRGB(0.72, 0.80, 0.90).multiply(new THREE.Color(...world.terrain.snowTint));
      } else {
        C.setRGB(0.17 + rng() * 0.04, 0.22 + rng() * 0.04, 0.19 + rng() * 0.03)
          .multiply(new THREE.Color(...world.terrain.grassTint));
      }
      mesh.setColorAt(placed, C);
      placed++;
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.counts[kind] = placed;
    this.track(mesh, placed);
  }

  private placeShrubs(target: number, world: WorldPreset): void {
    const geo = shrubGeometry();
    const mat = new THREE.MeshStandardMaterial({
      color: 0x5f654e,
      roughness: 1,
      side: THREE.DoubleSide,
      vertexColors: true,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, target);
    mesh.receiveShadow = true;
    this.group.add(mesh);

    const rng = mulberry32(WORLD_SEED + world.terrainSeedOffset + 889);
    let placed = 0;
    let guard = 0;
    while (placed < target && guard++ < target * 18) {
      const p = candidate(rng, placed, target, 28, 285);
      if (skipCamp(p.x, p.z)) continue;
      const h = this.terrain.height(p.x, p.z);
      const s = this.terrain.slope(p.x, p.z);
      if (h < 2 || h > 42 || s > 0.48) continue;
      const sc = 0.62 + rng() * rng() * 1.5;
      Q.setFromAxisAngle(UP, rng() * Math.PI * 2);
      M.compose(P.set(p.x, h - 0.025, p.z), Q, S.set(sc * (0.8 + rng() * 0.55), sc, sc * (0.8 + rng() * 0.55)));
      mesh.setMatrixAt(placed, M);
      C.setRGB(0.43 + rng() * 0.10, 0.49 + rng() * 0.09, 0.36 + rng() * 0.08)
        .multiply(new THREE.Color(...world.terrain.grassTint));
      mesh.setColorAt(placed, C);
      placed++;
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.counts.shrubs = placed;
    this.track(mesh, placed);
  }
}
