# Atmosphere integration notes (atmosphere agent, 2026-06-11)

New: `src/world/clouds.ts`, `src/world/weather.ts`. Modified (owned): `src/world/sky.ts`,
`src/core/postfx.ts`. `bunx tsc --noEmit` clean. No package.json changes (clouds/weather
reuse `simplex-noise` + `GRASS_WIND_DIR`, already in the dep tree).

## Exact main.ts integration (3 imports, 1 changed line, 2 constructs, 2 update calls)

```ts
// imports (top of main.ts)
import { CloudSystem } from './world/clouds';
import { WeatherSystem } from './world/weather';

// in bootGame(), CHANGE this existing line — passing the renderer enables the
// PMREM sky environment (IBL). Omitting it keeps the old hemisphere-only look:
const sky = new SkySystem(engine.scene, engine.renderer);

// then, after the GrassSystem construct:
const clouds = new CloudSystem(engine.scene, sky.sunDirection);
const weather = new WeatherSystem(engine.scene); // reads scene.fog -> construct AFTER sky

// in the world(dt, time) closure, next to grass.update(...):
clouds.update(dt, player.position);
weather.update(dt, player.position);
```

## Exact engine.ts integration (1 line — god rays off in 'low')

God rays are self-contained in `PostFX` (default ON, zero wiring needed). To make the
quality toggle drop them, add one line inside `Engine.setQuality()` next to
`setAOEnabled`:

```ts
this.postfx.setGodRaysEnabled(q === 'high');
```

## What each piece does

1. **Sky environment (sky.ts)** — `PMREMGenerator.fromScene` bakes the Sky dome into
   `scene.environment` once at construct (Sky's shader pins depth to the far plane, so
   the bake's tiny cube-camera far is irrelevant — same trick as three's official sky
   example). Every `MeshStandardMaterial` (terrain, trees, mammoths…) now gets real
   blue-sky/warm-sun ambient instead of flat hemisphere fill. Hemisphere drops to 0.25
   as shadow fill. Also: sun light color/intensity now lerp warm→white across the 8–22°
   elevation band, and `setTimeOfDay(t01)` exists as the day-night stub (rebakes the
   env, ~1–2 ms — call on transitions only). Default look = elevation 14°, color
   ~0xfff0db / intensity 2.2 — visually identical to the tuned values.
2. **God rays (postfx.ts)** — HDR sun disc (SphereGeometry, color ×4 so the existing
   bloom catches it) glued to `camera.position + sunDir * 2800` every frame, fed to
   `GodRaysEffect` in its **own** EffectPass. API verified against the installed
   postprocessing 6.39.1 types (light source must be transparent + no depth write — it is).
3. **Clouds (clouds.ts)** — 8 billboard sprites (3 shared 256² canvas fbm alpha
   textures) at 600–900 m drifting downwind at 7 m/s, wrap box ±2400 m around the
   player (re-entry happens beyond the fog line). Per-sprite lit-side tint: warm toward
   the low sun, cool grey away (`dot(dirToCloud, sunHoriz)`). Plus a thin cirrus veil:
   one vertex-alpha disc at 2200 m with a mirrored-wrap streak texture scrolling
   downwind; rim alpha is 0 so the disc edge is invisible.
4. **Snow (weather.ts)** — 4000 GPU points recycled in a 60×30×60 m box around the
   player (positions fully shader-side; CPU integrates fall/drift offsets so gusts
   change speed without teleporting flakes). Drifts with `GRASS_WIND_DIR`, per-flake
   sway + fall variation, distance + near-camera fade, soft round point sprites.
   **Gust haze**: every 60–120 s a 10.5 s envelope (2.5 ramp / 4 hold / 4 decay) boosts
   flake alpha +80%, drift ×3.2, and fog density ×2.1 — the fog pulse IS the faint
   screen tint (no extra fullscreen pass; reads the base density from `scene.fog` at
   construct, which is why WeatherSystem must be built after SkySystem).

## Pass ordering (postfx.ts) — and why

```
RenderPass → N8AOPostPass → EffectPass(GodRays) → EffectPass(SMAA, Bloom, ACES, Vignette)
```

- God rays run **after AO** (AO darkens the scene buffer the rays composite over) and
  **before tone mapping** (they're light, like bloom — they must be graded by ACES).
- They sit in a **separate pass**, not merged into the cosmetic EffectPass, for two
  reasons: (a) toggling `pass.enabled` is free, while removing an effect from a merged
  pass forces a full shader recompile hitch; (b) it sidesteps any convolution-merge
  constraint with SMAA. Cost of the extra fullscreen draw ≈ 0.15 ms.
- The sun disc renders in the main RenderPass too (transparent, no depth write): that's
  the visible disc + the bloom source. Cloud sprites don't write depth, so they don't
  occlude rays — acceptable; terrain/trees (the silhouettes that matter) do.

## Tunables

**sky.ts (top of file)**
| Name | Value | Notes |
|---|---|---|
| `SUN_ELEV_MIN/MAX/DEFAULT_DEG` | 8 / 22 / 14 | `setTimeOfDay` range; default = tuned look |
| `SUN_COLOR_HORIZON/HIGH` | 0xffe6c7 / 0xfffdf5 | glare shift; lerp ≈ 0xfff0db at 14° |
| `SUN_INTENSITY_HORIZON/HIGH` | 2.05 / 2.4 | hits the tuned 2.2 at 14° |
| `ENV_INTENSITY` | 0.55 | IBL strength. Scene too bright/flat? lower first |
| `HEMI_WITH_ENV` / `HEMI_NO_ENV` | 0.25 / 0.7 | hemisphere is shadow-fill once IBL exists |
| `FOG_DENSITY` | 0.0005 | weather gusts scale this ×(1+1.1·gust) transiently |

**postfx.ts (god-rays block)**
| Name | Value | Notes |
|---|---|---|
| `SUN_DISTANCE` / `SUN_RADIUS` | 2800 / 52 | ~2° disc; keep distance < camera.far 4000 |
| `SUN_DISC_COLOR` | warm-white ×4 | HDR multiplier feeds bloom; 2–6 sane range |
| `GODRAYS.weight` | 0.25 | primary strength knob (with `exposure` 0.45) |
| `GODRAYS.decay` | 0.94 | lower = shorter, subtler rays |
| `GODRAYS.samples` | 48 | 32 = cheap fallback |
| `GODRAYS.resolutionScale` | 0.5 | half-res internal buffers — main perf lever |
| `SUN_ELEV_DEG/AZIMUTH_DEG` | 14 / 205 | must mirror sky.ts default (same duplication grass-shader.ts makes); `setSunDirection()` for day-night |

**clouds.ts** — `CLOUD_COUNT` 8, alt 600–900 m, width 380–680 m, `CLOUD_FIELD` ±2400 m,
`CLOUD_DRIFT` 7 m/s, `CLOUD_OPACITY` 0.55, `CLOUD_LIT/SHADE` tints, `CIRRUS_ALT` 2200,
`CIRRUS_OPACITY` 0.20, `CIRRUS_SCROLL` 0.0016 uv/s. More overcast → raise count to 10 +
opacity to 0.65. Off-switch: skip the construct.

**weather.ts** — `SNOW_COUNT` 4000, box 60×30 m, `FALL_SPEED` 1.5 m/s, `WIND_DRIFT` 1.6,
`FLAKE_SIZE` 0.035 m, `FLAKE_ALPHA` 0.55, gust wait 60–120 s, `GUST_SNOW_ALPHA` 0.8,
`GUST_DRIFT_MULT` 2.2, `GUST_FOG_MULT` 1.1. Blizzard mood = count 8000 + alpha 0.7 +
fall 2.5. Off-switch: skip the construct (fog reverts since only WeatherSystem mutates it).

## Frame-cost estimates (1280×800, dpr ≤ 2) + off-switches

| Feature | Est. cost | Off-switch |
|---|---|---|
| Sky IBL (scene.environment) | ~0.1–0.3 ms (per-pixel env sample on std materials); bake 1–2 ms one-off | construct `SkySystem(scene)` without renderer |
| God rays | ~0.5–0.8 ms (half-res march + small kawase blur + composite) | `postfx.setGodRaysEnabled(false)` / quality 'low' line above |
| Clouds + cirrus | ~0.2–0.4 ms (≈1 screen of cheap transparent overdraw worst case, 10 draws) | don't construct |
| Snow + gust | ~0.1–0.2 ms (4k tiny points, 1 draw; gust costs nothing extra) | don't construct |
| **Total** | **~0.9–1.7 ms** (budget ≤2.5 ms ✓) | |

First levers if a verifier sees fps pressure: `GODRAYS.samples` 48→32, then
`resolutionScale` 0.5→0.4, then `SNOW_COUNT` 4000→2000.

## Verifier checklist

- Sun disc visible low in the south-west (look toward azimuth 205°); rays streak when
  the sun is partially behind a tree/ridge; no disc or rays after `setQuality('low')`
  (once the engine.ts line lands).
- Clouds drift; sunward clouds warm, opposite cool; no hard sprite edges; cirrus veil
  faint overhead, no visible rim or tiling seam.
- Snow falls gently everywhere the player walks (no box edges visible); roughly once
  every 1–2 min the air visibly thickens for ~10 s (gust) then relaxes.
- Materials check: shaded sides of trees/terrain should pick up subtle blue sky bounce
  (IBL) instead of uniform grey; if everything got brighter, lower `ENV_INTENSITY`
  before touching exposure.

---
**Final:** clouds (8 sprites + cirrus veil) / god rays (own toggleable pass) / 4k-flake
snow with 60–120 s gust haze / PMREM sky IBL + horizon glare shift + `setTimeOfDay` stub.
Est. added cost ~0.9–1.7 ms of the ≤2.5 ms budget; every feature has an off-switch.
`bunx tsc --noEmit`: clean (whole project).
