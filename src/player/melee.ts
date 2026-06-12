import * as THREE from 'three';
import type { MeleeDef, WeaponKind } from './weapon-meshes';

// Melee strike controller: drives club swings, spear jabs and bare-hand strikes.
// The actual target test is injected (same philosophy as setIntersect) — see
// MeleeIntersectFn. INTEGRATION-weapons.md §evolution documents the contract +
// a recommended 3-ray-fan implementation for the PvP/bot hit-test owner.

export interface MeleeHit {
  targetId: string;
  point: THREE.Vector3; // world-space contact point
}

/**
 * Arc hit-test vs players/bots/animals.
 * @param origin  eye position (world)
 * @param dir     view direction, normalized (world)
 * @param range   strike reach in metres from origin
 * @param arcRad  FULL horizontal arc centred on dir, radians (club = 70° ≈ 1.22)
 * Implementor note: a 3-ray fan (dir, ±arcRad/2 yaw) of `range`-length segments
 * against the existing hit spheres is cheap and feels right; return the nearest.
 */
export type MeleeIntersectFn = (
  origin: THREE.Vector3, dir: THREE.Vector3, range: number, arcRad: number,
) => MeleeHit | null;

/** Strike connects at this fraction of swingS — wind-up, CRACK, follow-through. */
const STRIKE_FRAC = 0.45;
/** Recovery window in which a queued click auto-fires the next swing (buffering). */
const BUFFER_S = 0.35;
/** Lunge assist: target must be within this reach + cone to snap velocity toward it. */
const LUNGE_RANGE = 3; // m
const LUNGE_CONE = (35 * Math.PI) / 180; // ±35° of view

const _dir = new THREE.Vector3();
const _origin = new THREE.Vector3();

/** Lunge request emitted at swing start when a target is in the assist window. */
export interface LungeReq { dir: THREE.Vector3; }

export class MeleeController {
  private t = 0;
  private def: MeleeDef | null = null;
  private weapon: WeaponKind = 'club';
  private struck = false;
  private buffered = false; // a click landed during recovery — queue one more swing

  get active(): boolean { return this.def !== null; }
  /** Rig pose family while swinging ('swing' | 'jab'), null when idle. */
  get pose(): 'swing' | 'jab' | null { return this.def?.pose ?? null; }
  /** 0..1 progress through the active strike (audio/FX curve input). */
  get phase(): number { return this.def ? Math.min(this.t / this.def.swingS, 1) : 0; }
  /** True once the swing has passed STRIKE_FRAC (the recovery tail). */
  get recovering(): boolean { return this.struck; }
  /** Caller drains this each frame; non-null = re-fire the same weapon's swing. */
  takeBuffered(): boolean { const b = this.buffered; this.buffered = false; return b; }

  start(weapon: WeaponKind, def: MeleeDef): boolean {
    if (this.def) {
      // Mid-swing click in the recovery tail → buffer the next swing (de-clunk).
      if (this.struck && this.t >= this.def.swingS - BUFFER_S) this.buffered = true;
      return false;
    }
    this.weapon = weapon;
    this.def = def;
    this.t = 0;
    this.struck = false;
    return true;
  }

  cancel(): void { this.def = null; this.buffered = false; }

  /**
   * Advances the swing; calls onStrike exactly once at the strike frame. At swing
   * start (before the first frame advances meaningfully) emits a lunge request via
   * onLunge if a target sits within the assist window.
   */
  update(
    dt: number,
    camera: THREE.Camera,
    intersect: MeleeIntersectFn | null,
    onStrike: (weapon: WeaponKind, hit: MeleeHit | null) => void,
    onLunge?: (req: LungeReq) => void,
  ): void {
    if (!this.def) return;
    const fresh = this.t === 0;
    this.t += dt;
    if (fresh && onLunge && intersect) {
      camera.getWorldDirection(_dir);
      camera.getWorldPosition(_origin);
      // Assist test reuses the arc intersect at a wider reach/cone.
      if (intersect(_origin, _dir, LUNGE_RANGE, LUNGE_CONE * 2)) onLunge({ dir: _dir.clone() });
    }
    if (!this.struck && this.t >= this.def.swingS * STRIKE_FRAC) {
      this.struck = true;
      camera.getWorldDirection(_dir);
      camera.getWorldPosition(_origin);
      onStrike(this.weapon, intersect?.(_origin, _dir, this.def.range, this.def.arcRad) ?? null);
    }
    if (this.t >= this.def.swingS) this.def = null;
  }
}
