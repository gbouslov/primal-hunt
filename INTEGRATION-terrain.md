# INTEGRATION — terrain PBR splat material + water / debris / camp

Owner files: `src/world/terrain.ts`, `src/world/terrain-material.ts`,
`src/world/water.ts`, `src/world/debris.ts`, `src/world/camp.ts`.
Public API unchanged: `new Terrain()`, `terrain.mesh`, `terrain.height(x,z)`,
`terrain.slope(x,z)`, `WORLD_SIZE`.

## main.ts integration (integrator-owned — NOT yet applied)

```ts
import { IceWater } from './world/water';
import { Debris } from './world/debris';
import { Camp } from './world/camp';

// after `engine.scene.add(terrain.mesh)` (main.ts ~line 33):
new IceWater(engine.scene, terrain, engine.renderer); // static, no update()
new Debris(engine.scene, terrain);                    // static, no update()
const camp = new Camp(engine.scene, terrain);

// inside the `world` frame callback (main.ts ~line 128):
camp.update(dt); // ember flicker (PointLight + emissive), ~free
```

Notes for the integrator:
- `IceWater` needs the renderer (bakes a small sky PMREM for ice gloss). Its sun
  params mirror SkySystem's defaults — if the atmosphere agent retunes the sky,
  update `skyEnv()` in water.ts to match.
- The two ice sheets sit at y 0.43 ({-36,322}, 126×66 m) and y 4.68 ({294,46},
  74×138 m). Collision stays terrain-based: max wade depth ~1.2 m (visual wading
  through shallow ice is accepted v1 behavior, documented in water.ts).
- `Debris` keeps a 16 m clearing around the camp at {0,8}; bones + 2 ribcages
  cluster at the wolf den {80,380}, antler sheds at the deer grounds {-260,140}.
  All placement is `mulberry32(WORLD_SEED+7)`-deterministic — identical on every
  peer, no net sync needed.
- `Camp` fire is at {3,8} (never on the {0,8} respawn point). The PointLight
  (intensity ~14, range 18) is the only dynamic light — budget-checked.

## Standalone preview (verification)

`/world2.html?view=spawn|river|debris|camp` (src/dev/world2-demo.ts) — terrain +
SkySystem + IceWater + Debris + Camp from static FP-height cameras, keys 1-4
switch views, fps in the corner and via `window.__world2.fps()`. Screenshots:
`verification/p1/terrain2-{spawn,river,debris,camp}.png` — all 120 fps @1280×800.

## What changed

1. **Heightfield base lift (+10 m).** `height()` previously returned negative
   values across the whole valley floor (h(0,0) ≈ -1.16), so vegetation systems
   that reject placement below h≈1-2 left the playable area barren. `BASE_LIFT = 10`
   in `terrain.ts` lifts everything uniformly; valley floor now lands ~7-13 m.
   Snowline (52-78 m + noise) and all slope bands are unchanged — they were
   designed assuming a positive floor. Anything that cached old heights must
   re-query `terrain.height()`.
2. **4-way PBR texture splat** replacing the flat vertex-color look:
   - `withered_grass` — steppe base
   - `rock_face_03` — slopes (smoothstep 0.35→0.75 on slope)
   - `snow_02` — high altitude (smoothstep 52+14·n → 78+14·n on height, killed
     on steep slopes) plus lowland noise patches (same logic as before)
   - `brown_mud_02` — valley-floor wet spots: noise pockets, h fade 12→20 m,
     killed above slope 0.25→0.45
   Weights are baked per-vertex into a `splat` vec4 BufferAttribute
   (x=grass, y=rock, z=snow, w=mud; sums to 1 by construction, renormalized
   defensively in the shader).
3. **Material** is still `MeshStandardMaterial` (lights / shadows / fog intact),
   customized via `onBeforeCompile`. The grass set rides the built-in
   `map` / `normalMap` / `roughnessMap` / `aoMap` slots so all defines and UV
   varyings exist; rock/snow/mud are 9 extra sampler uniforms.
4. **Vertex colors kept as macro tint** — the old `groundColor()` palette now
   multiplies the splat albedo at reduced influence:
   `albedo *= mix(1.0, vColor * 2.0, 0.35)`.

## Shader chunk replacements (three r184, verified against
`node_modules/three/src/renderers/shaders/ShaderChunk/`)

| Chunk | Replacement |
|---|---|
| vertex `common` | declares `vWorldPos`, `vSplat` varyings + `splat` attribute |
| vertex `fog_vertex` | appends: world pos, splat passthrough, and **overwrites `vMapUv` / `vNormalMapUv` / `vRoughnessMapUv` / `vAoMapUv` with `worldPos.xz / 6`** |
| fragment `common` | sampler uniforms + hash/value-noise + dual-scale helpers |
| `map_fragment` | normalized weights `phW`, scale-mix `phK`, 4-way dual-scale albedo blend |
| `color_fragment` | 35% macro tint instead of full `diffuseColor *= vColor` |
| `roughnessmap_fragment` | 4-way blend of packed RA textures (G channel); also computes `phAo` for the AO chunk |
| `normal_fragment_maps` | 4-way (dual-scale) tangent-space normal blend, `normalScale`, `tbn` transform |
| `aomap_fragment` | uses precomputed `phAo` (R channel blend) with `aoMapIntensity`; env specular-occlusion branch kept |

Locals (`phW`, `phK`, `phAo`) are shared across chunks — they are all inlined
into the same `main()` scope, in the order map → color → roughness → normal → ao.

Why world-space UVs are written in the **vertex** shader instead of computed in
the fragment: r184 builds the tangent frame with
`getTangentFrame(-vViewPosition, normal, vNormalMapUv)` (screen-space
derivatives of that exact varying), so hijacking the varying keeps the TBN
consistent with our sampling for free. The mesh's stretched 0..1 plane UVs are
never used.

## Anti-tiling

Each diffuse + normal texture is sampled at two scales — 1× (6 m tile) and
0.23× (~26 m tile, offset 0.37) — mixed by a value-noise field
(`smoothstep(0.25, 0.75, noise(worldXZ * 0.021))`, ~50 m patches). Repetition
of the 6 m tile is broken up by the large-scale variant wherever the noise is
high; the vertex-color macro tint adds a second, independent low-frequency
variation layer.

## Texture / sampler budget

- AO + roughness are **baked into one 1024² canvas texture per set**
  (R = AO, G = roughness — three's native ARM channel convention). Without
  packing the material needs 16 samplers + 1 shadow map = 17, which exceeds the
  WebGL2 guaranteed minimum of 16 fragment texture units (macOS ANGLE/Metal
  reports exactly 16). With packing: 12 splat samplers + shadow map = 13.
  Until the bake finishes (async, ~200 ms) the RA textures are a neutral 1×1
  (AO = 1, rough ≈ 0.92).
- Diffuse maps are `SRGBColorSpace`; normals and packed RA stay linear.
  All `RepeatWrapping`, `anisotropy = 8` (three clamps to device max).

## Cost (per terrain fragment)

- 20 texture samples: 8 albedo (4 mats × 2 scales) + 8 normal (4 × 2) +
  4 packed RA (single scale). Set `DUAL_SCALE_NORMALS = false` in
  `terrain-material.ts` to drop to 16 if a low-end GPU struggles — albedo
  dual-scaling hides most repetition on its own.
- GPU memory ≈ 180 MB (8 × 2K mipped RGBA + 4 × 1K packed). Swap the 2K JPGs
  for 1K to quarter this if needed.
- Measured impact must be verified by the verifier agent against the 55+ fps
  budget; the fragment cost is one fullscreen-ish layer of 20 fetches at
  1280×800 — well within desktop budget.

## Tunables (all in `src/world/terrain-material.ts` unless noted)

| Name | Default | Meaning |
|---|---|---|
| `UV_METERS` | 6 | world meters per texture tile (primary scale) |
| `SCALE2` | 0.23 | secondary anti-tiling UV multiplier (~26 m tile) |
| `SCALE2_OFFSET` | 0.37 | UV offset decorrelating the secondary scale |
| `SCALE_MIX_FREQ` | 0.021 | noise frequency (1/m) of the two-scale mix (~50 m patches) |
| `MACRO_TINT` | 0.35 | vertex-color macro tint influence (0 = pure textures) |
| `MACRO_NORM` | 2.0 | tint normalizer; raise to brighten tinted areas overall |
| `NORMAL_SCALE` | 1.35 | normal strength — tuned up for the low 14° sun; range 1.2-1.5 |
| `ANISOTROPY` | 8 | per-texture anisotropic filtering |
| `DUAL_SCALE_NORMALS` | true | false → 16 samples/fragment instead of 20 |
| `BASE_LIFT` (terrain.ts) | 10 | uniform height lift keeping valley floor positive |
| mud bands (terrain.ts `splatWeights`) | noise 0.58→0.74, h fade 12→20, slope kill 0.25→0.45 | wet-spot coverage |
| rock band | slope 0.35→0.75 | unchanged from vertex-color version |
| snowline | 52+14n → 78+14n m | unchanged from vertex-color version |

## Verification notes for the verifier agent

- Screenshot from 1.7 m eye height, ground 5-50 m away: no visible repeating
  pattern (anti-tiling), visible grain relief under the low sun (normals),
  rock on slopes / snow on peaks+patches / mud pockets in the flat valley.
- The splat attribute is consumed only by this material; depth/shadow passes
  ignore it (displacement is baked into geometry, terrain casts no shadows).
- `bunx tsc --noEmit` clean as of this change.
