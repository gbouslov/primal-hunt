import * as THREE from 'three';
import { mulberry32, WORLD_SEED } from '../core/rng';
import type { Terrain } from '../world/terrain';
import type { AnimalWire } from '../net/protocol';

// Ravens — the steppe's signposting. A loose unkindness wheels over the biggest
// concentration of meat: a fresh carcass, failing that the densest live herd.
// They ARE the minimap — "birds mean something's there." Instanced, ~1 draw call,
// no per-bird allocation, no main.ts wiring (Fauna owns + ticks them).

const RAVEN_COUNT = 5;
const SPAWN_RANGE = 400; // only wheel over a focus within this of the player
const RING_R = 11; // horizontal circling radius
const RING_R_VAR = 5;
const ALT = 26; // mean height above the focus point
const ALT_VAR = 7;
const SPEED = 0.55; // rad/s base orbit rate
const CAW_RANGE = 60; // audible caw radius (orchestrator wires the actual sound)
const CAW_MIN_GAP = 1.4; // seconds between caws (whole flock)

interface Focus { x: number; z: number; weight: number }

/** Per-raven orbit params — deterministic so host and solo render identically. */
interface Bird {
  ring: number; alt: number; phase: number; rate: number; flap: number;
}

export class Scavengers {
  readonly group = new THREE.Group();
  private mesh: THREE.InstancedMesh;
  private birds: Bird[] = [];
  private dummy = new THREE.Object3D();
  private focus = new THREE.Vector3();
  private haveFocus = false;
  private cawT = 0;
  /** Set by the orchestrator to play a positional caw (no caw synth exists yet —
   *  see INTEGRATION-stories.md "audio ask"). No-op until wired. */
  onCaw: ((x: number, z: number) => void) | null = null;

  constructor(scene: THREE.Object3D, _terrain: Terrain, seed = WORLD_SEED + 9100) {
    const geo = ravenGeometry();
    const mat = new THREE.MeshStandardMaterial({
      color: 0x14161c, roughness: 0.85, metalness: 0,
      emissive: 0x0a0c12, emissiveIntensity: 0.15, // keeps them readable as dark Vs vs sky
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, RAVEN_COUNT);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.count = 0; // hidden until a focus appears
    this.group.add(this.mesh);
    scene.add(this.group);

    const rng = mulberry32(seed);
    for (let i = 0; i < RAVEN_COUNT; i++) {
      this.birds.push({
        ring: RING_R + (rng() - 0.5) * 2 * RING_R_VAR,
        alt: ALT + (rng() - 0.5) * 2 * ALT_VAR,
        phase: rng() * Math.PI * 2,
        rate: SPEED * (0.8 + rng() * 0.5) * (rng() < 0.5 ? 1 : -1), // mixed orbit directions
        flap: rng() * Math.PI * 2,
      });
    }
  }

  /**
   * @param time wall-clock seconds (orbit + flap phase).
   * @param player listener position (range-gates the caw + chooses near foci).
   * @param herd mammoth AnimalWires (densest live cluster = a focus if no carcass).
   * @param carcasses world positions of fresh carcasses (highest-priority focus).
   */
  update(
    dt: number, time: number, player: THREE.Vector3,
    herd: AnimalWire[], carcasses: THREE.Vector3[],
  ): void {
    const target = this.pickFocus(player, herd, carcasses);
    if (!target) { this.mesh.count = 0; this.haveFocus = false; return; }
    // Ease the wheel center toward a new focus so the flock drifts, never teleports.
    if (!this.haveFocus) { this.focus.set(target.x, 0, target.z); this.haveFocus = true; }
    this.focus.x += (target.x - this.focus.x) * Math.min(1, dt * 0.4);
    this.focus.z += (target.z - this.focus.z) * Math.min(1, dt * 0.4);
    const baseY = player.y; // cheap: hover relative to the player's elevation band

    this.mesh.count = RAVEN_COUNT;
    for (let i = 0; i < RAVEN_COUNT; i++) {
      const b = this.birds[i];
      b.phase += dt * b.rate;
      b.flap += dt * (7 + 3 * Math.sin(b.phase * 1.7)); // irregular wingbeat
      const cx = this.focus.x + Math.cos(b.phase) * b.ring;
      const cz = this.focus.z + Math.sin(b.phase) * b.ring;
      const cy = baseY + b.alt + Math.sin(time * 0.6 + b.phase) * 2.5;
      this.dummy.position.set(cx, cy, cz);
      // Face along the tangent of the orbit (velocity direction).
      const heading = b.phase + (b.rate > 0 ? Math.PI / 2 : -Math.PI / 2);
      this.dummy.rotation.set(0, heading, 0);
      const flap = Math.sin(b.flap);
      this.dummy.rotation.z = flap * 0.5; // wing-beat bank/roll
      const s = 1; // wings are baked into the geo; roll sells the flap
      this.dummy.scale.set(s, s, s);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;

    // Caw when the flock is overhead and within earshot.
    this.cawT -= dt;
    const fd = Math.hypot(this.focus.x - player.x, this.focus.z - player.z);
    if (fd < CAW_RANGE && this.cawT <= 0) {
      this.cawT = CAW_MIN_GAP + Math.random() * 1.2;
      this.onCaw?.(this.focus.x, this.focus.z);
    }
  }

  /** Carcass (any, nearest) beats herd (densest live cluster). null = nothing in range. */
  private pickFocus(player: THREE.Vector3, herd: AnimalWire[], carcasses: THREE.Vector3[]): Focus | null {
    let best: Focus | null = null;
    let bestScore = -Infinity;
    for (const c of carcasses) {
      const d = Math.hypot(c.x - player.x, c.z - player.z);
      if (d > SPAWN_RANGE) continue;
      const score = 1000 - d; // carcasses always win, nearest first
      if (score > bestScore) { bestScore = score; best = { x: c.x, z: c.z, weight: 1 }; }
    }
    if (best) return best;
    // No carcass: wheel over the densest live mammoth cluster (the action signpost).
    let cx = 0, cz = 0, n = 0;
    for (const w of herd) {
      if (w[6] <= 0) continue; // dead handled above
      const d = Math.hypot(w[2] - player.x, w[3] - player.z);
      if (d > SPAWN_RANGE) continue;
      cx += w[2]; cz += w[3]; n++;
    }
    if (n >= 3) return { x: cx / n, z: cz / n, weight: 0.5 }; // a real herd, not a stray
    return null;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.group.removeFromParent();
  }
}

/** A single raven: swept-back delta wings + a stubby fuselage + wedge tail.
 *  Reads as a dark banking V from below at any distance. */
function ravenGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [1, -1]) {
    const wing = new THREE.BufferGeometry();
    // Triangle from shoulder → swept wingtip → trailing-edge notch.
    const v = new Float32Array([
      0, 0, 0.08,
      0.62 * side, 0.02, -0.18, // swept back + slightly up (dihedral)
      0.10 * side, 0, -0.14,
    ]);
    wing.setAttribute('position', new THREE.BufferAttribute(v, 3));
    wing.setIndex([0, 1, 2]);
    parts.push(wing);
  }
  const body = new THREE.ConeGeometry(0.05, 0.34, 5);
  body.rotateX(Math.PI / 2); // point +Z forward
  body.translate(0, 0, -0.02);
  parts.push(body);
  const tail = new THREE.BufferGeometry(); // wedge tail
  tail.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    0.05, 0, -0.14, -0.05, 0, -0.14, 0, 0, -0.32,
  ]), 3));
  tail.setIndex([0, 1, 2]);
  parts.push(tail);
  const merged = mergeBuffers(parts);
  merged.computeVertexNormals();
  return merged;
}

/** Tiny local merge (avoids importing BufferGeometryUtils for 4 triangles). */
function mergeBuffers(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const verts: number[] = [];
  const idx: number[] = [];
  let base = 0;
  for (const g of geos) {
    const pos = g.attributes.position as THREE.BufferAttribute;
    const index = g.index;
    for (let i = 0; i < pos.count; i++) verts.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    if (index) for (let i = 0; i < index.count; i++) idx.push(base + index.getX(i));
    else for (let i = 0; i < pos.count; i++) idx.push(base + i);
    base += pos.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
  out.setIndex(idx);
  return out;
}
