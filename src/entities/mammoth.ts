import * as THREE from 'three';
import {
  loft, makeTube, updateTube, legGeometry, scaleUV, bakeFurLen, bakeTint,
} from './mammoth-geo';
import {
  FurMaterialSet, addFurShells, makeSkinMaterial, makeIvoryMaterial, makeWoundMaterial,
} from './mammoth-fur';
import { addEyeCatch } from './quadruped';
import {
  TORSO, HEAD, HEAD_PIVOT, TRUNK_REST, TRUNK_CURL, TRUNK_W, trunkRadius,
  TUSK, tuskRadius, TAIL, LEGS, type LegCfg,
} from './mammoth-rig';

const sstep = THREE.MathUtils.smoothstep;

interface Leg {
  root: THREE.Group;
  lower: THREE.Group;
  cfg: LegCfg;
  planted: boolean; // gait-cycle stance flag, for footfall edge detection
}

/** Per-foot plant report: world position of the foot + which leg, heavy flag. */
export interface Footfall { x: number; y: number; z: number; index: number; hind: boolean; }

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
  private headSway = 0; // smoothed head yaw the trunk lags behind
  private trunkLag = 0; // trunk base x-offset, momentum-lagged from headSway
  private limp = 0; // 0 = sound, 1 = full wounded limp (right side shortened)
  private aggro = 0; // 0 = calm, 1 = charging head-low/tusks-forward pose
  private alertLook = 0; // -1..1 head turn toward a threat when alerted
  private alertUp = 0; // 0..1 ears-up / head-raised alert blend
  private dead = false; // carcass: gait frozen, setDeathStage drives the fold
  private onFoot?: (f: Footfall) => void;
  private readonly _foot = new THREE.Vector3();
  private wound!: THREE.Mesh; // matted blood patch, opacity driven by limp
  // Idle weight-shift: slow lateral sway + occasional hind-foot unweight. Deterministic.
  private shiftPhase = 0; // driven by member index in herd.ts; set post-construction
  private hindUnweight = 0; // 0..1 blend for the unweighted hind foot lift
  private hindUnwPhase = 0; // phase for the small puff trigger gate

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

    // dark matted blood-soaked patch on the right flank, faded in when wounded
    const woundGeo = new THREE.SphereGeometry(0.55, 14, 10).scale(0.5, 0.7, 0.9);
    this.wound = new THREE.Mesh(woundGeo, makeWoundMaterial()); // wet clotted blood read (fur-detail)
    this.wound.position.set(0.95, 2.2, -0.3);
    this.wound.renderOrder = 2;
    this.body.add(this.wound);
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
    bakeFurLen(upGeo, (_x, y) => {
      // more fur at the thigh (top, y near 0) tapering toward knee junction below
      const top = THREE.MathUtils.clamp(1 + y / cfg.up, 0, 1); // 1 at top, 0 at knee
      return 0.06 + 0.10 * top; // shaggy thigh → less shaggy knee
    });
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
    scaleUV(loGeo, 3, 1.5);
    bakeFurLen(loGeo, (_x, y) => {
      // shaggy at the thigh-shin junction (y=0), tapers to near-zero at the hoof
      const shaft = THREE.MathUtils.clamp(1 + y / (cfg.lo * 0.72), 0, 1);
      return 0.09 * shaft;
    });
    bakeTint(loGeo, (x, y, _z, c) => {
      // gradual darkening toward the hoof; inner-face occlusion; hoof near-black
      const shaft = THREE.MathUtils.clamp(1 + y / (cfg.lo * 0.72), 0, 1);
      const inner = THREE.MathUtils.clamp((-x * Math.sign(cfg.x)) / 0.25, 0, 1);
      c.setScalar((0.55 + 0.40 * shaft) * (1 - 0.06 * inner));
    });
    this.furMesh(loGeo, skin, lower, 3);
    this.legs.push({ root, lower, cfg, planted: true });
  }

  /** Register a per-foot-plant callback (herd forwards it to puffs + net event). */
  onFootfall(cb: (f: Footfall) => void): void {
    this.onFoot = cb;
  }

  /**
   * Seeds the idle weight-shift phase so herd members don't sway in unison.
   * Call once after construction: `mammoth.setMemberIndex(i)`.
   * Deterministic from index — safe in MP (no RNG per frame).
   */
  setMemberIndex(idx: number): void {
    this.shiftPhase = idx * 2.399; // irrational offset (golden angle proxy) spreads the herd
  }

  /**
   * Pose/state blend targets, smoothed inside update().
   * @param limp 0 sound, 1 fully wounded (right-side step shortened — visible drag).
   * @param aggro 0 calm, 1 charging (head low, tusks forward, hunched).
   * @param alertLook -1..1 head turn toward threat; alertUp 0..1 ears-up startle.
   */
  setPose(limp: number, aggro: number, alertLook: number, alertUp: number): void {
    this.limp = limp;
    this.aggro = aggro;
    this.alertLook = alertLook;
    this.alertUp = alertUp;
  }

  /**
   * Staged collapse pose (driven by mammoth-death.foldDeath, deterministic from
   * deadT). Overrides the living gait: legs fold/give, trunk flops with momentum
   * lag toward the gravity side, body slumps. Sets `dead` so update() freezes gait.
   * @param stagger 0..1 entry lurch  @param buckle 0..1 front-fold/hind-give
   * @param topple 0..1 sideways fall  @param settle 0..1 post-impact stillness
   * @param sign topple direction (-1 | +1)  @param t seconds since death.
   */
  setDeathStage(
    stagger: number, buckle: number, topple: number, settle: number,
    sign: number, t: number, wasMoving: boolean,
  ): void {
    this.dead = true;
    const calm = 1 - settle * 0.7; // motion damps as it settles still

    // legs: front knees buckle first, hind give a beat later. Once toppling the legs
    // go LIMP — down-side (the way it falls) tucks loosely under the barrel, up-side
    // relaxes out and slightly up, knees slack. Kept leg-readable (not balled up).
    for (let i = 0; i < this.legs.length; i++) {
      const leg = this.legs[i];
      const right = leg.cfg.x < 0; // RF/RH
      const give = leg.cfg.hind ? buckle * sstep(buckle, 0.35, 1) : buckle; // hind lag
      const downSide = right === (sign < 0); // the side it topples onto
      // hip buckle (forward) during buckle; eases off as it topples so legs hang limp.
      const buckleFold = give * 0.55 * (1 - topple * 0.6);
      // splay the hip sideways once toppling: down-side inward/under, up-side outward.
      const splay = topple * (downSide ? 0.5 : -0.6);
      leg.root.rotation.x = buckleFold + (wasMoving ? stagger * 0.08 * Math.sin(t * 14 + i) : 0);
      leg.root.rotation.z = (splay + topple * 0.15 * (right ? -1 : 1)) * (right ? -1 : 1);
      // knee: slack bend, deeper on the buckle, relaxing as it lies still.
      leg.lower.rotation.x = (0.25 + 0.5 * give + topple * 0.3) * (leg.cfg.hind ? 0.8 : 1);
    }

    // body slump: sinks on its supports as the legs go, settles to rest.
    this.body.position.y = -0.04 - buckle * 0.10 - topple * 0.06;
    this.body.rotation.z = topple * 0.05 * sign;
    this.body.rotation.x = buckle * 0.06;
    this.torso.scale.set(1, 1, 1);

    // head drops on death; as the body ROLLS, the head lolls to the SIDE (yaw) rather
    // than driving further down — easing the nose-down off so the face doesn't plant.
    this.head.rotation.x = 0.06 + stagger * 0.18 + buckle * 0.30 - topple * 0.12;
    this.head.rotation.z = -sign * topple * 0.35; // head tips toward the ground side
    this.headSway += (sign * (0.25 + topple * 0.6) * calm - this.headSway) * 0.18;
    this.head.rotation.y = this.headSway;

    // trunk goes LIMP with momentum lag — droops and sways late, settling slack.
    // Small lateral lag (sign-biased) reads as floppy weight; the body roll carries
    // it to the ground, so we only add a gentle droop + a decaying death wobble.
    const flopTarget = (stagger * 0.15 + buckle * 0.28 + topple * 0.34) * sign;
    this.trunkLag += (flopTarget - this.trunkLag) * 0.1; // heavy lag = floppy momentum
    const swing = Math.exp(-settle * 3) * Math.sin(t * 5) * 0.08 * (buckle + topple); // dying wobble
    for (let k = 0; k < this.trunkPts.length; k++) {
      const p = this.trunkPts[k];
      p.copy(TRUNK_REST[k]);
      p.x += TRUNK_W[k] * (this.trunkLag + swing); // lower segments swing wider/later
      p.y -= TRUNK_W[k] * (buckle * 0.3 + topple * 0.55); // goes slack, hangs toward the dirt
      p.z -= TRUNK_W[k] * topple * 0.2; // tip curls under as it loses all tension
    }
    updateTube(this.trunkGeo, this.trunkCurve, trunkRadius);

    // ears flop, tail goes limp, wound darkens (it died wounded or not — show blood).
    for (let i = 0; i < this.ears.length; i++) {
      const s = i === 0 ? 1 : -1;
      this.ears[i].rotation.y = -0.55 * s - topple * 0.3 * s;
      this.ears[i].rotation.x = topple * 0.4;
    }
    this.tail.rotation.z = sign * topple * 0.5;
    this.tail.rotation.x = -0.1 + topple * 0.3;
    (this.wound.material as THREE.MeshStandardMaterial).opacity = Math.max(0.55, this.limp) * 0.85;
  }

  /** World position of the trunk tip — breath vapor jets from here. */
  trunkTip(out: THREE.Vector3): THREE.Vector3 {
    const tip = this.trunkPts[this.trunkPts.length - 1];
    return out.copy(tip).applyMatrix4(this.head.matrixWorld);
  }

  /**
   * @param speed01 0 = idle, ~0.3 walk, 1 = full charge. Drives gait frequency
   *   and amplitude; the caller moves/turns `group` itself.
   * @param trunkCurl 0 = hanging, 1 = fully curled to mouth (smoothed inside).
   */
  update(dt: number, time: number, speed01: number, trunkCurl = 0): void {
    if (this.dead) { this.fur.setTime(time); return; } // carcass pose owned by setDeathStage
    const s = THREE.MathUtils.clamp(speed01, 0, 1);
    const move = THREE.MathUtils.smoothstep(s, 0.02, 0.15);
    const run = THREE.MathUtils.smoothstep(s, 0.45, 0.95);
    const idle = 1 - move; // 1 when fully stopped, 0 when moving
    // SLOW cadence: a 3.5 m animal plods. Frequency scales with speed but stays low.
    this.phase += dt * Math.PI * 2 * (0.42 + 0.62 * run) * move;
    const ph = this.phase;
    // Idle weight-shift: slow 6 s lateral sway cycle (phase seeded per member).
    this.shiftPhase += dt * (Math.PI * 2 / 6.0); // 6 s period
    const shiftSin = Math.sin(this.shiftPhase); // −1..1 over 6 s
    // Hind-foot unweight: the raised-foot phase peaks when shiftSin ≈ +1 (shifted right)
    // or ≈ -1 (shifted left). We gate on |shiftSin| > 0.82 to catch the peak on each side.
    const unweightTarget = idle * THREE.MathUtils.smoothstep(Math.abs(shiftSin), 0.82, 0.98);
    this.hindUnweight += (unweightTarget - this.hindUnweight) * Math.min(1, dt * 2.5);

    const swing = move * (0.32 + 0.24 * run);
    const knee = move * (0.45 + 0.30 * run);
    for (let i = 0; i < this.legs.length; i++) {
      const leg = this.legs[i];
      const right = leg.cfg.x < 0;
      // wounded limp: shorten the swing of the right legs (visible drag/hitch)
      const limpF = right ? 1 - this.limp * 0.6 : 1;
      const p = ph + leg.cfg.ph;
      const f = leg.cfg.hind ? 0.85 : 1;
      leg.root.rotation.x = -Math.sin(p) * swing * f * limpF;
      leg.lower.rotation.x = Math.max(0, Math.cos(p)) * knee * (leg.cfg.hind ? 0.7 : 1) * limpF;

      // Idle hind-foot unweight: when the body leans, the unloaded hind leg lifts slightly.
      // shiftSin > 0 = leaning +Z axis (right in local), unweights the opposite (left x>0) hind.
      if (leg.cfg.hind && idle > 0.05) {
        // Which side is unweighted: body leans toward +x (shiftSin > 0) → left hind (x>0) unweights.
        const isUnweightedSide = (leg.cfg.x > 0) === (shiftSin > 0);
        if (isUnweightedSide) {
          // tiny lift: backward hip rotation + small knee bend
          leg.root.rotation.x += this.hindUnweight * (-0.06);
          leg.lower.rotation.x += this.hindUnweight * 0.09;
        }
      }

      // footfall edge: foot plants as sin(p) crosses 0 going positive (swings back)
      const planted = Math.sin(p) > 0;
      if (planted && !leg.planted && move > 0.05 && this.onFoot) {
        leg.root.getWorldPosition(this._foot);
        this._foot.y -= leg.cfg.up + leg.cfg.lo - 0.1; // descend to the foot pad
        this.onFoot({ x: this._foot.x, y: this._foot.y, z: this._foot.z, index: i, hind: leg.cfg.hind });
      }
      leg.planted = planted;
    }

    // weight: vertical bob at 2x stride, lateral sway at stride, charge/run pitch.
    // Each footfall plants a beat — the body dips on the down-phase (heavier read).
    // Idle weight-shift: a ~2 cm lateral lean over 6 s, + tiny vertical settle on the weighted side.
    const idleShiftZ = idle * 0.022 * shiftSin; // lateral lean ~2 cm peak
    const idleShiftY = idle * 0.008 * Math.abs(shiftSin); // slight sink on both weight sides
    this.body.position.y = move * (0.05 + 0.06 * run) * Math.sin(ph * 2 + 0.6) - move * 0.02 - idleShiftY;
    this.body.rotation.z = move * 0.045 * Math.sin(ph) + (1 - move) * 0.012 * Math.sin(time * 0.45)
      + idleShiftZ; // idle roll follows the weight shift
    this.body.rotation.x = run * 0.05 + this.aggro * 0.12 + move * 0.02 * Math.sin(ph * 2);
    const breathe = 1 + 0.012 * Math.sin(time * 0.9) * (1 - 0.5 * move);
    this.torso.scale.set(breathe, breathe, 1);

    // head sway leads; trunk momentum LAGS the sway (follows with delay).
    const swayTarget = move * 0.05 * Math.sin(ph) + (1 - move) * 0.05 * Math.sin(time * 0.5)
      + this.alertLook * 0.5; // turn toward a threat when alerted
    this.headSway += (swayTarget - this.headSway) * Math.min(1, dt * 6);
    this.trunkLag += (this.headSway - this.trunkLag) * Math.min(1, dt * 3); // delayed follow

    // alert = head/ears UP; charge = head LOW + tusks forward (negative pitch dips face).
    const headBase = 0.06 - this.alertUp * 0.22 - this.aggro * 0.34;
    this.head.rotation.x = headBase + move * 0.05 * Math.sin(ph * 2) + run * 0.12
      + (1 - move) * 0.02 * Math.sin(time * 0.7);
    this.head.rotation.y = this.headSway;

    for (let i = 0; i < this.ears.length; i++) {
      const side = i === 0 ? 1 : -1;
      // idle flap; alert pins them forward+up; charge flattens them back.
      this.ears[i].rotation.y = -0.55 * side + this.alertUp * 0.35 * side - this.aggro * 0.3 * side
        + side * 0.14 * Math.sin(time * 1.1 + i * 2.1) * (1 - 0.5 * move) * (1 - this.alertUp);
      this.ears[i].rotation.x = this.alertUp * 0.2;
    }
    this.tail.rotation.z = 0.22 * Math.sin(time * 1.3) + move * 0.20 * Math.sin(ph);
    this.tail.rotation.x = -0.1 + run * 0.25 + this.aggro * 0.3;

    const targetCurl = THREE.MathUtils.clamp(trunkCurl + run * 0.3 + this.aggro * 0.2, 0, 1);
    this.curl += (targetCurl - this.curl) * Math.min(1, dt * 5);
    for (let k = 0; k < this.trunkPts.length; k++) {
      const p = this.trunkPts[k];
      p.copy(TRUNK_REST[k]).lerp(TRUNK_CURL[k], this.curl * TRUNK_W[k]);
      // momentum lag: lower trunk segments swing wider and later than the head.
      p.x += TRUNK_W[k] * (this.trunkLag * 1.4
        + Math.sin(time * 0.8 + k * 0.9) * 0.09 * (1 - 0.6 * move)
        + Math.sin(ph - k * 0.5) * 0.07 * move); // phase-delayed sway down the trunk
    }
    updateTube(this.trunkGeo, this.trunkCurve, trunkRadius);

    (this.wound.material as THREE.MeshStandardMaterial).opacity = THREE.MathUtils.clamp(this.limp, 0, 1) * 0.85;

    this.fur.setTime(time);
  }
}
