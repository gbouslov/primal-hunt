import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

/** Atmospheric sky, sun light with player-following shadow frustum, fog. */
export class SkySystem {
  sun: THREE.DirectionalLight;
  private sky: Sky;
  private sunDir = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.sky = new Sky();
    this.sky.scale.setScalar(3800);
    scene.add(this.sky);

    const u = this.sky.material.uniforms;
    u.turbidity.value = 5.5;
    u.rayleigh.value = 1.8;
    u.mieCoefficient.value = 0.004;
    u.mieDirectionalG.value = 0.85;

    // Late-afternoon winter sun (low, warm). Day-night cycle arrives in P1.
    const elevation = THREE.MathUtils.degToRad(14);
    const azimuth = THREE.MathUtils.degToRad(205);
    this.sunDir.setFromSphericalCoords(1, Math.PI / 2 - elevation, azimuth);
    u.sunPosition.value.copy(this.sunDir);

    this.sun = new THREE.DirectionalLight(0xfff0dd, 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 700;
    const ext = 130;
    this.sun.shadow.camera.left = -ext;
    this.sun.shadow.camera.right = ext;
    this.sun.shadow.camera.top = ext;
    this.sun.shadow.camera.bottom = -ext;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    scene.add(this.sun, this.sun.target);

    scene.add(new THREE.HemisphereLight(0xb9c9e2, 0x57503f, 0.7));
    scene.fog = new THREE.FogExp2(0xb6c4d6, 0.0005); // mountains at 400-600m stay visible through haze
  }

  /** Keep the shadow box centered on the player so shadows stay sharp anywhere. */
  update(focus: THREE.Vector3): void {
    this.sun.position.copy(focus).addScaledVector(this.sunDir, 320);
    this.sun.target.position.copy(focus);
  }
}
