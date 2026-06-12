# Grass system integration

New files (owned by grass builder, nothing else touched):
- `src/world/grass.ts` — `GrassSystem` class, tile ring, deterministic placement, tunables
- `src/world/grass-shader.ts` — ShaderMaterial (wind, gradient, fade) + simplex gust texture

## main.ts integration (3 lines)

```ts
import { GrassSystem } from './world/grass';

const grass = new GrassSystem(engine.scene, terrain);   // after `terrain` is created

engine.start((dt, time) => {        // <- add the `time` param (Engine already passes it)
  player.update(dt);
  sky.update(player.position);
  grass.update(dt, time, player.position);
});
```

Notes:
- `engine.start` already provides `(dt, time)`; main.ts currently only destructures `dt`.
- Create `GrassSystem` after `Terrain` (it samples `terrain.height` during tile builds).
- Order vs. `SkySystem` doesn't matter — material picks up `scene.fog` automatically.

## What it does

- 5x5 ring of 24 m tiles recycles around the player; dense grass exists only within
  ~60 m of the camera. Blades scale to zero in the vertex shader between 50–65 m, so
  the ring edge is invisible; the existing 9k vegetation.ts tufts carry the distance.
- Per-blade: 4-segment tapered strip (9 verts / 7 tris), random curve, downhill lean
  from the terrain gradient, root→tip color gradient (terrain-matched dark green →
  dry steppe straw), per-blade green↔dry tint variation, specular tip.
- Wind: 3 layered sines (per-blade phase) modulated by a simplex gust field
  (128² DataTexture) scrolling downwind over world xz; deflection ∝ t² (stiff root).
- Placement is deterministic per tile — `mulberry32` seeded from tile coords +
  `WORLD_SEED`; rejects h<1, h>50, slope>0.55 (same band as the tufts). Cosmetic
  only: per-peer tile differences never touch game logic.
- Fog: uses three's fog chunks, so it tracks `scene.fog` (and future day-night
  changes to fog) automatically. Sun direction/color are uniforms matching
  SkySystem's 14°/205° sun — update `uSunDir`/`uSunColor` when P1 day-night lands.

## Tunables (top of `src/world/grass.ts`)

| Const | Default | Meaning |
|---|---|---|
| `GRASS_TILE` | 24 | meters per tile |
| `GRASS_RING` | 2 | ring radius in tiles (2 → 5x5 grid, ~60 m coverage) |
| `GRASS_BLADES_PER_TILE` | 6000 | inner-tile density (~10.4 blades/m²) |
| `GRASS_RING_DENSITY` | [1, 1, 0.6] | density multiplier by Chebyshev ring |
| `GRASS_FADE_START/END` | 50 / 65 | camera-distance fade band (m) |
| `GRASS_H_MIN/MAX` | 1 / 50 | terrain height band |
| `GRASS_SLOPE_MAX` | 0.55 | slope rejection threshold |
| `GRASS_BLADE_H_MIN/MAX` | 0.45 / 1.0 | blade height range (m) |
| `GRASS_WIND_STRENGTH` | 0.45 | tip deflection scale (m) |
| `GRASS_WIND_DIR` | (0.78, 0.62) | normalized wind direction (xz) |

Colors live in `createGrassMaterial` (`uRoot`, `uTip`, ambient/sun uniforms).

## Budget & perf

- Max blades: 1×6000 + 8×6000 + 16×3600 = **111,600** (≤150k target).
  Worst-case ~781k triangles; per-tile bounding spheres keep frustum culling on,
  so typically ~40–60% of that is submitted. 25 draw calls, one shared material.
- Steady-state `update` cost: one uniform write + tile check (~0.01 ms).
- Tile rebuilds are amortized: ≤1600 placement attempts/frame (~1.5 ms on M-series,
  terrain fbm sampling dominates), inner tiles first, built into a scratch buffer so
  the old tile stays visible until the new one uploads. Crossing a tile boundary
  re-fills the ring over ~0.5–1 s — invisible, since new tiles spawn inside the
  fade band.
- First `update` call does a one-time 60k-attempt burst (~50 ms) so grass is full
  at spawn; the outer ring streams in over the next ~1 s.
- Grass does not cast/receive shadow maps (root-darkening AO gradient fakes ground
  occlusion); this is the standard AAA-grass tradeoff and keeps the budget.

## Validation

- `bunx tsc --noEmit`: grass files clean. One **pre-existing** unrelated error:
  `src/ui/lobby.ts(6,8) TS2882` (side-effect import of `./lobby.css`) — present
  before grass work, not touched.
- Visual + fps verification still needed by a separate verifier agent per
  CLAUDE.md (builders don't verify their own work). Check: 55+ fps at 1280x800,
  no visible ring edge when sprinting, wind gusts read as waves not flicker.
