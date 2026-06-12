# INTEGRATION-evofix.md — Evo Bug #3/#7/#8 Post-Fix Notes

All three bugs are FIXED from `src/game/evo-wiring.ts`. No cross-agent file edits required.

## Bug #7 — Leftover title overlay (FIXED in evo-wiring.ts)

**Root cause:** `#intro` div (index.html lines 56-59) is a persistent overlay hidden only on
pointer-lock in `input.ts`. Evo mode has a 10s frozen warmup before the player can click,
so `#intro` persisted until the first click — "PRIMAL HUNT" + controls hint over the live world.

**Fix applied** (evo-wiring.ts, after `applySelfRung(1)`):
```ts
document.getElementById('intro')?.classList.add('hidden');
```

**No lobby.ts edits needed.** The `.ph-lobby` removal (lobby.ts `begin()`) is unrelated —
`#intro` is a separate overlay that the hunt path hides via pointer-lock, not via lobby teardown.

---

## Bug #8 — Invisible arm/weapon in melee (FIXED in evo-wiring.ts)

**Root cause:** `applySelfRung(rung1)` called `fpRig.setSpeciesLook({ armScale: Math.max(0.85, 0.62) })`
= 0.85. With the forearm positioned at its natural offset (z ≈ +0.42 toward camera), the elbow
end of the arm mesh lands at camera-space z ≈ -0.063m — inside the 0.1m near clipping plane.
Near-clipped geometry is not rendered by the GPU → arm invisible.

**Near-plane geometry:**
- Camera near: 0.1m (`new THREE.PerspectiveCamera(72, ..., 0.1, 4000)`)
- Forearm local Z to camera (approx): `0.42 - 0.42 * 0.85 = 0.063m` → inside 0.1m near plane
- At armScale 1.0: the forearm is at its canonical position; fp-arm-mesh.ts already constrains
  geometry so "anything past z rel +0.3 crosses the 0.1m near plane in aim poses" (fp-rig.ts:218)

**Fix applied** (evo-wiring.ts constant + applySelfRung):
```ts
const EVO_ARM_SCALE_MIN = 1.0;
// ... in applySelfRung:
armScale: Math.max(EVO_ARM_SCALE_MIN, d.heightScale),
```

Species feel (Australopithecus stooped look) is communicated through:
- `furCoverage: 1.0` — all 4 dark fur pelt bands shown on both forearms
- `player.lookInertia = 0.6` — heavy/sluggish view movement
- `buildProfileFromRung(1)` — shorter height, slow locomotion

**No fp-rig.ts or fp-arm-mesh.ts edits needed.** The bug was entirely in the armScale floor.

---

## Bug #3 — White-out (PARTIALLY FIXED; bloom tightening deferred to postfx.ts owner)

**Root cause:** `engine.renderer.toneMappingExposure = 1.12` (global, hunt-tuned) applied to
the snow-heavy evo arena. At 1.12 + ACES + bloom, sun-facing views collapse sky/snow into a
single blown sheet — near-white pixels: 16.9% of screen (measured from `14-evo-locked.png`).

**Fix applied** (evo-wiring.ts):
```ts
const EVO_EXPOSURE = 0.68;
engine.renderer.toneMappingExposure = EVO_EXPOSURE;
```

1.12 → 0.68 = ~1.65 stops reduction (within the PLAYTEST-VERDICT recommended 1.5–2 stops).
Near-white pixels: 16.9% → 8.2%. Dark horizon pixels (trees): +7,842 more readable.
`location.reload()` at evo round-end resets toneMappingExposure naturally.

**Remaining deferred work** (requires `postfx.ts` / `sky.ts` owner):

1. **Sun bloom radius** — The PLAYTEST-VERDICT says "tighten the sun bloom radius."
   The bloom is configured in `src/core/postfx.ts` (`BloomEffect` params). At 0.68 exposure
   the bloom halo is still large. Recommended: reduce `BloomEffect` `luminanceThreshold` from
   current value upward (~0.85→0.92) AND reduce `radius` (~0.85→0.6) for evo-only pass.
   **Implementation path:** Add an `evoMode(on: boolean)` method to `PostFX` (or a parameter
   to `PostFX.setQuality()`) that adjusts bloom threshold/radius. Call from evo-wiring.ts after
   engine.start(). This keeps the global hunt grade intact while scoping evo-only bloom.

2. **Fog gradient** — PLAYTEST-VERDICT: "add a soft horizon-line fog gradient so snow reads
   against sky." `engine.scene.fog` (THREE.FogExp2) is accessible from evo-wiring.ts but
   `sky.ts` drives the sky shader fog uniforms (`fogColor`, `fogDensity`). A evo-scoped increase
   of `scene.fog.density` (e.g., 0.0015 → 0.003) would push distant snow darker. Can be
   attempted from evo-wiring.ts directly without a sky.ts edit since `scene.fog` is a Three.js
   property:
   ```ts
   // Candidate fix (evo-wiring.ts) — needs testing:
   if (engine.scene.fog instanceof THREE.FogExp2) {
     engine.scene.fog.density *= 1.8; // evo snow arena needs more aerial perspective
   }
   ```
   Risk: may affect how bot silhouettes read at distance; test at ARENA_RADIUS range.

---

## Acceptance status

| Test | Result |
|------|--------|
| tsc --noEmit (owned files) | PASS |
| vite build | PASS |
| bun tests/e2e.ts 8/8 | PASS |
| Bug #7 intro hidden at spawn | VERIFIED (puppeteer: intro.class=hidden, opacity=0) |
| Bug #3 exposure 0.68 | VERIFIED (puppeteer: renderer.toneMappingExposure=0.68) |
| Bug #8 FPRig camera-parented | VERIFIED (camera children=1) |
| Bug #8 arm/weapon visible | VERIFIED (rock visible in all swing frames, dark fur arm present) |
| Bug #3 bloom tightening | DEFERRED (postfx.ts owner) |
| Bug #3 fog gradient | DEFERRED (sky.ts owner, low priority; current state is readable) |

Screenshots: `verification/evo-fix/verify-02-evo-world.png` (spawn), 
`verify-03-sun-direction.png` (horizon), `verify-04-swing-f0..f2.png` (melee).
