import * as THREE from 'three';
import type { Anim, Species } from '../net/protocol';
import {
  cavemanCfg, cavemanGeo, cavemanMats, resolveAppearance, warpaintMat,
  type CavemanAppearance, type CavemanGeo, type CavemanMats, type SpeciesCfg,
} from './caveman-parts';

export { DEFAULT_APPEARANCE, type CavemanAppearance } from './caveman-parts';

interface Arm { shoulder: THREE.Group; elbow: THREE.Group; }
interface Leg { hip: THREE.Group; knee: THREE.Group; }

const lerp = THREE.MathUtils.lerp;
const sm = (t: number): number => t * t * (3 - 2 * t);

/**
 * Procedural hunter avatar. Group origin at the feet, +Z facing.
 * Geometry/material caches are shared across instances (see caveman-parts.ts);
 * articulation is a pure Group hierarchy — no skeleton, no clips.
 */
export class Caveman {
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

  private cfg: SpeciesCfg;
  private pelvis = new THREE.Group();
  private torso = new THREE.Group();
  private head = new THREE.Group();
  private torsoMesh!: THREE.Mesh;
  private armL!: Arm;
  private armR!: Arm;
  private legL!: Leg;
  private legR!: Leg;

  private phase = 0;
  private move = 0;
  private run = 0;
  private throwT = -1;
  private prevAnim: Anim = 'idle';
  private lastLoco: Anim = 'idle';
  private lookYaw = 0;
  private lookPitch = 0;
  private curYaw = 0;
  private curPitch = 0;

  constructor(appearance: Partial<CavemanAppearance> = {}) {
    this.appearance = resolveAppearance(appearance);
    const c = cavemanCfg(this.appearance.species, this.appearance.gender);
    this.cfg = c;
    this.eyeHeight = c.eye;
    this.height = c.height;
    const g = cavemanGeo(this.appearance.species, this.appearance.gender);
    const m = cavemanMats(this.appearance);

    this.pelvis.position.y = c.hipY;
    this.group.add(this.pelvis);
    this.pelvis.add(this.torso);
    this.head.position.y = c.torsoLen + c.neck;
    this.torso.add(this.head);
    this.buildBody(g, m);
    this.buildHead(g, m);
    this.armL = this.buildArm(1, g, m);
    this.armR = this.buildArm(-1, g, m);
    this.legL = this.buildLeg(1, g, m);
    this.legR = this.buildLeg(-1, g, m);
  }

  private mesh(
    geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D,
    x = 0, y = 0, z = 0,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }

  private buildBody(g: CavemanGeo, m: CavemanMats): void {
    const c = this.cfg;
    this.torsoMesh = this.mesh(g.torso, m.skin, this.torso);
    this.mesh(g.wrap, m.hide, this.torso);
    this.mesh(g.trim, m.trim, this.torso);
    this.mesh(g.loin, m.hide, this.pelvis);
    this.mesh(g.flap, m.trim, this.pelvis);
    if (g.strap) this.mesh(g.strap, m.leather, this.torso);
    if (g.pelt) this.mesh(g.pelt, m.hide, this.torso);
    if (g.necklace && g.tooth) {
      this.mesh(g.necklace, m.leather, this.torso);
      const y0 = c.torsoLen - 0.04;
      this.mesh(g.tooth, m.bone, this.torso, 0, y0, 0.115);
      this.mesh(g.tooth, m.bone, this.torso, 0.038, y0 + 0.012, 0.108);
      this.mesh(g.tooth, m.bone, this.torso, -0.038, y0 + 0.012, 0.108);
    }
  }

  private buildHead(g: CavemanGeo, m: CavemanMats): void {
    const c = this.cfg;
    const hc = c.headR * 1.45;
    this.mesh(g.head, m.skin, this.head);
    this.mesh(g.brow, m.skin, this.head);
    if (g.occiput) this.mesh(g.occiput, m.skin, this.head);
    this.mesh(g.hair, m.hair, this.head);
    if (g.hairBack) this.mesh(g.hairBack, m.hair, this.head);
    if (g.beard) this.mesh(g.beard, m.beard, this.head);
    this.mesh(g.nose, m.skin, this.head);
    const ex = c.headR * 0.36;
    this.mesh(g.eyeball, m.eye, this.head, ex, hc + c.headR * 0.08, c.headR * 0.98);
    this.mesh(g.eyeball, m.eye, this.head, -ex, hc + c.headR * 0.08, c.headR * 0.98);
    if (this.appearance.warpaint !== 'none') {
      this.mesh(g.paintFace, warpaintMat(this.appearance.warpaint), this.head);
    }
  }

  private buildArm(side: 1 | -1, g: CavemanGeo, m: CavemanMats): Arm {
    const c = this.cfg;
    const shoulder = new THREE.Group();
    shoulder.position.set(c.shoulderHalf * side, c.torsoLen - 0.03, 0);
    this.torso.add(shoulder);
    this.mesh(g.upperArm, m.skin, shoulder);
    if (this.appearance.warpaint !== 'none') {
      this.mesh(g.paintArm, warpaintMat(this.appearance.warpaint), shoulder);
    }
    const elbow = new THREE.Group();
    elbow.position.y = -c.upperArm;
    shoulder.add(elbow);
    this.mesh(g.foreArm, m.skin, elbow);
    this.mesh(g.hand, m.skin, elbow, 0, -c.foreArm - 0.03, 0.005);
    return { shoulder, elbow };
  }

  private buildLeg(side: 1 | -1, g: CavemanGeo, m: CavemanMats): Leg {
    const c = this.cfg;
    const hip = new THREE.Group();
    hip.position.set(c.hipHalf * side, c.hipY, 0); // child of group: feet ignore torso bob
    this.group.add(hip);
    this.mesh(g.thigh, m.skin, hip);
    const knee = new THREE.Group();
    knee.position.y = -c.thigh;
    hip.add(knee);
    this.mesh(g.shin, m.skin, knee);
    this.mesh(g.foot, m.leather, knee, 0, -c.shin, 0);
    this.mesh(g.footWrap, m.leather, knee, 0, -c.shin + 0.02, 0.005);
    return { hip, knee };
  }

  /** Aim offsets relative to group forward. Pitch > 0 looks up; clamped ±0.6. */
  setLook(yaw: number, pitch: number): void {
    this.lookYaw = THREE.MathUtils.clamp(yaw, -1.1, 1.1);
    this.lookPitch = THREE.MathUtils.clamp(pitch, -0.6, 0.6);
  }

  /**
   * @param anim network anim state; 'throw' triggers a 0.45s one-shot on its
   *   rising edge, locomotion continues underneath and resumes after.
   * @param moveSpeed01 0..1 normalized ground speed (1 ≈ sprint).
   */
  update(dt: number, time: number, anim: Anim, moveSpeed01: number): void {
    if (anim === 'throw') {
      if (this.prevAnim !== 'throw') this.throwT = 0;
    } else {
      this.lastLoco = anim;
    }
    this.prevAnim = anim;
    const loco = anim === 'throw' ? this.lastLoco : anim;

    const tgtMove = loco === 'idle' ? 0 : Math.max(0.3, Math.min(1, moveSpeed01));
    this.move += (tgtMove - this.move) * Math.min(1, dt * 8);
    this.run += ((loco === 'run' ? 1 : 0) - this.run) * Math.min(1, dt * 6);
    const mv = this.move;
    const rn = this.run;
    const gate = THREE.MathUtils.smoothstep(mv, 0.03, 0.15);
    this.phase += dt * Math.PI * 2 * (1.9 + 0.8 * rn) * (0.45 + 0.55 * mv) * gate;
    this.curYaw += (this.lookYaw - this.curYaw) * Math.min(1, dt * 10);
    this.curPitch += (this.lookPitch - this.curPitch) * Math.min(1, dt * 10);

    this.poseLegs(this.phase, mv, rn);
    this.poseCore(this.phase, time, mv, rn);
    this.poseArms(this.phase, time, mv, rn);
    if (this.throwT >= 0) this.poseThrow(dt);
  }

  private poseLegs(ph: number, mv: number, rn: number): void {
    const swing = mv * (0.50 + 0.22 * rn);
    const flex = mv * (0.7 + 0.5 * rn);
    const pairs: [Leg, number][] = [[this.legL, 0], [this.legR, Math.PI]];
    for (const [leg, off] of pairs) {
      const p = ph + off;
      leg.hip.rotation.x = -Math.sin(p) * swing; // negative = forward (+Z) swing
      leg.knee.rotation.x = Math.max(0, Math.cos(p)) * flex + 0.04;
    }
  }

  private poseCore(ph: number, time: number, mv: number, rn: number): void {
    const idle = 1 - mv;
    this.pelvis.position.y = this.cfg.hipY + mv * (0.02 + 0.03 * rn) * Math.sin(ph * 2 + 0.4);
    this.pelvis.position.x = idle * 0.012 * Math.sin(time * 0.5);
    this.pelvis.rotation.x = rn * 0.12 + mv * 0.03; // run lean
    this.pelvis.rotation.z = mv * 0.03 * Math.sin(ph) + idle * 0.02 * Math.sin(time * 0.5 + 0.9);
    this.torso.rotation.y = -mv * 0.10 * Math.sin(ph) + 0.4 * this.curYaw;
    this.torso.rotation.x = -0.25 * this.curPitch;
    const br = Math.sin(time * Math.PI * 2 * 0.3) * (0.45 + 0.55 * idle); // breathing
    this.torsoMesh.scale.set(1 + 0.02 * br, 1 + 0.008 * br, 1 + 0.03 * br);
    this.head.rotation.y = 0.6 * this.curYaw + idle * 0.06 * Math.sin(time * 0.31);
    this.head.rotation.x = -0.75 * this.curPitch - rn * 0.10 + mv * 0.02 * Math.sin(ph * 2);
  }

  private poseArms(ph: number, time: number, mv: number, rn: number): void {
    const sw = mv * (0.38 + 0.34 * rn);
    const bend = 0.25 + 0.3 * mv + 0.5 * rn;
    const idleSway = (1 - mv) * 0.03;
    this.armL.shoulder.rotation.x = Math.sin(ph) * sw + idleSway * Math.sin(time * 0.45);
    this.armR.shoulder.rotation.x = -Math.sin(ph) * sw + idleSway * Math.sin(time * 0.45 + 2);
    this.armL.shoulder.rotation.z = 0.09 + 0.06 * rn;
    this.armR.shoulder.rotation.z = -0.09 - 0.06 * rn;
    this.armL.elbow.rotation.x = -bend - Math.max(0, Math.sin(ph)) * 0.3 * mv;
    this.armR.elbow.rotation.x = -bend - Math.max(0, -Math.sin(ph)) * 0.3 * mv;
  }

  /** One-shot right-arm spear throw: windup → snap → follow-through. */
  private poseThrow(dt: number): void {
    this.throwT += dt;
    if (this.throwT >= Caveman.THROW_DURATION) {
      this.throwT = -1;
      return;
    }
    const u = this.throwT / Caveman.THROW_DURATION;
    const w = Math.min(1, u / 0.1) * Math.min(1, (1 - u) / 0.2); // blend envelope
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
    } else { // follow-through, settle back toward locomotion pose
      const k = (u - 0.64) / 0.36;
      sx = lerp(-2.0, -0.5, k);
      el = lerp(-0.15, -0.45, k);
      tw = lerp(0.3, 0.08, k);
    }
    const arm = this.armR;
    arm.shoulder.rotation.x = lerp(arm.shoulder.rotation.x, sx, w);
    arm.shoulder.rotation.z = lerp(arm.shoulder.rotation.z, -0.4, w);
    arm.elbow.rotation.x = lerp(arm.elbow.rotation.x, el, w);
    this.torso.rotation.y += tw * w;
    this.head.rotation.y -= tw * w * 0.6; // eyes stay on target
  }
}
