import * as THREE from 'three';
import type { MeleeHit } from '../player/melee';

// PvP hit spheres for evolution mode: per-target head sphere at the eye +
// vertical body capsule. Refreshed per frame (same pattern as HerdHitTest);
// consumed by WeaponSystem projectiles (intersect) and melee strikes (melee).

export type PvPTarget = {
  id: string;
  x: number;
  eyeY: number; // wire y = eye height
  z: number;
  scale: number; // ladder hitboxScale (small species = small target)
};

export type PvPHit = { hit: boolean; point: THREE.Vector3; targetId: string; zone: 'head' | 'body' };

const HEAD_R = 0.25;
const BODY_R = 0.34;
const BODY_TOP = 0.15; // body capsule starts this far below the eye
const BODY_LEN = 1.3; // capsule axis length at scale 1

type Head = { id: string; cx: number; cy: number; cz: number; r: number };
type Body = { id: string; x: number; y0: number; y1: number; z: number; r: number };

const point = new THREE.Vector3();
const fanDir = new THREE.Vector3();
const fanTo = new THREE.Vector3();
const Y_AXIS = new THREE.Vector3(0, 1, 0);

export class PvPHitTest {
  private heads: Head[] = [];
  private bodies: Body[] = [];

  refresh(targets: readonly PvPTarget[]): void {
    this.heads.length = 0;
    this.bodies.length = 0;
    for (const t of targets) {
      const s = Math.max(0.5, t.scale);
      this.heads.push({ id: t.id, cx: t.x, cy: t.eyeY, cz: t.z, r: HEAD_R * s });
      this.bodies.push({
        id: t.id, x: t.x, z: t.z,
        y0: t.eyeY - BODY_TOP * s - BODY_LEN * s,
        y1: t.eyeY - BODY_TOP * s,
        r: BODY_R * s,
      });
    }
  }

  /** Segment test, WeaponSystem IntersectFn-compatible. Head beats body on ties. */
  intersect(from: THREE.Vector3, to: THREE.Vector3): PvPHit | null {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const len2 = dx * dx + dy * dy + dz * dz || 1e-9;
    let bestT = Infinity;
    let bestId = '';
    let bestZone: 'head' | 'body' = 'body';
    for (const h of this.heads) {
      const fx = from.x - h.cx, fy = from.y - h.cy, fz = from.z - h.cz;
      const t = THREE.MathUtils.clamp(-(fx * dx + fy * dy + fz * dz) / len2, 0, 1);
      const px = fx + t * dx, py = fy + t * dy, pz = fz + t * dz;
      if (px * px + py * py + pz * pz <= h.r * h.r && t - 1e-4 < bestT) {
        bestT = t - 1e-4; // head wins overlapping-body ties
        bestId = h.id;
        bestZone = 'head';
      }
    }
    for (const b of this.bodies) {
      // Vertical capsule: minimize horizontal distance along the segment, then
      // clamp the vertical overlap. Exact for the ≤2cm projectile substeps and
      // close enough for 2m melee rays.
      const fx = from.x - b.x, fz = from.z - b.z;
      const hl2 = dx * dx + dz * dz;
      const tStar = hl2 > 1e-9 ? THREE.MathUtils.clamp(-(fx * dx + fz * dz) / hl2, 0, 1) : 0;
      for (const t of [tStar, 0, 1]) {
        const px = fx + t * dx, pz = fz + t * dz;
        const y = from.y + t * dy;
        const v = y - THREE.MathUtils.clamp(y, b.y0, b.y1);
        if (px * px + pz * pz + v * v <= b.r * b.r && t < bestT) {
          bestT = t;
          bestId = b.id;
          bestZone = 'body';
          break;
        }
      }
    }
    if (!bestId) return null;
    const t = Math.max(0, bestT);
    point.set(from.x + t * dx, from.y + t * dy, from.z + t * dz);
    return { hit: true, point, targetId: bestId, zone: bestZone };
  }

  /** MeleeIntersectFn: 3-ray fan (−arc/2, 0, +arc/2) of range-length segments. */
  melee(origin: THREE.Vector3, dir: THREE.Vector3, range: number, arcRad: number): MeleeHit | null {
    let best: PvPHit | null = null;
    let bestD = Infinity;
    for (const a of [0, -arcRad / 2, arcRad / 2]) {
      fanDir.copy(dir).applyAxisAngle(Y_AXIS, a);
      fanTo.copy(origin).addScaledVector(fanDir, range);
      const hit = this.intersect(origin, fanTo);
      if (!hit) continue;
      const d = hit.point.distanceToSquared(origin);
      if (d < bestD) {
        bestD = d;
        best = { ...hit, point: hit.point.clone() }; // shared scratch — keep a copy
      }
    }
    return best ? { targetId: best.targetId, point: best.point } : null;
  }
}
