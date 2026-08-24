import * as THREE from 'three';
import { mulberry32, WORLD_SEED } from '../core/rng';
import type { Terrain } from './terrain';

const ROOT = '/assets/textures';

/**
 * Home-camp vignette around the spawn/respawn point {0,8}: stone fire ring
 * with flickering embers, two hide tents facing the fire, a meat-drying rack
 * and fur mats. Fire sits at {3,8} so respawning players never stand in it.
 * Call update(dt) each frame for the ember flicker.
 */
export class Camp {
  group = new THREE.Group();
  private fire: THREE.PointLight;
  private core: THREE.MeshStandardMaterial;
  private hideMat: THREE.MeshStandardMaterial;
  private poleMat: THREE.MeshStandardMaterial;
  private fireMul = 1;
  private coreMul = 1;
  private t = 0;

  constructor(scene: THREE.Scene, terrain: Terrain) {
    const rng = mulberry32(WORLD_SEED + 23);
    const h = (x: number, z: number) => terrain.height(x, z);
    const loader = new THREE.TextureLoader();
    const hideMap = loader.load(`${ROOT}/brown_mud_02/brown_mud_02_diff_2k.jpg`);
    hideMap.colorSpace = THREE.SRGBColorSpace;
    hideMap.wrapS = hideMap.wrapT = THREE.RepeatWrapping;
    hideMap.repeat.set(2, 1.5);

    // --- Fire ring at {3,8}: 9 stones + charred teepee logs + ember core.
    const fx = 3;
    const fz = 8;
    const fh = h(fx, fz);
    const stoneGeo = new THREE.DodecahedronGeometry(0.21, 0);
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x8d8678, roughness: 0.95 });
    const stones = new THREE.InstancedMesh(stoneGeo, stoneMat, 9);
    stones.castShadow = true;
    const m = new THREE.Matrix4();
    const e = new THREE.Euler();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + rng() * 0.3;
      const x = fx + Math.cos(a) * 0.85;
      const z = fz + Math.sin(a) * 0.85;
      e.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
      const sc = 0.8 + rng() * 0.5;
      stones.setMatrixAt(i, m.compose(new THREE.Vector3(x, h(x, z) + 0.1, z), q.setFromEuler(e), s.setScalar(sc)));
    }
    this.group.add(stones);

    const charMat = new THREE.MeshStandardMaterial({ color: 0x1c1512, roughness: 1 });
    for (let i = 0; i < 4; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.9, 6), charMat);
      const a = (i / 4) * Math.PI * 2 + 0.5;
      log.position.set(fx + Math.cos(a) * 0.22, fh + 0.32, fz + Math.sin(a) * 0.22);
      log.rotation.set(Math.cos(a) * 1.1, 0, Math.sin(a) * -1.1);
      log.castShadow = true;
      this.group.add(log);
    }
    this.core = new THREE.MeshStandardMaterial({
      color: 0x1a0c05,
      emissive: 0xff5a1e,
      emissiveIntensity: 2.2,
      roughness: 1,
    });
    const ember = new THREE.Mesh(new THREE.IcosahedronGeometry(0.2, 1), this.core);
    ember.scale.y = 0.55;
    ember.position.set(fx, fh + 0.16, fz);
    this.group.add(ember);
    // Radius tightened: distance 8m (was 18), decay 2.5 (was 2) so firelight pools
    // warmly within ~6-8m of the ring and doesn't wash the whole spawn field pink.
    this.fire = new THREE.PointLight(0xff7a30, 6, 8, 2.5);
    this.fire.position.set(fx, fh + 0.8, fz);
    this.group.add(this.fire);

    // --- Two hide tents facing the fire (open cone slice = doorway).
    this.hideMat = new THREE.MeshStandardMaterial({
      map: hideMap,
      color: 0xb08a62,
      roughness: 0.97,
      side: THREE.DoubleSide,
    });
    // Pole color lifted from near-black 0x4f4030 to a visible weathered bark tone
    // so the tent poles and rack posts read as wood, not black rectangles.
    this.poleMat = new THREE.MeshStandardMaterial({ color: 0x8a6845, roughness: 1 });
    for (const [tx, tz] of [
      [7.5, 11.5],
      [-2.5, 13.5],
    ]) {
      const tent = new THREE.Group();
      const th = h(tx, tz);
      const face = Math.atan2(fx - tx, fz - tz); // doorway toward the fire
      const cone = new THREE.Mesh(new THREE.ConeGeometry(2.1, 2.7, 9, 1, true, 0, Math.PI * 1.72), this.hideMat);
      cone.castShadow = true;
      tent.add(cone);
      cone.position.y = 1.35;
      cone.rotation.y = -Math.PI * 0.86; // center the open slice on -Z (local forward)
      for (let i = 0; i < 3; i++) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 3.4, 5), this.poleMat);
        const a = (i / 3) * Math.PI * 2 + 0.4;
        pole.position.y = 1.6;
        pole.rotation.set(Math.cos(a) * 0.28, 0, Math.sin(a) * 0.28);
        tent.add(pole);
      }
      const mat2 = new THREE.Mesh(new THREE.CircleGeometry(0.95, 12), new THREE.MeshStandardMaterial({ color: 0x6e5740, roughness: 1 }));
      mat2.rotation.x = -Math.PI / 2;
      const mx = tx + Math.sin(face) * 2.4;
      const mz = tz + Math.cos(face) * 2.4;
      mat2.position.set(mx - tx, h(mx, mz) - th + 0.04, mz - tz);
      tent.add(mat2);
      tent.position.set(tx, th, tz);
      tent.rotation.y = face;
      this.group.add(tent);
    }

    // --- Meat-drying rack at {0.5,3.5}.
    const rack = new THREE.Group();
    const rh = h(0.5, 3.5);
    for (const px of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 1.7, 6), this.poleMat);
      post.position.set(px, 0.85, 0);
      post.castShadow = true;
      rack.add(post);
    }
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.3, 6), this.poleMat);
    bar.rotation.z = Math.PI / 2;
    bar.position.y = 1.62;
    rack.add(bar);
    const meatMat = new THREE.MeshStandardMaterial({ color: 0x3d1610, roughness: 0.9 });
    for (let i = 0; i < 4; i++) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.5, 0.035), meatMat);
      strip.position.set(-0.7 + i * 0.45, 1.32, 0);
      strip.rotation.y = (rng() - 0.5) * 0.6;
      strip.castShadow = true;
      rack.add(strip);
    }
    rack.position.set(0.5, rh, 3.5);
    rack.rotation.y = 0.35;
    this.group.add(rack);

    scene.add(this.group);
  }

  /** Warm ember flicker — two detuned sines read as fire without RNG per frame. */
  update(dt: number): void {
    this.t += dt;
    const f = 0.78 + 0.16 * Math.sin(this.t * 13.7) + 0.06 * Math.sin(this.t * 29.3 + 2.0);
    this.fire.intensity = 6 * this.fireMul * f;
    this.core.emissiveIntensity = 2.2 * this.coreMul * f;
  }

  setBlueHour(on: boolean): void {
    this.fireMul = on ? 0.58 : 1;
    this.coreMul = on ? 0.42 : 1;
    this.hideMat.emissive.set(on ? 0x18283d : 0x000000);
    this.hideMat.emissiveIntensity = on ? 0.34 : 0;
    this.poleMat.emissive.set(on ? 0x142034 : 0x000000);
    this.poleMat.emissiveIntensity = on ? 0.16 : 0;
  }
}
