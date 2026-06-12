import * as THREE from 'three';
import { mulberry32, WORLD_SEED } from '../core/rng';
import { WorldQuality } from './world-quality';
import type { Terrain } from './terrain';

// ---- tunables ---------------------------------------------------------------
const MIST_COUNT = 8; // billboard fog planes
const MIST_W_MIN = 60; // plane width, m
const MIST_W_MAX = 140;
const MIST_ASPECT = 0.28; // height/width — very flat, hugs terrain
const MIST_OPACITY_NEAR = 0.08; // max alpha in the 0-60m band
const MIST_OPACITY_FAR = 0.14; // slightly denser at 60-200m depth band
const MIST_DRIFT = 1.4; // m/s lateral drift — barely perceptible crawl
const MIST_BASE_HEIGHT = 1.2; // m above terrain (plane centre)
// Grid sampling for terrain hollow detection (coarse, deterministic)
const SAMPLE_GRID = 6; // NxN grid within SAMPLE_RANGE
const SAMPLE_RANGE = 300; // half-extent around origin to sample, m
// Sun direction constants (matches sky.ts: elevation 14deg, azimuth 205deg)
const SUN_AZ_DEG = 205;
const SUN_EL_DEG = 14;
// Fallback height when terrain is absent
const FALLBACK_HEIGHT = 3.0;
// --------------------------------------------------------------------------------

/** Alpha-only soft fog disc for ground mist. White-grey tint, additive-ish blending. */
function makeMistTexture(): THREE.CanvasTexture {
  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  // radial gradient: solid centre → transparent rim, very soft
  const grd = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grd.addColorStop(0.0, 'rgba(230,235,245,1)');
  grd.addColorStop(0.5, 'rgba(210,220,235,0.7)');
  grd.addColorStop(0.85, 'rgba(190,205,225,0.2)');
  grd.addColorStop(1.0, 'rgba(180,200,220,0)');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Sample terrain heights on a coarse grid, return the MIST_COUNT lowest points.
 *  Fully deterministic via mulberry32 so every peer agrees on placement. */
function findHollowPositions(terrain: Terrain): Array<{ x: number; z: number; h: number }> {
  const step = (SAMPLE_RANGE * 2) / (SAMPLE_GRID - 1);
  const candidates: Array<{ x: number; z: number; h: number }> = [];
  for (let gi = 0; gi < SAMPLE_GRID; gi++) {
    for (let gj = 0; gj < SAMPLE_GRID; gj++) {
      const x = -SAMPLE_RANGE + gi * step;
      const z = -SAMPLE_RANGE + gj * step;
      const h = terrain.height(x, z);
      candidates.push({ x, z, h });
    }
  }
  // Sort ascending by height; the lowest points are the hollows
  candidates.sort((a, b) => a.h - b.h);
  return candidates.slice(0, MIST_COUNT);
}

/** Fallback: spread planes on a deterministic ring when terrain is absent. */
function fallbackPositions(rng: () => number): Array<{ x: number; z: number; h: number }> {
  return Array.from({ length: MIST_COUNT }, () => ({
    x: (rng() * 2 - 1) * SAMPLE_RANGE * 0.5,
    z: (rng() * 2 - 1) * SAMPLE_RANGE * 0.5,
    h: FALLBACK_HEIGHT,
  }));
}

/** Ground mist: large, very low-alpha billboarded fog planes hugging terrain hollows.
 *  Slow lateral drift, no per-frame allocations, denser in the 60-200m depth band. */
export class MistSystem {
  private planes: THREE.Sprite[] = [];
  private driftAngles: number[] = [];
  private tex: THREE.CanvasTexture;
  private wind: THREE.Vector2;
  /** Live count cap and enabled flag — changed by quality levers without re-allocation. */
  private mistEnabled = true;
  private mistCountCap = MIST_COUNT;

  constructor(scene: THREE.Scene, wind: THREE.Vector2, terrain?: Terrain) {
    this.wind = wind.clone().normalize();
    this.tex = makeMistTexture();

    const rng = mulberry32(WORLD_SEED + 420);
    const sunAzRad = (SUN_AZ_DEG * Math.PI) / 180;
    const sunEl = (SUN_EL_DEG * Math.PI) / 180;
    // Derive a subtle warm tint for mist facing the sun, cool for shadow side
    const sunH = new THREE.Vector2(Math.sin(sunAzRad), Math.cos(sunAzRad)).normalize();

    const positions = terrain ? findHollowPositions(terrain) : fallbackPositions(rng);

    for (let i = 0; i < MIST_COUNT; i++) {
      const { x, z, h } = positions[i];
      // Vary drift angle slightly per plane so they don't all move in lockstep
      this.driftAngles.push((rng() - 0.5) * 0.4); // small angular offset in radians

      // Horizontal distance from player origin determines depth band
      const dist = Math.sqrt(x * x + z * z);
      const isFar = dist > 60 && dist <= 200;
      const baseOpacity = isFar ? MIST_OPACITY_FAR : MIST_OPACITY_NEAR;
      // Slightly vary per sprite
      const opacity = baseOpacity * (0.7 + 0.6 * rng());

      // Tint: mist planes toward the sun glow slightly warm/white, others stay cool blue-grey
      const toPlane = new THREE.Vector2(x, z).normalize();
      const litFactor = 0.5 + 0.5 * toPlane.dot(sunH);
      // warm = #f0e8d8, cool = #c8d4e0 (pale versions matching art direction palette)
      const warmR = 0.94, warmG = 0.91, warmB = 0.85;
      const coolR = 0.78, coolG = 0.83, coolB = 0.88;
      const r = warmR * litFactor + coolR * (1 - litFactor);
      const g = warmG * litFactor + coolG * (1 - litFactor);
      const b = warmB * litFactor + coolB * (1 - litFactor);
      // Elevate slightly with sun elevation so base-lit planes are a touch higher
      const yOffset = Math.sin(sunEl) * 0.5;

      const mat = new THREE.SpriteMaterial({
        map: this.tex,
        transparent: true,
        opacity,
        depthWrite: false,
        fog: true, // mist should be eaten by scene fog (depth band integration)
        color: new THREE.Color(r, g, b),
        blending: THREE.NormalBlending,
      });

      const sprite = new THREE.Sprite(mat);
      const w = THREE.MathUtils.lerp(MIST_W_MIN, MIST_W_MAX, rng());
      sprite.scale.set(w, w * MIST_ASPECT, 1);
      sprite.position.set(x, h + MIST_BASE_HEIGHT + yOffset, z);
      this.planes.push(sprite);
      scene.add(sprite);
    }

    // ---- Quality controls (no allocation on change — visibility/count cap only) ----
    WorldQuality.register({
      key: 'mist.enabled',
      label: 'Ground Mist',
      kind: 'toggle',
      def: 1,
      set: (v) => {
        this.mistEnabled = v > 0.5;
        const cap = this.mistEnabled ? this.mistCountCap : 0;
        for (let i = 0; i < this.planes.length; i++) {
          this.planes[i].visible = i < cap;
        }
      },
      get: () => (this.mistEnabled ? 1 : 0),
    });

    WorldQuality.register({
      key: 'mist.count',
      label: 'Mist Density',
      kind: 'slider',
      min: 0,
      max: 10,
      step: 1,
      def: MIST_COUNT,
      set: (v) => {
        this.mistCountCap = Math.round(v);
        for (let i = 0; i < this.planes.length; i++) {
          this.planes[i].visible = this.mistEnabled && i < this.mistCountCap;
        }
      },
      get: () => this.mistCountCap,
    });
  }

  update(dt: number, playerPos: THREE.Vector3, terrain?: Terrain): void {
    if (!this.mistEnabled) return;
    const active = Math.min(this.mistCountCap, this.planes.length);
    for (let i = 0; i < active; i++) {
      const s = this.planes[i];
      const angle = this.driftAngles[i];
      const dx = (this.wind.x * Math.cos(angle) - this.wind.y * Math.sin(angle)) * MIST_DRIFT * dt;
      const dz = (this.wind.x * Math.sin(angle) + this.wind.y * Math.cos(angle)) * MIST_DRIFT * dt;
      s.position.x += dx;
      s.position.z += dz;

      // Wrap within the sample range so planes never drift out of the play area
      const ox = s.position.x - playerPos.x;
      const oz = s.position.z - playerPos.z;
      if (ox > SAMPLE_RANGE) s.position.x -= SAMPLE_RANGE * 2;
      else if (ox < -SAMPLE_RANGE) s.position.x += SAMPLE_RANGE * 2;
      if (oz > SAMPLE_RANGE) s.position.z -= SAMPLE_RANGE * 2;
      else if (oz < -SAMPLE_RANGE) s.position.z += SAMPLE_RANGE * 2;

      // Re-snap Y to terrain height after drift (cheap — height() is analytic)
      if (terrain) {
        const h = terrain.height(s.position.x, s.position.z);
        s.position.y = h + MIST_BASE_HEIGHT;
      }
    }
  }

  dispose(): void {
    this.tex.dispose();
    for (const s of this.planes) {
      (s.material as THREE.SpriteMaterial).dispose();
    }
  }
}
