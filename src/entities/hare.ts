import * as THREE from 'three';
import { addEyeCatch, makeCoat } from './quadruped';

const clamp = THREE.MathUtils.clamp;
const sstep = THREE.MathUtils.smoothstep;

/** Snow hare: tiny first-minute target-practice prey. Origin is ground center, +Z forward. */
export class SnowHare {
  readonly group = new THREE.Group();
  private body = new THREE.Group();
  private head = new THREE.Group();
  private ears: THREE.Group[] = [];
  private legs: THREE.Mesh[] = [];
  private legBase: number[] = [];
  private tail: THREE.Mesh;
  private phase = 0;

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

  update(dt: number, time: number, speed01: number, alert01 = 0): void {
    const s = clamp(speed01, 0, 1);
    const move = sstep(s, 0.02, 0.12);
    this.phase += dt * Math.PI * 2 * (2.2 + 2.8 * s) * move;
    const hop = Math.max(0, Math.sin(this.phase));
    this.body.position.y = move * hop * 0.22;
    this.body.rotation.x = move * (0.22 * Math.sin(this.phase + 0.8));
    this.head.rotation.x = -0.12 * alert01 + move * 0.12 * Math.sin(this.phase + 1.7);
    for (let i = 0; i < this.ears.length; i++) {
      const side = i === 0 ? 1 : -1;
      this.ears[i].rotation.z = 0.16 * side + 0.09 * Math.sin(time * 7 + i) * (1 - move);
    }
    for (let i = 0; i < this.legs.length; i++) {
      this.legs[i].rotation.x = this.legBase[i] + move * 0.32 * Math.sin(this.phase + i * 1.7);
    }
    this.tail.scale.setScalar(1 + 0.12 * Math.sin(time * 8) * (1 - move));
  }
}
