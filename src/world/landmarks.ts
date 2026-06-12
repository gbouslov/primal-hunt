/**
 * Landmarks — "the graveyard" world-story layer (ART-DIRECTION.md + GAME-DESIGN.md §3).
 *
 * Two discoverables built from the mammoth_skeleton_lo.glb (29,994 tri/instance):
 *   1. THE GRAVEYARD — 5 skeletons (~60 m ring, seeded remote site)
 *   2. THE LONE TUSK  — 1 skeleton buried to skull on a hillside (separate seeded site)
 *
 * Total GLB tris: 6 × 29,994 = 179,964.
 * Accent bones:   40 capsules  ≈    2,000.
 * Grand total: ~182,000 tris.
 *
 * GLB used: /assets/models/mammoth_skeleton_lo.glb (gltfpack -si 0.3 from draco source,
 * KHR_mesh_quantization only — plain GLTFLoader, no DRACOLoader needed).
 *
 * Fully static — zero per-frame work.
 * Never throws on GLB load failure; degrades to accent bones only.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mulberry32, WORLD_SEED } from '../core/rng';
import type { Terrain } from './terrain';

// ─── constants ────────────────────────────────────────────────────────────────

/** GLB raw longest axis ≈ 5.08 m (body length). */
const RAW_EXTENT = 5.08;

/** Target body length in metres for each skeleton instance. */
const SKEL_MIN_M = 8;
const SKEL_MAX_M = 11;

/** Bone accent palette matches debris.ts (0xd6cfbe). */
const BONE_COLOR = 0xd6cfbe;

/** Spawn is at (0, *, 8). Forbidden radius around it. */
const SPAWN_X = 0;
const SPAWN_Z = 8;
const SPAWN_CLEAR = 30;

// ─── site-finding ─────────────────────────────────────────────────────────────

interface Site { x: number; z: number; }

/**
 * Sample terrain on a seeded grid to find a valid graveyard / lone-tusk site.
 * Deterministic: same seed → same site every peer.
 *
 * Strategy: stride a coarse grid at ~15 m intervals over the candidate radius
 * band [minR, maxR], shuffle candidate order with mulberry32, accept first that
 * passes height + slope constraints.  Grid walk is fully seeded — no per-run
 * randomness beyond the PRNG stream.
 *
 * @param rng    Caller-owned mulberry32 instance (already advanced past any prior calls)
 * @param terrain  For height/slope queries
 * @param minR   Min distance from origin
 * @param maxR   Max distance from origin
 * @param hMax   Height ceiling
 * @param slopeMax  Slope ceiling
 * @param forbidden  Optional site to stay away from (≥ 80 m separation)
 */
function findSite(
  rng: () => number,
  terrain: Terrain,
  minR: number,
  maxR: number,
  hMax: number,
  slopeMax: number,
  forbidden?: Site,
): Site {
  // Build candidate list: angles in 5° steps, radii in ~20 m steps
  const candidates: [number, number][] = [];
  const step = 20;
  for (let r = minR; r <= maxR; r += step) {
    const circumference = 2 * Math.PI * r;
    const nAngles = Math.max(8, Math.round(circumference / step));
    for (let ai = 0; ai < nAngles; ai++) {
      const angle = (ai / nAngles) * Math.PI * 2;
      candidates.push([r * Math.cos(angle), r * Math.sin(angle)]);
    }
  }

  // Fisher–Yates shuffle via rng
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j]!, candidates[i]!];
  }

  for (const [cx, cz] of candidates) {
    if (Math.hypot(cx - SPAWN_X, cz - SPAWN_Z) < SPAWN_CLEAR) continue;
    if (forbidden && Math.hypot(cx - forbidden.x, cz - forbidden.z) < 80) continue;
    const h = terrain.height(cx, cz);
    const s = terrain.slope(cx, cz);
    if (h > hMax || s > slopeMax) continue;
    return { x: cx, z: cz };
  }

  // Deterministic fallback if no valid site found (shouldn't happen on normal terrain)
  return { x: 320, z: -180 };
}

// ─── main class ───────────────────────────────────────────────────────────────

export class Landmarks {
  /** Public for inspection / future compass-pip query. */
  readonly graveyardSite: Site;
  readonly loneTuskSite: Site;

  private group = new THREE.Group();

  constructor(scene: THREE.Scene, private terrain: Terrain) {
    // Two separate seeded streams so each site search is independent and
    // consuming extra candidates in one doesn't shift the other.
    const rngGrave = mulberry32(WORLD_SEED + 41);
    const rngTusk  = mulberry32(WORLD_SEED + 97);

    this.graveyardSite = findSite(rngGrave, terrain, 250, 400, 30, 0.3);
    this.loneTuskSite  = findSite(rngTusk,  terrain, 200, 380, 35, 0.35, this.graveyardSite);

    // Accent bones placed synchronously (no GLB needed)
    this.addAccentBones(rngGrave);

    scene.add(this.group);

    // GLB load — async, never throws
    void this.loadSkeletons();
  }

  // ─── accent bones ───────────────────────────────────────────────────────────

  /**
   * ≤40 instanced capsules scattered around the graveyard ring.
   * Same palette as debris.ts (0xd6cfbe, roughness 0.8).
   */
  private addAccentBones(rng: () => number): void {
    const COUNT = 40;
    const mat = new THREE.MeshStandardMaterial({ color: BONE_COLOR, roughness: 0.8 });
    const geo = new THREE.CapsuleGeometry(0.06, 0.55, 3, 6);
    const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
    mesh.castShadow = false;
    mesh.receiveShadow = true;

    const gx = this.graveyardSite.x;
    const gz = this.graveyardSite.z;
    const M = new THREE.Matrix4();
    const Q = new THREE.Quaternion();
    const QR = new THREE.Quaternion();
    const E = new THREE.Euler();
    const P = new THREE.Vector3();
    const S = new THREE.Vector3();

    let placed = 0;
    for (let i = 0; i < COUNT; i++) {
      // Distribute within 35 m of graveyard centre, avoiding 4 m dead-centre
      const a = rng() * Math.PI * 2;
      const r = 4 + rng() * 31;
      const bx = gx + Math.cos(a) * r;
      const bz = gz + Math.sin(a) * r;
      const bh = this.terrain.height(bx, bz);
      const sc = 0.5 + rng() * 0.8;

      // Lie flat with slight yaw, rotated 90° so capsule axis is horizontal
      Q.setFromEuler(E.set(0, rng() * Math.PI * 2, 0))
        .multiply(QR.setFromEuler(new THREE.Euler(0, 0, Math.PI / 2)));

      M.compose(P.set(bx, bh + 0.05, bz), Q, S.setScalar(sc));
      mesh.setMatrixAt(placed++, M);
    }
    mesh.count = placed;
    mesh.instanceMatrix.needsUpdate = true;
    this.group.add(mesh);
  }

  // ─── GLB skeleton loading ────────────────────────────────────────────────────

  /**
   * Loads mammoth_skeleton_lo.glb and places:
   *   - 5 skeletons in the graveyard ring
   *   - 1 skeleton (lone tusk) buried deep on a hillside
   *
   * Uses separate mulberry32 streams so placement is deterministic regardless of
   * when (or whether) the load completes.
   */
  private async loadSkeletons(): Promise<void> {
    const loader = new GLTFLoader();
    // mammoth_skeleton_lo.glb uses KHR_mesh_quantization only — no DRACOLoader needed.

    let gltf;
    try {
      gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
        loader.load(
          '/assets/models/mammoth_skeleton_lo.glb',
          resolve,
          undefined,
          reject,
        );
      });
    } catch (err) {
      console.warn('[landmarks] skeleton GLB failed to load — accent bones only', err);
      return;
    }

    // Extract first Mesh geometry + material from the loaded scene
    let skelGeo: THREE.BufferGeometry | null = null;
    let skelMat: THREE.Material | null = null;
    gltf.scene.traverse((obj) => {
      if (skelGeo) return;
      if (obj instanceof THREE.Mesh) {
        skelGeo = obj.geometry as THREE.BufferGeometry;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        skelMat = mats[0] as THREE.Material;
      }
    });

    if (!skelGeo || !skelMat) {
      console.warn('[landmarks] no Mesh found in skeleton GLB');
      return;
    }

    this.placeGraveyard(skelGeo, skelMat);
    this.placeLoneTusk(skelGeo, skelMat);
  }

  // ─── THE GRAVEYARD ──────────────────────────────────────────────────────────

  /**
   * 5 mammoth skeletons (8–11 m scale) half-buried in a ~60 m ring.
   * Each has varied yaw, pitch, and burial depth; some ribcages tilt skyward.
   *
   * Uses mulberry32(WORLD_SEED + 43) — separate from site-finding so the
   * ring layout is stable even if the site algorithm changes.
   */
  private placeGraveyard(geo: THREE.BufferGeometry, mat: THREE.Material): void {
    const COUNT = 5;
    const rng = mulberry32(WORLD_SEED + 43);
    const mesh = new THREE.InstancedMesh(geo, mat, COUNT);
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const gx = this.graveyardSite.x;
    const gz = this.graveyardSite.z;
    const RING_R = 26; // radius of ring (~60 m diameter / 2 + some variation)

    const M = new THREE.Matrix4();
    const Q = new THREE.Quaternion();
    const E = new THREE.Euler();
    const P = new THREE.Vector3();
    const S = new THREE.Vector3();

    for (let i = 0; i < COUNT; i++) {
      // Spread around ring with small angular jitter
      const baseAngle = (i / COUNT) * Math.PI * 2;
      const jitter = (rng() - 0.5) * 0.7;
      const a = baseAngle + jitter;
      const r = RING_R + (rng() - 0.5) * 14;

      const sx = gx + Math.cos(a) * r;
      const sz = gz + Math.sin(a) * r;
      const sh = this.terrain.height(sx, sz);

      // Scale: body length 8–11 m → scale factor off RAW_EXTENT
      const bodyM = SKEL_MIN_M + rng() * (SKEL_MAX_M - SKEL_MIN_M);
      const sc = bodyM / RAW_EXTENT;

      // Burial: 20–55% of model height sunk below ground
      // Raw height is ~3.44 m, so model height at scale = sc * 3.44
      const rawH = 3.44;
      const burialFraction = 0.20 + rng() * 0.35;
      const burial = sc * rawH * burialFraction;

      // Yaw: random, so they don't all face the same direction
      const yaw = rng() * Math.PI * 2;

      // Pitch: most lie near-flat; some ribcages tilt skyward (up to 55°)
      // Negative pitch tilts the "head" end up
      const pitchSign = rng() < 0.5 ? 1 : -1;
      const pitchAmt = (rng() < 0.4 ? 0.3 + rng() * 0.65 : rng() * 0.18) * pitchSign;

      // Roll: slight side tilt for variety
      const roll = (rng() - 0.5) * 0.25;

      E.set(pitchAmt, yaw, roll, 'YXZ');
      Q.setFromEuler(E);

      M.compose(P.set(sx, sh - burial, sz), Q, S.setScalar(sc));
      mesh.setMatrixAt(i, M);
    }

    mesh.instanceMatrix.needsUpdate = true;
    this.group.add(mesh);
  }

  // ─── THE LONE TUSK ──────────────────────────────────────────────────────────

  /**
   * One skeleton buried 65–75% deep so only the skull + tusks erupt from the hillside.
   * Tilted to look like it's emerging from the slope, yaw roughly into the hill.
   *
   * Uses mulberry32(WORLD_SEED + 99) — independent of graveyard layout.
   */
  private placeLoneTusk(geo: THREE.BufferGeometry, mat: THREE.Material): void {
    const rng = mulberry32(WORLD_SEED + 99);
    const mesh = new THREE.InstancedMesh(geo, mat, 1);
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const tx = this.loneTuskSite.x;
    const tz = this.loneTuskSite.z;
    const th = this.terrain.height(tx, tz);

    const bodyM = SKEL_MIN_M + rng() * (SKEL_MAX_M - SKEL_MIN_M);
    const sc = bodyM / RAW_EXTENT;

    const rawH = 3.44;
    // Bury 65–75%: only skull/tusks protrude
    const burialFraction = 0.65 + rng() * 0.10;
    const burial = sc * rawH * burialFraction;

    // Tilt so the skull end pitches upward out of the hillside (~30–50° forward tilt)
    const pitch = 0.52 + rng() * 0.35;
    const yaw = rng() * Math.PI * 2;
    const roll = (rng() - 0.5) * 0.2;

    const M = new THREE.Matrix4();
    const Q = new THREE.Quaternion();
    const E = new THREE.Euler();
    const P = new THREE.Vector3();
    const S = new THREE.Vector3();

    E.set(pitch, yaw, roll, 'YXZ');
    Q.setFromEuler(E);
    M.compose(P.set(tx, th - burial, tz), Q, S.setScalar(sc));
    mesh.setMatrixAt(0, M);

    mesh.instanceMatrix.needsUpdate = true;
    this.group.add(mesh);
  }
}
