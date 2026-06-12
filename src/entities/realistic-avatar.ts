import * as THREE from 'three';
import { clone as cloneRig } from 'three/addons/utils/SkeletonUtils.js';
import type { Anim, Species } from '../net/protocol';
import { cavemanCfg, resolveAppearance, type CavemanAppearance } from './caveman-parts';
import { loadBody, loadClipSet, type LocoAnim } from './avatar-loader';
import { dressAvatar } from './garments';

export { DEFAULT_APPEARANCE, type CavemanAppearance } from './caveman-parts';

const lerp = THREE.MathUtils.lerp;
const sm = (t: number): number => t * t * (3 - 2 * t);
const FADE = 0.25;

/**
 * Rigged GLB hunter avatar (Ready Player Me body + animation library clips),
 * caveman-ized via garments.ts. Public API is identical to entities/caveman.ts
 * Caveman so the two are drop-in interchangeable; loading is async — the group
 * is empty (and update() a no-op) for the first few hundred ms.
 */
export class RealisticAvatar {
  /** Model eye heights for MALE avatars (≈ cfg.eye per species); instances expose
   *  `eyeHeight` (gender-aware). Early hominins are dramatically shorter. */
  static readonly EYE_HEIGHT: Record<Species, number> = {
    afarensis: 1.08, erectus: 1.53, heidelbergensis: 1.63, neanderthal: 1.53, sapiens: 1.66,
  };
  static readonly THROW_DURATION = 0.45;

  readonly group = new THREE.Group();
  readonly appearance: Required<CavemanAppearance>;
  readonly eyeHeight: number;
  readonly height: number;
  /** Resolves when the GLB body + clips are loaded and bound. */
  readonly ready: Promise<void>;
  /** species-morph hook — runs at the END of update(), after every bone overlay
   *  (post mixer + look + throw) so SpeciesMorph can layer additive stoop/scale
   *  on top of the clip pose each frame. Null = no morph attached. */
  onAfterUpdate: ((dt: number) => void) | null = null;

  private mixer: THREE.AnimationMixer | null = null;
  private actions!: Record<LocoAnim, THREE.AnimationAction>;
  private boneOf: Record<string, THREE.Object3D | null> = {};
  private cur: LocoAnim = 'idle';

  private stoop = 0.07; // baked forward ready-lean (radians at the lower spine)
  private throwT = -1;
  private prevAnim: Anim = 'idle';
  private lastLoco: Anim = 'idle';
  private lookYaw = 0;
  private lookPitch = 0;
  private curYaw = 0;
  private curPitch = 0;
  private speed = 0;

  private static readonly tmpQ1 = new THREE.Quaternion();
  private static readonly tmpQ2 = new THREE.Quaternion();
  private static readonly tmpV = new THREE.Vector3();

  constructor(appearance: Partial<CavemanAppearance> = {}) {
    this.appearance = resolveAppearance(appearance);
    const cfg = cavemanCfg(this.appearance.species, this.appearance.gender);
    this.eyeHeight = cfg.eye;
    this.height = cfg.height;
    this.ready = this.build();
  }

  private async build(): Promise<void> {
    const a = this.appearance;
    const [gltf, clips] = await Promise.all([loadBody(a), loadClipSet(a.gender)]);
    const rig = cloneRig(gltf.scene);
    rig.updateMatrixWorld(true);
    if (!new URLSearchParams(location.search).has('nogarments')) dressAvatar(rig, a);

    // normalize model height to the procedural cfg, then species/gender breadth
    const box = new THREE.Box3().setFromObject(rig);
    const s = this.height / Math.max(0.1, box.max.y - box.min.y);
    rig.scale.setScalar(s);
    if (a.species === 'neanderthal') {
      rig.scale.x *= 1.22; // broader barrel chest — readable breadth at a glance
      rig.scale.z *= 1.14;
      rig.scale.y *= 0.97; // squatter, shorter shins read
    }
    this.stoop = a.species === 'neanderthal' ? 0.16 : 0.07; // baked ready-lean
    rig.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
      o.frustumCulled = false; // skinned bounds lag the pose; avatars are few
    });

    for (const n of ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'RightArm', 'RightForeArm']) {
      this.boneOf[n] = rig.getObjectByName(n) ?? null;
    }

    this.mixer = new THREE.AnimationMixer(rig);
    this.actions = {
      idle: this.mixer.clipAction(clips.idle),
      walk: this.mixer.clipAction(clips.walk),
      run: this.mixer.clipAction(clips.run),
    };
    this.actions.idle.play();
    this.group.add(rig);
  }

  /** Aim offsets relative to group forward. Pitch > 0 looks up; clamped ±0.6. */
  setLook(yaw: number, pitch: number): void {
    this.lookYaw = THREE.MathUtils.clamp(yaw, -1.1, 1.1);
    this.lookPitch = THREE.MathUtils.clamp(pitch, -0.6, 0.6);
  }

  /**
   * @param anim network anim state; 'throw' triggers a 0.45s one-shot overlay
   *   on its rising edge, locomotion continues underneath and resumes after.
   * @param moveSpeed01 0..1 normalized ground speed (1 ≈ sprint).
   */
  update(dt: number, _time: number, anim: Anim, moveSpeed01: number): void {
    if (anim === 'throw') {
      if (this.prevAnim !== 'throw') this.throwT = 0;
    } else {
      this.lastLoco = anim;
    }
    this.prevAnim = anim;
    if (!this.mixer) return;

    const loco = (anim === 'throw' ? this.lastLoco : anim) as LocoAnim;
    this.speed += (moveSpeed01 - this.speed) * Math.min(1, dt * 8);
    this.curYaw += (this.lookYaw - this.curYaw) * Math.min(1, dt * 10);
    this.curPitch += (this.lookPitch - this.curPitch) * Math.min(1, dt * 10);

    if (loco !== this.cur) {
      this.actions[this.cur].fadeOut(FADE);
      this.actions[loco].reset().fadeIn(FADE).play();
      this.cur = loco;
    }
    this.actions.walk.timeScale = 0.75 + 0.7 * this.speed;
    this.actions.run.timeScale = 0.7 + 0.45 * this.speed;
    this.mixer.update(dt);

    // bone overlays need fresh world matrices (mixer only wrote locals)
    this.group.updateWorldMatrix(true, true);
    this.poseStance();
    this.poseLook();
    if (this.throwT >= 0) this.poseThrow(dt);
    this.onAfterUpdate?.(dt); // species-morph hook
  }

  /** World-axis additive rotation — robust to the rig's joint orientations. */
  private rotateBoneWorld(b: THREE.Object3D | null, axis: THREE.Vector3, angle: number): void {
    if (!b?.parent || angle === 0) return;
    const pq = b.parent.getWorldQuaternion(RealisticAvatar.tmpQ1);
    const q = RealisticAvatar.tmpQ2.setFromAxisAngle(axis, angle);
    b.quaternion.premultiply(pq.clone().invert().multiply(q).multiply(pq));
    b.updateMatrixWorld(true);
  }

  /** Body-right axis in world space; rotation about it == Caveman's rotation.x. */
  private rightAxis(): THREE.Vector3 {
    return RealisticAvatar.tmpV.set(1, 0, 0)
      .applyQuaternion(this.group.getWorldQuaternion(RealisticAvatar.tmpQ1));
  }

  /** Baked forward ready-lean: hunters stalk hunched, not mall-kid upright. The
   *  lower spine tips forward, the neck counter-tips so the head stays level. */
  private poseStance(): void {
    if (this.stoop === 0) return;
    const right = this.rightAxis().clone();
    this.rotateBoneWorld(this.boneOf.Spine, right, this.stoop);
    this.rotateBoneWorld(this.boneOf.Spine1, right, this.stoop * 0.5);
    // over-counter at the neck+head so the face tips UP into the firelight (the
    // hunched-shoulders-but-watchful read), not down into shadow.
    this.rotateBoneWorld(this.boneOf.Neck, right, -this.stoop * 1.3);
    this.rotateBoneWorld(this.boneOf.Head, right, -this.stoop * 0.5);
  }

  private poseLook(): void {
    const up = new THREE.Vector3(0, 1, 0);
    const right = this.rightAxis().clone();
    this.rotateBoneWorld(this.boneOf.Neck, up, 0.3 * this.curYaw);
    this.rotateBoneWorld(this.boneOf.Neck, right, -0.25 * this.curPitch);
    this.rotateBoneWorld(this.boneOf.Head, up, 0.55 * this.curYaw);
    this.rotateBoneWorld(this.boneOf.Head, right, -0.55 * this.curPitch);
  }

  /** One-shot right-arm spear throw: windup → snap → follow-through.
   *  Same curve as Caveman.poseThrow, replayed as world-axis bone overlays. */
  private poseThrow(dt: number): void {
    this.throwT += dt;
    if (this.throwT >= RealisticAvatar.THROW_DURATION) {
      this.throwT = -1;
      return;
    }
    const u = this.throwT / RealisticAvatar.THROW_DURATION;
    const w = Math.min(1, u / 0.1) * Math.min(1, (1 - u) / 0.2);
    let sx: number, el: number, tw: number;
    if (u < 0.42) { // windup: arm cocked back overhead, torso winds right
      const k = 1 - (1 - u / 0.42) ** 2;
      sx = 1.15 * k;
      el = -0.3 - 1.5 * k;
      tw = -0.35 * k;
    } else if (u < 0.64) { // snap forward
      const k = sm((u - 0.42) / 0.22);
      sx = lerp(1.15, -2.0, k);
      el = lerp(-1.8, -0.15, k);
      tw = lerp(-0.35, 0.3, k);
    } else { // follow-through
      const k = (u - 0.64) / 0.36;
      sx = lerp(-2.0, -0.5, k);
      el = lerp(-0.15, -0.45, k);
      tw = lerp(0.3, 0.08, k);
    }
    const up = new THREE.Vector3(0, 1, 0);
    const right = this.rightAxis().clone();
    this.rotateBoneWorld(this.boneOf.Spine2, up, tw * w);
    this.rotateBoneWorld(this.boneOf.Head, up, -tw * w * 0.6);
    this.rotateBoneWorld(this.boneOf.RightArm, right, sx * w);
    this.rotateBoneWorld(this.boneOf.RightForeArm, right, el * w);
  }
}
