# INTEGRATION-sway.md — wiring `SwaySystem` into the avatar/TP/remote update

**Owner of `src/entities/garment-sway.ts`** (+ sway tags in `garments.ts` / `garment-geo.ts`):
human-realism Wave-5 garment-secondary-motion agent.
**Applied by:** orchestrator (this doc is the exact diff; the builder did NOT edit `main.ts`).

`SwaySystem` is a **pure cosmetic, local-only render layer**. It rotates tagged garment
child meshes (skirt panels, fur mantle/cape, hair/beard locks) around their captured REST
local rotation, driven by the avatar's own linear + angular motion. It touches **nothing**
on the wire, in the sim, or in collision — each client runs one SwaySystem per rendered
avatar (local TP body, remotes, demo). Not running it leaves gameplay byte-identical
(e2e MP m0-divergence stayed 0.1m with it active in the harness).

---

## Public API

```ts
import { SwaySystem } from './entities/garment-sway';

const sway = new SwaySystem();
sway.attach(avatarGroup);   // traverse + register every mesh tagged userData.sway
                            //   (call AFTER the garments are built; safe to call again
                            //    if more tagged meshes are added later)
sway.count;                 // number of registered swayable parts (≈14–16 per avatar)

// per-frame, AFTER the rig has posed for this frame (bone world matrices fresh):
sway.update(dt, bodyWorldPos /* THREE.Vector3 */, bodyYaw /* radians */);
```

`update()` derives body linear velocity/acceleration from successive `bodyWorldPos` and
angular velocity/whip from successive `bodyYaw` — no external velocity needed. First call
just primes history (no visible change). It internally clamps `dt ≤ 0.05`.

**Ordering rule:** call `sway.update(...)` AFTER the avatar's own `update()` for the frame,
because the avatar's `update()` calls `group.updateWorldMatrix(true,true)` + re-poses bones;
sway then layers its offset onto each part's local quaternion. Sway writing the part's
`mesh.quaternion` does not need a further `updateMatrixWorld` — Three flushes it at render.

---

## EXACT `main.ts` changes

### 1. Import (top, with the other entity imports)

```ts
import { SwaySystem } from './entities/garment-sway';
```

### 2. Local third-person body sway

The TP body is `thirdPerson.body` (a `RealisticAvatar`, lazily built on first `enter()`),
group at `thirdPerson.body.group`. Create the system once the body exists, attach once, and
update each frame the TP is enabled.

Add near the `thirdPerson` construction (~line 185):

```ts
let tpSway: SwaySystem | null = null;
```

Replace the TP update block (~lines 568–574):

```ts
if (thirdPerson.enabled) {
  thirdPerson.update(dt, player.position, player.viewYaw, player.viewPitch, player.groundSpeed);
  // cosmetic garment sway on the local body (lazily attach once the body GLB is ready)
  const body = thirdPerson.body;
  if (body) {
    if (!tpSway) { tpSway = new SwaySystem(); tpSway.attach(body.group); }
    body.group.getWorldPosition(_swayPos);
    tpSway.update(dt, _swayPos, body.group.rotation.y);
  }
} else {
  fpRig.update(dt, weapons.rigState, rigBob, weapons.currentWeapon, weapons.spinPhase);
}
```

…where `_swayPos` is a module/file-scope scratch declared once near the loop:

```ts
const _swayPos = new THREE.Vector3();
```

Note: `body.group.rotation.y` here is the body's LOCAL yaw inside the TP rig group; if the TP
rig nests the body under a yaw-carrying parent, pass the body's WORLD yaw instead. Currently
`ThirdPersonRig` sets the body group yaw directly to face movement, so local yaw is correct.
If sway looks like it ignores turns, switch to:
`new THREE.Euler().setFromQuaternion(body.group.getWorldQuaternion(_swayQ)).y`.

### 3. Remote players / bots sway

Each remote is `r.avatar` (a `RemoteAvatar`) with `r.avatar.group` (the OUTER group carrying
the name tag; the body lives at `r.avatar.realistic?.group`). Tagged parts live on the body
group, so attach to `realistic.group` and feed the OUTER group's world transform.

In the remotes container type (~line 600), add a `sway` slot:

```ts
const remotes = new Map<string, {
  buf: RemotePlayerBuffer; avatar: RemoteAvatar; lastT: number; since: number;
  sway: SwaySystem | null;   // <-- add
}>();
```

When a remote is first created (~line 654, where `new RemoteAvatar(...)` is built), set
`sway: null` in the stored record.

In the per-remote update loop (~line 693, the `for (const [id, r] of remotes)` block, AFTER
`r.avatar.update(dt, time)` runs for the frame), add:

```ts
const realistic = r.avatar.realistic;
if (realistic) {
  if (!r.sway && realistic.group.children.length > 0) {
    r.sway = new SwaySystem(); r.sway.attach(realistic.group);
  }
  r.sway?.update(dt, r.avatar.group.getWorldPosition(_swayPos), r.avatar.group.rotation.y);
}
```

(`realistic.group.children.length > 0` gates on the async GLB + garments being built; once
`attach` registers ≥1 part it's a no-op-cheap lookup. `r.avatar.group.rotation.y` is the wire
yaw set in `RemoteAvatar.apply`.)

### 4. (Optional) avatar-demo + thirdperson.html dev pages

Not required for gameplay. The Wave-5 verifier drives sway via `tests/shoot-sway.ts`
(dynamic-imports `SwaySystem`, attaches per demo avatar, runs a circle). Leave the demo pages
unwired unless you want sway visible in `/avatar.html` idle (idle has near-zero body motion,
so it would barely move — the harness uses a tight fast circle to make it pop).

---

## Tagging reference (already applied by the builder)

`garments.ts` tags swayable meshes via `mesh.userData.sway = { kind, ...overrides }`:

| part                         | kind    | tuning notes                                   |
|------------------------------|---------|------------------------------------------------|
| matted hair lock cluster     | `hair`  | light + quick (stiffness 90, maxAngle 0.5)     |
| beard lock cluster (males)   | `hair`  | stiffer/shorter override (stiffness 120, ±0.3) |
| fur mantle cowl ring         | `fur`   | medium (stiffness 70)                          |
| fur shoulder cap             | `fur`   | medium                                         |
| ragged back cape             | `cape`  | slowest/heaviest drape (stiffness 34, ±0.7)    |
| each hide skirt panel (×10)  | `skirt` | heavier/slower (stiffness 55); longer panels   |
|                              |         | get a bigger maxAngle (0.4 + len·0.6)          |

Per-kind defaults live in `DEFAULTS` in `garment-sway.ts`; per-mesh overrides ride the tag.
~14–16 tagged parts per avatar (10 skirt panels + cape + cowl + cap + hair + beard).

---

## Verification (Wave-5, 2026-06-12)

- Per-file `bunx tsc --noEmit` clean for `garment-sway.ts`, `garments.ts`, `garment-geo.ts`.
- `tests/shoot-sway.ts` → 59 sway parts across 4 demo avatars; **~120 fps** under a tight
  fast turning circle. Static vs mid-swing frames in `verification/realism/wave5-sway/`:
  static = hair/skirt hang straight; mid-swing = hair locks + skirt panels + capes lag and
  sweep to the trailing side, snapping back, never flipping inside-out.
- `bun tests/e2e.ts` → **24/24 pass**, MP m0-divergence 0.1m (sway is provably local-only;
  not yet wired into main.ts, but the system touches no wire/sim state).
