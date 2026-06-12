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

const _dir = new THREE.Vector3();
const _origin = new THREE.Vector3();

export class MeleeController {
  private t = 0;
  private def: MeleeDef | null = null;
  private weapon: WeaponKind = 'club';
  private struck = false;

  get active(): boolean { return this.def !== null; }
  /** Rig pose family while swinging ('swing' | 'jab'), null when idle. */
  get pose(): 'swing' | 'jab' | null { return this.def?.pose ?? null; }
  /** 0..1 progress through the active strike (audio/FX curve input). */
  get phase(): number { return this.def ? Math.min(this.t / this.def.swingS, 1) : 0; }

  start(weapon: WeaponKind, def: MeleeDef): boolean {
    if (this.def) return false;
    this.weapon = weapon;
    this.def = def;
    this.t = 0;
    this.struck = false;
    return true;
  }

  cancel(): void { this.def = null; }

  /** Advances the swing; calls onStrike exactly once at the strike frame. */
  update(
    dt: number,
    camera: THREE.Camera,
    intersect: MeleeIntersectFn | null,
    onStrike: (weapon: WeaponKind, hit: MeleeHit | null) => void,
  ): void {
    if (!this.def) return;
    this.t += dt;
    if (!this.struck && this.t >= this.def.swingS * STRIKE_FRAC) {
      this.struck = true;
      camera.getWorldDirection(_dir);
      camera.getWorldPosition(_origin);
      onStrike(this.weapon, intersect?.(_origin, _dir, this.def.range, this.def.arcRad) ?? null);
    }
    if (this.t >= this.def.swingS) this.def = null;
  }
}
