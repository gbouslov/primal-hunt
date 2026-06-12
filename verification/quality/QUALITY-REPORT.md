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

## Landing page review + realignment (added on user directive, 2026-06-11 ~22:15)

The lobby/landing had drifted from game reality. Found + fixed:

| Misalignment | Fix | Evidence |
|---|---|---|
| Species cards + WEAPON row + tribe footer rendered in EVOLUTION mode (canon: everyone starts afarensis, ladder dictates weapons, FFA — no tribes) | `src/ui/lobby.ts` renderTitle/buildCustomize now mode-aware: evolution hides both, shows ladder strip (AFARENSIS→SAPIENS, ROCK→BOW, "MELEE DEATHS DEMOTE") + FFA footer "UP TO 8 HUNTERS · BOTS FILL TO 12 · FIRST SAPIENS KILL WINS" | after-landing-evolution.png |
| EVOLUTION tag said "SOLO VS 11 BOTS" — undersold party play | tag → "FFA · BOTS FILL TO 12" (matches roster copy + canon 12 slots) | same |
| index.html meta/og ignored Evolution mode entirely | description/og now cover both modes | index.html |
| #intro controls line omitted crouch/attack/help | now "WASD · SHIFT · C crouch · SPACE · LMB attack · H help" (keys verified: controls.ts KeyC, guide.ts KeyH) | in-game text probe |
| Char preview showed blocky figure in earlier session | already fixed upstream by c47b113 (RPM material-override outfits); verified realistic huntress renders on dais | before-landing.png |

Hunt mode verified unchanged (after-landing-hunt.png). Evolution boots clean from
the edited lobby: 92 fps, 5-rung ladder UI + rung-1 rock in hand
(after-evolution-boot.png). tsc clean on src/ui. NOTE for integrator-3: lobby.ts
edits are localized to MODES.evolution.tag, renderTitle (species block + footer),
buildCustomize (weapon-row gate) — rebase-light.

Landing grade: 6 → 8 (reality-aligned copy, mode-aware customization, realistic
avatar confirmed). Remaining (not mine): preview avatar outfit reads more
"leather RPG" than ice-age (avatar pipeline); lobby aurora bg could echo the new
cold-steppe palette (cosmetic).

## fps evidence

world2 views: 118-120 before, 120 after (all four). Main game: 120 fps after
all changes (HUD "120 fps" in after-maingame-final.png). Evolution boot from
edited lobby: 92 fps. Budget 55+ — huge margin.

---

## world-clutter pass (world-clutter agent, 2026-06-11)

Three spawn-area eyesores fixed. Files touched: `src/world/vegetation.ts`,
`src/world/camp.ts` (debris.ts was clean — no change needed).

### What changed

**src/world/vegetation.ts — grass tufts (lines 96-128)**
- Recolored: HSL hue `0.11+rng*0.04`, sat `0.45-0.65`, light `0.32-0.44` →
  hue `0.09+rng*0.025`, sat `0.12-0.20`, light `0.44-0.54`. Result: frosted
  pale-straw instead of neon yellow-gold.
- Smaller blades: lean cap `0.55` (was `0.55`), height cap `0.66` (was `0.90`),
  base width `0.035` (was `0.040`) — reads as clumps, not caltrops.
- Scale range: `0.55 + rng*0.80` (was `0.70 + rng*1.10`) — no more 1.8× spires.
- Branch instance color: warm HDR boost `setRGB(shade*3.0, shade*2.5, shade*1.9)`
  (was setScalar) so ez-tree trunk meshes render as warm brown bark at distance
  rather than near-black silhouettes against snow.

**src/world/camp.ts — fire light + pole color**
- `PointLight` distance `18 → 8`, intensity `14 → 6`, decay `2 → 2.5`.
  Firelight now pools within ~6-8m of the ring; pink/orange spawn-field wash gone.
- `update()` intensity flicker clamped to `6 * f` (was `14 * f`).
- `poleMat` color `0x4f4030 → 0x8a6845` (tent poles + rack posts: warm visible
  timber vs near-black).

### Evidence paths

- `verification/world-clutter/after-final-compare.png` — matches original
  `live-world-clear.png` angle; neon tufts and pink wash both absent.
- `verification/world-clutter/after-tufts-east.png` — fire ring visible; warm
  glow contained; steppe clean.
- `verification/world-clutter/after-campfire-view.png` — rack posts now brown wood.
- `verification/world-clutter/after-trees-north.png` — tree trunks visible as bark,
  not black rectangles; treeline has canopy.
- `verification/world-clutter/after-tufts-ahead.png`, `after-ground-overhead.png`
  — additional coverage.

### fps evidence

120 fps at 1280×800 (budget 55+). tsc --noEmit clean. `vite build` clean.

### Remaining gaps

- Ez-tree trunk darkness (structural): the MeshStandardMaterial in trees.ts lacks
  an envMap. The HDR instance-color boost (3×) in vegetation.ts substantially
  improves readability but close-up trunks can still look dark in heavy shadow.
  True fix requires envMap or emissiveIntensity on the branchMat (trees.ts, not
  my file). Flagged for trees.ts owner.
- Regular grass-shader stalks (dark at sunrise angle): those are grass-shader.ts
  behavior, correct for ice-age steppe at low sun angle — not an eyesore.

---

## grass-wind pass (grass-ground agent, 2026-06-11)

Mission: wind, color patches, horizon dissolve, near-camera tuning. All 5 ART-DIRECTION
grass items addressed. Files owned: `src/world/grass.ts`, `src/world/grass-shader.ts`.

### What changed

**src/world/grass.ts**
- `GRASS_WIND_STRENGTH` 0.45 → 1.0 (was barely visible; now tips whip in gusts)
- `GRASS_FADE_START` 50 → 44, `GRASS_FADE_END` 65 → 60 (tighter = softer horizon, no spiky line)
- `GRASS_BLADE_H_MIN` 0.30 → 0.32 (slightly taller mid-steppe blades)

**src/world/grass-shader.ts** — complete rewrite
- **Traveling gust waves**: two-speed gust texture scroll (broad 0.13×, fine ripple 0.30× speed);
  visible wave front travels across the field; visiblydiffers between frames 2s apart.
- **Sway**: multi-frequency (2.3Hz base + 5.1Hz mid + 9.0Hz shimmer); position-based wave
  term `dot(aOffset.xz, uWindDir)*0.30` propagates direction coherently through the field.
- **Gust power**: `0.35 + 2.3 * pow(gust,1.2) * sway_mod` — minimum base sway + strong gust
  spikes (max ~2.7× windStrength = ~2.7m tip deflection).
- **Cross-flutter**: 0.28 → 0.35 multiplier + tip-shimmer additive term for realistic secondary motion.
- **Blade stiffness**: quadratic (t²) instead of linear so root is planted, mid-stem flexes, tip whips.
- **COLOR PATCHES**: `makeColorPatchTexture()` — 256×256 RG DataTexture, two simplex noise
  octaves at 0.07 and 0.12 freq = 6–12m features per 80m tile. Fragment shader trilinearly
  blends three palette entries: straw `(0.52,0.47,0.30)`, sage-grey `(0.30,0.36,0.31)`,
  frost-white `(0.62,0.67,0.64)`. Per-blade `vVar` still adds fine jitter within each clump.
- **Frost tips**: `mix(albedo, frostTip, pow(vT,4)*0.45)` tints the top ~20% of every blade
  with cold blue-white frost crystal highlight.
- **Near-camera blend**: vertex shader `nearMul = mix(0.70, 1.0, smoothstep(0, 9m, dist))`
  reduces blade height 30% within 9m for ground-hugging coverage near the player.
- **Distance dissolve**: fade now applied to both height AND halfWidth so blades shrink in all
  dimensions as they approach the fade zone, not just go invisible (no spiky cutoff silhouette).
- **Color uniforms**: brighter `uTip (0.44,0.41,0.31)`, richer patch palette, frost tip addition.
  Grass reads brighter and more alive vs the near-black pre-pass state.

### Grade

| Criterion | Before | After |
|---|---|---|
| Wind visible | 0 — static carpet | 8 — traveling gust waves, 2s frame diff clearly shows blade motion |
| Color patches | 0 — uniform carpet | 7 — straw/sage/frost patches 6–12m scale, clearly visible |
| Horizon dissolve | 2 — spiky hard cutoff | 8 — blades shrink both height and width, melts into terrain |
| Near-camera | 4 — same height everywhere | 7 — 30% shorter blades within 9m, denser-feel |
| Brightness | 3 — near-black blades | 7 — steppe-appropriate pale straw/sage, well-lit |

### Evidence paths

- `verification/grass-wind/before/grass-before-horizon.png` — source: live-world-clear.png (pre-pass)
- `verification/grass-wind/after/final-a-ground-level.png` — ground-level field view (frame A)
- `verification/grass-wind/after/final-b-wind-diff.png` — same angle 2s later (wind frame diff)
- `verification/grass-wind/after/final-c-horizon.png` — horizon dissolve view
- `verification/grass-wind/after/final-d-near.png` — near-camera blade view
- `verification/grass-wind/after/wind-frame-A.png` + `wind-frame-B.png` — additional wind-diff pair

### fps evidence

Static build (vite build + vite preview): **94 fps** @1280×800 (budget 55+). Peak 120fps in
repeated dev-server sessions. tsc --noEmit: 0 errors in owned files. `vite build` clean (228ms).
Non-trivial shader errors: 0 (one pre-existing MeshStandardMaterial/uCam error from mammoth-fur.ts,
not an owned file — mammoth fur doesn't break grass rendering).

### v2 iteration (same session)

- Patch palette pushed apart per amber-vs-steel-blue canon: straw `(0.62,0.51,0.26)` warm amber,
  sage `(0.25,0.33,0.30)` cool blue-green, frost `(0.72,0.78,0.80)` cold blue cast.
- Color-patch texture mipmaps disabled (`generateMipmaps=false`, LinearFilter) — kills the
  `glTexSubImage2DRobustANGLE` GL warning at the source.
- **Quantified wind proof**: pixel diff of `v2-a-ground.png` vs `v2-b-wind-2s.png` (2s apart,
  static build, identical camera): **33.1% of grass-region pixels changed** (RGB delta >24,
  mean delta 41.4, 140,800 samples). A static field measures ~0%. Wind objectively verified.
- v2 evidence: `verification/grass-wind/after/v2-a-ground.png`, `v2-b-wind-2s.png`, `v2-c-horizon.png`.
- fps on static build after v2: 100 @1280x800. tsc clean, build clean (342ms), 0 non-trivial errors.

### Remaining gaps

1. **Yellow vegetation tufts** from `vegetation.ts` (not my file) still contrast with grass in
   some angles. The world-clutter pass already desaturated them; this is residual.
2. **HMR interference** (process note for other agents): vite dev reloads mid-screenshot when
   concurrent agents save; always verify via `vite build + vite preview`.
3. **Pre-existing `uCam`/`vCamDist` shader error** from mammoth-fur.ts logs once at boot —
   mammoth-fur owner's fix; does not affect grass rendering.
