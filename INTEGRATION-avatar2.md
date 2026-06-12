# INTEGRATION-avatar2.md — Avatar identity pass (ice-age hominin, not 2010s teenager)

**Owner:** avatar-identity agent. **Date:** 2026-06-11.
**Verdict driver:** user reaction to the lobby preview — "WHY TF do the characters
look like some 2010s teenagers". The salvaged RPM bodies read as modern young
people in tinted clothes (the lobby hunter looked like a guy in an orange jumpsuit).

## What changed (all within owned files — no neighbour edits)

Files touched: `src/entities/garments.ts`, `src/entities/realistic-avatar.ts`,
`src/dev/avatar-demo.ts` + `avatar.html` driver. **New sibling modules** (split out
to keep every file < 300 lines): `src/entities/garment-textures.ts`,
`src/entities/garment-geo.ts`, `src/entities/garment-morph.ts`.

### 1. Killed the modern haircut → matted hair mass (`garments.ts:addHairMass`)
- The RPM `Wolf3D_Hair` scalp is now darkened ×0.6 + shrunk ×0.94 and BURIED under
  a procedural matted-hair volume: a lumpy low crown cap + a ragged shoulder-length
  back curtain + two side locks framing (not covering) the face.
- Color from `appearance.hairColor`, pushed darker/dirtier via `HAIR_MASS_HEX`.
- Female variants get a longer curtain (0.34 vs 0.24).

### 2. Beard volume for male hunters (`garments.ts:addBeard`)
- A coarse ragged wedge hanging off the lower jaw (not a hipster chin-strap),
  flattened against the jaw, hem torn. Skipped for females. Neanderthal beard is
  longer (0.17 vs 0.14). Tuned low/forward so eyes-nose-cheeks stay visible.

### 3. Grime / weathering skin pass (`garments.ts:restyle`)
- Skin color ×0.84 brightness, then lerped 22% toward grey (desaturate), roughness
  +0.25, metalness 0. Reads as weathered/ash-smeared, not salon-clean.

### 4. Clothes-shaped clothes → BULK + ASYMMETRY (`garments.ts:dressAvatar`)
- Hide tones darkened/desaturated (`HIDE_TONE`) — no more clean tan fabric.
- Chest/back wrap is now WIDER than the body (`shoulderW*0.98..1.12`) with a
  `raggedHem` so the silhouette is broad + shaggy, not body-tight.
- Heavy fur mantle slung over the RIGHT shoulder + a diagonal drape across the
  torso (tilted `rotateZ(0.22)`) → asymmetric. Plus a hide bundle/pack on the back.
- Loincloth replaced by a LAYERED hide skirt: thick hip band + 6 staggered ragged
  flaps (front/back/sides at different lengths) → torn-hide-strips read, not shorts.
- Leg wraps thickened (0.062→0.082), forearm wraps thickened (0.047→0.058).

### 5. Bolder asymmetric warpaint (`garment-textures.ts:warpaintTexture`)
- 64px 3-stripe decal → 128px bold smear band across the eyes + 3 cheek slashes
  biased to one side + a single opposite brow slash. Decal enlarged 0.1→0.15 and a
  second daub added across the chest hide. ochre = ruddy red, ash = bone-grey.

### 6. Baked forward ready-lean posture (`realistic-avatar.ts:poseStance`)
- New per-frame bone overlay (runs before poseLook, same world-axis technique as
  the throw overlay): lower spine tips forward, neck+head over-counter so the face
  tips UP into the light — the hunched-but-watchful hunter read. `stoop` = 0.16 rad
  for neanderthal, 0.07 for sapiens.

### 7. Neanderthal vs sapiens reads different at a glance (`realistic-avatar.ts`)
- Neanderthal breadth pushed: scale.x ×1.22 (was 1.12), z ×1.14 (was 1.08), y ×0.97
  (squatter / shorter shins). Combined with the heavier stoop + longer beard, the
  two species are now unmistakably distinct side by side.

## Budget / perf (verified)
- **Tris:** bare RPM body 11,129 → dressed 13,081 = **+1,952 tris (+18%)**, under the
  +30% ceiling.
- **FPS:** 120 fps with 4 avatars on screen (idle + run), well over the 55 floor.
- **Console:** clean except the known-harmless favicon 404 (FACTS.md).
- **tsc:** all owned files clean. **vite build:** exit 0.

## API compatibility (unchanged — drop-in for remote-avatar / char-preview)
`RealisticAvatar` public surface is identical to `Caveman`: constructor(appearance),
`group`, `appearance`, `eyeHeight`, `height`, static `EYE_HEIGHT`/`THROW_DURATION`,
`setLook(yaw,pitch)`, `update(dt,time,anim,speed01)`, plus the extra `.ready` promise
and `onAfterUpdate` species-morph hook (additive, non-breaking). Visibility is still
controlled by callers via `.group.visible`. No integration changes required — the
swap done by integrator-3 (`RemoteAvatar = RealisticAvatar`, `setAvatarCtor` for the
prod lobby preview) continues to work as-is.

## File-split note for future editors
`garments.ts` now imports geometry helpers from `garment-geo.ts`, textures/materials
from `garment-textures.ts`, and **re-exports** `addFurShells`/`addHeadCharacter` from
`garment-morph.ts` so `species-morph.ts`'s `import { ... } from './garments'` is
unchanged. If you add a garment, put the geometry helper in `garment-geo.ts`, the
canvas texture in `garment-textures.ts`, and the assembly in `garments.ts`.

## Evidence (verification/avatar-identity/)
- BEFORE: `before-idle.png`, `before-run.png`, `before-neander.png` — tan-T-shirt teens.
- AFTER:  `after-idle.png`, `after-run.png`, `after-close.png` — bearded hide-clad hunters.
- Species proof: `neander-vs-sapiens.png` — sapiens (lean/tall) beside neanderthal
  (broad/stocky/heavier beard) reads clearly different.
- Iteration trail: `exp01..exp05-*.png`.
- Screenshot driver: `tests/shoot-avatar.ts` (port 5389; `bun tests/shoot-avatar.ts
  <out> [idle|walk|run] [lineup|close|neander|pair]`). Demo hook: `window.__shootAnim`
  in `avatar-demo.ts` holds a fixed pose for clean compares.

## Gaps / follow-ups
- The demo dais lighting is firelit-from-front; in-game lighting differs, so judge the
  face read in-world too. I added a small `faceFill` light to the demo only for
  evaluability — it does NOT ship (demo file).
- Warpaint face decal is a flat camera-facing-ish card; at sharp side angles it can
  thin out. Acceptable at gameplay distance; could become a curved shell if it ever
  reads wrong in first-person mirror/lobby close-ups.
- Hair/beard are head-bone-rigid (no secondary motion). Fine for a stiff matted mass;
  if jiggle is ever wanted it would need a cheap spring in `update()`.
