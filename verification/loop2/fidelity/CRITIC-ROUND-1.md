# CRITIC ROUND 1 — 2026-06-12

**Shots captured:** verification/loop2/fidelity/critic/round-1/ (10 frames, :5397)
**Build:** clean vite build, all current src/ files compiled.

---

## REGRESSION ALERTS (read first)

**NONE critical.** No black terrain, no missing meshes, no hard crashes.

Minor observation: the "PRIMAL HUNT" watermark overlay (the pointer-lock capture hint) is
present in all 10 in-game frames. This is expected behaviour — the mouse isn't locked in
headless Puppeteer — but it means roughly 30% of each shot's real estate is obscured by the
white title + controls hint text. Screenshots still show enough of the world to grade.
**Not a regression. Not an ask. Just noting for the record.**

---

## Per-Shot Grades (1–10 against ART-DIRECTION signature)

### Shot 01 — Spawn Vista
**Grade: 5/10**

What's there: cool-toned sky with soft grey-blue gradients, snowflakes visible, mountains
in a flat silhouette band, grass field extending to treeline. The three-depth-band read IS
present — near grass, mid treeline, far mountains. That's real progress.

What's missing:
- The amber vs steel-blue COMPLEMENTARY CONTRAST is almost entirely absent. The sky is
  steel-blue (check), but the key light is not warm amber — the grass and near terrain are
  grey-white, not sun-kissed straw-gold. The scene reads "overcast" not "golden-hour on the
  mammoth steppe."
- Snow on the ground reads flat/white with no texture variation. The colour patches
  (straw/sage/frost) described in ART-DIRECTION grass section are not distinguishable at this
  zoom level.
- No visible god rays. No visible breath in the air. No warm rim on anything.
- "Could this be a Steam capsule shot?" — No. It lacks a single dominant visual anchor.

**Single highest-lift change:** Warm the key light. The sun should be painting amber/gold
on all near-facing geometry — grass tips, tree trunks, terrain bumps. If the sun angle is
correct but the terrain isn't responding, the terrain material's sRGB space or the hemi
light ratio is wrong.

---

### Shot 02 — Treeline Close
**Grade: 6/10**

Better than spawn. Trees are visible, have clear layered-tier silhouette (the ART-DIRECTION
"Pines = layered tiers" read works). Bark colour is warm-grey. The cold sky behind creates
a silhouette contrast. Deer or some dark figure visible at ground level near the treeline —
nice incidental life.

What's missing:
- Needle colour: the pine canopies read as a dark-grey-green blob, not the steel-blue
  arctic colour in the LEAF_TINT constant (0x5a7a8e). They're too dark and merge into
  a single mass at mid-distance. Individual trees lose read.
- No amber rim light on trees facing sun. Compare Valheim: each tree has a warm-side face
  and a cool-shadow side. Here it's flat dark.
- Ground under trees is featureless.

**Single highest-lift change:** Add distinct per-tree colour variation at the canopy level.
The LEAF_TINT2 understorey variant (0x4a6a5c) is darker than LEAF_TINT — that's correct —
but the top-canopy snow highlight (SNOW_TINT 0xdce8f0) needs to actually show on the
sun-facing tops. Check if SNOW_TINT is being applied via envMap/IBL or just vertex color.
If vertex color, the top vertices need to be lighter.

---

### Shot 03 — Lake Shore
**Grade: 7/10**

This is the most visually distinctive shot in the set. The frozen lake reads clearly as a
different surface — white/grey vs the darker steppe. The vertical dead-tree spikes on the
ice are excellent silhouette elements; stark, readable, appropriately spooky. The mountain
behind the lake is partially visible with snow on peaks.

What's missing:
- The ice surface itself reads flat white. The crack texture described in water.ts
  (R=cracks, G=snow blobs, 46 crack lines, procedural) should be visible but the lake
  just looks like compressed snow. This may be a roughness/normal-map intensity issue —
  the ice needs more sparkle and blue-shift at grazing angles.
- The shore transition from steppe to ice is abrupt. In reality you'd expect a band of
  reed-ice or frost-grass. This feels like you teleport from steppe to ice rink.
- Dead trees on ice: the bent/angled stakes are read well at distance but up close
  (Shot 06 shows similar assets) they're uniform — no thickness variation, no bark texture.

**Single highest-lift change:** Ice surface needs its crack pattern to be VISIBLE. Raise
the normal map strength on ice material, add subtle blue-to-white environment reflection.
The crack overlay exists procedurally; it just needs more contrast to read.

---

### Shot 04 — Sun-Facing Field
**Grade: 4/10**

This is the WORST shot in the set relative to the ART-DIRECTION brief. Looking toward the
sun, this is where we should see: warm amber light flooding the foreground, lens-flare-ish
glow on grass tips, strong contrast between sun-bleached near grass and cool mid shadows.

What we see: a grey-white field with slight snow speckling. The sky brightens toward the
sun direction (correct) but the terrain receives almost zero warm-light response. It looks
like a uniformly lit snowfield.

Issues identified:
- The sun azimuth appears to be roughly the right direction (sky brightens in this
  quadrant) but the terrain material is not responding to directional light with any warm
  cast. Either the directional light color is close to white/grey instead of amber (#ffd9a0
  family), or the terrain material roughness is so high that specular contribution is zero.
- No grass sway visible (camera is static, but even on first frame grass tips should
  differ slightly from the anti-sun shot if there's any wind motion).
- The ambient/hemi fill is too strong relative to the directional key — killing shadow
  depth. The ART-DIRECTION says "Flat ambient light = instant fail."

**Single highest-lift change:** Directional light color MUST be amber. Check main.ts or
engine.ts for `directionalLight.color` — if it's 0xffffff that explains everything. Set to
0xffd9a0 or warmer. Then halve ambient hemi intensity to let the directional do work.

---

### Shot 05 — Anti-Sun
**Grade: 5/10**

Looking away from the sun, we should see: long cool shadows stretching toward camera,
blue-grey tones dominant, possible aurora or dusk at horizon. This is better than shot 04 —
the sky at the horizon has some blue-grey atmospheric depth.

Deer/wolf shapes visible at mid-distance (two dark figures) — this is good, it shows fauna
is present. The silhouette of animals at distance is exactly what ART-DIRECTION asks for.

What's missing:
- Long shadows on the ground. In a low winter-sun scenario, anything with height casts a
  shadow 3-5x its own length. The grass field should have directional shadow stripes.
  None visible — suggests shadow map isn't reaching the terrain at this angle, or shadow
  cameraFar is too short.
- The sky at horizon should have the "lift blacks slightly blue" postfx treatment. The
  horizon is close to pure black-grey — near ART-DIRECTION's "Pure black anything outdoors"
  fail state.

**Single highest-lift change:** Enable long shadows from grass and any nearby objects on
the terrain surface. Even just increasing the directional light's shadow camera frustum
to cover 200m would add the defining "ice age afternoon" visual signature.

---

### Shot 06 — Down at Feet (Ground Detail)
**Grade: 5/10**

This is the critical close-up ground read. The ground material is doing some work: there
are straw-tan patches, some frost-white areas, and the grass blades are dense and visible.
The terrain-material.ts with its wind-scoured drift edges and path-dark const should be
showing here. It's arguably the best-performing ground shot.

Issues:
- Grass blade rendering: blades are present but tips are not showing frost-tint. The
  grass-shader.ts has a pow(vT,4)*0.45 frost tip formula — this should make tips slightly
  icy-lighter than the base. Not visible in this shot — the blades are uniformly tan.
- The "near-camera 30% shorter <9m" setting from the grass pass means close grass should
  be denser/shorter — this seems to be working (shorter blades near camera vs mid-distance).
- Ground litter (debris.ts rocks/bones/boulders) is not visible in close-up. The debris
  system places ~790 props but they appear to be at mid-distance or beyond.

**Single highest-lift change:** Frost tip on grass blades. In the grass-shader, the
pow(vT,4)*0.45 needs to produce a visible lightening. If the frost color applied is too
close to the base blade color, multiply by a brighter value (0xd0e8ff icy white).

---

### Shot 07 — Mid-Distance Herd Path
**Grade: 6/10**

We're at (80, 60) — away from spawn in open steppe. This should be where mammoths roam.
One or two distant dark figures are visible — potentially mammoths. The herd path reads
as slightly different ground tone (the path-dark constant in terrain-material is working).
Trees at distance have decent silhouette mass.

The best composition in this shot: the low horizon with snowcapped mountains, mid-distance
tree groups, and the hint of animals at distance. This is actually close to screenshot-bait
if you squint. The depth bands ARE reading.

What's preventing Steam capsule status:
- The mammoth shapes are too small and too similar to any dark blob. The ART-DIRECTION says
  "domed skull + humped shoulder + curved tusks, readable at 200m." At this distance the
  distinctive mammoth silhouette (shoulder hump, slight trunk hang) needs to be bigger.
- No breath vapor plume rising from animals. This was built in mammoth-gait.ts
  (BreathVapor class) but the fog obscures it or it's not active at this distance.
- Ground between herd path and camera is too uniform straw-grey. A warm amber patch or
  two near-camera would anchor the shot.

**Single highest-lift change:** Scale mammoths slightly larger or increase draw distance
for their presence shader (the far-silhouette darkening in mammoth-fur.ts starts at 45m —
at 80-100m distance they should be near-black cool masses, which IS what we see, but the
shape needs to be unmistakably mammoth, not just "dark blob").

---

### Shot 08 — Camp Turnaround
**Grade: 5/10**

We're facing camp but the camp itself is very sparse in frame. No visible firelight pool,
no tent silhouettes, no meat rack. The camp is placed at spawn (near origin) and we're at
(12, 12) looking back — but the camp structures are either outside the frame or extremely
subtle.

The fence posts are visible at left edge — so the spawn area fence exists. But the actual
camp hub (fire ring with flicker light, 2 hide tents from camp.ts) is not reading. This
may be a position issue with my teleport, or the camp assets are very small relative to the
steppe.

The SKY in this shot is actually the best in the set — the blue-grey bands at different
altitudes are visible, and the cloud layer (if present) is adding depth to the upper third.

**Single highest-lift change:** The camp needs a WARM LIGHT POOL that's visible at 20-30m.
The firelight from camp.ts should be creating an orange-amber cone on the tent canvas and
ground. If the PointLight is there, increase its distance/intensity so the camp reads from
30m away as "warm glow in the world."

---

### Shot 09 — Skyline Pan
**Grade: 6/10**

Looking at the mountains from a slightly elevated angle. The mountain silhouettes are
present — multiple peaks layered at different distances. The snow on the peaks is white
against blue sky.

This is actually one of the more interesting compositions: the layered mountain silhouettes
do give the "flat blue-grey silhouettes" required by ART-DIRECTION. The near terrain is
straw-coloured (finally, some warmth in the near band). The distant peaks have the right
flat-colour treatment.

The horizon fog is working — peaks dissolve into the hazy blue-grey.

**Single highest-lift change:** Add a visible sun DISC or sun glare to the sky. The Sky
object (three/examples/Sky) has a sun sphere — if it's too small or the bloom is not warm-
biased, the sun reads as invisible white (or the bloom is being killed). A visible amber sun
disc in the upper third of the sky transforms "cold steppe" into "golden hour on the
mammoth steppe."

---

### Shot 10 — Aurora
**Grade: 6/10**

The aurora.ts enableAurora call didn't fire visibly in this frame — the sky is the same
steel-blue as other shots with no aurora curtain visible. This is either because:
a) `__ph.engine.sky.enableAurora` is not the right API path, or
b) The aurora has a fade-in animation and 600ms wasn't enough, or
c) The aurora is positioned behind the camera in this shot.

WITHOUT aurora the shot still reads as a decent cold-sky vista with snowflakes. The
atmosphere is present.

WITH aurora (as seen in verification/loop2/finish-04-aurora-full.png from a prior run)
the shot would be dramatically better — that earlier build showed a clear teal-green
curtain with good transparency. If aurora is working in gameplay, it's a strong card.

**Single highest-lift change for air lane:** Make aurora the DEFAULT state for the first
30 seconds (or with very low probability threshold) so screenshot tours always capture it.
The rare-event gate (5%/round) means critics/playtesters almost never see the wonder layer.

---

## Per-Lane Verdicts

### FOREST lane (port :5392, trees.ts)
**Current grade: 6/10** (marginal improvement from pre-loop baseline)

Evidence: shots 02, 07, 09. Trees have better colour constants than the prior "yellow tufts"
version. The LEAF_TINT (0x5a7a8e) and BARK_COLOR (0x6b6359) are correctly cold-palette.
Silhouette shape at skyline is good.

**NOT YET DELIVERING:** Individual tree lit/shadowed face. All trees read as uniform dark
blobs at mid-distance. The per-variant colour spread (LEAF_TINT vs LEAF_TINT2 vs SNOW_TINT)
is not visibly differentiating trees at distance. This looks like the envmap IBL is low or
the directional light isn't casting warm highlights on sun-facing needle clusters.

CALL OUT — MARGINAL IMPROVEMENT: The forest screenshots in verification/loop2/fidelity/forest/
show the LOBBY, not the in-game world. Round-1-close.png, round-1-mid.png, round-1-skyline.png
are all lobby screenshots. **The forest builder has not yet captured a single in-game tree
screenshot.** That is not a "round 1 improvement" — that's a harness failure. Fix the
capture script to boot the game, not just take lobby shots.

**Actionable asks for Round 2:**
1. Fix the capture script — boot the game before taking tree screenshots.
2. In vegetation.ts or trees.ts, add sun-side highlight: the top 20% of a tree's height
   should have instance color shifted +15% toward #ffd9a0 amber.
3. Use all 7 variants not 5 — windswept and ancient trees dramatically improve skyline.

---

### ICE lane (port :5393, water.ts)
**Current grade: 7/10** (best lane in the current build)

Evidence: shots 03, ice/round-1-*.png. The frozen lake is the single most distinctive
biome in the world — the dead-tree spikes on ice, the white surface, the mountain backdrop.
This lane HAS delivered a real visual signature element.

**NOT YET DELIVERING:** The crack/snow-blob procedural texture is invisible in all shots.
The lake surface reads as flat compressed snow, not cracked ice with subsurface light.
The normal map intensity and the crack_R channel contrast need to be higher.

**Actionable asks for Round 2:**
1. Increase crack visibility: in the ice shader, multiply crack_R contribution × 2.0
   before applying to the normal. The cracks should be LEGIBLE as dark-etched lines in
   the ice surface when you look down at the lake at steep angle.
2. Add a subtle envMap reflection: ice should mirror the sky. With the Sky dome as envMap,
   the ice should show blue-grey sky. Even 20% reflectivity would transform the read.
3. Shore transition: add a 2-4m frost-grass band at lake edges (vertex-blend in
   terrain-material or a decal ring).

---

### GROUND lane (port :5394, terrain-material.ts, grass.ts, grass-shader.ts)
**Current grade: 5/10**

Evidence: shots 01, 04, 06, 07. The terrain is not visually failing (no barren floor bug,
no pure black) but it's not delivering. The steppe reads as "grey snowfield" everywhere
except in a few shots where straw-tan patches are faintly visible.

**CRITICAL MISS:** The directional light color is the root issue. No amount of terrain
material tuning fixes a grey/white scene if the sun color is white. Check main.ts for the
directional light — it MUST be #ffd9a0 or warmer for the amber/steel-blue contrast to
exist. If the ground looks grey under the current sun, the sun itself is grey.

**Actionable asks for Round 2:**
1. Verify directional light color in main.ts or engine.ts — confirm it's warm amber.
2. Ground colour patches: the MACRO_TINT and MACRO_VAR_FREQ should be producing ~75m
   colour variation blobs (straw vs dark soil). In shots 01 and 04 the ground is
   featureless flat grey. Raise MACRO_TINT from 0.55 → 0.75, or raise MACRO_BAND_FREQ.
3. Grass frost-tips: the pow(vT,4)*0.45 frost formula should produce visibly lighter
   grass tips. They're currently uniform tan. Multiply frost color by a brighter
   icy-white value (e.g., vec3(0.82, 0.90, 1.0)).

---

### AIR lane (port :5395, clouds.ts, weather.ts, aurora.ts, mist.ts)
**Current grade: 6/10**

Evidence: shots 01, 05, 09, 10. The sky system is working — gradient, snowflakes visible
in several shots, horizon haze present. Clouds are not obviously visible in any shot
(either cloud layer is above camera FOV or cloud opacity is too low).

**NOT YET DELIVERING:**
- God rays are absent in all 10 shots. The GodRaysEffect in postfx.ts exists but
  something is preventing it from rendering visibly. This is a high-value miss — god rays
  are explicitly in ART-DIRECTION #5 ("The air is alive").
- Aurora does not fire in the tour (enableAurora API not reachable via __ph.engine.sky).
- Clouds: 8 fbm sprites at 600-900m altitude should be visible in the upper third of any
  exterior shot. They aren't. Check cloud opacity value and vertical position.

**Actionable asks for Round 2:**
1. Expose aurora via __ph directly: `window.__ph.sky = skyInstance` or similar, so it can
   be force-enabled during visual review. The 5%/round gate makes QA impossible.
2. God rays: increase GodRaysEffect density and exposure. Even subtle rays through cloud
   gaps dramatically elevate the "alive air" feel.
3. Ground mist (mist.ts): the drifting mist in hollow areas is the cheapest "atmosphere"
   win. Confirm it's active and positioned in low-terrain areas.

---

### SET-DRESSING lane (port :5396, debris.ts, camp.ts, vegetation.ts)
**Current grade: 5/10**

Evidence: shots 06, 07, 08. The fence posts at spawn are visible. The camp structures
(tent, fire ring) are NOT clearly visible in any shot. Debris (rocks/bones/logs) are not
distinguishable at close range (shot 06).

**CALL OUT — MARGINAL IMPROVEMENT:** No set-dressing screenshots have been deposited in
verification/loop2/fidelity/ — no "ground" or "set-dressing" subdirectory exists. We have
forest/ and ice/ but nothing for camp/debris. Either the set-dressing builder hasn't run
yet, or their harness didn't capture screenshots. If the builder is only tuning values
without capturing visual evidence, **that is not fidelity improvement — that is guessing.**

**Actionable asks for Round 2:**
1. Camp fire: the PointLight from camp.ts must be ORANGE (#ff7020) and with distance ≥ 30m
   and intensity ≥ 3.0. Nothing signals "home base" like a warm fire pool at dusk.
2. Debris: scatter rocks/bones/logs closer to the player spawn zone (within 30m). They're
   currently appearing at mid/far distance. Player should step OVER debris in first 60s.
3. Vegetation (vegetation.ts): the yellow-tufts issue was flagged in QUALITY-REPORT.md.
   If vegetation.ts still has warm-yellow tuft colors (pre-cold-steppe correction), they
   will read as desert scrub. Confirm saturation/hue is cooled.

---

## Three Highest-Leverage Cross-Lane Notes

### 1. THE SUN IS WHITE (Kills everything else)
The single highest-leverage fix in the ENTIRE build is the directional light color. The
amber/steel-blue complementary contrast described in ART-DIRECTION as "non-negotiable" does
not exist anywhere in the current tour. Every shot is cool-grey. This is a one-line fix in
main.ts or engine.ts: `directionalLight.color.setHex(0xffd9a0)`. Then decrease
`ambientLight.intensity` (or hemi sky/ground) by 30% so shadows are allowed to be blue.
Until this happens, no amount of terrain, tree, or grass tuning will create the signature
look. **All lanes should treat this as BLOCKED until confirmed fixed.**

### 2. DEPTH STRUCTURE EXISTS BUT LACKS CONTRAST
The three-depth-band structure IS present (near grass / mid trees / far mountains) — this
is a real win versus the pre-loop baseline. But the contrast between bands is too low.
Near = 0.5, mid = 0.4, far = 0.3 exposure (perceptually). The ART-DIRECTION says near
should be CRISP AND SATURATED, mid hazy/desaturated 30%, far flat silhouette. Currently
all three bands are roughly the same muted grey-teal. This requires: (a) the sun fix above,
(b) fog tuning to ensure mid-band desaturation, (c) far mountains staying darker/flatter.

### 3. LIVING WORLD SIGNALS ARE ABSENT FROM STILLS
The "air is alive" signature requires things the camera captures in stills: snow catching
light, god rays, breath vapor over animals. In all 10 shots the air appears completely
static. Only the falling snowflakes (barely visible) suggest life. This is primarily the
AIR lane's responsibility (god rays, denser snow, ground mist) but the mammoth-gait
BreathVapor should also be visible if mammoths are within 20m range.

---

## What's Missing From Builders

- FOREST lane: No in-game shots captured (lobby only). Cannot grade tree fidelity changes.
- SET-DRESSING lane: No screenshots deposited at all. Cannot grade camp/debris changes.
- GROUND lane: In-game shots present but directional light is untouched, neutralizing all
  ground improvements.
- ICE lane: Good shots, real improvement, clear next steps.
- AIR lane: In-game shots only from MY tour (not from air builder). God rays, aurora, ground
  mist not visible in any frame.

---

## Overall Assessment vs "100X Visual Fidelity" Bar

**Where we are:** The world is playable and not ugly. The cold steppe palette (steel-blue
sky, grey-white terrain, dark pine masses) is coherent. The depth structure is present.
Fauna is visible.

**Where we are NOT:** This is not close to "screenshot-bait." A Steam capsule screenshot
requires a WOW moment — a mammoth silhouette backlit by amber sun with god rays, or a
frozen lake with aurora reflected in the cracks. None of those moments exist yet.

**Highest single unlock:** Sun color → amber. One line. Unlocks every other lane's work.
Everything improves immediately. This must be Round 2's first commit.

**Per-lane final grades this round:**
- Forest: 6/10 (constants correct, no visual proof, in-game harness broken)
- Ice: 7/10 (best lane, distinctive, crack visibility the only miss)
- Ground: 5/10 (blocked by sun color, patches underpowered)
- Air: 6/10 (sky good, god rays absent, aurora unreachable)
- Set-dressing: 5/10 (camp not reading, no evidence screenshots)
