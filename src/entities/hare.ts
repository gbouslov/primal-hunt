import * as THREE from 'three';
import { bakeTint } from './mammoth-geo';
import { addEyeCatch, makeCoat } from './quadruped';
import type { DeathPosable } from './quadruped-gait';

const clamp = THREE.MathUtils.clamp;
const sstep = THREE.MathUtils.smoothstep;

/** Snow hare: tiny first-minute target-practice prey. Origin is ground center, +Z forward. */
export class SnowHare implements DeathPosable {
  readonly group = new THREE.Group();
  private body = new THREE.Group();
  private head = new THREE.Group();
  private ears: THREE.Group[] = [];
  private legs: THREE.Mesh[] = [];
  private legBase: number[] = [];
  private tail: THREE.Mesh;
  private phase = 0;
  private flinchY = 0;

  constructor() {
    // White winter coat with cool grey under-tones; coat texture is pale, so the
    // vertex `color` MUST be baked (vertexColors:true) — without it the mesh renders
    // near-black. The bake also adds grey belly shading + a darker dorsal cast.
    const coat = makeCoat(9121, '#eef0ec', ['#ffffff', '#dfe3e2', '#c8cdce', '#f6f5f0']);
    const white = (g: THREE.BufferGeometry, dorsal = 0.0): void => {
      bakeTint(g, (_x, y, _z, c) => {
        const belly = sstep(0.30 - y, 0, 0.34); // cool grey shading in the under-curl
        c.setRGB(1 - 0.10 * belly, 1 - 0.085 * belly, 1 - 0.05 * belly);
        c.multiplyScalar(1 - dorsal * sstep(y, 0.32, 0.55)); // faint grey back cast
      });
    };
    this.group.add(this.body);

    // Compact crouched body: rounder, lower, hunkered down (cute + tense).
    const bodyGeo = new THREE.SphereGeometry(0.34, 18, 14);
    bodyGeo.scale(0.74, 0.50, 1.0);
    bodyGeo.translate(0, 0.30, -0.04);
    white(bodyGeo, 0.07);
    const body = new THREE.Mesh(bodyGeo, coat);
    body.castShadow = true;
    this.body.add(body);

    this.head.position.set(0, 0.40, 0.36);
    this.body.add(this.head);
    const headGeo = new THREE.SphereGeometry(0.18, 16, 12);
    headGeo.scale(0.80, 0.78, 0.98);
    headGeo.translate(0, 0, 0.03);
    white(headGeo);
    const head = new THREE.Mesh(headGeo, coat);
    head.castShadow = true;
    this.head.add(head);
    // Pink-grey nose tip.
    const nose = new THREE.Mesh(
      new THREE.SphereGeometry(0.022, 8, 6),
      new THREE.MeshStandardMaterial({ color: 0x7a5a55, roughness: 0.5 }),
    );
    nose.position.set(0, -0.02, 0.18);
    this.head.add(nose);

    const eyeGeo = new THREE.SphereGeometry(0.028, 10, 8); // big dark eye = cute read
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x14100e, roughness: 0.18 });
    // Long ears with BLACK tips (snow-hare signature) — taller, expressive.
    const earGeo = new THREE.CapsuleGeometry(0.035, 0.30, 5, 10);
    bakeTint(earGeo, (_x, y, _z, c) => c.setScalar(1 - 0.62 * sstep(y, 0.12, 0.20))); // black tip
    for (const side of [1, -1]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(0.095 * side, 0.05, 0.155);
      addEyeCatch(eye, 0.028);
      this.head.add(eye);

      const ear = new THREE.Group();
      ear.position.set(0.06 * side, 0.13, -0.015);
      ear.rotation.set(-0.24, 0.16 * side, 0.14 * side);
      const mesh = new THREE.Mesh(earGeo, coat);
      mesh.position.y = 0.17;
      mesh.castShadow = true;
      ear.add(mesh);
      this.head.add(ear);
      this.ears.push(ear);
    }

    const legGeo = new THREE.CapsuleGeometry(0.038, 0.17, 4, 8);
    white(legGeo);
    for (const [x, z, long] of [[-0.12, 0.17, false], [0.12, 0.17, false], [-0.13, -0.22, true], [0.13, -0.22, true]] as const) {
      const leg = new THREE.Mesh(legGeo, coat);
      leg.scale.set(1, long ? 1.5 : 0.85, 1);
      leg.position.set(x, long ? 0.15 : 0.20, z);
      leg.rotation.x = long ? 1.0 : 0.32;
      leg.castShadow = true;
      this.body.add(leg);
      this.legs.push(leg);
      this.legBase.push(leg.rotation.x);
    }

    const tailGeo = new THREE.SphereGeometry(0.078, 12, 10);
    white(tailGeo);
    this.tail = new THREE.Mesh(tailGeo, coat);
    this.tail.position.set(0, 0.30, -0.40);
    this.tail.castShadow = true;
    this.body.add(this.tail);
  }

  /**
   * Hare BOUND: both hind legs fire together to launch an arc hop; front legs reach
   * to catch the landing; the body pitches nose-down on the descent. Ears flatten
   * back at speed and stand up to scan at rest (with a periodic sit-up alert).
   * @param speed01 0 idle, → 1 full bound.
   * @param alert01 1 = upright scan posture.
   */
  update(dt: number, time: number, speed01: number, alert01 = 0): void {
    const s = clamp(speed01, 0, 1);
    const move = sstep(s, 0.02, 0.12);
    this.flinchY *= Math.max(0, 1 - dt * 9);
    this.phase += dt * Math.PI * 2 * (2.2 + 2.8 * s) * move;
    const ph = this.phase;
    const launch = Math.max(0, Math.sin(ph)); // 0 grounded → 1 apex
    // Arc hop: rises sharply off the hind drive, floats, drops nose-first.
    this.body.position.y = move * launch * launch * 0.3;
    this.body.rotation.x = move * (-0.32 * Math.cos(ph)); // nose-up launch, nose-down land
    // Periodic sit-up scan when idle: rear up, ears tall, look around.
    const scan = (1 - move) * sstep(Math.sin(time * 0.5 + this.phase), 0.7, 1);
    this.head.rotation.x = -0.12 * alert01 - 0.5 * scan + move * 0.12 * Math.sin(ph + 1.7);
    this.head.rotation.y = (1 - move) * 0.3 * Math.sin(time * 1.3) + this.flinchY; // scanning swivel
    this.body.rotation.x += scan * 0.45; // sit up on the haunches
    for (let i = 0; i < this.ears.length; i++) {
      const side = i === 0 ? 1 : -1;
      this.ears[i].rotation.z = 0.16 * side + 0.09 * Math.sin(time * 7 + i) * (1 - move);
      this.ears[i].rotation.x = -0.7 * move * launch + 0.3 * scan; // flatten at speed, prick to scan
    }
    // Hind pair (long legs, idx 2/3) thrust together; front pair (idx 0/1) reach.
    for (let i = 0; i < this.legs.length; i++) {
      const hind = i >= 2;
      this.legs[i].rotation.x = this.legBase[i]
        + move * (hind ? 0.9 * Math.cos(ph) : -0.7 * Math.cos(ph));
    }
    this.tail.scale.setScalar(1 + 0.12 * Math.sin(time * 8) * (1 - move));
  }

  /** Comedic instant POOF flop with a tiny bounce — the hare's signature death.
   *  collapse drives a fast flop; the kick channel adds one small settle-bounce. */
  poseDeath(collapse: number, kick: number, sideSign: number): void {
    const flop = sstep(clamp(collapse * 1.6, 0, 1), 0, 1); // snaps over fast
    this.body.position.y = 0.06 * Math.max(0, kick); // tiny post-flop bounce
    this.body.rotation.x = 0;
    this.body.rotation.z = (Math.PI * 0.5) * flop * sideSign; // rolls onto its side
    this.head.rotation.x = 0.4 * flop;
    this.head.rotation.y = 0.5 * flop * sideSign;
    for (let i = 0; i < this.legs.length; i++) {
      this.legs[i].rotation.x = this.legBase[i] + (i >= 2 ? 1.3 : 0.9) * flop; // legs splay out stiff
    }
    for (const ear of this.ears) ear.rotation.x = 0.6 * flop; // ears go limp
  }

  /** Live non-lethal hit: a tiny head jerk away from the impact. */
  poseFlinch(amt: number, dirLocalX: number): void {
    this.flinchY = -Math.sign(dirLocalX || 1) * amt * 0.35;
  }
}
