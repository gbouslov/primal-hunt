# CRITIC ROUND 2 — 2026-06-12 ~09:05

**Shots captured:** verification/loop2/fidelity/critic/round-2/ (10 frames, :5397)
**Build:** clean vite build from current src/ (trees.ts 08:57, water.ts 08:58, terrain-material.ts 09:01, debris.ts 09:01)
**Builder lane screenshots:** forest/round-2-* (5 shots, FIRST real in-game forest shots!), ice/round-5-* (5 shots)

---

## REGRESSION ALERTS

**NONE.** World boots clean. No black terrain. All meshes present.

POSITIVE CHANGE NOTED: Round 2 forest shots now show in-game captures (fixed from Round 1
where all forest shots were lobby). Good.

---

## Delta vs Round 1 — What Moved

### SUN DISC is now visible (MAJOR win)
`forest/round-2-bark-closeup.png` and `round-2-tree-close.png` both show a bright sun bloom
in the upper-left sky. This is the first time the HDR sun disc from postfx.ts is captured
in any screenshot. This unlocks the entire amber/steel-blue contrast signature.
**Forest lane positioned their camera toward the sun and got the money shot. This is the
approach every lane should take.**

### ICE CRACKS visible (MAJOR win)
`ice/round-5-steep-surface.png` and `ice/round-5-mid-to-centre.png` clearly show hairline
crack patterns across the lake surface with a subtle blue-tinted glow. This is a real fidelity
jump from Round 1's flat-white ice. The ice lane delivered on the highest-ask item.

### CAMP TENT visible (moderate win)
`forest/round-2-forest-interior.png` shows a hide tent structure clearly. The conical/A-frame
silhouette is distinctive and atmospheric. The dressing is there — it just needs to be part
of every spawn-area shot, not only visible from specific angles.

### TREES: sun-facing crown highlights emerging
In `round-2-bark-closeup.png` the trees at the horizon have a warm glow from the sun-side.
This is the ART-DIRECTION rim/key interaction finally showing. The crowns aren't uniformly
dark blobs anymore — there's directional lighting difference between sun-side and shadow-side.

---

## Per-Shot Grades (Round 2)

### Shot 01 — Spawn Vista: **6/10** (+1 vs R1)
Improvement: ground appears slightly more varied (faint straw patches visible). Trees at
mid-distance have a hint of differentiation.
Still missing: no sun disc visible from this angle. No god rays. No warm flood on near grass.
The amber contrast lives only when facing the sun — the whole world needs to read warmer, not
just the sun-facing hemisphere.

### Shot 02 — Treeline Close: **6/10** (unchanged vs R1)
Trees are well-shaped, cold-palette. The tree cluster at mid-left reads as a dense group with
some darker/lighter crown variation. One tree has visible warm highlights on its sun-facing
side (subtle but present).
Still missing: individual tree-to-tree colour variation. All crowns are nearly the same
dark-blue-green. The SNOW_TINT on upper canopy (0xdce8f0) is still not reading.

### Shot 03 — Lake Shore: **7/10** (unchanged vs R1, but lane shots are better)
My lake-shore shot (from camera position -55, -45) is solid — trees visible at distance,
mountain behind, ice surface now shows in builder's round-5 shots.
Builder's `round-5-mid-to-centre` is the best ice shot in the entire round: cracks visible,
blue tint working, shore transition, trees at horizon.
**CALL-OUT: My camp shot (08) shows the lake proximity better — ice visible in background.
This is now the second-best vista in the build.**

### Shot 04 — Sun-Facing Field: **5/10** (+1 vs R1)
Still grey overall but there's a hint of warm glow from left side. The sun is off-frame but
its bloom is starting to affect the upper-left corner. The terrain directly facing the sun
should be bright amber straw — it's still grey-white.
Root cause: the terrain material's warm-tone stack (withered_grass layer) may be too
desaturated. The MACRO_TINT increase is not yet visible at this scale.

### Shot 05 — Anti-Sun: **6/10** (+1 vs R1)
Long shadows still absent but the sky has more atmospheric depth. Two dark figures (deer/animals)
at mid-distance. The contrast between near grass (darker, detailed) and far mountains (lighter
grey silhouette) is more pronounced in this build. Good depth read.
The anti-sun direction should show BLUE shadows on snow — shadow planes have a cool blue tint
from the HEMI_SKY (#acc4e6). This is faintly visible in the darker shadow areas.

### Shot 06 — Down at Feet: **5/10** (unchanged vs R1)
Ground close-up is similar. The straw/frost patches not yet distinct at pixel level. Grass
blades are present. No frost tips visible.
New in Round 2: the `round-2-canopy-up` builder shot shows the ground/sky composition from
a down-up angle — the ground texture (straw/dirt patches) is actually VERY detailed and
varied from this overhead angle. The straw-tone patches cover large areas. This shows the
terrain-material work IS there — the camera angle and lighting just doesn't flatter it at
eye level. Recommendation: raise MACRO_TINT another notch so patches read at horizon-facing
eye level too.

### Shot 07 — Herd Path: **7/10** (+1 vs R1)
This is the best improvement in Round 2. Multiple dark tree-cluster masses at mid-distance,
a faint light on the steppe ground patches, deer/animals visible. The herd path depression
in the terrain reads as a slightly darker, worn track. Three depth bands: near grass /
mid trees / far mountains — all clearly distinct.
The round-5-diagonal-view ice shot (showing the lake from a diagonal) also achieves a
similar depth read with the lake, trees, and mountains in three distinct bands.

### Shot 08 — Camp: **6/10** (+1 vs R1)
The `round-2-forest-interior.png` (builder shot from camp direction) shows the hide tent
clearly. My standard camp shot from position (12,12) still doesn't show the tent very well —
the angle is wrong for the tent position. But the tent EXISTS and is a strong visual anchor.
The WARM LIGHT POOL from the fire is still not reading in shots. Either the camp fire
PointLight is there but dim, or the ambient IBL is washing it out.

### Shot 09 — Skyline Pan: **6/10** (unchanged)
Mountains still at correct depth, fog dissolves peaks at far distance. Clouds are barely
visible in the upper third — there are faint cloud shapes at 11 o'clock in the sky. Very
subtle. The cloud system (8 fbm sprites) needs to be more opaque or the sky needs to be
darker above the cloud layer for clouds to read.

### Shot 10 — Aurora: **5/10** (unchanged vs R1)
Aurora still not firing via the tour script's `__ph.engine.sky.enableAurora(true)` call.
The API path is wrong — in main.ts the SkySystem is not exposed via `__ph.engine.sky`.
The `__ph` object (per PROGRESS.md) exposes `{engine, terrain, player, evo, bots}` — and
`engine` is the Engine class. The sky is a local variable in the bootGame closure.
**BLOCKER FOR AIR LANE: aurora cannot be QA'd without exposing it via __ph. Add
`(window as any).__ph.sky = sky;` in main.ts after line 66 (the SkySystem constructor).**

---

## Per-Lane Verdicts

### FOREST lane: **7/10** (+1 vs R1)
Real in-game shots finally! The sun bloom shots are the best demonstration of what this
world can look like. `round-2-bark-closeup.png` is CLOSE to screenshot-bait quality —
the sun glare + trees silhouetted + warm steppe ground = nearly there.

**CALL OUT:** The forest builder is clearly searching for the "money" sun-facing angle
and finding it. But the standard game camera starts at spawn facing away from the sun.
The forest lane's improvement has been to FIND better angles — that's art direction, not
asset improvement. The assets still look the same from a neutral spawn angle.
**The real ask: make the sun-facing direction the DEFAULT spawn look direction. Rotate
the player's initial yaw so they face sun-azimuth 205° (south-southwest) on spawn.**

**Actionable asks for Round 3:**
1. Raise per-tree colour variance: each tree instance should have ±15% hue/value noise so
   adjacent trees differ. Currently all trees in the same stand look nearly identical.
2. Snow-tipped top-canopy: the SNOW_TINT (0xdce8f0) must be applied to the upper 30% of
   each tree's instance. Check vegetation.ts instance-color assignment.
3. Ensure trunk base is visible and warm-tinted. The bark at ground level should be clearly
   brown, not grey.

---

### ICE lane: **8/10** (+1 vs R1)
Delivering. The crack pattern on the ice is now clearly visible (round-5-steep-surface,
round-5-mid-to-centre). The blue-tinted surface with cracks + dead tree spikes is the most
distinctive biome in the build. This is approaching "screenshot-bait" for that specific
location.

**ICE lane is the current visual LEADER. It is the closest to the Steam capsule quality
bar. The money shot from this location with a mammoth in frame would be extraordinary.**

**Actionable asks for Round 3:**
1. Add sky REFLECTION to ice: even 10% envMap reflectivity showing the blue sky would
   dramatically elevate the ice from "white floor" to "frozen mirror." This is a one-line
   add to the ice material: `material.envMapIntensity = 0.15`.
2. Dead trees: vary the dead-tree tilt angles more. All spikes currently lean at similar
   angles. A few flat-horizontal fallen trees on the ice edge + one dramatically leaning
   spike would improve composition.
3. MAMMOTH ON ICE: the herd-driving mechanic (ice-trap.ts) means mammoths can end up on
   this lake. Position a mammoth on the ice for the next round's capture shot — this is
   the "money shot" of the entire game.

---

### GROUND lane: **5/10** (unchanged vs R1)
The ground improvements in terrain-material.ts (updated 09:01) are not yet visible in the
standard tour shots. The straw/sage patches are present but underlit. The path-dark
compaction effect exists but is too subtle.

**CALL OUT — MARGINAL IMPROVEMENT PATTERN:** The ground lane has been updating
terrain-material.ts constants continuously but the visual output hasn't changed materially
between Round 1 and Round 2. This is exactly the user's complaint: "stop making marginal
improvements." 

**The ground's real problem is global illumination level, not material constants.** The
terrain reads grey-white because: (a) snow-dominant texture at this elevation/splat blend,
(b) the warm sun tint on terrain is being washed by the high hemi intensity. A different
APPROACH is needed:

**Radical ask for Round 3:** Instead of tuning splat constants, add a WARMTH PASS to the
terrain. In the FRAG_COLOR section of the terrain shader, multiply the final albedo by
`mix(vec3(1.0), vec3(1.10, 1.02, 0.90), sunFacing)` where sunFacing is a per-pixel
sun-dot-normal term. This physically incorrect but visually powerful trick gives warm amber
to all sun-facing terrain faces, matching how real golden-hour light warms snow. One shader
tweak, maximum impact.

---

### AIR lane: **6/10** (unchanged vs R1, but mist.ts has 3-band mist system)
The new mist.ts (357 lines with NEAR/MID/FAR band system + light shafts) has NOT been
captured in any screenshot yet. The tour script visits terrain coordinates that may not
overlap with the mist hollow detection. The air lane is building but not proving.

**Actionable asks for Round 3:**
1. **Expose sky to __ph window object** in main.ts: `(window as any).__ph.sky = sky;`
   This allows aurora force-enable during QA. Without this, aurora will never appear in
   reviews.
2. CONFIRM mist is spawning: add `console.log('MistSystem: N planes spawned')` to mist.ts
   constructor so we can verify in browser console that the system is active.
3. God rays: add a console.log for the GodRays pass active state. In headless Chrome the
   sun disc may be off-screen at spawn direction — verify god rays are rendering by checking
   if the GodRaysEffect is rendering at all (it has an `enabled` property).

---

### SET-DRESSING lane: **6/10** (+1 vs R1)
The tent is visible in `round-2-forest-interior.png` — a real improvement. The camp
structure is present and readable.

The debris.ts updates (09:01, wave2 GLBs with rock gardens and deadfall tangles) haven't
been captured in any screenshot yet. The wave2 GLBs load with a 35-second defer —
`GLB_DEFER_MS = 35_000` — which means in a fresh boot within the first 35 seconds,
no wave2 rocks are visible. The critic tour captures shots within ~10 seconds of boot.

**CALL OUT: The wave2 GLB debris will NEVER appear in any screenshot taken in the first 35
seconds after boot.** This is a QA black hole. Either:
(a) reduce GLB_DEFER_MS to 5000 for QA builds, or
(b) the builder needs a `?preloadDebris=1` flag in the tour script that bypasses the defer.
This is not a "the builder didn't work" issue — it's a structural QA gap. Flag for the
set-dressing builder.

**Actionable asks for Round 3:**
1. Reduce `GLB_DEFER_MS` from 35,000 → 3,000 temporarily to capture GLB debris in shots.
2. Camp fire light: verify the PointLight in camp.ts has distance ≥ 30, intensity ≥ 3.
3. Add bones/ribcages near the player spawn path (within 20m). These should be visible in
   the `06-feet.png` close-up ground shot but aren't.

---

## Three Highest-Leverage Cross-Lane Notes

### 1. SPAWN FACING DIRECTION IS KILLING FIRST IMPRESSIONS
The player spawns looking roughly NORTH (away from the sun which is at ~205° azimuth =
south-southwest). Every fresh game view is the anti-sun direction. The sun-facing angle
(which forest/round-2-bark-closeup captures beautifully) is invisible at spawn.
**IMMEDIATE FIX: In controls.ts or main.ts player spawn, set the initial camera yaw to
face azimuth ~200° (south). One line. Changes the game's first impression from "cold grey
field" to "warm amber steppe with the sun in view." This is the single cheapest highest-
impact change left in the entire build.**

### 2. ICE LANE NEEDS A MAMMOTH
The frozen lake is now the strongest visual location in the build. The herd-driving mechanic
is the game's signature. But no screenshot in 2 rounds has shown a mammoth near/on the
ice. For Round 3, the ice lane (or critic) should explicitly move to the lake and wait for
or force a mammoth to be there. `__ph.herd.state()` can show current mammoth positions —
find the nearest one and teleport camera to it. A mammoth silhouette standing on the cracked
ice with trees and mountain behind = the game's marketing poster.

### 3. CAMP FIRE POOL IS THE WARM ANCHOR WE NEED
Every screenshot is cool-blue. The camp fire (camp.ts PointLight) should create a warm
orange pool on the ground and tent canvas visible from 20-30m. If it's working, it's a
unique warm patch in an otherwise cool world — exactly the "firelight pools orange in a blue
world" from ART-DIRECTION. If you can see it in screenshots, it proves the system works.
Currently not visible in any shot. Priority: verify it's not set to too-low distance or
intensity, and add it to the Round 3 camp shot composition (face the fire from 15m away).

---

## Round 2 Overall Assessment

**Genuine progress in 2/5 lanes (ice, forest).**
Ice went from 7→8. Forest went from 6→7 (shots improved, but spawn-direction issue persists).
Ground, air, set-dressing flat.

**The build is not yet "screenshot-bait" but the ICE LAKE AREA is approaching that bar.**
The forest lane's sun-facing shot proves the sun bloom + tree silhouette + warm ground
combination is achievable — it just needs to be the DEFAULT view, not a manually found angle.

**Still NOT in the build:**
- God rays (postfx pipeline exists, sun disc exists, but headless shots don't capture them)
- Aurora (not reachable via __ph.sky)
- Warm spawn direction (player faces away from sun)
- Wave2 GLB debris visible in short-boot tour
- Grass frost tips

**Per-lane grades Round 2:**
- Forest: 7/10
- Ice: 8/10
- Ground: 5/10
- Air: 6/10
- Set-dressing: 6/10
