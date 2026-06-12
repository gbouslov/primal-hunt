# QUALITY REPORT — cold-steppe color pass (quality-verifier, 2026-06-11)

Mission: kill the "too tan / desert" read, grade all surfaces, tune toward
Skyrim-tundra / Frostpunk. 8 experiments used (budget 16). fps never below
102 @1280x800 (budget 55+). Evidence: before-*.png / after-*.png in this dir.

## Grades (1-10, before → after)

| Surface | Before | After | Notes |
|---|---|---|---|
| world2 spawn | 3 | 8 | was Sahara; now snowy steppe, granite ridges, tents pop as warm accents |
| world2 river | 2 | 7.5 | was golden dunes; now grey-sage hills + snow. Residual: distant texture patchwork |
| world2 debris | 3 | 7 | cold sage ground, granite boulders; logs stay warm bark (correct) |
| world2 camp | 3 | 8 | arctic but organic; fire/tents read as the only warm things (intended) |
| MAIN GAME spawn | 4 | 7.5 | full stack wired (clouds/weather/water/debris/camp/IBL verified in main.ts); frosted straw grass through snow, cold ridges, 120 fps |
| morph.html | 6 | 6 | hominin lineup renders; underlit by demo-page firelight (not world files — untouched) |
| avatar.html | 7 | 7 | RPM humans land, real silhouettes; demo lighting dark (page-owned) |
| fauna.html | 5 | 5 | wolves OK, deer stick-legged; procedural-animals accepted per FACTS — not tunable from world files |
| mammoth.html | 7 | 7 | solid silhouette, fur shell, good tusks |

## Root cause of the desert look (measured, not guessed)

Sampled mean sRGB of the splat textures in-browser:
withered_grass (173,148,122), rock_face_03 (131,105,81) — both strongly WARM.
The old per-layer tints cut blue further (wrong direction). Fix = hue-corrective
tints: cut red hard, boost blue >1 on rock. Lesson: **multiplicative tints can
shift hue but cannot desaturate a saturated map** (see remaining gaps).

## Every tunable changed

**src/world/terrain-material.ts**
- per-layer macro tints (FRAG_MAP): grass `(0.64,0.83,0.94)↔(0.42,0.62,0.74)`,
  rock `(0.58,1.00,1.85)↔(0.42,0.75,1.45)`, mud `(0.72,0.90,1.26)↔(0.50,0.66,1.05)`
  (were warm straw/pale-slate/dry-brown). Snow tint unchanged.
- `MACRO_TINT` 0.45 → 0.55
- `NORMAL_SCALE` 1.35 → 1.05 (softens grazing-angle crosshatch glitter)

**src/world/terrain.ts** (splat thresholds = tunable values)
- rock slope band `smoothstep(0.35,0.75)` → `(0.28,0.65)` (groundColor + splatWeights)
- snowline `52+14n → 78+14n` ⇒ `40+12n → 62+12n` m (both places) — ridges hold snow
- lowland snow patches: band `(0.7,0.86)` → `(0.64,0.8)`, weight 0.35 → 0.5 (both)
- groundColor grass tint → `(0.27+0.05v, 0.32+0.05v, 0.27+0.05v)` (near-grey sage),
  rock tint → `(0.33,0.36,0.42)+0.04v` (blue-grey)

**src/world/sky.ts**
- turbidity 5.5 → 4.0, rayleigh 1.8 → 2.1 (crisper cold blue)
- FOG_COLOR 0xb6c4d6 → 0xb4c3d8, FOG_DENSITY 0.0005 → 0.0006

**src/world/debris.ts**
- rock material `color: 0x9cc0f0` added (hue-corrects red-brown rock_face_03 to granite)
- boulder instance grey 0xb3aea4 → 0xa8aeb6

**src/world/trees.ts**
- LEAF_TINT 0x93b285 → 0x7c8f84 (grey-green winter spruce)
- canopy snow dusting `smoothstep(0.7,1)*0.3` → `smoothstep(0.6,1)*0.45`

**src/world/grass-shader.ts**
- uRoot (0.13,0.16,0.07) → (0.16,0.17,0.12); uTip (0.37,0.33,0.17) → (0.40,0.38,0.28)
- per-blade variation `(0.72,0.9,0.58)↔(1.1,1.0,0.72)` → `(0.80,0.86,0.76)↔(1.04,1.0,0.88)`
  (frosted dead straw, no summer green against snow)

**src/world/weather.ts**
- FLAKE_SIZE 0.035 → 0.055 (was subpixel at 1280x800), FLAKE_ALPHA 0.55 → 0.62

**Untouched:** postfx.ts (god rays/N8AO/bloom values look tasteful in evidence; no
volumetric soup), clouds.ts, water.ts (ice reads correctly cold), exposure
(no engine.ts request needed — scene brightness is right).

## Remaining gaps — what needs NEW assets/structure vs tuning

1. **Tree needle saturation** (ASSET/STRUCTURE): needle albedo is a saturated
   green; multiplicative LEAF_TINT is exhausted (further tinting = mud). A truly
   frost-bitten canopy needs a desaturate term in the leaf shader or a winter
   needle texture.
2. **Distant slope texture patchwork/crosshatch** (STRUCTURE): the dual-scale
   anti-tiling mix reads as leopard-spot patches at 300m+. Needs distance-based
   normal/detail fade, not value tweaks.
3. **Yellow starburst shrub tufts** (NOT MINE — vegetation.ts owner): read warm
   yellow against snow; cool toward 0xb0a58a-ish straw.
4. **FP arms blocky** (avatar-pipeline owns) — worst visual in main game frame.
5. **morph/avatar demo lighting** (demo pages own): firelight-only is too dark to
   judge skin/fur material quality.
6. **God rays in main game**: unverified from a sun-facing angle — pointer lock
   can't be granted via MCP click, so camera couldn't be rotated toward azimuth
   205°. Values untouched; needs a human 10-second look-southwest check.

## fps evidence

world2 views: 118-120 before, 120 after (all four). Main game: 120 fps after
all changes (HUD "120 fps" in after-maingame-final.png). Budget 55+ — huge margin.
