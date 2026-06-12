import * as THREE from 'three';
import { Input } from '../core/input';
import { Terrain, WORLD_SIZE } from '../world/terrain';

const EYE = 1.7;
const WALK = 5.2;
const SPRINT = 8.6;
const ACCEL = 38;
const FRICTION = 11;
const GRAVITY = 24;
const JUMP = 7.6;
const BOUND = WORLD_SIZE / 2 - 12;

/** First-person movement clamped to the terrain heightfield. */
export class PlayerControls {
  position = new THREE.Vector3(0, 0, 8);
  private velocity = new THREE.Vector3();
  private yaw = Math.PI;
  private pitch = 0;
  private grounded = true;
  private bobPhase = 0;

  constructor(
    private camera: THREE.PerspectiveCamera,
    private input: Input,
    private terrain: Terrain,
  ) {
    this.position.y = terrain.height(this.position.x, this.position.z) + EYE;
  }

  get viewYaw(): number {
    return this.yaw;
  }

  get viewPitch(): number {
    return this.pitch;
  }

  /** Horizontal speed in m/s — drives anim state over the wire. */
  get groundSpeed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  update(dt: number): void {
    const [mdx, mdy] = this.input.consumeMouse();
    this.yaw -= mdx * 0.0022;
    this.pitch = THREE.MathUtils.clamp(this.pitch - mdy * 0.0022, -1.45, 1.45);

    // wish direction in yaw space
    const f = (this.input.down('KeyW') ? 1 : 0) - (this.input.down('KeyS') ? 1 : 0);
    const s = (this.input.down('KeyD') ? 1 : 0) - (this.input.down('KeyA') ? 1 : 0);
    const sinY = Math.sin(this.yaw), cosY = Math.cos(this.yaw);
    const wishX = (-sinY * f + cosY * s);
    const wishZ = (-cosY * f - sinY * s);
    const wishLen = Math.hypot(wishX, wishZ) || 1;
    const max = this.input.down('ShiftLeft') || this.input.down('ShiftRight') ? SPRINT : WALK;

    this.velocity.x += (wishX / wishLen) * ACCEL * dt * (f || s ? 1 : 0);
    this.velocity.z += (wishZ / wishLen) * ACCEL * dt * (f || s ? 1 : 0);
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (speed > max) {
      this.velocity.x *= max / speed;
      this.velocity.z *= max / speed;
    }
    if (!f && !s && this.grounded) {
      const drop = Math.max(1 - FRICTION * dt, 0);
      this.velocity.x *= drop;
      this.velocity.z *= drop;
    }

    if (this.grounded && this.input.down('Space')) {
      this.velocity.y = JUMP;
      this.grounded = false;
    }
    this.velocity.y -= GRAVITY * dt;

    this.position.addScaledVector(this.velocity, dt);
    this.position.x = THREE.MathUtils.clamp(this.position.x, -BOUND, BOUND);
    this.position.z = THREE.MathUtils.clamp(this.position.z, -BOUND, BOUND);

    const ground = this.terrain.height(this.position.x, this.position.z) + EYE;
    if (this.position.y <= ground) {
      this.position.y = ground;
      this.velocity.y = 0;
      this.grounded = true;
    }

    // subtle head-bob while moving on the ground
    const moving = this.grounded && speed > 0.5;
    this.bobPhase = moving ? this.bobPhase + dt * (speed > WALK + 0.5 ? 11 : 8) : 0;
    const bob = moving ? Math.sin(this.bobPhase) * 0.05 : 0;

    this.camera.position.copy(this.position).y += bob;
    this.camera.quaternion.setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
  }
}
