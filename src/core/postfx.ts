import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import { HalfFloatType, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three';
// @ts-expect-error -- n8ao ships a plain-JS dist with no type declarations
import { N8AOPostPass } from 'n8ao';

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
 * Post chain: RenderPass -> N8AO -> EffectPass(SMAA, bloom, ACES tonemap, vignette).
 * Renderer tone mapping must be NoToneMapping; ACES runs in the final pass on the
 * HDR (HalfFloat) buffer. Exposure still comes from renderer.toneMappingExposure.
 */
export class PostFX {
  private composer: EffectComposer;
  private ao: AOPass;

  constructor(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera) {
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

    const smaa = new SMAAEffect({ preset: SMAAPreset.HIGH });
    const bloom = new BloomEffect({
      mipmapBlur: true,
      luminanceThreshold: 1.0, // pre-tonemap HDR: only sun glints/sky highlights exceed 1
      luminanceSmoothing: 0.3,
      intensity: 0.4,
      radius: 0.7,
    });
    const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
    const vignette = new VignetteEffect({ offset: 0.35, darkness: 0.45 });
    this.composer.addPass(new EffectPass(camera, smaa, bloom, tone, vignette));
  }

  render(dt: number): void {
    this.composer.render(dt);
  }

  setSize(width: number, height: number): void {
    this.composer.setSize(width, height);
  }

  /** Toggles the N8AO pass (the single most expensive link in the chain). */
  setAOEnabled(enabled: boolean): void {
    this.ao.enabled = enabled;
  }
}
