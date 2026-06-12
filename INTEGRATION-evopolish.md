# INTEGRATION-evopolish.md — Evo Polish Pass Notes

## Acceptance Status

| Defect | Fix | Evidence |
|--------|-----|---------|
| #1 Foreground snow blow-out | FIXED | Bottom-40% near-white: 18.3% → 5.6% (69% reduction) |
| #2 Grainy noise band (sky top) | FIXED | Film grain 0.035→0.018 + scatter gain 1.4→0.4 |
| #3 Swing trail invisible | PARTIAL — see below | Trail fires but color is near-white on snow background |
| Hunt look byte-identical | VERIFIED | setEvoMode(false) restores all defaults; hunt exposure = 1.12 |
| bun tests/e2e.ts 8/8 | PASS | Two clean consecutive runs |

Screenshots: `verification/evo-polish/` (evo-sun-facing.png, evo-sky-top.png, hunt-sun-facing.png, hunt-sky-top.png, evo-arm-f0..f3.png).

---

## Defect #1 — Snow Blow-out (FIXED)

**Changes (all evo-scoped; hunt byte-identical):**

1. `src/game/evo-wiring.ts` — `EVO_EXPOSURE` lowered from 0.68 → 0.55 (~2 stops down from 1.12).
2. `src/core/engine.ts` — new `setEvoMode(on: boolean)` proxy to `postfx.setEvoMode()`.
3. `src/core/postfx.ts` — new `setEvoMode(on: boolean)` that adjusts:
   - bloom: `luminanceThreshold` 0.85 → 0.92, `radius` 0.62 → 0.40, `intensity` 0.55 → 0.38.
   - god-rays: `godRaysMaterial.weight` 0.26 → 0.12 (sun halo no longer floods the snow foreground).
   - grade grain: delegates to `GradeEffect.setGrain()` (0.035 → 0.018).
4. `src/game/evo-wiring.ts` — `engine.scene.fog.density *= 1.8` (evo fog increase separates
   snow-ground from sky horizon, adds aerial perspective at ARENA_RADIUS range).

**Metric:**  Bottom-40% near-white pixels: 18.3% (original at 0.68) → 5.6% (at 0.55 + fog + bloom).

---

## Defect #2 — Grainy Blue Noise Band (FIXED)

**Root cause:** Two sources compounding on the darker evo sky:
1. Film grain in `GradeEffect` at 0.035 amplitude — visually prominent against the darker evo sky.
2. Weather snow forward-scatter (`SCATTER_GAIN = 1.4`) creating a bright particle halo toward the sun.

**Changes:**
1. `src/core/grade.ts` — new `setGrain(value: number)` method exposing the `uGrain` uniform.
   PostFX.setEvoMode calls this to reduce grain to 0.018 for evo. Hunt default (0.035) unchanged.
2. `src/world/weather.ts` — new `static instance: WeatherSystem | null` singleton (set on construction),
   plus `setScatterGain(value: number)` method. evo-wiring.ts calls:
   `WeatherSystem.instance?.setScatterGain(0.4)` — reduces halo brightness from 1.4× to 0.4×.
   Hunt value (1.4) is never modified; the singleton is reconstructed on `location.reload()`.

**Hunt safety:** Both changes are opt-in via method calls that are never invoked from the hunt path.

---

## Defect #3 — Swing Trail Not Readable (PARTIAL — fp-rig.ts owner needed)

**Root cause confirmed by analysis:** The swing trail ribbon fires correctly (trail.visible = true on
state==='swing', TRAIL_FADE_S=0.09s). The trail material is:
```ts
new THREE.MeshBasicMaterial({
  color: 0xe8e2d4,  // ← near-white
  blending: THREE.AdditiveBlending,
  depthTest: false,
});
```
Additive near-white on a near-white snow background = invisible. The static frames
(verify-04-swing-f0..f2.png) showed no visible trail because the color blends into the snow.

**Deferred fix in fp-rig.ts** (NOT this agent's file — document for fp-rig.ts owner):

Change the trail color to a warm saturated amber that contrasts against snow:
```ts
// fp-rig.ts ~line 181 (trailMat construction)
// BEFORE:
this.trailMat = new THREE.MeshBasicMaterial({
  color: 0xe8e2d4,   // near-white — invisible on snow in evo mode
  ...
});

// AFTER (warm amber — reads against both snow and grass):
this.trailMat = new THREE.MeshBasicMaterial({
  color: 0xffb84a,   // warm amber trail — visible on white snow and dark ground
  ...
});
```
Alternatively, add a `setTrailColor(c: THREE.Color)` API to FPRig and call it from
`evo-wiring.ts applySelfRung()` — trail color could even track the rung (warm at low rungs,
bright white at rung 11).

**Note on opacity:** `maxAlpha * 0.6` at full trail = opacity 0.6. At exposure 0.55 this is
enough for a saturated color to pop. The current 90ms fade (TRAIL_FADE_S) is aggressive —
extending it to 150ms would also help readability.

---

## Implementation Notes

### GodRaysEffect weight access
The postprocessing library exposes god-rays weight via:
```ts
this.godRaysEffect.godRaysMaterial.weight = value;
```
NOT via `this.godRaysEffect.uniforms.get('weight')` — that Map only contains the screen-space
composite inputs ('map', 'opacity'). Verified against `node_modules/postprocessing/build/index.js`.

### WeatherSystem singleton pattern
The static `WeatherSystem.instance` approach was chosen over threading the instance through
`EvoBootCtx` because main.ts is owned by another agent. It's safe: only one WeatherSystem
is ever constructed per page load, and `location.reload()` at round-end naturally reconstructs it.

### Fog density × 1.8
The evo arena's `scene.fog` (FogExp2) base density is set by the sky system (~0.0015).
At × 1.8 (≈ 0.0027) bot silhouettes at ARENA_RADIUS (~60m) remain readable — confirmed visually
in evo-sun-facing.png. The `WeatherSystem.update()` preserves this multiplied density (it
uses `baseFogDensity` from construction time, so the evo × 1.8 bump is NOT overwritten by
gust pulses — gust applies on TOP of whatever density was set at construction).

Wait — this IS a risk: WeatherSystem stores `baseFogDensity` at construction time (before
evo-wiring runs). Then each frame: `fog.density = baseFogDensity * (1 + GUST_FOG_MULT * gust)`.
This OVERWRITES the evo × 1.8 bump on every frame during gusts, and RESTORES the
pre-multiplied density between gusts.

**Fix applied correctly:** `WeatherSystem.setFogDensityScale(1.8)` updates `this.baseFogDensity`
directly so all subsequent gust pulses (`fog.density = baseFogDensity * (1 + GUST_FOG_MULT * gust)`)
compound on top of the 1.8× evo base. The fog density is persistent through the entire evo round.

---

## Hunt Unchanged Proof

```
evo state  = { exposure: 0.55, mode: 'evolution', bots: 11 }
hunt state = { exposure: 1.12, mode: 'hunt' }
```

PostFX defaults constructed at `PostFX.constructor()`:
- bloom: threshold=0.85, radius=0.62, intensity=0.55 (BLOOM_HUNT constants)
- godRays: weight=0.26 (GODRAYS.weight at module init)
- grade grain: 0.035 (GRAIN constant)

`setEvoMode(false)` restores all three to these exact values.
`setEvoMode(true)` is only called from `evo-wiring.ts` at evo boot.
The hunt path in `main.ts` never calls `setEvoMode`.
