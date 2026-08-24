import * as THREE from 'three';
import { mulberry32, WORLD_SEED } from '../core/rng';
import { Terrain } from './terrain';
import { createGrassMaterial } from './grass-shader';
import { DEFAULT_WORLD_ID, worldPreset, type WorldPreset } from './worlds';

// --- Tunables -------------------------------------------------------------
export const GRASS_TILE = 24; // meters per tile
export const GRASS_RING = 2; // tiles each side of the player tile -> 5x5 grid
export const GRASS_BLADES_PER_TILE = 4200; // inner-ring density; perf floor beats carpet density
export const GRASS_RING_DENSITY = [1, 0.72, 0.28]; // multiplier by Chebyshev ring index
export const GRASS_FADE_START = 44; // m — blades start shrinking (tighter = no spiky horizon)
export const GRASS_FADE_END = 60;  // m — fully gone; vegetation tufts take over
export const GRASS_H_MIN = 1; // terrain band (matches tuft rules)
export const GRASS_H_MAX = 50;
export const GRASS_SLOPE_MAX = 0.55;
export const GRASS_BLADE_H_MIN = 0.32; // blade height range, meters (steppe — slightly taller mid)
export const GRASS_BLADE_H_MAX = 0.72;
export const GRASS_WIND_STRENGTH = 1.0; // tip deflection scale — strong for visible wind waves
export const GRASS_WIND_DIR = new THREE.Vector2(0.78, 0.62).normalize();
const ATTEMPTS_PER_FRAME = 520; // placement attempts/frame while rebuilding
const PRIME_ATTEMPTS = 18000; // first-frame burst so the near field is full at spawn
const SEGMENTS = 4; // blade strip segments (9 verts, 7 tris)

interface Slot {
  mesh: THREE.Mesh;
  geo: THREE.InstancedBufferGeometry;
  aOffset: THREE.InstancedBufferAttribute;
  aParams: THREE.InstancedBufferAttribute;
  aMisc: THREE.InstancedBufferAttribute;
  ix: number;
  iz: number;
  builtTarget: number; // -1 = empty
}

interface Job {
  slot: Slot;
  ix: number;
  iz: number;
  ring: number;
  target: number;
  rng: () => number;
  placed: number;
  attempts: number;
  maxAttempts: number;
  minY: number;
  maxY: number;
}

/** Tapered 4-segment strip in blade space: x = side (-1..1), y = t (0 root..1 tip). */
function makeBladeBase(): { pos: THREE.BufferAttribute; index: THREE.BufferAttribute } {
  const verts = new Float32Array((SEGMENTS * 2 + 1) * 3);
  for (let i = 0; i < SEGMENTS; i++) {
    const t = i / SEGMENTS;
    verts.set([-1, t, 0], i * 6);
    verts.set([1, t, 0], i * 6 + 3);
  }
  verts.set([0, 1, 0], SEGMENTS * 6); // apex
  const idx: number[] = [];
  for (let i = 0; i < SEGMENTS - 1; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  idx.push(SEGMENTS * 2 - 2, SEGMENTS * 2 - 1, SEGMENTS * 2); // tip triangle
  return {
    pos: new THREE.BufferAttribute(verts, 3),
    index: new THREE.BufferAttribute(new Uint16Array(idx), 1),
  };
}

/** Wind-blown instanced grass in a recycling ring of tiles around the player.
 *  Placement is deterministic per tile (seeded by tile coords); purely cosmetic,
 *  so per-peer differences in which tiles are live never affect game logic. */
export class GrassSystem {
  private terrain: Terrain;
  private mat: THREE.ShaderMaterial;
  private slots: Slot[] = [];
  private byKey = new Map<string, Slot>();
  private queue: Job[] = [];
  private active: Job | null = null;
  private ptx = Number.MIN_SAFE_INTEGER;
  private ptz = Number.MIN_SAFE_INTEGER;
  private primed = false;
  private densityMul = 1;
  private scratchO = new Float32Array(GRASS_BLADES_PER_TILE * 3);
  private scratchP = new Float32Array(GRASS_BLADES_PER_TILE * 4);
  private scratchM = new Float32Array(GRASS_BLADES_PER_TILE * 4);

  constructor(scene: THREE.Scene, terrain: Terrain, opts: { world?: WorldPreset | string } = {}) {
    this.terrain = terrain;
    const world = typeof opts.world === 'object' ? opts.world : worldPreset(opts.world ?? DEFAULT_WORLD_ID);
    this.densityMul = world.vegetation.grass;
    this.mat = createGrassMaterial({
      windStrength: GRASS_WIND_STRENGTH,
      windDir: GRASS_WIND_DIR,
      fadeStart: GRASS_FADE_START,
      fadeEnd: GRASS_FADE_END,
    });
    const base = makeBladeBase();
    const dim = GRASS_RING * 2 + 1;
    for (let i = 0; i < dim * dim; i++) {
      const geo = new THREE.InstancedBufferGeometry();
      geo.setAttribute('position', base.pos); // shared across tiles
      geo.setIndex(base.index);
      const aOffset = new THREE.InstancedBufferAttribute(new Float32Array(GRASS_BLADES_PER_TILE * 3), 3);
      const aParams = new THREE.InstancedBufferAttribute(new Float32Array(GRASS_BLADES_PER_TILE * 4), 4);
      const aMisc = new THREE.InstancedBufferAttribute(new Float32Array(GRASS_BLADES_PER_TILE * 4), 4);
      for (const a of [aOffset, aParams, aMisc]) a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aOffset', aOffset);
      geo.setAttribute('aParams', aParams);
      geo.setAttribute('aMisc', aMisc);
      geo.instanceCount = 0;
      geo.boundingSphere = new THREE.Sphere(); // set per rebuild; keeps frustum culling on
      const mesh = new THREE.Mesh(geo, this.mat);
      mesh.visible = false;
      scene.add(mesh);
      this.slots.push({ mesh, geo, aOffset, aParams, aMisc, ix: 0, iz: 0, builtTarget: -1 });
    }
  }

  /** Call every frame. `time` = elapsed seconds, `playerPos` = camera/player position. */
  update(_dt: number, time: number, playerPos: THREE.Vector3): void {
    this.mat.uniforms.uTime.value = time;
    const tx = Math.floor(playerPos.x / GRASS_TILE);
    const tz = Math.floor(playerPos.z / GRASS_TILE);
    if (tx !== this.ptx || tz !== this.ptz) {
      this.ptx = tx;
      this.ptz = tz;
      this.retile(tx, tz);
    }
    if (!this.primed) {
      this.primed = true;
      this.work(PRIME_ATTEMPTS); // one-time burst (~50ms); outer ring streams in after
    } else {
      this.work(ATTEMPTS_PER_FRAME);
    }
  }

  setSunDirection(dir: THREE.Vector3): void {
    const u = this.mat.uniforms;
    (u.uSunDir.value as THREE.Vector3).copy(dir).normalize();
  }

  setBlueHour(on: boolean): void {
    const u = this.mat.uniforms;
    const sun = u.uSunColor.value as THREE.Color;
    const sky = u.uSkyAmb.value as THREE.Color;
    const ground = u.uGroundAmb.value as THREE.Color;
    if (on) {
      sun.set(0xbdd6ff).multiplyScalar(0.82);
      sky.set(0xb7cbed).multiplyScalar(0.82);
      ground.set(0x5e6878).multiplyScalar(0.72);
    } else {
      sun.set(0xfff0dd).multiplyScalar(1.4);
      sky.set(0xb9c9e2).multiplyScalar(0.58);
      ground.set(0x57503f).multiplyScalar(0.52);
    }
  }

  /** Reassign the 5x5 tile ring around the player tile; queue rebuilds inner-first. */
  private retile(tx: number, tz: number): void {
    const needed = new Map<string, { ix: number; iz: number; ring: number; target: number }>();
    for (let dz = -GRASS_RING; dz <= GRASS_RING; dz++) {
      for (let dx = -GRASS_RING; dx <= GRASS_RING; dx++) {
        const ring = Math.max(Math.abs(dx), Math.abs(dz));
        const density = GRASS_RING_DENSITY[Math.min(ring, GRASS_RING_DENSITY.length - 1)];
        const target = Math.min(GRASS_BLADES_PER_TILE, Math.round(GRASS_BLADES_PER_TILE * density * this.densityMul));
        needed.set(`${tx + dx},${tz + dz}`, { ix: tx + dx, iz: tz + dz, ring, target });
      }
    }
    const freed: Slot[] = [];
    for (const [key, slot] of this.byKey) {
      if (!needed.has(key)) {
        this.byKey.delete(key);
        slot.mesh.visible = false;
        slot.builtTarget = -1;
        freed.push(slot);
      }
    }
    if (this.byKey.size === 0) freed.push(...this.slots.filter((s) => s.builtTarget === -1 && !freed.includes(s)));

    this.queue.length = 0;
    this.active = null; // abandoned partial builds restart deterministically
    for (const [key, n] of needed) {
      let slot = this.byKey.get(key);
      if (slot && slot.builtTarget >= n.target) continue; // already dense enough
      if (!slot) {
        slot = freed.pop();
        if (!slot) continue; // all slots busy (cannot happen with balanced ring)
        slot.ix = n.ix;
        slot.iz = n.iz;
        this.byKey.set(key, slot);
      }
      const seed = ((n.ix * 73856093) ^ (n.iz * 19349663) ^ WORLD_SEED ^ this.terrain.world.terrainSeedOffset) >>> 0;
      this.queue.push({
        slot, ix: n.ix, iz: n.iz, ring: n.ring, target: n.target,
        rng: mulberry32(seed), placed: 0, attempts: 0,
        maxAttempts: n.target * 6, minY: Infinity, maxY: -Infinity,
      });
    }
    this.queue.sort((a, b) => a.ring - b.ring); // near tiles first
  }

  /** Spend up to `budget` placement attempts continuing queued tile rebuilds. */
  private work(budget: number): void {
    while (budget > 0) {
      if (!this.active) {
        this.active = this.queue.shift() ?? null;
        if (!this.active) return;
      }
      budget = this.step(this.active, budget);
      const j = this.active;
      if (j.placed >= j.target || j.attempts >= j.maxAttempts) {
        this.finish(j);
        this.active = null;
      }
    }
  }

  private step(j: Job, budget: number): number {
    const x0 = j.ix * GRASS_TILE;
    const z0 = j.iz * GRASS_TILE;
    const o = this.scratchO, p = this.scratchP, m = this.scratchM;
    const rng = j.rng, t = this.terrain, e = 2.5;
    while (budget > 0 && j.placed < j.target && j.attempts < j.maxAttempts) {
      budget--;
      j.attempts++;
      const x = x0 + rng() * GRASS_TILE;
      const z = z0 + rng() * GRASS_TILE;
      const h = t.height(x, z);
      if (h < GRASS_H_MIN || h > GRASS_H_MAX) continue;
      // Forward-difference gradient reusing the center height h: 3 height() calls
      // per attempt instead of 5. terrain.height() is the dominant cost of a retile
      // burst (3 fbm calls each), and retiles fire on every tile crossing — i.e.
      // most often during fast traversal (SPRINT). Forward vs central difference
      // only diverges on terrain curvature over the 2.5m stencil (negligible on the
      // smooth steppe); the lean it feeds is jittered ±0.22 anyway, so blades look
      // identical at gameplay distance. Headroom insurance for slow launch-day GPUs.
      const gx = (t.height(x + e, z) - h) / e;
      const gz = (t.height(x, z + e) - h) / e;
      if (gx * gx + gz * gz > GRASS_SLOPE_MAX * GRASS_SLOPE_MAX) continue;
      const i = j.placed++;
      o[i * 3] = x;
      o[i * 3 + 1] = h - 0.03; // sink roots slightly
      o[i * 3 + 2] = z;
      p[i * 4] = GRASS_BLADE_H_MIN + rng() * (GRASS_BLADE_H_MAX - GRASS_BLADE_H_MIN);
      p[i * 4 + 1] = 0.008 + rng() * 0.013; // half width — fine steppe blades
      p[i * 4 + 2] = rng() * Math.PI * 2; // yaw
      p[i * 4 + 3] = rng() * Math.PI * 2; // wind phase
      m[i * 4] = -gx * 0.35 + (rng() - 0.5) * 0.22; // lean downhill + jitter
      m[i * 4 + 1] = -gz * 0.35 + (rng() - 0.5) * 0.22;
      m[i * 4 + 2] = (rng() - 0.5) * 0.6; // static curve
      m[i * 4 + 3] = rng(); // color variation
      if (h < j.minY) j.minY = h;
      if (h > j.maxY) j.maxY = h;
    }
    return budget;
  }

  /** Upload finished tile (built in scratch so the old tile stays visible meanwhile). */
  private finish(j: Job): void {
    const s = j.slot;
    if (s.ix !== j.ix || s.iz !== j.iz) return; // slot was reassigned mid-build
    s.builtTarget = j.target;
    s.geo.instanceCount = j.placed;
    if (j.placed === 0) {
      s.mesh.visible = false;
      return;
    }
    (s.aOffset.array as Float32Array).set(this.scratchO.subarray(0, j.placed * 3));
    (s.aParams.array as Float32Array).set(this.scratchP.subarray(0, j.placed * 4));
    (s.aMisc.array as Float32Array).set(this.scratchM.subarray(0, j.placed * 4));
    s.aOffset.needsUpdate = true;
    s.aParams.needsUpdate = true;
    s.aMisc.needsUpdate = true;
    const halfSpan = (j.maxY - j.minY) / 2;
    s.geo.boundingSphere!.center.set(
      (j.ix + 0.5) * GRASS_TILE, j.minY + halfSpan + 0.5, (j.iz + 0.5) * GRASS_TILE,
    );
    s.geo.boundingSphere!.radius = Math.hypot(GRASS_TILE * 0.708, halfSpan + GRASS_BLADE_H_MAX + 1);
    s.mesh.visible = true;
  }
}
