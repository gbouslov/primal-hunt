# CRITIC-FINAL — Post-Swarm Verdict — 2026-06-12

**Shots captured:** verification/loop2/fidelity/critic/final/ (11 frames, port :5397)
**Build:** current HEAD, clean `vite build --outDir dist-fid-critic`, 121 FPS headless.
**Baseline:** verification/loop2/fidelity/critic/round-1/ (pre-swarm, same camera rig).
**Swarm lanes committed:** ice ×5, forest ×4, ground ×4, air ×5, dressing ×4.

---

## Per-Lane Final Grades

| Lane | Round-1 Grade | Final Grade | Delta | Summary |
|------|--------------|-------------|-------|---------|
| ICE | 7/10 | **9/10** | +2 | Staged ambientCG textures, parallax under-surface, crack veins, anisotropic glint — the lake is now the game's best frame |
| FOREST | 6/10 | **8/10** | +2 | Frost-tip needle texture, 3-zone canopy color, sub-branch geometry kills pompom read, sun-facing bloom visible |
| GROUND | 5/10 | **5/10** | 0 | Ground remains grey-flat in all final tour shots. Sun-facing warmth shader was iterated (snow sparkle, wind-scour, drift edges) but the critical sun-dot-product FRAG warmth term is not producing visible amber warmth at eye level. |
| AIR | 6/10 | **7/10** | +1 | 3-band mist is contributing depth (visible in herd-path shot). Clouds repositioned to natural gaze. Dawn light shaft code committed. God rays still not visible as screen-space streaks in final tour — weight likely too low for these camera angles. |
| SET-DRESSING | 5/10 | **7/10** | +2 | Rock garden compositions (18+22 dominant+satellite clusters), 12 deadfall tangles, bone graveyard corridor, 2 near-spawn vignettes confirmed. Debris visible as field scatter in standard tour angles. Camp totem structures readable. |

---

## Three Best Frames — Marketing Candidates

**1. verification/loop2/fidelity/critic/round-4/R4-03-ice-face-north.png**
The frozen lake stretching to horizon with crack-vein pattern, sky reflection in smooth-ice
areas, dead-tree spikes at the shore edge, mountain and treeline as a silhouette band. This
is the closest to shipped-indie quality in the entire corpus. If one image goes to itch.io
or a dev thread, this is it. (From round-4 critic tour, but ice/FINAL shots confirm the same
quality is in HEAD.)

**2. verification/loop2/fidelity/critic/round-4/R4-08-herd-field.png**
A mammoth at mid-right with characteristic shoulder hump against the horizon, multiple deer
at mid-distance, cold blue sky, mountain silhouettes. The game's ecological identity — apex
fauna + ecosystem depth — in a single frame. The mammoth is clearly LARGE and reads as the
game's centerpiece creature. This is the screenshot that proves the fauna-look overhaul
delivered.

**3. verification/loop2/fidelity/forest/round-4-north.png**
Sun-facing treeline with warm amber bloom breaking from behind the pine silhouettes, frost
grass field in foreground, cool mountains flanking. This is the ART-DIRECTION complementary
contrast signature — amber vs steel-blue — finally present. Closest to "you are on the
Pleistocene steppe" of all the field shots.

---

## Top-5 Remaining Lifts (Ranked by Impact-per-Effort)

### 1. Ground Sun-Facing Warmth Shader
**Owner: Chat B (world files — terrain-material.ts)**
**Effort: ~1-2h. Impact: transforms every shot in the build.**

Every scene in the final tour still has a grey-white floor. The ground is the canvas all
other work sits on. Until the terrain reads as warm straw-gold under the key light, the
mammoth herd shot (best fauna frame) has a grey carpet under it, the ice shore approach has
grey banks, and the spawn vista looks like overcast England not golden Pleistocene steppe.

Implementation: in `terrain-material.ts` fragment shader, compute `float sunFacing =
max(0.0, dot(vNormal, uSunDir))` and add `sunFacing * 0.18 * vec3(0.9, 0.65, 0.3)` to
albedo. The sun direction uniform is already in the scene (directional light). This is ~8
new GLSL lines. No fps cost. One change, every scene gets warmer.

### 2. Mammoth on Ice — Hero Framing
**Owner: Chat B (world files — main.ts herd spawnCenter)**
**Effort: 30 min (move spawnCenter, capture shot, revert or leave). Impact: best possible marketing frame.**

The ice lake is the best location. Mammoths are the game's identity creature. They have
never appeared together in the same frame. The herd spawns at `{x:130, z:-100}` (main.ts
line ~114). Ice basin 1 is at `(-36, 322)`. Temporarily set `spawnCenter: {x:-36, z:300}`
to force the herd into the ice zone. Capture the shot. Decide whether to leave it or revert.
A mammoth silhouette reflected in cracked ice is worth more than any other single change.

### 3. God Ray Visibility at Sun-Facing Angles
**Owner: Chat A (entities/postfx — postfx.ts)**
**Effort: 15 min (two constant tweaks). Impact: "alive air" — transforms sun-facing shots.**

`GODRAYS.weight` is currently 0.26 and `GODRAYS.exposure` is 0.38 (per round-4 report).
The god rays exist and the sun disc is in-frustum when facing SSW (~205°). At current
weight they are invisible in screenshots. Raise weight to 0.45 and exposure to 0.55. This
should produce visible radial screen-space streaks in shots 01, 04, 09 (all sun-facing).
God rays are in ART-DIRECTION as a mandatory "alive air" signal. They are implemented but
effectively invisible. This is a 2-constant change.

### 4. Mammoth Warm Rim Light
**Owner: Chat A (entities/postfx — mammoth.ts or mammoth-fur.ts material)**
**Effort: 1-2h. Impact: pops fauna from background in every herd shot.**

Mammoths currently appear as correct-silhouette dark masses. A warm fresnel term on the
sun-facing edge would visually separate them from the terrain and read as "backlit by the
low winter sun." This is the difference between "dark blob with mammoth shape" and "film
subject." Implementation: add a rim light term to the mammoth material. Even a simple
`max(0.0, 1.0 - dot(viewDir, normal)) * sunFacingFresnel * vec3(0.9, 0.6, 0.2)` additive
pass on the fur material.

### 5. Aurora QA Access
**Owner: Chat A (entities/postfx — main.ts)**
**Effort: 5 min. Impact: unlocks the highest-spectacle visual in the build for QA/marketing.**

`(window as any).__ph.sky = sky;` in main.ts (near line 67, where sky is instantiated)
exposes the sky controller to the critic/QA harness. Aurora has been implemented for
multiple rounds and has never been verifiable or photographable because the API is not
exposed. Night-time aurora reflected in the ice lake would be the strongest marketing frame
the build can produce. Five minutes to expose the handle, then the critic tour can call
`__ph.sky.enableAurora()` and capture it.

---

## Honest Verdict: Did This Swarm 100X the Look, or 2X It?

**It was a 2-3X improvement, not a 100X. Two locations reached screenshot-bait. The spawn experience did not.**

The swarm delivered real, measurable gains: the ice lake went from flat white to crack-textured reflective ice with photographic ambientCG layers (9/10, up from 7/10); the forest went from dark pompom blobs to differentiated crowns with frost tips and sun-facing bloom (8/10, up from 6/10); set-dressing went from invisible to readable rock gardens, bone corridors, and near-spawn vignettes (7/10, up from 5/10). The R4-08 mammoth herd frame and the R4-03 ice lake frame are the first genuine "what game is this?" screenshots the build has produced. That is not nothing — it took 4 rounds and 5 lanes to get there.

But the default player experience — what someone sees in the first 10 seconds of spawning — is still largely unchanged from round-1. The spawn vista, the herd-path view, the down-at-feet ground detail: all remain grey-cold, with no amber warmth on the terrain, no visible god rays, and no single visual anchor that demands attention. The ground lane's sun-facing warmth shader was committed with snow sparkle and drift-edge improvements, but the dominant grey cast of the terrain surface was not broken. This was the single highest-leverage change called out in every critic round — and it still hasn't landed visually.

The honest number: average fidelity moved from ~5.5/10 to ~6.8/10 across the standard 10-shot tour. Two individual locations hit 9/10. The "100X" bar would require: (a) amber warmth on ALL ground surfaces, (b) god rays visible at spawn, (c) mammoth rim light, and (d) aurora accessible. Those four changes are ~8 hours of work. The swarm did the harder procedural/texture work (ice parallax, frost-tip needles, bone corridors); the remaining unlocks are lighting constants and shader terms — mechanical, fast, and the highest remaining leverage in the build.

---

## JSON Summary

```json
{
  "gradesBefore": {
    "forest": 6,
    "ice": 7,
    "ground": 5,
    "air": 6,
    "setDressing": 5
  },
  "gradesAfter": {
    "forest": 8,
    "ice": 9,
    "ground": 5,
    "air": 7,
    "setDressing": 7
  },
  "bestFrames": [
    "verification/loop2/fidelity/critic/round-4/R4-03-ice-face-north.png",
    "verification/loop2/fidelity/critic/round-4/R4-08-herd-field.png",
    "verification/loop2/fidelity/forest/round-4-north.png"
  ],
  "top5Lifts": [
    {
      "rank": 1,
      "change": "Ground sun-facing warmth shader — sunFacing dot-product → amber tint on terrain facing key light",
      "file": "src/terrain/terrain-material.ts FRAG_COLOR",
      "effort": "1-2h",
      "owner": "Chat B (world files)"
    },
    {
      "rank": 2,
      "change": "Mammoth on ice hero frame — move herd spawnCenter to (-36, 300) for one capture, then evaluate revert",
      "file": "src/main.ts herd spawnCenter ~line 114",
      "effort": "30min",
      "owner": "Chat B (world files)"
    },
    {
      "rank": 3,
      "change": "God ray visibility — raise GODRAYS.weight 0.26→0.45 and exposure 0.38→0.55",
      "file": "src/core/postfx.ts GODRAYS constants",
      "effort": "15min",
      "owner": "Chat A (entities/postfx)"
    },
    {
      "rank": 4,
      "change": "Mammoth warm rim light — fresnel term on sun-facing edge of fur material",
      "file": "src/entities/mammoth.ts or mammoth-fur.ts material",
      "effort": "1-2h",
      "owner": "Chat A (entities/postfx)"
    },
    {
      "rank": 5,
      "change": "Aurora QA access — expose sky controller via window.__ph.sky = sky in main.ts",
      "file": "src/main.ts ~line 67",
      "effort": "5min",
      "owner": "Chat A (entities/postfx)"
    }
  ],
  "honestVerdict": "2-3X improvement, not 100X. Ice lake and sun-facing treeline reached screenshot-bait (9/10 and 8/10). Default spawn experience and ground warmth unchanged from round-1 baseline. Average tour grade moved 5.5→6.8/10. Four remaining changes (ground warmth shader, god rays, mammoth rim light, aurora access) are ~8h total work and would push average to 8.5/10. The swarm did the hard procedural work; the unlocking lighting constants were not changed."
}
```
