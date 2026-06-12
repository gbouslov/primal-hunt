import * as THREE from 'three';
import type { Anim } from '../net/protocol';
import { RealisticAvatar } from '../entities/realistic-avatar';

// ---- chase-camera tunables --------------------------------------------------
const DIST = 3.0;            // m behind the head along player yaw (spring-arm rest length)
const HEIGHT = 0.55;         // m above the head pivot the cam settles to
const SHOULDER = 0.55;       // m lateral (over-right-shoulder) offset for aim readability
const HEAD_PIVOT = 1.5;      // m above feet the camera aims at / orbits around
const POS_LERP = 9;          // 1/s critically-damped follow rate for the camera position
const AIM_LERP = 14;         // 1/s follow rate for the look-at target
const MIN_DIST = 0.6;        // m — never pull the cam closer than this on a collision
const HEAD_HIDE_DIST = 1.4;  // pulled-in distance below which the body's head is hidden
const COLLIDE_PAD = 0.25;    // m the cam stays off a blocking surface (sphere-cast approx)
const FEET_SINK = 0.0;       // body feet sit exactly on the resolved ground

const WALK_SPEED = 2.6;      // m/s — above this the body plays 'walk'
const RUN_SPEED = 6.5;       // m/s — above this the body plays 'run'
const SPRINT01 = 8.0;        // m/s mapped to speed01 = 1 (mirrors remote-avatar SPRINT_SPEED)

// Head/eye/teeth/hair meshes to cull when the camera zooms inside the skull.
const HEAD_MESH = /Wolf3D_Head|Wolf3D_Eye|EyeLeft|EyeRight|Wolf3D_Teeth|Wolf3D_Hair|Beard|Hair/i;

/**
 * Third-person chase camera + local-player body — a PURE COSMETIC RENDER LAYER.
 *
 * MULTIPLAYER / SIM INVARIANT (do not break):
 *   This rig is LOCAL-ONLY. It reads the player's eye position, yaw, pitch and
 *   speed and writes ONLY (a) the camera transform and (b) a local body group's
 *   transform + animation. It NEVER touches PlayerControls state, eye height,
 *   collision, the net layer, the session, or any host-authoritative sim. It is
 *   a no-op for everyone but the local viewer — guests never see this body
 *   (they render their own RemoteAvatar for this player). Disabling it must
 *   leave gameplay byte-identical. The body it spawns is the SAME RealisticAvatar
 *   class used for remotes; no new mesh is authored here.
 *
 * Ownership: the orchestrator constructs one of these, calls enter()/exit() on a
 * key toggle (V), feeds colliders via setColliders(), and update()s each frame.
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
  private ray = new THREE.Raycaster();
  private colliders: THREE.Object3D[] = [];
  private groundOf: (x: number, z: number) => number;
  private headMeshes: THREE.Object3D[] = [];
  private headHidden = false;
  private inited = false;
  private static readonly tmp = new THREE.Vector3();
  private static readonly tmpDir = new THREE.Vector3();

  /**
   * @param camera the shared scene PerspectiveCamera (same one PlayerControls drives in FP).
   * @param scene  the world scene the body group is added to.
   * @param groundHeight terrain.height(x,z) — feet are pinned to this.
   * @param appearance the local player's CavemanAppearance (species/gender/skin) for the body.
   */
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
    this.computeDesired(yaw, 0);
    this.camPos.copy(this.desired);
    this.aim.copy(this.head);
    this.inited = true;
  }

  /** Exit third-person: hide the body, restore its head. Caller re-shows FP arms. */
  exit(): void {
    this.enabled = false;
    if (this.body) this.body.group.visible = false;
    this.setHeadHidden(false);
  }

  /**
   * Per-frame update — moves the chase camera and the local body.
   * @param dt        frame delta (seconds).
   * @param playerPos PlayerControls.position (EYE position, world space).
   * @param yaw       PlayerControls.viewYaw.
   * @param pitch     PlayerControls.viewPitch.
   * @param speed     PlayerControls.groundSpeed (m/s).
   * @param grounded  unused for camera, reserved for future foot-IK; kept for a
   *                  stable signature so main.ts always passes the same args.
   */
  update(
    dt: number, playerPos: THREE.Vector3, yaw: number, pitch: number,
    speed: number, _grounded = true,
  ): void {
    if (!this.enabled || !this.body) return;
    if (!this.inited) { this.enter(playerPos, yaw); }

    // 1. Body: place at feet, face yaw, drive loco + look.
    this.placeBody(playerPos, yaw);
    this.body.setLook(0, pitch);
    this.body.update(dt, performance.now() / 1000, animFor(speed), Math.min(speed / SPRINT01, 1));

    // 2. Spring-arm target (head pivot) — smoothed so the cam doesn't jitter on bob.
    const headTarget = ThirdPersonRig.tmp.set(
      playerPos.x, this.feetY(playerPos) + HEAD_PIVOT, playerPos.z);
    this.head.lerp(headTarget, expK(POS_LERP, dt));

    // 3. Desired cam = behind + above + over-shoulder, then collision-pulled.
    this.computeDesired(yaw, pitch);
    const safe = this.collide();
    this.camPos.lerp(safe, expK(POS_LERP, dt));
    this.aim.lerp(this.head, expK(AIM_LERP, dt));

    // 4. Apply to the shared camera. (FP PlayerControls.applyCamera is skipped by
    //    main.ts while TP is enabled, so there's no fight over the transform.)
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.aim);

    // 5. Hide the head mesh when the lens is inside the skull (tight zoom).
    const dist = this.camPos.distanceTo(this.head);
    this.setHeadHidden(dist < HEAD_HIDE_DIST);
  }

  // ---- internals ------------------------------------------------------------

  private feetY(playerPos: THREE.Vector3): number {
    return this.groundOf(playerPos.x, playerPos.z) + FEET_SINK;
  }

  /** Body origin = feet (RealisticAvatar contract); +Z faces yaw. */
  private placeBody(playerPos: THREE.Vector3, yaw: number): void {
    if (!this.body) return;
    this.body.group.position.set(playerPos.x, this.feetY(playerPos), playerPos.z);
    this.body.group.rotation.y = yaw;
  }

  /** Ideal camera position: back + up + over-shoulder around the head pivot. */
  private computeDesired(yaw: number, pitch: number): void {
    const sinY = Math.sin(yaw), cosY = Math.cos(yaw);
    // forward (where the player looks) in XZ = (-sinY, -cosY); back = +.
    const backX = sinY, backZ = cosY;
    const rightX = cosY, rightZ = -sinY;
    // pitch lifts/drops the arm so looking up pushes the cam down, like a real boom.
    const drop = -Math.sin(pitch) * DIST * 0.5;
    this.desired.set(
      this.head.x + backX * DIST + rightX * SHOULDER,
      this.head.y + HEIGHT + drop,
      this.head.z + backZ * DIST + rightZ * SHOULDER,
    );
  }

  /** Sphere-cast approximation: ray head→desired, pull the cam in if blocked. */
  private collide(): THREE.Vector3 {
    if (this.colliders.length === 0) return this.desired;
    const dir = ThirdPersonRig.tmpDir.copy(this.desired).sub(this.head);
    const full = dir.length();
    if (full < 1e-3) return this.desired;
    dir.divideScalar(full);
    this.ray.set(this.head, dir);
    this.ray.far = full;
    const hits = this.ray.intersectObjects(this.colliders, true);
    if (hits.length === 0) return this.desired;
    const d = Math.max(MIN_DIST, hits[0].distance - COLLIDE_PAD);
    return ThirdPersonRig.tmp.copy(this.head).addScaledVector(dir, d);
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
