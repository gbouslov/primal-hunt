# INTEGRATION-LANDMARKS.md

Landmarks (The Graveyard + The Lone Tusk) are complete and type-clean.
The owner of `debris.ts` needs to wire two lines; everything else is self-contained.

---

## 1. The 2-line hookup (debris.ts owner)

At the top of `src/world/debris.ts`, add the import:

```ts
import { Landmarks } from './landmarks';
```

Inside the `Debris` constructor, after `scene.add(this.group)`, add:

```ts
this.landmarks = new Landmarks(scene, terrain);
```

You'll also need to declare the field on the class (or use `void new Landmarks(...)`
if you don't need the reference):

```ts
// Option A — keep a reference (useful for compass-pip queries later)
landmarks: Landmarks;

// Option B — fire and forget
void new Landmarks(scene, terrain);
```

The `Landmarks` constructor is synchronous for site-finding + accent bones;
GLB placement completes async without blocking the constructor.
No changes to the Debris class's own logic are required.

---

## 2. New asset staged

`public/assets/models/mammoth_skeleton_lo.glb`
- Source: `mammoth_skeleton_si_draco.glb` (4.99 MB, DRACO-compressed, 100k tri)
- Pipeline: `gltf-transform copy` → decode DRACO → `gltfpack -si 0.3` → re-encode
  with KHR_mesh_quantization (no DRACO)
- Result: 29,994 triangles per instance, ~5.2 MB, loads with plain `GLTFLoader`
  — no `DRACOLoader` or decoder path configuration needed

---

## 3. Triangle budget

| Source | Instances | Tris each | Total |
|---|---|---|---|
| `mammoth_skeleton_lo.glb` — graveyard | 5 | 29,994 | 149,970 |
| `mammoth_skeleton_lo.glb` — lone tusk | 1 | 29,994 | 29,994 |
| Accent bone capsules | 40 | ~50 | ~2,000 |
| **Total** | | | **~181,964** |

Well under the 300k tri constraint.

---

## 4. Discoverable sites

Both sites are computed deterministically at construction time and exposed as
public fields on the `Landmarks` instance:

```ts
landmarks.graveyardSite   // { x, z } — 5-skeleton ring, 250–400 m from spawn
landmarks.loneTuskSite    // { x, z } — single buried skull, 200–380 m from spawn
```

**Seeds used:**
- `WORLD_SEED + 41` — graveyard site search (grid-shuffle, deterministic)
- `WORLD_SEED + 43` — graveyard skeleton placement (yaw/pitch/burial per instance)
- `WORLD_SEED + 97` — lone tusk site search
- `WORLD_SEED + 99` — lone tusk skeleton placement

All four streams are independent — changing site-search logic won't shift placement
layout, and vice versa.

---

## 5. Compass-pip suggestion for Chat A (UI / HUD owner)

The graveyard and lone tusk are designed as authored discoverables — they reward
exploration but shouldn't appear on a minimap (that would kill the wonder).

Suggested mechanic: **a subtle directional pip** that appears only once the player
is within ~120 m of either site. At that range, a small bone-fragment icon (●)
appears at the edge of the crosshair compass strip, pointing toward the site, then
fades out once the player is within 30 m (they've arrived).

Implementation sketch for the HUD owner:

```ts
// In hud.ts update loop — example, adapt to actual HUD pattern
const toGrave = new THREE.Vector2(
  landmarks.graveyardSite.x - player.x,
  landmarks.graveyardSite.z - player.z,
);
const distGrave = toGrave.length();
if (distGrave < 120 && distGrave > 30) {
  const angle = Math.atan2(toGrave.x, toGrave.y); // bearing in XZ plane
  hud.showDiscoverablePip('graveyard', angle);
}
```

The pip should use the bone-white palette (`#e8dfc8` per ART-DIRECTION UI palette)
and fade on approach so the discovery moment is the player's own, not the HUD's.

---

## 6. Why no DRACOLoader

The original `mammoth_skeleton_si_draco.glb` requires DRACO, which needs:
1. `DRACOLoader` imported from `three/addons/loaders/DRACOLoader.js`
2. A decoder path pointing to the wasm/js files (fragile in Vite — requires
   either `vite-plugin-static-copy` or a manual `public/draco/` folder)
3. `gltfLoader.setDRACOLoader(dracoLoader)` wired before any load call

The re-encoded `mammoth_skeleton_lo.glb` uses `KHR_mesh_quantization` instead,
which `GLTFLoader` handles natively with zero configuration. Same mesh quality
at ~30% triangle density — a better tradeoff for a static prop.
