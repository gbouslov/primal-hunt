import * as THREE from 'three';
import type { MammothHerd } from './herd';
import type { Terrain } from '../world/terrain';

type Sphere = { idx: number; cx: number; cy: number; cz: number; r: number; zone: 'head' | 'body' };

const point = new THREE.Vector3();

/** Per-frame cached sphere set so spear substeps stay O(members) with zero allocs. */
export class HerdHitTest {
  private spheres: Sphere[] = [];

  refresh(herd: MammothHerd, terrain: Terrain): void {
    this.spheres.length = 0;
    const wires = herd.state();
    for (let i = 0; i < wires.length; i++) {
      if (herd.isDead(i)) continue;
      const [, , x, z, yaw] = wires[i];
      const h = terrain.height(x, z);
      // head leads the body along +Z-forward heading
      this.spheres.push({ idx: i, cx: x, cy: h + 1.9, cz: z, r: 1.7, zone: 'body' });
      this.spheres.push({
        idx: i,
        cx: x + Math.sin(yaw) * 2.6,
        cy: h + 2.7,
        cz: z + Math.cos(yaw) * 2.6,
        r: 1.0,
        zone: 'head',
      });
    }
  }

  /** Segment test; head spheres are listed after body but checked at closer range — test head first. */
  intersect(from: THREE.Vector3, to: THREE.Vector3): { hit: boolean; point: THREE.Vector3; targetId: string; zone: 'head' | 'body' } | null {
    let best: Sphere | null = null;
    let bestT = Infinity;
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const len2 = dx * dx + dy * dy + dz * dz || 1e-9;
    for (const s of this.spheres) {
      const fx = from.x - s.cx, fy = from.y - s.cy, fz = from.z - s.cz;
      const t = THREE.MathUtils.clamp(-(fx * dx + fy * dy + fz * dz) / len2, 0, 1);
      const px = fx + t * dx, py = fy + t * dy, pz = fz + t * dz;
      const d2 = px * px + py * py + pz * pz;
      // prefer head on ties: shrink its effective t slightly so it wins overlaps
      if (d2 <= s.r * s.r && t - (s.zone === 'head' ? 1e-4 : 0) < bestT) {
        best = s;
        bestT = t;
      }
    }
    if (!best) return null;
    point.set(from.x + bestT * dx, from.y + bestT * dy, from.z + bestT * dz);
    return { hit: true, point, targetId: `mammoth-${best.idx}`, zone: best.zone };
  }
}
