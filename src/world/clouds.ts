import * as THREE from 'three';
import { createNoise2D, type NoiseFunction2D } from 'simplex-noise';
import { mulberry32, WORLD_SEED } from '../core/rng';
import { GRASS_WIND_DIR } from './grass';

// ---- tunables ---------------------------------------------------------------
const CLOUD_COUNT = 8; // billboard sprites
const CLOUD_ALT_MIN = 600;
const CLOUD_ALT_MAX = 900;
const CLOUD_W_MIN = 380; // sprite width, m
const CLOUD_W_MAX = 680;
const CLOUD_ASPECT = 0.42; // height/width — low flat winter stratocumulus
const CLOUD_FIELD = 2400; // half-extent of the wrap box around the player, m
const CLOUD_DRIFT = 7; // m/s downwind
const CLOUD_OPACITY = 0.55;
const CLOUD_LIT = new THREE.Color(0xfff0d9); // tint on the sunward side
const CLOUD_SHADE = new THREE.Color(0xb7c2d3); // tint opposite the sun
const TEX_VARIANTS = 3; // unique fbm alpha textures shared round-robin
const CIRRUS_ALT = 2200; // m — thin high veil
const CIRRUS_RADIUS = 2600; // disc radius (max slant dist ~3.4km < camera.far 4km)
const CIRRUS_OPACITY = 0.2;
const CIRRUS_UV_SCALE = 1400; // m per texture repeat (mirrored, seam-free)
const CIRRUS_SCROLL = 0.0016; // uv/s drift along the wind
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

/** Soft cloud puff: fbm density masked by an elliptical falloff, alpha-only edges. */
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
      const r = Math.hypot(nx, ny * 1.7); // wider than tall
      const falloff = 1 - THREE.MathUtils.smoothstep(r, 0.45, 1.0);
      const d = fbm(noise, x * 0.013, y * 0.02, 5) * falloff;
      const a = THREE.MathUtils.smoothstep(d, 0.34, 0.62);
      const i = (y * s + x) * 4;
      const v = 235 - 45 * (y / s); // mild baked under-shading
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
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

/** Layered winter sky: drifting soft billboard clouds at 600-900m, sun-side warm
 *  tinting, plus a thin scrolling cirrus veil overhead. ~10 draw calls total. */
export class CloudSystem {
  private sprites: THREE.Sprite[] = [];
  private cirrusTex: THREE.CanvasTexture;
  private sunH = new THREE.Vector2(); // horizontal dir toward the sun
  private wind = new THREE.Vector2().copy(GRASS_WIND_DIR);
  private cirrus: THREE.Mesh;
  private tmp = new THREE.Vector2();

  constructor(scene: THREE.Scene, sunDir: THREE.Vector3) {
    this.sunH.set(sunDir.x, sunDir.z).normalize();
    const rng = mulberry32(WORLD_SEED + 77);
    const texs = Array.from({ length: TEX_VARIANTS }, (_, i) => makeCloudTexture(i));
    for (let i = 0; i < CLOUD_COUNT; i++) {
      const mat = new THREE.SpriteMaterial({
        map: texs[i % TEX_VARIANTS],
        transparent: true,
        opacity: CLOUD_OPACITY * (0.8 + 0.4 * rng()),
        depthWrite: false,
        fog: false, // sky behind them is unfogged; manual look stays consistent
      });
      const sprite = new THREE.Sprite(mat);
      const w = THREE.MathUtils.lerp(CLOUD_W_MIN, CLOUD_W_MAX, rng());
      sprite.scale.set(w, w * CLOUD_ASPECT, 1);
      sprite.position.set(
        (rng() * 2 - 1) * CLOUD_FIELD,
        THREE.MathUtils.lerp(CLOUD_ALT_MIN, CLOUD_ALT_MAX, rng()),
        (rng() * 2 - 1) * CLOUD_FIELD,
      );
      this.sprites.push(sprite);
      scene.add(sprite);
    }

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
  }

  update(dt: number, playerPos: THREE.Vector3): void {
    for (const s of this.sprites) {
      s.position.x += this.wind.x * CLOUD_DRIFT * dt;
      s.position.z += this.wind.y * CLOUD_DRIFT * dt;
      // wrap into the field box around the player (re-entry is beyond the fog line)
      if (s.position.x - playerPos.x > CLOUD_FIELD) s.position.x -= CLOUD_FIELD * 2;
      else if (playerPos.x - s.position.x > CLOUD_FIELD) s.position.x += CLOUD_FIELD * 2;
      if (s.position.z - playerPos.z > CLOUD_FIELD) s.position.z -= CLOUD_FIELD * 2;
      else if (playerPos.z - s.position.z > CLOUD_FIELD) s.position.z += CLOUD_FIELD * 2;
      // lit-side tint: clouds toward the low sun glow warm, away reads cool grey
      this.tmp.set(s.position.x - playerPos.x, s.position.z - playerPos.z).normalize();
      const lit = 0.5 + 0.5 * this.tmp.dot(this.sunH);
      (s.material as THREE.SpriteMaterial).color.lerpColors(CLOUD_SHADE, CLOUD_LIT, lit);
    }
    this.cirrus.position.x = playerPos.x;
    this.cirrus.position.z = playerPos.z;
    this.cirrusTex.offset.x -= CIRRUS_SCROLL * dt; // downwind by construction (uv +u = wind)
  }
}
