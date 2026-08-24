import * as THREE from 'three';
import { mulberry32, WORLD_SEED } from '../core/rng';
import { WorldQuality } from './world-quality';
import type { Terrain } from './terrain';

// ---- tunables ---------------------------------------------------------------
// Three depth bands for Valheim-style treeline separation
const MIST_NEAR_COUNT  = 4;  // band 1: 30-80m, intimate hollow mist
const MIST_MID_COUNT   = 5;  // band 2: 100-250m, middle-distance treeline silhouette
const MIST_FAR_COUNT   = 4;  // band 3: 300-500m, far background depth veil
const MIST_COUNT = MIST_NEAR_COUNT + MIST_MID_COUNT + MIST_FAR_COUNT; // 13 total
// Width per band — scales up with distance for wide veils
const MIST_NEAR_W_MIN = 80;   const MIST_NEAR_W_MAX = 160;
const MIST_MID_W_MIN  = 200;  const MIST_MID_W_MAX  = 380;
const MIST_FAR_W_MIN  = 400;  const MIST_FAR_W_MAX  = 700;
// Aspect (height/width) — far planes taller to cover treeline height range
const MIST_NEAR_ASPECT = 0.22;
const MIST_MID_ASPECT  = 0.30;
const MIST_FAR_ASPECT  = 0.38;
// Opacity — far is actually denser (atmospheric depth illusion)
const MIST_NEAR_OPACITY_MIN = 0.10; const MIST_NEAR_OPACITY_MAX = 0.20;  // R2: boosted
const MIST_MID_OPACITY_MIN  = 0.16; const MIST_MID_OPACITY_MAX  = 0.28;  // R2: boosted
const MIST_FAR_OPACITY_MIN  = 0.22; const MIST_FAR_OPACITY_MAX  = 0.36;  // R2: boosted
// Heights: near hugs the ground, mid floats slightly, far covers hillside mist
const MIST_NEAR_HEIGHT = 1.2;  // m above terrain
const MIST_MID_HEIGHT  = 3.5;
const MIST_FAR_HEIGHT  = 8.0;
const MIST_DRIFT = 1.4;        // m/s lateral drift — barely perceptible crawl
// Placement radii per band
const NEAR_RADIUS_MIN = 30;    const NEAR_RADIUS_MAX = 80;
const MID_RADIUS_MIN  = 90;    const MID_RADIUS_MAX  = 250;
const FAR_RADIUS_MIN  = 280;   const FAR_RADIUS_MAX  = 500;
// Light shaft constants — cheap additive streak planes, gated by sun·view alignment
const SHAFT_COUNT = 2;         // additive streak planes in the sun-facing band
const SHAFT_W = 120;           const SHAFT_H = 300;       // m — wider, taller R2
const SHAFT_OPACITY = 0.12;    // R2: boosted; additive blending still keeps it subtle
const SHAFT_DIST_MIN = 50;     const SHAFT_DIST_MAX = 120;
// Sun direction (matches sky.ts: azimuth 205deg, elevation 14deg)
const SUN_AZ_DEG = 205;
const SUN_EL_DEG = 14;
// Grid sampling for terrain hollow detection (coarse, deterministic)
const SAMPLE_GRID = 8;         // NxN grid within SAMPLE_RANGE (larger = more hollows found)
const SAMPLE_RANGE = 400;
// Fallback height when terrain is absent
const FALLBACK_HEIGHT = 3.0;
// --------------------------------------------------------------------------------

/** Soft fog disc texture — radial gradient, white-grey centre to transparent rim. */
function makeMistTexture(): THREE.CanvasTexture {
  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const ctx = canvas.getContext('2d')!;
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

/** Vertical light shaft texture: bright vertical streak, fades at top/bottom and sides.
 *  Used with additive blending for a cheap god-ray-through-mist effect. */
function makeShaftTexture(): THREE.CanvasTexture {
  const sw = 64; const sh = 128;
  const canvas = document.createElement('canvas');
  canvas.width = sw; canvas.height = sh;
  const ctx = canvas.getContext('2d')!;
  // Horizontal: tight centre gaussian
  // Vertical: taper at top, harder base (light hitting mist shelf)
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const nx = (x / sw) * 2 - 1;
      const ny = y / sh;
      // Gaussian horizontal falloff
      const hFalloff = Math.exp(-nx * nx * 12);
      // Vertical: strongest at 30-60% from top (below treetops), taper both ends
      const vFalloff = Math.pow(Math.sin(ny * Math.PI), 0.7) *
        THREE.MathUtils.smoothstep(ny, 0.1, 0.35);
      const a = hFalloff * vFalloff;
      // Warm amber tint matching sun color
      ctx.fillStyle = `rgba(255,240,200,${(a * 0.9).toFixed(3)})`;
    }
  }
  // Draw via fillRect per pixel is too slow — use imageData instead
  const img = ctx.createImageData(sw, sh);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const nx = (x / sw) * 2 - 1;
      const ny = y / sh;
      const hFalloff = Math.exp(-nx * nx * 12);
      const vFalloff = Math.pow(Math.sin(ny * Math.PI), 0.7) *
        THREE.MathUtils.smoothstep(ny, 0.1, 0.35);
      const a = hFalloff * vFalloff;
      const i = (y * sw + x) * 4;
      img.data[i]     = 255;  // R — warm amber
      img.data[i + 1] = 238;  // G
      img.data[i + 2] = 195;  // B
      img.data[i + 3] = Math.round(a * 230);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Sample terrain heights on a coarse grid, return the lowest points for hollow placement. */
function findHollowPositions(
  terrain: Terrain,
  count: number,
  radiusMin: number,
  radiusMax: number,
): Array<{ x: number; z: number; h: number }> {
  const step = (SAMPLE_RANGE * 2) / (SAMPLE_GRID - 1);
  const candidates: Array<{ x: number; z: number; h: number }> = [];
  for (let gi = 0; gi < SAMPLE_GRID; gi++) {
    for (let gj = 0; gj < SAMPLE_GRID; gj++) {
      const x = -SAMPLE_RANGE + gi * step;
      const z = -SAMPLE_RANGE + gj * step;
      const dist = Math.sqrt(x * x + z * z);
      if (dist < radiusMin || dist > radiusMax) continue;
      const h = terrain.height(x, z);
      candidates.push({ x, z, h });
    }
  }
  // Sort ascending by height; lowest points are hollows (mist gathers)
  candidates.sort((a, b) => a.h - b.h);
  return candidates.slice(0, count);
}

/** Fallback: spread planes on deterministic rings per band. */
function fallbackBandPositions(
  rng: () => number,
  count: number,
  radiusMin: number,
  radiusMax: number,
): Array<{ x: number; z: number; h: number }> {
  return Array.from({ length: count }, () => {
    const angle = rng() * Math.PI * 2;
    const r = THREE.MathUtils.lerp(radiusMin, radiusMax, rng());
    return { x: Math.cos(angle) * r, z: Math.sin(angle) * r, h: FALLBACK_HEIGHT };
  });
}

/** Ground mist with 3 depth bands creating Valheim-style treeline silhouette separation.
 *  + cheap additive light shafts in the sun-facing direction through the mid band.
 *  Total sprites: MIST_COUNT (13) + SHAFT_COUNT (2) = 15. No per-frame allocations. */
export class MistSystem {
  private planes: THREE.Sprite[] = [];
  private baseMistOpacity: number[] = [];
  private driftAngles: number[] = [];
  private shafts: THREE.Sprite[] = [];
  private tex: THREE.CanvasTexture;
  private shaftTex: THREE.CanvasTexture;
  private wind: THREE.Vector2;
  private sunDir: THREE.Vector2; // horizontal sun direction (toward sun)
  /** Live count cap and enabled flag — changed by quality levers without re-allocation. */
  private mistEnabled = true;
  private mistCountCap = MIST_COUNT;

  constructor(scene: THREE.Scene, wind: THREE.Vector2, terrain?: Terrain) {
    this.wind = wind.clone().normalize();
    this.tex = makeMistTexture();
    this.shaftTex = makeShaftTexture();

    const rng = mulberry32(WORLD_SEED + 420);
    const sunAzRad = (SUN_AZ_DEG * Math.PI) / 180;
    const sunEl = (SUN_EL_DEG * Math.PI) / 180;
    this.sunDir = new THREE.Vector2(Math.sin(sunAzRad), Math.cos(sunAzRad)).normalize();

    // ---- Three depth bands ----------------------------------------------------
    const bandDefs = [
      {
        count: MIST_NEAR_COUNT, rMin: NEAR_RADIUS_MIN, rMax: NEAR_RADIUS_MAX,
        wMin: MIST_NEAR_W_MIN, wMax: MIST_NEAR_W_MAX, aspect: MIST_NEAR_ASPECT,
        opMin: MIST_NEAR_OPACITY_MIN, opMax: MIST_NEAR_OPACITY_MAX, height: MIST_NEAR_HEIGHT,
      },
      {
        count: MIST_MID_COUNT, rMin: MID_RADIUS_MIN, rMax: MID_RADIUS_MAX,
        wMin: MIST_MID_W_MIN, wMax: MIST_MID_W_MAX, aspect: MIST_MID_ASPECT,
        opMin: MIST_MID_OPACITY_MIN, opMax: MIST_MID_OPACITY_MAX, height: MIST_MID_HEIGHT,
      },
      {
        count: MIST_FAR_COUNT, rMin: FAR_RADIUS_MIN, rMax: FAR_RADIUS_MAX,
        wMin: MIST_FAR_W_MIN, wMax: MIST_FAR_W_MAX, aspect: MIST_FAR_ASPECT,
        opMin: MIST_FAR_OPACITY_MIN, opMax: MIST_FAR_OPACITY_MAX, height: MIST_FAR_HEIGHT,
      },
    ];

    for (const band of bandDefs) {
      const positions = terrain
        ? findHollowPositions(terrain, band.count, band.rMin, band.rMax)
        : fallbackBandPositions(rng, band.count, band.rMin, band.rMax);
      // Pad with fallback if terrain didn't have enough samples in range
      while (positions.length < band.count) {
        const angle = rng() * Math.PI * 2;
        const r = THREE.MathUtils.lerp(band.rMin, band.rMax, rng());
        positions.push({ x: Math.cos(angle) * r, z: Math.sin(angle) * r, h: FALLBACK_HEIGHT });
      }

      for (let i = 0; i < band.count; i++) {
        const { x, z, h } = positions[i];
        this.driftAngles.push((rng() - 0.5) * 0.5);

        const opacity = THREE.MathUtils.lerp(band.opMin, band.opMax, rng());

        // Sun-keyed tint: warm glow on sun side, cool blue on shadow
        const toPlane = new THREE.Vector2(x, z).normalize();
        const litFactor = Math.max(0, 0.5 + 0.5 * toPlane.dot(this.sunDir));
        const r1 = THREE.MathUtils.lerp(0.78, 0.96, litFactor); // R
        const g1 = THREE.MathUtils.lerp(0.84, 0.93, litFactor); // G
        const b1 = THREE.MathUtils.lerp(0.90, 0.88, litFactor); // B
        const yOffset = Math.sin(sunEl) * 0.5;

        const mat = new THREE.SpriteMaterial({
          map: this.tex,
          transparent: true,
          opacity,
          depthWrite: false,
          fog: true,
          color: new THREE.Color(r1, g1, b1),
          blending: THREE.NormalBlending,
        });
        this.baseMistOpacity.push(opacity);

        const sprite = new THREE.Sprite(mat);
        const w = THREE.MathUtils.lerp(band.wMin, band.wMax, rng());
        sprite.scale.set(w, w * band.aspect, 1);
        sprite.position.set(x, h + band.height + yOffset, z);
        this.planes.push(sprite);
        scene.add(sprite);
      }
    }

    // ---- Light shafts — additive streak planes in the sun-facing direction ------
    // Placed at mid-distance (~80-140m) in the sun-facing sector
    const shaftRng = mulberry32(WORLD_SEED + 731);
    for (let i = 0; i < SHAFT_COUNT; i++) {
      // Angle: toward sun ± small spread
      const azSpread = (shaftRng() - 0.5) * 0.4; // ±0.2 rad
      const shaftAz = sunAzRad + Math.PI + azSpread; // away from viewer toward sun
      const dist = THREE.MathUtils.lerp(SHAFT_DIST_MIN, SHAFT_DIST_MAX, shaftRng());
      const mat = new THREE.SpriteMaterial({
        map: this.shaftTex,
        transparent: true,
        opacity: SHAFT_OPACITY,
        depthWrite: false,
        fog: true,
        blending: THREE.AdditiveBlending,
        color: new THREE.Color(1.0, 0.95, 0.78), // warm amber shaft
      });
      const sprite = new THREE.Sprite(mat);
      sprite.scale.set(SHAFT_W, SHAFT_H, 1);
      const sx = Math.sin(shaftAz) * dist;
      const sz = Math.cos(shaftAz) * dist;
      const sh_h = terrain ? terrain.height(sx, sz) : FALLBACK_HEIGHT;
      sprite.position.set(sx, sh_h + 40, sz); // shafts hang at mid-height in the mist
      this.shafts.push(sprite);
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
        for (const s of this.shafts) s.visible = this.mistEnabled;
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
        // Near band: snap tight. Mid/far: gentler snap preserving band height offset.
        const isNear = i < MIST_NEAR_COUNT;
        const isMid  = i < MIST_NEAR_COUNT + MIST_MID_COUNT;
        const baseH  = isNear ? MIST_NEAR_HEIGHT : (isMid ? MIST_MID_HEIGHT : MIST_FAR_HEIGHT);
        s.position.y = h + baseH;
      }
    }

    // Shafts follow player (they're atmospheric, not world-anchored)
    for (const shaft of this.shafts) {
      shaft.position.x += this.wind.x * MIST_DRIFT * 0.6 * dt;
      shaft.position.z += this.wind.y * MIST_DRIFT * 0.6 * dt;
      const ox = shaft.position.x - playerPos.x;
      const oz = shaft.position.z - playerPos.z;
      if (Math.hypot(ox, oz) > SAMPLE_RANGE) {
        // Re-anchor near player toward sun
        const sunAzRad = (SUN_AZ_DEG * Math.PI) / 180;
        const shaftAz = sunAzRad + Math.PI;
        const dist = THREE.MathUtils.lerp(SHAFT_DIST_MIN, SHAFT_DIST_MAX, 0.5);
        shaft.position.x = playerPos.x + Math.sin(shaftAz) * dist;
        shaft.position.z = playerPos.z + Math.cos(shaftAz) * dist;
      }
    }
  }

  setBlueHour(on: boolean): void {
    for (let i = 0; i < this.planes.length; i++) {
      const mat = this.planes[i].material as THREE.SpriteMaterial;
      const base = this.baseMistOpacity[i] ?? mat.opacity;
      mat.opacity = on ? base * 0.34 : base;
      mat.color.set(on ? 0x8ea8c6 : 0xffffff);
    }
    for (const shaft of this.shafts) {
      const mat = shaft.material as THREE.SpriteMaterial;
      mat.opacity = on ? 0 : SHAFT_OPACITY;
      mat.color.set(on ? 0xb8cff0 : 0xfff2c7);
      shaft.visible = this.mistEnabled && !on;
    }
  }

  dispose(): void {
    this.tex.dispose();
    this.shaftTex.dispose();
    for (const s of this.planes) {
      (s.material as THREE.SpriteMaterial).dispose();
    }
    for (const s of this.shafts) {
      (s.material as THREE.SpriteMaterial).dispose();
    }
  }
}
