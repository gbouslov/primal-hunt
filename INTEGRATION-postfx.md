# Post-processing integration notes (postfx builder, 2026-06-11)

## What changed

- **New file `src/core/postfx.ts`** — `PostFX` class wrapping `EffectComposer` from
  `postprocessing` 6.39.1. Pass chain:
  1. `RenderPass(scene, camera)` — scene into an HDR HalfFloat buffer.
  2. `N8AOPostPass` (from `n8ao` 1.10.1, the postprocessing-integration export).
  3. One merged `EffectPass(camera, SMAA, Bloom, ToneMapping, Vignette)` — all four
     compile into a single fullscreen shader, so the whole cosmetic stack costs one
     fullscreen draw (bloom's mip chain renders separately in its `update()`).
- **`src/core/engine.ts`** — `renderer.render()` replaced by `postfx.render(dt)`;
  resize handler also sizes the composer. Public API unchanged
  (`constructor(container)`, `start(update)`, `fps`, `scene`, `camera`, `renderer`),
  plus new `setQuality(q: 'high' | 'low')`.
- No other files touched. No package.json changes.

## Renderer-level changes (and why)

| Setting | Before | After | Why |
|---|---|---|---|
| `antialias` | `true` | `false` | SMAA replaces MSAA; composer runs `multisampling: 0` so we never pay MSAA resolve cost. |
| `stencil` / `depth` | default `true` | `false` | postprocessing's recommended context flags — the composer owns its own depth attachment; the default framebuffer only ever receives a fullscreen quad. |
| `toneMapping` | `ACESFilmicToneMapping` | `NoToneMapping` | three only tone-maps when drawing to the canvas, and every postprocessing fullscreen material is `toneMapped: false` — so renderer-level ACES would silently never run. ACES now lives in `ToneMappingEffect(ACES_FILMIC)` operating on the HDR buffer, which is the lib's documented setup. |
| `toneMappingExposure` | `0.75` | `0.75` (kept) | three sets the `toneMappingExposure` uniform on every program that declares it; `ToneMappingEffect`'s ACES shader reads it, so the previous exposure look is preserved. Tune exposure here, not in the effect. |

## Tunables (current values)

**N8AOPostPass** (`src/core/postfx.ts`):
- `aoRadius: 2.5` — world-space metres. Right scale for boulders/trunks/terrain folds at 1.2 km scene scale; bigger values smear AO across open ground.
- `distanceFalloff: 1.0` — AO fades over ~1 m past the radius; keeps distant terrain from accumulating haze. Works with the standard (non-logarithmic) depth buffer — we don't use `logarithmicDepthBuffer`, and none is required.
- `intensity: 2.5` — strong contact shading; outdoor sun bounce justifies it. Drop toward 1.5 if shaded gullies crush to black.
- `gammaCorrection: false` — REQUIRED with postprocessing: the composer does the final linear→sRGB encode; leaving this true double-gammas the image (washed-out look).
- `halfRes: false` — first perf lever to flip if AO bottlenecks; quarter the AO fill cost for slight edge shimmer.

**BloomEffect:** `mipmapBlur: true`, `luminanceThreshold: 1.0`, `luminanceSmoothing: 0.3`, `intensity: 0.4`, `radius: 0.7`. Threshold is sampled **pre-tonemap** in HDR, so only genuinely super-white pixels (sun disk, sun glints on snow/ice) bloom — ordinary sky/snow stays clean. Raise intensity, not lower threshold, if more glow is wanted.

**SMAAEffect:** `preset: SMAAPreset.HIGH`. Cheap (~0.2 ms class) and the only convolution effect in the pass, so it can merge with the others.

**ToneMappingEffect:** `mode: ToneMappingMode.ACES_FILMIC`. Exposure via `renderer.toneMappingExposure` (0.75).

**VignetteEffect:** `offset: 0.35`, `darkness: 0.45` — gentle corner falloff; raise darkness toward 0.6 for moodier dusk scenes.

**Composer:** `frameBufferType: HalfFloatType` (HDR — required for meaningful bloom threshold + ACES), `multisampling: 0`.

## Quality toggle

`engine.setQuality('low')`:
- disables the N8AO pass (`pass.enabled = false`, composer skips it entirely), and
- halves pixel ratio (`min(dpr,2) / 2`), then re-sizes renderer + composer.

`'high'` restores both. Idempotent; no-ops if already at the requested level.

## Expected fps cost (1280×800, dpr ≤ 2)

- N8AO full-res, default 16 samples: ~1.5–3 ms/frame on discrete GPUs — the dominant cost. Levers in order: `halfRes: true`, then `setQualityMode('Performance')` on the pass.
- Merged EffectPass (SMAA+bloom+tonemap+vignette): ~0.5–1 ms total.
- Offsetting win: MSAA removed from the default framebuffer.
- Net estimate vs. the old direct render: 120 fps baseline → roughly 85–105 fps at high; low quality should land near baseline. Budget (55+ fps) has wide margin, but verify on the actual screenshot run.

## Compat notes

- `n8ao` ships no TypeScript declarations — `postfx.ts` imports it under a
  `@ts-expect-error` and immediately casts to a minimal structural `AOPass` interface.
  If n8ao ever adds types, tsc will flag the now-unnecessary directive (intended).
- `N8AOPostPass` is sized by `composer.setSize()` like any other pass; constructor takes
  initial `(scene, camera, width, height)`.
- postprocessing auto-renders the last enabled pass to screen (no `renderToScreen` flag needed).
- Verified `bunx tsc --noEmit` clean on 2026-06-11. Visual verification owed by main agent
  (screenshot at http://localhost:5199, server confirmed responding 200).

## Visual tuning results (visual-tuning agent, 2026-06-11)

**ROOT CAUSE of defects 2 + 4 (white ground, invisible mountains): the terrain
fragment shader NEVER COMPILED.** `terrain-material.ts` FRAG_COLOR did
`mix(vec3(1.0), vColor * k, t)` but three r184 declares `varying vec4 vColor`
(unconditionally — see `color_pars_fragment.glsl.js`), so GLSL had no matching
`mix` overload → VALIDATE_STATUS false → every terrain draw raised
GL_INVALID_OPERATION and drew nothing. The "near-solid white valley floor" and
"pure white haze hiding the mountains" were the Sky dome's below-horizon color
showing through where the terrain should have been. Snow splat weights, fog
density and exposure were all innocent (live probe at spawn: splat =
grass 0.99 / snow 0.01). Fix: `vColor.rgb`. Diagnosed by hiding all other
meshes + direct render (black frame), then `gl.getError()` → 1282, then the
shader-error console log. Note: chrome-devtools `list_console_messages` with a
types filter missed it; the unfiltered + preserved listing surfaced it.

**All changes made (file → change → why):**
- `src/world/terrain-material.ts` — FRAG_COLOR `vColor` → `vColor.rgb` (the
  fix); `MACRO_TINT` 0.35 → 0.45, `MACRO_NORM` 2.0 → 1.8 (withered_grass
  albedo is pale beige; stronger olive macro tint keeps the floor from
  reading washed-out under the low sun).
- `src/world/terrain.ts` (splatWeights + groundColor only) — lowland snow
  patch band `smoothstep(0.62,0.78)` → `(0.70,0.86)` and weight 0.5 → 0.35
  (occasional patches, not a blanket); high-snow slope kill
  `smoothstep(0.5,0.9)` → `(0.65,1.05)` so ridged mountain faces hold snow.
- `src/world/grass.ts` — blade height 0.45–1.0 m → 0.30–0.70 m (camera at
  1.7 m sees over it), half-width 0.016–0.038 → 0.008–0.021 (fine steppe
  blades), `GRASS_BLADES_PER_TILE` 6000 → 9000 (finer blades need density).
- `src/world/grass-shader.ts` — `uRoot` (0.2,0.25,0.12) → (0.13,0.16,0.07),
  `uTip` (0.55,0.51,0.27) → (0.37,0.33,0.17), per-blade variation range
  shifted green-brown, sun gain 2.0 → 1.35, spec term 0.12+0.25g → 0.05+0.12g
  (kills the washed pale-yellow look).
- `src/world/trees.ts` — `LEAF_TINT` 0x4a5a40 → 0x93b285 (vertex colors are
  sRGB→linear converted; old value multiplied to ~0.07 linear = black
  silhouettes); snow dusting `smoothstep(t,0.55,1)*0.6` → `(t,0.7,1)*0.3`
  (subtle, top surfaces only — also removes the floating white speck look);
  leaf `alphaTest` 0.5 → 0.35 (distant mips keep canopy density); leafCount
  +2 / leafSize +~0.15 per variant (fuller, less popsicle).
- `src/world/sky.ts` — FogExp2 density 0.00085 → 0.0005, color 0xbfccdb →
  0xb6c4d6; sun 2.6 → 2.2; hemisphere 0.55 → 0.7 (lifts shadowed foliage).
- `src/core/engine.ts` — toneMappingExposure 0.75 → 0.78.

**Before/after:** verification/p1/full-stack-spawn.png (before) vs
verification/p1/tuned-spawn.png + tuned-vista.png (after). Before: giant
washed white-yellow blades, solid white floor, black popsicle trees with
white specks, no mountains. After: fine 30–70 cm straw/green grass seen over
at eye height, textured withered-grass floor with mud pockets, recognizable
green taiga pines with subtle top-only snow, mountains visible at 400–600 m
through mild haze with long tree shadows grounding the scene.

**fps: 120 @ 1280x800 (display-capped) after all changes; tsc clean.**
Residual polish candidates (not blocking): mid-distance canopies still read
dark on the backlit side; mountain rock reads slightly red at midday angles;
grass wind gust strength untouched (0.45) — re-evaluate when day-night lands.
