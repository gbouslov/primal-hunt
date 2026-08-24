import * as THREE from 'three';
import { mulberry32, WORLD_SEED } from '../core/rng';
import { GRASS_WIND_DIR } from './grass';
import { DEFAULT_WORLD_ID, worldPreset, type WorldPreset } from './worlds';

// ---- tunables ---------------------------------------------------------------
const SNOW_COUNT = 4000; // GPU points recycled around the player
const BOX_XZ = 60; // recycle box width/depth, m
const BOX_Y = 30; // recycle box height, m (player sits ~35% up)
const FALL_SPEED = 1.5; // m/s base (gentle ambient snowfall)
const FALL_VARIATION = 0.5; // ± fraction per flake
const WIND_DRIFT = 1.6; // m/s horizontal drift at calm (follows grass wind)
const SWAY_AMP = 0.45; // m of per-flake sinusoidal wander
const FLAKE_SIZE = 0.055; // m — large enough to read at 1280x800 (0.035 was subpixel)
const FLAKE_ALPHA = 0.62;
const BLUE_HOUR_FLAKE_SIZE = 0.018; // night flakes should sparkle, not read as white orbs
const BLUE_HOUR_ALPHA_MUL = 0.34;
const BLUE_HOUR_SCATTER_GAIN = 0.05;
const FADE_START = 0.5; // distance fade, fractions of BOX_XZ/2
const FADE_END = 0.95;
const FOV_DEG = 72; // engine camera fov (for point-size attenuation)
const GUST_MIN_WAIT = 60; // s between gust-haze pulses
const GUST_MAX_WAIT = 120;
const GUST_RAMP = 2.5; // s envelope: ramp / hold / decay
const GUST_HOLD = 4;
const GUST_DECAY = 4;
const GUST_SNOW_ALPHA = 0.8; // +80% flake alpha at gust peak (density pulse)
const GUST_DRIFT_MULT = 2.2; // +220% horizontal drift at peak
const GUST_FOG_MULT = 1.1; // +110% fog density at peak (the faint screen haze)
// Default sun direction (12° elev, 205° az) — mirrors sky.ts SUN_ELEV_DEFAULT_DEG.
// Override via the optional ctor arg for a day-night cycle.
const DEFAULT_SUN_ELEV_DEG = 12;
const DEFAULT_SUN_AZIMUTH_DEG = 205;
const SCATTER_POWER = 6.0; // tightness of the forward-scatter lobe toward the sun
const SCATTER_GAIN = 1.4; // how much flakes brighten when looking into the sun
// --------------------------------------------------------------------------------

const VERT = /* glsl */ `
uniform float uTime;
uniform vec3 uPlayer;
uniform float uFallOff;  // accumulated fall distance (CPU-integrated)
uniform vec2 uDriftOff;  // accumulated wind drift (CPU-integrated)
uniform float uScale;    // px per metre at 1m
uniform float uFlakeSize;
uniform vec3 uSunDir;    // world-space direction toward the sun (unit)
attribute float aSeed;
varying float vFade;
varying float vScatter;  // 0..1 forward-scatter: bright when looking into the sun

void main() {
  const float BOX = ${BOX_XZ.toFixed(1)};
  const float BOXY = ${BOX_Y.toFixed(1)};
  float fallMul = 1.0 + ${FALL_VARIATION.toFixed(2)} * (aSeed * 2.0 - 1.0);

  vec2 sway = vec2(sin(uTime * 1.1 + aSeed * 37.0), cos(uTime * 0.9 + aSeed * 61.0))
            * ${SWAY_AMP.toFixed(2)};
  vec2 xz = position.xz * BOX + uDriftOff + sway;
  vec3 p;
  p.x = uPlayer.x - BOX * 0.5 + mod(xz.x - uPlayer.x + BOX * 0.5, BOX);
  p.z = uPlayer.z - BOX * 0.5 + mod(xz.y - uPlayer.z + BOX * 0.5, BOX);
  p.y = uPlayer.y - BOXY * 0.35 + mod(position.y * BOXY - uFallOff * fallMul, BOXY);

  float d = distance(p.xz, uPlayer.xz);
  vFade = 1.0 - smoothstep(BOX * 0.5 * ${FADE_START.toFixed(2)}, BOX * 0.5 * ${FADE_END.toFixed(2)}, d);

  vec4 mv = viewMatrix * vec4(p, 1.0);
  vFade *= smoothstep(0.4, 1.5, -mv.z); // don't pop flakes through the camera

  // forward-scatter: flakes between camera and sun catch the light and glow.
  // dir from eye (≈uPlayer) to flake, aligned with the sun → bright halo.
  vec3 viewDir = normalize(p - uPlayer);
  vScatter = pow(max(dot(viewDir, uSunDir), 0.0), ${SCATTER_POWER.toFixed(1)});

  gl_PointSize = uScale * uFlakeSize * (0.7 + 0.6 * aSeed) / -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const FRAG = /* glsl */ `
uniform float uAlpha;
uniform float uScatterGain;
varying float vFade;
varying float vScatter;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.35, 1.0, r)) * vFade * uAlpha;
  // looking into the sun: brighten toward warm-white and lift alpha (sun-lit snow)
  a *= 1.0 + uScatterGain * vScatter;
  vec3 cool = vec3(0.92, 0.94, 0.98);
  vec3 warm = vec3(1.0, 0.97, 0.9);
  vec3 col = mix(cool, warm, vScatter);
  if (a < 0.01) discard;
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
}
`;

/** Ambient snowfall (GPU points recycled in a box around the player, drifting with
 *  the grass wind) plus an occasional "gust haze": a 60-120s-period pulse that
 *  thickens the flakes and briefly raises fog density for a faint screen tint. */
export class WeatherSystem {
  /**
   * Singleton ref: lets evo-wiring.ts reach the active instance without threading
   * it through the worldFrame closure or EvoBootCtx (main.ts is frozen).
   * Set to null on GC / page unload via the natural reload at round-end.
   */
  static instance: WeatherSystem | null = null;

  private points: THREE.Points;
  private mat: THREE.ShaderMaterial;
  private fog: THREE.FogExp2 | null;
  private baseFogDensity = 0;
  private time = 0;
  private fallOff = 0;
  private driftOff = new THREE.Vector2();
  private gustClock: number;
  private gust = 0; // 0..1 envelope
  private rng: () => number;
  private snowAlphaMul = 1;
  private fallSpeedMul = 1;
  private gustScale = 1;
  private blueHour = false;

  constructor(scene: THREE.Scene, sunDir?: THREE.Vector3, seed?: number, opts: { world?: WorldPreset | string } = {}) {
    const baseSeed = seed ?? WORLD_SEED;
    const world = typeof opts.world === 'object' ? opts.world : worldPreset(opts.world ?? DEFAULT_WORLD_ID);
    this.snowAlphaMul = world.weather.snowAlpha;
    this.fallSpeedMul = world.weather.fallSpeed;
    this.gustScale = world.weather.gustScale;
    this.rng = mulberry32(baseSeed + 99);
    const sun = sunDir
      ? sunDir.clone().normalize()
      : new THREE.Vector3().setFromSphericalCoords(
          1,
          Math.PI / 2 - THREE.MathUtils.degToRad(DEFAULT_SUN_ELEV_DEG),
          THREE.MathUtils.degToRad(DEFAULT_SUN_AZIMUTH_DEG),
        );
    const seeds = new Float32Array(SNOW_COUNT * 3);
    const extra = new Float32Array(SNOW_COUNT);
    const rng = mulberry32(baseSeed + 98);
    for (let i = 0; i < SNOW_COUNT; i++) {
      seeds[i * 3] = rng();
      seeds[i * 3 + 1] = rng();
      seeds[i * 3 + 2] = rng();
      extra[i] = rng();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(seeds, 3)); // unit-cube seeds
    geo.setAttribute('aSeed', new THREE.BufferAttribute(extra, 1));

    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uTime: { value: 0 },
        uPlayer: { value: new THREE.Vector3() },
        uFallOff: { value: 0 },
        uDriftOff: { value: this.driftOff },
        uScale: { value: 1 },
        uFlakeSize: { value: FLAKE_SIZE },
        uAlpha: { value: FLAKE_ALPHA },
        uSunDir: { value: sun },
        uScatterGain: { value: SCATTER_GAIN },
      },
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false; // positions are shader-generated
    scene.add(this.points);

    this.fog = scene.fog instanceof THREE.FogExp2 ? scene.fog : null;
    this.baseFogDensity = (this.fog?.density ?? 0) * world.weather.fogScale;
    if (this.fog) this.fog.density = this.baseFogDensity;
    this.gustClock = THREE.MathUtils.lerp(GUST_MIN_WAIT, GUST_MAX_WAIT, this.rng());
    WeatherSystem.instance = this;
  }

  /**
   * Evo-mode scatter-gain override: forward-scatter flakes toward the sun are
   * multiplied by (1 + scatterGain * vScatter). At 1.4 (default) they create a
   * noisy bright band in the sky when facing the sun at reduced evo exposure.
   * Halving it removes the band while keeping subtle lit-snow halos.
   * Hunt look is byte-identical when restored to SCATTER_GAIN (1.4).
   */
  setScatterGain(value: number): void {
    this.mat.uniforms.uScatterGain.value = value;
  }

  setSunDirection(dir: THREE.Vector3): void {
    (this.mat.uniforms.uSunDir.value as THREE.Vector3).copy(dir).normalize();
  }

  /** Blue hour needs smaller/dimmer flakes; daytime snow settings become fake moon blobs. */
  setBlueHour(on: boolean): void {
    this.blueHour = on;
    this.mat.uniforms.uFlakeSize.value = on ? BLUE_HOUR_FLAKE_SIZE : FLAKE_SIZE;
    this.mat.uniforms.uScatterGain.value = on ? BLUE_HOUR_SCATTER_GAIN : SCATTER_GAIN;
  }

  /**
   * Evo-mode fog density scale: multiplies the base fog density so distant snow
   * reads darker and separates from the sky. Updates baseFogDensity so gust pulses
   * (which also scale baseFogDensity) compound correctly rather than overwriting.
   * Hunt look is byte-identical when scale = 1 (the implicit default at construction).
   */
  setFogDensityScale(scale: number): void {
    if (!this.fog) return;
    this.baseFogDensity *= scale;
    this.fog.density = this.baseFogDensity; // apply immediately; gust will maintain it
  }

  update(dt: number, playerPos: THREE.Vector3): void {
    this.time += dt;
    this.fallOff += FALL_SPEED * this.fallSpeedMul * dt;
    const drift = WIND_DRIFT * (1 + GUST_DRIFT_MULT * this.gust * this.gustScale);
    this.driftOff.addScaledVector(GRASS_WIND_DIR, drift * dt);

    // gust envelope: wait -> ramp(2.5s) -> hold(4s) -> decay(4s) -> rearm
    this.gustClock -= dt;
    if (this.gustClock <= 0) {
      const t = -this.gustClock; // seconds into the pulse
      if (t < GUST_RAMP) this.gust = t / GUST_RAMP;
      else if (t < GUST_RAMP + GUST_HOLD) this.gust = 1;
      else if (t < GUST_RAMP + GUST_HOLD + GUST_DECAY) {
        this.gust = 1 - (t - GUST_RAMP - GUST_HOLD) / GUST_DECAY;
      } else {
        this.gust = 0;
        this.gustClock = THREE.MathUtils.lerp(GUST_MIN_WAIT, GUST_MAX_WAIT, this.rng());
      }
    }
    if (this.fog) this.fog.density = this.baseFogDensity * (1 + GUST_FOG_MULT * this.gust * this.gustScale);

    const u = this.mat.uniforms;
    u.uTime.value = this.time;
    u.uFallOff.value = this.fallOff;
    (u.uPlayer.value as THREE.Vector3).copy(playerPos);
    const nightAlpha = this.blueHour ? BLUE_HOUR_ALPHA_MUL : 1;
    u.uAlpha.value = FLAKE_ALPHA * this.snowAlphaMul * nightAlpha * (1 + GUST_SNOW_ALPHA * this.gust * this.gustScale);
    // px-per-metre at 1m for the current viewport (cheap; tracks resizes for free)
    u.uScale.value = window.innerHeight / (2 * Math.tan(THREE.MathUtils.degToRad(FOV_DEG / 2)));
  }
}
