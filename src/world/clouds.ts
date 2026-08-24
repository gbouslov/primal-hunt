import * as THREE from 'three';
import { createNoise2D, type NoiseFunction2D } from 'simplex-noise';
import { mulberry32, WORLD_SEED } from '../core/rng';
import { GRASS_WIND_DIR } from './grass';
import { MistSystem } from './mist';
import { AuroraSystem } from './aurora';
import { WorldQuality } from './world-quality';
import type { Terrain } from './terrain';

// ---- tunables ---------------------------------------------------------------
const CLOUD_COUNT = 14;       // billboard sprites (quality-lever range 4-16)
const CLOUD_ALT_MIN = 380;    const CLOUD_ALT_MAX = 680;   // R5: lower so they read at natural gaze
const CLOUD_W_MIN = 280;      const CLOUD_W_MAX = 620;  // R5: slightly smaller to not dominate FOV
const CLOUD_ASPECT = 0.32;    // height/width — flat, distant winter stratocumulus
const CLOUD_FIELD = 2600;     // half-extent wrap box — tighter = closer, bigger on screen
const CLOUD_NEAR_CLEAR = 1500; // R5: push out overhead clear zone — no clouds right above player
const CLOUD_DRIFT = 5.5;      // m/s downwind
const CLOUD_OPACITY_MIN = 0.55; const CLOUD_OPACITY_MAX = 0.82; // R5b: higher opacity so dark belly reads
const TEX_VARIANTS = 4;
const SUN_AZ_DEG = 205;       // elevation 14deg — match sky.ts, do NOT import
// Sun-keyed tint: lateral warm/cool shift.
// R4: pushed CLOUD_SHADE darker so shadow-side clouds read as clearly dim vs lit side.
const CLOUD_LIT   = new THREE.Color(1.00, 0.98, 0.92); // warm cream: sun-facing
const CLOUD_SHADE = new THREE.Color(0.68, 0.76, 0.92); // dark cool-blue: shadow side
// Horizon band — fogged layer at distance for depth
const HORIZON_COUNT = 8;
const HORIZON_ALT_MIN = 300;  const HORIZON_ALT_MAX = 480;
const HORIZON_DIST_MIN = 1200; const HORIZON_DIST_MAX = 2000;
const HORIZON_W_MIN = 600;    const HORIZON_W_MAX = 1100;
const HORIZON_OPACITY = 0.38;
// Dramatic cumulus stacks — low on horizon, large, scale contrast
const CUMULUS_COUNT = 4;
const CUMULUS_ALT_BASE = 220; const CUMULUS_ALT_MAX = 460; // R5: lower — hug the horizon
const CUMULUS_DIST_MIN = 1800; const CUMULUS_DIST_MAX = 2600; // R5: farther = reads as horizon feature
const CUMULUS_W_MIN = 700;    const CUMULUS_W_MAX = 1100;   // R5: slightly smaller
const CUMULUS_ASPECT = 0.58;  // tall cumulonimbus shape
const CUMULUS_OPACITY_MIN = 0.58; const CUMULUS_OPACITY_MAX = 0.78; // R5b: high opacity for form read
// Cirrus veil
const CIRRUS_ALT = 2200;      const CIRRUS_RADIUS = 2600;
const CIRRUS_OPACITY = 0.18;  const CIRRUS_UV_SCALE = 1400; const CIRRUS_SCROLL = 0.0016;
// --------------------------------------------------------------------------------

function fbm(noise: NoiseFunction2D, x: number, y: number, octaves: number): number {
  let v = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < octaves; i++) {
    v += amp * (noise(x * f, y * f) * 0.5 + 0.5);
    amp *= 0.5;
    f *= 2.05;
  }
  return v / (1 - 0.5 ** octaves); // 0..1
}

/** Sculpted cloud texture: fbm density with dramatic top/bottom gradient for form.
 *  Top third: bright lit flat, bottom third: dark shadowed belly, middle: soft blend.
 *  Elliptical falloff preserves soft edges. */
function makeCloudTexture(seed: number): THREE.CanvasTexture {
  const s = 256;
  const noise = createNoise2D(mulberry32(WORLD_SEED + 300 + seed));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(s, s);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const nx = (x / s) * 2 - 1;
      const ny = (y / s) * 2 - 1;
      const r = Math.hypot(nx, ny * 2.1); // wide, flat winter streaks
      // R4: two-layer alpha — fbm threshold + radial vignette for guaranteed soft edges
      const edgeFade = 1 - THREE.MathUtils.smoothstep(r, 0.45, 0.98);
      const falloff = 1 - THREE.MathUtils.smoothstep(r, 0.26, 1.08);
      const d = fbm(noise, x * 0.013, y * 0.02, 5) * falloff;
      // Wider smoothstep (0.18 → 0.62) → softer boundary between cloud body and sky
      const a = THREE.MathUtils.smoothstep(d, 0.18, 0.62) * edgeFade;
      const i = (y * s + x) * 4;
      // R5: maximum contrast — pure black belly, pure white crown. Tone-mapper can't wash this out.
      const vFrac = 1 - y / s; // 0=bottom, 1=top
      // S-curve: flat dark at bottom (0-30%), sharp transition (30-70%), flat bright at top (70-100%)
      const litZone = THREE.MathUtils.smoothstep(vFrac, 0.28, 0.72);
      const rVal = Math.round(THREE.MathUtils.lerp(8, 255, litZone));
      const gVal = Math.round(THREE.MathUtils.lerp(12, 255, litZone));
      const bVal = Math.round(THREE.MathUtils.lerp(22, 255, litZone));
      img.data[i]     = rVal;
      img.data[i + 1] = gVal;
      img.data[i + 2] = bVal;
      img.data[i + 3] = a * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Cumulus stack texture: taller, billowing column with strong top-lit crown.
 *  More turbulent fbm for cauliflower texture; vertical stretch in the falloff. */
function makeCumulusTexture(seed: number): THREE.CanvasTexture {
  const s = 256;
  const noise = createNoise2D(mulberry32(WORLD_SEED + 500 + seed));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(s, s);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const nx = (x / s) * 2 - 1;
      const ny = (y / s) * 2 - 1;
      // Narrow vertical column shape (tall and narrow)
      const r = Math.hypot(nx * 1.4, ny * 0.9);
      // R4: edge vignette for soft cumulus silhouette
      const edgeFade = 1 - THREE.MathUtils.smoothstep(r, 0.50, 0.95);
      const falloff = 1 - THREE.MathUtils.smoothstep(r, 0.3, 1.1);
      // More octaves → cauliflower detail
      const d = fbm(noise, x * 0.018, y * 0.022, 6) * falloff;
      // R4: softer threshold with vignette
      const a = THREE.MathUtils.smoothstep(d, 0.20, 0.65) * edgeFade;
      const i = (y * s + x) * 4;
      // R5: maximum contrast cumulus — near-black storm base, brilliant lit crown
      const vFrac = 1 - y / s;
      const litZone = THREE.MathUtils.smoothstep(vFrac, 0.20, 0.72);
      const crownBoost = THREE.MathUtils.smoothstep(vFrac, 0.85, 0.98) * 0.15;
      const rVal = Math.round(Math.min(255, THREE.MathUtils.lerp(5, 255, litZone) + crownBoost * 255));
      const gVal = Math.round(Math.min(255, THREE.MathUtils.lerp(8, 255, litZone) + crownBoost * 255));
      const bVal = Math.round(Math.min(255, THREE.MathUtils.lerp(18, 255, litZone) + crownBoost * 255));
      img.data[i]     = rVal;
      img.data[i + 1] = gVal;
      img.data[i + 2] = bVal;
      img.data[i + 3] = a * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Streaky cirrus veil: anisotropic fbm (long in x), mirrored wrap so it tiles. */
function makeCirrusTexture(): THREE.CanvasTexture {
  const s = 512;
  const noise = createNoise2D(mulberry32(WORLD_SEED + 290));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(s, s);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const f = fbm(noise, x * 0.006, y * 0.05, 4);
      const i = (y * s + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 248;
      img.data[i + 3] = THREE.MathUtils.smoothstep(f, 0.5, 0.82) * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.MirroredRepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Flat horizontal disc with RGBA vertex colors: alpha 1 out to 60% radius, 0 at the
 *  rim (invisible edge). UVs are world-scaled and rotated so +u runs downwind. */
function makeCirrusDisc(windAngle: number): THREE.BufferGeometry {
  const SEG = 48;
  const rings = [0, CIRRUS_RADIUS * 0.6, CIRRUS_RADIUS];
  const alphas = [0.9, 0.9, 0];
  const pos: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const ca = Math.cos(windAngle);
  const sa = Math.sin(windAngle);
  for (let r = 0; r < rings.length; r++) {
    for (let j = 0; j <= SEG; j++) {
      const a = (j / SEG) * Math.PI * 2;
      const x = Math.cos(a) * rings[r];
      const z = Math.sin(a) * rings[r];
      pos.push(x, 0, z);
      col.push(1, 1, 1, alphas[r]);
      uv.push((x * ca + z * sa) / CIRRUS_UV_SCALE, (-x * sa + z * ca) / CIRRUS_UV_SCALE);
    }
  }
  const row = SEG + 1;
  for (let r = 0; r < rings.length - 1; r++) {
    for (let j = 0; j < SEG; j++) {
      const a = r * row + j;
      const b = (r + 1) * row + j;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

interface SpriteEntry {
  sprite: THREE.Sprite;
  baseOpacity: number;
}

/** Layered winter sky: billboards + horizon band + dramatic cumulus stacks + cirrus veil.
 *  Drives MistSystem and AuroraSystem internally (main.ts is frozen). */
export class CloudSystem {
  private sprites: SpriteEntry[] = [];
  private horizonSprites: SpriteEntry[] = [];
  private cumulusSprites: SpriteEntry[] = [];
  private cirrusTex: THREE.CanvasTexture;
  private sunH = new THREE.Vector2(); // horizontal dir toward the sun
  private wind = new THREE.Vector2().copy(GRASS_WIND_DIR);
  private cirrus: THREE.Mesh;
  private tmp = new THREE.Vector2();
  private mist: MistSystem;
  private aurora: AuroraSystem;
  private terrain?: Terrain;
  /** Live count cap — quality lever changes this without re-allocating sprites. */
  private cloudCountCap = CLOUD_COUNT;

  // _sunDir kept for API compat with frozen main.ts; baked SUN_AZ_DEG used instead.
  constructor(scene: THREE.Scene, _sunDir: THREE.Vector3, terrain?: Terrain) {
    this.terrain = terrain;
    const sunAzRad = (SUN_AZ_DEG * Math.PI) / 180;
    this.sunH.set(Math.sin(sunAzRad), Math.cos(sunAzRad)).normalize();

    const rng = mulberry32(WORLD_SEED + 77);
    const texs = Array.from({ length: TEX_VARIANTS }, (_, i) => makeCloudTexture(i));
    const cumulusTexs = Array.from({ length: 2 }, (_, i) => makeCumulusTexture(i));

    // Main cloud layer (higher, softer streaks; avoids first-frame paper-cutout blobs)
    for (let i = 0; i < CLOUD_COUNT; i++) {
      const baseOpacity = THREE.MathUtils.lerp(CLOUD_OPACITY_MIN, CLOUD_OPACITY_MAX, rng());
      const mat = new THREE.SpriteMaterial({
        map: texs[i % TEX_VARIANTS],
        transparent: true,
        opacity: baseOpacity,
        depthWrite: false,
        fog: false,
      });
      const sprite = new THREE.Sprite(mat);
      // Wispy scale variation; avoid massive close billboards that read as solid props.
      const wFrac = rng();
      const w = THREE.MathUtils.lerp(CLOUD_W_MIN, CLOUD_W_MAX, wFrac * wFrac); // bias toward small
      // Vary aspect ratio slightly per sprite (0.23..0.38) for visual interest.
      const aspect = CLOUD_ASPECT * (0.76 + 0.5 * rng());
      sprite.scale.set(w, w * aspect, 1);
      const angle = rng() * Math.PI * 2;
      const dist = THREE.MathUtils.lerp(CLOUD_NEAR_CLEAR, CLOUD_FIELD, Math.sqrt(rng()));
      sprite.position.set(
        Math.cos(angle) * dist,
        THREE.MathUtils.lerp(CLOUD_ALT_MIN, CLOUD_ALT_MAX, rng()),
        Math.sin(angle) * dist,
      );
      this.sprites.push({ sprite, baseOpacity });
      scene.add(sprite);
    }

    // Horizon cloud band — broken layer at distance (far depth band)
    const horizonRng = mulberry32(WORLD_SEED + 199);
    for (let i = 0; i < HORIZON_COUNT; i++) {
      const angle = (i / HORIZON_COUNT) * Math.PI * 2 + horizonRng() * 0.4;
      const dist = THREE.MathUtils.lerp(HORIZON_DIST_MIN, HORIZON_DIST_MAX, horizonRng());
      const mat = new THREE.SpriteMaterial({
        map: texs[i % TEX_VARIANTS],
        transparent: true,
        opacity: HORIZON_OPACITY * (0.6 + 0.8 * horizonRng()),
        depthWrite: false,
        fog: true, // horizon band IS fogged — it reads as silhouette
        color: new THREE.Color(0x9aafc4), // cool blue-grey horizon tint
      });
      const sprite = new THREE.Sprite(mat);
      const w = THREE.MathUtils.lerp(HORIZON_W_MIN, HORIZON_W_MAX, horizonRng());
      sprite.scale.set(w, w * CLOUD_ASPECT * 0.7, 1); // flatter on horizon
      sprite.position.set(
        Math.cos(angle) * dist,
        THREE.MathUtils.lerp(HORIZON_ALT_MIN, HORIZON_ALT_MAX, horizonRng()),
        Math.sin(angle) * dist,
      );
      this.horizonSprites.push({ sprite, baseOpacity: HORIZON_OPACITY });
      scene.add(sprite);
    }

    // Dramatic cumulus stacks — low on horizon, large, scale contrast
    // Placed preferentially in 4 cardinal+diagonal zones for spatial spread
    const cumulusRng = mulberry32(WORLD_SEED + 617);
    const cumulusAngles = [0.3, 1.9, 3.5, 5.1]; // roughly N/E/S/W quadrants
    for (let i = 0; i < CUMULUS_COUNT; i++) {
      const baseOpacity = THREE.MathUtils.lerp(CUMULUS_OPACITY_MIN, CUMULUS_OPACITY_MAX, cumulusRng());
      const mat = new THREE.SpriteMaterial({
        map: cumulusTexs[i % 2],
        transparent: true,
        opacity: baseOpacity,
        depthWrite: false,
        fog: true, // cumulus read through fog → atmospheric depth
      });
      const sprite = new THREE.Sprite(mat);
      const angle = cumulusAngles[i] + (cumulusRng() - 0.5) * 0.5;
      const dist = THREE.MathUtils.lerp(CUMULUS_DIST_MIN, CUMULUS_DIST_MAX, cumulusRng());
      const w = THREE.MathUtils.lerp(CUMULUS_W_MIN, CUMULUS_W_MAX, cumulusRng());
      sprite.scale.set(w, w * CUMULUS_ASPECT, 1);
      sprite.position.set(
        Math.cos(angle) * dist,
        THREE.MathUtils.lerp(CUMULUS_ALT_BASE, CUMULUS_ALT_MAX, cumulusRng()),
        Math.sin(angle) * dist,
      );
      this.cumulusSprites.push({ sprite, baseOpacity });
      scene.add(sprite);
    }

    // Cirrus veil
    this.cirrusTex = makeCirrusTexture();
    this.cirrus = new THREE.Mesh(
      makeCirrusDisc(Math.atan2(this.wind.y, this.wind.x)),
      new THREE.MeshBasicMaterial({
        map: this.cirrusTex,
        transparent: true,
        opacity: CIRRUS_OPACITY,
        depthWrite: false,
        fog: false,
        vertexColors: true,
        side: THREE.DoubleSide,
      }),
    );
    this.cirrus.position.y = CIRRUS_ALT;
    scene.add(this.cirrus);

    // Ground mist — driven internally so main.ts stays frozen
    this.mist = new MistSystem(scene, this.wind, terrain);

    // Aurora wonder layer — driven internally; main.ts is frozen
    this.aurora = new AuroraSystem(scene);

    WorldQuality.register({
      key: 'clouds.count', label: 'Cloud Count', kind: 'slider',
      min: 4, max: 16, step: 1, def: CLOUD_COUNT,
      set: (v) => {
        this.cloudCountCap = Math.round(v);
        for (let i = 0; i < this.sprites.length; i++)
          this.sprites[i].sprite.visible = i < this.cloudCountCap;
      },
      get: () => this.cloudCountCap,
    });
  }

  update(dt: number, playerPos: THREE.Vector3): void {
    // Only update sprites within the active count cap
    const activeCount = Math.min(this.cloudCountCap, this.sprites.length);
    for (let si = 0; si < activeCount; si++) {
      const { sprite } = this.sprites[si];
      sprite.position.x += this.wind.x * CLOUD_DRIFT * dt;
      sprite.position.z += this.wind.y * CLOUD_DRIFT * dt;
      // wrap into the field box around the player (re-entry beyond the fog line)
      if (sprite.position.x - playerPos.x > CLOUD_FIELD) sprite.position.x -= CLOUD_FIELD * 2;
      else if (playerPos.x - sprite.position.x > CLOUD_FIELD) sprite.position.x += CLOUD_FIELD * 2;
      if (sprite.position.z - playerPos.z > CLOUD_FIELD) sprite.position.z -= CLOUD_FIELD * 2;
      else if (playerPos.z - sprite.position.z > CLOUD_FIELD) sprite.position.z += CLOUD_FIELD * 2;
      const dx = sprite.position.x - playerPos.x;
      const dz = sprite.position.z - playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < CLOUD_NEAR_CLEAR) {
        const a = dist > 1 ? Math.atan2(dz, dx) : Math.atan2(this.wind.y, this.wind.x) + Math.PI * 0.5;
        sprite.position.x = playerPos.x + Math.cos(a) * CLOUD_NEAR_CLEAR;
        sprite.position.z = playerPos.z + Math.sin(a) * CLOUD_NEAR_CLEAR;
      }
      // Sun-keyed two-tone tint: dramatically pushed — bright sunlit tops vs deep shadow
      this.tmp.set(sprite.position.x - playerPos.x, sprite.position.z - playerPos.z).normalize();
      const lit = 0.5 + 0.5 * this.tmp.dot(this.sunH);
      (sprite.material as THREE.SpriteMaterial).color.lerpColors(CLOUD_SHADE, CLOUD_LIT, lit);
    }

    // Horizon sprites drift at the same rate; they wrap within a larger radius
    for (const { sprite } of this.horizonSprites) {
      sprite.position.x += this.wind.x * CLOUD_DRIFT * 0.8 * dt;
      sprite.position.z += this.wind.y * CLOUD_DRIFT * 0.8 * dt;
      const hField = CLOUD_FIELD + 400;
      if (sprite.position.x - playerPos.x > hField) sprite.position.x -= hField * 2;
      else if (playerPos.x - sprite.position.x > hField) sprite.position.x += hField * 2;
      if (sprite.position.z - playerPos.z > hField) sprite.position.z -= hField * 2;
      else if (playerPos.z - sprite.position.z > hField) sprite.position.z += hField * 2;
    }

    // Cumulus stacks drift slowly (they're heavy)
    for (const { sprite, baseOpacity } of this.cumulusSprites) {
      sprite.position.x += this.wind.x * CLOUD_DRIFT * 0.5 * dt;
      sprite.position.z += this.wind.y * CLOUD_DRIFT * 0.5 * dt;
      const cField = CLOUD_FIELD + 800;
      if (sprite.position.x - playerPos.x > cField) sprite.position.x -= cField * 2;
      else if (playerPos.x - sprite.position.x > cField) sprite.position.x += cField * 2;
      if (sprite.position.z - playerPos.z > cField) sprite.position.z -= cField * 2;
      else if (playerPos.z - sprite.position.z > cField) sprite.position.z += cField * 2;
      // Sun-keyed tint for cumulus: even stronger contrast (they're massive and close)
      this.tmp.set(sprite.position.x - playerPos.x, sprite.position.z - playerPos.z).normalize();
      const lit = 0.5 + 0.5 * this.tmp.dot(this.sunH);
      const mat = sprite.material as THREE.SpriteMaterial;
      mat.color.lerpColors(CLOUD_SHADE, CLOUD_LIT, lit);
      mat.opacity = baseOpacity * (0.85 + 0.15 * lit); // sun-side slightly more opaque
    }

    // Cirrus scrolls with wind
    this.cirrus.position.x = playerPos.x;
    this.cirrus.position.z = playerPos.z;
    this.cirrusTex.offset.x -= CIRRUS_SCROLL * dt;

    // Drive ground mist
    this.mist.update(dt, playerPos, this.terrain);

    // Drive aurora
    this.aurora.update(dt);
  }

  setBlueHour(on: boolean): void {
    this.aurora.setWonderMode(on);
    this.mist.setBlueHour(on);
  }
}
