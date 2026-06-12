# Animal look upgrade — integration notes

Visual-only pass over mammoth/deer/wolf. **No public API, gait timing, hitbox, or
spawn changes.** All tints are deterministic (seeded canvases + position-baked
vertex colors) — identical on every peer.

## What changed

### Shared mechanism (new)
- `bakeTint(geo, fn)` in `mammoth-geo.ts` — bakes per-vertex RGB multipliers
  (AO, markings) into a `color` attribute; all coat/skin/fur materials now set
  `vertexColors: true`. Helpers (`Deer.shadowMesh`, `Wolf.add`) default missing
  attributes to white, so adding geometry stays safe.
- `addEyeCatch(eye, eyeR)` in `quadruped.ts` — tiny tone-mapped-off white glint
  on every eyeball (all 3 species).
- `addRuff(...)` + strand-alpha texture in `quadruped.ts` — concentric alphaTest
  shells for shaggy fringes (used by wolf neck ruff).
- `makeCoat` upgraded: directional hair strokes in the texture, and the material
  is now `MeshPhysicalMaterial` with sheen 0.35 (soft pelt rim-light) — still
  returned/cached as `MeshStandardMaterial`, callers unchanged.

### Mammoth (`mammoth.ts`, `mammoth-fur.ts`)
- Layered fur color story: per-shell tint ramps under-wool `#3d2817` → mid
  `#5a3a22` → sun-bleached guard tips `#8a6238` (replaces grayscale ramp), with
  per-shell hue jitter and per-shell length jitter (`uLenJit`, same shader
  program — cache key unchanged).
- Fur alpha texture is now long slanted strokes (anisotropic strands) + fine
  under-fuzz; color texture gains directional palette streaks.
- Vertex tints: under-belly AO, darker dorsal stripe, lighter face/trunk, dark
  tail tuft, hip-crease + inner-leg AO.
- Fur length: belly/flank skirt boosted (0.13→0.37 max → now 0.41 max), shaggy
  shoulder hump and head dome (+crown 0.07→0.10).
- Eye catchlights.

### Deer (`deer.ts`)
- Winter pelage: greyer base coat `#776351`; vertex-tinted two-tone — grey-brown
  back → cream belly + cream rump patch, dark muzzle, cream throat/tail, legs
  darken to dark winter socks. Hinds tinted slightly flatter/greyer than stags.
- Antlers: new cached bone-ivory material — brown grain wash at roots (v=0),
  pale tips, vertical bone-grain streaks. Beam tube vScale 3→1 so the root→tip
  gradient doesn't band; dark ear rims; eye catchlights.

### Wolf (`wolf.ts`)
- Agouti vertex tints: dark saddle over the back, grey flanks, cream underside/
  jaw, dark ear + tail tips, pale lower legs.
- 3-shell strand-alpha neck ruff (body-attached, static, casts no shadow).
- Black nose sphere; amber eyes now `emissive 0x8a5e12 @ 0.35` (dusk glow) +
  catchlights; idle breathing chest scale added (matches deer/mammoth pattern).

## Tri deltas (vs INTEGRATION-fauna.md / INTEGRATION-mammoth.md baselines)
| Species | Before | Added | After | Budget ×1.5 |
|---|---|---|---|---|
| Mammoth (base hull) | 17.9k | +72 (2 catchlights) | ~18.0k | 26.9k ✓ |
| Stag / hind | 6,054 / 4,976 | +72 | 6,126 / 5,048 | 9,081 ✓ |
| Wolf | 2,870 | +908 (ruff 756, nose 80, catch 72) | ~3,778 | 4,305 ✓ |

Draw calls: +3 per wolf (ruff shells, 3 cached materials shared pack-wide),
+2 tiny catchlight draws per animal (1 shared geo + 1 shared material total).

## Verification status
`tsc --noEmit`: **0 errors in the 6 owned entity files** (pre-existing errors
remain in `ui/hud.ts`, `game/wiring.ts`, `main.ts` — not touched). Browser was
owned by the parallel quality-verifier — **not visually verified yet.**

### What the verifier should check
1. `http://localhost:5199/mammoth.html` — fur reads as layered strands (not
   noise dots); darker spine stripe, lighter face/trunk, long belly skirt,
   shaggy hump/crown; eyes have a white glint. No shader errors in console
   (check **without** type filters — see FACTS.md vColor note).
2. `http://localhost:5199/fauna.html` — deer: cream belly/rump vs grey-brown
   back, dark legs/muzzle, grained antlers with brown bases; doe visibly
   greyer than stag. Wolf: dark saddle, cream underside, shaggy neck ruff
   silhouette, black nose, amber eyes. All animals: eye glints, idle breathing.
3. Vertex colors: if any mesh renders **black**, a geometry is missing its
   `color` attribute (coat/skin/fur materials all expect one).
4. Perf: 55+ fps on both demo pages (ruff adds 12 draws total for 4 wolves).
