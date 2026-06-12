import * as THREE from 'three';

// Cheap, self-owned ground VFX for the herd: a shared pool of additive snow/dust
// puff sprites that bloom at a foot-plant and fade. The Mammoth raises a footfall
// callback per planted foot; the herd forwards it (a) to this pool for the local
// puff and (b) to the orchestrator's 'footfall' herd event for audio/shake.
//
// Reuses the soft-sprite recipe from core/feel.ts BreathFog, but implemented here
// so the entity layer owns its own VFX (no cross-file coupling).

/** Soft round alpha sprite, one shared canvas texture for every puff. */
function softPuffTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(245,248,252,0.85)');
  grad.addColorStop(0.45, 'rgba(214,224,236,0.4)');
  grad.addColorStop(1, 'rgba(200,212,228,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let sharedTex: THREE.Texture | null = null;

/** Whiter, softer puff for breath vapor (reads as warm exhale, not dust). */
function breathTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.5, 'rgba(244,248,252,0.45)');
  grad.addColorStop(1, 'rgba(238,244,250,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
let breathTex: THREE.Texture | null = null;

interface Puff {
  sprite: THREE.Sprite;
  life: number;
  maxLife: number;
  vy: number;
  grow: number;
}

const PUFF_LIFE = 0.85; // s
const POOL = 28; // enough for a 7-mammoth herd footfall burst

/**
 * Shared footfall puff pool for a whole herd. One sprite material/texture; sprites
 * live in the scene and are recycled. burst() blooms a kicked-up snow puff at a
 * foot; heavy footfalls (charge / matriarch) bloom bigger and brighter.
 */
export class FootfallPuffs {
  private pool: Puff[] = [];
  private live: Puff[] = [];

  constructor(scene: THREE.Object3D) {
    sharedTex ??= softPuffTexture();
    for (let i = 0; i < POOL; i++) {
      const mat = new THREE.SpriteMaterial({
        map: sharedTex, transparent: true, opacity: 0, depthWrite: false,
        blending: THREE.AdditiveBlending, fog: true,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 6;
      scene.add(sprite);
      this.pool.push({ sprite, life: 0, maxLife: PUFF_LIFE, vy: 0, grow: 0 });
    }
  }

  /** Bloom a snow puff at a world foot position. heavy = charge/matriarch stomp. */
  burst(x: number, y: number, z: number, heavy: boolean): void {
    const p = this.pool.pop();
    if (!p) return;
    p.sprite.position.set(x + (Math.random() - 0.5) * 0.3, y + 0.05, z + (Math.random() - 0.5) * 0.3);
    const base = heavy ? 0.85 : 0.5;
    p.sprite.scale.setScalar(base * 0.5);
    p.grow = base * (heavy ? 2.4 : 1.7);
    p.vy = heavy ? 0.9 : 0.55;
    p.life = p.maxLife = PUFF_LIFE * (heavy ? 1.15 : 1);
    (p.sprite.material as THREE.SpriteMaterial).opacity = heavy ? 0.7 : 0.45;
    p.sprite.visible = true;
    this.live.push(p);
  }

  update(dt: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i];
      p.life -= dt;
      const k = p.life / p.maxLife; // 1 -> 0
      if (k <= 0) {
        p.sprite.visible = false;
        this.live.splice(i, 1);
        this.pool.push(p);
        continue;
      }
      p.sprite.position.y += p.vy * dt;
      p.vy *= 1 - dt * 2.2; // settle
      const scale = (1 - k) * p.grow + 0.25;
      p.sprite.scale.setScalar(scale);
      (p.sprite.material as THREE.SpriteMaterial).opacity = k * k * (p.maxLife === PUFF_LIFE ? 0.45 : 0.7);
    }
  }
}

// ---- breath vapor (trunk exhale in cold air) --------------------------------

const BREATH_LIFE = 1.6; // s a vapor puff drifts before fading
const BREATH_POOL = 20;

interface Vapor {
  sprite: THREE.Sprite;
  life: number;
  vel: THREE.Vector3;
}

/**
 * Trunk-tip breath vapor for the herd. A whitish soft puff jets from a mammoth's
 * trunk every few seconds (more often when winded/charging), drifts forward+up,
 * and fades. Shared pool across the herd; normal-blended so it reads as vapor not
 * glow against the bright sky.
 */
export class BreathVapor {
  private pool: Vapor[] = [];
  private live: Vapor[] = [];

  constructor(scene: THREE.Object3D) {
    breathTex ??= breathTexture();
    for (let i = 0; i < BREATH_POOL; i++) {
      const mat = new THREE.SpriteMaterial({
        map: breathTex, transparent: true, opacity: 0, depthWrite: false, depthTest: false,
        blending: THREE.NormalBlending, fog: true,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 12; // draw over the trunk so the exhale reads
      scene.add(sprite);
      this.pool.push({ sprite, life: 0, vel: new THREE.Vector3() });
    }
  }

  /** Jet a breath puff from a world position along a facing dir (unit XZ). Emits a
   *  short burst of 2 staggered puffs so the exhale reads as a visible vapor jet. */
  jet(x: number, y: number, z: number, dirX: number, dirZ: number, strength = 1): void {
    for (let n = 0; n < 2; n++) {
      const p = this.pool.pop();
      if (!p) return;
      const k = 0.3 + n * 0.3; // spawn just FORWARD of the trunk tip (clear of the mesh)
      p.sprite.position.set(x + dirX * k, y + 0.2 + n * 0.08, z + dirZ * k);
      p.vel.set(dirX * (1.1 + n * 0.4) * strength, 0.8 + 0.4 * strength, dirZ * (1.1 + n * 0.4) * strength);
      p.life = BREATH_LIFE;
      p.sprite.scale.setScalar(0.55);
      (p.sprite.material as THREE.SpriteMaterial).opacity = 0.9 * strength;
      p.sprite.visible = true;
      this.live.push(p);
    }
  }

  update(dt: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i];
      p.life -= dt;
      const k = p.life / BREATH_LIFE;
      if (k <= 0) {
        p.sprite.visible = false;
        this.live.splice(i, 1);
        this.pool.push(p);
        continue;
      }
      p.sprite.position.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(1 - dt * 1.1);
      const scale = (1 - k) * 2.2 + 0.5; // expands as it dissipates
      p.sprite.scale.setScalar(scale);
      (p.sprite.material as THREE.SpriteMaterial).opacity = Math.sin(k * Math.PI) * 0.8;
    }
  }
}
