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

// Teal-green to steel-blue palette (art-direction)
const COLOR_CORE = new THREE.Color(0x4fd6a0); // teal-green centre
const COLOR_EDGE = new THREE.Color(0x3a6a9e); // steel-blue edges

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

/** Build a single aurora ribbon geometry.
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
    // Using a smooth tent that stays high across a wider band than before.
    const midDist = Math.abs(vFrac - 0.5) * 2; // 0 at centre, 1 at top/bottom
    // Smooth step: alpha stays near ALPHA_PEAK for vFrac 0.25..0.75, falls off outside
    const bandAlpha = ALPHA_PEAK * (1.0 - THREE.MathUtils.smoothstep(midDist, 0.35, 1.0));

    const edgeMix = midDist; // colour: 0 = core teal, 1 = edge steel-blue
    const r = COLOR_CORE.r + (COLOR_EDGE.r - COLOR_CORE.r) * edgeMix;
    const g = COLOR_CORE.g + (COLOR_EDGE.g - COLOR_CORE.g) * edgeMix;
    const b = COLOR_CORE.b + (COLOR_EDGE.b - COLOR_CORE.b) * edgeMix;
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

// Shaders
const VERT = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  varying vec4 vColor;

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

    // Vertical curtain undulation: displace X and Y by slow noise scrolling in V
    float n1 = vnoise(vec2(uv.x * 3.0, uv.y * 2.0 + uTime * 0.07));
    float n2 = vnoise(vec2(uv.x * 6.0 + 1.7, uv.y * 4.0 - uTime * 0.05));
    float wave = (n1 * 0.6 + n2 * 0.4 - 0.5) * 80.0; // ±40m lateral sway
    float lift = (vnoise(vec2(uv.x * 2.5, uTime * 0.04)) - 0.5) * 40.0;
    vec3 pos = position + vec3(wave, lift, 0.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const FRAG = /* glsl */ `
  varying vec4 vColor;
  void main() {
    gl_FragColor = vColor;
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
    // Alpha: fade stars that drift toward the bright sun side (azimuth ~205deg)
    // A star's azimuth relative to sun: sun is at 205deg, aurora at 25deg → opposite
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

  dispose(): void {
    for (const r of this.ribbons) {
      r.geometry.dispose();
      (r.material as THREE.ShaderMaterial).dispose();
    }
    this.starPoints.geometry.dispose();
    (this.starPoints.material as THREE.PointsMaterial).dispose();
  }
}
