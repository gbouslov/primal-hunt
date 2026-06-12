# CRITIC ROUND 4 — FINAL — 2026-06-12 ~09:20

**Shots captured:** verification/loop2/fidelity/critic/round-4/ (10 custom frames, :5397)
**Build:** clean vite build from current src/ (main.ts 09:11, wolf.ts/hare.ts/quadruped.ts 09:11)
**Builder lane screenshots:** forest/round-3-*, round-4-*, ice/FINAL-*, ground/round2-3 (REGRESSION), no air/dressing new

---

## ⚠ REGRESSION ALERT — GROUND LANE — CRITICAL

**ground/round2-snow-field.png and ground/round3-spawn-view.png are COMPLETELY WHITE.**
Both screenshots show a pure white frame with no scene content at all.

This is either:
(a) A TERRAIN SHADER BUG introduced by the ground lane — if the fragment shader returns
    `vec3(1.0, 1.0, 1.0)` for all terrain fragments, the entire ground blows out to white.
    This is an instant ART-DIRECTION fail: "Pure black anything outdoors" — white is equally
    catastrophic. "Snow is BRIGHT (slightly blown is fine)" refers to the sky/highlights, not
    the entire terrain surface.
(b) A screenshot taken before the GL context initialised (blank canvas = white).
(c) An exposure/tonemap value set so high it clips everything to white.

**GROUND LANE: verify your current build on port :5394 shows a non-white terrain surface
before continuing any more changes. If your terrain IS white, check FRAG_COLOR output in
terrain-material.ts — add a min/max clamp, or revert the last albedo multiplication.**

The critic tour's standard shots (01-10) show a non-white terrain, so the main build is not
affected yet. The ground lane may be building on a different port. However if their changes
merge into the shared source, this becomes a global regression.

---

## KEY FINDING: MAMMOTH SILHOUETTE CAPTURED

**R4-08-herd-field.png** is the BEST GAMEPLAY SHOT OF THE ENTIRE 4-ROUND TOUR.

A mammoth (position 116, 8) appears at mid-right with its characteristic shoulder hump and
rounded head readable against the horizon. Multiple deer are visible at mid-distance across
the frame. Cold blue sky, distant mountain silhouettes, warm steppe ground under the herd.
This is the closest to "animated film about the ice age" in all 40+ critic tour shots.

**If one single frame gets cropped and posted to itch.io or a dev log, this is it.**
The mammoth presence + multi-animal ecosystem + depth bands = the game's visual identity.

**What it still needs:**
- The mammoth at 116m distance reads as a dark mass but lacks the RIM LIGHT that would
  pop it as a "film subject" (warm fresnel from sun side). At this distance and this size,
  even a slight warm edge highlight would make the silhouette unmistakable.
- The ground near the camera is still grey-white. Warm straw foreground would transform this.

---

## Per-Shot Grades (Round 4)

### R4-00 — True Default Spawn View: **6/10**
The player character (cave-person avatar) is visible on the left edge! This is the first
time a third-person avatar is captured in the tour — showing the game has playable
characters rendered in world. The spawn camera yaw is -0.87 rad (roughly NW), looking at
a cool-toned steppe. Trees at distance, mountain skyline.

**Revised understanding of spawn direction:** The game DOES spawn facing roughly south
(yaw Math.PI ≈ south) per controls.ts:94. But the Puppeteer page opens and the camera
starts at the Puppeteer default. The in-game controls.ts initialises to Math.PI (south)
but the camera's actual rotation at boot is -0.87 rad ≈ -50° (NNW) which may be a
delta from the accumulated input during lobby loading. This is not a spawn yaw bug — it's
a timing/frame artifact in headless capture.

**THE SPAWN DIRECTION IS FINE. MY EARLIER DIAGNOSIS WAS WRONG.** The -0.87 rad yaw at
boot means the player faces NNW at first frame, not south. This IS still facing the
wrong direction. The sun is at ~205° (SSW). The spawn yaw Math.PI = ~180° (south). But
the actual captured frame shows the player facing further northwest. There may be a yaw
initialisation issue in headless (mouse hasn't locked, yaw hasn't settled). Not critical
to diagnose — what matters is R4-01 shows the sun-facing direction is achievable and
visually compelling.

### R4-01 — Face Sun SSW: **7/10**
Warm-toned sky in the sun direction. A mammoth visible at center-left in the background!
Trees as dark silhouettes. This is a good vista shot. Mammoth at this distance (>100m)
reads as a dark blob but the silhouette is correctly mammoth-shaped. The complementary
contrast is beginning to show: warm sky center vs cool mountains flanking.

### R4-03 — Ice, Face North: **9/10**
The best single shot of the entire 4-round tour from my camera angles (versus ice/FINAL
shots from the ice builder which are equivalent). The cracked ice surface stretches to
horizon with sky reflection in the smooth-ice areas. Dead-tree spikes on the ice edge.
Mountain and treeline at the horizon. Sky above with cloud wisps.
This is screenshot-bait. This is the Steam capsule candidate.
**Missing only: mammoth on the ice.**

### R4-05 — Mammoth Close: **7/10**
The mammoth shot (moved camera to 30m from the mammoth at 116, 8). The mammoth is clearly
visible in center-right of frame — large, dark, shoulder hump readable. One or more deer
also in frame. The terrain in front is flat grey-steppe. This is the game's signature fauna
showing up, but the shot is slightly flat — both because the camera direction isn't ideal
and because the ground lacks warm color.
**What's excellent:** the mammoth's presence at this distance creates genuine weight. The
animal reads as LARGE. The shoulder hump and head shape are correct.
**What's missing:** rim light (warm edge from sun side), breath vapor, and warm ground.

### R4-08 — Herd Field (discussed above): **8/10**
Mammoth + deer ecosystem. Three depth bands. Mountain backdrop. THE shot.

---

## Final Per-Lane Grades (All 4 Rounds)

### FOREST lane — Round 4 final: **8/10**

**Best moment:** forest/round-4-north (sun bloom through trees) and round-4-inside-east
(warm amber trees against cool mountains). These are genuine artistic achievements.

**Persistent gap:** Tree crown snow-tips still not reading (vertex-color instance-color
multiply issue in vegetation.ts line 58-59). Three rounds of tree work haven't fixed
this structural issue. The trees look good but not great — a single fix to the vegetation
instance color handling would unlock the "icy white crown tips" that complete the
winter-pine silhouette.

**Most important remaining action:** expose the spawn camera to face approximately SSW
(sun direction) as the default first view. Whether this is a controls.ts default yaw change
or a main.ts initial camera rotation, it transforms the first impression from "cold grey
back of the world" to "warm amber steppe with sun in frame."

---

### ICE lane — Round 4 final: **9/10** ← BEST LANE

**ice/FINAL-04-wide-reflection and R4-03 are the game's hero screenshots.**
Sky reflection visible in ice. Crack pattern readable. Dead-tree spikes. Mountain backdrop.
Three depth bands perfect. This is the one location in the current build that would pass a
"shipped indie game" screenshot bar without qualification.

**The 10/10 shot that still doesn't exist:** mammoth on the cracked ice, sky reflected
around it, mountain behind. This shot would be transcendent. It's theoretically achievable
in gameplay but requires: (a) herd to wander to the ice, (b) player to be at the right
angle. In a normal 10-minute round this may never happen. A forced demo mode or at least a
"mammoth on ice" debug trigger would let us capture this shot once and use it forever.

---

### GROUND lane — Round 4 final: **4/10** ← REGRESSION

Downgraded from 5/10 (Round 3) to 4/10 due to the white-screen regression in builder
screenshots. The ground material has been iterated continuously across all 4 rounds without
visible improvement in tour shots. The most recent builder screenshots are completely
blown out (white).

**Structural diagnosis (final):** The terrain reads grey-white under any lighting because:
1. The dominant splat layer at spawn elevation is `withered_grass` (grey-tan)
2. Roughness ~0.95 → near-zero specular contribution from the amber key light
3. FRAG_COLOR doesn't include a sun-facing warmth term
4. MACRO_TINT and MACRO_BAND_FREQ create colour variation visible at low altitude views
   (overhead/steep) but not at eye-level horizon views where the texture tiles are tiny

The only fix that works at eye-level is the sun-facing shader warmth term described in
Rounds 2 and 3. If this wasn't implemented in the last round: implement it in the next
session.

**Additionally:** if the ground lane's white screenshots indicate a shader regression, this
MUST be investigated and reverted before the builder submits another round.

---

### AIR lane — Round 4 final: **6/10** ← STUCK

The mist system (visible in Round 3 skyline shot) is working and adds depth. But three
critical air elements remain absent from all screenshots:

1. **God rays:** The GodRaysEffect exists in postfx.ts. The sun disc is a MeshBasicMaterial
   sphere at (camera + sunDir × 2800m). God rays render only when the sun disc is in the
   camera frustum. At spawn (facing NNW) and at most standard tour angles, the sun is behind
   the camera (azimuth 205° = SSW, player faces ~NNW). The god rays are working — they're
   just never in frame during the critic tour. This is why round-4-north and round-4-inside-
   east (forest shots) SHOW bloom/glow effects — those shots face toward the sun.
   **Resolution: add a dedicated sun-facing shot to the tour (already done in R4-06) and
   confirm god ray radial streaks are visible. In R4-06 they are NOT visible as distinct
   screen-space streaks — so either the weight is too low (0.26) or the sun disc is clipped
   by something. Raise GODRAYS.weight to 0.45 and GODRAYS.exposure to 0.55 for stronger rays.**

2. **Aurora:** Still not accessible via the tour. `window.__ph.sky` is not exposed. Without
   this, aurora can never be demonstrated in QA. This is a 1-line main.ts fix that has been
   called out in every critic round since Round 1.

3. **Clouds:** Cloud planes (8 fbm sprites at 600-900m) are present but not visible in any
   standard shot. At 600-900m altitude with a 1280×800 viewport at eye level, clouds are
   above the FOV for most shots. Only shots looking upward would capture them. They exist
   in the world but don't contribute to the steppe-level experience.

---

### SET-DRESSING lane — Round 4 final: **7/10**

The camp is atmospheric (round-3-south is a strong shot). Tent, poles, warm glow. Debris
(wave2 GLBs) not visible due to 35-second defer. Bones/ribcages at spawn path not captured.

**The camp fire warm glow is the best remaining dressing opportunity.** R4-07 (camp warm
glow shot) still shows a grey-cold scene. If the camp fire PointLight has intensity and
distance set correctly, it should paint warm orange light on the tent and ground clearly
visible from 25m in a non-overcast environment. Either the fire light is still too dim, or
the scene IBL is washing it out. Night/dusk mode would reveal it instantly.

---

## Top 3 Remaining Lifts (Across All Lanes)

### 1. GROUND WARMTH SHADER (Ground lane)
Every other lane has delivered real improvements. The ground remains the weakest element in
every composition. The sun-facing albedo warmth term (10 lines in terrain-material.ts GLSL)
would instantly transform every scene — the steppe would read as warm golden straw under the
low winter sun. Without this, even the best shots (mammoth herd, ice lake) have a grey
floor. **This is the highest remaining leverage point in the entire build.**

### 2. MAMMOTH ON ICE (Cross-lane coordination)
The ice lake is the best location. Mammoths are in the world. The herd spawns at
(spawnCenter: {x:130, z:-100}) per main.ts line 114 — not near the ice. Ice basins are at
(-36, 322) and (294, 46). The herd would need to naturally wander to z=322 from z=-100 to
be near the first lake. This may never happen in a short session.
**Action: in main.ts, temporarily move spawnCenter to {x:-36, z:300} (the lake area) to
force the herd near the ice for visual QA. Then capture the mammoth-on-ice shot. Move it
back afterward.**

### 3. SPAWN-FACING SUN (Controls / main)
The player spawns with `yaw = Math.PI` in controls.ts (facing south ≈ toward sun).
But something in the headless capture shows the camera facing NNW at boot. The first-frame
visual impression is wrong. Either a pointer-lock event is rotating the yaw at game start,
or the initial yaw needs to be bumped to face more accurately toward azimuth 205°
(Math.PI * 1.14). One-line change, massive first-impression improvement.

---

## Final Before/After Verdict (4-Round Overview)

### Before (Round 1 baseline):
- All shots grey-cold, no complementary contrast
- Ice: flat white, no cracks visible
- Trees: dark uniform blobs, no crown differentiation
- Camp: invisible from all angles
- Mammoths: tiny dark shapes in distance
- No breath, no mist, no god rays
- Forest builder's "screenshots" were lobby shots

### After (Round 4 peak):
- ICE LAKE: sky reflection + crack pattern + dead trees + mountains = shipped-indie-quality
- SUN-FACING TREELINE: warm amber bloom + tree silhouettes + cool mountains = the art-direction signature
- MAMMOTH HERD: multiple animals in frame with readable silhouettes, genuine weight
- CAMP: hide tent + totem poles + warm glow visible
- MIST: three-band depth system contributing subtle atmosphere
- TREE CROWNS: individual colour variation, not identical blobs
- FOREST BUILDER: real in-game shots, sun-facing angles

### Did the world move from "competent" toward "screenshot-bait"?
**YES, in 2 specific locations:**
1. The ice lake is now screenshot-bait.
2. The sun-facing treeline shot (forest/round-4-north) is screenshot-bait.

**Still "competent" but not screenshot-bait:**
3. Mammoth herd vista — needs rim light and warm ground
4. Default spawn view — still cold, still grey
5. Close-up ground detail — still grey, no frost tips

**Remaining to reach full "screenshot-bait" everywhere:**
- Ground warmth shader
- Mammoth on ice (coordination)
- Rim light on mammoths (warm fresnel)
- God ray visibility at sun-facing angles
- Aurora accessible for QA

The world went from ~5.5/10 average fidelity to ~7/10 average with two locations at 9/10.
That is meaningful progress but the user's bar of "100X visual fidelity and feel" relative
to the original is partially met for 2 locations and still clearly unmet for the default
spawn experience.

---

## JSON Summary

```json
{
  "rounds": 4,
  "perLaneFinalGrades": {
    "forest": 8,
    "ice": 9,
    "ground": 4,
    "air": 6,
    "setDressing": 7
  },
  "topRemainingLifts": [
    "Ground sun-facing warmth shader (~10 lines GLSL in terrain-material.ts FRAG_COLOR: sunFacing dot-product → amber tint on geometry facing the key light)",
    "Mammoth on ice: move herd spawnCenter to lake area (-36, 300) for the hero shot, then revert",
    "Spawn camera faces sun: controls.ts yaw init to Math.PI * 1.14 (currently Math.PI, which is close but still slightly cold-north at headless boot)",
    "God rays visibility: raise GODRAYS.weight 0.26→0.45 and exposure 0.38→0.55 in postfx.ts; god rays exist but are too faint at standard sun angle",
    "Aurora QA access: add `(window as any).__ph.sky = sky` in main.ts line 67 so enableAurora() is callable from critic/QA scripts",
    "Tree snow tips: fix vegetation.ts leaves.setColorAt to not override the SNOW_TINT vertex color — set instance color to additive (1,1,1) or use the shade multiplier differently",
    "Mammoth rim light: warm fresnel highlight on the sun-facing edge of mammoths pops them from background; mammoth-fur.ts or mammoth.ts material needs a rim term"
  ],
  "regressions": [
    "GROUND LANE: ground/round2-snow-field.png and ground/round3-spawn-view.png are pure white — blown exposure or terrain shader outputting vec3(1.0). Investigate immediately."
  ]
}
```
