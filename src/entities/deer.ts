import * as THREE from 'three';
import { loft, makeTube, updateTube, scaleUV, bakeTint, type Station } from './mammoth-geo';
import { addEyeCatch, addRuff, makeCoat, slimLeg, stealthHardPanicRadius, type Critter } from './quadruped';
import type { DeathPosable } from './quadruped-gait';
import { mulberry32 } from '../core/rng';

// Megaloceros giganteus (giant elk) — ~2.1 m at the withers; males carry huge
// palmate antlers. Same conventions as Mammoth: origin at ground level between
// the feet, +Z forward, pure Group-hierarchy articulation, no skeleton.
// Deep-chested giant deer: a pronounced withers hump over the shoulders, a back
// that slopes DOWN toward a powerful haunch, then tucks to the tail. The hump +
// slope is the silhouette read (currently a smooth egg).
const TORSO: Station[] = [
  { z: 1.02, y: 1.52, rx: 0.15, ry: 0.20 },
  { z: 0.84, y: 1.58, rx: 0.29, ry: 0.40 },
  { z: 0.52, y: 1.70, rx: 0.34, ry: 0.50 }, // SHOULDER HUMP — peak of the withers
  { z: 0.18, y: 1.58, rx: 0.34, ry: 0.46 }, // back dips behind the hump
  { z: -0.28, y: 1.50, rx: 0.33, ry: 0.42 },
  { z: -0.66, y: 1.52, rx: 0.34, ry: 0.42 }, // HAUNCH swells out over the hind legs
  { z: -0.98, y: 1.47, rx: 0.24, ry: 0.32 },
  { z: -1.16, y: 1.44, rx: 0.10, ry: 0.16 },
];
// Neck + head as one loft, pivot at the chest so the whole neck raises/stretches.
const NECK: Station[] = [
  { z: -0.12, y: -0.12, rx: 0.13, ry: 0.19 },
  { z: 0.10, y: 0.20, rx: 0.12, ry: 0.16 },
  { z: 0.28, y: 0.50, rx: 0.105, ry: 0.13 },
  { z: 0.45, y: 0.68, rx: 0.10, ry: 0.115 }, // skull
  { z: 0.72, y: 0.60, rx: 0.062, ry: 0.075 },
  { z: 0.88, y: 0.52, rx: 0.035, ry: 0.04 }, // muzzle
];
const NECK_PIVOT = new THREE.Vector3(0, 1.62, 0.92);

// Real Megaloceros: a short pedicle off the crown, then the beam sweeps strongly
// OUT and BACK (−z) while rising, flaring into a broad palm raked backward. The
// ~3.5 m span makes it majestic in silhouette from front AND side. Beam = right
// side (neck-local), mirrored for left. z runs +forward; tips pull well behind.
const BEAM = [
  new THREE.Vector3(0.06, 0.70, 0.30),
  new THREE.Vector3(0.30, 0.86, 0.14),
  new THREE.Vector3(0.66, 1.00, -0.06),
  new THREE.Vector3(1.02, 1.18, -0.30),
  new THREE.Vector3(1.34, 1.40, -0.46), // into the palm root, swept back
];
const beamRadius = (t: number): number => 0.058 * (1 - 0.62 * t);

interface LegCfg { x: number; z: number; up: number; lo: number; wph: number; rph: number; hind: boolean }
const LEGS: LegCfg[] = [ // wph = 4-beat walk phase, rph = bounding-gallop phase
  { x: 0.24, z: 0.60, up: 0.70, lo: 0.82, wph: Math.PI * 0.5, rph: 0, hind: false },
  { x: -0.24, z: 0.60, up: 0.70, lo: 0.82, wph: Math.PI * 1.5, rph: 0.35, hind: false },
  { x: 0.25, z: -0.82, up: 0.74, lo: 0.76, wph: 0, rph: Math.PI, hind: true },
  { x: -0.25, z: -0.82, up: 0.74, lo: 0.76, wph: Math.PI, rph: Math.PI + 0.35, hind: true },
];
const LEG_Y = 1.52;
const clamp = THREE.MathUtils.clamp;
const sstep = THREE.MathUtils.smoothstep;

let antlerMat: THREE.MeshStandardMaterial | null = null;

/** Bone-ivory antler material: brown grain wash at the roots (v=0), pale tips. */
function makeAntlerMaterial(): THREE.MeshStandardMaterial {
  if (antlerMat) return antlerMat;
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, S, 0, 0); // canvas bottom = v0 = root
  grad.addColorStop(0, '#7d5a39');
  grad.addColorStop(0.4, '#b9a685');
  grad.addColorStop(1, '#ded3ba');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);
  const rng = mulberry32(8044);
  ctx.globalAlpha = 0.16; // vertical bone-grain streaks
  for (let i = 0; i < 700; i++) {
    ctx.fillStyle = rng() < 0.5 ? '#6b4f33' : '#e8e0cc';
    ctx.fillRect(Math.floor(rng() * S), Math.floor(rng() * S), 1, 4 + Math.floor(rng() * 14));
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  antlerMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.62, metalness: 0 });
  return antlerMat;
}

interface Leg { root: THREE.Group; lower: THREE.Group; cfg: LegCfg }

export class Deer implements DeathPosable {
  static readonly HEIGHT = 2.1; // shoulder, meters
  readonly group = new THREE.Group();

  private body = new THREE.Group();
  private torso: THREE.Mesh;
  private neck = new THREE.Group();
  private ears: THREE.Group[] = [];
  private tail: THREE.Mesh;
  private legs: Leg[] = [];
  private phase = 0;
  private alert = 0;
  private flinchY = 0; // additive head/neck lateral on a live hit
  // Antler secondary motion: spring-lag on the neck/antler group rotation.
  // The antler mass doesn't snap to the neck target — it lags 80 ms and overshoots
  // slightly on gait impacts (gallop) and death-fall (poseDeath path).
  private antlerLagX = 0; // lagged neck pitch offset (radians)
  private antlerLagY = 0; // lagged neck yaw offset
  private antlerVelX = 0; // spring velocity
  private antlerVelY = 0;

  constructor(male = true) {
    // Winter pelage: grey-brown base; two-tone + markings baked as vertex tints.
    const coat = makeCoat(8011, '#776351', ['#867260', '#695745', '#94826e', '#564838']);
    const sex = male ? 1 : 0.95; // hinds read slightly greyer/flatter
    this.group.add(this.body);
    const torsoGeo = loft(TORSO, 28, 26, 4, 2);
    bakeTint(torsoGeo, (_x, y, z, c) => { // two-tone winter pelage
      const belly = sstep(1.40 - y, 0, 0.34);
      const rump = sstep(-z, 0.55, 1.05) * sstep(y, 1.30, 1.62); // paler rump patch
      const cream = Math.max(belly * 0.8, rump);
      c.setRGB(1 + 0.46 * cream, 1 + 0.44 * cream, 1 + 0.30 * cream);
      // DARK MANTLE over the shoulders/withers: a soft dorsal cape, not a patch.
      const mantle = sstep(z, -0.3, 0.7) * sstep(y, 1.40, 1.78) * (1 - cream);
      c.multiplyScalar((1 - 0.16 * mantle) * sex);
    });
    this.torso = this.shadowMesh(torsoGeo, coat, this.body);
    this.neck.position.copy(NECK_PIVOT);
    this.body.add(this.neck);
    const neckGeo = loft(NECK, 20, 18, 3, 2);
    bakeTint(neckGeo, (_x, y, z, c) => { // dark muzzle, cream throat
      const muzzle = sstep(z, 0.62, 0.86) * sstep(y, 0.4, 0.56);
      const throat = sstep(-y, 0.0, 0.14) * (1 - sstep(z, 0.2, 0.5));
      c.setScalar((1 - 0.3 * muzzle + 0.22 * throat) * sex);
    });
    this.shadowMesh(neckGeo, coat, this.neck);
    // Throat ruff: shaggy winter mane hanging under the neck (alpha-strand shells).
    addRuff(this.neck, 0, -0.06, 0.06, 0.17, 0.20, 0.20, ['#4a3a2c', '#5b4636', '#6f5743']);
    this.buildFace(coat);
    if (male) this.buildAntlers();
    else this.group.scale.setScalar(0.9); // hinds: no antlers, slighter build

    const tailGeo = new THREE.ConeGeometry(0.05, 0.26, 8);
    bakeTint(tailGeo, (_x, _y, _z, c) => c.setRGB(1.3, 1.28, 1.15)); // cream tail
    this.tail = new THREE.Mesh(tailGeo, coat);
    this.tail.position.set(0, 1.52, -1.10);
    this.tail.rotation.x = Math.PI * 0.85;
    this.body.add(this.tail);

    for (const cfg of LEGS) {
      const root = new THREE.Group();
      root.position.set(cfg.x, LEG_Y, cfg.z);
      this.group.add(root); // off the root: feet stay planted under body bob
      const slim = cfg.hind ? 1.08 : 1;
      const upGeo = slimLeg(0.10 * slim, 0.062, cfg.up, true);
      scaleUV(upGeo, 2, 1);
      bakeTint(upGeo, (_x, y, _z, c) =>
        c.setScalar((0.95 - 0.18 * clamp(-y / cfg.up, 0, 1)) * sex)); // legs darken downward
      this.shadowMesh(upGeo, coat, root);
      const lower = new THREE.Group();
      lower.position.y = -cfg.up;
      root.add(lower);
      const loGeo = slimLeg(0.055, 0.038, cfg.lo, false);
      bakeTint(loGeo, (_x, _y, _z, c) => c.setScalar(0.74 * sex)); // dark winter legs
      this.shadowMesh(loGeo, coat, lower);
      this.legs.push({ root, lower, cfg });
    }
  }

  private shadowMesh(g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D): THREE.Mesh {
    if (!g.attributes.color) bakeTint(g, () => {}); // coat needs vertex colors
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }

  private buildFace(coat: THREE.Material): void {
    const earGeo = new THREE.SphereGeometry(0.5, 10, 8);
    earGeo.scale(0.10, 0.30, 0.16);
    earGeo.translate(0, 0.12, 0);
    bakeTint(earGeo, (_x, y, _z, c) => c.setScalar(1 - 0.3 * sstep(y, 0.18, 0.27))); // dark ear rims
    const eyeGeo = new THREE.SphereGeometry(0.035, 8, 6);
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x140e08, roughness: 0.2 });
    for (const side of [1, -1]) {
      const ear = new THREE.Group();
      ear.position.set(0.10 * side, 0.76, 0.36);
      ear.rotation.set(-0.3, 0, 0.7 * side);
      ear.add(new THREE.Mesh(earGeo, coat));
      this.neck.add(ear);
      this.ears.push(ear);
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(0.095 * side, 0.66, 0.55);
      addEyeCatch(eye, 0.035);
      this.neck.add(eye);
    }
  }

  private buildAntlers(): void {
    const bone = makeAntlerMaterial();
    // Broad palmate blade: a thin shovel, longer than tall, leading edge thicker.
    const palmGeo = new THREE.SphereGeometry(1, 14, 9);
    palmGeo.scale(0.50, 0.40, 0.05); // wide shovel, flattened in local z
    bakeTint(palmGeo, (_x, y, _z, c) => // darker grain wash low, pale toward the rim
      c.setScalar(0.82 + 0.22 * sstep(y, -0.1, 0.4)));
    // Curved finger tines — a short tube each so they hook up-and-back like fingers.
    // Built along +Y (up) so they rise off the blade's trailing edge and curl rearward.
    const fingerCurve = (len: number): THREE.BufferGeometry => {
      const g = makeTube(6, 5, 1, 1);
      updateTube(g, new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 0.16 * len, -0.04 * len),
        new THREE.Vector3(0, 0.30 * len, -0.14 * len),
        new THREE.Vector3(0, 0.40 * len, -0.26 * len), // curls back at the tip
      ]), (t) => 0.032 * (1 - 0.74 * t));
      return g;
    };
    const browGeo = new THREE.ConeGeometry(0.032, 0.30, 6);
    browGeo.translate(0, 0.15, 0);
    for (const side of [1, -1] as const) {
      const beamGeo = makeTube(16, 7, 1, 1); // v 0..1 = root->tip for the base-brown wash
      updateTube(beamGeo, new THREE.CatmullRomCurve3(
        BEAM.map((p) => new THREE.Vector3(p.x * side, p.y, p.z)),
      ), beamRadius);
      this.shadowMesh(beamGeo, bone, this.neck);
      // Palm frame at the swept-back beam tip.
      // palmGeo is flat in local Z (±0.05), wide in local X (±0.50), tall in local Y (±0.40).
      // rotation.y ≈ -π/2 maps local X → world -Z (backward): the blade's WIDTH sweeps
      // rearward over the shoulder (shows as a broad slab from the side). The thin local Z
      // maps → world +X (lateral outward), so from directly in front the palm is edge-on
      // and the tines read as a crown fringe rather than flat ovals.
      // rotation.x = 0.36 rakes the top of the blade backward (real Megaloceros silhouette).
      const palm = new THREE.Group();
      palm.position.set(1.32 * side, 1.40, -0.46);
      palm.rotation.set(0.36, (-Math.PI * 0.5 + 0.22) * side, 0);
      this.neck.add(palm);
      const blade = this.shadowMesh(palmGeo, bone, palm);
      // Wide shovel: scale X large (spans backward in world Z), Y short (shallow profile).
      // From side: reads as a broad horizontal slab sweeping back. From front: edge sliver.
      blade.scale.set(1.55, 0.72, 1);
      // 5 finger tines rising from the top rim of the shovel (local y = +0.40*0.72 ≈ 0.29).
      // Span along local X (world backward direction) from inner (forward) to outer (back).
      for (let k = 0; k < 5; k++) {
        const u = k / 4;
        const finger = this.shadowMesh(fingerCurve(0.85 + u * 0.65), bone, palm);
        finger.position.set((-0.50 + u * 1.00) * side, 0.28, 0); // match narrower y scale
        finger.rotation.z = (-0.35 + u * 0.35) * side;
        finger.rotation.x = 0.10;
      }
      const brow = new THREE.Mesh(browGeo, bone); // brow tine forward over the eyes
      brow.position.set(0.12 * side, 0.74, 0.44);
      brow.rotation.set(1.15, 0, 0.28 * side);
      this.neck.add(brow);
    }
  }

  /**
   * Weight-correct Megaloceros gait: WALK (4-beat) → TROT (diagonal couplets) →
   * GALLOP with a real suspension phase (all four feet leave the ground, the body
   * rises and falls, the neck and heavy antlers counter-sway against the bound).
   * @param speed01 0 idle · ~0.18 walk · ~0.5 trot · 1 gallop.
   * @param alert01 1 = head-up frozen stare (ALERT pose), smoothed internally.
   */
  update(dt: number, time: number, speed01: number, alert01 = 0): void {
    const s = clamp(speed01, 0, 1);
    const move = sstep(s, 0.02, 0.1);
    const trot = sstep(s, 0.22, 0.5); // 4-beat walk → diagonal-couplet trot
    const run = sstep(s, 0.55, 0.92); // trot → suspension gallop
    this.flinchY *= Math.max(0, 1 - dt * 7);
    // Cadence climbs with speed; gallop strides are long and powerful, not frantic.
    this.phase += dt * Math.PI * 2 * (1.3 + 0.7 * trot + 1.1 * run) * move;
    const ph = this.phase;
    this.alert += (clamp(alert01, 0, 1) - this.alert) * Math.min(1, dt * 6);

    // Gallop = transverse bound: front pair lead, hind pair gather then drive. We
    // blend each leg's phase from its walk slot to its gallop slot as speed rises.
    const swing = move * (0.40 + 0.18 * trot + 0.40 * run);
    const knee = move * (0.6 + 0.3 * trot + 0.55 * run);
    for (const leg of this.legs) {
      const p = ph + leg.cfg.wph + (leg.cfg.rph - leg.cfg.wph) * run;
      const f = leg.cfg.hind ? 1.08 : 1;
      leg.root.rotation.x = -Math.sin(p) * swing * f;
      // Knee tucks hard on the gather (gallop reach), light flex at the walk.
      leg.lower.rotation.x = Math.max(0, Math.cos(p)) * knee * (leg.cfg.hind ? 0.78 : 1)
        + run * 0.5 * Math.max(0, -Math.sin(p)) * (leg.cfg.hind ? 1 : 0.5);
    }

    // SUSPENSION: at the gallop the whole body rises on the drive beat and drops on
    // the gather — a clear up/down float that reads "airborne" from the stands.
    const suspend = run * 0.22 * Math.max(0, Math.sin(ph + 0.6));
    this.body.position.y = move * 0.02 * Math.sin(ph * 2) * (1 - run)
      + trot * (1 - run) * 0.05 * Math.abs(Math.sin(ph)) + suspend;
    this.body.rotation.x = trot * 0.05 * Math.sin(ph + 1.2) + run * 0.20 * Math.sin(ph + 1.6);
    this.body.rotation.z = move * (1 - trot) * 0.035 * Math.sin(ph); // walk roll only
    const breathe = 1 + 0.015 * Math.sin(time * 1.1) * (1 - 0.6 * move);
    this.torso.scale.set(breathe, breathe, 1);

    // Neck stretches FLAT into the gallop; the heavy head/antlers counter-sway
    // against the body's pitch (lead the bob, pull the opposite way) for real mass.
    const graze = (1 - move) * (1 - this.alert);
    const neckTargetX = -0.5 * this.alert
      + trot * 0.10 * Math.sin(ph * 2 + 1)
      + run * (0.34 - 0.12 * Math.sin(ph + 1.6)) // flat + counter-pitch the suspension
      + graze * (0.10 + 0.06 * Math.sin(time * 0.5)) // idle head-dip graze
      - graze * 0.34 * sstep(Math.sin(time * 0.22), 0.6, 1); // periodic deep graze reach
    const neckTargetY = graze * 0.06 * Math.sin(time * 0.37 + 2)
      + run * 0.05 * Math.sin(ph) + this.flinchY; // antler counter-sway + hit jerk

    // Antler secondary motion: underdamped spring (k=140, d=18) lags behind the neck
    // target ~80 ms at rest; at the gallop the impact impulse causes 1–3° overshoot
    // that rings down in ~0.3 s — reads as antler mass without adding geometry.
    // Clamped to ±0.055 rad so it never becomes floppy.
    const k = 140, damping = 18;
    const errX = neckTargetX - this.antlerLagX;
    const errY = neckTargetY - this.antlerLagY;
    this.antlerVelX += (errX * k - this.antlerVelX * damping) * dt;
    this.antlerVelY += (errY * k - this.antlerVelY * damping) * dt;
    this.antlerLagX = clamp(this.antlerLagX + this.antlerVelX * dt, neckTargetX - 0.055, neckTargetX + 0.055);
    this.antlerLagY = clamp(this.antlerLagY + this.antlerVelY * dt, neckTargetY - 0.055, neckTargetY + 0.055);

    this.neck.rotation.x = this.antlerLagX;
    this.neck.rotation.y = this.antlerLagY;
    this.neck.rotation.z = run * 0.04 * Math.sin(ph + 0.8);

    for (let i = 0; i < this.ears.length; i++) {
      const side = i === 0 ? 1 : -1;
      this.ears[i].rotation.z = 0.7 * side - 0.35 * side * this.alert
        - side * 0.25 * run // ears pin back at the gallop
        + side * 0.1 * Math.sin(time * 1.7 + i * 2.4) * graze;
    }
    this.tail.rotation.z = 0.3 * Math.sin(time * 2.1) * (1 - 0.5 * move);
    this.tail.rotation.x = Math.PI * 0.85 - run * 0.5; // tail flags up when bolting
  }

  /** Carcass fold: legs buckle at the hips, neck and head sag to the ground, the
   *  body settles. The GROUP roll/drop is applied by carcassFall(); here we only
   *  fold the deer's own joints so it reads as a collapsed animal, not a tipped toy. */
  poseDeath(collapse: number, kick: number, sideSign: number): void {
    this.body.position.y = 0;
    this.body.rotation.set(0, 0, 0);
    for (let i = 0; i < this.legs.length; i++) {
      const leg = this.legs[i];
      const hind = leg.cfg.hind;
      // Legs fold loosely along the body, not rigid spokes: hinds tuck up, fronts
      // reach forward; one near leg twitches the diminishing death-throe kick.
      const fold = (hind ? 1.15 : -0.9) * collapse;
      const twitch = i === (sideSign > 0 ? 0 : 2) ? kick * 0.7 : 0;
      leg.root.rotation.x = fold + twitch;
      leg.lower.rotation.x = (hind ? 1.4 : 1.05) * collapse + Math.abs(twitch) * 0.6;
      leg.root.rotation.z = (leg.cfg.x > 0 ? 0.1 : -0.1) * collapse; // slight splay only
    }
    // Neck drops, head lolls to the rolled-onto side; antlers settle on the ground.
    // Spring lag is bypassed here — drive the lag state directly so the next live
    // frame doesn't snap; in the death pose the neck is the final truth.
    const deathNeckX = 0.55 * collapse;
    const deathNeckY = 0.5 * collapse * sideSign + kick * 0.3 * sideSign;
    this.antlerLagX = deathNeckX;
    this.antlerLagY = deathNeckY;
    // Death impact impulse: a kick injects velocity into the spring so the antlers
    // overshoot the final rest pose on impact and ring down (adds weight to the fall).
    this.antlerVelX += kick * 0.35;
    this.antlerVelY += kick * 0.2 * sideSign;
    this.neck.rotation.x = deathNeckX;
    this.neck.rotation.y = deathNeckY;
    this.neck.rotation.z = 0.2 * collapse * sideSign;
    const breathe = 1 - 0.02 * collapse; // chest deflates
    this.torso.scale.set(breathe, breathe, 1);
  }

  /** Live non-lethal hit: a quick head/neck jerk away from the impact. */
  poseFlinch(amt: number, dirLocalX: number): void {
    this.flinchY = -Math.sign(dirLocalX || 1) * amt * 0.22;
  }
}

export function enterDeerFlee(c: Critter): void {
  if (c.mode === 'DEAD') return;
  c.mode = 'FLEE';
  c.modeT = 0;
  c.cd = 10;
}

/**
 * Mode transitions + steering intent for one deer. ALERT at 50 m (1 s head-up
 * freeze), FLEE at 40 m or any damage. Stealth approaches get a softer personal
 * space threshold: close enough makes the animal watch first, not instantly bolt.
 * cx/cz = live-herd centroid. tdist/flee come from sense().
 */
export function stepDeer(
  c: Critter, dt: number, time: number, cx: number, cz: number, onAlert: () => void,
): void {
  if (c.mode === 'DEAD') return;
  c.modeT += dt;
  c.dirX = 0; c.dirZ = 0; c.target01 = 0; c.turn = 2;
  const d = c.tdist;
  if (c.mode !== 'FLEE' && d < stealthHardPanicRadius(c, 40)) enterDeerFlee(c);
  if (c.mode === 'GRAZE') { // transitions fall through so steering applies same-frame
    if (d < 50) { c.mode = 'ALERT'; c.modeT = 0; onAlert(); }
    else {
      const w = c.yaw + 0.9 * Math.sin(time * 0.13 + c.phase);
      c.dirX = Math.sin(w); c.dirZ = Math.cos(w);
      const cd = Math.hypot(cx - c.x, cz - c.z);
      if (cd > 80) { c.dirX += ((cx - c.x) / cd) * 1.5; c.dirZ += ((cz - c.z) / cd) * 1.5; } // regroup
      c.target01 = Math.max(0, 0.07 + 0.05 * Math.sin(time * 0.09 + c.phase * 1.7));
      c.turn = 1.4;
    }
  }
  if (c.mode === 'ALERT') { // frozen, facing the threat
    if (d < Infinity) { c.dirX = c.tx - c.x; c.dirZ = c.tz - c.z; }
    if (d > 58) c.mode = 'GRAZE';
    else if (c.modeT >= 1 + 0.55 * c.tstealth) enterDeerFlee(c);
  }
  if (c.mode === 'FLEE') { // zigzag bounding away
    const zig = 0.55 * Math.sign(Math.sin(time * 1.8 + c.phase * 4));
    const a = Math.atan2(c.fleeX, c.fleeZ) + zig;
    c.dirX = Math.sin(a); c.dirZ = Math.cos(a);
    c.target01 = 1;
    c.turn = 3;
    c.cd -= dt;
    if (d < 45) c.cd = Math.max(c.cd, 4); // threat still close: keep running
    if (c.cd <= 0 && d > 60) c.mode = 'GRAZE';
  }
}
