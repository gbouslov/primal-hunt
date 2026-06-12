import * as THREE from 'three';

/**
 * Soft contact-shadow decal under an avatar's feet — a PURE COSMETIC, LOCAL
 * grounding cue. A hominin whose feet sit on the terrain with no ambient-occlusion
 * blob under them reads as "floating"; the directional shadow map is too soft/absent
 * up close to fill the gap. ContactShadow drops a small dark radial-gradient quad on
 * the ground beneath the feet — the cheap, high-impact AAA grounding cue.
 *
 * MULTIPLAYER / SIM INVARIANT: touches NO sim/net/collision. It only adds a ground
 * decal mesh and moves it each frame from a feet-world-pos + terrain ground-height
 * the caller already has. Each client renders its own — disabling it leaves gameplay
 * byte-identical. Safe for the local TP body, remote players, and bots alike.
 *
 * Cost: ONE shared gradient texture + ONE shared material across all instances; each
 * instance is a single textured quad (2 tris). ~12 avatars = ~12 draw calls, 55+ fps.
 */

// ---- tunables ---------------------------------------------------------------
const WIDTH = 0.62;          // m — footprint width of a standing person
const LENGTH = 0.82;         // m — slightly elongated front-to-back (foot stance)
const GROUND_LIFT = 0.012;   // m above ground — polygonOffset does the real z-fight work
const BASE_OPACITY = 0.46;   // alpha of the darkest (centre) pixel when fully grounded
const FADE_START = 0.18;     // m above ground the shadow begins to fade (jump/airborne)
const FADE_END = 1.6;        // m above ground the shadow has fully faded out

// ---- shared resources -------------------------------------------------------
// ONE gradient texture is shared across every instance (the costly GPU upload).
// Each instance owns a cheap MeshBasicMaterial CLONE so its opacity can be animated
// independently (fade on jump) — the clone keeps the shared texture by reference, so
// there is still only one texture on the GPU regardless of avatar count.
let sharedTex: THREE.Texture | null = null;
let refCount = 0;

/** Procedural radial-gradient alpha sprite: dark opaque centre → transparent edge. */
function makeGradientTexture(): THREE.Texture {
  const size = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d')!;
  const c = size / 2;
  // Bias the gradient so the core stays dark, then a soft falloff — reads like AO
  // pooling tight under the body, not a hard disc.
  const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0.0, 'rgba(0,0,0,1)');
  grad.addColorStop(0.35, 'rgba(0,0,0,0.82)');
  grad.addColorStop(0.65, 'rgba(0,0,0,0.34)');
  grad.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Build a fresh decal material that references the (lazily-created) shared texture. */
function acquireMaterial(): THREE.MeshBasicMaterial {
  if (!sharedTex) sharedTex = makeGradientTexture();
  refCount++;
  return new THREE.MeshBasicMaterial({
    map: sharedTex,
    color: 0x000000,        // the texture's white core multiplies to black, edge → no-op
    transparent: true,
    opacity: BASE_OPACITY,
    depthWrite: false,      // a decal: never occludes, never writes depth
    depthTest: true,        // still hidden behind terrain it sits on (correct)
    polygonOffset: true,    // push toward camera in depth to beat terrain z-fight
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    toneMapped: false,      // pure darkening, unaffected by ACES exposure
  });
}

/** Drop one instance's ref; dispose the shared texture when the last one is gone. */
function releaseSharedTexture(): void {
  refCount--;
  if (refCount <= 0) {
    sharedTex?.dispose();
    sharedTex = null;
    refCount = 0;
  }
}

/**
 * One contact-shadow decal. Construct per avatar (local TP body, each remote, each
 * bot); call place() every frame with the feet world XZ, the terrain ground Y under
 * those feet, and (optionally) an opacity scale. The shadow follows the feet and
 * fades as the avatar lifts off the ground.
 */
export class ContactShadow {
  /** The decal mesh. Added to the scene on construction; remove via dispose(). */
  readonly mesh: THREE.Mesh;
  private scene: THREE.Scene;

  /**
   * @param scene world scene the decal is added to.
   * @param width footprint width (m). @param length footprint length (m).
   */
  constructor(scene: THREE.Scene, width = WIDTH, length = LENGTH) {
    this.scene = scene;
    const geo = new THREE.PlaneGeometry(width, length);
    geo.rotateX(-Math.PI / 2); // lie flat on the ground (XZ plane)
    // Cheap per-instance material (so opacity animates independently) over the one
    // shared texture — the texture is the only costly GPU resource.
    this.mesh = new THREE.Mesh(geo, acquireMaterial());
    this.mesh.renderOrder = 1; // draw after opaque terrain so the blend reads
    this.mesh.frustumCulled = true;
    scene.add(this.mesh);
  }

  /**
   * Position the shadow under the feet for this frame.
   * @param x feet world X. @param groundY terrain ground height at (x,z).
   * @param z feet world Z. @param feetY OPTIONAL actual feet world Y — when given,
   *   the shadow fades as the feet lift above the ground (jumping). Omit (or pass
   *   groundY) for an always-grounded avatar.
   * @param opacity OPTIONAL extra multiplier (0..1), e.g. distance fade. Default 1.
   */
  place(x: number, groundY: number, z: number, feetY?: number, opacity = 1): void {
    this.mesh.position.set(x, groundY + GROUND_LIFT, z);
    let fade = 1;
    if (feetY !== undefined) {
      const lift = Math.max(0, feetY - groundY);
      fade = 1 - THREE.MathUtils.clamp((lift - FADE_START) / (FADE_END - FADE_START), 0, 1);
    }
    const a = BASE_OPACITY * fade * THREE.MathUtils.clamp(opacity, 0, 1);
    const mat = this.mesh.material as THREE.MeshBasicMaterial;
    mat.opacity = a;
    this.mesh.visible = a > 0.003;
  }

  /** Show/hide without moving (e.g. avatar culled or despawned this frame). */
  setVisible(v: boolean): void {
    this.mesh.visible = v;
  }

  /** Remove the decal from the scene and release pooled GPU resources. */
  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    releaseSharedTexture();
  }
}
