import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

// ---- tunables ---------------------------------------------------------------
const SUN_AZIMUTH_DEG = 205; // fixed heading; full day-night arc comes later
const SUN_ELEV_MIN_DEG = 8; // setTimeOfDay(0) — sun grazing the horizon
const SUN_ELEV_MAX_DEG = 22; // setTimeOfDay(1) — high winter sun
const SUN_ELEV_DEFAULT_DEG = 14; // matches grass-shader.ts + postfx.ts hardcoded sunDir
const SUN_COLOR_HORIZON = new THREE.Color(0xffe6c7); // 8°: warm amber
const SUN_COLOR_HIGH = new THREE.Color(0xfffdf5); // 22°: near-white
// (lerp passes through ~0xfff0db at the 14° default — the pre-IBL tuned 0xfff0dd look)
const SUN_INTENSITY_HORIZON = 2.05;
const SUN_INTENSITY_HIGH = 2.4; // lerp hits the tuned 2.2 at the 14° default
const ENV_INTENSITY = 0.55; // scene.environment (PMREM-from-Sky IBL) strength
const HEMI_WITH_ENV = 0.25; // hemisphere drops to shadow-fill once IBL exists
const HEMI_NO_ENV = 0.7; // pre-IBL tuned value; kept if no renderer is passed
const FOG_COLOR = 0xb4c3d8; // cold blue-grey haze
const FOG_DENSITY = 0.0006; // mountains at 400-600m stay visible through cold haze
// ------------------------------------------------------------------------------

/** Atmospheric sky, sun light with player-following shadow frustum, fog, and
 *  (when a renderer is provided) a PMREM environment map baked from the Sky dome
 *  so every PBR material gets real sky/sun ambient instead of flat hemisphere fill. */
export class SkySystem {
  sun: THREE.DirectionalLight;
  private sky: Sky;
  private sunDir = new THREE.Vector3();
  private hemi: THREE.HemisphereLight;
  private scene: THREE.Scene;
  private renderer?: THREE.WebGLRenderer;
  private envRT: THREE.WebGLRenderTarget | null = null;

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

    this.hemi = new THREE.HemisphereLight(0xb9c9e2, 0x57503f, renderer ? HEMI_WITH_ENV : HEMI_NO_ENV);
    scene.add(this.hemi);
    scene.fog = new THREE.FogExp2(FOG_COLOR, FOG_DENSITY);

    this.applySun(SUN_ELEV_DEFAULT_DEG); // late-afternoon winter sun (low, warm)
    if (renderer) this.buildEnvironment();
  }

  /** Direction from origin toward the sun (unit). Treat as read-only. */
  get sunDirection(): THREE.Vector3 {
    return this.sunDir;
  }

  /** Time-of-day stub: 0 → 8° elevation, 1 → 22°. Azimuth fixed for now.
   *  Rebakes the environment map (~1-2ms) — call on transitions, never per frame.
   *  NOTE: grass-shader.ts and postfx.ts hardcode the 14° sunDir; they need
   *  setSunDirection-style plumbing before this drives a full cycle. */
  setTimeOfDay(t01: number): void {
    const t = THREE.MathUtils.clamp(t01, 0, 1);
    this.applySun(THREE.MathUtils.lerp(SUN_ELEV_MIN_DEG, SUN_ELEV_MAX_DEG, t));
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
    this.sun.color.lerpColors(SUN_COLOR_HORIZON, SUN_COLOR_HIGH, s);
    this.sun.intensity = THREE.MathUtils.lerp(SUN_INTENSITY_HORIZON, SUN_INTENSITY_HIGH, s);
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
    this.sun.position.copy(focus).addScaledVector(this.sunDir, 320);
    this.sun.target.position.copy(focus);
  }
}
