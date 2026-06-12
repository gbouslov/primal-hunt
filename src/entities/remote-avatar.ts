import * as THREE from 'three';
import type { Anim, CavemanAppearance, PlayerState } from '../net/protocol';
import { Caveman } from './caveman';
import { RealisticAvatar } from './realistic-avatar';

/** Common surface of RealisticAvatar / Caveman (identical by design). */
type AvatarBody = {
  group: THREE.Group;
  eyeHeight: number;
  setLook(yaw: number, pitch: number): void;
  update(dt: number, time: number, anim: Anim, speed01: number): void;
};

const SPRINT_SPEED = 8; // m/s ≈ speed01 1 — mirrors the local controller's sprint cap

/**
 * Remote-player / bot body: rigged RealisticAvatar built from the peer's
 * appearance, with the procedural Caveman as the automatic fallback if the
 * GLB pipeline fails (INTEGRATION-avatar.md fallback policy).
 * apply() feeds wire samples; update() must run every frame for animation.
 */
export class RemoteAvatar {
  group = new THREE.Group();
  /** Non-null while the rigged body is in use — SpeciesMorph hooks onto this. */
  realistic: RealisticAvatar | null;
  /** Resolves once the body is final (rigged loaded OR fallback swapped in). */
  ready: Promise<void>;

  private body: AvatarBody;
  private anim: Anim = 'idle';
  private pitch = 0;
  private speed01 = 0;
  private last = new THREE.Vector3();
  private hasLast = false;
  private hasPose = false;
  private requestedVisible = true;

  constructor(scene: THREE.Scene, appearance: Partial<CavemanAppearance>, name: string) {
    const av = new RealisticAvatar(appearance);
    this.realistic = av;
    this.body = av;
    this.group.add(av.group, makeNameTag(name));
    this.group.visible = false;
    scene.add(this.group);
    this.ready = av.ready.catch(() => {
      // GLB 404 / decode failure → identical-API procedural Caveman.
      this.group.remove(av.group);
      const fallback = new Caveman(appearance);
      this.realistic = null;
      this.body = fallback;
      this.group.add(fallback.group);
    });
  }

  /** s.y is EYE height; the group origin is at the feet (gender/species aware). */
  apply(s: PlayerState): void {
    this.group.position.set(s.x, s.y - this.body.eyeHeight, s.z);
    this.group.rotation.y = s.yaw;
    this.hasPose = true;
    this.group.visible = this.requestedVisible;
    this.anim = s.anim;
    this.pitch = s.pitch;
  }

  /** Per-frame: derives speed01 from movement, drives clips + look pose. */
  update(dt: number, time: number): void {
    if (dt > 0) {
      const d = this.hasLast
        ? Math.hypot(this.group.position.x - this.last.x, this.group.position.z - this.last.z)
        : 0;
      const inst = Math.min(d / dt / SPRINT_SPEED, 1);
      this.speed01 += (inst - this.speed01) * Math.min(1, dt * 10);
      this.last.copy(this.group.position);
      this.hasLast = true;
    }
    this.body.setLook(0, this.pitch);
    this.body.update(dt, time, this.anim, this.speed01);
  }

  setVisible(v: boolean): void {
    this.requestedVisible = v;
    this.group.visible = this.hasPose && v;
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
  ctx.font = '600 28px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillText(name.slice(0, 14), 130, 44);
  ctx.fillStyle = '#efe6d2';
  ctx.fillText(name.slice(0, 14), 128, 42);
  const tex = new THREE.CanvasTexture(cv);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex,
    depthTest: true,
    depthWrite: false,
    opacity: 0.78,
    transparent: true,
  }));
  sprite.scale.set(0.62, 0.16, 1);
  sprite.position.y = 2.08;
  return sprite;
}
