# ART DIRECTION — the canon. Every visual agent reads this first.

**North star:** Valheim-grade ATMOSPHERE on painterly procedural assets. We are NOT
chasing photorealism — procedural geometry loses that race and reads "student project."
We commit to a stylized, art-directed look where LIGHT, FOG, COLOR and SILHOUETTE do
the heavy lifting. Every frame should look like a paused moment from an animated film
about the ice age — not a tech demo.

**The one-line vibe:** *Golden-hour on the mammoth steppe: low amber sun, long blue
shadows, breath in the air, something enormous moving in the mist.*

## The signature (non-negotiable, every frame)
1. **Amber vs steel-blue complementary contrast.** Warm key light (low winter sun,
   #ffd9a0 family) against cool shadow/fog tones (#7d93b8 family). Firelight pools
   orange in a blue world. This contrast IS the game's color identity.
2. **Three depth bands in every vista.** Near: crisp, saturated, detailed. Mid: hazy,
   desaturated 30%. Far: flat blue-grey silhouettes (mountains, tree lines). If a
   screenshot has no depth read, the fog layering is wrong.
3. **Silhouette first.** Mammoth = domed skull + humped shoulder + curved tusks,
   readable at 200m as a dark mass against snow. Hominin = stooped/upright posture per
   species. Pines = layered tiers. If you squint and can't tell what it is, redo it.
4. **Rim light on living things.** Mammoths, deer, wolves, avatars get a warm fresnel
   rim from the sun side so they pop from the background like film subjects.
5. **The air is alive.** Falling snow catching light, breath vapor, god rays through
   gaps, drifting ground mist in hollows, wind gusts moving the grass in waves.

## Grading (postfx owner)
- Filmic S-curve contrast; lift blacks slightly blue (never pure black outdoors).
- Split toning: shadows toward teal-blue, highlights toward warm amber. Subtle.
- Gentle vignette (0.25), fine film grain (just perceptible), bloom warm-biased and
  tight (no haze bomb). Optional 1px chromatic aberration at extreme edges only.
- Exposure tuned so snow is BRIGHT (slightly blown is fine) — current build is too dim.

## Grass & ground (grass/terrain owner)
- Grass must move: vertex sway + traveling gust waves (noise-scrolled). Static grass
  is the #1 "dead world" tell.
- Color patches: per-clump hue/value noise — straw, sage, frost — no uniform carpet.
- Near-camera blades denser and shorter; tips frost-tinted; far grass dissolves into
  terrain tint (no spiky horizon).
- Ground read at distance = soft color patches (snow / straw / dark soil), not noise.

## Mammoths (animal owner)
- They are 3.5–4.5m at the shoulder and must FEEL it: slow gait cadence, head sway,
  trunk momentum, dust/snow puff per footfall, deep stomp audio with ground-shake
  within 25m, breath vapor jets, idle ear flaps.
- Wounded = limp + darker matted fur patch. Enraged = head low, tusks forward, dust.
- A herd at distance through mist with god rays = the game's money shot.

## UI (HUD/lobby owner)
- Palette: bone #e8dfc8, ochre #b8742f, charcoal #14181d. Thin letter-spaced caps.
- Everything diegetic-feeling: rough edges, no default browser styling, no pure white.
- HUD elements fade when irrelevant; the world is the star.

## Hard limits
- 55+ fps at 1280×800 (RUBRIC). Every effect ships with a quality toggle or gets cheaper.
- Procedural-first; the RPM avatar pipeline is the sanctioned exception.
- Files < 300 lines; one system per file.

## Anti-patterns (instant fail)
- Uniform neon-ish colors (the old yellow tufts). Saturation without value control.
- Geometry that reads as primitives (visible box edges, perfect cones/cylinders).
- Flat ambient light (no key/fill contrast). Pure black anything outdoors.
- "Asset soup": detail without composition. When in doubt, remove and add fog.
