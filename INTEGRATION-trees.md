# INTEGRATION — ez-tree taiga pines (2026-06-11)

## What shipped

- `src/world/trees.ts` — generates 5 pine variants at startup via `@dgreenheck/ez-tree@1.1.0`
  (`loadPreset('Pine Medium')` + per-variant overrides), extracts `branchesMesh` / `leavesMesh`
  geometry, rebuilds materials as `MeshStandardMaterial`.
- `src/world/vegetation.ts` — places ~1100 trees with the ORIGINAL rules (height band 2-58,
  slope < 0.5, 30 m camp-clearing exclusion, `mulberry32(WORLD_SEED+1)` determinism) into one
  `InstancedMesh` per variant per part (10 draw calls). Boulders + dry-grass tufts unchanged.

## Variants (measured, headless bun run)

| Variant | Height | Branch tris | Leaf tris | Total |
|---|---|---|---|---|
| pine-small | 6 m | 528 | 672 | 1200 |
| pine-mid | 8.5 m | 636 | 840 | 1476 |
| pine-tall | 11 m | 744 | 1152 | 1896 |
| pine-giant | 14 m | 852 | 1344 | 2196 |
| pine-leaning | 9.5 m | 492 | 528 | 1020 |

Avg 1558 tris/tree → **~1.71 M scene tris at 1100 trees** (budget ≤ 3 M). All 5 variants
generate in **~48 ms** (budget 2 s; guard in `generateTreeVariants` drops to 4 variants if
generation ever exceeds 1.5 s).

## API differences vs ASSETS.md §2 snippet

ASSETS.md was accurate. Additional findings while integrating:

- `Tree extends THREE.Group` and exposes `branchesMesh` / `leavesMesh` directly — no traverse
  needed to find the two meshes.
- Materials are `MeshPhongMaterial`. The build also assigns `roughnessMap` onto the Phong
  branch material (Phong ignores it); we lift it onto our `MeshStandardMaterial` where it works.
- Bark/leaf textures are **base64 data-URIs inlined in the JS bundle** — no fetch, works under
  Vite with zero config. Browser-only module-scope texture load confirmed (node/bun needs a
  3-line `document.createElementNS` stub; used only for the headless tri-count test).
- The stock leaf material injects a **wind shader via `onBeforeCompile`** driven by a `uTime`
  uniform that only animates if `tree.update(t)` is called. We intentionally drop it: fresh
  `MeshStandardMaterial` reuses the leaf map without the shader (static trees, cheaper, no
  per-frame uniform plumbing across 10 instanced meshes).
- `aoMap` on ez-tree geometry needs `texture.channel = 0` under three r184 (geometry has only
  the base `uv` attribute; aoMap defaults to channel 1).
- `branch.sections` = lengthwise subdivisions, `branch.segments` = radial sides (per-level
  dicts 0-3). `levels: 1` (preset default for pines) = trunk + one branch level, needles on the
  branches.

## Winter look

- Leaf tint `#4a5a40` and snow dusting are baked as **vertex colors** on the leaf geometry
  (one attribute, no second material/pass): bottom of canopy = tint, top 45% lerps up to 60%
  toward `#dce6ec`. `leafMat.vertexColors = true`, `leafMat.color` stays white.
- Bark tinted `0x8a7a66` (dead-winter grey) via `options.bark.tint`.
- Per-instance grayscale shade jitter (0.82-1.0) via `setColorAt` on both parts.
- Per-variant lean via `branch.force.direction.x` + per-instance random tilt ≤ ~3.4°.

## Shadows / toggles

- Branch instances: `castShadow = true`, `receiveShadow = true`.
- Leaf instances: `castShadow = LEAVES_CAST_SHADOW` (exported const in `src/world/trees.ts`,
  **default `true`**) — orchestrator flips to `false` if fps measurement demands it. Leaf
  shadows are alpha-tested automatically (three's shadow depth material honors
  `material.alphaTest` + `map`).
- `receiveShadow = true` on leaves.

## Verification

- `bunx tsc --noEmit` — clean.
- Headless generation test (bun + DOM stub): 5 variants, tri counts above, leaf material
  confirmed `alphaTest=0.5`, `DoubleSide`, `vertexColors=true`, snow color attribute present.
- NOT yet verified in-browser (builder doesn't verify own work) — verifier should screenshot
  and check fps per RUBRIC.md.
