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
