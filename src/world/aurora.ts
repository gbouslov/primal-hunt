import * as THREE from 'three';
import { WorldQuality } from './world-quality';
import { mulberry32, WORLD_SEED } from '../core/rng';

// ---- tunables ---------------------------------------------------------------
// Aurora sits on the northern sky opposite the 205deg sun (azimuth ~25deg)
const AURORA_AZ_DEG = 25;       // azimuth in degrees (north-ish)
const AURORA_ALT_BASE = 320;    // m — ribbon lower edge (dropped to sit over peaks)
const AURORA_HEIGHT = 500;      // m — ribbon height (taller so teal covers more pixels)
const AURORA_DIST = 1800;       // m from origin — far in the sky
const AURORA_WIDTH_HALF = 900;  // half-arc width, m
const RIBBON_SEGMENTS_W = 48;   // horizontal divisions per ribbon
const RIBBON_SEGMENTS_H = 10;   // more rows → wider core-colour band
const AURORA_RENDER_ORDER = 5;  // after sky, before clouds

// Teal-green to steel-blue palette with purple fringe for polish
const COLOR_CORE = new THREE.Color(0x4fd6a0); // teal-green centre
const COLOR_EDGE = new THREE.Color(0x3a6a9e); // steel-blue edges
const COLOR_FRINGE = new THREE.Color(0x7b42c0); // purple fringe at the very bottom

// Alpha peak at intensity 1.0.  Shader multiplies by uIntensity so:
//   intensity 0.6 → 0.57 * 0.6 ≈ 0.34   (readable, not garish)
//   intensity 1.0 → 0.57 * 1.0 ≈ 0.57   (vivid but still translucent sky)
// Clamped to 0.5 in the frag shader so it never turns into a solid wall.
const ALPHA_PEAK = 0.57;

// Stars as a single THREE.Points draw call
const STAR_COUNT = 48;
const STAR_ALT_MIN = 500;
const STAR_ALT_MAX = 1200;
const STAR_DIST_MIN = 1200;
const STAR_DIST_MAX = 2400;
const STAR_SIZE = 4.5; // pixels (sizeAttenuation: false → screen-space)

// Default quality
const DEF_ENABLED = 1;
const DEF_INTENSITY = 0.6;
// ---------------------------------------------------------------------------

/** Build a single aurora ribbon geometry with purple fringe at the base.
 *  Vertex colors carry rgba; uv.x = horizontal phase for noise, uv.y = vFrac. */
function makeRibbonGeometry(
  azRad: number,
  distOffset: number,
  widthBias: number,
): THREE.BufferGeometry {
  const W = RIBBON_SEGMENTS_W;
  const H = RIBBON_SEGMENTS_H;
  const pos: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  const cosAz = Math.cos(azRad);
  const sinAz = Math.sin(azRad);
  const dist = AURORA_DIST + distOffset;
  const halfW = AURORA_WIDTH_HALF * widthBias;

  for (let j = 0; j <= H; j++) {
    const vFrac = j / H; // 0 = bottom, 1 = top

    // Wider teal core: peak alpha in the middle 40% of height, fade toward edges
    const midDist = Math.abs(vFrac - 0.5) * 2; // 0 at centre, 1 at top/bottom
    const bandAlpha = ALPHA_PEAK * (1.0 - THREE.MathUtils.smoothstep(midDist, 0.35, 1.0));

    // Three-way color blend: fringe (bottom) → core teal (middle) → edge steel-blue (top)
    // Purple fringe lives only in the bottom 15%
    const fringeFactor = THREE.MathUtils.smoothstep(vFrac, 0.15, 0.0); // 1 at very bottom, 0 above
    const edgeMix = midDist; // colour: 0 = core teal, 1 = edge steel-blue

    // Blend: lerp between [core→edge] and fringe
    const r = THREE.MathUtils.lerp(
      COLOR_CORE.r + (COLOR_EDGE.r - COLOR_CORE.r) * edgeMix,
      COLOR_FRINGE.r,
      fringeFactor,
    );
    const g = THREE.MathUtils.lerp(
      COLOR_CORE.g + (COLOR_EDGE.g - COLOR_CORE.g) * edgeMix,
      COLOR_FRINGE.g,
      fringeFactor,
    );
    const b = THREE.MathUtils.lerp(
      COLOR_CORE.b + (COLOR_EDGE.b - COLOR_CORE.b) * edgeMix,
      COLOR_FRINGE.b,
      fringeFactor,
    );
    const y = AURORA_ALT_BASE + vFrac * AURORA_HEIGHT;

    for (let i = 0; i <= W; i++) {
      const hFrac = i / W; // 0..1 horizontal
      const xLocal = (hFrac - 0.5) * halfW * 2;
      // Rotate local x into world space along the aurora azimuth arc
      const wx = cosAz * xLocal;
      const wz = sinAz * xLocal + dist;
      pos.push(wx, y, wz);
      // Horizontal edge taper: smoothstep so wings fade gently
      const edgeH = THREE.MathUtils.smoothstep(Math.min(hFrac, 1 - hFrac), 0, 0.12);
      const a = bandAlpha * edgeH;
      col.push(r, g, b, a);
      uv.push(hFrac, vFrac);
    }
  }

  // Index: two triangles per quad
  const rowLen = W + 1;
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const a = j * rowLen + i;
      const b = (j + 1) * rowLen + i;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

// Shaders — improved with multi-frequency curtain motion and color breathing
const VERT = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  varying vec4 vColor;
  varying vec2 vUv;

  // Simple value noise — cheap, no texture needed
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1,0)), f.x),
      mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x),
      f.y
    );
  }

  void main() {
    // Scale alpha by intensity; clamp so it never becomes a solid wall
    vec4 c = color;
    c.a = min(c.a * uIntensity, 0.5);
    vColor = c;
    vUv = uv;

    // Multi-frequency curtain undulation for organic aurora motion
    // Slow base wave — large lateral drift
    float n1 = vnoise(vec2(uv.x * 2.5, uv.y * 1.8 + uTime * 0.06));
    // Medium detail — secondary curtain structure
    float n2 = vnoise(vec2(uv.x * 5.0 + 1.7, uv.y * 3.5 - uTime * 0.045));
    // Fast shimmer — tight vertical striations
    float n3 = vnoise(vec2(uv.x * 11.0 - 0.8, uv.y * 6.0 + uTime * 0.12));

    // Combine: large wave + medium structure + small shimmer
    float wave = ((n1 * 0.55 + n2 * 0.30 + n3 * 0.15) - 0.5) * 100.0; // ±50m lateral sway

    // Vertical lift: slow undulation, more pronounced near bottom (curtain hem flutter)
    float liftLow = (vnoise(vec2(uv.x * 2.0, uTime * 0.035)) - 0.5) * 60.0;
    float liftHigh = (vnoise(vec2(uv.x * 3.5 + 0.3, uTime * 0.055)) - 0.5) * 25.0;
    float lift = mix(liftLow, liftHigh, uv.y);

    vec3 pos = position + vec3(wave, lift, 0.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const FRAG = /* glsl */ `
  uniform float uTime;
  varying vec4 vColor;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1,0)), f.x),
      mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x),
      f.y
    );
  }

  void main() {
    // Color breathing: slow pulse that shifts hue between teal and green, and dims edges
    // Uses independent noise so color change is not locked to position undulation
    float breathe = vnoise(vec2(vUv.x * 1.5, uTime * 0.025)) * 0.5 +
                    vnoise(vec2(vUv.x * 3.0 + 5.0, uTime * 0.018 + 2.0)) * 0.5;
    // Clamp breathing to subtle range: 0.85-1.10 (no more than 10% brighter)
    float brightMod = 0.85 + breathe * 0.25;

    vec4 c = vColor;
    c.rgb *= brightMod;
    gl_FragColor = c;
    if (gl_FragColor.a < 0.002) discard;
  }
`;

// Star batch — ONE THREE.Points draw call for all stars
/** Build a single Points geometry for all northern-band stars.
 *  sizeAttenuation is OFF so size is in screen pixels regardless of distance.
 *  Stars spread ±120deg around the aurora azimuth; alpha fades toward the sun side. */
function makeStarPoints(rng: () => number): THREE.Points {
  const azRange = 120; // degrees either side of aurora centre
  const positions: number[] = [];
  const colors: number[] = [];

  for (let i = 0; i < STAR_COUNT; i++) {
    const azDeg = AURORA_AZ_DEG + (rng() * azRange * 2 - azRange);
    const azRad = (azDeg * Math.PI) / 180;
    const dist = THREE.MathUtils.lerp(STAR_DIST_MIN, STAR_DIST_MAX, rng());
    const alt = THREE.MathUtils.lerp(STAR_ALT_MIN, STAR_ALT_MAX, rng());

    positions.push(
      Math.sin(azRad) * dist,
      alt,
      Math.cos(azRad) * dist,
    );

    // Colour: soft teal-white with slight per-star variation
    const brightness = 0.75 + 0.25 * rng();
    // Just use a fixed moderate alpha since all stars are on the dark-sky side
    const alpha = 0.35 + 0.45 * rng();
    colors.push(
      brightness * 0.78,  // r — slight teal tint
      brightness * 0.94,  // g
      brightness * 0.90,  // b
      alpha,
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));

  const mat = new THREE.PointsMaterial({
    size: STAR_SIZE,
    sizeAttenuation: false,     // screen-space pixels — consistent star size
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    fog: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.renderOrder = AURORA_RENDER_ORDER - 1;
  return points;
}

/** Aurora system: 2 ribbon meshes (draw call each) + 1 Points batch (draw call).
 *  Total: 3 draw calls.
 *  Registered quality keys: aurora.enabled (toggle), aurora.intensity (slider).
 *  Must be constructed from CloudSystem — main.ts is frozen. */
export class AuroraSystem {
  private ribbons: THREE.Mesh[] = [];
  private starPoints: THREE.Points;
  private uniforms: { uTime: THREE.IUniform; uIntensity: THREE.IUniform };
  private enabled = DEF_ENABLED === 1;
  private intensityVal = DEF_INTENSITY;

  constructor(scene: THREE.Scene) {
    const azRad = (AURORA_AZ_DEG * Math.PI) / 180;

    this.uniforms = {
      uTime: { value: 0 },
      uIntensity: { value: this.intensityVal },
    };

    // Two overlapping ribbons for layered depth — 1 draw call each = 2 total
    const offsets = [0, 180] as const;
    const widthBiases = [1.0, 0.62] as const;
    for (let i = 0; i < 2; i++) {
      const geo = makeRibbonGeometry(azRad, offsets[i], widthBiases[i]);
      const mat = new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        fog: false,
        blending: THREE.AdditiveBlending,
        vertexColors: true,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.renderOrder = AURORA_RENDER_ORDER;
      mesh.visible = this.enabled;
      scene.add(mesh);
      this.ribbons.push(mesh);
    }

    // Stars — single Points draw call (draw call 3)
    const rng = mulberry32(WORLD_SEED + 888);
    this.starPoints = makeStarPoints(rng);
    this.starPoints.visible = this.enabled;
    scene.add(this.starPoints);

    // Quality registration — unchanged API
    WorldQuality.register({
      key: 'aurora.enabled',
      label: 'Aurora',
      kind: 'toggle',
      def: DEF_ENABLED,
      set: (v) => {
        this.enabled = v > 0.5;
        for (const r of this.ribbons) r.visible = this.enabled;
        this.starPoints.visible = this.enabled;
      },
      get: () => (this.enabled ? 1 : 0),
    });

    WorldQuality.register({
      key: 'aurora.intensity',
      label: 'Aurora Intensity',
      kind: 'slider',
      min: 0,
      max: 1,
      step: 0.05,
      def: DEF_INTENSITY,
      set: (v) => {
        this.intensityVal = v;
        this.uniforms.uIntensity.value = v;
      },
      get: () => this.intensityVal,
    });
  }

  update(dt: number): void {
    if (!this.enabled) return;
    this.uniforms.uTime.value += dt;
  }

  setWonderMode(on: boolean): void {
    this.uniforms.uIntensity.value = on ? Math.min(1, this.intensityVal * 1.65) : this.intensityVal;
    this.starPoints.visible = this.enabled;
    for (const r of this.ribbons) r.visible = this.enabled;
  }

  dispose(): void {
    for (const r of this.ribbons) {
      r.geometry.dispose();
      (r.material as THREE.ShaderMaterial).dispose();
    }
    this.starPoints.geometry.dispose();
    (this.starPoints.material as THREE.PointsMaterial).dispose();
  }
}
