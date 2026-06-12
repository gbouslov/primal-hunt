import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng';
import { WORLD_SIZE, type Terrain } from '../world/terrain';

/** Threat fed by the orchestrator. yaw/hp (player view dir + health) refine wolf lunges/courage. */
export interface FaunaThreat { x: number; z: number; id: string; yaw?: number; hp?: number }

const HALF = WORLD_SIZE / 2;
const BOUND = HALF - 70;
const clamp = THREE.MathUtils.clamp;

/** Sim state shared by deer and wolf members; render objects attach in fauna.ts. */
export interface Critter {
  x: number; z: number; yaw: number; pitch: number;
  speed01: number; hp: number;
  mode: string;
  modeT: number; // seconds in current mode
  cd: number; // per-mode countdown (flee hold, bite gap, feed timer)
  phase: number; // deterministic per-individual offset
  dirX: number; dirZ: number; // steering intent, rebuilt every step
  target01: number; // wanted speed
  turn: number; // max turn rate rad/s
  fleeX: number; fleeZ: number; // unit away-vector, refreshed by sense() and damage
  tdist: number; tx: number; tz: number; // nearest-threat cache
  deadT: number;
}

export function makeCritter(
  x: number, z: number, yaw: number, hp: number, phase: number, mode: string,
): Critter {
  return {
    x, z, yaw, hp, phase, mode,
    pitch: 0, speed01: 0, modeT: 0, cd: 0,
    dirX: 0, dirZ: 0, target01: 0, turn: 2,
    fleeX: Math.sin(yaw), fleeZ: Math.cos(yaw),
    tdist: Infinity, tx: 0, tz: 0, deadT: 0,
  };
}

/** Caches the nearest threat and keeps the unit away-vector fresh. */
export function sense(c: Critter, threats: FaunaThreat[]): void {
  let td = Infinity, tx = 0, tz = 0;
  for (const t of threats) {
    const d = Math.hypot(t.x - c.x, t.z - c.z);
    if (d < td) { td = d; tx = t.x; tz = t.z; }
  }
  c.tdist = td;
  if (td < Infinity) {
    c.tx = tx; c.tz = tz;
    const inv = 1 / Math.max(td, 1e-3);
    c.fleeX = (c.x - tx) * inv;
    c.fleeZ = (c.z - tz) * inv;
  }
}

/** Adds separation push away from packed live neighbours to the steering intent. */
export function separate(c: Critter, others: Critter[], rad: number, weight: number): void {
  for (const o of others) {
    if (o === c || o.mode === 'DEAD') continue;
    const sx = c.x - o.x, sz = c.z - o.z;
    const d = Math.hypot(sx, sz);
    if (d < rad && d > 1e-3) {
      const w = ((rad - d) / rad) * weight / d;
      c.dirX += sx * w;
      c.dirZ += sz * w;
    }
  }
}

/** Steers back toward the playfield when drifting past the soft bound. */
export function pushBounds(c: Critter): void {
  if (Math.abs(c.x) > BOUND) c.dirX -= Math.sign(c.x) * 2;
  if (Math.abs(c.z) > BOUND) c.dirZ -= Math.sign(c.z) * 2;
}

/** Turns yaw toward the steering intent at c.turn rad/s. */
export function applySteer(c: Critter, dt: number): void {
  if (Math.hypot(c.dirX, c.dirZ) < 1e-4) return;
  const want = Math.atan2(c.dirX, c.dirZ); // 0 = +Z, matches render forward
  const diff = Math.atan2(Math.sin(want - c.yaw), Math.cos(want - c.yaw));
  c.yaw += clamp(diff, -c.turn * dt, c.turn * dt);
}

/** Speed smoothing + translation + terrain placement. group rotation.order must be YXZ. */
export function moveCritter(
  c: Critter, group: THREE.Object3D, dt: number, terrain: Terrain, maxMs: number, accel = 3,
): void {
  c.speed01 += (c.target01 - c.speed01) * Math.min(1, dt * accel);
  const v = c.speed01 * maxMs * dt;
  c.x = clamp(c.x + Math.sin(c.yaw) * v, -HALF + 10, HALF - 10);
  c.z = clamp(c.z + Math.cos(c.yaw) * v, -HALF + 10, HALF - 10);
  group.position.set(c.x, terrain.height(c.x, c.z), c.z);
  const fx = Math.sin(c.yaw) * 1.4, fz = Math.cos(c.yaw) * 1.4;
  const rise = terrain.height(c.x + fx, c.z + fz) - terrain.height(c.x - fx, c.z - fz);
  const tp = clamp(-Math.atan2(rise, 2.8) * 0.6, -0.35, 0.35);
  c.pitch += (tp - c.pitch) * Math.min(1, dt * 4);
  group.rotation.set(c.pitch, c.yaw, 0);
}

/** Carcass: gait frozen, body rolls onto its side over ~1.5 s, stays in scene. */
export function carcassStep(c: Critter, group: THREE.Object3D, dt: number): void {
  c.deadT += dt;
  c.speed01 = 0;
  const t = Math.min(1, c.deadT / 1.5);
  const k = t * t * (3 - 2 * t);
  group.rotation.set(c.pitch * (1 - k), c.yaw, 1.25 * k);
}

/** Slim two-radius leg segment, pivot at local origin extending down -Y. */
export function slimLeg(
  rTop: number, rBot: number, len: number, joint: boolean,
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const shaft = new THREE.CylinderGeometry(rTop, rBot, len, 10, 2);
  shaft.translate(0, -len / 2, 0);
  parts.push(shaft);
  if (joint) {
    const ball = new THREE.SphereGeometry(rBot * 1.15, 8, 6);
    ball.translate(0, -len, 0);
    parts.push(ball);
  } else {
    const hoof = new THREE.CylinderGeometry(rBot + 0.005, rBot + 0.02, 0.07, 8, 1);
    hoof.translate(0, -(len - 0.035), 0);
    parts.push(hoof);
  }
  const merged = mergeGeometries(parts);
  merged.computeVertexNormals();
  return merged;
}

const coatCache = new Map<number, THREE.MeshStandardMaterial>();

/** Deterministic speckled-coat material (canvas texture), cached per seed. */
export function makeCoat(seed: number, base: string, palette: string[]): THREE.MeshStandardMaterial {
  const hit = coatCache.get(seed);
  if (hit) return hit;
  const S = 256;
  const rng = mulberry32(seed);
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, S, S);
  ctx.globalAlpha = 0.10; // low-frequency mottling
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = palette[Math.floor(rng() * palette.length)];
    ctx.beginPath();
    ctx.arc(rng() * S, rng() * S, 6 + rng() * 22, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 0.45; // short-hair speckle
  for (let i = 0; i < 9000; i++) {
    ctx.fillStyle = palette[Math.floor(rng() * palette.length)];
    ctx.fillRect(Math.floor(rng() * S), Math.floor(rng() * S), 1, rng() < 0.35 ? 2 : 1);
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0 });
  coatCache.set(seed, mat);
  return mat;
}
