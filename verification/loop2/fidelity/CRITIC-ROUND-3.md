# CRITIC ROUND 3 — 2026-06-12 ~09:12

**Shots captured:** verification/loop2/fidelity/critic/round-3/ (10 frames, :5397)
**Build:** clean vite build from current src/ (trees.ts 09:05, water.ts 09:04, terrain-material.ts 09:01, debris.ts 09:01, mammoth-fur.ts 09:02)
**Builder lane screenshots reviewed:** forest/round-3-*, round-4-*, ice/FINAL-*

---

## REGRESSION ALERTS

**NONE.** All meshes present, world boots clean.

---

## Delta vs Round 2 — What Moved

### COMPLEMENTARY CONTRAST EMERGING (MAJOR)
Round 3 shot 04 (sun-field) shows warm amber light on the sun-facing side of the tree cluster
and cooler blue-shadow on the opposite side. This is the first frame in the critic tour where
the amber/steel-blue complementary contrast is VISIBLE in the world geometry, not just in the
sky. This represents the most significant visual improvement since the loop started.

**Source: forest/round-4-north.png is the closest thing to a "Steam capsule" shot yet** —
full warm amber bloom from behind trees, sunlit grass foreground, cool mountain backdrop.

### ICE REFLECTION CONFIRMED (MAJOR)
ice/FINAL-01 and FINAL-04 show sky REFLECTION on the ice surface. The blue sky and mountain
silhouettes are mirrored in the lake. Combined with visible crack patterns, this is now
the single strongest biome in the entire build.

### TREE CROWN DIFFERENTIATION (Moderate)
Shot 02 and 07 show individual trees with different crown shapes and slight colour variation.
The round-crowned deciduous-type shapes mixed with pines at mid-distance in shot 07 create a
more interesting treeline silhouette.

### CAMP STRUCTURE VISIBLE (Moderate)
forest/round-3-south shows the full camp composition — conical tent, totem poles, a human
figure with weapon. The warm light source at the camp is visible as a subtle orange glow.

### MIST PLANES VISIBLE (Moderate)
Shot 09 (skyline) shows faint translucent wisps in the mid-distance over low terrain areas.
The three-band mist system (mist.ts) is active and contributing subtle atmospheric depth.

---

## Per-Shot Grades (Round 3)

### Shot 01 — Spawn Vista: **6/10** (unchanged vs R2)
The spawn direction still faces away from the sun. Trees at mid-distance are slightly more
varied in this build — some darker, some lighter. Near grass remains grey-white rather than
warm straw. Mountain depth bands clear.
**The directional spawn fix (player faces sun at 205°) remains the single cheapest highest-
impact change not yet made.**

### Shot 02 — Treeline Close: **7/10** (+1 vs R2)
Trees now have visible individual shape variation — one large rounded crown vs the angular
pine silhouettes next to it creates interest. The crowns are no longer identical blobs.
The steel-blue palette is correct for the cold steppe.
Still missing: the snow-tipped crown tops are not yet showing the lighter SNOW_TINT.
Still missing: warm amber on sun-facing side of this cluster (this camera angle is
perpendicular to the sun, not facing it — so no sun-facing warmth visible here, which is
correct behavior).

### Shot 03 — Lake Shore: **8/10** (+ 1 vs R2, ice FINAL shots even higher)
The frozen lake with sky reflection (visible in ice/FINAL shots) is the visual highlight of
the entire project. Shot 03 from my standard angle captures the lake shore with trees at
distance. The far mountain silhouette behind the lake is excellent.
The ice/FINAL-04-wide-reflection is rated **9/10** — sky mirror + crack details + dead trees
+ mountain silhouette. This is screenshot-bait territory.

### Shot 04 — Sun-Facing Field: **7/10** (+2 vs R2 — BIGGEST JUMP)
MAJOR improvement. The right half of the treeline receives warm amber sunlight. The warm
glow on the grass between trees is beginning to show. The sky in the sun direction is bright
warm-white at center-left.
This is the first shot where "amber vs steel-blue complementary contrast" is ACTUALLY
PRESENT in the world geometry. The left side of the frame (anti-sun) reads cool blue-grey
while the center-right (sun-facing) reads warm amber on the tree crowns.
**This shot is approaching usable. The critical remaining gap: the ground/grass in the
foreground is still grey-white, not warm straw. The terrain is not picking up the warm key
light — sky IBL warm bounce alone isn't enough. The terrain material needs the sun-facing
warmth tweak described in Round 2 notes.**

### Shot 05 — Anti-Sun: **7/10** (+1 vs R2)
Cool blue shadow side visible. Two dark figures (mammoths/deer) at mid-distance in the
shadow zone. The long grass reads darker/cooler on the shadow side vs the sun-facing areas
in shot 04 — the light direction IS reading in the world. Mountains at far distance have
crisp silhouette. This is the best "anti-sun long shadow" read in the tour yet.
Still missing: actual long shadows cast on the snow by grass/trees. The shadow frustum
covers 130m but grass blades don't cast geometry shadows.

### Shot 06 — Down at Feet: **5/10** (unchanged)
Close-up ground still reads as grey-white straw. No visible frost tips on grass blades.
The ground material close-up has not improved materially. The straw patches are present
but underlit. This shot needs the sun-facing warmth shader pass most urgently.

### Shot 07 — Herd Path: **7/10** (+0, but composition improved)
The tree mix is better — large round crowns (birch-like?) plus pines creates an interesting
skyline. Multiple dark figures at distance (small, possibly deer). The herd path depression
is faintly visible as a slightly worn track. Good three-depth read.
This shot would be significantly better if one large mammoth silhouette were visible at
mid-distance. The mammoths are in the world but camera and herd position don't align.

### Shot 08 — Camp: **6/10** (unchanged from standard angle)
My standard camp shot still doesn't show the camp well from position (12, 12). But
`forest/round-3-south` captures the camp beautifully — tent, poles, human figure, warm glow.
The camp composition EXISTS, my camera angle just misses it. This is a tour script issue,
not an asset issue.
**For Round 4: move camp shot to face azimuth ~25° (looking south toward sun from behind
camp) to capture the camp in front of the warm sun glow.**

### Shot 09 — Skyline Pan: **7/10** (+1 vs R2)
MIST PLANES visible! Faint translucent wisps at mid-distance in the low areas. Mountain
range with snow peaks. The layered depth is excellent here: near steppe → mid mist → far
mountains. The three depth bands are reading at 6-7 quality (well-separated, but near lacks
warmth and contrast).
The wisps are subtle. They should be slightly brighter/more opaque to read as "ground mist
in hollows" rather than "slight haze."

### Shot 10 — Aurora: **5/10** (unchanged)
Aurora still not visible in tour. The API path `__ph.engine.sky.enableAurora(true)` is still
not working — sky is not on the engine object. Need `window.__ph.sky` exposure.

---

## Per-Lane Verdicts

### FOREST lane: **8/10** (+1 vs R2, +2 vs R1)
The sun-facing shots (round-4-north, round-4-inside-east) are GENUINELY IMPRESSIVE. The
warm amber bloom + tree silhouettes + cool mountain backdrop = the exact "golden hour on the
mammoth steppe" the ART-DIRECTION describes. This is close to Steam capsule quality for this
angle.

**Critical remaining gap:** The improvement is angle-dependent. The spawn direction is still
cold and grey (shot 01). The forest lane's work looks best at 60-90° from the sun — which is
south-facing at this azimuth. The game needs players to FACE this direction at spawn.

**CALL-OUT — TREE SNOW TIPS STILL ABSENT:** Three rounds in, and the SNOW_TINT (0xeef4ff)
vertex-color-baked upper-30% of tree crowns is not reading in any screenshot. This is likely
the vegetation.ts instance-color override masking the baked vertex colors. In vegetation.ts
line 58-59: `col.setScalar(shades[i]); leaves.setColorAt(i, col)` — the scalar grey
instance color is multiplying the vertex color and flattening the snow tint. Fix: set
instance color for leaves differently — use `col.setRGB(1.0, 1.0, 1.0)` then multiply by
shade in the vertex color itself. Alternatively, set leafMat.instanceIntensity and let
the vertex color handle spatial variation without the instance color fighting it.
**This is a one-function change in vegetation.ts. Three rounds of marginal tree improvement
have not fixed this. Name the problem and fix it directly.**

**Actionable asks for Round 4:**
1. In vegetation.ts leaves.setColorAt: `col.setRGB(shades[i], shades[i], shades[i])` → good.
   BUT also bake the sun-side highlight into vertex color at the geometry level (addLeafColors
   in trees.ts: shift upper-hemisphere colors toward warm-amber by 10%, not just snow-white).
2. Add per-variant colour jitter in vegetation.ts: before setColorAt, add small random
   ±0.08 offset to hue so adjacent trees of the same variant differ slightly.

---

### ICE lane: **9/10** (+1 vs R2, **BEST LANE, BEST SHOT IN THE ENTIRE BUILD**)
`ice/FINAL-04-wide-reflection.png` is the first shot in this entire project that I would
consider competitive with a shipped indie game screenshot. Sky reflection + crack pattern +
dead tree spikes + mountain + trees in background. This is the game's marketing image.

**The ice lane is DONE for now — no marginal improvements, this is a real achievement.**
The only remaining want: a MAMMOTH on the ice. The herd-driving mechanic makes this
achievable in gameplay. A screenshot with a mammoth in the center of the cracked ice
with the sky reflection would be transcendent.

**Round 4 ask for ice lane:** Capture a shot with a mammoth on/near the ice. Use
`__ph.herd.state()` to find the nearest mammoth and teleport the camera to it.
If no mammoth naturally wanders to the lake, force-spawn one at the lake center.
This is the single remaining lift that goes from 9→10.

---

### GROUND lane: **5/10** (unchanged)
Three rounds with no visible improvement in the ground read from the standard tour angles.
The terrain material constants in terrain-material.ts have been updated multiple times but
the steppe reads the same grey-white from eye level.

**ESCALATION: This is the user's "stop making marginal improvements" pattern exactly.**

The issue is structural: the terrain material does not respond warmly to the directional
sun light. The sun color IS amber (#ffcf94 at horizon), the hemi sky IS cool blue (#acc4e6),
but the terrain roughness (~0.95) means almost zero specular reflection, and the albedo
texture (withered grass) is grey-toned. The diffuse shading of a rough grey material under
any light will read grey.

**REQUIRED APPROACH CHANGE for Round 4:**
The terrain fragment shader must add a sun-facing warmth term. Current terrain-material.ts
FRAG_COLOR doesn't use a sun-direction uniform. Add:
```glsl
uniform vec3 uSunDir;  // passed from main.ts: sky.sunDirection
// In main color computation:
float sunFacing = max(0.0, dot(vNormal, uSunDir));
albedo.rgb *= mix(vec3(1.0), vec3(1.12, 1.04, 0.88), sunFacing * 0.8);
```
This gives warm amber to all sun-facing terrain faces. Without this, no amount of texture/
splat tuning will create warm steppe light. This is a ~10-line shader change.

---

### AIR lane: **6/10** (unchanged vs R2)
Mist is now visible in shot 09! The three-band mist system is working and adding depth.
God rays are still absent. Aurora still not accessible.

**Mist opacity is too low.** The MIST_FAR_OPACITY_MAX = 0.24 creates wisps that read at a
glance but don't register as "drifting ground mist in hollows" in a static screenshot. Raise
MIST_MID_OPACITY_MAX to 0.28 and MIST_FAR_OPACITY_MAX to 0.35 for better read.

**God rays — STRUCTURAL INVESTIGATION NEEDED:** Three rounds, zero god rays visible. The
GodRaysEffect IS in the composer (postfx.ts line 128-130). The sunMesh IS in the scene at
correct position. In headless Chrome, verify: is the sun disc in the camera frustum at spawn
direction? The sun azimuth 205° (south-southwest) is behind the player at spawn (player
faces north ~0°). The sun disc is 2800m away in the anti-spawn direction — it is literally
behind the camera.

**This is why god rays never appear in tour shots 01-07, 09, 10:** the camera never faces
the sun. Only shot 04 (sun-facing) would capture god rays, but at that position the sun
may be too high (12° elevation) for visible screen-space god rays. The god rays DO exist —
they just require camera orientation toward the sun to render. The forest/round-4-north
shot shows them clearly (the bloom IS the god ray analogue there).

**Air lane ask for Round 4:** Add a dedicated sun-facing shot to the tour:
Camera at (10, -50), facing azimuth 205° (south). At this camera position the sun should
be in the upper portion of the frame, and god rays should scatter through any tree gaps.

---

### SET-DRESSING lane: **7/10** (+1 vs R2)
The camp is now genuinely atmospheric in the `round-3-south` and `round-4-south` shots.
The hide tent, totem poles, and the human figure create a believable home base. The warm
glow from the fire is faintly visible.

**Debris (wave2 GLBs) still not visible in standard tour** due to the 35-second load defer.
This remains a QA gap — not a build failure, just invisible during short tours.

**One important miss:** The camp fire PointLight should be creating a clearly visible orange
pool on the ground and tent canvas at night/dawn. In daytime shots the ambient overwhelms it.
The fire light would be most visible if the game runs at dawn — lower ambient, fire stands out.
Since the game is always "golden hour" (SUN_ELEV_DEFAULT_DEG = 12°), the fire light needs
intensity ≥ 5.0 and distance ≥ 40m to compete with the ambient. Check camp.ts fire light.

---

## Three Highest-Leverage Cross-Lane Notes

### 1. SPAWN FACING DIRECTION — STILL THE #1 MISS
Three rounds. Still not fixed. The player spawns looking cold-grey-north when the entire
amber/warm-sun composition lives south-southwest (azimuth 205°). This is one line:
`player.camera.rotation.y = Math.PI * 1.14` in main.ts spawn. Every player who spawns
into the world would IMMEDIATELY see the warm sun glowing through the trees. Currently
they see the back of the world.

**This is the difference between "screenshot bait" and "student project" as the first
impression. It is the most egregious unforced error in the build. Fix it in Round 4.**

### 2. GROUND WARMTH SHADER IS THE #2 MISS
The ground under the trees/sun is grey-white. The ice is now stellar. The trees are 8/10.
But the GROUND between trees reads dead. Adding a sun-facing warmth term to the terrain
fragment shader (~10 lines) would make every scene where trees, sun, and ground co-exist
look like a studio-quality winter landscape shot. This is not a texture swap — it's a
shading calculation.

### 3. MAMMOTH ON ICE = THE GAME'S HERO SHOT
No screenshot in 3 rounds has shown a mammoth on the cracked ice. The game's signature
mechanic is driving mammoths onto the lake. The best existing screenshot (FINAL-04) is
already 9/10 without a mammoth. WITH a mammoth silhouette in the center, cracked ice
beneath it, sky reflected around it, mountains behind — that's a magazine cover. Get
this shot in Round 4.

---

## Overall Assessment Round 3

**The world is now "competent to good" in multiple locations.**
Ice lake area: 9/10. Sun-facing treeline: 8/10. These two locations are in "shipped indie"
territory.

**The world is still "student project" from the spawn direction.**
The default first impression (spawn-vista, shot 01) is still 6/10 grey-cold. Until the
spawn direction is fixed, players will never naturally discover the money shots.

**Progress per round:**
- R1 baseline: Forest 6, Ice 7, Ground 5, Air 6, Dressing 5
- R2: Forest 7, Ice 8, Ground 5, Air 6, Dressing 6
- R3: Forest 8, Ice 9, Ground 5, Air 6, Dressing 7

**Pace:** Ice is done. Forest is close. Ground and Air are stuck on structural issues. Dressing
improving. The next round needs BREAKTHROUGH on: (a) spawn direction, (b) ground warmth shader,
(c) mammoth on ice photo.

**Per-lane current grades:**
- Forest: 8/10
- Ice: 9/10
- Ground: 5/10 (STUCK)
- Air: 6/10 (STUCK)
- Set-dressing: 7/10
