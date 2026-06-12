import * as THREE from 'three';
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
    const coat = makeCoat(9121, '#d8d8cf', ['#f2f0e6', '#c2c5c2', '#aeb5b5', '#ffffff']);
    this.group.add(this.body);

    const bodyGeo = new THREE.SphereGeometry(0.34, 16, 12);
    bodyGeo.scale(0.72, 0.42, 1.05);
    bodyGeo.translate(0, 0.34, -0.05);
    const body = new THREE.Mesh(bodyGeo, coat);
    body.castShadow = true;
    this.body.add(body);

    this.head.position.set(0, 0.42, 0.38);
    this.body.add(this.head);
    const headGeo = new THREE.SphereGeometry(0.18, 14, 10);
    headGeo.scale(0.82, 0.76, 1.0);
    headGeo.translate(0, 0, 0.03);
    const head = new THREE.Mesh(headGeo, coat);
    head.castShadow = true;
    this.head.add(head);

    const eyeGeo = new THREE.SphereGeometry(0.025, 8, 6);
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x160f0d, roughness: 0.25 });
    const earGeo = new THREE.CapsuleGeometry(0.035, 0.26, 4, 8);
    for (const side of [1, -1]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(0.095 * side, 0.045, 0.16);
      addEyeCatch(eye, 0.025);
      this.head.add(eye);

      const ear = new THREE.Group();
      ear.position.set(0.065 * side, 0.14, -0.015);
      ear.rotation.set(-0.28, 0.18 * side, 0.16 * side);
      const mesh = new THREE.Mesh(earGeo, coat);
      mesh.position.y = 0.15;
      mesh.castShadow = true;
      ear.add(mesh);
      this.head.add(ear);
      this.ears.push(ear);
    }

    const legGeo = new THREE.CapsuleGeometry(0.035, 0.18, 3, 6);
    for (const [x, z, long] of [[-0.12, 0.18, false], [0.12, 0.18, false], [-0.13, -0.23, true], [0.13, -0.23, true]] as const) {
      const leg = new THREE.Mesh(legGeo, coat);
      leg.scale.set(1, long ? 1.55 : 0.9, 1);
      leg.position.set(x, long ? 0.16 : 0.22, z);
      leg.rotation.x = long ? 1.05 : 0.35;
      leg.castShadow = true;
      this.body.add(leg);
      this.legs.push(leg);
      this.legBase.push(leg.rotation.x);
    }

    this.tail = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), coat);
    this.tail.position.set(0, 0.34, -0.42);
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
