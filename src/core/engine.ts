import * as THREE from 'three';
import { PostFX } from './postfx';

/** Renderer + scene + camera + frame loop with fps stats. */
export class Engine {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  prewarmedTextureCount = 0;
  private clock = new THREE.Clock();
  private postfx: PostFX;
  private quality: 'high' | 'low' = 'high';
  private frames = 0;
  private fpsTimer = 0;
  fps = 0;
  private statsEl = document.getElementById('stats')!;
  private prewarmedTextures = new WeakSet<THREE.Texture>();
  private gpuCompiled = false;
  private autoQualitySamples: number[] = [];
  private autoQualityDone = false;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: false, // SMAA in the post chain handles AA
      stencil: false,
      depth: false, // composer owns depth; default framebuffer never needs it
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // ACES happens in PostFX's ToneMappingEffect; renderer must stay linear.
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.toneMappingExposure = 1.12; // brighter: snow reads luminous, ACES protects highlights
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 4000);
    this.postfx = new PostFX(this.renderer, this.scene, this.camera);

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.postfx.setSize(window.innerWidth, window.innerHeight);
    });
  }

  /** 'low' disables N8AO and halves the pixel ratio; 'high' restores both. */
  setQuality(q: 'high' | 'low'): void {
    if (q === this.quality) return;
    this.quality = q;
    const base = Math.min(window.devicePixelRatio, 2);
    this.renderer.setPixelRatio(q === 'high' ? base : base / 2);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.postfx.setAOEnabled(q === 'high');
    this.postfx.setGodRaysEnabled(q === 'high');
    this.postfx.setSize(window.innerWidth, window.innerHeight);
  }

  /**
   * Evolution-mode post-chain overrides: tighter bloom, softer god-rays, quieter grain.
   * Hunt look is byte-identical when on=false (or when never called).
   * Called from evo-wiring.ts immediately after EVO_EXPOSURE is set on the renderer.
   */
  setEvoMode(on: boolean): void {
    this.postfx.setEvoMode(on);
  }

  setSunDirection(dir: THREE.Vector3): void {
    this.postfx.setSunDirection(dir);
  }

  setBlueHour(on: boolean): void {
    this.postfx.setGodRaysEnabled(on ? false : this.quality === 'high');
    this.postfx.setBlueHour(on);
  }

  /**
   * Upload scene textures and compile shaders before the first visible frame.
   * Three.js otherwise lazily uploads maps on first draw, which shows up as
   * sub-20fps spawn spikes when many CanvasTexture/GLB materials appear at once.
   */
  prewarmGpu(root: THREE.Object3D = this.scene): number {
    let warmed = 0;
    const initTexture = (this.renderer as unknown as { initTexture?: (texture: THREE.Texture) => void }).initTexture;
    const maybeWarm = (value: unknown): void => {
      if (!(value instanceof THREE.Texture) || this.prewarmedTextures.has(value)) return;
      this.prewarmedTextures.add(value);
      try {
        initTexture?.call(this.renderer, value);
        warmed++;
      } catch {
        // A failed eager upload should not block play; the lazy render path remains.
      }
    };

    maybeWarm(this.scene.background);
    maybeWarm(this.scene.environment);
    root.traverse((obj) => {
      const material = (obj as THREE.Object3D & { material?: THREE.Material | THREE.Material[] }).material;
      const mats = Array.isArray(material) ? material : material ? [material] : [];
      for (const mat of mats) {
        for (const value of Object.values(mat as unknown as Record<string, unknown>)) maybeWarm(value);
        const uniforms = (mat as THREE.ShaderMaterial).uniforms;
        if (uniforms) {
          for (const uniform of Object.values(uniforms)) maybeWarm((uniform as THREE.IUniform).value);
        }
      }
    });

    if (warmed > 0 || !this.gpuCompiled) {
      try {
        this.renderer.compile(this.scene, this.camera);
        this.gpuCompiled = true;
      } catch {
        // Same principle as texture upload: prewarm is opportunistic.
      }
    }
    this.prewarmedTextureCount += warmed;
    return warmed;
  }

  /** Starts the render loop. update(dt) runs before each render; dt clamped to 50ms. */
  start(update: (dt: number, time: number) => void): void {
    this.renderer.setAnimationLoop(() => {
      const dt = Math.min(this.clock.getDelta(), 0.05);
      const time = this.clock.elapsedTime;
      update(dt, time);
      if (!this.autoQualityDone && this.quality === 'high' && time > 0.6 && time < 4.0) {
        this.autoQualitySamples.push(1 / Math.max(dt, 1 / 240));
        if (this.autoQualitySamples.length >= 24) {
          const sorted = [...this.autoQualitySamples].sort((a, b) => a - b);
          const p5 = sorted[Math.floor(sorted.length * 0.05)] ?? sorted[0];
          if (p5 < 55) this.setQuality('low');
          this.autoQualityDone = true;
        }
      }
      this.postfx.render(dt);

      this.frames++;
      this.fpsTimer += dt;
      if (this.fpsTimer >= 0.5) {
        this.fps = Math.round(this.frames / this.fpsTimer);
        this.frames = 0;
        this.fpsTimer = 0;
        this.statsEl.textContent = `${this.fps} fps`;
      }
    });
  }
}
