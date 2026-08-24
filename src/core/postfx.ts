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
  weight: 0.45, // overall ray brightness — primary strength knob
  exposure: 0.55, // constant attenuation; raise with weight for drama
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
// ---- evo-mode bloom overrides (hunt defaults restored when evo=false) -----------
// Hunt-tuned bloom is wide (radius 0.62) and catches most highlights (threshold 0.85).
// In evo's bright-snow arena at 0.68 exposure this still blooms too aggressively.
// Evo-mode tightens both so snow reads as textured, not a white sheet.
// ACCEPTANCE: setEvoMode(false) restores byte-identical hunt values.
const BLOOM_HUNT  = { luminanceThreshold: 0.85, radius: 0.62, intensity: 0.55 };
const BLOOM_EVO   = { luminanceThreshold: 0.92, radius: 0.40, intensity: 0.38 };
const BLOOM_NIGHT = { luminanceThreshold: 0.94, radius: 0.34, intensity: 0.28 };
// God-rays in evo: the sun-disc scatter contributes to the foreground blow-out.
// Reduce the ray weight so the halo is visible but doesn't overwhelm the snow.
const GODRAYS_WEIGHT_HUNT = GODRAYS.weight; // 0.45 — captured at module init
const GODRAYS_WEIGHT_EVO  = 0.12;
// Grade grain in evo: the darker sky makes film grain more visible (noise band).
// Scale the grain uniform down for evo; restore for hunt.
const GRAIN_HUNT = 0.018; // must match grade.ts GRAIN constant
const GRAIN_EVO  = 0.012; // barely perceptible but sky reads clean
const GRAIN_NIGHT = 0.006; // night sky must read clean, not noisy/crushed
const AO_HUNT = { radius: 2.5, distanceFalloff: 1.0, intensity: 2.5 };
const AO_NIGHT = { radius: 1.6, distanceFalloff: 1.35, intensity: 0.82 };
const VIGNETTE_HUNT = { offset: 0.3, darkness: 0.5 };
const VIGNETTE_NIGHT = { offset: 0.48, darkness: 0.18 };
// --------------------------------------------------------------------------------

export class PostFX {
  private composer: EffectComposer;
  private ao: AOPass;
  private camera: PerspectiveCamera;
  private sunMesh: Mesh;
  private sunDir = new Vector3();
  private godRaysPass: EffectPass;
  private godRaysEffect: GodRaysEffect;
  private bloom: BloomEffect;
  private grade: GradeEffect;
  private vignette: VignetteEffect;

  constructor(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera) {
    this.camera = camera;
    this.composer = new EffectComposer(renderer, {
      frameBufferType: HalfFloatType,
      multisampling: 0, // SMAA handles AA; MSAA would double the fill cost
    });

    this.composer.addPass(new RenderPass(scene, camera));

    const ao = new N8AOPostPass(scene, camera, window.innerWidth, window.innerHeight) as AOPass;
    ao.configuration.aoRadius = AO_HUNT.radius; // world-space metres, fits 1.2km outdoor scale
    ao.configuration.distanceFalloff = AO_HUNT.distanceFalloff;
    ao.configuration.intensity = AO_HUNT.intensity;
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
    this.godRaysEffect = new GodRaysEffect(camera, this.sunMesh, GODRAYS);
    this.godRaysPass = new EffectPass(camera, this.godRaysEffect);
    this.composer.addPass(this.godRaysPass);

    const smaa = new SMAAEffect({ preset: SMAAPreset.HIGH });
    // Warm-biased, tight bloom: catches sun glint / bright snow without hazing the
    // frame. Threshold sits just under 1 so blown snow highlights bloom too.
    this.bloom = new BloomEffect({
      mipmapBlur: true,
      luminanceThreshold: BLOOM_HUNT.luminanceThreshold,
      luminanceSmoothing: 0.4,
      intensity: BLOOM_HUNT.intensity,
      radius: BLOOM_HUNT.radius,
    });
    const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
    // Cinematic grade runs AFTER the tonemap (display-referred color): teal shadows,
    // amber highlights, filmic S-curve, blue-lifted blacks, grain, edge aberration.
    this.grade = new GradeEffect();
    this.vignette = new VignetteEffect(VIGNETTE_HUNT);
    this.composer.addPass(new EffectPass(camera, smaa, this.bloom, tone, this.grade, this.vignette));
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

  /** Night readability profile: lighter AO, smaller bloom halos, less vignette/noise. */
  setBlueHour(on: boolean): void {
    const ao = on ? AO_NIGHT : AO_HUNT;
    this.ao.configuration.aoRadius = ao.radius;
    this.ao.configuration.distanceFalloff = ao.distanceFalloff;
    this.ao.configuration.intensity = ao.intensity;
    const bloom = on ? BLOOM_NIGHT : BLOOM_HUNT;
    this.bloom.luminanceMaterial.threshold = bloom.luminanceThreshold;
    this.bloom.mipmapBlurPass.radius = bloom.radius;
    this.bloom.intensity = bloom.intensity;
    const vignette = on ? VIGNETTE_NIGHT : VIGNETTE_HUNT;
    this.vignette.offset = vignette.offset;
    this.vignette.darkness = vignette.darkness;
    this.grade.setGrain(on ? GRAIN_NIGHT : GRAIN_HUNT);
  }

  /** Day-night hook: keeps the disc (and rays) glued to a moving sun. */
  setSunDirection(dir: Vector3): void {
    this.sunDir.copy(dir).normalize();
  }

  /**
   * Evo-mode post-chain tweaks (all evo-scoped; hunt values restored when on=false).
   *
   * on=true  → tighter bloom (threshold 0.85→0.92, radius 0.62→0.40, intensity down)
   *            + softer god-rays (weight 0.26→0.12)
   *            + lower film grain (0.018→0.012) so the darker evo sky doesn't show a noise band.
   *
   * on=false → restores all hunt-tuned values exactly (byte-identical hunt look).
   *
   * Called from evo-wiring.ts immediately after engine.renderer.toneMappingExposure = EVO_EXPOSURE.
   * The location.reload() at round-end naturally reconstructs PostFX, so no deferred restore is needed.
   */
  setEvoMode(on: boolean): void {
    const b = on ? BLOOM_EVO : BLOOM_HUNT;
    this.bloom.luminanceMaterial.threshold = b.luminanceThreshold;
    this.bloom.mipmapBlurPass.radius = b.radius;
    this.bloom.intensity = b.intensity;
    // GodRaysEffect: weight lives on godRaysMaterial (the radial-blur ShaderMaterial),
    // not in the Effect's uniforms Map. The Effect.uniforms Map only carries the
    // screen-space composite inputs (map, opacity).
    this.godRaysEffect.godRaysMaterial.weight = on ? GODRAYS_WEIGHT_EVO : GODRAYS_WEIGHT_HUNT;
    // Grade grain: exposed via GradeEffect.setGrain().
    this.grade.setGrain(on ? GRAIN_EVO : GRAIN_HUNT);
  }
}
