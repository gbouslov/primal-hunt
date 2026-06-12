import * as THREE from 'three';
import type { MammothHerd } from './herd';
import type { Fauna } from './fauna';
import type { Terrain } from '../world/terrain';
import type { AnimalKind } from '../net/protocol';

type Sphere = {
  kind: AnimalKind; idx: number;
  cx: number; cy: number; cz: number; r: number; zone: 'head' | 'body';
};

const point = new THREE.Vector3();

/**
 * Per-frame cached sphere set so projectile substeps stay O(animals) with zero
 * allocs. Combined hit-test: mammoth herd + fauna (deer/wolf). targetId scheme:
 * `mammoth-N` (member index) / `deer-G` / `wolf-G` (fauna GLOBAL id, 0-8/100-103).
 */
export class HerdHitTest {
  private spheres: Sphere[] = [];

  refresh(herd: MammothHerd, terrain: Terrain, fauna?: Fauna): void {
    this.spheres.length = 0;
    const wires = herd.state();
    for (let i = 0; i < wires.length; i++) {
      if (herd.isDead(i)) continue;
      const [, , x, z, yaw] = wires[i];
      const h = terrain.height(x, z);
      // head leads the body along +Z-forward heading
      this.spheres.push({ kind: 'mammoth', idx: i, cx: x, cy: h + 1.9, cz: z, r: 1.7, zone: 'body' });
      this.spheres.push({
        kind: 'mammoth',
        idx: i,
        cx: x + Math.sin(yaw) * 2.6,
        cy: h + 2.7,
        cz: z + Math.cos(yaw) * 2.6,
        r: 1.0,
        zone: 'head',
      });
    }
    if (!fauna) return;
    for (const s of fauna.getSpheres()) { // already skips DEAD animals
      this.spheres.push({
        kind: s.kind === 1 ? 'deer' : 'wolf', idx: s.id,
        cx: s.cx, cy: s.cy, cz: s.cz, r: s.r, zone: s.zone,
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
    return { hit: true, point, targetId: `${best.kind}-${best.idx}`, zone: best.zone };
  }
}
