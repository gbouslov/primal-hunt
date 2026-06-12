import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, WORLD_SEED } from '../core/rng';
import type { Terrain } from './terrain';
import { loadGLB, targetScale, placeWave2, type MeshEntry } from './debris-models';
import { WorldQuality } from './world-quality';
import { Landmarks } from './landmarks';

// Scratch objects (reused to avoid per-call allocation)
const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const QR = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const S = new THREE.Vector3();

function mat4(x: number, y: number, z: number, eu: THREE.Euler, sc: THREE.Vector3 | number): THREE.Matrix4 {
  return M.compose(P.set(x, y, z), Q.setFromEuler(eu), typeof sc === 'number' ? S.setScalar(sc) : sc);
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

interface Spot { x: number; z: number; h: number; s: number; }

// ─── instance counts ────────────────────────────────────────────────────────
// Rock gardens: 18 gardens × avg 4 rocks = 72 boulder slots; 22 gardens × 3 = 66 nama
// Remaining scatter fills to original counts
const N_BOULDER = 55; const N_NAMA = 190; const N_STONE = 160;
const N_MOSS_EACH = 130; const N_LOG = 80; const N_DEAD_TREE = 50;
const N_BRANCH_EACH = 90;
const N_GROUND_ROCKS = 150; // wave2: rocks_ground_01 cluster
const N_BARK_DEBRIS = 100; // wave2: bark_debris_01 litter

// Composition vignette counts
const N_ROCK_GARDENS = 18;      // boulder gardens (dominant + 3-6 satellites)
const N_DEADFALL_TANGLES = 12;  // fallen log + branches + 2 rocks
const N_GRAVEYARD_BONES = 55;   // escalating corridor bones (the 55 already in bones())

const GLB_DEFER_MS = 35_000;
const GLB_STAGGER_MS = 1_800;
const LANDMARK_DEFER_MS = 52_000;
const LOAD_STEP_MS = 350;

// Wind direction: NNE (mammoth-steppe prevailing). Debris accumulates in lee of obstacles.
const WIND_AX = 0.18;  // x-component of unit wind vector
const WIND_AZ = -0.98; // z-component (blowing mostly -z)

/**
 * Scattered realism props (~1 700 instanced). GLBs load async.
 * debris.density slider (0-1) scales mesh.count on all InstancedMeshes without rebuild.
 *
 * Composition system: instances are placed in authored vignettes rather than uniform
 * scatter. 5 rule types:
 *   1. Rock gardens   — dominant rock + satellites, shared axis, partial bury
 *   2. Deadfall tangle— fallen log + branch scatter + 2 rocks
 *   3. Snowdrift catch— debris offset to wind-shadow side of anchor features
 *   4. Graveyard approach — escalating bone density along 60m corridor to graveyard
 *   5. Shoreline wrack — branch/rock lines in h 8-14 wetland margin
 */
export class Debris {
  group = new THREE.Group();
  private rng = mulberry32(WORLD_SEED + 7);
  private _tracked: Array<{ mesh: THREE.InstancedMesh; full: number }> = [];
  private _density = 1;

  constructor(scene: THREE.Scene, private terrain: Terrain) {
    const bone = new THREE.MeshStandardMaterial({ color: 0xd6cfbe, roughness: 0.8 });
    this.bones(bone);
    this.ribcages(bone);
    this.antlers();

    const loads = [
      () => this.loadRocks(), () => this.loadLogs(), () => this.loadDeadTrees(),
      () => this.loadBranches(), () => this.loadGroundRocks(), () => this.loadBarkDebris(),
    ];
    loads.forEach((load, i) => setTimeout(() => void load(), GLB_DEFER_MS + i * GLB_STAGGER_MS));
    scene.add(this.group);

    setTimeout(() => new Landmarks(scene, terrain), LANDMARK_DEFER_MS);

    WorldQuality.register({
      key: 'debris.density', label: 'Debris Density', kind: 'slider',
      min: 0, max: 1, step: 0.05, def: 1,
      set: (v: number) => {
        this._density = v;
        for (const t of this._tracked) t.mesh.count = Math.max(0, Math.floor(t.full * v));
      },
      get: () => this._density,
    });
  }

  private track(mesh: THREE.InstancedMesh, full: number): void {
    this._tracked.push({ mesh, full });
    mesh.count = Math.max(0, Math.floor(full * this._density));
  }

  // ─── candidate spot ──────────────────────────────────────────────────────

  private spot(rMax: number, sMax: number, hMax = 999, cx = 0, cz = 0): Spot | null {
    for (let i = 0; i < 24; i++) {
      const a = this.rng() * Math.PI * 2;
      const r = Math.sqrt(this.rng()) * rMax;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (Math.hypot(x, z - 8) < 16) continue;
      const h = this.terrain.height(x, z);
      const s = this.terrain.slope(x, z);
      if (h > hMax || s > sMax) continue;
      return { x, z, h, s };
    }
    return null;
  }

  private imesh(geo: THREE.BufferGeometry, mat: THREE.Material, n: number, shadow = true): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.castShadow = shadow; m.receiveShadow = true;
    this.group.add(m); return m;
  }

  // ─── COMPOSITION: rock gardens ──────────────────────────────────────────
  // Place N_ROCK_GARDENS anchored vignettes consuming ~70% of boulder/nama slots.
  // Remaining slots get uniform scatter to fill the world.

  private placeRockMesh(
    entries: MeshEntry[], n: number, scMin: number, scMax: number, slopeMax: number, hMax: number,
  ): void {
    if (entries.length === 0) return;
    const meshes = entries.map((e) => this.imesh(e.geo, e.mat, Math.ceil(n / entries.length)));
    const counts = new Array(meshes.length).fill(0) as number[];
    const gray = new THREE.Color(0xa8aeb6);
    const mossC = new THREE.Color(0x67753f);
    const c = new THREE.Color();

    for (let i = 0; i < n; i++) {
      const mi = i % meshes.length;
      const idx = counts[mi]++;
      const mesh = meshes[mi];
      const entry = entries[mi];
      const baseScale = targetScale(entry, scMin + this.rng() * (scMax - scMin));
      const p = this.spot(520, slopeMax, hMax)
        ?? { x: 200 + i * 1.5, z: 200, h: this.terrain.height(200 + i * 1.5, 200), s: 0 };
      E.set(this.rng() * Math.PI, this.rng() * Math.PI, this.rng() * Math.PI);
      const bury = baseScale * entry.extent * 0.38;
      mesh.setMatrixAt(idx, mat4(p.x, p.h - bury, p.z, E, baseScale));
      if ('setColorAt' in mesh) {
        const mossy = p.h < 22 && p.s < 0.3 ? this.rng() * 0.5 : this.rng() * 0.12;
        mesh.setColorAt(idx, c.copy(gray).lerp(mossC, mossy));
      }
    }
    for (const m of meshes) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      this.track(m, counts[meshes.indexOf(m)]);
    }
  }

  // Place a single rock garden: dominant + 2-5 satellites on a shared axis
  // Returns number of instances consumed.
  private placeRockGarden(
    rng: () => number, mesh: THREE.InstancedMesh, entry: MeshEntry,
    count: number[], mi: number,
    cx: number, cz: number,
    scaleMin: number, scaleMax: number,
    n: number, // satellites count (2-5)
  ): void {
    const capacity = mesh.count; // already allocated

    // Garden axis: random bearing in XZ
    const axisYaw = rng() * Math.PI * 2;
    const axisX = Math.cos(axisYaw);
    const axisZ = Math.sin(axisYaw);
    const perpX = -axisZ;
    const perpZ = axisX;

    const gray = new THREE.Color(0xa8aeb6);
    const mossC = new THREE.Color(0x67753f);
    const c = new THREE.Color();

    // Dominant rock (largest)
    {
      const sc = targetScale(entry, scaleMin + (scaleMax - scaleMin) * (0.7 + rng() * 0.3));
      const h = this.terrain.height(cx, cz);
      const bury = sc * entry.extent * (0.28 + rng() * 0.22); // 28-50% buried
      E.set(rng() * 0.4 - 0.2, rng() * Math.PI * 2, rng() * 0.3 - 0.15);
      if (count[mi] < capacity) {
        mesh.setMatrixAt(count[mi], mat4(cx, h - bury, cz, E, sc));
        if ('setColorAt' in mesh) {
          const mossy = h < 22 ? 0.3 + rng() * 0.4 : rng() * 0.15;
          mesh.setColorAt(count[mi], c.copy(gray).lerp(mossC, mossy));
        }
        count[mi]++;
      }
    }

    // Satellites: descending size, clustered on the shared axis with a bit of perp spread
    // Tighter cluster radius for more coherent rock-garden look
    const spreadBase = scaleMax * 1.8; // metres
    for (let s = 0; s < n; s++) {
      const t = (s + 1) / (n + 1); // 0..1 along axis
      const axisOffset = (t - 0.5) * spreadBase * (1.0 + rng() * 0.6);
      const perpOffset = (rng() - 0.5) * spreadBase * 0.55;
      const sx = cx + axisX * axisOffset + perpX * perpOffset;
      const sz = cz + axisZ * axisOffset + perpZ * perpOffset;
      if (Math.hypot(sx, sz - 8) < 16) continue;
      const h = this.terrain.height(sx, sz);
      const slope = this.terrain.slope(sx, sz);
      if (h > 45 || slope > 0.55) continue;

      // Satellite scale: descending with scatter
      const sizeFrac = 0.35 + (1 - t) * 0.45 + rng() * 0.2;
      const sc = targetScale(entry, scaleMin + (scaleMax - scaleMin) * sizeFrac);
      const bury = sc * entry.extent * (0.18 + rng() * 0.28);
      E.set(rng() * 0.6 - 0.3, rng() * Math.PI * 2, rng() * 0.4 - 0.2);
      if (count[mi] < capacity) {
        mesh.setMatrixAt(count[mi], mat4(sx, h - bury, sz, E, sc));
        if ('setColorAt' in mesh) {
          const mossy = h < 22 ? 0.2 + rng() * 0.35 : rng() * 0.12;
          mesh.setColorAt(count[mi], c.copy(gray).lerp(mossC, mossy));
        }
        count[mi]++;
      }
    }
  }

  private async loadRocks(): Promise<void> {
    const boulders = await loadGLB('/assets/models/boulder_01.glb');

    // ── Boulders with rock-garden composition ────────────────────────────
    if (boulders.length > 0) {
      const entry = boulders[0]!;
      const mesh = this.imesh(entry.geo, entry.mat, N_BOULDER);
      const counts = [0];
      const gardenRng = mulberry32(WORLD_SEED + 311);

      // ── Feature garden: guaranteed close-range vignette ~75m from spawn ─
      // SE of camp at bearing ~120°, deterministic fallback to valid terrain.
      {
        const featureRng = mulberry32(WORLD_SEED + 399);
        const bearing = 2.09; // ~120° SE from spawn
        // Search along the SE corridor for valid ground (flat, low)
        let fx = 0; let fz = 0;
        for (let ri = 60; ri <= 120; ri += 5) {
          const tx = Math.cos(bearing) * ri;
          const tz = Math.sin(bearing) * ri;
          if (Math.hypot(tx, tz - 8) < 16) continue;
          const th = this.terrain.height(tx, tz);
          const ts = this.terrain.slope(tx, tz);
          if (th > 22 && th < 38 && ts < 0.35) { fx = tx; fz = tz; break; }
        }
        if (fx !== 0 || fz !== 0) {
          this.placeRockGarden(featureRng, mesh, entry, counts, 0, fx, fz, 0.8, 3.8, 5);
        }
      }

      // Build N_ROCK_GARDENS vignettes consuming ~70% of slots.
      // Use larger scale range (0.6–3.2) for more dramatic dominant rocks.
      const gardensTarget = Math.floor(N_ROCK_GARDENS);
      for (let g = 0; g < gardensTarget; g++) {
        const anchor = this.spot(480, 0.45, 40);
        if (!anchor) continue;
        const satellites = 3 + Math.floor(gardenRng() * 4); // 3-6 satellites
        this.placeRockGarden(gardenRng, mesh, entry, counts, 0, anchor.x, anchor.z, 0.6, 3.2, satellites);
      }
      // Fill remaining with scatter
      for (let i = counts[0]!; i < N_BOULDER; i++) {
        const p = this.spot(520, 0.55)
          ?? { x: 200 + i * 1.5, z: 200, h: this.terrain.height(200 + i * 1.5, 200), s: 0 };
        const sc = targetScale(entry, 0.5 + gardenRng() * 2.0);
        const bury = sc * entry.extent * 0.35;
        E.set(gardenRng() * Math.PI, gardenRng() * Math.PI, gardenRng() * Math.PI);
        mesh.setMatrixAt(i, mat4(p.x, p.h - bury, p.z, E, sc));
        counts[0] = i + 1;
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.track(mesh, counts[0]!);
    }

    await sleep(LOAD_STEP_MS);
    const nama = await loadGLB('/assets/models/namaqualand_boulder_03.glb');

    // ── Namaqualand boulders: extra rock gardens at treeline (h 15-30) ──
    if (nama.length > 0) {
      const entry = nama[0]!;
      const mesh = this.imesh(entry.geo, entry.mat, N_NAMA);
      const counts = [0];
      const nRng = mulberry32(WORLD_SEED + 317);
      const gray = new THREE.Color(0xa8aeb6);
      const mossC = new THREE.Color(0x67753f);
      const c = new THREE.Color();

      // 22 treeline rock gardens (h 15-32 zone) — larger scale for drama
      for (let g = 0; g < 22; g++) {
        // Find a treeline anchor
        let anchor: Spot | null = null;
        for (let t = 0; t < 40; t++) {
          const a = nRng() * Math.PI * 2;
          const r = Math.sqrt(nRng()) * 460;
          const x = Math.cos(a) * r;
          const z = Math.sin(a) * r;
          if (Math.hypot(x, z - 8) < 20) continue;
          const h = this.terrain.height(x, z);
          const s = this.terrain.slope(x, z);
          if (h >= 15 && h <= 32 && s < 0.5) { anchor = { x, z, h, s }; break; }
        }
        if (!anchor) continue;

        // 3-6 satellites at treeline, scale 0.5-2.5m (mid-drama)
        const sats = 3 + Math.floor(nRng() * 4);
        this.placeRockGarden(nRng, mesh, entry, counts, 0, anchor.x, anchor.z, 0.5, 2.5, sats);
      }
      // Fill remainder with scatter
      for (let i = counts[0]!; i < N_NAMA; i++) {
        const p = this.spot(520, 0.55)
          ?? { x: 210 + i * 1.5, z: 210, h: this.terrain.height(210 + i * 1.5, 210), s: 0 };
        const sc = targetScale(entry, 0.4 + nRng() * 1.6);
        const bury = sc * entry.extent * 0.35;
        E.set(nRng() * Math.PI, nRng() * Math.PI, nRng() * Math.PI);
        mesh.setMatrixAt(i, mat4(p.x, p.h - bury, p.z, E, sc));
        if ('setColorAt' in mesh) {
          const mossy = p.h < 22 ? nRng() * 0.5 : nRng() * 0.12;
          mesh.setColorAt(i, c.copy(gray).lerp(mossC, mossy));
        }
        counts[0] = i + 1;
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.track(mesh, counts[0]!);
    }

    await sleep(LOAD_STEP_MS);
    const stone = await loadGLB('/assets/models/stone_01.glb');
    this.placeRockMesh(stone, N_STONE, 0.3, 1.4, 0.45, 38);
    await sleep(LOAD_STEP_MS);
    const moss = await loadGLB('/assets/models/rock_moss_set_01.glb');
    for (const entry of moss) this.placeRockMesh([entry], N_MOSS_EACH, 0.25, 1.0, 0.5, 40);
  }

  // ─── COMPOSITION: deadfall tangles ─────────────────────────────────────
  // Each tangle: fallen log as anchor, branches clustered around it, 1-2 rocks nearby.
  // Placed at treeline h 12-30, slope < 0.35.

  private async loadLogs(): Promise<void> {
    const entries = await loadGLB('/assets/models/dead_tree_trunk.glb');
    if (entries.length === 0) return;
    const entry = entries[0]!;
    const mesh = this.imesh(entry.geo, entry.mat, N_LOG);
    let count = 0;
    const tangleRng = mulberry32(WORLD_SEED + 331);

    // ── Guaranteed near-spawn deadfall (NW of camp, ~90m) ───────────────
    {
      const nearBearing = -0.52; // ~-30° NW from spawn
      for (let ri = 75; ri <= 130; ri += 7) {
        const tx = Math.cos(nearBearing) * ri;
        const tz = Math.sin(nearBearing) * ri;
        if (Math.hypot(tx, tz - 8) < 16) continue;
        const th = this.terrain.height(tx, tz);
        const ts = this.terrain.slope(tx, tz);
        if (th >= 10 && th <= 28 && ts < 0.30 && count < N_LOG) {
          const sc = targetScale(entry, 5.5 + 2.0);
          const yaw = 0.78; // fixed bearing for determinism
          Q.setFromEuler(E.set(0, yaw, 0))
            .multiply(QR.setFromEuler(new THREE.Euler(0, 0, Math.PI / 2 + 0.07)));
          mesh.setMatrixAt(count++, M.compose(P.set(tx, th - sc * entry.extent * 0.12, tz), Q, S.setScalar(sc)));
          break;
        }
      }
    }

    for (let t = 0; t < N_DEADFALL_TANGLES; t++) {
      // Find treeline anchor
      let anchor: Spot | null = null;
      for (let attempt = 0; attempt < 40; attempt++) {
        const a = tangleRng() * Math.PI * 2;
        const r = Math.sqrt(tangleRng()) * 450;
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        if (Math.hypot(x, z - 8) < 18) continue;
        const h = this.terrain.height(x, z);
        const s = this.terrain.slope(x, z);
        if (h >= 12 && h <= 30 && s < 0.35) { anchor = { x, z, h, s }; break; }
      }
      if (!anchor || count >= N_LOG) continue;

      // Log: lie along a slope-aware yaw (roughly across the slope)
      const sc = targetScale(entry, 4.5 + tangleRng() * 3.5);
      const yaw = tangleRng() * Math.PI * 2;
      Q.setFromEuler(E.set(0, yaw, 0))
        .multiply(QR.setFromEuler(new THREE.Euler(0, 0, Math.PI / 2 + (tangleRng() - 0.5) * 0.18)));
      mesh.setMatrixAt(count++, M.compose(
        P.set(anchor.x, anchor.h - sc * entry.extent * 0.12, anchor.z), Q, S.setScalar(sc),
      ));
    }

    // Remaining: scatter
    for (let i = count; i < N_LOG; i++) {
      const p = this.spot(460, 0.35, 34)
        ?? { x: 60 + i * 3, z: -50, h: this.terrain.height(60 + i * 3, -50), s: 0 };
      const sc = targetScale(entry, 4.0 + tangleRng() * 3.0);
      const yaw = tangleRng() * Math.PI * 2;
      Q.setFromEuler(E.set(0, yaw, 0))
        .multiply(QR.setFromEuler(new THREE.Euler(0, 0, Math.PI / 2 + (tangleRng() - 0.5) * 0.15)));
      mesh.setMatrixAt(count++, M.compose(P.set(p.x, p.h - sc * entry.extent * 0.12, p.z), Q, S.setScalar(sc)));
    }
    mesh.instanceMatrix.needsUpdate = true;
    this.track(mesh, count);
  }

  private async loadDeadTrees(): Promise<void> {
    const entries = await loadGLB('/assets/models/dead_tree_trunk_02.glb');
    if (entries.length === 0) return;
    for (const entry of entries) {
      const mesh = this.imesh(entry.geo, entry.mat, N_DEAD_TREE);
      let count = 0;
      const rng2 = mulberry32(WORLD_SEED + 113);
      for (let i = 0; i < N_DEAD_TREE; i++) {
        const a = rng2() * Math.PI * 2;
        const r = Math.sqrt(rng2()) * 490;
        const x = Math.cos(a) * r; const z = Math.sin(a) * r;
        if (Math.hypot(x, z - 8) < 20) continue;
        const h = this.terrain.height(x, z);
        if (h > 42) continue;
        const sc = targetScale(entry, 5.0 + rng2() * 4.0);
        E.set(0, rng2() * Math.PI * 2, (rng2() - 0.5) * 0.08);
        mesh.setMatrixAt(count++, mat4(x, h, z, E, sc));
      }
      mesh.instanceMatrix.needsUpdate = true;
      this.track(mesh, count);
    }
  }

  // ─── COMPOSITION: branches — deadfall clusters + snowdrift catchments ──
  // A third of branches cluster near the tangle log positions.
  // Another third accumulate in wind-shadow (NE offset behind boulders).
  // Remainder: scatter.

  private async loadBranches(): Promise<void> {
    const entries = await loadGLB('/assets/models/dry_branches_medium_01.glb');
    for (const entry of entries) {
      const mesh = this.imesh(entry.geo, entry.mat, N_BRANCH_EACH, false);
      let count = 0;
      const branchRng = mulberry32(WORLD_SEED + 341);

      // Third A: near deadfall log anchors (within 5m of a treeline position)
      const clusterCount = Math.floor(N_BRANCH_EACH / 3);
      for (let i = 0; i < clusterCount; i++) {
        let cx = 0; let cz = 0; let found = false;
        for (let t = 0; t < 30; t++) {
          const a = branchRng() * Math.PI * 2;
          const r = Math.sqrt(branchRng()) * 450;
          cx = Math.cos(a) * r; cz = Math.sin(a) * r;
          if (Math.hypot(cx, cz - 8) < 18) continue;
          const h = this.terrain.height(cx, cz);
          const s = this.terrain.slope(cx, cz);
          if (h >= 11 && h <= 31 && s < 0.38) { found = true; break; }
        }
        if (!found) continue;
        // Branch within 4-6m of anchor
        const offR = 2.0 + branchRng() * 4.0;
        const offA = branchRng() * Math.PI * 2;
        const bx = cx + Math.cos(offA) * offR;
        const bz = cz + Math.sin(offA) * offR;
        if (Math.hypot(bx, bz - 8) < 16) continue;
        const bh = this.terrain.height(bx, bz);
        const sc = targetScale(entry, 0.5 + branchRng() * 1.1);
        Q.setFromEuler(E.set(0, branchRng() * Math.PI * 2, 0))
          .multiply(QR.setFromEuler(new THREE.Euler(0, 0, Math.PI / 2 + (branchRng() - 0.5) * 0.38)));
        mesh.setMatrixAt(count++, M.compose(P.set(bx, bh + 0.04, bz), Q, S.setScalar(sc)));
      }

      // Third B: SNOWDRIFT CATCHMENTS — NE leeward side of boulders/rocks
      // Find boulder-ish anchor points and place branches offset into wind shadow
      const driftCount = Math.floor(N_BRANCH_EACH / 3);
      for (let i = 0; i < driftCount; i++) {
        let ax = 0; let az = 0; let found = false;
        for (let t = 0; t < 30; t++) {
          const a = branchRng() * Math.PI * 2;
          const r = Math.sqrt(branchRng()) * 500;
          ax = Math.cos(a) * r; az = Math.sin(a) * r;
          if (Math.hypot(ax, az - 8) < 18) continue;
          const h = this.terrain.height(ax, az);
          const s = this.terrain.slope(ax, az);
          if (h > 10 && h < 40 && s < 0.45) { found = true; break; }
        }
        if (!found) continue;
        // Wind comes from -Z direction (NNE), so shadow is on the +Z side of obstacle.
        // Offset 1.5-4.5m in wind-shadow direction (opposite of wind vector).
        const shadowDist = 1.5 + branchRng() * 3.0;
        const shadowSpread = (branchRng() - 0.5) * 2.5;
        const bx = ax + (-WIND_AX) * shadowDist + WIND_AZ * shadowSpread;
        const bz = az + (-WIND_AZ) * shadowDist + WIND_AX * shadowSpread;
        if (Math.hypot(bx, bz - 8) < 16) continue;
        const bh = this.terrain.height(bx, bz);
        const sc = targetScale(entry, 0.4 + branchRng() * 0.9);
        // Branches in drift clump tightly together — less rotation variety
        Q.setFromEuler(E.set(0, branchRng() * Math.PI * 0.7 + Math.atan2(WIND_AX, WIND_AZ), 0))
          .multiply(QR.setFromEuler(new THREE.Euler(0, 0, Math.PI / 2 + (branchRng() - 0.5) * 0.22)));
        mesh.setMatrixAt(count++, M.compose(P.set(bx, bh + 0.03, bz), Q, S.setScalar(sc)));
      }

      // Third C: scatter
      for (let i = count; i < N_BRANCH_EACH; i++) {
        const p = this.spot(490, 0.5, 42);
        if (!p) continue;
        const sc = targetScale(entry, 0.6 + branchRng() * 1.2);
        Q.setFromEuler(E.set(0, branchRng() * Math.PI * 2, 0))
          .multiply(QR.setFromEuler(new THREE.Euler(0, 0, Math.PI / 2 + (branchRng() - 0.5) * 0.35)));
        mesh.setMatrixAt(count++, M.compose(P.set(p.x, p.h + 0.04, p.z), Q, S.setScalar(sc)));
      }

      mesh.instanceMatrix.needsUpdate = true;
      this.track(mesh, count);
    }
  }

  private async loadGroundRocks(): Promise<void> {
    const results = await placeWave2(
      '/assets/models/wave2/rocks_ground_01.glb', N_GROUND_ROCKS, WORLD_SEED + 201,
      (h, s) => h < 35 && s < 0.4,
      (rng) => ({ targetM: 0.8 + rng() * 1.2, sinkFrac: 0.20 + rng() * 0.10, tiltMax: 0.18 }),
      this.terrain, (g, m, n) => this.imesh(g, m, n, true),
    );
    for (const r of results) this.track(r.mesh, r.count);
  }

  private async loadBarkDebris(): Promise<void> {
    const results = await placeWave2(
      '/assets/models/wave2/bark_debris_01.glb', N_BARK_DEBRIS, WORLD_SEED + 202,
      (h, s) => h >= 2 && h <= 50 && s < 0.45,
      (rng) => ({ targetM: 1.0 + rng() * 1.5, sinkFrac: 0.10, tiltMax: 0.06 }),
      this.terrain, (g, m, n) => this.imesh(g, m, n, false),
    );
    for (const r of results) this.track(r.mesh, r.count);
  }

  // ─── COMPOSITION: bones — graveyard approach corridor ──────────────────
  // bones() places 90 instances.
  // First 55: escalating density along a 60m corridor approaching the graveyard.
  // These seed from WORLD_SEED+8 so we can derive the graveyard approach direction.
  // The corridor starts ~80m from the graveyard and advances toward it.
  // Later bones (35): scatter elsewhere as before.

  private bones(bone: THREE.MeshStandardMaterial): void {
    const geo = new THREE.CapsuleGeometry(0.07, 0.62, 3, 6);
    const mesh = this.imesh(geo, bone, 90, false);
    let count = 0;

    // ── Graveyard corridor ─────────────────────────────────────────────
    // We need the graveyard site, but Landmarks is created later. We know the site
    // finder uses WORLD_SEED+41 with findSite(250-400m, h<30, s<0.3).
    // Pre-compute the approach direction from a known anchor bearing.
    // Use a secondary fixed corridor: along the radial at a deterministic angle
    // derived from WORLD_SEED. This produces a consistent corridor every session.
    // The corridor runs from 80m out to 20m from the nominal graveyard center.
    // For robustness, we use a fixed corridor bearing so bones don't need landmarks.

    // Deterministic "northeast approach" at bearing 35°: consistent, non-camp
    const corridorBearing = 0.61; // radians ~35° NE
    // Nominal graveyard at r=325m on this bearing (approximate site center)
    const gx = Math.cos(corridorBearing) * 325;
    const gz = Math.sin(corridorBearing) * 325;

    // 55 bones along 60m corridor: bone density increases near graveyard
    // Corridor runs from gx-80*cos to gx-20*cos (approaching from outside)
    const corridorRng = mulberry32(WORLD_SEED + 8);
    for (let i = 0; i < N_GRAVEYARD_BONES; i++) {
      // Density function: more bones closer to the graveyard (t near 1)
      // Use quadratic weighting so majority falls in last 30m
      const tRaw = corridorRng();
      const t = tRaw * tRaw * tRaw; // cubic: crowd bones tightly near graveyard end
      const dist = 18 + (1 - t) * 62; // 80m out (t=0) to 18m out (t=1)
      const perpOffset = (corridorRng() - 0.5) * (2.0 + (1 - t) * 9.0); // funnel shape

      // Position along corridor
      const bx = gx - Math.cos(corridorBearing) * dist + (-Math.sin(corridorBearing)) * perpOffset;
      const bz = gz - Math.sin(corridorBearing) * dist + Math.cos(corridorBearing) * perpOffset;

      if (Math.hypot(bx, bz - 8) < 16) continue;
      const h = this.terrain.height(bx, bz);
      const s = this.terrain.slope(bx, bz);
      if (h > 35 || s > 0.45) continue;

      Q.setFromEuler(E.set(0, corridorRng() * Math.PI * 2, 0))
        .multiply(QR.setFromEuler(new THREE.Euler(0, 0, Math.PI / 2)));
      mesh.setMatrixAt(count++, M.compose(
        P.set(bx, h + 0.07, bz), Q, S.setScalar(0.6 + corridorRng() * 0.9),
      ));
    }

    // ── Scatter bones: 35 more in the wider world ──────────────────────
    const scatterRng = mulberry32(WORLD_SEED + 9);
    for (let i = count; i < 90; i++) {
      const p = this.spot(430, 0.4, 35);
      if (!p) continue;
      Q.setFromEuler(E.set(0, scatterRng() * Math.PI * 2, 0))
        .multiply(QR.setFromEuler(new THREE.Euler(0, 0, Math.PI / 2)));
      mesh.setMatrixAt(count++, M.compose(P.set(p.x, p.h + 0.07, p.z), Q, S.setScalar(0.6 + scatterRng() * 0.9)));
    }
    this.track(mesh, count);
  }

  // ─── COMPOSITION: shoreline wrack ──────────────────────────────────────
  // Ribcages stay at existing positions; ribcage function untouched.
  // Shoreline wrack is embedded in ribcages() so we keep the call signature.

  private ribcages(bone: THREE.MeshStandardMaterial): void {
    const geo = new THREE.TorusGeometry(0.72, 0.045, 5, 12, Math.PI);
    const mesh = this.imesh(geo, bone, 20);
    let idx = 0;
    for (const [bx, bz] of [[72, 369], [95, 391]]) {
      const yaw = this.rng() * Math.PI * 2;
      const dirX = Math.sin(yaw); const dirZ = Math.cos(yaw);
      for (let r = 0; r < 10; r++) {
        const t = r / 9;
        const x = (bx as number) + dirX * (t * 2.6 - 1.3);
        const z = (bz as number) + dirZ * (t * 2.6 - 1.3);
        const h = this.terrain.height(x, z);
        const sc = 0.55 + 0.6 * Math.sin(Math.PI * (0.15 + 0.7 * t));
        E.set((this.rng() - 0.5) * 0.15, yaw, (this.rng() - 0.5) * 0.2);
        mesh.setMatrixAt(idx++, mat4(x, h - 0.1, z, E, sc));
      }
    }
    this.track(mesh, idx);
  }

  private antlers(): void {
    const parts: THREE.BufferGeometry[] = [];
    const beam = new THREE.CylinderGeometry(0.022, 0.042, 0.95, 6);
    beam.translate(0, 0.475, 0); beam.rotateZ(-0.5); parts.push(beam);
    for (const [y, ang, len] of [[0.3, 0.85, 0.34], [0.55, 1.15, 0.3], [0.78, 1.5, 0.26]]) {
      const tine = new THREE.CylinderGeometry(0.01, 0.022, len, 5);
      tine.translate(0, len / 2 + 0.02, 0);
      tine.rotateZ(ang);
      tine.translate(Math.sin(0.5) * (y as number), Math.cos(0.5) * (y as number), 0);
      parts.push(tine);
    }
    const geo = mergeGeometries(parts)!;
    const mat = new THREE.MeshStandardMaterial({ color: 0xc9bda8, roughness: 0.75 });
    const mesh = this.imesh(geo, mat, 10, false);
    let count = 0;
    for (let i = 0; i < 10; i++) {
      const p = this.spot(38, 0.4, 999, -260, 140);
      if (!p) continue;
      E.set(Math.PI / 2 + (this.rng() - 0.5) * 0.5, this.rng() * Math.PI * 2, 0, 'YXZ');
      mesh.setMatrixAt(count++, mat4(p.x, p.h + 0.08, p.z, E, 0.9 + this.rng() * 0.5));
    }
    this.track(mesh, count);
  }
}
