import * as THREE from 'three';
import type { Terrain } from '../world/terrain';
import type { RigState } from './fp-rig';
import {
  AMMO_WEAPON, buildProjectileMesh, DEFS, PROJ_STICKS, SLOTS, TIP_OFFSET,
  type IntersectFn, type ProjectileKind, type WeaponCallbacks, type WeaponKind, type WeaponOptions,
} from './weapon-meshes';

export type { IntersectFn, ProjectileKind, WeaponCallbacks, WeaponHit, WeaponKind, WeaponOptions } from './weapon-meshes';

// ---- tunables (weapon stats live in DEFS, weapon-meshes.ts) ----
const GRAVITY = 16; // m/s^2 effective — shared by every projectile (atlatl arc is flatter via speed)
const SPAWN_FWD = 0.4; // m ahead of the camera
const SUBSTEP = 0.02; // m of travel per collision step
const MAX_STEPS = 96; // bounds a clamped-50ms frame even at dart speed (38*0.05/0.02 = 95)
const PICKUP_RANGE = 1.6; // m horizontal walk-over radius (spears + darts)
const MAX_STUCK = 8; // oldest terrain-stuck projectile despawns past this
const RELEASE_S = 0.18; // forward-snap duration (mirrors the rig)
const RECOVER_S = 0.3;
const EMBED = 0.22; // m of tip buried when sticking
const SWITCH_S = 0.4; // lower/raise animation; weapon swaps at the midpoint
const SPIN_BASE = 4; // sling whirl rad/s at spin start
const SPIN_MAX = 18; // sling whirl rad/s at full speed
const SPIN_RAMP_S = 0.8; // matches the sling windup

const NEG_Z = new THREE.Vector3(0, 0, -1);
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const vFrom = new THREE.Vector3();

/**
 * Four-weapon arsenal around the proven spear ballistics core.
 * Hold RMB/KeyF to aim, hold LMB (windup) and release while aiming to throw.
 * Digit1..Digit4 switch weapons (0.4s lower/raise).
 */
export class WeaponSystem {
  private weaponK: WeaponKind = 'spear';
  private pendingW: WeaponKind | null = null;
  private switchT = 0;
  private ammoMap: Record<WeaponKind, number> = { spear: 3, atlatl: 4, sling: Infinity, rock: Infinity };
  private cooldowns: Record<WeaponKind, number> = { spear: 0, atlatl: 0, sling: 0, rock: 0 };
  private heldT = 0; // seconds LMB has been held while aiming (windup gate)
  private spin = 0; // sling whirl phase, radians — exposed for audio whoosh cadence
  private airborne: { mesh: THREE.Group; pos: THREE.Vector3; vel: THREE.Vector3; kind: ProjectileKind }[] = [];
  private stuck: { mesh: THREE.Group; point: THREE.Vector3; kind: ProjectileKind }[] = [];
  private pools: Partial<Record<ProjectileKind, THREE.Group[]>> = {};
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
    private cb: WeaponCallbacks = {},
    private opts: WeaponOptions = {},
  ) {
    this.onDown = (e) => {
      if (this.opts.isActive && !this.opts.isActive()) return;
      if (e.button === 2) this.rmb = true;
      if (e.button === 0) this.lmb = true;
    };
    this.onUp = (e) => {
      if (e.button === 2) this.rmb = false;
      if (e.button === 0) {
        if (this.lmb && this.canThrow && this.heldT >= DEFS[this.weaponK].windupS) this.wantThrow = true;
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

  private get canThrow(): boolean {
    return this.aiming && this.phase === 'idle' && this.switchT <= 0
      && this.cooldowns[this.weaponK] <= 0 && this.ammoMap[this.weaponK] > 0;
  }

  /** Drives FPRig.update — single source of truth for viewmodel pose. */
  get rigState(): RigState {
    if (this.switchT > 0) return 'switch';
    if (this.phase === 'release') return 'release';
    if (this.phase === 'recover') return 'recover';
    if (this.weaponK === 'sling' && this.cooldowns.sling > 0) return 'reload';
    if (this.ammoMap[this.weaponK] === 0) return 'empty';
    if (this.lmb && this.canThrow) return 'windup';
    if (this.aiming) return 'aim';
    return 'carry';
  }

  get currentWeapon(): WeaponKind { return this.weaponK; }

  /** Current weapon's ammo (Infinity for sling/rock). */
  get carried(): number { return this.ammoMap[this.weaponK]; }

  /** Sling whirl phase in radians; 0 when not spinning. Feed to FPRig + audio whoosh. */
  get spinPhase(): number { return this.spin; }

  get stuckCount(): number { return this.stuck.length; }

  ammo(weapon: WeaponKind): number { return this.ammoMap[weapon]; }

  /** Herd registers its segment-vs-targets test here (may be set after construction). UNCHANGED. */
  setIntersect(fn: IntersectFn | null): void { this.intersectFn = fn; }

  /** External ammo grant (e.g. spear/dart recovered from a carcass). True if accepted. */
  grantAmmo(kind: 'spear' | 'dart'): boolean {
    const w = AMMO_WEAPON[kind]!;
    if (this.ammoMap[w] >= DEFS[w].maxCarry) return false;
    this.ammoMap[w]++;
    this.cb.onPickup?.(kind, this.ammoMap[w]);
    return true;
  }

  /** Legacy alias kept so the SpearSystem migration is a rename. */
  grantSpear(): boolean { return this.grantAmmo('spear'); }

  update(dt: number): void {
    this.updateSwitch(dt);
    for (const w of SLOTS) this.cooldowns[w] = Math.max(0, this.cooldowns[w] - dt);
    this.updateWindup(dt);
    if (this.wantThrow) {
      this.wantThrow = false;
      this.throwProjectile();
    }
    if (this.phase !== 'idle') {
      this.phaseT -= dt;
      if (this.phaseT <= 0) {
        if (this.phase === 'release' && this.ammoMap[this.weaponK] > 0) {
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

  private updateSwitch(dt: number): void {
    if (this.switchT <= 0 && this.phase === 'idle' && this.opts.isKeyDown) {
      for (let i = 0; i < SLOTS.length; i++) {
        if (SLOTS[i] !== this.weaponK && this.opts.isKeyDown(`Digit${i + 1}`)) {
          this.switchT = SWITCH_S;
          this.pendingW = SLOTS[i];
          this.heldT = 0;
          this.spin = 0;
          break;
        }
      }
    }
    if (this.switchT > 0) {
      this.switchT -= dt;
      if (this.pendingW && this.switchT <= SWITCH_S / 2) {
        this.weaponK = this.pendingW; // swap at the bottom of the lower/raise arc
        this.pendingW = null;
        this.cb.onSwitch?.(this.weaponK);
      }
    }
  }

  private updateWindup(dt: number): void {
    if (this.lmb && this.canThrow) {
      this.heldT += dt;
      if (this.weaponK === 'sling') {
        const rate = SPIN_BASE + (SPIN_MAX - SPIN_BASE) * Math.min(this.heldT / SPIN_RAMP_S, 1);
        this.spin += rate * dt;
      }
    } else if (!this.wantThrow) {
      this.heldT = 0;
      this.spin = 0;
    }
  }

  private throwProjectile(): void {
    const def = DEFS[this.weaponK];
    if (this.ammoMap[this.weaponK] !== Infinity) this.ammoMap[this.weaponK]--;
    this.cooldowns[this.weaponK] = def.cooldownS;
    this.heldT = 0;
    this.spin = 0;
    const dir = this.camera.getWorldDirection(v1);
    if (def.lobUp > 0) {
      dir.y += def.lobUp;
      dir.normalize();
    }
    const pos = this.camera.getWorldPosition(v2).addScaledVector(dir, SPAWN_FWD);
    const mesh = this.pools[def.projectile]?.pop() ?? buildProjectileMesh(def.projectile);
    mesh.position.copy(pos);
    mesh.quaternion.setFromUnitVectors(NEG_Z, dir);
    this.scene.add(mesh);
    this.airborne.push({ mesh, pos: pos.clone(), vel: dir.clone().multiplyScalar(def.speed), kind: def.projectile });
    this.phase = 'release';
    this.phaseT = RELEASE_S;
    this.cb.onThrow?.(def.projectile, this.ammoMap[this.weaponK]);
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
          // sling stones are blunt — zone hint is always 'body' regardless of where they land
          this.cb.onHit?.(hit.targetId, s.kind === 'stone' ? 'body' : hit.zone, hit.point, s.kind);
          this.despawn(s.mesh, s.kind); // herd owns the stuck-in-target visual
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
      }
    }
  }

  /** Spears/darts freeze at the impact angle, tip buried EMBED metres. Stones/rocks despawn + dust. */
  private landOnTerrain(s: { mesh: THREE.Group; pos: THREE.Vector3; vel: THREE.Vector3; kind: ProjectileKind }): void {
    const point = s.pos.clone();
    if (!PROJ_STICKS[s.kind]) {
      this.despawn(s.mesh, s.kind);
      this.cb.onDust?.(point, s.kind as 'stone' | 'rock');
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
    this.cb.onStick?.(point, s.kind, this.ammoMap[AMMO_WEAPON[s.kind]!]);
  }

  /** Walk within PICKUP_RANGE (horizontal) of a stuck spear/dart -> auto-pickup (shared logic). */
  private checkPickup(): void {
    if (!this.stuck.length) return;
    const eye = this.camera.getWorldPosition(v2);
    for (let i = this.stuck.length - 1; i >= 0; i--) {
      const st = this.stuck[i];
      const w = AMMO_WEAPON[st.kind]!;
      if (this.ammoMap[w] >= DEFS[w].maxCarry) continue;
      const dx = st.point.x - eye.x;
      const dz = st.point.z - eye.z;
      if (dx * dx + dz * dz > PICKUP_RANGE * PICKUP_RANGE || Math.abs(st.point.y - eye.y) > 3) continue;
      this.despawn(st.mesh, st.kind);
      this.stuck.splice(i, 1);
      this.ammoMap[w]++;
      this.cb.onPickup?.(st.kind, this.ammoMap[w]);
    }
  }

  private despawn(mesh: THREE.Group, kind: ProjectileKind): void {
    this.scene.remove(mesh);
    (this.pools[kind] ??= []).push(mesh); // geometry/materials are shared module singletons — never disposed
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
