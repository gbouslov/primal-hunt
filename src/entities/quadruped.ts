import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng';
import { WORLD_SIZE, type Terrain } from '../world/terrain';

/** Threat fed by the orchestrator. yaw/hp (player view dir + health) refine wolf
 *  lunges/courage. fear01 (0..1 scariness) steers the mammoth herd's flee lane
 *  (GAME-DESIGN §2 STEERABLE FEAR); stealth01 is consumed by herd alert logic. */
export interface FaunaThreat {
  x: number; z: number; id: string; yaw?: number; hp?: number; fear01?: number; stealth01?: number;
}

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
  traw: number; tstealth: number; // raw nearest distance + stealth of the cached threat
  entangleT: number; // bolas snare countdown (s), clamps target speed while active
  deadT: number;
  /** Local-only hit-reaction timer (s). NEVER serialized — guests re-derive flinch
   *  from their own HitMsg arrivals. Drives the additive flinch/stumble pose. */
  flinchT: number;
  /** Latched ground speed at the instant of death (0..1), for the momentum tumble.
   *  Local-only; guests set it from the last wire speed01 before hp crossed 0. */
  deathMomentum: number;
}

export function makeCritter(
  x: number, z: number, yaw: number, hp: number, phase: number, mode: string,
): Critter {
  return {
    x, z, yaw, hp, phase, mode,
    pitch: 0, speed01: 0, modeT: 0, cd: 0,
    dirX: 0, dirZ: 0, target01: 0, turn: 2,
    fleeX: Math.sin(yaw), fleeZ: Math.cos(yaw),
    tdist: Infinity, tx: 0, tz: 0, traw: Infinity, tstealth: 0, entangleT: 0, deadT: 0,
    flinchT: 0, deathMomentum: 0,
  };
}

// Perceived-distance multiplier for crouch/slow threats. Mammoths have their own
// alert-radius cut; this gives deer, hares, bison, and reindeer a readable stalk lane.
export const FAUNA_STEALTH_DIST_BOOST = 2.2;
export const FAUNA_STEALTH_HARD_PANIC_CUT = 0.45;

/** High stealth should still make prey look up, but not instantly explode into
 *  full panic unless the hunter is truly inside the animal's personal space. */
export function stealthHardPanicRadius(c: Critter, baseRadius: number): number {
  return baseRadius * (1 - FAUNA_STEALTH_HARD_PANIC_CUT * clamp(c.tstealth, 0, 1));
}

/** Caches the nearest perceived threat and keeps the unit away-vector fresh. */
export function sense(c: Critter, threats: FaunaThreat[]): void {
  let td = Infinity, tx = 0, tz = 0, traw = Infinity, tstealth = 0;
  for (const t of threats) {
    const raw = Math.hypot(t.x - c.x, t.z - c.z);
    const stealth = clamp(t.stealth01 ?? 0, 0, 1);
    const perceived = raw * (1 + FAUNA_STEALTH_DIST_BOOST * stealth);
    if (perceived < td) { td = perceived; tx = t.x; tz = t.z; traw = raw; tstealth = stealth; }
  }
  c.tdist = td;
  c.traw = traw;
  c.tstealth = tstealth;
  if (td < Infinity) {
    c.tx = tx; c.tz = tz;
    const inv = 1 / Math.max(traw, 1e-3);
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
  if (c.entangleT > 0) {
    c.entangleT = Math.max(0, c.entangleT - dt);
    c.target01 = Math.min(c.target01, 0.24);
  }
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

/** Slim two-radius leg segment, pivot at local origin extending down -Y. */
export function slimLeg(
  rTop: number, rBot: number, len: number, joint: boolean,
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const shaft = new THREE.CylinderGeometry(rTop, rBot, len, 8, 1);
  shaft.translate(0, -len / 2, 0);
  parts.push(shaft);
  if (joint) {
    const ball = new THREE.SphereGeometry(rBot * 1.15, 7, 5);
    ball.translate(0, -len, 0);
    parts.push(ball);
  } else {
    const hoof = new THREE.CylinderGeometry(rBot + 0.005, rBot + 0.02, 0.07, 7, 1);
    hoof.translate(0, -(len - 0.035), 0);
    parts.push(hoof);
  }
  const merged = mergeGeometries(parts);
  merged.computeVertexNormals();
  return merged;
}

const coatCache = new Map<number, THREE.MeshStandardMaterial>();

/**
 * Deterministic pelt material (canvas texture), cached per seed. Directional
 * hair strokes + mottling; sheen gives the soft fur rim-light real pelts have.
 * vertexColors is ON — every geometry using a coat needs a `color` attribute
 * (species bake AO/markings via bakeTint; helpers default missing ones to white).
 */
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
  ctx.globalAlpha = 0.28; // directional hair strokes (combed along v)
  ctx.lineWidth = 1;
  for (let i = 0; i < 5200; i++) {
    ctx.strokeStyle = palette[Math.floor(rng() * palette.length)];
    const x = rng() * S, y = rng() * S;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rng() - 0.5) * 3, y + 3 + rng() * 7);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.4; // short-hair speckle
  for (let i = 0; i < 6000; i++) {
    ctx.fillStyle = palette[Math.floor(rng() * palette.length)];
    ctx.fillRect(Math.floor(rng() * S), Math.floor(rng() * S), 1, rng() < 0.35 ? 2 : 1);
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshPhysicalMaterial({
    map: tex, roughness: 0.88, metalness: 0, vertexColors: true,
    sheen: 0.35, sheenRoughness: 0.72,
    sheenColor: new THREE.Color(base).multiplyScalar(0.6),
  });
  // Kill the flat single-color read: value-band by world-up (under-volumes darker,
  // top/back lighter), add a warm fresnel rim, and dust snow on up-facing surfaces.
  // Per-vertex, no extra uniforms (uses built-in cameraPosition) → instancing-safe.
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 vCoatN;\nvarying vec3 vCoatV;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 coatWp = modelMatrix * vec4(transformed, 1.0);
        vCoatN = normalize(mat3(modelMatrix) * normal);
        vCoatV = cameraPosition - coatWp.xyz;`,
      );
    shader.fragmentShader =
      'varying vec3 vCoatN;\nvarying vec3 vCoatV;\n' +
      shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
        vec3 cN = normalize(vCoatN);
        vec3 cV = normalize(vCoatV);
        // 1. value band: belly/underside in shadow-volume darker, back/top lifted.
        float upN = cN.y * 0.5 + 0.5;            // 0 under → 1 up
        gl_FragColor.rgb *= mix(0.80, 1.12, upN);
        // 2. warm fresnel rim so living things pop from the background (ART rim light).
        float cf = pow(1.0 - max(0.0, dot(cN, cV)), 3.0);
        gl_FragColor.rgb += vec3(0.34, 0.24, 0.12) * cf;
        // 3. snow dusting on up-facing surfaces (world-up mask, cool white).
        float dust = smoothstep(0.62, 1.0, cN.y) * 0.16;
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.84, 0.89, 0.97), dust);`,
      );
  };
  mat.customProgramCacheKey = () => 'faunaCoat';
  coatCache.set(seed, mat);
  return mat;
}

let catchGeo: THREE.SphereGeometry | null = null;
let catchMat: THREE.MeshBasicMaterial | null = null;

/** Tiny white specular glint planted on an eyeball — makes creatures read alive. */
export function addEyeCatch(eye: THREE.Object3D, eyeR: number): void {
  catchGeo ??= new THREE.SphereGeometry(1, 6, 4);
  catchMat ??= new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const dot = new THREE.Mesh(catchGeo, catchMat);
  dot.scale.setScalar(eyeR * 0.22);
  dot.position.set(0, eyeR * 0.42, eyeR * 0.78); // upper-front of the cornea
  eye.add(dot);
}

let ruffAlpha: THREE.CanvasTexture | null = null;
const ruffCache = new Map<string, THREE.MeshStandardMaterial>();

function ruffStrands(): THREE.CanvasTexture {
  if (ruffAlpha) return ruffAlpha;
  const S = 256;
  const rng = mulberry32(4407);
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, S, S);
  ctx.lineCap = 'round';
  // Dense, long, near-vertical hanging strands (v = down) with clumps + gaps — a
  // hanging mane, not a speckle ball. Long tapered guard hairs reach the outer
  // shells so the fringe breaks the silhouette into hair rather than a hard sphere.
  for (let i = 0; i < 7000; i++) {
    const v = 0.30 + 0.70 * Math.pow(rng(), 0.7); // a few survive to the tallest shells
    const g = Math.floor(v * 255);
    ctx.strokeStyle = `rgb(${g},${g},${g})`;
    ctx.lineWidth = 0.8 + rng() * 0.9;
    const x = rng() * S, y = rng() * S;
    const len = 10 + rng() * 26;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rng() - 0.5) * 4, y + len); // hangs downward (+v)
    ctx.stroke();
  }
  for (let i = 0; i < 4000; i++) { // fine under-fuzz keeps inner shells solid
    const g = Math.floor((0.2 + 0.3 * rng()) * 255);
    ctx.fillStyle = `rgb(${g},${g},${g})`;
    ctx.fillRect(Math.floor(rng() * S), Math.floor(rng() * S), 1, 1 + (rng() < 0.4 ? 1 : 0));
  }
  ruffAlpha = new THREE.CanvasTexture(cv);
  ruffAlpha.wrapS = ruffAlpha.wrapT = THREE.RepeatWrapping;
  return ruffAlpha;
}

/**
 * Shaggy ruff/mane built from concentric alpha-strand shells that DROOP downward
 * per layer — so it hangs like winter fur instead of reading as a speckly ball.
 * More shells + a gentle alphaTest ramp give a soft fringe; the outer shells sag
 * (gravity) and thin out. Cheap (no per-frame cost), shared materials per key.
 */
export function addRuff(
  parent: THREE.Object3D, x: number, y: number, z: number,
  rx: number, ry: number, rz: number, colors: string[],
): void {
  const geo = new THREE.SphereGeometry(1, 13, 9); // low-poly shell; alpha strands carry detail
  geo.scale(rx, ry, rz);
  const layers = colors.length + 2; // a few extra shells for a soft, dense fringe
  for (let i = 0; i < layers; i++) {
    const t = i / (layers - 1);
    const col = colors[Math.min(colors.length - 1, Math.floor(t * colors.length))];
    const key = `${col}:${i}/${layers}`;
    let m = ruffCache.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        color: col, alphaMap: ruffStrands(),
        alphaTest: 0.12 + 0.62 * t, // gentle ramp: dense roots → wispy tips
        roughness: 0.95, metalness: 0, side: THREE.DoubleSide,
      });
      ruffCache.set(key, m);
    }
    const shell = new THREE.Mesh(geo, m);
    const s = 1 + i * 0.055; // tighter spacing → reads as one volume, not stacked rings
    shell.scale.set(s, s, s);
    shell.position.set(x, y - i * 0.018 * ry, z); // each shell sags a hair (mane hang)
    shell.castShadow = false;
    parent.add(shell);
  }
}
