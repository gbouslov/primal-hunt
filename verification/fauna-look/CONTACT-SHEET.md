# FAUNA visual-fidelity pass — before/after

Harness: `bun tests/fauna-look-shot.ts [outdir]` on /fauna.html :5407 (static build,
no HMR). Per species: hero 3/4, side silhouette, front. Plus 4-up `lineup`.
Tri counts: `__fauna.tris()`. e2e: `bun tests/e2e.ts` 24/24, MP 82/83 fps.

## What fixed the "toy" read (per species)

- **MEGALOCEROS** — antlers were two horizontal ping-pong PADDLES facing up/out.
  Rebuilt: beam now sweeps OUT + BACK (−z), palms are broad raked-back shovels with
  curved finger-tines fanning off the trailing edge → majestic from side AND front.
  Body: added shoulder HUMP + sloped back + swollen haunch to the torso loft (was a
  smooth egg), soft dark dorsal mantle, paler belly/rump two-tone, throat ruff.
- **WOLF** — the neck ruff rendered as a speckly cauliflower BALL. Rewrote `addRuff`
  (dense hanging vertical strands, tighter shells, gentle alphaTest ramp, per-shell
  sag) → reads as a thick predator mane + shoulder cape. Bushier brush tail.
- **SNOW HARE** — was DARK BROWN (missing vertex-color attribute → near-black under
  the coat's vertexColors material). Baked white-with-grey-undertone tints, black ear
  tips, pink nose, bigger dark eyes, compact crouch → a cute white winter hare.
- **BISON** — already strong; the shared `addRuff` fix de-cauliflowered the hump
  mantle + chin beard so they read as shaggy dark fur.
- **SHARED (all coat species)** — `makeCoat` now value-bands by world-up (under-volumes
  darker, back/top lifted), adds a warm fresnel rim, and dusts cool snow on up-facing
  surfaces. Kills the flat single-color surfaces. Per-vertex, no new uniforms →
  instancing-safe, shared compiled program (`faunaCoat` cache key).

## Tri counts (`__fauna.tris()`), before → after this pass

| species | before | after | note |
|---------|--------|-------|------|
| deer    | 10154  | 5920  | loft 36×34→28×26, neck 26×22→20×18, palm/finger/leg res ↓ |
| wolf    | 7702   | 4558  | ruff shell res ↓, leg res ↓ |
| hare    | 2484   | 2484  | unchanged res (well under budget) |
| bison   | 8226   | 4810  | loft 24×24→22×20, ruff/leg res ↓ |

Still above the 4k aspirational target (smooth lofted bodies are the floor cost), but
cut 42% on the deer / 41% on the wolf / 42% on the bison vs. the pre-pass geometry.
24-fauna scene runs 82/83 fps in MP e2e (≥55 floor).

## Contracts preserved
Gait/death pivot structure UNTOUCHED — only geometry (stations, materials, child
meshes under the same body/neck/head/leg groups the poses drive) changed. Death gallery
(`tests/fauna-aaa-verify.ts`) confirms all four still buckle + roll onto the flank, and
the deer's new antler palm/fingers fold to rest on the ground. AnimalWire 7-tuple
untouched; e2e MP m0-divergence 0.1m (wire intact).
