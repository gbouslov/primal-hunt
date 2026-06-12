import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, WORLD_SEED } from '../core/rng';
import type { Terrain } from './terrain';
import { loadGLB, targetScale, type MeshEntry } from './debris-models';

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

interface Spot { x: number; z: number; h: number; s: number; }

// Instance counts — tuned so total instanced tris ≤ 4 M
const N_BOULDER     = 55;   // boulder_01 (10.4 k tris)
const N_NAMA        = 190;  // namaqualand_boulder_03 (5 k tris)
const N_STONE       = 160;  // stone_01 (5.8 k tris)
const N_MOSS_EACH   = 130;  // rock_moss_set_01 per variant × 6 = 780
const N_LOG         = 80;   // dead_tree_trunk fallen (4 k tris)
const N_DEAD_TREE   = 50;   // dead_tree_trunk_02 standing (4.4 k tris)
const N_BRANCH_EACH = 90;   // dry_branches_medium_01 per variant × 3 = 270

// ---------------------------------------------------------------------------
// Debris
// ---------------------------------------------------------------------------
/**
 * Scattered realism props — photoscanned boulders/stones, fallen logs, standing dead trees,
 * branch litter, bones + ribcages near wolf den {80,380}, antlers near deer grounds {-260,140}.
 * ~1 700 instances, deterministic (mulberry32(WORLD_SEED+7)). GLBs load async; the world
 * never crashes if loading is slow. Constructor signature `new Debris(scene, terrain)` is frozen.
 */
export class Debris {
  group = new THREE.Group();
  private rng = mulberry32(WORLD_SEED + 7);

  constructor(scene: THREE.Scene, private terrain: Terrain) {
    // Procedural props (bones/ribcages/antlers) — synchronous, always present
    const bone = new THREE.MeshStandardMaterial({ color: 0xd6cfbe, roughness: 0.8 });
    this.bones(bone);
    this.ribcages(bone);
    this.antlers();

    // Photoscanned props — async, meshes join group when loaded
    void this.loadRocks();
    void this.loadLogs();
    void this.loadDeadTrees();
    void this.loadBranches();

    scene.add(this.group);
  }

  // -------------------------------------------------------------------------
  // Shared helpers
  // -------------------------------------------------------------------------

  /** Rejection-sample a placement; returns null after 24 misses. */
  private spot(rMax: number, sMax: number, hMax = 999, cx = 0, cz = 0): Spot | null {
    for (let i = 0; i < 24; i++) {
      const a = this.rng() * Math.PI * 2;
      const r = Math.sqrt(this.rng()) * rMax;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (Math.hypot(x, z - 8) < 16) continue; // keep camp clearing open
      const h = this.terrain.height(x, z);
      const s = this.terrain.slope(x, z);
      if (h > hMax || s > sMax) continue;
      return { x, z, h, s };
    }
    return null;
  }

  private imesh(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    n: number,
    shadow = true,
  ): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.castShadow = shadow;
    m.receiveShadow = true;
    this.group.add(m);
    return m;
  }

  // -------------------------------------------------------------------------
  // Photoscan loaders
  // -------------------------------------------------------------------------

  private async loadRocks(): Promise<void> {
    const [boulders, nama, stone, moss] = await Promise.all([
      loadGLB('/assets/models/boulder_01.glb'),
      loadGLB('/assets/models/namaqualand_boulder_03.glb'),
      loadGLB('/assets/models/stone_01.glb'),
      loadGLB('/assets/models/rock_moss_set_01.glb'),
    ]);

    // boulder_01 — large hero rocks, scattered across slopes and valley
    this.placeRockMesh(boulders, N_BOULDER, 0.5, 2.5, 0.55, 999);

    // namaqualand_boulder_03 — mid-size boulders
    this.placeRockMesh(nama, N_NAMA, 0.4, 2.0, 0.55, 999);

    // stone_01 — smaller stones, prefer low ground
    this.placeRockMesh(stone, N_STONE, 0.3, 1.4, 0.45, 38);

    // rock_moss_set_01 — split 6 meshes into individual InstancedMeshes
    for (const entry of moss) {
      this.placeRockMesh([entry], N_MOSS_EACH, 0.25, 1.0, 0.5, 40);
    }
  }

  /**
   * Instantiate one InstancedMesh per MeshEntry (up to `n` instances total
   * spread across the array). Buries each ~35% into ground.
   */
  private placeRockMesh(
    entries: MeshEntry[],
    n: number,
    scMin: number,
    scMax: number,
    slopeMax: number,
    hMax: number,
  ): void {
    if (entries.length === 0) return;
    // Round-robin across mesh variants
    const meshes = entries.map((e) =>
      this.imesh(e.geo, e.mat, Math.ceil(n / entries.length)),
    );
    const counts = new Array(meshes.length).fill(0) as number[];
    const gray = new THREE.Color(0xa8aeb6);
    const moss = new THREE.Color(0x67753f);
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
      // bury ~38% of vertical extent
      const bury = baseScale * entry.extent * 0.38;
      mesh.setMatrixAt(idx, mat4(p.x, p.h - bury, p.z, E, baseScale));

      // colour tint: mossy in low damp ground, cool grey on exposed rock
      if (mesh instanceof THREE.InstancedMesh && 'setColorAt' in mesh) {
        const mossy = p.h < 22 && p.s < 0.3 ? this.rng() * 0.5 : this.rng() * 0.12;
        mesh.setColorAt(idx, c.copy(gray).lerp(moss, mossy));
      }
    }

    for (const m of meshes) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.count = counts[meshes.indexOf(m)];
    }
  }

  private async loadLogs(): Promise<void> {
    const entries = await loadGLB('/assets/models/dead_tree_trunk.glb');
    if (entries.length === 0) return;
    const entry = entries[0];
    const mesh = this.imesh(entry.geo, entry.mat, N_LOG);
    let count = 0;
    for (let i = 0; i < N_LOG; i++) {
      const p = this.spot(460, 0.35, 34)
        ?? { x: 60 + i * 3, z: -50, h: this.terrain.height(60 + i * 3, -50), s: 0 };
      const sc = targetScale(entry, 4.0 + this.rng() * 3.0); // 4–7 m
      const yaw = this.rng() * Math.PI * 2;
      // lie flat: rotate to world-X axis, then apply yaw
      Q.setFromEuler(E.set(0, yaw, 0))
        .multiply(QR.setFromEuler(new THREE.Euler(0, 0, Math.PI / 2 + (this.rng() - 0.5) * 0.15)));
      const sinkY = sc * entry.extent * 0.12; // partially resting on ground
      mesh.setMatrixAt(count++, M.compose(P.set(p.x, p.h - sinkY, p.z), Q, S.setScalar(sc)));
    }
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
  }

  private async loadDeadTrees(): Promise<void> {
    const entries = await loadGLB('/assets/models/dead_tree_trunk_02.glb');
    if (entries.length === 0) return;
    // May have multiple meshes (trunk + branches) — add all, instance together
    for (const entry of entries) {
      const mesh = this.imesh(entry.geo, entry.mat, N_DEAD_TREE);
      let count = 0;
      // Re-seed for dead trees so their placement is reproducible independently
      const rng2 = mulberry32(WORLD_SEED + 113);
      for (let i = 0; i < N_DEAD_TREE; i++) {
        // Sparse over valley + slopes; valley floor gives skyline silhouette
        const a = rng2() * Math.PI * 2;
        const r = Math.sqrt(rng2()) * 490;
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        if (Math.hypot(x, z - 8) < 20) continue;
        const h = this.terrain.height(x, z);
        if (h > 42) continue;
        const sc = targetScale(entry, 5.0 + rng2() * 4.0); // 5–9 m
        E.set(0, rng2() * Math.PI * 2, (rng2() - 0.5) * 0.08); // slight lean
        mesh.setMatrixAt(count++, mat4(x, h, z, E, sc));
      }
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  private async loadBranches(): Promise<void> {
    const entries = await loadGLB('/assets/models/dry_branches_medium_01.glb');
    for (const entry of entries) {
      const mesh = this.imesh(entry.geo, entry.mat, N_BRANCH_EACH, false);
      let count = 0;
      for (let i = 0; i < N_BRANCH_EACH; i++) {
        const p = this.spot(490, 0.5, 42);
        if (!p) continue;
        const sc = targetScale(entry, 0.6 + this.rng() * 1.2);
        Q.setFromEuler(E.set(0, this.rng() * Math.PI * 2, 0))
          .multiply(QR.setFromEuler(new THREE.Euler(0, 0, Math.PI / 2 + (this.rng() - 0.5) * 0.35)));
        mesh.setMatrixAt(count++, M.compose(P.set(p.x, p.h + 0.04, p.z), Q, S.setScalar(sc)));
      }
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  // -------------------------------------------------------------------------
  // Procedural props — kept because no photoscan equivalent exists
  // -------------------------------------------------------------------------

  private bones(bone: THREE.MeshStandardMaterial): void {
    const geo = new THREE.CapsuleGeometry(0.07, 0.62, 3, 6);
    const mesh = this.imesh(geo, bone, 90, false);
    for (let i = 0; i < 90; i++) {
      // 55 near the wolf-den kill zone, rest scattered
      const p = i < 55 ? this.spot(42, 0.5, 999, 80, 380) : this.spot(430, 0.4, 35);
      if (!p) continue;
      Q.setFromEuler(E.set(0, this.rng() * Math.PI * 2, 0))
        .multiply(QR.setFromEuler(new THREE.Euler(0, 0, Math.PI / 2)));
      const sc = 0.6 + this.rng() * 0.9;
      mesh.setMatrixAt(i, M.compose(P.set(p.x, p.h + 0.07, p.z), Q, S.setScalar(sc)));
    }
  }

  /** Two weathered ribcages near the wolf den — half-arcs along a buried spine. */
  private ribcages(bone: THREE.MeshStandardMaterial): void {
    const geo = new THREE.TorusGeometry(0.72, 0.045, 5, 12, Math.PI);
    const mesh = this.imesh(geo, bone, 20);
    let i = 0;
    for (const [bx, bz] of [[72, 369], [95, 391]]) {
      const yaw = this.rng() * Math.PI * 2;
      const dirX = Math.sin(yaw);
      const dirZ = Math.cos(yaw);
      for (let r = 0; r < 10; r++) {
        const t = r / 9;
        const x = (bx as number) + dirX * (t * 2.6 - 1.3);
        const z = (bz as number) + dirZ * (t * 2.6 - 1.3);
        const h = this.terrain.height(x, z);
        const sc = 0.55 + 0.6 * Math.sin(Math.PI * (0.15 + 0.7 * t));
        E.set((this.rng() - 0.5) * 0.15, yaw, (this.rng() - 0.5) * 0.2);
        mesh.setMatrixAt(i++, mat4(x, h - 0.1, z, E, sc));
      }
    }
  }

  /** Shed antlers near the deer grounds {-260,140}: beam + three tines, merged. */
  private antlers(): void {
    const parts: THREE.BufferGeometry[] = [];
    const beam = new THREE.CylinderGeometry(0.022, 0.042, 0.95, 6);
    beam.translate(0, 0.475, 0);
    beam.rotateZ(-0.5);
    parts.push(beam);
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
    for (let i = 0; i < 10; i++) {
      const p = this.spot(38, 0.4, 999, -260, 140);
      if (!p) continue;
      E.set(Math.PI / 2 + (this.rng() - 0.5) * 0.5, this.rng() * Math.PI * 2, 0, 'YXZ');
      mesh.setMatrixAt(i, mat4(p.x, p.h + 0.08, p.z, E, 0.9 + this.rng() * 0.5));
    }
  }
}
