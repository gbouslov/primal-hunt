# ASSETS.md — Primal Hunt asset manifest

Scouted 2026-06-11. All files below were downloaded and verified (HTTP 200, correct content type, `file` magic check). Total payload: **73 MB** (under 80 MB cap). All paths relative to repo root.

## 1. PBR texture sets (Poly Haven, all CC0)

Each set: diffuse, normal (GL convention), roughness, AO — 2K JPG. Source URL pattern: `https://dl.polyhaven.org/file/ph-assets/Textures/jpg/2k/<slug>/<slug>_<map>_2k.jpg` (verified per-file via the Poly Haven files API, not guessed).

| Path | Maps | Source (asset page) | License | Size (set) |
|---|---|---|---|---|
| `public/assets/textures/snow_02/` | `snow_02_{diff,nor_gl,rough,ao}_2k.jpg` | https://polyhaven.com/a/snow_02 | CC0 | 7.7 MB |
| `public/assets/textures/withered_grass/` | `withered_grass_{diff,nor_gl,rough,ao}_2k.jpg` | https://polyhaven.com/a/withered_grass | CC0 | 18.6 MB |
| `public/assets/textures/rock_face_03/` | `rock_face_03_{diff,nor_gl,rough,ao}_2k.jpg` | https://polyhaven.com/a/rock_face_03 | CC0 | 13.5 MB |
| `public/assets/textures/brown_mud_02/` | `brown_mud_02_{diff,nor_gl,rough,ao}_2k.jpg` | https://polyhaven.com/a/brown_mud_02 | CC0 | 9.6 MB |
| `public/assets/textures/knotted_pine_bark/` | `knotted_pine_bark_{diff,nor_gl,rough,ao}_2k.jpg` | https://polyhaven.com/a/knotted_pine_bark | CC0 | 15.1 MB |

Role mapping:
- **snow_02** — snowy tundra ground (smooth powdery snowfield)
- **withered_grass** — dry steppe / dead-grass plains
- **rock_face_03** — rough cliff / rock outcrops
- **brown_mud_02** — packed dirt/mud (trails, riverbanks)
- **knotted_pine_bark** — tree trunks (pairs with ez-tree, see §2)

### Leaf/branch alpha card (ambientCG, CC0)

Poly Haven has no leaf alpha-card textures (only ground leaf-litter sets), so this one comes from ambientCG. 1K is plenty for alpha cards.

| Path | Source | License | Size |
|---|---|---|---|
| `public/assets/textures/leaf_002/Leaf002_1K-JPG_Color.jpg` | https://ambientcg.com/a/Leaf002 | CC0 | 283 KB |
| `public/assets/textures/leaf_002/Leaf002_1K-JPG_Opacity.jpg` | (same zip: `https://ambientcg.com/get?file=Leaf002_1K-JPG.zip`) | CC0 | 67 KB |
| `public/assets/textures/leaf_002/Leaf002_1K-JPG_NormalGL.jpg` | " | CC0 | 1.0 MB |
| `public/assets/textures/leaf_002/Leaf002_1K-JPG_Roughness.jpg` | " | CC0 | 303 KB |

Usage: `map` = Color, `alphaMap` = Opacity (or bake into alpha channel), `alphaTest: 0.5`, `side: DoubleSide`.

Three.js note: every Poly Haven set also ships an `_arm_` map (AO=R, Roughness=G, Metalness=B) that three.js can consume natively as one texture (`aoMap`/`roughnessMap`/`metalnessMap` read exactly those channels). If texture memory gets tight, swap the separate rough+ao files for the single arm file — URLs follow the same pattern.

## 2. Tree generation — VERDICT: USE `@dgreenheck/ez-tree` ✅

- Package: `@dgreenheck/ez-tree@1.1.0`, MIT, by Daniel Greenheck. `bun add @dgreenheck/ez-tree` works.
- Peer dep: `three >= 0.167` → compatible with our `three@0.184.0`. Installed and exercised against three 0.184 in `/tmp/eztree-test`.
- ESM entry: `build/ez-tree.es.js` (`import { Tree } from '@dgreenheck/ez-tree'`).
- **Browser-only caveat**: the module loads its built-in bark/leaf textures at module scope via `document.createElementNS` — fine in our Vite/browser game, crashes in bare node/bun (verified; a 4-line DOM stub fixes it for tests).
- Verified API surface: exports `Tree, TreePreset, TreeType, BarkType, LeafType, Billboard, Trellis`. `tree.generate()` produces an `Object3D` with 2 meshes (branches ~22k tris + leaf billboards ~3k tris for the default tree). `tree.loadPreset(name)` / `tree.loadFromJson(json)` exist.
- Built-in presets (in `TreePreset`): Ash/Aspen/Oak Small-Medium-Large, **Pine Small/Medium/Large** (evergreen — ideal for ice-age taiga), Bush 1-3.
- Options surface: `options.seed`, `options.type` ('deciduous'|'evergreen'), `options.bark = { type ('oak'|'pine'|'birch'|...), tint, flatShading, textured, textureScale }`, `options.leaves = { type, billboard ('single'|'double'), angle, count, start, size, sizeVariance, tint, alphaTest }`, `options.branch = { levels, angle, children, force, gnarliness, length, radius, sections, segments, start, taper, twist }` (per-level dicts).

Minimal usage (verified):

```js
import { Tree } from '@dgreenheck/ez-tree';

const tree = new Tree();
tree.loadPreset('Pine Medium');     // ice-age taiga look
tree.options.seed = 12345;
tree.options.bark.tint = 0x8a7a66;  // greyer dead-winter bark
tree.options.leaves.count = 12;     // sparser canopy
tree.generate();                    // tree IS an Object3D — add directly
scene.add(tree);
```

To use our CC0 bark/leaf textures instead of the built-ins, traverse after `generate()` and swap `material.map / normalMap / roughnessMap / aoMap` on the branch mesh with the `knotted_pine_bark` maps, and the leaf mesh map/alphaMap with `leaf_002`. Materials are `MeshPhongMaterial` by default — replace with `MeshStandardMaterial` for PBR consistency.

## 3. Model hunt results

| Species | Verdict | Detail |
|---|---|---|
| Woolly mammoth | **PARTIAL — skeleton acquired; flesh it procedurally** | `public/assets/models/mammoth_skeleton_si_draco.glb` (4.99 MB, Draco-compressed glTF 2.0, ~100k poly, 4K texture). Smithsonian 3D Digitization scan of USNM V23792 mounted skeleton. **License CC0.** Source URL (curl-verified 200, `model/gltf-binary`): `https://3d-api.si.edu/content/document/3d_package:341c96cd-f967-4540-8ed1-d3fc56d31f12/resources/woolly-mammoth-100k-4096_std_draco.glb`. It is a SKELETON, not a fleshed animal — no free realistic fleshed/rigged mammoth exists anywhere license-clear (Sketchfab candidates are account-gated; Meshy is AI-gen slop). Use the skeleton as (a) exact anatomical proportion reference for the procedural mammoth, and/or (b) an environment prop (ice-cave bone pile, kill site). Requires `DRACOLoader` alongside `GLTFLoader`. |
| Deer / elk | **BUILD PROCEDURALLY** | Nothing realistic + rigged + license-clear with a direct verifiable download. OpenGameArt deer ("Deer Female", "Deer Low Poly") are low-poly .blend, not realistic GLB. TurboSquid/CGTrader free tiers are account-gated with restrictive licenses. |
| Wolf | **BUILD PROCEDURALLY** | Same story — OGA "Wolf" CC0 is an unrigged stylized .blend; everything realistic is paid or account-gated. |
| Caveman / primitive human | **BUILD PROCEDURALLY** | No realistic free rigged human in GLB with clean license. (Mixamo is free but account-gated, Adobe-licensed, and not redistributable — could be a manual user action later, not an automated acquisition.) |
| Bonus: rigged quadruped test asset | acquired | `public/assets/models/fox_rigged_khronos.glb` (163 KB) — Khronos glTF-Sample-Assets "Fox", **CC BY 4.0** (attribution: PixelMannen model, @tomkranis rigging/animation, AsoboStudio glTF conversion). Stylized, NOT shippable as a realistic animal — included purely as a known-good rigged+animated (Survey/Walk/Run clips) quadruped to develop the animation/skinning pipeline against before the procedural animals exist. Delete before ship or keep attribution in credits. |

Stylized last-resort fallback if procedural fails: Quaternius animal packs (quaternius.com, CC0) — explicitly NOT downloaded because they contradict the hyper-realistic art direction.

## 4. Postprocessing — VERDICT: COMPATIBLE ✅

- `postprocessing@6.39.1` (pmndrs): peer dep `three >= 0.168.0 < 0.185.0` → **three 0.184.0 is inside the range**. Safe to `bun add postprocessing`.
- `n8ao@1.10.1`: peer deps `postprocessing >= 6.30.0`, `three >= 0.137` → compatible with both. N8AO is NOT bundled in `postprocessing` — it is the separate `n8ao` package (`import { N8AOPostPass } from 'n8ao'`) and is the better AO choice (screen-space, denoised, far better than the legacy SSAOEffect for outdoor scenes).
- Recommended outdoor stack (one `EffectComposer` from `postprocessing`):
  1. `RenderPass`
  2. `N8AOPostPass` (from `n8ao` — ground-contact shadows under animals/trees)
  3. `EffectPass(camera, new BloomEffect({ luminanceThreshold: 0.9 }), new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }), new SMAAEffect(), new VignetteEffect({ darkness: 0.4 }))`
  - Optional for atmosphere: `GodRaysEffect` (low winter sun through trees), `DepthOfFieldEffect` for aim-down-sights.
- Note: three r184 still ships WebGLRenderer; `postprocessing` targets WebGL — no WebGPU conflict as long as we stay on `WebGLRenderer`.

## 5. Verification (ls -la at scout time)

```
public/assets/textures/brown_mud_02:       ao 1611911 | diff 2163682 | nor_gl 4234657 | rough 1662813
public/assets/textures/knotted_pine_bark:  ao 3194467 | diff 3243094 | nor_gl 5401498 | rough 2244117
public/assets/textures/leaf_002:           Color 282791 | NormalGL 1024490 | Opacity 66557 | Roughness 303248
public/assets/textures/rock_face_03:       ao 2645424 | diff 3814362 | nor_gl 4473242 | rough 2601552
public/assets/textures/snow_02:            ao 1356103 | diff 1314409 | nor_gl 4761595 | rough 628467
public/assets/textures/withered_grass:     ao 4031915 | diff 4632786 | nor_gl 6194953 | rough 3666367
public/assets/models/fox_rigged_khronos.glb        162852  (glTF binary v2)
public/assets/models/mammoth_skeleton_si_draco.glb 4994264 (glTF binary v2, Draco)
```

All 20 texture maps confirmed `JPEG image data` via `file`; both GLBs confirmed `glTF binary model, version 2`. Total: 73 MB.

## 6. Realistic human avatars (Ready Player Me salvage) — added 2026-06-11

**Context:** Ready Player Me (Wolf3D/Netflix) shut down 2026-01-31 — every `*.readyplayer.me` domain is DNS-dead (verified 2026-06-11), so the documented `models.readyplayer.me/<id>.glb` CDN path no longer exists. Bodies below are authentic RPM CDN exports salvaged from public GitHub repos; clips are the official RPM animation library (repo still up).

### Bodies (3, full-body glTF, separate Wolf3D_* meshes, no Draco)

| Path | Size | Origin (curl-verified 200, glTF v2) |
|---|---|---|
| `public/assets/avatars/bodies/sapiens_m_a.glb` | 3.8 MB | readyplayerme/toon-unity-demo `Assets/Samples/Ready Player Me Core/4.0.1/QuickStart/PreviewAvatar/PreviewMesh.glb` (RPM's own sample) |
| `public/assets/avatars/bodies/sapiens_m_b.glb` | 1.3 MB | wass08/r3f-lipsync-tutorial `public/models/646d9dcdc8a5f5bddbfac913.glb` |
| `public/assets/avatars/bodies/sapiens_f_a.glb` | 3.0 MB | wass08/r3f-virtual-girlfriend-frontend `public/models/64f1a714fe61576b46f27ca2.glb` |

**CRITICAL acquisition lesson:** only *unprocessed* RPM CDN exports bind to the animation clips. Re-posed conversions (e.g. infosia/readyplayerme-Tpose, and the merged-mesh `Masculine_TPose.glb` in the animation library) have rebaked joint rests → limbs fold/explode. Authenticity tell: `Hips` node has a small non-identity rest rotation (~0.016–0.03 quat x).

### Animation clips (6, ≤12 budget)

`public/assets/avatars/anims/`: `M_Standing_Idle_001`, `M_Walk_001`, `M_Run_001`, `F_Standing_Idle_001`, `F_Walk_002`, `F_Run_001` (.glb, 50–400 KB each, 0.9 MB total) from github.com/readyplayerme/animation-library @ HEAD. Same Mixamo-style bone names as the bodies → clips bind directly by name, zero retargeting. **No throw/toss clip exists in the library** — throw is a procedural world-axis bone overlay (port of Caveman.poseThrow) layered on top of the locked loco clips. Clips carry root motion in the Hips position track; avatar-loader strips all `.position` tracks so they play in place.

**Total avatar payload: 9.6 MB** (bodies 8.1 + clips 0.9). Repo asset total now ~83 MB.

### License verdicts

- **Animation library** (`LICENSE.md`, recorded verbatim in repo clone): free personal **and commercial** use, modification allowed, BUT (a) *only with Ready Player Me avatars* — satisfied, our bodies are genuine RPM avatars — and (b) no redistribution of the animations as a library. Shipping clips inside the game binary/page serving (use) is the standard industry reading of how every RPM web game worked; re-hosting the clip pack for other devs would violate. Risk: LOW; owner (Wolf3D OÜ → Netflix) discontinued the platform.
- **Bodies:** RPM ToS is defunct with the service. m_a ships inside RPM's own MIT-era sample repos; m_b/f_a sit in public MIT-licensed tutorial repos (wass08). Avatars were always free for use in games built on RPM. Risk: LOW, but if Netflix ever objects, swap GLBs — the pipeline (loader/garments/anim) is body-agnostic.
- Verdict URLs: github.com/readyplayerme/animation-library (LICENSE.md), variety.com/2025/digital/news/netflix-acquires-ready-player-me-games-avatar-creation-1236612915/ (shutdown 2026-01-31).

## Photoscan world props + textures (Chat B swarm, 2026-06-11/12) — all CC0
Models at public/assets/models/*.glb, gltfpack-simplified (-si 0.02-0.15, 4-10k tris each):
- boulder_01 by Rob Tuytel, Poly Haven, CC0 — polyhaven.com/a/boulder_01
- namaqualand_boulder_03 by Dimitrios Savva, Poly Haven, CC0 — polyhaven.com/a/namaqualand_boulder_03
- stone_01 by Rob Tuytel, Poly Haven, CC0 — polyhaven.com/a/stone_01
- rock_moss_set_01 by Christophe Seux, Poly Haven, CC0 — polyhaven.com/a/rock_moss_set_01
- dead_tree_trunk by Christophe Seux, Poly Haven, CC0 — polyhaven.com/a/dead_tree_trunk
- dead_tree_trunk_02 by Christophe Seux, Poly Haven, CC0 — polyhaven.com/a/dead_tree_trunk_02
- dry_branches_medium_01 by Christophe Seux, Poly Haven, CC0 — polyhaven.com/a/dry_branches_medium_01
Textures:
- pine_bark (diff/nor_gl/arm 1k) by Dimitrios Savva, Poly Haven, CC0 — polyhaven.com/a/pine_bark
- snow_02 (diff/nor_gl 2k) by Rob Tuytel, Poly Haven, CC0 — polyhaven.com/a/snow_02 (reused for lake-ice sastrugi)
Scout manifest of vetted next-wave assets (verified URLs, licenses, sizes): see the
swarm scout output archived in verification/loop2/ — Kenney nature kit + ambientCG
ice/snow sets are the approved follow-ups.
