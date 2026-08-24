import * as THREE from 'three';
import { mulberry32, WORLD_SEED } from '../core/rng';
import type { AnimalWire } from '../net/protocol';
import type { Basin } from '../world/water';

const BIRDS_PER_BASIN = 7;
const PLAYER_FLUSH_M = 48;
const HERD_FLUSH_M = 58;
const FLY_SPEED = 15.5;
const CLIMB_SPEED = 4.8;

type BirdMode = 'REST' | 'FLUSH' | 'FLY';

interface Bird {
  group: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  basin: number;
  mode: BirdMode;
  x: number;
  y: number;
  z: number;
  yaw: number;
  awayX: number;
  awayZ: number;
  phase: number;
  t: number;
}

/** Low-cost lake life: ptarmigan/geese-like waterfowl resting on ice edges.
 *  They flush when a hunter or mammoth herd approaches, adding early wildlife
 *  motion without joining the host-authoritative animal protocol. */
export class LakeWaterfowl {
  readonly group = new THREE.Group();
  onFlush: ((x: number, z: number) => void) | null = null;
  private birds: Bird[] = [];
  private flushedBasins = new Set<number>();
  private tmp = new THREE.Vector3();

  constructor(scene: THREE.Object3D, basins: readonly Basin[], seed = WORLD_SEED + 14233) {
    const rng = mulberry32(seed);
    for (let bi = 0; bi < basins.length; bi++) {
      const b = basins[bi];
      for (let i = 0; i < BIRDS_PER_BASIN; i++) {
        const side = rng() < 0.5 ? -1 : 1;
        const x = b.cx + (rng() - 0.5) * b.sx * 0.74;
        const z = b.cz + side * (b.sz * (0.35 + rng() * 0.1)) + (rng() - 0.5) * 8;
        const yaw = rng() * Math.PI * 2;
        const bird = this.makeBird();
        bird.group.position.set(x, b.level + 0.12, z);
        bird.group.rotation.y = yaw;
        this.group.add(bird.group);
        this.birds.push({
          group: bird.group,
          leftWing: bird.leftWing,
          rightWing: bird.rightWing,
          basin: bi,
          mode: 'REST',
          x,
          y: b.level + 0.12,
          z,
          yaw,
          awayX: Math.sin(yaw),
          awayZ: Math.cos(yaw),
          phase: rng() * Math.PI * 2,
          t: 0,
        });
      }
    }
    scene.add(this.group);
  }

  update(dt: number, time: number, player: { x: number; z: number }, herd: AnimalWire[] = []): void {
    dt = Math.min(dt, 0.1);
    for (let bi = 0; bi < this.basinCount(); bi++) {
      if (this.flushedBasins.has(bi)) continue;
      const nearPlayer = this.birds.some((b) =>
        b.basin === bi && Math.hypot(b.x - player.x, b.z - player.z) < PLAYER_FLUSH_M);
      const nearHerd = herd.some((w) =>
        w[1] === 0 && w[6] > 0 && this.birds.some((b) =>
          b.basin === bi && Math.hypot(b.x - w[2], b.z - w[3]) < HERD_FLUSH_M));
      if (nearPlayer || nearHerd) this.flushBasin(bi, nearPlayer ? player : this.nearestHerdThreat(bi, herd));
    }

    for (const b of this.birds) {
      b.t += dt;
      if (b.mode === 'REST') {
        const bob = Math.sin(time * 2.1 + b.phase) * 0.025;
        b.group.position.y = b.y + bob;
        b.group.rotation.y = b.yaw + Math.sin(time * 0.8 + b.phase) * 0.08;
        this.setWingPose(b, 0.1);
        continue;
      }
      const speed = b.mode === 'FLUSH' ? FLY_SPEED * (0.65 + Math.min(1, b.t * 0.9) * 0.35) : FLY_SPEED;
      b.x += b.awayX * speed * dt;
      b.z += b.awayZ * speed * dt;
      b.y += CLIMB_SPEED * (b.mode === 'FLUSH' ? 1.2 : 0.55) * dt;
      b.y += Math.sin(time * 2.3 + b.phase) * 0.025;
      b.yaw = Math.atan2(b.awayX, b.awayZ);
      b.group.position.set(b.x, b.y, b.z);
      b.group.rotation.y = b.yaw;
      b.group.rotation.z = Math.sin(time * 3 + b.phase) * 0.11;
      const flap = Math.sin(time * 17 + b.phase) * 0.62;
      this.setWingPose(b, flap);
      if (b.mode === 'FLUSH' && b.t > 2.4) b.mode = 'FLY';
      if (b.t > 13) b.group.visible = false;
    }
  }

  devState(): { count: number; resting: number; flushing: number; flying: number; visible: number; flushedBasins: number } {
    return {
      count: this.birds.length,
      resting: this.birds.filter((b) => b.mode === 'REST').length,
      flushing: this.birds.filter((b) => b.mode === 'FLUSH').length,
      flying: this.birds.filter((b) => b.mode === 'FLY').length,
      visible: this.birds.filter((b) => b.group.visible).length,
      flushedBasins: this.flushedBasins.size,
    };
  }

  devBirds(): { x: number; y: number; z: number; mode: BirdMode; visible: boolean; basin: number }[] {
    return this.birds.map((b) => ({
      x: b.x, y: b.y, z: b.z, mode: b.mode, visible: b.group.visible, basin: b.basin,
    }));
  }

  private basinCount(): number {
    return Math.max(0, ...this.birds.map((b) => b.basin)) + 1;
  }

  private flushBasin(basin: number, threat: { x: number; z: number }): void {
    this.flushedBasins.add(basin);
    let cx = 0, cz = 0, n = 0;
    for (const b of this.birds) {
      if (b.basin !== basin || b.mode !== 'REST') continue;
      cx += b.x; cz += b.z; n++;
      const dx = b.x - threat.x;
      const dz = b.z - threat.z;
      const len = Math.hypot(dx, dz) || 1;
      b.awayX = dx / len;
      b.awayZ = dz / len;
      b.mode = 'FLUSH';
      b.t = 0;
    }
    if (n > 0) this.onFlush?.(cx / n, cz / n);
  }

  private nearestHerdThreat(basin: number, herd: AnimalWire[]): { x: number; z: number } {
    let best = { x: 0, z: 0 };
    let bestD = Infinity;
    for (const w of herd) {
      if (w[1] !== 0 || w[6] <= 0) continue;
      for (const b of this.birds) {
        if (b.basin !== basin) continue;
        const d = Math.hypot(b.x - w[2], b.z - w[3]);
        if (d < bestD) { bestD = d; best = { x: w[2], z: w[3] }; }
      }
    }
    return bestD < Infinity ? best : this.tmp.set(0, 0, 0);
  }

  private makeBird(): { group: THREE.Group; leftWing: THREE.Mesh; rightWing: THREE.Mesh } {
    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x9f9a88, roughness: 0.78, metalness: 0 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0x302820, roughness: 0.85 });
    const wingMat = new THREE.MeshStandardMaterial({ color: 0x2f3635, roughness: 0.82 });
    const beakMat = new THREE.MeshStandardMaterial({ color: 0x8f6a38, roughness: 0.8 });

    const body = new THREE.Mesh(new THREE.SphereGeometry(0.34, 8, 6), bodyMat);
    body.scale.set(1.15, 0.55, 0.72);
    body.castShadow = true;
    g.add(body);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 7, 5), headMat);
    head.position.set(0, 0.18, 0.34);
    head.castShadow = true;
    g.add(head);

    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.18, 5), beakMat);
    beak.position.set(0, 0.17, 0.48);
    beak.rotation.x = Math.PI / 2;
    g.add(beak);

    const wingGeo = new THREE.BoxGeometry(0.08, 0.018, 0.58);
    const leftWing = new THREE.Mesh(wingGeo, wingMat);
    const rightWing = new THREE.Mesh(wingGeo, wingMat);
    leftWing.position.set(-0.32, 0.01, -0.02);
    rightWing.position.set(0.32, 0.01, -0.02);
    leftWing.rotation.z = 0.1;
    rightWing.rotation.z = -0.1;
    leftWing.castShadow = rightWing.castShadow = true;
    g.add(leftWing, rightWing);

    g.scale.setScalar(1.65);
    return { group: g, leftWing, rightWing };
  }

  private setWingPose(b: Bird, flap: number): void {
    b.leftWing.rotation.z = 0.18 + flap;
    b.rightWing.rotation.z = -0.18 - flap;
  }
}
