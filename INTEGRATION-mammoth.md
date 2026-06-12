# Mammoth — integration notes

Procedural woolly mammoth (no GLB: asset scout confirmed no license-free fleshed model
exists; `public/assets/models/mammoth_skeleton_si_draco.glb` is a Smithsonian CC0
*skeleton* kept as proportion reference only — never add it to the game scene).

## Files
- `src/entities/mammoth.ts` — `Mammoth` class: hierarchy, gait, trunk spline.
- `src/entities/mammoth-geo.ts` — loft/tube/leg geometry builders, furLen baking.
- `src/entities/mammoth-fur.ts` — shell-fur textures + `FurMaterialSet`, skin/ivory mats.
- `mammoth.html` + `src/dev/mammoth-demo.ts` — isolated preview at
  `http://localhost:5199/mammoth.html` (ArrowUp/Down = speed01, C = trunk curl).

## Public API
```ts
import { Mammoth } from './entities/mammoth';

const m = new Mammoth();          // optionally new Mammoth(sharedFurMaterialSet)
scene.add(m.group);
m.update(dt, time, speed01, trunkCurl?); // every frame
Mammoth.HEIGHT; // 3.2 (shoulder, meters)
```
- **Origin / axes:** `m.group` origin is at ground level between the feet; **+Z is
  forward**. Place with `m.group.position.set(x, terrain.height(x, z), z)` and steer
  with `m.group.rotation.y = heading` (heading 0 = facing +Z).
- **speed01:** 0 idle (breathing, ear flaps, trunk sway, weight shift), ~0.35 walk
  (diagonal-pair gait at ~0.5 Hz), 1.0 charge (~1.2 Hz, bigger amplitudes, head drops,
  trunk auto-curls ~0.35). The class animates in place — the AI/controller translates
  the group. To minimize foot-slide, move at roughly `speed01 * 4.5 m/s`.
- **trunkCurl:** 0 hanging → 1 tucked to mouth (smoothed internally at ~5/s).
- `update` is pure local animation — deterministic given (time, inputs), so it is safe
  on host and peers; net code only needs to sync position/heading/speed01.

## Sharing across a herd
Pass one `FurMaterialSet` to every instance: `const fur = new FurMaterialSet(10);
new Mammoth(fur)`. All shells share **one** shader program (single cache key) and one
time uniform; textures are module-cached and deterministic (`WORLD_SEED`-derived).

## Budget (measured from geometry parameters)
- Base hull ≈ **17.9k tris** (torso 7.2k, head 3.1k, tusks 2.7k, legs 2.8k, trunk 0.9k,
  ears/eyes/tail ~1.2k). Spec range 15–40k ✓.
- Fur shells ≈ **115k tris** across 44 shell draws (torso 10 layers, head 10, upper
  legs 5 each, trunk 4). Total ≈ 63 draw calls per mammoth.
- For distant LOD / herds: construct with `new FurMaterialSet(6)` and/or raise the
  `stride` args in `mammoth.ts` (`furMesh(..., stride)`) — fur cost scales linearly.

## Tunables
| What | Where |
|---|---|
| Silhouette (hump, slope, girth) | `TORSO` / `HEAD` station tables, `mammoth.ts` |
| Tusk sweep, trunk rest/curl pose | `TUSK`, `TRUNK_REST`, `TRUNK_CURL` point lists |
| Gait freq/amplitudes | constants inside `Mammoth.update` (0.5→1.2 Hz, swing 0.30→0.52 rad) |
| Coat palette | `PALETTE` / `BASE_COAT` in `mammoth-fur.ts` (#5a3a22..#7a5230) |
| Hair length per region | `bakeFurLen` callbacks in `mammoth.ts` (skirt 0.13–0.37 m) |
| Wind strength | `FurMaterialSet.setWind(0..2)` — hook to weather system |
| Shell count / density falloff | `FurMaterialSet(shells)`, alphaTest ramp in ctor |

## Implementation notes
- Articulation is a pure `THREE.Group` hierarchy (no SkinnedMesh): body (bob/sway/
  breathe) → head (+ ears, eyes, tusks, trunk) and tail; legs hang off the **root** so
  feet stay planted while the body bobs. Lower legs pivot at the knee ball.
- Trunk and tusks are tapered custom tubes (`makeTube`/`updateTube`); the trunk's
  Catmull-Rom control points are re-lerped every frame (rest→curl + sway) and the tube is
  re-skinned on CPU (~480 verts — negligible).
- Fur = classic shell rendering: `MeshStandardMaterial` + `onBeforeCompile` injection
  (normal extrusion × per-vertex `furLen`, gravity droop, wind jitter on outer shells),
  alphaTest ramp against a strand-length CanvasTexture. Inner shells are darker
  (under-wool), outer full-bright guard hair. Shells cast no shadows; base hull does.
- Dynamic geometry (`trunk`) ships a fixed generous boundingSphere — no per-frame
  recompute, no culling pops.
- Everything is seeded from `WORLD_SEED` → identical on every peer.

## Known limits (acceptable for now)
- Feet don't IK to terrain slope; on >25° slopes toes may float/clip. If needed, sample
  `terrain.height` under each foot and pitch `group` to the average normal.
- One coat variant; for visual variety cheap wins are per-instance `skin`/fur `color`
  tint and ±5% `group.scale`.
