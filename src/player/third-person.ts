import * as THREE from 'three';
import type { Anim } from '../net/protocol';
import { RealisticAvatar } from '../entities/realistic-avatar';

// ---- chase-camera tunables --------------------------------------------------
// HIP-frame (default, relaxed shooter): body well-framed, a touch of headroom.
const DIST = 3.2;            // m behind the head along player yaw (spring-arm rest length)
const HEIGHT = 0.42;         // m above the head pivot the cam settles to
const SHOULDER = 0.62;       // m lateral (over-right-shoulder) offset for aim readability
// AIM-frame (holding aim): pull in + over-shoulder so the body never eats the reticle.
const AIM_DIST = 1.85;       // m behind — tight, the reticle is the star
const AIM_HEIGHT = 0.30;     // m above head — drops to eyeline so the look ray reads true
const AIM_SHOULDER = 0.78;   // m lateral — pushes the body off the screen centre
const AIM_EASE = 7;          // 1/s how fast distance/height/shoulder blend in & out of aim
const HEAD_PIVOT = 1.5;      // m above feet the camera aims at / orbits around
const POS_LERP = 11;         // 1/s critically-damped follow rate for the camera position
const AIM_LERP = 16;         // 1/s follow rate for the look-at target
const COLLIDE_IN_LERP = 30;  // 1/s SNAP in when an obstacle blocks (no clip-through)
const COLLIDE_OUT_LERP = 6;  // 1/s EASE back out once clear (no pop past the obstacle)
const MIN_DIST = 0.55;       // m — never pull the cam closer than this on a collision
const HEAD_HIDE_DIST = 1.25; // pulled-in distance below which the body's head is hidden
const COLLIDE_PAD = 0.25;    // m the cam stays off a blocking surface (sphere-cast approx)
const FEET_SINK = 0.0;       // body feet sit exactly on the resolved ground
const LOOK_AHEAD = 0.6;      // m the look-target leads in the player's travel direction
const LOOK_AHEAD_LERP = 4;   // 1/s how fast the lead vector tracks the velocity heading
const FOV_BASE = 60;         // deg resting vertical FOV (matches FP)
const FOV_SPRINT = 68;       // deg FOV at full sprint — subtle speed-rush widen
const FOV_LERP = 5;          // 1/s FOV blend rate

const WALK_SPEED = 2.6;      // m/s — above this the body plays 'walk'
const RUN_SPEED = 6.5;       // m/s — above this the body plays 'run'
const SPRINT01 = 8.0;        // m/s mapped to speed01 = 1 (mirrors remote-avatar SPRINT_SPEED)

// Head/eye/teeth/hair meshes to cull when the camera zooms inside the skull.
const HEAD_MESH = /Wolf3D_Head|Wolf3D_Eye|EyeLeft|EyeRight|Wolf3D_Teeth|Wolf3D_Hair|Beard|Hair/i;

/**
 * Third-person chase camera + local-player body — a PURE COSMETIC RENDER LAYER.
 *
 * MULTIPLAYER / SIM INVARIANT: LOCAL-ONLY. Reads eye-pos/yaw/pitch/speed; writes
 * ONLY (a) the camera transform and (b) a local body group's transform+anim.
 * Never touches PlayerControls/eye-height/collision/net/session/host-sim. A no-op
 * for everyone but the local viewer (guests render their own RemoteAvatar) — so
 * disabling it leaves gameplay byte-identical. The body is the SAME RealisticAvatar
 * used for remotes; no new mesh authored here. Aim/throw still resolve on the FP
 * eye ray (main.ts runs weapons.update before this overlay) — setAiming() only
 * reframes the camera, it does NOT change the gameplay aim contract.
 */
export class ThirdPersonRig {
  /** True while third-person is the active view. Read by main.ts to swap fp-rig. */
  enabled = false;
  /** The local-player body (rigged GLB). Lazily built on first enter(). */
  body: RealisticAvatar | null = null;
  /** Resolves once the body GLB is loaded (null until enter() is first called). */
  ready: Promise<void> | null = null;

  private desired = new THREE.Vector3();   // ideal cam position before collision
  private camPos = new THREE.Vector3();    // smoothed cam position
  private aim = new THREE.Vector3();       // smoothed look-at point
  private head = new THREE.Vector3();      // current head pivot (feet + HEAD_PIVOT)
  private lead = new THREE.Vector3();      // smoothed velocity-lead offset (look-ahead)
  private prevPos = new THREE.Vector3();   // last frame eye-pos, for velocity heading
  private safeDist = DIST;                 // smoothed post-collision arm length (ease in/out)
  private distMul = 1;                     // mouse-wheel zoom multiplier on chase distance
  private aim01 = 0;                       // 0 hip-frame → 1 aim-frame (smoothed)
  private aiming = false;                  // raw aim-key state (set by setAiming)
  private fov = FOV_BASE;                  // smoothed vertical FOV
  private ray = new THREE.Raycaster();
  private colliders: THREE.Object3D[] = [];
  private groundOf: (x: number, z: number) => number;
  private headMeshes: THREE.Object3D[] = [];
  private headHidden = false;
  private inited = false;
  private static readonly tmp = new THREE.Vector3();
  private static readonly tmpDir = new THREE.Vector3();
  private static readonly tmpLead = new THREE.Vector3();

  /** @param camera shared PerspectiveCamera (same one FP drives). @param scene
   *  world scene for the body group. @param groundHeight terrain.height — feet
   *  pin to this. @param appearance local player species/gender/skin. */
  constructor(
    private camera: THREE.PerspectiveCamera,
    private scene: THREE.Scene,
    groundHeight: (x: number, z: number) => number,
    private appearance: Parameters<typeof makeBody>[0] = {},
  ) {
    this.groundOf = groundHeight;
  }

  /** Pass the meshes the spring-arm raycasts against (terrain, trees, rocks…). */
  setColliders(objects: THREE.Object3D[]): void {
    this.colliders = objects;
  }

  /** Aim state for TP framing ONLY (cosmetic): eases the cam in tight + over-
   *  shoulder so the body clears the centre reticle. Gameplay aim is unchanged. */
  setAiming(on: boolean): void {
    this.aiming = on;
  }

  /** Convenience toggle for a single key handler. Returns the new enabled state. */
  toggle(playerPos: THREE.Vector3, yaw: number): boolean {
    if (this.enabled) this.exit();
    else this.enter(playerPos, yaw);
    return this.enabled;
  }

  /**
   * Enter third-person. Builds the body on first call, shows it, and snaps the
   * camera behind the player so the transition doesn't whip. The caller is
   * responsible for hiding the FP arms (fp-rig) after this returns.
   */
  enter(playerPos: THREE.Vector3, yaw: number): void {
    if (!this.body) {
      this.body = makeBody(this.appearance);
      this.scene.add(this.body.group);
      this.ready = this.body.ready.then(() => this.cacheHeadMeshes());
    }
    this.body.group.visible = true;
    this.enabled = true;
    // Snap camera + body so frame-0 reads correct (no lerp-in pop from the FP eye).
    this.placeBody(playerPos, yaw);
    this.head.set(playerPos.x, this.feetY(playerPos) + HEAD_PIVOT, playerPos.z);
    // Reset all smoothers to their rest state so re-entering never whips.
    this.aim01 = this.aiming ? 1 : 0;
    this.lead.set(0, 0, 0);
    this.prevPos.copy(playerPos);
    this.fov = FOV_BASE;
    this.camera.fov = FOV_BASE;
    this.camera.updateProjectionMatrix();
    this.computeDesired(yaw, 0);
    this.safeDist = this.desired.distanceTo(this.head);
    this.camPos.copy(this.desired);
    this.aim.copy(this.head);
    this.inited = true;
  }

  /** Exit third-person: hide the body, restore its head + FP FOV. Caller re-shows FP arms. */
  exit(): void {
    this.enabled = false;
    if (this.body) this.body.group.visible = false;
    this.setHeadHidden(false);
    // Restore the resting FOV so the FP view isn't left on a sprint-widened lens.
    this.fov = FOV_BASE;
    this.camera.fov = FOV_BASE;
    this.camera.updateProjectionMatrix();
  }

  /** Per-frame: moves the chase camera + local body. dt(s), playerPos=EYE world,
   *  yaw=viewYaw, pitch=viewPitch, speed=groundSpeed(m/s). `_grounded` is reserved
   *  for foot-IK — kept so main.ts always passes the same args. */
  update(
    dt: number, playerPos: THREE.Vector3, yaw: number, pitch: number,
    speed: number, _grounded = true,
  ): void {
    if (!this.enabled || !this.body) return;
    if (!this.inited) { this.enter(playerPos, yaw); }

    // 0. Blend the aim-frame weight (0 hip → 1 aim). One smoother drives all of
    //    distance/height/shoulder so the in/out is a single clean ease.
    this.aim01 += ((this.aiming ? 1 : 0) - this.aim01) * expK(AIM_EASE, dt);

    // 1. Body: place at feet, face yaw, drive loco + look.
    this.placeBody(playerPos, yaw);
    this.body.setLook(0, pitch);
    this.body.update(dt, performance.now() / 1000, animFor(speed), Math.min(speed / SPRINT01, 1));

    // 2. Spring-arm target (head pivot) — smoothed so the cam doesn't jitter on bob.
    //    A look-ahead lead nudges the target along the travel heading so the
    //    camera leads movement a touch (reads as anticipation, not lag).
    this.updateLead(playerPos, speed, dt);
    const headTarget = ThirdPersonRig.tmp.set(
      playerPos.x + this.lead.x, this.feetY(playerPos) + HEAD_PIVOT, playerPos.z + this.lead.z);
    this.head.lerp(headTarget, expK(POS_LERP, dt));

    // 3. Desired cam = behind + above + over-shoulder (aim-frame blended), then
    //    collision-pulled. Collision arm length eases: SNAP in past a blocker,
    //    EASE back out once clear so the cam never pops past an obstacle edge.
    this.computeDesired(yaw, pitch);
    const blockDist = this.collideDist();
    const restDist = this.desired.distanceTo(this.head);
    const targetDist = Math.min(restDist, blockDist);
    const rate = targetDist < this.safeDist ? COLLIDE_IN_LERP : COLLIDE_OUT_LERP;
    this.safeDist += (targetDist - this.safeDist) * expK(rate, dt);
    const safe = ThirdPersonRig.tmpDir.copy(this.desired).sub(this.head)
      .normalize().multiplyScalar(this.safeDist).add(this.head);
    this.camPos.lerp(safe, expK(POS_LERP, dt));
    this.aim.lerp(this.head, expK(AIM_LERP, dt));

    // 4. Sprint FOV widen (subtle speed rush), eased in/out frame-rate-independent.
    const fovTarget = FOV_BASE + (FOV_SPRINT - FOV_BASE) * Math.min(speed / SPRINT01, 1);
    this.fov += (fovTarget - this.fov) * expK(FOV_LERP, dt);
    if (Math.abs(this.camera.fov - this.fov) > 1e-3) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }

    // 5. Apply to the shared camera. (FP PlayerControls.applyCamera is skipped by
    //    main.ts while TP is enabled, so there's no fight over the transform.)
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.aim);

    // 6. Hide the head mesh when the lens is inside the skull (tight zoom or aim).
    const dist = this.camPos.distanceTo(this.head);
    this.setHeadHidden(dist < HEAD_HIDE_DIST);
  }

  /** Smooth a small forward lead along the player's velocity heading (XZ only). */
  private updateLead(playerPos: THREE.Vector3, speed: number, dt: number): void {
    const v = ThirdPersonRig.tmpLead.copy(playerPos).sub(this.prevPos);
    this.prevPos.copy(playerPos);
    v.y = 0;
    const target = ThirdPersonRig.tmp.set(0, 0, 0);
    if (speed > 0.4 && v.lengthSq() > 1e-8) {
      v.normalize().multiplyScalar(LOOK_AHEAD * Math.min(speed / RUN_SPEED, 1));
      target.copy(v);
    }
    this.lead.lerp(target, expK(LOOK_AHEAD_LERP, dt));
  }

  // ---- internals ------------------------------------------------------------

  private feetY(playerPos: THREE.Vector3): number {
    return this.groundOf(playerPos.x, playerPos.z) + FEET_SINK;
  }

  /** Body origin = feet (RealisticAvatar contract). The avatar model faces +Z, so
   *  rotation.y = yaw faces (sinY,cosY) — but look/move FORWARD is (-sinY,-cosY)
   *  (controls.ts wish-dir + FP-camera Euler). Add π so the body faces its travel
   *  direction (away from the chase cam) and we see its BACK. Without +π the camera
   *  filmed the player head-on — the "reversed" bug. */
  private placeBody(playerPos: THREE.Vector3, yaw: number): void {
    if (!this.body) return;
    this.body.group.position.set(playerPos.x, this.feetY(playerPos), playerPos.z);
    this.body.group.rotation.y = yaw + Math.PI;
  }

  /** Mouse-wheel zoom (in TP only): scales the chase distance. Wheel up (deltaY<0)
   *  pulls in, down pushes out; clamped so you can't bury the lens or fly away. */
  zoom(deltaY: number): void {
    this.distMul = THREE.MathUtils.clamp(this.distMul + deltaY * 0.0012, 0.5, 2.4);
  }

  /** Ideal cam: back + up + over-shoulder around the head pivot. Distance/height/
   *  shoulder blend hip↔aim frame by `aim01` (aim eases in tight + over-shoulder). */
  private computeDesired(yaw: number, pitch: number): void {
    const a = this.aim01;
    const dist = (DIST + (AIM_DIST - DIST) * a) * this.distMul;
    const height = HEIGHT + (AIM_HEIGHT - HEIGHT) * a;
    const shoulder = SHOULDER + (AIM_SHOULDER - SHOULDER) * a;
    const sinY = Math.sin(yaw), cosY = Math.cos(yaw);
    // forward (where the player looks) in XZ = (-sinY, -cosY); back = +.
    const backX = sinY, backZ = cosY;
    const rightX = cosY, rightZ = -sinY;
    // pitch lifts/drops the arm so looking up pushes the cam down, like a real boom.
    const drop = -Math.sin(pitch) * dist * 0.5;
    this.desired.set(
      this.head.x + backX * dist + rightX * shoulder,
      this.head.y + height + drop,
      this.head.z + backZ * dist + rightZ * shoulder,
    );
  }

  /** Sphere-cast approx: ray head→desired. Returns the BLOCKED arm length (clamped
   *  to MIN_DIST), or +Infinity if clear. update() eases toward this so the pull
   *  in/out is smooth (no snap on either edge of an obstacle). */
  private collideDist(): number {
    if (this.colliders.length === 0) return Infinity;
    const dir = ThirdPersonRig.tmpDir.copy(this.desired).sub(this.head);
    const full = dir.length();
    if (full < 1e-3) return Infinity;
    dir.divideScalar(full);
    this.ray.set(this.head, dir);
    this.ray.far = full;
    const hits = this.ray.intersectObjects(this.colliders, true);
    if (hits.length === 0) return Infinity;
    return Math.max(MIN_DIST, hits[0].distance - COLLIDE_PAD);
  }

  private cacheHeadMeshes(): void {
    if (!this.body) return;
    this.headMeshes = [];
    this.body.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && HEAD_MESH.test(o.name)) this.headMeshes.push(o);
    });
  }

  private setHeadHidden(hide: boolean): void {
    if (hide === this.headHidden) return;
    this.headHidden = hide;
    for (const m of this.headMeshes) m.visible = !hide;
  }
}

/** 1 - exp(-rate*dt): frame-rate-independent critically-damped lerp factor. */
function expK(rate: number, dt: number): number {
  return dt > 0 ? 1 - Math.exp(-rate * dt) : 1;
}

/** Speed → locomotion clip. Mirrors PlayerControls WALK/SPRINT bands loosely. */
function animFor(speed: number): Anim {
  if (speed > RUN_SPEED) return 'run';
  if (speed > WALK_SPEED) return 'walk';
  return 'idle';
}

/** Single place that builds the local body — keeps the appearance type in one spot. */
function makeBody(appearance: ConstructorParameters<typeof RealisticAvatar>[0] = {}): RealisticAvatar {
  return new RealisticAvatar(appearance);
}
