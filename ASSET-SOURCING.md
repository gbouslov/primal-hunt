# ASSET-SOURCING.md — Wave-1C base-mesh decision (human avatars)

**Question (REALISM-PLAN Wave 1C):** Is there a license-clear, game-ready, RIGGED, realistic
human base mesh, direct-downloadable, that BEATS the 3 salvaged Ready-Player-Me bodies and
lets us lift hominin fidelity ~30% → 80%? Or do we stay on RPM and only re-texture?

**Verdict (confidence: HIGH — every candidate downloaded + headlessly rendered + bone-dumped):**
**STAY ON THE RPM BODIES. Do NOT swap the base mesh from a directly-downloadable source.**
No no-auth candidate is more realistic than what we already ship. The realism win for Wave 1
comes from **materials/shaders (1A skin SSS + 1B PBR garments), not a new mesh.** A mesh swap
only makes sense via the ONE user-download path (§4, NoEdge realistic base) — and even that is
a Wave-2 effort with real retarget cost, not a quick win.

---

## 1. The binding contract (what any candidate MUST match)

Verified by parsing the shipped GLBs (`node` GLB-JSON dump) + the RPM animation clips:

- **RPM bodies** (`sapiens_m_a/m_b/f_a.glb`): 67 joints, **BARE Mixamo bone names** —
  `Hips, Spine, Spine1, Spine2, Neck, Head, LeftArm, LeftForeArm, LeftUpLeg, LeftLeg,
  LeftFoot…` (no prefix). ~11k tris each. `Hips` rest quat = `0.0162,0,0,0.9999`
  (the non-identity tell that marks an authentic unbaked RPM export — see FACTS 2026-06-11).
- **RPM animation clips** (`anims/M_Walk_001.glb` …) target tracks named **bare** `Hips.rotation`,
  `Spine.rotation`. They bind by exact node name, zero retarget. `realistic-avatar.ts` looks up
  bones by the bare names (`'Hips','Spine','Spine1','Spine2','Neck','Head','RightArm','RightForeArm'`)
  for its stoop/look/throw overlays.

**Therefore a drop-in replacement must expose BARE `Hips/Spine/…` joints.** Any `mixamorig:`-prefixed
skeleton (all Mixamo exports are prefixed) needs a one-time **bone-rename pass** (strip `mixamorig:`)
before the existing clips + the avatar bone overlays will bind. That rename is trivial and reliable
(it's literally how the RPM bodies were produced from Mixamo rigs), but it is NOT zero-work.

---

## 2. Candidate table (all downloaded to `public/assets/avatars/candidates/`, rendered to
`verification/realism/wave1-sourcing/`, bone-dumped — numbers are MEASURED, not guessed)

| Candidate | URL (direct, no-auth) | License | Tris | Rig / bones | Textures | Realistic? | Retarget to our clips |
|---|---|---|---|---|---|---|---|
| **Michelle.glb** | raw.githubusercontent.com/mrdoob/three.js/master/examples/models/gltf/Michelle.glb | MIT | 28,106 | 65 joints, `mixamorig:` | 4 imgs (baked) | ❌ **stylized cartoon** dancer — joggers/sneakers/headphones FUSED to mesh, no nude body | rename prefix; but mesh unusable |
| **Soldier.glb** (vanguard) | …/three.js/master/examples/models/gltf/Soldier.glb | MIT | 11,376 | 49 joints, `mixamorig:` | 2 imgs | ❌ **stylized sci-fi armor** commando — not a body at all | n/a |
| **Xbot.glb** | …/three.js/master/examples/models/gltf/Xbot.glb | MIT | 49,112 | 67 joints, `mixamorig:` | **0 (grey dummy)** | ❌ **faceless grey mannequin** (the literal "X Bot" the brief said skip). Clean topology, real hands/feet, but no face, no skin, untextured | rename prefix + author ENTIRE face+skin |
| **CesiumMan.glb** | raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/CesiumMan/glTF-Binary/CesiumMan.glb | CC-BY 4.0 (+TM) | 4,672 | 19 joints, **`Skeleton_torso_joint_1`** (NON-Mixamo) | 1 img | ❌ low-poly test figure | **full retarget** (alien skeleton) — reject |
| **RiggedFigure** (Khronos) | …/RiggedFigure/glTF-Binary/RiggedFigure.glb | CC-BY 4.0 | ~370 | minimal | none | ❌ educational stick-body | reject |
| **— REFERENCE: current** `sapiens_m_a.glb` | (in repo) | RPM-salvage (LOW risk, ASSETS §6) | 11,129 | 67, **bare Mixamo** | 15 imgs, real face+skin | ✅ **best of the set** — real face, real skin albedo, real proportions | **binds today, zero work** |

Render evidence (1280×800, ACES, key+rim+hemi): `verification/realism/wave1-sourcing/`
`Michelle.png` (cartoon dancer), `Soldier.png` (armor), `Xbot_clay.png` (grey dummy),
`CesiumMan.png`, `CURRENT_sapiens_m_a.png` (the RPM body — visibly the most human of all six).

**Headless load confirmed for every file:** `skinned=true`, bones present, bundled clip playing —
i.e. all are valid rigged GLBs that load in our exact three@0.184 GLTFLoader. The disqualifier is
**art direction, not technical loadability.**

---

## 3. Why "direct-download CC0 realistic human" does not exist (matches ASSETS.md §3 prior finding)

Swept three.js / Babylon / Khronos / model-viewer GitHub assets, ambientCG, Poly Haven, Quaternius,
MakeHuman/MB-Lab CDNs, RPM GitHub salvage:

- **CC0 + realistic + rigged + no-auth: none.** Quaternius is CC0 but explicitly stylized (rejected
  by art direction). Meshy "CC0 basemeshes" are AI-gen slop (rejected, ASSETS §3). ambientCG &
  Poly Haven have **no human models** (textures/props only — confirmed, `/a/human` 404s).
- **The only no-auth REALISTIC rigged human bodies are MIT three.js demo assets** — and they are the
  Y-Bot/X-Bot family (Xbot = grey dummy) or stylized characters (Michelle/Soldier). The brief
  pre-emptively said skip these, and the renders confirm why.
- **4K PBR skin to drop onto a nude base: also absent from any direct source.** (ambientCG has no
  human-skin scans.) Skin realism for Wave 1 therefore has to be **procedural** (the 1A
  `skin-material.ts` pore-normal + roughness + wrap-light SSS plan) layered on the RPM body, not a
  downloaded 4K skin set.

Net: the RPM bodies remain the single best license-clear realistic rigged human available without auth.

---

## 4. The ONE upgrade path worth a user action (Wave 2, not Wave 1)

**NoEdge "Realistic Man Base Mesh rigged and ready free"** — Hamza Khaloui (@NoEdge) on Sketchfab.
- Page: https://sketchfab.com/3d-models/realistic-man-base-mesh-rigged-and-ready-free-329632b0be4c458099487b920136f67a
- This is the genuinely **realistic** nude/anatomical male base mesh (the kind that would actually
  push past the RPM ceiling): ships **4K textures ×6 materials**, full body FK/IK rig, **125+ facial
  morph controllers**, formats incl. OBJ/Blender/Unreal + textures (Dropbox links in the model's
  attached file). 730+ downloads, free tier.
- **License:** Sketchfab "free download" → CC-BY style (attribution required) — must be confirmed on
  the page at download time. **NOT verifiable headlessly: Sketchfab gates the download behind login**,
  so I could not curl it (WebFetch 404s the model page for the same reason). This is a **USER-MUST-DOWNLOAD**
  item.
- **Retarget risk: MEDIUM-HIGH.** Its rig is an animator FK/IK skeleton, **not** Mixamo-named, so our
  RPM clips will NOT bind to it. Plan: re-rig via **Mixamo auto-rigger** (upload the nude OBJ → get a
  `mixamorig:`-named skeleton + Mixamo clips) → strip the `mixamorig:` prefix → our existing pipeline
  binds. This is the same authoring chain that produced the RPM bodies. It is a real Wave-2 project
  (download → Mixamo rig → prefix-strip → GLB export → re-wire garments to new mesh UVs), not a swap.
- **Also realistic, paid (noted for completeness, do not buy without ask):** NoEdge "Kiven – Realistic
  Man Base Mesh 4K x4" and renderhub.com/khaloui realistic male base meshes (royalty-free, ~$15–40).

### Exact user steps if/when we pursue the NoEdge base (Wave 2)
1. Log in to Sketchfab → open the model page above → **Download 3D Model** → grab the bundle
   (read the included links text file for the Blender/OBJ + 4K textures).
2. Export/convert the nude body to **OBJ or FBX** (T-pose, single mesh).
3. Upload to **mixamo.com** → Auto-Rigger (free, Adobe login) → download as FBX *with* a Mixamo skeleton.
4. Convert FBX→GLB (e.g. `npx @gltf-transform/cli` or FBX2glTF) and **rename joints to strip the
   `mixamorig:` prefix** so RPM clips + `realistic-avatar.ts` bone lookups bind. Verify `Hips` rest
   quat is non-identity (the "doesn't fold" tell) and that `M_Walk_001` plays without limb explosion.
5. Drop into `public/assets/avatars/bodies/`, point `avatar-loader.ts BODIES` at it, re-bake garment
   UV mapping in `garments.ts` to the new body, screenshot-verify.

---

## 5. RECOMMENDATION

**Wave 1 (now): KEEP THE RPM BODIES — do NOT swap mesh. Spend the fidelity budget on materials.**
- The RPM body is already the most realistic license-clear rigged human we can get without auth
  (proven against 5 alternatives via render). The "plastic toy" read is a **material/shader problem,
  not a mesh problem** (REALISM-PLAN itself: garments null the PBR maps; skin is flat StandardMaterial).
- So: ship **1A `skin-material.ts`** (MeshPhysicalMaterial + procedural pore normal + roughness
  variation + cheap wrap-light SSS) and **1B `garment-textures.ts`** (stop nulling maps; real
  hide/fur normal+rough+AO from the Poly Haven CC0 sets already in `public/assets/textures/`).
  That is the 30%→60% lever with **zero mesh/retarget risk**.

**Wave 2 (optional, if Wave-1 materials still read short of the bar): the NoEdge realistic base.**
- It's the only path to a genuinely higher-poly anatomical body, but it is a **user-download +
  Mixamo-re-rig + prefix-strip + garment-UV-rebake** project with MEDIUM-HIGH retarget risk.
  Do NOT start it until Wave-1 materials are shipped and judged — they may already clear "80% at
  gameplay distance" (the RDR2-pixel-peep bar is explicitly NOT the target).

**Do NOT do:** swap to Michelle/Soldier/Xbot/CesiumMan. They are stylized/dummy assets that would
*lower* realism, and (Xbot/Michelle) carry fused clothing or no face. They stay in `candidates/`
only as known-good rigged-GLB pipeline test fixtures (like the Khronos fox for animals); delete
before ship or keep MIT/CC-BY attribution in credits.

---

## 6. Retarget risk summary

| Path | Binds existing RPM clips? | Risk | Effort |
|---|---|---|---|
| Keep RPM bodies | ✅ already | none | none |
| Michelle/Soldier/Xbot (MIT) | after `mixamorig:` strip | n/a — wrong art | wasted |
| CesiumMan/RiggedFigure (CC-BY) | ❌ alien skeleton, full retarget | high | wasted |
| NoEdge realistic base (Sketchfab free) | ❌ → needs Mixamo re-rig + strip | **med-high** | real Wave-2 project, user download |

**Fold-up risk (FACTS 2026-06-11):** any re-posed/T-pose GLB with rebaked joint rests folds limbs
when our clips drive it. The candidates DO carry their own bundled clips that play cleanly (verified),
but our **RPM** clips are authored against the RPM rest pose — so a foreign body is only safe after
Mixamo re-rig (which rebakes a consistent rest) + the prefix strip, then a `M_Walk_001` smoke test.

---

## 7. Artifacts produced (uncommitted, per brief — do not commit)
- `public/assets/avatars/candidates/{Michelle,Soldier,Xbot,CesiumMan}.glb` (downloaded, magic-verified)
- `verification/realism/wave1-sourcing/{Michelle,Soldier,Xbot_clay,CesiumMan,CURRENT_sapiens_m_a,CURRENT_sapiens_m_a_clay_clay}.png`
- `tests/candidate-render.html` + `tests/candidate-shots.mjs` (headless load+rig-verify+screenshot harness)

_Scouted 2026-06-12. Existing files untouched; nothing wired in._
