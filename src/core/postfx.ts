import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  GodRaysEffect,
  KernelSize,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import {
  Color,
  HalfFloatType,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  SphereGeometry,
  Vector3,
  type PerspectiveCamera,
  type Scene,
  type WebGLRenderer,
} from 'three';
// @ts-expect-error -- n8ao ships a plain-JS dist with no type declarations
import { N8AOPostPass } from 'n8ao';
import { GradeEffect } from './grade';

// ---- god-rays tunables -------------------------------------------------------
const SUN_DISTANCE = 2800; // m from camera (< camera.far 4000, inside sky dome)
const SUN_RADIUS = 52; // ~2° disc — ~4x the real sun, reads right in-game
const SUN_DISC_COLOR = new Color(1.0, 0.95, 0.85).multiplyScalar(3.6); // HDR warm-white: even clip → white core, no magenta fringe
// Must mirror SkySystem's default sun (elevation 14°, azimuth 205°) — same
// duplication grass-shader.ts already makes. setSunDirection() exists for day-night.
const SUN_ELEV_DEG = 14;
const SUN_AZIMUTH_DEG = 205;
const GODRAYS = {
  density: 0.93, // ray length along the screen-space sun vector
  decay: 0.95, // per-sample falloff; lower = shorter, subtler rays
  weight: 0.26, // overall ray brightness — primary strength knob
  exposure: 0.38, // constant attenuation; raise with weight for drama
  samples: 48, // marching steps; 32 is the cheap fallback
  clampMax: 0.95, // caps saturation so rays never white out the frame
  resolutionScale: 0.5, // internal buffers at half res (the perf saver)
  kernelSize: KernelSize.SMALL,
  blur: true,
};
// --------------------------------------------------------------------------------

/** Minimal structural type for the untyped N8AOPostPass. */
interface AOPass {
  enabled: boolean;
  configuration: {
    aoRadius: number;
    distanceFalloff: number;
    intensity: number;
    gammaCorrection: boolean;
    halfRes: boolean;
  };
}

/**
 * Post chain: RenderPass -> N8AO -> EffectPass(GodRays) -> EffectPass(SMAA, bloom,
 * ACES tonemap, vignette). God rays sit in their own pass so they can be toggled
 * without recompiling the merged cosmetic shader, and they run pre-tonemap like
 * bloom. Renderer tone mapping must stay NoToneMapping; exposure still comes from
 * renderer.toneMappingExposure.
 */
export class PostFX {
  private composer: EffectComposer;
  private ao: AOPass;
  private camera: PerspectiveCamera;
  private sunMesh: Mesh;
  private sunDir = new Vector3();
  private godRaysPass: EffectPass;

  constructor(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera) {
    this.camera = camera;
    this.composer = new EffectComposer(renderer, {
      frameBufferType: HalfFloatType,
      multisampling: 0, // SMAA handles AA; MSAA would double the fill cost
    });

    this.composer.addPass(new RenderPass(scene, camera));

    const ao = new N8AOPostPass(scene, camera, window.innerWidth, window.innerHeight) as AOPass;
    ao.configuration.aoRadius = 2.5; // world-space metres, fits 1.2km outdoor scale
    ao.configuration.distanceFalloff = 1.0;
    ao.configuration.intensity = 2.5;
    ao.configuration.gammaCorrection = false; // composer does the final sRGB encode
    ao.configuration.halfRes = false; // perf lever: flip to true if AO ever bottlenecks
    this.ao = ao;
    this.composer.addPass(ao as never);

    // Sun disc: drawn in the main pass (visible disc + bloom source) and re-rendered
    // by GodRaysEffect for the radial blur. Per the lib: no depth write, transparent.
    this.sunDir.setFromSphericalCoords(
      1,
      Math.PI / 2 - MathUtils.degToRad(SUN_ELEV_DEG),
      MathUtils.degToRad(SUN_AZIMUTH_DEG),
    );
    this.sunMesh = new Mesh(
      new SphereGeometry(SUN_RADIUS, 16, 12),
      new MeshBasicMaterial({ color: SUN_DISC_COLOR, transparent: true, depthWrite: false, fog: false }),
    );
    scene.add(this.sunMesh);
    this.godRaysPass = new EffectPass(camera, new GodRaysEffect(camera, this.sunMesh, GODRAYS));
    this.composer.addPass(this.godRaysPass);

    const smaa = new SMAAEffect({ preset: SMAAPreset.HIGH });
    // Warm-biased, tight bloom: catches sun glint / bright snow without hazing the
    // frame. Threshold sits just under 1 so blown snow highlights bloom too.
    const bloom = new BloomEffect({
      mipmapBlur: true,
      luminanceThreshold: 0.85, // pre-tonemap HDR: sun glints + bright snow exceed this
      luminanceSmoothing: 0.4,
      intensity: 0.55,
      radius: 0.62,
    });
    const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
    // Cinematic grade runs AFTER the tonemap (display-referred color): teal shadows,
    // amber highlights, filmic S-curve, blue-lifted blacks, grain, edge aberration.
    const grade = new GradeEffect();
    const vignette = new VignetteEffect({ offset: 0.3, darkness: 0.5 });
    this.composer.addPass(new EffectPass(camera, smaa, bloom, tone, grade, vignette));
  }

  render(dt: number): void {
    // Sun sits at "infinity": keep it a fixed offset from the camera every frame.
    this.sunMesh.position.copy(this.camera.position).addScaledVector(this.sunDir, SUN_DISTANCE);
    this.composer.render(dt);
  }

  setSize(width: number, height: number): void {
    this.composer.setSize(width, height);
  }

  /** Toggles the N8AO pass (the single most expensive link in the chain). */
  setAOEnabled(enabled: boolean): void {
    this.ao.enabled = enabled;
  }

  /** Toggles the god-rays pass + its sun disc (the 'low' quality off-switch). */
  setGodRaysEnabled(enabled: boolean): void {
    this.godRaysPass.enabled = enabled;
    this.sunMesh.visible = enabled;
  }

  /** Day-night hook: keeps the disc (and rays) glued to a moving sun. */
  setSunDirection(dir: Vector3): void {
    this.sunDir.copy(dir).normalize();
  }
}
