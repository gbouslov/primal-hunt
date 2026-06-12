import * as THREE from 'three';
import type { PlayerState } from '../net/protocol';

const SPECIES_COLOR: Record<string, number> = {
  sapiens: 0xc4906a,
  neanderthal: 0x9a5f3f,
};

/** Placeholder remote-player body until P4 procedural avatars land. */
export class RemoteAvatar {
  group = new THREE.Group();
  private body: THREE.Mesh;

  constructor(scene: THREE.Scene, species: string, name: string) {
    const color = SPECIES_COLOR[species] ?? SPECIES_COLOR.sapiens;
    this.body = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.34, 0.95, 4, 12),
      new THREE.MeshStandardMaterial({ color, roughness: 0.85 }),
    );
    this.body.position.y = 0.95;
    this.body.castShadow = true;
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.19, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xb88a64, roughness: 0.9 }),
    );
    head.position.y = 1.78;
    head.castShadow = true;
    this.group.add(this.body, head, makeNameTag(name));
    scene.add(this.group);
  }

  /** s.y is eye height; the group origin is at the feet. */
  apply(s: PlayerState): void {
    this.group.position.set(s.x, s.y - 1.7, s.z);
    this.group.rotation.y = s.yaw;
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.group);
  }
}

function makeNameTag(name: string): THREE.Sprite {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 64;
  const ctx = cv.getContext('2d')!;
  ctx.font = '600 34px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillText(name.slice(0, 14), 130, 44);
  ctx.fillStyle = '#efe6d2';
  ctx.fillText(name.slice(0, 14), 128, 42);
  const tex = new THREE.CanvasTexture(cv);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: true, transparent: true }));
  sprite.scale.set(1.6, 0.4, 1);
  sprite.position.y = 2.15;
  return sprite;
}
