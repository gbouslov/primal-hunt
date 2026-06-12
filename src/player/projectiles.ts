import * as THREE from 'three';
import type { Terrain } from '../world/terrain';
import {
  AMMO_WEAPON, buildProjectileMesh, PROJ_STICKS, TIP_OFFSET,
  type AnyProjectileKind, type IntersectFn, type ProjectileKind, type WeaponCallbacks, type WeaponKind,
} from './weapon-meshes';

// Projectile flight + impact field — extracted unchanged from WeaponSystem so the
// input/state machine and the ballistics sim each stay under one roof (<300 lines).

const SUBSTEP = 0.02; // m of travel per collision step
const MAX_STEPS = 120; // bounds a clamped-50ms frame at full bow draw (46*0.05/0.02 = 115)
const PICKUP_RANGE = 1.6; // m horizontal walk-over radius (sticking kinds)
const MAX_STUCK = 8; // oldest terrain-stuck projectile despawns past this
const EMBED = 0.22; // m of tip buried when sticking

/** Blunt projectiles always report zone 'body' no matter where they land. */
const BLUNT: Partial<Record<AnyProjectileKind, boolean>> = { stone: true, stick: true };
const LEGACY: Record<ProjectileKind, true> = { spear: true, dart: true, stone: true, rock: true };
const isLegacy = (k: AnyProjectileKind): k is ProjectileKind => k in LEGACY;

const NEG_Z = new THREE.Vector3(0, 0, -1);
const v1 = new THREE.Vector3();
const vFrom = new THREE.Vector3();

export interface LaunchOpts {
  gravity: number; // m/s² for this projectile
  curve?: { axis: THREE.Vector3; accel: number }; // lateral accel (throwing stick)
  spinRad?: number; // visual spin rad/s about local Y (kylie rotor, stone tumble)
  power?: number; // 0..1 bow draw01 — forwarded to onHitAny (1 for everything else)
}

interface Airborne {
  mesh: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  kind: AnyProjectileKind;
  g: number;
  curve?: { axis: THREE.Vector3; accel: number };
  spinRad: number;
  spinPh: number;
  power: number;
}

/** Ammo/intersect bridge back into WeaponSystem (pools live there, sim lives here). */
export interface FieldHooks {
  intersect(): IntersectFn | null;
  ammoOf(w: WeaponKind): number;
  capOf(w: WeaponKind): number;
  addAmmo(w: WeaponKind): number; // increments, returns the new count
}

export class ProjectileField {
  private airborne: Airborne[] = [];
  private stuck: { mesh: THREE.Group; point: THREE.Vector3; kind: AnyProjectileKind }[] = [];
  private pools: Partial<Record<AnyProjectileKind, THREE.Group[]>> = {};

  constructor(
    private terrain: Terrain,
    private scene: THREE.Scene,
    private cb: WeaponCallbacks,
    private hooks: FieldHooks,
  ) {}

  get stuckCount(): number { return this.stuck.length; }

  launch(kind: AnyProjectileKind, pos: THREE.Vector3, vel: THREE.Vector3, opts: LaunchOpts): void {
    const mesh = this.pools[kind]?.pop() ?? buildProjectileMesh(kind);
    mesh.position.copy(pos);
    mesh.quaternion.setFromUnitVectors(NEG_Z, v1.copy(vel).normalize());
    this.scene.add(mesh);
    this.airborne.push({
      mesh, pos: pos.clone(), vel: vel.clone(), kind, g: opts.gravity,
      curve: opts.curve ? { axis: opts.curve.axis.clone(), accel: opts.curve.accel } : undefined,
      spinRad: opts.spinRad ?? 0, spinPh: 0, power: opts.power ?? 1,
    });
  }

  update(dt: number): void {
    const intersect = this.hooks.intersect();
    for (let i = this.airborne.length - 1; i >= 0; i--) {
      const s = this.airborne[i];
      const steps = Math.min(Math.max(Math.ceil((s.vel.length() * dt) / SUBSTEP), 1), MAX_STEPS);
      const sdt = dt / steps;
      let done = false;
      for (let k = 0; k < steps; k++) {
        s.vel.y -= s.g * sdt;
        if (s.curve) s.vel.addScaledVector(s.curve.axis, s.curve.accel * sdt);
        vFrom.copy(s.pos);
        s.pos.addScaledVector(s.vel, sdt);
        const hit = intersect?.(vFrom, s.pos);
        if (hit?.hit) {
          const zone: 'head' | 'body' = BLUNT[s.kind] ? 'body' : hit.zone;
          if (isLegacy(s.kind)) this.cb.onHit?.(hit.targetId, zone, hit.point, s.kind);
          this.cb.onHitAny?.(hit.targetId, zone, hit.point, s.kind, s.power);
          this.despawn(s.mesh, s.kind); // herd/pvp owns the stuck-in-target visual
          this.airborne.splice(i, 1);
          done = true;
          break;
        }
        if (s.pos.y <= this.terrain.height(s.pos.x, s.pos.z)) {
          this.landOnTerrain(s);
          this.airborne.splice(i, 1);
          done = true;
          break;
        }
      }
      if (!done) {
        s.mesh.position.copy(s.pos);
        s.mesh.quaternion.setFromUnitVectors(NEG_Z, v1.copy(s.vel).normalize());
        if (s.spinRad > 0) {
          s.spinPh += s.spinRad * dt;
          s.mesh.rotateY(s.spinPh); // applied after the fresh orientation set — total phase
        }
      }
    }
  }

  /** Pointed kinds freeze at the impact angle, tip buried EMBED metres. Blunt kinds despawn + dust. */
  private landOnTerrain(s: Airborne): void {
    const point = s.pos.clone();
    if (!PROJ_STICKS[s.kind]) {
      this.despawn(s.mesh, s.kind);
      this.cb.onDust?.(point, s.kind);
      if (s.kind === 'rock') this.cb.onDistract?.(point); // loud thud — aggro hook
      return;
    }
    const dir = v1.copy(s.vel).normalize();
    s.mesh.position.copy(point).addScaledVector(dir, -(TIP_OFFSET[s.kind] - EMBED));
    s.mesh.quaternion.setFromUnitVectors(NEG_Z, dir);
    this.stuck.push({ mesh: s.mesh, point, kind: s.kind });
    if (this.stuck.length > MAX_STUCK) {
      const old = this.stuck.shift()!;
      this.despawn(old.mesh, old.kind);
    }
    this.cb.onStick?.(point, s.kind, this.hooks.ammoOf(AMMO_WEAPON[s.kind]!));
  }

  /** Walk within PICKUP_RANGE (horizontal) of a stuck projectile -> auto-pickup.
   *  Skipped when the owning pool is full — incl. Infinity overrides (evolution). */
  checkPickup(eye: THREE.Vector3): void {
    if (!this.stuck.length) return;
    for (let i = this.stuck.length - 1; i >= 0; i--) {
      const st = this.stuck[i];
      const w = AMMO_WEAPON[st.kind]!;
      if (this.hooks.ammoOf(w) >= this.hooks.capOf(w)) continue;
      const dx = st.point.x - eye.x;
      const dz = st.point.z - eye.z;
      if (dx * dx + dz * dz > PICKUP_RANGE * PICKUP_RANGE || Math.abs(st.point.y - eye.y) > 3) continue;
      this.despawn(st.mesh, st.kind);
      this.stuck.splice(i, 1);
      this.cb.onPickup?.(st.kind, this.hooks.addAmmo(w));
    }
  }

  private despawn(mesh: THREE.Group, kind: AnyProjectileKind): void {
    this.scene.remove(mesh);
    mesh.rotation.set(0, 0, 0); // clear any accumulated visual spin before pooling
    (this.pools[kind] ??= []).push(mesh); // geometry/materials are shared module singletons — never disposed
  }

  dispose(): void {
    for (const a of this.airborne) this.scene.remove(a.mesh);
    for (const s of this.stuck) this.scene.remove(s.mesh);
    this.airborne.length = 0;
    this.stuck.length = 0;
  }
}
