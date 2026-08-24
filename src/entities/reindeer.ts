import * as THREE from 'three';
import { Deer } from './deer';

let maneMat: THREE.MeshStandardMaterial | null = null;
let coatMat: THREE.MeshStandardMaterial | null = null;

const material = (slot: 'mane' | 'coat'): THREE.MeshStandardMaterial => {
  if (slot === 'mane') {
    maneMat ??= new THREE.MeshStandardMaterial({
      color: 0xd8d0bd, roughness: 0.9, metalness: 0, vertexColors: false,
    });
    return maneMat;
  }
  coatMat ??= new THREE.MeshStandardMaterial({
    color: 0x6f6659, roughness: 0.86, metalness: 0, vertexColors: false,
  });
  return coatMat;
};

/** Rangifer tarandus, read as a smaller pale-necked caribou/reindeer silhouette.
 *  It inherits the proven deer gait/death rig and adds winter neck/rump markers so
 *  the migration band does not read as just another red-deer stampede. */
export class Reindeer extends Deer {
  constructor(seed = 0) {
    super(true);
    const s = 0.86 + (seed % 5) * 0.02;
    this.group.scale.set(s, s * 0.95, s);
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.material) m.castShadow = true;
    });

    const mane = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.9, 5, 10), material('mane'));
    mane.position.set(0, 1.64, 0.64);
    mane.rotation.x = -0.52;
    mane.scale.set(1.0, 1.35, 0.72);
    mane.castShadow = true;
    this.group.add(mane);

    const chest = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 10), material('mane'));
    chest.position.set(0, 1.28, 0.78);
    chest.scale.set(0.72, 1.0, 0.42);
    chest.castShadow = true;
    this.group.add(chest);

    const rump = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 10), material('coat'));
    rump.position.set(0, 1.16, -0.92);
    rump.scale.set(1.15, 0.72, 0.48);
    rump.castShadow = true;
    this.group.add(rump);
  }
}
