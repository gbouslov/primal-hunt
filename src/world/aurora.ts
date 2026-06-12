import * as THREE from 'three';
import { WorldQuality } from './world-quality';
import { mulberry32, WORLD_SEED } from '../core/rng';

// ---- tunables ---------------------------------------------------------------
// Aurora sits on the northern sky opposite the 205deg sun (azimuth ~25deg)
const AURORA_AZ_DEG = 25; // azimuth in degrees (north-ish)
const AURORA_ALT_BASE = 800; // m — ribbon lower edge
const AURORA_HEIGHT = 400; // m — ribbon height
const AURORA_DIST = 1800; // m from origin — far in the sky
const AURORA_WIDTH_HALF = 900; // half-arc width, m
const RIBBON_SEGMENTS_W = 48; // horizontal divisions per ribbon
const RIBBON_SEGMENTS_H = 6; // vertical divisions for curtain undulation
const AURORA_RENDER_ORDER = 5; // after sky, before clouds
// Teal-green to steel-blue palette (art-direction)
const COLOR_CORE = new THREE.Color(0x4fd6a0); // teal-green centre
const COLOR_EDGE = new THREE.Color(0x3a6a9e); // steel-blue edges
const ALPHA_PEAK = 0.16; // max alpha — visible but subtle
const STAR_COUNT = 40; // faint horizon-band stars
const STAR_ALT_MIN = 600; // m
const STAR_ALT_MAX = 1100;
const STAR_DIST_MIN = 1200;
const STAR_DIST_MAX = 2400;
const STAR_SIZE = 6; // m (sprite size)
const STAR_ALPHA_BASE = 0.55;
// Default quality
const DEF_ENABLED = 1;
const DEF_INTENSITY = 0.6;
// --------------------------------------------------------------------------------

/** Build a single aurora ribbon geometry.
 *  Vertices include a 'phase' attribute (0..1 along width) baked into the UV.x
 *  so the vertex shader can apply varying offsets per column. */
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
    const alpha = vFrac < 0.5
      ? vFrac * 2 * ALPHA_PEAK
      : (1 - (vFrac - 0.5) * 2) * ALPHA_PEAK;
    const edgeMix = Math.abs(vFrac - 0.5) * 2; // 0 at mid, 1 at top/bottom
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
      // Edge alpha fade: horizontal edges taper to 0
      const edgeH = Math.min(hFrac, 1 - hFrac) * 2; // 0 at edges, 1 at centre
      const a = alpha * edgeH;
      col.push(r, g, b, a);
      // UV: u = phase for shader noise, v = vFrac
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

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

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
    vColor = color * uIntensity;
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
    if (gl_FragColor.a < 0.001) discard;
  }
`;

/** Star sprites for the northern horizon band — faint, no-fog, additive. */
function makeStarSprite(rng: () => number): THREE.Sprite {
  const azRange = 120; // degrees either side of aurora centre
  const azDeg = AURORA_AZ_DEG + (rng() * azRange - azRange / 2);
  const azRad = (azDeg * Math.PI) / 180;
  const dist = THREE.MathUtils.lerp(STAR_DIST_MIN, STAR_DIST_MAX, rng());
  const alt = THREE.MathUtils.lerp(STAR_ALT_MIN, STAR_ALT_MAX, rng());

  // Build a tiny canvas with a radial glow
  const s = 16;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  const grd = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grd.addColorStop(0, 'rgba(200,240,230,1)');
  grd.addColorStop(0.4, 'rgba(160,220,210,0.5)');
  grd.addColorStop(1, 'rgba(100,180,200,0)');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(canvas);

  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    opacity: STAR_ALPHA_BASE * (0.4 + 0.6 * rng()),
    depthWrite: false,
    fog: false,
    blending: THREE.AdditiveBlending,
  });
  const sprite = new THREE.Sprite(mat);
  const size = STAR_SIZE * (0.6 + 0.8 * rng());
  sprite.scale.set(size, size, 1);
  sprite.position.set(
    Math.sin(azRad) * dist,
    alt,
    Math.cos(azRad) * dist,
  );
  return sprite;
}

/** Aurora system: 2 ribbon meshes (1 draw call each) + 40 faint star sprites.
 *  Registered quality keys: aurora.enabled (toggle), aurora.intensity (slider).
 *  Must be constructed from CloudSystem — main.ts is frozen. */
export class AuroraSystem {
  private ribbons: THREE.Mesh[] = [];
  private stars: THREE.Sprite[] = [];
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
    const offsets = [0, 200] as const;
    const widthBiases = [1.0, 0.65] as const;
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

    // Stars — grouped in a single Object3D so visibility is one flag
    const rng = mulberry32(WORLD_SEED + 888);
    for (let i = 0; i < STAR_COUNT; i++) {
      const star = makeStarSprite(rng);
      star.renderOrder = AURORA_RENDER_ORDER - 1;
      star.visible = this.enabled;
      scene.add(star);
      this.stars.push(star);
    }

    // Quality registration
    WorldQuality.register({
      key: 'aurora.enabled',
      label: 'Aurora',
      kind: 'toggle',
      def: DEF_ENABLED,
      set: (v) => {
        this.enabled = v > 0.5;
        for (const r of this.ribbons) r.visible = this.enabled;
        for (const s of this.stars) s.visible = this.enabled;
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
    for (const s of this.stars) {
      const mat = s.material as THREE.SpriteMaterial;
      mat.map?.dispose();
      mat.dispose();
    }
  }
}
