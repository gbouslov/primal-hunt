# INTEGRATION — Lighting & Grading pass (2026-06-11)

Owner: lighting/grading agent. Files touched (all within declared ownership):
- `src/core/postfx.ts` — grade pass wired in, bloom + god-rays retuned
- `src/core/grade.ts` — **NEW** custom cinematic color-grade Effect
- `src/core/engine.ts` — exposure line only (`toneMappingExposure`)
- `src/world/sky.ts` — sun/fog/hemi retune + rim light
- `src/world/weather.ts` — snow forward-scatter

**No `main.ts` / wiring edits. No git add/commit/stash.** (Two-chat coordination:
Chat A owns main.ts; these five files don't overlap its declared work — spawn-facing
in main.ts. Verified non-colliding.)

## What changed (the mission: flat demo → paused ice-age film frame)

1. **Exposure** (`engine.ts`): `toneMappingExposure` 0.78 → **1.12**. Snow now reads
   BRIGHT/luminous; ACES_FILMIC in the post chain protects the highlights from blowing.

2. **Split-tone grade** (`grade.ts`, new): a single custom `GradeEffect` placed in the
   final EffectPass **after** the ACES tonemap (so it grades display-referred color).
   One fragment shader does all of:
   - split tone: shadows → teal-blue (`#2c4a63`), highlights → amber (`#ffd9a0`)
   - blacks lifted slightly blue (no pure black outdoors)
   - filmic S-curve contrast (smoothstep blend)
   - global saturation pop (1.1)
   - fine film grain (luma-coupled, just perceptible at 100%)
   - chromatic aberration — **extreme corners only**, suppressed on bright pixels
     (un-gated aberration fringed the blown sun magenta/green — fixed, see Gotchas)
   Cost: one extra texture-fetch pair (aberration) + ALU. ~0.3–0.5ms. Ships inside the
   existing cosmetic EffectPass, so it rides the same on/off as the rest of the chain.

3. **Depth bands** (`sky.ts` fog): fog color `#b4c3d8` → **`#8fa6c4`** (steel-blue),
   density `0.0006` → **`0.00072`**. Far mountains now flatten to a distinct blue-grey
   silhouette band instead of vanishing into the bright sky. Verified across all 4 shots:
   near grass crisp/warm → mid trees hazy → far mountains flat blue-grey.

4. **Key light** (`sky.ts`): sun elevation 14° → **12°** (longer shadows, more amber),
   sun color warmed into the `#ffd9a0` family, intensity 2.2 → ~2.55–2.7. Hemisphere
   recolored to cool steel-blue sky / warm ground, intensity 0.25 → 0.28 so shadow-side
   snow stays alive (not muddy).

5. **Rim light** (`sky.ts`): a second shadowless `DirectionalLight` from behind-left of
   the sun (azimuth +150°, +6° elevation), cool steel-blue (`#bcd2f2`), intensity 0.9.
   Drives a back/edge highlight on standard materials (animals, ridgelines, tents) so
   subjects pop off the background — the cheapest path (light-based, no material edits;
   entity materials are other owners'). Follows the player focus in `update()`.

6. **God rays** (`postfx.ts`): retuned to the brighter exposure — weight 0.25 → 0.26,
   exposure 0.45 → 0.38, decay 0.95. Sun disc color changed from saturated amber to
   **warm-white** (`1.0,0.95,0.85`×3.6) so all channels clip together → clean white core,
   no magenta fringe. Rays now read through the snowfall without washing out.

7. **Bloom** (`postfx.ts`): threshold 1.0 → 0.85 (bright snow + sun glints bloom),
   intensity 0.4 → 0.55, radius 0.7 → 0.62 — warm-biased and tight, no haze bomb.

8. **Snow forward-scatter** (`weather.ts`): flakes between the camera and the sun now
   brighten toward warm-white and lift alpha (`pow(dot(viewDir,sunDir), 6)` lobe). Cheap
   — all in the existing snow shader, two new uniforms.

## Tunables (where to push the look)
- `grade.ts`: `SHADOW_TINT/HIGHLIGHT_TINT` + `*_STRENGTH`, `CONTRAST`, `SATURATION`,
  `GRAIN`, `ABERRATION`, `LIFT_BLUE`.
- `engine.ts`: `toneMappingExposure` (master brightness).
- `sky.ts`: `SUN_ELEV_DEFAULT_DEG`, `SUN_COLOR_*`, `SUN_INTENSITY_*`, `FOG_COLOR`,
  `FOG_DENSITY`, `RIM_COLOR`, `RIM_INTENSITY`, `HEMI_*`.
- `postfx.ts`: `GODRAYS.{weight,exposure,density,decay}`, `SUN_DISC_COLOR`, bloom params.
- `weather.ts`: `SCATTER_POWER` (lobe tightness), `SCATTER_GAIN` (glow strength).

## main.ts asks (OPTIONAL — everything works today without them)
1. **Snow scatter uses the real sun direction.** `weather.ts` ctor now accepts an
   optional `sunDir?: THREE.Vector3`. It currently defaults to the hardcoded 12°/205°
   direction (correct for the fixed sun). To make a future day-night cycle drive it,
   change `new WeatherSystem(engine.scene)` → `new WeatherSystem(engine.scene, sky.sunDirection)`.
   Not required now.
2. Nothing else. No signature changes, no new wiring. The grade/rim/fog/exposure are all
   self-contained in the five owned files and active on the existing `Engine`/`SkySystem`/
   `PostFX`/`WeatherSystem` construction.

## Quality toggle
The grade rides inside the existing final EffectPass. God rays + N8AO already toggle via
`engine.setQuality('low')`. Grade itself is cheap enough to always run; if ever needed it
can get its own `setGradeEnabled` mirror of `setGodRaysEnabled` (not added — unnecessary
at current cost).

## Gotchas / lessons (for future tuners)
- **Chromatic aberration on a blown sun = magenta core + green rays.** Splitting R/B
  channels on a fully-clipped highlight fringes it hard. Fixed by (a) gating aberration to
  extreme corners only (`r2 > 0.40`) and (b) a `1.0 - smoothstep(0.7,0.95,luma)` suppressor
  so bright pixels never split. Iter1→iter4 in `verification/art-grading/` shows the fix.
- Sun disc must be near-neutral-warm (channels clip together) — a saturated amber disc
  produces colored fringing through god-rays + bloom.

## Evidence (verification/art-grading/)
- **Baseline (before):** `verification/loop/live-world-clear.png` — dim, flat, no color
  identity, no depth bands.
- **iter1–iter3:** the aberration artifact + isolation steps.
- **iter5 (FINAL, after):** the four signature shots —
  - `iter5-a-herd-vista.png` — amber/blue contrast, 3 depth bands, bright snow
  - `iter5-b-camp-fire.png` — warm-lit tent vs cool blue distance
  - `iter5-c-mountain-vista.png` — sun-side glow, blue mountain silhouette band
  - `iter5-d-into-sun.png` — golden-hour money shot, god rays, luminous snow
- Driver: `tests/grade-shots.ts` (`bun tests/grade-shots.ts <tag>`, port 5385).

## Acceptance
- tsc --noEmit clean for all five owned files. ✅
- vite build clean (234ms). ✅
- fps: **114–120** at 1280×800 (floor is 55). ✅
- All four shots hit the signature: amber/blue contrast, bright snow, 3 depth bands,
  film finish (vignette/grain/bloom), rim light on tents+trees, god rays through snow. ✅

## Gaps / not-mine
- Foreground grass reads a touch dark/muddy in the away-from-sun shot — that's
  grass/terrain-material (grass-wind owner), not lighting. Exposure already lifts it as far
  as the grade should.
- Animal rim-light pop is driven by the new rim DirectionalLight, but I could not place a
  mammoth in-frame to confirm the fresnel read on fur specifically — verify when the herd
  is staged closer (the light is active and affects all standard materials).
