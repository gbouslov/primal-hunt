import * as THREE from 'three';
import { buildSpearMesh, SPEAR_TIP_OFFSET, type RigState } from './fp-rig';
import type { Terrain } from '../world/terrain';

/** Result the herd/orchestrator returns from an intersect query. */
export interface SpearHit {
  hit: boolean;
  point: THREE.Vector3; // world-space impact
  targetId: string;
  zone: 'head' | 'body';
}

/** Segment test vs dynamic targets. Segments are <= ~2cm; must be cheap. */
export type IntersectFn = (from: THREE.Vector3, to: THREE.Vector3) => SpearHit | null;

export interface SpearCallbacks {
  onThrow?(remaining: number): void;
  onStick?(point: THREE.Vector3, remaining: number): void;
  onHit?(targetId: string, zone: 'head' | 'body', point: THREE.Vector3): void;
  onPickup?(carried: number): void;
}

export interface SpearOptions {
  isAimKeyDown?: () => boolean; // e.g. () => input.down('KeyF')
  isActive?: () => boolean; // e.g. () => input.locked — gates mouse input
}

// ---- tunables ----
const MAX_CARRY = 3;
const MAX_STUCK = 8; // oldest terrain-stuck spear despawns past this
const THROW_SPEED = 26; // m/s
const GRAVITY = 16; // m/s^2 effective (half-ish scale; 12-20 reasonable band)
const SPAWN_FWD = 0.4; // m ahead of the camera
const SUBSTEP = 0.02; // m of travel per collision step
const MAX_STEPS = 96; // bounds a clamped-50ms frame
const PICKUP_RANGE = 1.6; // m horizontal walk-over radius
const RELEASE_S = 0.18; // forward-snap duration (mirrors the rig)
const RECOVER_S = 0.3;
const EMBED = 0.22; // m of tip buried when sticking

interface Airborne {
  mesh: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
}

interface Stuck {
  mesh: THREE.Group;
  point: THREE.Vector3;
}

const NEG_Z = new THREE.Vector3(0, 0, -1);
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const vFrom = new THREE.Vector3();

/** Spear throwing: hold RMB/KeyF to aim, press+release LMB while aiming to throw. */
export class SpearSystem {
  private carriedN = MAX_CARRY;
  private airborne: Airborne[] = [];
  private stuck: Stuck[] = [];
  private pool: THREE.Group[] = [];
  private rmb = false;
  private lmb = false;
  private wantThrow = false;
  private phase: 'idle' | 'release' | 'recover' = 'idle';
  private phaseT = 0;
  private intersectFn: IntersectFn | null = null;
  private onDown: (e: MouseEvent) => void;
  private onUp: (e: MouseEvent) => void;

  constructor(
    private camera: THREE.Camera,
    private terrain: Terrain,
    private scene: THREE.Scene,
    private canvas: HTMLElement,
    private cb: SpearCallbacks = {},
    private opts: SpearOptions = {},
  ) {
    this.onDown = (e) => {
      if (this.opts.isActive && !this.opts.isActive()) return;
      if (e.button === 2) this.rmb = true;
      if (e.button === 0) this.lmb = true;
    };
    this.onUp = (e) => {
      if (e.button === 2) this.rmb = false;
      if (e.button === 0) {
        // throw on LMB release while still aiming
        if (this.lmb && this.aiming && this.phase === 'idle' && this.carriedN > 0) this.wantThrow = true;
        this.lmb = false;
      }
    };
    canvas.addEventListener('mousedown', this.onDown);
    window.addEventListener('mouseup', this.onUp); // releases can land off-canvas
    canvas.addEventListener('contextmenu', stopCtx);
  }

  private get aiming(): boolean {
    return this.rmb || (this.opts.isAimKeyDown?.() ?? false);
  }

  /** Drives FPRig.update — single source of truth for viewmodel pose. */
  get rigState(): RigState {
    if (this.phase === 'release') return 'release';
    if (this.phase === 'recover') return 'recover';
    if (this.carriedN === 0) return 'empty';
    if (this.aiming && this.lmb) return 'windup';
    if (this.aiming) return 'aim';
    return 'carry';
  }

  get carried(): number {
    return this.carriedN;
  }

  get stuckCount(): number {
    return this.stuck.length;
  }

  /** Herd registers its segment-vs-targets test here (may be set after construction). */
  setIntersect(fn: IntersectFn | null): void {
    this.intersectFn = fn;
  }

  /** External ammo grant (e.g. spear recovered from a carcass). True if accepted. */
  grantSpear(): boolean {
    if (this.carriedN >= MAX_CARRY) return false;
    this.carriedN++;
    this.cb.onPickup?.(this.carriedN);
    return true;
  }

  update(dt: number): void {
    if (this.wantThrow) {
      this.wantThrow = false;
      this.throwSpear();
    }
    if (this.phase !== 'idle') {
      this.phaseT -= dt;
      if (this.phaseT <= 0) {
        if (this.phase === 'release' && this.carriedN > 0) {
          this.phase = 'recover';
          this.phaseT = RECOVER_S;
        } else {
          this.phase = 'idle';
        }
      }
    }
    this.simulate(dt);
    this.checkPickup();
  }

  private throwSpear(): void {
    this.carriedN--;
    const dir = this.camera.getWorldDirection(v1);
    const pos = this.camera.getWorldPosition(v2).addScaledVector(dir, SPAWN_FWD);
    const mesh = this.pool.pop() ?? buildSpearMesh();
    mesh.position.copy(pos);
    mesh.quaternion.setFromUnitVectors(NEG_Z, dir);
    this.scene.add(mesh);
    this.airborne.push({ mesh, pos: pos.clone(), vel: dir.clone().multiplyScalar(THROW_SPEED) });
    this.phase = 'release';
    this.phaseT = RELEASE_S;
    this.cb.onThrow?.(this.carriedN);
  }

  private simulate(dt: number): void {
    for (let i = this.airborne.length - 1; i >= 0; i--) {
      const s = this.airborne[i];
      const steps = Math.min(Math.max(Math.ceil((s.vel.length() * dt) / SUBSTEP), 1), MAX_STEPS);
      const sdt = dt / steps;
      let done = false;
      for (let k = 0; k < steps; k++) {
        s.vel.y -= GRAVITY * sdt;
        vFrom.copy(s.pos);
        s.pos.addScaledVector(s.vel, sdt);
        const hit = this.intersectFn?.(vFrom, s.pos);
        if (hit?.hit) {
          this.cb.onHit?.(hit.targetId, hit.zone, hit.point);
          this.despawn(s.mesh); // herd owns the stuck-in-target visual
          this.airborne.splice(i, 1);
          done = true;
          break;
        }
        if (s.pos.y <= this.terrain.height(s.pos.x, s.pos.z)) {
          this.stickIntoGround(s);
          this.airborne.splice(i, 1);
          done = true;
          break;
        }
      }
      if (!done) {
        s.mesh.position.copy(s.pos);
        s.mesh.quaternion.setFromUnitVectors(NEG_Z, v1.copy(s.vel).normalize());
      }
    }
  }

  /** Freeze at the impact angle, tip buried EMBED metres along the flight direction. */
  private stickIntoGround(s: Airborne): void {
    const dir = v1.copy(s.vel).normalize();
    const point = s.pos.clone();
    s.mesh.position.copy(point).addScaledVector(dir, -(SPEAR_TIP_OFFSET - EMBED));
    s.mesh.quaternion.setFromUnitVectors(NEG_Z, dir);
    this.stuck.push({ mesh: s.mesh, point });
    if (this.stuck.length > MAX_STUCK) this.despawn(this.stuck.shift()!.mesh);
    this.cb.onStick?.(point, this.carriedN);
  }

  /** Walk within PICKUP_RANGE (horizontal) of a stuck spear -> auto-pickup. */
  private checkPickup(): void {
    if (!this.stuck.length || this.carriedN >= MAX_CARRY) return;
    const eye = this.camera.getWorldPosition(v2);
    for (let i = this.stuck.length - 1; i >= 0; i--) {
      const p = this.stuck[i].point;
      const dx = p.x - eye.x;
      const dz = p.z - eye.z;
      if (dx * dx + dz * dz > PICKUP_RANGE * PICKUP_RANGE || Math.abs(p.y - eye.y) > 3) continue;
      this.despawn(this.stuck[i].mesh);
      this.stuck.splice(i, 1);
      this.carriedN++;
      this.cb.onPickup?.(this.carriedN);
      if (this.carriedN >= MAX_CARRY) return;
    }
  }

  private despawn(mesh: THREE.Group): void {
    this.scene.remove(mesh);
    this.pool.push(mesh); // geometry/materials are shared module singletons — never disposed
  }

  dispose(): void {
    this.canvas.removeEventListener('mousedown', this.onDown);
    window.removeEventListener('mouseup', this.onUp);
    this.canvas.removeEventListener('contextmenu', stopCtx);
    for (const a of this.airborne) this.scene.remove(a.mesh);
    for (const s of this.stuck) this.scene.remove(s.mesh);
    this.airborne.length = 0;
    this.stuck.length = 0;
  }
}

function stopCtx(e: Event): void {
  e.preventDefault();
}
