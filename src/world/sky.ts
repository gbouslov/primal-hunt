import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

// ---- tunables ---------------------------------------------------------------
const SUN_AZIMUTH_DEG = 205; // fixed heading; full day-night arc comes later
const SUN_ELEV_MIN_DEG = 8; // setTimeOfDay(0) — sun grazing the horizon
const SUN_ELEV_MAX_DEG = 22; // setTimeOfDay(1) — high winter sun
const SUN_ELEV_DEFAULT_DEG = 12; // low golden-hour sun → long shadows + amber key
const BLUE_HOUR_ELEV_DEG = -3.5; // true dusk: sun below horizon so aurora/stars read
const BLUE_HOUR_LIGHT_ELEV_DEG = 34; // playable moon key: sky sun stays below horizon
const BLUE_HOUR_LIGHT_AZ_DEG = 25; // cool moon/dawn key, offset from the camp sightline
const SUN_COLOR_HORIZON = new THREE.Color(0xffcf94); // 8°: deep warm amber (#ffd9a0 family)
const SUN_COLOR_HIGH = new THREE.Color(0xfff3df); // 22°: warm near-white
const BLUE_HOUR_SUN = new THREE.Color(0xb7d0f6);
// (lerp passes through the #ffd9a0 amber family at the 12° default — the canon key)
const SUN_INTENSITY_HORIZON = 2.55;
const SUN_INTENSITY_HIGH = 2.7; // brighter key so snow is luminous under ACES+1.08 exposure
const ENV_INTENSITY = 0.5; // scene.environment (PMREM-from-Sky IBL) strength
const HEMI_WITH_ENV = 0.28; // cool shadow-fill: keeps shadow-side snow alive, not muddy
const HEMI_NO_ENV = 0.7; // pre-IBL tuned value; kept if no renderer is passed
const HEMI_SKY = 0xacc4e6; // cool steel-blue skylight (shadow fill is blue, per canon)
const HEMI_GROUND = 0x4a4636; // warm muted ground bounce
const FOG_COLOR = 0x8fa6c4; // steel-blue haze — far band flattens to this silhouette tone
const FOG_DENSITY = 0.00072; // far mountains read as a distinct blue-grey depth band
const BLUE_HOUR_FOG = new THREE.Color(0x516985);
const BLUE_HOUR_FOG_DENSITY = 0.00046;
// rim light: a low DirectionalLight from BEHIND-LEFT of the sun, cool-tinted, so
// living things + ridgelines catch a back/edge highlight that pops them off the bg.
const RIM_COLOR = new THREE.Color(0xbcd2f2); // cool steel-blue rim (complements amber key)
const RIM_INTENSITY = 0.9;
// ------------------------------------------------------------------------------

/** Atmospheric sky, sun light with player-following shadow frustum, fog, and
 *  (when a renderer is provided) a PMREM environment map baked from the Sky dome
 *  so every PBR material gets real sky/sun ambient instead of flat hemisphere fill. */
export class SkySystem {
  sun: THREE.DirectionalLight;
  private sky: Sky;
  private sunDir = new THREE.Vector3();
  private lightDir = new THREE.Vector3();
  private rim: THREE.DirectionalLight;
  private rimDir = new THREE.Vector3();
  private hemi: THREE.HemisphereLight;
  private scene: THREE.Scene;
  private renderer?: THREE.WebGLRenderer;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private aurora: Aurora | null = null;
  private blueHour = false;

  constructor(scene: THREE.Scene, renderer?: THREE.WebGLRenderer) {
    this.scene = scene;
    this.renderer = renderer;

    this.sky = new Sky();
    this.sky.scale.setScalar(3800);
    scene.add(this.sky);

    const u = this.sky.material.uniforms;
    u.turbidity.value = 4.0; // crisper cold-steppe blue (was 5.5 — warm hazy)
    u.rayleigh.value = 2.1;
    u.mieCoefficient.value = 0.004;
    u.mieDirectionalG.value = 0.85;

    this.sun = new THREE.DirectionalLight(0xffffff, 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 700;
    const ext = 130;
    this.sun.shadow.camera.left = -ext;
    this.sun.shadow.camera.right = ext;
    this.sun.shadow.camera.top = ext;
    this.sun.shadow.camera.bottom = -ext;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    scene.add(this.sun, this.sun.target);

    // Rim/back light — no shadows (cheap), drives a sun-side edge highlight on
    // standard materials via their normal·light term. Aimed opposite the key.
    this.rim = new THREE.DirectionalLight(RIM_COLOR, RIM_INTENSITY);
    this.rim.castShadow = false;
    scene.add(this.rim, this.rim.target);

    this.hemi = new THREE.HemisphereLight(HEMI_SKY, HEMI_GROUND, renderer ? HEMI_WITH_ENV : HEMI_NO_ENV);
    scene.add(this.hemi);
    scene.fog = new THREE.FogExp2(FOG_COLOR, FOG_DENSITY);

    this.applySun(SUN_ELEV_DEFAULT_DEG); // late-afternoon winter sun (low, warm)
    if (renderer) this.buildEnvironment();
  }

  /** Direction from origin toward the active scene key light (unit). Treat as read-only. */
  get sunDirection(): THREE.Vector3 {
    return this.lightDir;
  }

  /** Direction used only by the Sky dome. In blue hour this stays below horizon. */
  get skySunDirection(): THREE.Vector3 {
    return this.sunDir;
  }

  /** Time-of-day stub: 0 → 8° elevation, 1 → 22°. Azimuth fixed for now.
   *  Rebakes the environment map (~1-2ms) — call on transitions, never per frame.
   *  NOTE: grass-shader.ts and postfx.ts hardcode the 14° sunDir; they need
   *  setSunDirection-style plumbing before this drives a full cycle. */
  setTimeOfDay(t01: number): void {
    const t = THREE.MathUtils.clamp(t01, 0, 1);
    this.blueHour = false;
    this.applySun(THREE.MathUtils.lerp(SUN_ELEV_MIN_DEG, SUN_ELEV_MAX_DEG, t));
    this.applyAtmosphereMood();
    if (this.renderer) this.buildEnvironment();
  }

  /** Timed hunt spectacle: true dusk for aurora/stars, then restore golden hour. */
  setBlueHour(on: boolean): void {
    if (this.blueHour === on) return;
    this.blueHour = on;
    this.applySun(on ? BLUE_HOUR_ELEV_DEG : SUN_ELEV_DEFAULT_DEG);
    this.applyAtmosphereMood();
    if (this.renderer) this.buildEnvironment();
  }

  /** Sun elevation drives direction, plus a warm→white glare shift near the horizon. */
  private applySun(elevDeg: number): void {
    const s = THREE.MathUtils.clamp(
      (elevDeg - SUN_ELEV_MIN_DEG) / (SUN_ELEV_MAX_DEG - SUN_ELEV_MIN_DEG), 0, 1);
    this.sunDir.setFromSphericalCoords(
      1,
      Math.PI / 2 - THREE.MathUtils.degToRad(elevDeg),
      THREE.MathUtils.degToRad(SUN_AZIMUTH_DEG),
    );
    this.sky.material.uniforms.sunPosition.value.copy(this.sunDir);
    this.lightDir.copy(this.sunDir);
    this.sun.color.lerpColors(SUN_COLOR_HORIZON, SUN_COLOR_HIGH, s);
    this.sun.intensity = THREE.MathUtils.lerp(SUN_INTENSITY_HORIZON, SUN_INTENSITY_HIGH, s);

    // Rim comes from behind-left of the sun (azimuth +150°) and slightly higher,
    // so subjects facing the camera catch a cool back-edge highlight.
    this.rimDir.setFromSphericalCoords(
      1,
      Math.PI / 2 - THREE.MathUtils.degToRad(elevDeg + 6),
      THREE.MathUtils.degToRad(SUN_AZIMUTH_DEG + 150),
    );
  }

  private applyAtmosphereMood(): void {
    const u = this.sky.material.uniforms;
    if (this.blueHour) {
      u.turbidity.value = 2.1;
      u.rayleigh.value = 3.6;
      u.mieCoefficient.value = 0.0015;
      this.lightDir.setFromSphericalCoords(
        1,
        Math.PI / 2 - THREE.MathUtils.degToRad(BLUE_HOUR_LIGHT_ELEV_DEG),
        THREE.MathUtils.degToRad(BLUE_HOUR_LIGHT_AZ_DEG),
      );
      this.sun.color.copy(BLUE_HOUR_SUN);
      this.sun.intensity = 1.7;
      this.rim.color.set(0xc1d6fb);
      this.rim.intensity = 0.9;
      this.hemi.color.set(0xb6cbed);
      this.hemi.groundColor.set(0x68717c);
      this.hemi.intensity = this.renderer ? 1.22 : 1.34;
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.color.copy(BLUE_HOUR_FOG);
        this.scene.fog.density = BLUE_HOUR_FOG_DENSITY;
      }
      return;
    }

    u.turbidity.value = 4.0;
    u.rayleigh.value = 2.1;
    u.mieCoefficient.value = 0.004;
    this.rim.color.copy(RIM_COLOR);
    this.rim.intensity = RIM_INTENSITY;
    this.hemi.color.set(HEMI_SKY);
    this.hemi.groundColor.set(HEMI_GROUND);
    this.hemi.intensity = this.renderer ? HEMI_WITH_ENV : HEMI_NO_ENV;
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.set(FOG_COLOR);
      this.scene.fog.density = FOG_DENSITY;
    }
  }

  /** PMREM-bake the Sky dome into scene.environment. The dome is reparented into a
   *  holder scene for the bake (Sky's shader pins depth to the far plane, so the cube
   *  camera's tiny far value is irrelevant), then handed straight back. */
  private buildEnvironment(): void {
    const pmrem = new THREE.PMREMGenerator(this.renderer!);
    const holder = new THREE.Scene();
    holder.add(this.sky);
    this.envRT?.dispose();
    this.envRT = pmrem.fromScene(holder);
    this.scene.add(this.sky);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = ENV_INTENSITY;
    pmrem.dispose();
  }

  /** Keep the shadow box centered on the player so shadows stay sharp anywhere. */
  update(focus: THREE.Vector3): void {
    this.sun.position.copy(focus).addScaledVector(this.lightDir, 320);
    this.sun.target.position.copy(focus);
    this.rim.position.copy(focus).addScaledVector(this.rimDir, 300);
    this.rim.target.position.copy(focus);
    this.aurora?.follow(focus);
  }

  /**
   * Light up a rare aurora curtain over the horizon opposite the sun. The
   * always-day sun would drown a full-sky aurora, so it's a RARE EVENT: pass a
   * round seed and it self-decides (~AURORA_CHANCE of rounds), or force=true to
   * show it unconditionally (debug / scripted moment). Quality 'low' skips it.
   * Additive-blended + low intensity so it brightens the dim horizon band without
   * fighting the snow exposure. Idempotent; call once after the renderer is set.
   */
  enableAurora(roundSeed = Math.random() * 1e9, opts: { force?: boolean; quality?: 'high' | 'low' } = {}): boolean {
    if (this.aurora || opts.quality === 'low') return false;
    const roll = mulberry32Once(roundSeed);
    if (!opts.force && roll > AURORA_CHANCE) return false;
    // Place the band opposite the sun azimuth so it reads against the cool sky, not the glare.
    this.aurora = new Aurora(SUN_AZIMUTH_DEG + 180);
    this.scene.add(this.aurora.group);
    return true;
  }

  /** Advance the curtain shimmer. Cheap no-op until enableAurora() succeeds. */
  updateAurora(time: number): void {
    this.aurora?.update(time);
  }

  get auroraActive(): boolean { return !!this.aurora; }
}

// ---- aurora -----------------------------------------------------------------

const AURORA_CHANCE = 0.05; // ~5% of rounds get the night-lights moment
const AURORA_RADIUS = 1500; // band sits just inside the sky dome (scale 3800)
const AURORA_BASE_Y = 360; // bottom of the curtains, well above the horizon line
const AURORA_HEIGHT = 520; // vertical extent of the streaming curtains

/** One-shot hash → [0,1) for the rare-event roll (no stateful RNG needed). */
function mulberry32Once(seed: number): number {
  let a = (seed | 0) >>> 0;
  a += 0x6d2b79f5;
  let t = a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/**
 * Flowing vertical aurora curtains on a curved band. A single additive-blended
 * arc mesh whose fragment shader layers scrolling fbm-ish noise into vertical
 * streaks, teal-green core with a magenta lower edge. No lights, no shadow cost —
 * pure emissive geometry that the bloom pass picks up softly.
 */
class Aurora {
  readonly group = new THREE.Group();
  private mat: THREE.ShaderMaterial;

  constructor(azimuthDeg: number) {
    // A ~120°-wide cylindrical band section, facing inward.
    const geo = new THREE.CylinderGeometry(
      AURORA_RADIUS, AURORA_RADIUS, AURORA_HEIGHT, 64, 24, true,
      0, Math.PI * 1.15,
    );
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      toneMapped: false,
      uniforms: {
        uTime: { value: 0 },
        uTeal: { value: new THREE.Color(0x3affc4) },
        uMagenta: { value: new THREE.Color(0xc850ff) },
        uIntensity: { value: 0.58 }, // low — reads at the horizon, never blows out snow
      },
      vertexShader: /* glsl */`
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */`
        precision highp float;
        varying vec2 vUv;
        uniform float uTime;
        uniform vec3 uTeal;
        uniform vec3 uMagenta;
        uniform float uIntensity;
        // cheap value-noise + fbm for the flowing curtain folds
        float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3,289.1)))*43758.5); }
        float noise(vec2 p){
          vec2 i=floor(p), f=fract(p);
          float a=hash(i), b=hash(i+vec2(1,0)), c=hash(i+vec2(0,1)), d=hash(i+vec2(1,1));
          vec2 u=f*f*(3.0-2.0*f);
          return mix(mix(a,b,u.x), mix(c,d,u.x), u.y);
        }
        float fbm(vec2 p){
          float v=0.0, a=0.5;
          for(int i=0;i<4;i++){ v+=a*noise(p); p*=2.0; a*=0.5; }
          return v;
        }
        void main(){
          float t = uTime * 0.04;
          // vertical streaks that drift sideways + slowly morph (the curtain ripple)
          float streak = fbm(vec2(vUv.x*9.0 + t, vUv.y*1.6 - t*0.5));
          float curtain = smoothstep(0.35, 0.85, streak);
          // brightest mid-height, fading top + bottom into the sky
          float vfade = smoothstep(0.0,0.25,vUv.y) * (1.0 - smoothstep(0.6,1.0,vUv.y));
          float a = curtain * vfade * uIntensity;
          // magenta hangs along the lower fringe, teal climbs the rays
          vec3 col = mix(uMagenta, uTeal, smoothstep(0.15, 0.55, vUv.y));
          gl_FragColor = vec4(col * a, a);
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, this.mat);
    mesh.rotation.y = THREE.MathUtils.degToRad(azimuthDeg);
    mesh.position.y = AURORA_BASE_Y + AURORA_HEIGHT / 2;
    mesh.frustumCulled = false;
    this.group.add(mesh);
  }

  /** Keep the band centered on the player (it's effectively at infinity). */
  follow(focus: THREE.Vector3): void {
    this.group.position.set(focus.x, 0, focus.z);
  }

  update(time: number): void {
    this.mat.uniforms.uTime.value = time;
  }
}
