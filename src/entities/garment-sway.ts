import * as THREE from 'three';

// COSMETIC secondary motion for hominin garments. Hide-skirt panels, fur
// mantle/cape, and matted hair locks are attached RIGIDLY to bones, so they
// snap with the skeleton and read stiff. This adds velocity/acceleration-driven
// inertial lag: a damped spring pendulum offset rotation layered ON TOP of each
// part's REST local rotation. Purely local + per-rendered-avatar — it never
// touches collision/sim/net (each client runs it on its own avatars).
//
// Registration is automatic: builders TAG swayable meshes via
//   mesh.userData.sway = { kind: 'skirt'|'cape'|'hair'|'fur' }
// and SwaySystem.attach(avatarGroup) traverses + picks them up. One SwaySystem
// per avatar; call update(dt, bodyWorldPos, bodyYaw) each frame after the rig
// has posed (so bone world matrices are fresh).

export type SwayKind = 'skirt' | 'cape' | 'hair' | 'fur';

/** Optional per-mesh overrides on userData.sway; kind picks the default tuning. */
export interface SwayTag {
  kind: SwayKind;
  stiffness?: number; // spring constant — higher = snappier return to rest
  damping?: number; // velocity damping — higher = less oscillation/wobble
  gain?: number; // how strongly accel/turn drives the offset (rad per unit)
  maxAngle?: number; // clamp so nothing flips inside-out (rad)
}

interface Tuning {
  stiffness: number;
  damping: number;
  gain: number;
  maxAngle: number;
}

// Per-kind defaults. Hair = light + quick (high stiffness, low inertia feel);
// skirt panels = heavier + slower swing; cape = slowest/heaviest drape.
const DEFAULTS: Record<SwayKind, Tuning> = {
  hair: { stiffness: 90, damping: 13, gain: 0.16, maxAngle: 0.5 },
  skirt: { stiffness: 55, damping: 11, gain: 0.22, maxAngle: 0.6 },
  cape: { stiffness: 34, damping: 9, gain: 0.3, maxAngle: 0.7 },
  fur: { stiffness: 70, damping: 12, gain: 0.18, maxAngle: 0.45 },
};

const tuningFor = (tag: SwayTag): Tuning => {
  const d = DEFAULTS[tag.kind] ?? DEFAULTS.fur;
  return {
    stiffness: tag.stiffness ?? d.stiffness,
    damping: tag.damping ?? d.damping,
    gain: tag.gain ?? d.gain,
    maxAngle: tag.maxAngle ?? d.maxAngle,
  };
};

/** One registered swayable part: its rest pose + live spring offset state. */
interface SwayPart {
  mesh: THREE.Object3D;
  restQuat: THREE.Quaternion; // captured LOCAL rest rotation (bone-relative)
  tuning: Tuning;
  // spring offset state, in the part's PARENT(bone)-local frame:
  // ang = current tilt offset (x=pitch, z=roll), vel = its angular velocity
  angX: number;
  velX: number;
  angZ: number;
  velZ: number;
}

const _wp = new THREE.Vector3();
const _offQ = new THREE.Quaternion();
const _eul = new THREE.Euler();

/**
 * Cosmetic inertial sway for one avatar's tagged garment parts. Construct once,
 * call attach(group) after the garments are built, then update() each frame.
 */
export class SwaySystem {
  private parts: SwayPart[] = [];
  private prevPos = new THREE.Vector3();
  private prevYaw = 0;
  private prevVel = new THREE.Vector3();
  private prevYawRate = 0;
  private primed = false;

  /**
   * Traverse an avatar group and register every mesh tagged with
   * userData.sway. Captures each part's current LOCAL rotation as its rest
   * pose. Safe to call again after more parts are added (skips known meshes).
   */
  attach(group: THREE.Object3D): this {
    const known = new Set(this.parts.map((p) => p.mesh));
    group.traverse((o) => {
      const tag = o.userData?.sway as SwayTag | undefined;
      if (!tag || known.has(o)) return;
      this.parts.push({
        mesh: o,
        restQuat: o.quaternion.clone(),
        tuning: tuningFor(tag),
        angX: 0,
        velX: 0,
        angZ: 0,
        velZ: 0,
      });
    });
    return this;
  }

  /** Number of registered swayable parts (for verification/logging). */
  get count(): number {
    return this.parts.length;
  }

  /**
   * Advance the sway one frame. COSMETIC ONLY — rotates garment child meshes
   * around their rest pose; touches nothing else.
   * @param dt           seconds since last frame
   * @param bodyWorldPos avatar group world position (drives linear inertia)
   * @param bodyYaw      avatar group world yaw, radians (drives turn inertia)
   */
  update(dt: number, bodyWorldPos: THREE.Vector3, bodyYaw: number): void {
    if (this.parts.length === 0) return;
    if (dt <= 0) return;
    dt = Math.min(dt, 0.05); // clamp spiral-of-death on a stalled tab

    if (!this.primed) {
      this.prevPos.copy(bodyWorldPos);
      this.prevYaw = bodyYaw;
      this.primed = true;
      return; // need one frame of history before deriving velocity
    }

    // body linear velocity + acceleration (world space)
    const vel = _wp.copy(bodyWorldPos).sub(this.prevPos).divideScalar(dt);
    const accX = (vel.x - this.prevVel.x) / dt;
    const accZ = (vel.z - this.prevVel.z) / dt;

    // body yaw rate + angular acceleration
    let dYaw = bodyYaw - this.prevYaw;
    if (dYaw > Math.PI) dYaw -= 2 * Math.PI; // shortest arc across wrap
    else if (dYaw < -Math.PI) dYaw += 2 * Math.PI;
    const yawRate = dYaw / dt;
    const yawAcc = (yawRate - this.prevYawRate) / dt;

    this.prevPos.copy(bodyWorldPos);
    this.prevVel.set(vel.x, 0, vel.z);
    this.prevYaw = bodyYaw;
    this.prevYawRate = yawRate;

    // world-space inertial "force" on a hanging part = opposite body accel,
    // plus a centrifugal/whip term from turning. Tangential turn whip scales
    // with how far the part is offset, approximated per-part below.
    const fWorldX = -accX * 0.012;
    const fWorldZ = -accZ * 0.012;
    const turnWhip = -yawAcc * 0.004 - yawRate * Math.abs(yawRate) * 0.0006;

    for (const p of this.parts) {
      this.step(p, dt, fWorldX, fWorldZ, turnWhip, bodyYaw);
    }
  }

  /** Integrate one part's damped spring toward its accel-driven target. */
  private step(
    p: SwayPart,
    dt: number,
    fWorldX: number,
    fWorldZ: number,
    turnWhip: number,
    bodyYaw: number,
  ): void {
    const t = p.tuning;
    // Rotate the world-space inertial force into the part's own yaw frame so a
    // forward body lurch always swings the part backward regardless of facing.
    const cos = Math.cos(-bodyYaw);
    const sin = Math.sin(-bodyYaw);
    const localFwd = fWorldX * sin + fWorldZ * cos; // +Z body-forward component
    const localSide = fWorldX * cos - fWorldZ * sin; // +X body-right component

    // targets: pitch (around X) lags the forward/back lurch; roll (around Z)
    // lags side lurch + turn whip. gain converts the (already-scaled) force.
    const targetX = THREE.MathUtils.clamp(localFwd * t.gain * 90, -t.maxAngle, t.maxAngle);
    const targetZ = THREE.MathUtils.clamp(
      (localSide + turnWhip) * t.gain * 90,
      -t.maxAngle,
      t.maxAngle,
    );

    // critically-ish damped spring (semi-implicit Euler, frame-rate independent
    // enough at dt<=0.05 with these constants).
    p.velX += (-t.stiffness * (p.angX - targetX) - t.damping * p.velX) * dt;
    p.angX += p.velX * dt;
    p.velZ += (-t.stiffness * (p.angZ - targetZ) - t.damping * p.velZ) * dt;
    p.angZ += p.velZ * dt;

    p.angX = THREE.MathUtils.clamp(p.angX, -t.maxAngle, t.maxAngle);
    p.angZ = THREE.MathUtils.clamp(p.angZ, -t.maxAngle, t.maxAngle);

    // apply: restQuat * offset(angX, angZ). Offset is in the part's LOCAL frame
    // (the bone-relative rest frame) so it rotates the part about its pivot.
    _eul.set(p.angX, 0, p.angZ, 'XYZ');
    _offQ.setFromEuler(_eul);
    p.mesh.quaternion.copy(p.restQuat).multiply(_offQ);
  }
}
