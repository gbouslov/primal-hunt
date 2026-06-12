# REALISM-PLAN — hominins 15% → 80% AAA + 3rd-person POV

**Owner:** human-realism /loop session (started 2026-06-12). Lane: `src/entities/*avatar*`,
`src/entities/garment*`, `src/entities/skin*`, `src/entities/species-morph.ts`,
`src/player/third-person.ts` (NEW), `src/player/fp-rig.ts` (TP-hide only),
`public/assets/avatars/`. Integration into `main.ts` done by orchestrator, not subagents.

## Current state (verified 2026-06-12)
- Player is FIRST-PERSON only (fp-rig = arms + weapon viewmodel). **No 3rd-person cam.**
- Bodies = 3 RPM-salvaged **sapiens** GLBs (stylized, low-poly, HOLLOW under clothes).
- `species-morph.ts` fakes 5 hominins via group-scale + additive stoop + fur shells + brow/jaw.
- **Fidelity ≈ 30%** (stylized mobile-NPC tier). Confirmed via verification/evo/morph-lineup.png
  + verification/avatar-identity/neander-vs-sapiens.png — flat skin, low-poly painted leather.
- **Pipeline destroys PBR**: garments.ts sets `m.normalMap=null; m.roughnessMap=null`.
  Skin is flat MeshStandardMaterial, no SSS, no pore normals → reads "plastic toy".
- No Blender / MakeHuman / bpy locally → cannot author meshes; web GLB download IS allowed
  (8k directive, FACTS.md). Must hold 55+ fps @1280x800 (RUBRIC).

## Target: "80% realistic" = reads as a believable Ice-Age human at gameplay distance
Reference bar: Far Cry Primal Wenja / Ancestors: The Humankind Odyssey — NOT RDR2 face
pixel-peeping. Believable silhouette + PBR materials + skin SSS + real hair + good mocap.

## Leverage ladder (do in waves, cheapest-highest-ROI first)

### WAVE 1 — material+shader upgrade (no new mesh, ~30%→60%) [LAUNCHED]
- **A. Skin SSS** — NEW `src/entities/skin-material.ts`: upgrade Wolf3D_Body/Head skin to
  a MeshPhysicalMaterial w/ procedural pore normal + roughness variation + cheap translucency
  (wrap-light / back-scatter via onBeforeCompile, ref mattdesl gist). The single biggest
  "plastic→flesh" lever. Exposes `applySkin(root, tone)`.
- **B. PBR garments** — `src/entities/garment-textures.ts`: stop nulling maps; give hide/fur/
  leather real normal+roughness+AO (procedural canvas-derived or Poly Haven CC0). Grimy worn
  hide, not flat tan.
- **C. Base-mesh sourcing (research, no code)** — find a CC0 game-ready rigged human GLB
  (Meshy CC0 / Sketchfab CC0) w/ clean topology + 4K PBR skin + Mixamo-compatible bones, OR
  confirm RPM rigs stay and we only re-texture. Output: ASSET-SOURCING.md decision + dl URL.
- **D. 3rd-person module (NEW, standalone)** — `src/player/third-person.ts`: chase camera
  (spring-arm + terrain/obstacle collision), FP↔TP toggle state, local full-body
  RealisticAvatar spawn hook, drives body loco from movement. Built to wire with ~3 lines;
  orchestrator integrates into main.ts.

### WAVE 2 — geometry+hair (60%→75%)
- Swap RPM body → sourced CC0 base mesh if Wave-1C clears it; rebind species-morph + garments.
- Real hair: alpha-card hair for scalp/beard (replace fur-cap shell on head).
- Face detail per species: brow-ridge + jaw as normal-mapped morphs, not flat add-ons.

### WAVE 3 — polish to 80% (75%→80%)
- Per-species skin tone/texture variation (weathering, dirt, scars, warpaint as decals).
- Cloth/fur secondary motion (sway bones or vertex wind on pelts).
- Rim/key lighting tuned per scene; contact AO at feet; better foot IK on terrain.
- 3rd-person camera polish: aim-over-shoulder, collision easing, FOV kick, framing.

## Verification contract (every wave)
- Screenshots at 1280x800 to verification/realism/wave-N/ — lineup + per-species close-up
  + 3rd-person gameplay frame. Separate verifier agent (builders never verify own work).
- `bun tests/e2e.ts` stays GREEN (8/8). tsc owned-files clean. fps ≥ 55 logged.
- Fidelity self-grade each wave with rationale; user is final judge.

## Status log
- 2026-06-12: plan written; Wave 1 (A/B/C/D) launching as background subagents.

## Status log (cont.)
- 2026-06-12: Wave-1 SHIPPED + committed (a85b6bd). Skin SSS + PBR garments + the "glasses"
  face bug fixed (hair cap was draping over the eyes; brow reshaped above eyeline). 24/24 e2e,
  107-114fps. Fidelity ~30%→~50-55% (materials), face read fixed.
- 2026-06-12: Mesh-sourcing verdict (ASSET-SOURCING.md): STAY on RPM body — it's the most
  realistic free human; all CC0 candidates are stylized/sci-fi/faceless. Base-mesh swap is
  OFF the table for now; the only real upgrade is a login-gated NoEdge Sketchfab mesh (Wave-3,
  user-download + Mixamo re-rig). So realism = materials + garment silhouette + face, NOT mesh.
- 2026-06-12: 3rd-person POV SHIPPED + committed (8daf270). Press V → chase cam + full body
  from behind, MP-safe. Module built+verified standalone; in-game verify in progress.
- 2026-06-12: Wave-2 launched: garment-silhouette overhaul (bury the modern t-shirt/pants/
  sneakers under Paleolithic cloak+loincloth+hide-boots — the #1 "doesn't look archaic" fix)
  + independent in-game verifier for TP + glasses (isolated worktree on committed HEAD).
- 2026-06-12: Wave-2 silhouette SHIPPED + committed (7872afe) — pelt mantle + hide skirt +
  hideBoot bury the modern outfit; reads ~80% archaic. Verifier PASSED TP POV + glasses in-game
  (120fps, 0 errors). Overall human fidelity now ~55-60% (from ~30%).
- 2026-06-12: Wave-3a launched: hair+beard overhaul (lumpy dome → matted clumped locks, no
  glasses regression) + skin weathering/warpaint (grime/scars/sun-weathering, per-species).
- 2026-06-12: Wave-3 SHIPPED + committed (a5bb51e) + REDEPLOYED to primal-hunt.vercel.app.
  Matted hair locks (eyes-clear invariant held) + baked skin weathering (grime/scars/sun, no
  new materials). Overall fidelity ~65-70%. Face is now the ceiling.
- 2026-06-12: Wave-4 launched: per-species face/skull character (replace box brow/jaw with
  integrated cranial forms — neander brow+occipital bun vs sapiens flat) + 3rd-person aim/
  framing polish. Both disjoint files.
- 2026-06-12: TP REVERSAL fixed (rotation.y=yaw+PI) + wheel zoom added — was a real shipped
  bug (camera filmed the player head-on); prior verifier pass was circular. Re-verified IN-GAME
  this time (screenshots + dot 0.982 + zoom 3.26/1.72/7.7m). Wave-4 faces (per-species skulls)
  committed (dad816f). Both REDEPLOYED. e2e 24/24.
