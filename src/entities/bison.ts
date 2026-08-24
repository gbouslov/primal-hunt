import * as THREE from 'three';
import { bakeTint, loft, makeTube, scaleUV, updateTube, type Station } from './mammoth-geo';
import {
  addEyeCatch, addRuff, makeCoat, makeCritter, slimLeg, stealthHardPanicRadius,
  type Critter,
} from './quadruped';
import type { DeathPosable } from './quadruped-gait';

// Bison priscus: Ice Age steppe bison, shorter than mammoth but visually heavy.
// Same local convention as the other procedural animals: origin at ground center,
// +Z forward, render-only Group hierarchy, no skeleton or per-frame allocations.
export const STEPPE_BISON_SPECIES = 'steppe-bison';
export const BISON_MODES = ['GRAZE', 'WATCH', 'BOLT', 'DEAD'] as const;
export type BisonMode = typeof BISON_MODES[number];

export const BISON_PROFILE = {
  species: STEPPE_BISON_SPECIES,
  shoulderHeight: 1.75,
  bodyLength: 2.75,
  hp: 55,
  maxSpeed: 8.4,
  alertRadius: 55,
  boltRadius: 36,
  calmRadius: 70,
  separationRadius: 5.8,
} as const;

export interface BisonSim extends Critter {
  mode: BisonMode;
  grazeBias: number; // deterministic left/right drift around the herd center
}

export interface BisonStepContext {
  cx: number;
  cz: number;
  onAlert?: () => void;
}

const TORSO: Station[] = [
  { z: 1.16, y: 1.25, rx: 0.18, ry: 0.25 },
  { z: 0.90, y: 1.38, rx: 0.36, ry: 0.43 },
  { z: 0.48, y: 1.42, rx: 0.48, ry: 0.50 }, // high hump and deep chest
  { z: 0.02, y: 1.30, rx: 0.45, ry: 0.42 },
  { z: -0.54, y: 1.18, rx: 0.40, ry: 0.35 },
  { z: -1.02, y: 1.12, rx: 0.31, ry: 0.28 },
  { z: -1.30, y: 1.08, rx: 0.12, ry: 0.16 },
];

const HEAD: Station[] = [
  { z: -0.10, y: 0.04, rx: 0.20, ry: 0.21 },
  { z: 0.06, y: 0.08, rx: 0.25, ry: 0.24 },
  { z: 0.30, y: 0.04, rx: 0.24, ry: 0.21 },
  { z: 0.54, y: -0.03, rx: 0.18, ry: 0.15 },
  { z: 0.72, y: -0.08, rx: 0.11, ry: 0.09 },
];

const HEAD_PIVOT = new THREE.Vector3(0, 1.31, 0.96);
const LEG_Y = 1.10;
const clamp = THREE.MathUtils.clamp;
const sstep = THREE.MathUtils.smoothstep;

interface LegCfg {
  x: number;
  z: number;
  up: number;
  lo: number;
  phase: number;
  hind: boolean;
}

const LEGS: LegCfg[] = [
  { x: 0.30, z: 0.66, up: 0.46, lo: 0.58, phase: 0, hind: false },
  { x: -0.30, z: 0.66, up: 0.46, lo: 0.58, phase: Math.PI, hind: false },
  { x: 0.27, z: -0.82, up: 0.48, lo: 0.54, phase: Math.PI, hind: true },
  { x: -0.27, z: -0.82, up: 0.48, lo: 0.54, phase: 0, hind: true },
];

const HORN_ROOTS = [
  new THREE.Vector3(0.17, 0.16, 0.08),
  new THREE.Vector3(0.46, 0.25, 0.05),
  new THREE.Vector3(0.62, 0.30, 0.18),
  new THREE.Vector3(0.55, 0.27, 0.34),
];

const hornRadius = (t: number): number => 0.055 * (1 - 0.72 * t);

let hornMat: THREE.MeshStandardMaterial | null = null;

function makeHornMaterial(): THREE.MeshStandardMaterial {
  if (hornMat) return hornMat;
  hornMat = new THREE.MeshStandardMaterial({
    color: 0x2d241b,
    roughness: 0.74,
    metalness: 0,
  });
  return hornMat;
}

interface BisonLeg {
  root: THREE.Group;
  lower: THREE.Group;
  cfg: LegCfg;
}

export class SteppeBison implements DeathPosable {
  static readonly HEIGHT = BISON_PROFILE.shoulderHeight;
  static readonly PROFILE = BISON_PROFILE;

  readonly group = new THREE.Group();

  private body = new THREE.Group();
  private head = new THREE.Group();
  private legs: BisonLeg[] = [];
  private torso: THREE.Mesh;
  private tail: THREE.Group;
  private ears: THREE.Group[] = [];
  private phase = 0;
  private alert = 0;
  private graze = 0;
  private flinchY = 0;

  constructor(seed = 8341) {
    const coat = makeCoat(seed, '#5c4533', ['#6e543d', '#453326', '#84684d', '#2f241c']);
    this.group.add(this.body);

    const torsoGeo = loft(TORSO, 22, 20, 3, 2);
    bakeTint(torsoGeo, (x, y, z, c) => {
      const beard = sstep(z, 0.50, 1.14) * sstep(y, 1.08, 1.55);
      const hump = sstep(y, 1.25, 1.74) * sstep(z, 0.05, 0.78);
      const belly = sstep(1.02 - y, 0, 0.24);
      const flank = sstep(Math.abs(x), 0.28, 0.50);
      c.setRGB(1 + 0.18 * belly, 1 + 0.14 * belly, 1 + 0.08 * belly);
      c.multiplyScalar(1 - 0.28 * hump - 0.18 * beard - 0.08 * flank);
    });
    scaleUV(torsoGeo, 1.4, 1);
    this.torso = this.add(torsoGeo, coat, this.body);

    addRuff(this.body, 0, 1.42, 0.50, 0.54, 0.36, 0.50, ['#33261d', '#493628', '#654c38']);

    this.head.position.copy(HEAD_PIVOT);
    this.body.add(this.head);
    const headGeo = loft(HEAD, 18, 16, 2, 1, 0.012);
    bakeTint(headGeo, (_x, y, z, c) => {
      const muzzle = sstep(z, 0.45, 0.72);
      const forehead = sstep(y, 0.05, 0.28) * (1 - muzzle);
      c.setScalar(1 - 0.30 * muzzle - 0.18 * forehead);
    });
    this.add(headGeo, coat, this.head);
    addRuff(this.head, 0, -0.05, 0.12, 0.26, 0.24, 0.20, ['#2c2119', '#3f3024']);
    this.buildFace(coat);
    this.buildHorns();

    this.tail = new THREE.Group();
    this.tail.position.set(0, 1.10, -1.22);
    this.body.add(this.tail);
    const tailGeo = new THREE.CapsuleGeometry(0.035, 0.42, 4, 8);
    const tailMesh = new THREE.Mesh(tailGeo, coat);
    tailMesh.position.set(0, -0.20, -0.04);
    tailMesh.rotation.x = 0.55;
    tailMesh.castShadow = true;
    this.tail.add(tailMesh);

    for (const cfg of LEGS) {
      const root = new THREE.Group();
      root.position.set(cfg.x, LEG_Y, cfg.z);
      this.group.add(root);
      const stout = cfg.hind ? 1.02 : 1.12;
      const upGeo = slimLeg(0.14 * stout, 0.09, cfg.up, true);
      bakeTint(upGeo, (_x, y, _z, c) => c.setScalar(0.90 - 0.12 * clamp(-y / cfg.up, 0, 1)));
      this.add(upGeo, coat, root);
      const lower = new THREE.Group();
      lower.position.y = -cfg.up;
      root.add(lower);
      const loGeo = slimLeg(0.085, 0.065, cfg.lo, false);
      bakeTint(loGeo, (_x, y, _z, c) => c.setScalar(0.74 - 0.10 * clamp(-y / cfg.lo, 0, 1)));
      this.add(loGeo, coat, lower);
      this.legs.push({ root, lower, cfg });
    }
  }

  private add(g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D): THREE.Mesh {
    if (!g.attributes.color) bakeTint(g, () => {});
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }

  private buildFace(coat: THREE.Material): void {
    const earGeo = new THREE.ConeGeometry(0.065, 0.18, 6);
    bakeTint(earGeo, (_x, y, _z, c) => c.setScalar(1 - 0.28 * sstep(y, 0.02, 0.12)));
    const eyeGeo = new THREE.SphereGeometry(0.026, 8, 6);
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x130d08, roughness: 0.22 });
    const nose = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0x15100c, roughness: 0.42 }),
    );
    nose.scale.set(1.4, 0.72, 0.9);
    nose.position.set(0, -0.08, 0.72);
    this.head.add(nose);

    for (const side of [1, -1]) {
      const ear = new THREE.Group();
      ear.position.set(0.20 * side, 0.22, -0.02);
      ear.rotation.set(-0.15, 0.1 * side, -0.55 * side);
      const earMesh = new THREE.Mesh(earGeo, coat);
      earMesh.position.y = 0.06;
      earMesh.castShadow = true;
      ear.add(earMesh);
      this.head.add(ear);
      this.ears.push(ear);

      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(0.15 * side, 0.06, 0.32);
      addEyeCatch(eye, 0.026);
      this.head.add(eye);
    }
  }

  private buildHorns(): void {
    const horn = makeHornMaterial();
    for (const side of [1, -1]) {
      const geo = makeTube(12, 7, 1, 1);
      updateTube(geo, new THREE.CatmullRomCurve3(
        HORN_ROOTS.map((p) => new THREE.Vector3(p.x * side, p.y, p.z)),
      ), hornRadius);
      const mesh = new THREE.Mesh(geo, horn);
      mesh.castShadow = true;
      this.head.add(mesh);
    }
  }

  /**
   * @param speed01 0 idle, ~0.25 graze-walk, 1 bolt.
   * @param alert01 1 = head-up stare, ears braced outward.
   * @param graze01 1 = head-down feeding posture, useful when mode is GRAZE.
   */
  update(dt: number, time: number, speed01: number, alert01 = 0, graze01 = 0): void {
    const s = clamp(speed01, 0, 1);
    const move = sstep(s, 0.02, 0.12);
    const run = sstep(s, 0.55, 0.9);
    this.alert += (clamp(alert01, 0, 1) - this.alert) * Math.min(1, dt * 5);
    this.graze += (clamp(graze01, 0, 1) - this.graze) * Math.min(1, dt * 3);
    this.phase += dt * Math.PI * 2 * (1.15 + 1.25 * run) * move;
    const ph = this.phase;

    for (const leg of this.legs) {
      const p = ph + leg.cfg.phase;
      const swing = move * (0.28 + 0.34 * run) * (leg.cfg.hind ? 0.95 : 1.08);
      leg.root.rotation.x = -Math.sin(p) * swing;
      leg.lower.rotation.x = Math.max(0, Math.cos(p)) * move * (0.42 + 0.35 * run);
    }

    const breathe = 1 + 0.012 * Math.sin(time * 0.9) * (1 - 0.5 * move);
    this.torso.scale.set(breathe, breathe, 1);
    this.body.position.y = move * 0.018 * Math.sin(ph * 2) + run * 0.055 * Math.max(0, Math.sin(ph + 0.4));
    this.body.rotation.x = run * 0.07 * Math.sin(ph + 1.2);
    this.body.rotation.z = move * (1 - run) * 0.025 * Math.sin(ph);

    this.flinchY *= Math.max(0, 1 - dt * 7);
    this.head.rotation.x = 0.72 * this.graze - 0.26 * this.alert - 0.08 * run
      + (1 - move) * (1 - this.alert) * 0.045 * Math.sin(time * 0.48);
    this.head.rotation.y = (1 - move) * (1 - this.alert) * 0.08 * Math.sin(time * 0.33 + 1.7)
      + this.flinchY;
    this.tail.rotation.z = 0.12 * Math.sin(time * 2.0) * (1 - 0.4 * move);
    this.tail.rotation.x = 0.12 + 0.25 * run;

    for (let i = 0; i < this.ears.length; i++) {
      const side = i === 0 ? 1 : -1;
      this.ears[i].rotation.z = -0.55 * side - 0.16 * side * this.alert
        + side * 0.06 * Math.sin(time * 1.4 + i * 2.1) * (1 - move);
    }
  }

  /** Carcass fold: the heavy steppe bison buckles at the knees and rolls onto its
   *  flank, head and beard settling to the ground. */
  poseDeath(collapse: number, kick: number, sideSign: number): void {
    this.body.position.y = 0;
    this.body.rotation.set(0, 0, 0);
    for (let i = 0; i < this.legs.length; i++) {
      const leg = this.legs[i];
      const fold = (leg.cfg.hind ? 1.35 : -1.05) * collapse;
      const twitch = i === (sideSign > 0 ? 0 : 2) ? kick * 0.5 : 0;
      leg.root.rotation.x = fold + twitch;
      leg.lower.rotation.x = (leg.cfg.hind ? 1.4 : 1.1) * collapse + Math.abs(twitch) * 0.4;
      leg.root.rotation.z = leg.cfg.x > 0 ? 0.16 * collapse : -0.16 * collapse;
    }
    this.head.rotation.x = 0.5 * collapse;
    this.head.rotation.y = 0.4 * collapse * sideSign + kick * 0.2 * sideSign;
  }

  /** Live non-lethal hit: a head jerk away from the impact (heavy beast, small jerk). */
  poseFlinch(amt: number, dirLocalX: number): void {
    this.flinchY = -Math.sign(dirLocalX || 1) * amt * 0.16;
  }
}

export function makeBisonSim(x: number, z: number, yaw: number, phase: number): BisonSim {
  return {
    ...makeCritter(x, z, yaw, BISON_PROFILE.hp, phase, 'GRAZE'),
    mode: 'GRAZE',
    grazeBias: Math.sin(phase * 1.37),
  };
}

export function enterBisonBolt(c: BisonSim): void {
  if (c.mode === 'DEAD') return;
  c.mode = 'BOLT';
  c.modeT = 0;
  c.cd = 8;
}

/**
 * Mode transitions + steering intent for one bison. Bison bunch and drift more
 * than deer: WATCH holds a heavy head-up stare, BOLT runs in a broad group lane.
 * Caller handles sense(), separation, bounds, steering, movement, and rendering.
 */
export function stepBison(c: BisonSim, ctx: BisonStepContext, dt: number, time: number): void {
  if (c.mode === 'DEAD') return;
  c.modeT += dt;
  c.cd -= dt;
  c.dirX = 0;
  c.dirZ = 0;
  c.target01 = 0;
  c.turn = 1.7;

  const d = c.tdist;
  if (c.mode !== 'BOLT' && d < stealthHardPanicRadius(c, BISON_PROFILE.boltRadius)) enterBisonBolt(c);

  if (c.mode === 'GRAZE') {
    if (d < BISON_PROFILE.alertRadius) {
      c.mode = 'WATCH';
      c.modeT = 0;
      ctx.onAlert?.();
    } else {
      const wander = c.yaw + 0.55 * Math.sin(time * 0.10 + c.phase) + c.grazeBias * 0.18;
      c.dirX = Math.sin(wander);
      c.dirZ = Math.cos(wander);
      const toHerd = Math.hypot(ctx.cx - c.x, ctx.cz - c.z);
      if (toHerd > 34) {
        c.dirX += ((ctx.cx - c.x) / toHerd) * 1.4;
        c.dirZ += ((ctx.cz - c.z) / toHerd) * 1.4;
      }
      c.target01 = 0.05 + 0.035 * Math.sin(time * 0.07 + c.phase * 1.9);
      c.turn = 1.15;
    }
  }

  if (c.mode === 'WATCH') {
    if (d < Infinity) {
      c.dirX = c.tx - c.x;
      c.dirZ = c.tz - c.z;
    }
    c.target01 = 0.02;
    c.turn = 1.25;
    if (d > BISON_PROFILE.alertRadius + 12 && c.modeT > 1.8) c.mode = 'GRAZE';
    else if (c.modeT > 2.4 + 1.1 * c.tstealth
      || d < stealthHardPanicRadius(c, BISON_PROFILE.boltRadius + 5)) enterBisonBolt(c);
  }

  if (c.mode === 'BOLT') {
    const away = Math.atan2(c.fleeX, c.fleeZ);
    const bunchX = ctx.cx - c.x;
    const bunchZ = ctx.cz - c.z;
    const bunchD = Math.hypot(bunchX, bunchZ);
    c.dirX = Math.sin(away + 0.28 * Math.sin(time * 1.3 + c.phase));
    c.dirZ = Math.cos(away + 0.28 * Math.sin(time * 1.3 + c.phase));
    if (bunchD > 18) {
      c.dirX += (bunchX / bunchD) * 0.65;
      c.dirZ += (bunchZ / bunchD) * 0.65;
    }
    c.target01 = 0.86;
    c.turn = 2.35;
    if (d < BISON_PROFILE.alertRadius) c.cd = Math.max(c.cd, 4);
    if (c.cd <= 0 && d > BISON_PROFILE.calmRadius) c.mode = 'GRAZE';
  }
}
