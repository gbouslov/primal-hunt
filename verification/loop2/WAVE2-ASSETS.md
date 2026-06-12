# Wave 2 CC0 Asset Report

Generated: 2026-06-11

## Staged Assets

| File | Size | Tris | License | Attribution | Intended Use |
|------|------|------|---------|-------------|--------------|
| `public/assets/models/wave2/rocks_ground_01.glb` | 2,547 KB | 3,965 | CC0 | [Poly Haven – rocks_ground_01](https://polyhaven.com/a/rocks_ground_01) | Ground scatter clusters; drop-instanced on terrain mid/far layer |
| `public/assets/models/wave2/bark_debris_01.glb` | 3,164 KB | 7,676 | CC0 | [Poly Haven – bark_debris_01](https://polyhaven.com/a/bark_debris_01) | Forest-floor litter; sparse scatter near tree bases |
| `public/assets/textures/wave2/ice001/Ice001_1K_Color.jpg` | 1,034 KB | — | CC0 | [ambientCG – Ice001](https://ambientcg.com/view?id=Ice001) | Lake surface variation — ice diffuse |
| `public/assets/textures/wave2/ice001/Ice001_1K_NormalGL.jpg` | 1,140 KB | — | CC0 | [ambientCG – Ice001](https://ambientcg.com/view?id=Ice001) | Lake surface variation — ice normal (GL convention) |
| `public/assets/textures/wave2/ice001/Ice001_1K_Roughness.jpg` | 457 KB | — | CC0 | [ambientCG – Ice001](https://ambientcg.com/view?id=Ice001) | Lake surface variation — ice roughness |
| `public/assets/textures/wave2/ice004/Ice004_1K_Color.jpg` | 1,019 KB | — | CC0 | [ambientCG – Ice004](https://ambientcg.com/view?id=Ice004) | Lake surface variation — cracked/fractured ice diffuse |
| `public/assets/textures/wave2/ice004/Ice004_1K_NormalGL.jpg` | 1,147 KB | — | CC0 | [ambientCG – Ice004](https://ambientcg.com/view?id=Ice004) | Lake surface variation — cracked ice normal |
| `public/assets/textures/wave2/ice004/Ice004_1K_Roughness.jpg` | 467 KB | — | CC0 | [ambientCG – Ice004](https://ambientcg.com/view?id=Ice004) | Lake surface variation — cracked ice roughness |

**Total staged: 10.97 MB** (budget: 30 MB)

## Processing Notes

### Poly Haven Models
- Source API: `https://api.polyhaven.com/files/<id>` with `User-Agent: primal-hunt/1.0`
- Downloaded at 1k GLTF resolution; bin files and texture includes preserved under `/tmp/ph-asset-sources/<id>/`
- Compressed with `bunx gltfpack -si 0.04 -sa -c`:
  - `rocks_ground_01`: 107,390 tris → 3,965 tris (3.7% ratio, within 3–8k target)
  - `bark_debris_01`: 193,406 tris → 7,676 tris (4.0% ratio, within 3–8k target)
- Both GLBs use `EXT_meshopt_compression` + `KHR_mesh_quantization`; textures embedded (no external URIs)
- Raw sources moved to `/tmp/ph-asset-sources/` per spec

### ambientCG Ice Textures
- Downloaded via `https://ambientcg.com/get?file=Ice001_1K-JPG.zip` (302 → 200)
- Kept: `_Color.jpg` (diffuse), `_NormalGL.jpg` (normal, GL convention), `_Roughness.jpg`
- Discarded: `_Displacement.jpg`, `_NormalDX.jpg`, `.blend`, `.mtlx`, `.tres`, `.usdc`
- Note: ambientCG calls diffuse "Color" — rename to `diff` convention if consuming code needs it

## Rejected Assets

### Kenney Nature Kit — ALL pine/conifer/stump/log models — REJECT

**Reason: Fundamental art-direction conflict**

All 36 Kenney nature-kit GLTF models inspected are **flat-color, no-texture, ultra-low-poly** — the defining Kenney aesthetic. Specific measurements:

| Model | Tris | Textures | Verdict |
|-------|------|----------|---------|
| `tree_pineTallA.glb` | 78 | 0 (flat color) | REJECT |
| `tree_pineTallA_detailed.glb` | 134 | 0 (flat color) | REJECT |
| `tree_pineDefaultA.glb` | 230 | 0 (flat color) | REJECT |
| `tree_cone.glb` | 132 | 0 (flat color) | REJECT |
| `stump_old.glb` | 120 | 0 (flat color) | REJECT |
| `stump_roundDetailed.glb` | 96 | 0 (flat color) | REJECT |
| `log.glb` | 200 | 0 (flat color) | REJECT |
| `log_stack.glb` | 184 | 0 (flat color) | REJECT |

**ART-DIRECTION.md violation:** "Anti-patterns (instant fail) — Geometry that reads as primitives (visible box edges, perfect cones/cylinders)." Kenney pine trees are literal layered-disc cone primitives. Kenney stumps are cylinder primitives with flat top caps. At 78–230 tris with no texture, these read exactly as primitives under any lighting and directly contradict the "Valheim-grade ATMOSPHERE on painterly procedural assets" north star.

**The right pine silhouette** for this project comes from the existing procedural tree system (see `INTEGRATION-trees.md`) which generates layered branch tiers with vertex noise. Kenney's geometry would regress that work.

**Source URL confirmed:** `https://kenney.nl/media/pages/assets/nature-kit/37ac38a37b-1677698939/kenney_nature-kit.zip` (HTTP 200, 10.5 MB, application/zip). Download was valid — the rejection is aesthetic, not technical.

## Attribution Lines (copy-paste ready)

```
rocks_ground_01: "Rocks Ground 01" (polyhaven.com/a/rocks_ground_01) by Poly Haven — CC0
bark_debris_01:  "Bark Debris 01"  (polyhaven.com/a/bark_debris_01)  by Poly Haven — CC0
Ice001:          "Ice 001"         (ambientcg.com/view?id=Ice001)     by ambientCG   — CC0
Ice004:          "Ice 004"         (ambientcg.com/view?id=Ice004)     by ambientCG   — CC0
```
