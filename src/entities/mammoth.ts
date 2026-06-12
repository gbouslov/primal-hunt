import * as THREE from 'three';
import {
  loft, makeTube, updateTube, legGeometry, scaleUV, bakeFurLen, bakeTint, type Station,
} from './mammoth-geo';
import {
  FurMaterialSet, addFurShells, makeSkinMaterial, makeIvoryMaterial,
} from './mammoth-fur';
import { addEyeCatch } from './quadruped';

const sstep = THREE.MathUtils.smoothstep;

// Silhouette: high shoulder hump, back sloping to lower hindquarters. +Z = forward.
const TORSO: Station[] = [
  { z: 1.55, y: 2.40, rx: 0.30, ry: 0.38 },
  { z: 1.35, y: 2.38, rx: 0.62, ry: 0.80 },
  { z: 1.05, y: 2.32, rx: 0.88, ry: 1.06 },
  { z: 0.60, y: 2.30, rx: 1.00, ry: 1.16 }, // hump apex (top ~3.46 m)
  { z: 0.05, y: 2.20, rx: 1.05, ry: 1.04 },
  { z: -0.65, y: 2.14, rx: 1.00, ry: 1.00 },
  { z: -1.25, y: 2.08, rx: 0.86, ry: 0.86 },
  { z: -1.70, y: 2.02, rx: 0.62, ry: 0.66 },
  { z: -1.98, y: 1.98, rx: 0.30, ry: 0.34 },
];
// Head local (pivot = neck base): domed crown, face dropping to the trunk root.
const HEAD: Station[] = [
  { z: -0.15, y: 0.10, rx: 0.22, ry: 0.26 },
  { z: 0.10, y: 0.22, rx: 0.46, ry: 0.55 },
  { z: 0.42, y: 0.28, rx: 0.52, ry: 0.56 }, // dome apex
  { z: 0.72, y: 0.18, rx: 0.46, ry: 0.50 },
  { z: 0.98, y: -0.02, rx: 0.37, ry: 0.42 },
  { z: 1.16, y: -0.24, rx: 0.30, ry: 0.32 },
  { z: 1.28, y: -0.42, rx: 0.22, ry: 0.24 },
  { z: 1.34, y: -0.52, rx: 0.12, ry: 0.13 },
];
const HEAD_PIVOT = new THREE.Vector3(0, 2.62, 1.45);

const TRUNK_REST = [
  new THREE.Vector3(0, -0.30, 1.10),
  new THREE.Vector3(0, -0.72, 1.38),
  new THREE.Vector3(0, -1.30, 1.50),
  new THREE.Vector3(0, -1.85, 1.42),
  new THREE.Vector3(0, -2.30, 1.18),
];
const TRUNK_CURL = [
  TRUNK_REST[0],
  new THREE.Vector3(0, -0.70, 1.44),
  new THREE.Vector3(0, -1.10, 1.60),
  new THREE.Vector3(0, -0.95, 1.75),
  new THREE.Vector3(0, -0.95, 1.30), // tip tucked toward mouth
];
const TRUNK_W = [0, 0.15, 0.55, 0.85, 1];
const trunkRadius = (t: number): number =>
  THREE.MathUtils.lerp(0.28, 0.08, Math.pow(t, 0.85));

const TUSK = [
  new THREE.Vector3(0.24, -0.42, 1.10),
  new THREE.Vector3(0.38, -0.92, 1.42),
  new THREE.Vector3(0.52, -1.30, 1.88),
  new THREE.Vector3(0.50, -1.10, 2.38), // out + down, then sweeping up
  new THREE.Vector3(0.34, -0.62, 2.62),
  new THREE.Vector3(0.20, -0.30, 2.60), // tips curl up and inward (spiral)
];
const tuskRadius = (t: number): number => 0.13 * (1 - 0.8 * t);

const TAIL = [
  new THREE.Vector3(0, 0, 0),
  new THREE.Vector3(0, -0.35, -0.30),
  new THREE.Vector3(0, -0.85, -0.38),
  new THREE.Vector3(0, -1.25, -0.30),
];

interface LegCfg { x: number; y: number; z: number; up: number; lo: number; hind: boolean; ph: number; }
const LEGS: LegCfg[] = [ // diagonal pairs: FL+HR in phase, FR+HL opposite
  { x: 0.55, y: 2.15, z: 1.05, up: 1.08, lo: 1.07, hind: false, ph: 0 },
  { x: -0.55, y: 2.15, z: 1.05, up: 1.08, lo: 1.07, hind: false, ph: Math.PI },
  { x: 0.52, y: 2.02, z: -1.30, up: 0.98, lo: 1.04, hind: true, ph: Math.PI },
  { x: -0.52, y: 2.02, z: -1.30, up: 0.98, lo: 1.04, hind: true, ph: 0 },
];

interface Leg { root: THREE.Group; lower: THREE.Group; cfg: LegCfg; }

/**
 * Procedural woolly mammoth, ~3.2 m at the shoulder. Group origin sits at
 * ground level between the feet; +Z is the facing direction. Articulated via
 * group hierarchy (no skeleton): body bob/sway, head, trunk spline, 4x2 leg
 * segments, ears, tail. Call update() every frame.
 */
export class Mammoth {
  static readonly HEIGHT = 3.2;
  readonly group = new THREE.Group();

  private body = new THREE.Group();
  private torso: THREE.Mesh;
  private head = new THREE.Group();
  private ears: THREE.Group[] = [];
  private tail = new THREE.Group();
  private legs: Leg[] = [];
  private trunkGeo: THREE.BufferGeometry;
  private trunkCurve: THREE.CatmullRomCurve3;
  private trunkPts: THREE.Vector3[];
  private fur: FurMaterialSet;
  private phase = 0;
  private curl = 0;

  constructor(fur?: FurMaterialSet) {
    this.fur = fur ?? new FurMaterialSet(10);
    const skin = makeSkinMaterial();
    const ivory = makeIvoryMaterial();
    this.group.add(this.body);

    const torsoGeo = loft(TORSO, 56, 64, 10, 5);
    bakeFurLen(torsoGeo, (x, y, z) => {
      const skirt = THREE.MathUtils.clamp((2.25 - y) / 1.1, 0, 1); // long belly/flank skirt
      const shoulder = sstep(y, 2.7, 3.2) * sstep(z, -0.2, 0.9) * 0.06; // shaggy hump
      return 0.13 + 0.24 * skirt + shoulder + 0.04 * Math.abs(x);
    });
    bakeTint(torsoGeo, (x, y, _z, c) => {
      const ao = 1 - 0.24 * sstep(1.9 - y, 0, 0.9); // under-belly occlusion
      const dorsal = 1 - 0.18 * sstep(y, 2.9, 3.35) * (1 - sstep(Math.abs(x), 0.35, 0.75));
      c.setRGB(ao * dorsal, ao * dorsal, ao * dorsal * 0.97);
    });
    this.torso = this.furMesh(torsoGeo, skin, this.body, 1);

    this.head.position.copy(HEAD_PIVOT);
    this.body.add(this.head);
    const headGeo = loft(HEAD, 32, 48, 6, 3);
    bakeFurLen(headGeo, (_x, y, z) => {
      const crown = sstep(y, 0.1, 0.4) * 0.10; // shaggy crown dome
      const chin = sstep(-y, 0.2, 0.45) * 0.05;
      return (0.09 + crown + chin) * (1 - sstep(z, 1.0, 1.3) * 0.5);
    });
    bakeTint(headGeo, (_x, y, z, c) => { // face lightens toward the trunk root
      const lift = 1.06 + 0.08 * sstep(z, 0.6, 1.3);
      c.setScalar(lift * (1 - 0.12 * sstep(-y, 0.25, 0.5)));
    });
    this.furMesh(headGeo, skin, this.head, 1);
    this.buildFace(skin, ivory);

    this.tail.position.set(0, 2.55, -1.95);
    this.body.add(this.tail);
    const tailGeo = makeTube(16, 8, 2, 2);
    updateTube(tailGeo, new THREE.CatmullRomCurve3(TAIL), (t) => THREE.MathUtils.lerp(0.10, 0.035, t));
    bakeTint(tailGeo, (_x, _y, _z, c) => c.setScalar(0.92));
    const tailMesh = new THREE.Mesh(tailGeo, skin);
    tailMesh.castShadow = true;
    this.tail.add(tailMesh);
    const tuftGeo = new THREE.ConeGeometry(0.07, 0.4, 8);
    bakeTint(tuftGeo, (_x, _y, _z, c) => c.setScalar(0.78)); // dark tail tuft
    const tuft = new THREE.Mesh(tuftGeo, skin);
    tuft.position.set(0, -1.42, -0.28);
    tuft.rotation.x = Math.PI;
    this.tail.add(tuft);

    for (const cfg of LEGS) this.buildLeg(cfg, skin);

    // animatable trunk: control points are mutated in place each update
    this.trunkPts = TRUNK_REST.map((p) => p.clone());
    this.trunkCurve = new THREE.CatmullRomCurve3(this.trunkPts);
    this.trunkGeo = makeTube(36, 12, 3, 4);
    bakeFurLen(this.trunkGeo, () => 0.045);
    bakeTint(this.trunkGeo, (_x, _y, _z, c) => c.setScalar(1.12)); // lighter trunk
    updateTube(this.trunkGeo, this.trunkCurve, trunkRadius);
    const trunk = new THREE.Mesh(this.trunkGeo, skin);
    trunk.castShadow = true;
    this.head.add(trunk);
    addFurShells(trunk, this.fur, 3);
  }

  private furMesh(
    geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D, stride: number,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    parent.add(mesh);
    addFurShells(mesh, this.fur, stride);
    return mesh;
  }

  private buildFace(skin: THREE.Material, ivory: THREE.Material): void {
    const earGeo = new THREE.SphereGeometry(0.5, 18, 12);
    earGeo.scale(0.14, 0.6, 0.5);
    earGeo.translate(0, -0.2, -0.1);
    bakeTint(earGeo, (_x, _y, _z, c) => c.setScalar(0.94));
    const eyeGeo = new THREE.SphereGeometry(0.055, 10, 8);
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x1a120c, roughness: 0.25 });
    const tuskGeo = { left: makeTube(56, 12, 1, 6), right: makeTube(56, 12, 1, 6) };
    updateTube(tuskGeo.right, new THREE.CatmullRomCurve3(TUSK), tuskRadius);
    updateTube(tuskGeo.left, new THREE.CatmullRomCurve3(
      TUSK.map((p) => new THREE.Vector3(-p.x, p.y, p.z)),
    ), tuskRadius);
    for (const side of [1, -1]) {
      const earPivot = new THREE.Group();
      earPivot.position.set(0.5 * side, 0.3, 0.35);
      earPivot.rotation.set(0, -0.55 * side, 0.2 * side);
      earPivot.add(new THREE.Mesh(earGeo, skin));
      this.head.add(earPivot);
      this.ears.push(earPivot);
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(0.45 * side, 0.05, 0.8); // proud of hull so it reads through fur
      addEyeCatch(eye, 0.055);
      this.head.add(eye);
      const tusk = new THREE.Mesh(side > 0 ? tuskGeo.right : tuskGeo.left, ivory);
      tusk.castShadow = true;
      this.head.add(tusk);
    }
  }

  private buildLeg(cfg: LegCfg, skin: THREE.Material): void {
    const root = new THREE.Group();
    root.position.set(cfg.x, cfg.y, cfg.z);
    this.group.add(root); // legs hang off the root so feet stay planted under body bob
    const slim = cfg.hind ? 0.9 : 1;
    const upGeo = legGeometry(0.34 * slim, 0.27 * slim, cfg.up, false);
    scaleUV(upGeo, 3, 1.5);
    bakeFurLen(upGeo, (_x, y) => 0.05 + 0.07 * THREE.MathUtils.clamp(1 + y / cfg.up, 0, 1));
    bakeTint(upGeo, (x, y, _z, c) => { // hip-crease + inner-leg occlusion
      const top = THREE.MathUtils.clamp(1 + y / cfg.up, 0, 1);
      const inner = THREE.MathUtils.clamp((-x * Math.sign(cfg.x)) / 0.3, 0, 1);
      c.setScalar(1 - 0.2 * top - 0.08 * inner);
    });
    this.furMesh(upGeo, skin, root, 2);
    const lower = new THREE.Group();
    lower.position.y = -cfg.up;
    root.add(lower);
    const loGeo = legGeometry(0.25 * slim, 0.21 * slim, cfg.lo, true);
    bakeTint(loGeo, (_x, _y, _z, c) => c.setScalar(0.96));
    const loMesh = new THREE.Mesh(loGeo, skin);
    loMesh.castShadow = true;
    lower.add(loMesh);
    this.legs.push({ root, lower, cfg });
  }

  /**
   * @param speed01 0 = idle, ~0.3 walk, 1 = full charge. Drives gait frequency
   *   and amplitude; the caller moves/turns `group` itself.
   * @param trunkCurl 0 = hanging, 1 = fully curled to mouth (smoothed inside).
   */
  update(dt: number, time: number, speed01: number, trunkCurl = 0): void {
    const s = THREE.MathUtils.clamp(speed01, 0, 1);
    const move = THREE.MathUtils.smoothstep(s, 0.02, 0.15);
    const run = THREE.MathUtils.smoothstep(s, 0.45, 0.95);
    this.phase += dt * Math.PI * 2 * (0.5 + 0.7 * run) * move;
    const ph = this.phase;

    const swing = move * (0.30 + 0.22 * run);
    const knee = move * (0.45 + 0.30 * run);
    for (const leg of this.legs) {
      const p = ph + leg.cfg.ph;
      const f = leg.cfg.hind ? 0.85 : 1;
      leg.root.rotation.x = -Math.sin(p) * swing * f;
      leg.lower.rotation.x = Math.max(0, Math.cos(p)) * knee * (leg.cfg.hind ? 0.7 : 1);
    }

    // weight: vertical bob at 2x stride, lateral sway at stride, run pitch
    this.body.position.y = move * (0.04 + 0.05 * run) * Math.sin(ph * 2 + 0.6);
    this.body.rotation.z = move * 0.035 * Math.sin(ph) + (1 - move) * 0.012 * Math.sin(time * 0.45);
    this.body.rotation.x = run * 0.05;
    const breathe = 1 + 0.012 * Math.sin(time * 0.9) * (1 - 0.5 * move);
    this.torso.scale.set(breathe, breathe, 1);

    this.head.rotation.x = 0.06 + move * 0.05 * Math.sin(ph * 2) + run * 0.16
      + (1 - move) * 0.02 * Math.sin(time * 0.7);
    this.head.rotation.y = move * 0.04 * Math.sin(ph) + (1 - move) * 0.05 * Math.sin(time * 0.5);

    for (let i = 0; i < this.ears.length; i++) {
      const side = i === 0 ? 1 : -1;
      this.ears[i].rotation.y = -0.55 * side
        + side * 0.12 * Math.sin(time * 1.1 + i * 2.1) * (1 - 0.5 * move) + side * 0.1 * run;
    }
    this.tail.rotation.z = 0.22 * Math.sin(time * 1.3) + move * 0.18 * Math.sin(ph);
    this.tail.rotation.x = -0.1 + run * 0.25;

    const targetCurl = THREE.MathUtils.clamp(trunkCurl + run * 0.35, 0, 1);
    this.curl += (targetCurl - this.curl) * Math.min(1, dt * 5);
    for (let k = 0; k < this.trunkPts.length; k++) {
      const p = this.trunkPts[k];
      p.copy(TRUNK_REST[k]).lerp(TRUNK_CURL[k], this.curl * TRUNK_W[k]);
      p.x += TRUNK_W[k] * (Math.sin(time * 0.8 + k * 0.9) * 0.09 * (1 - 0.6 * move)
        + Math.sin(ph) * 0.06 * move);
    }
    updateTube(this.trunkGeo, this.trunkCurve, trunkRadius);

    this.fur.setTime(time);
  }
}
