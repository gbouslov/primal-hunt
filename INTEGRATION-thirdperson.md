# INTEGRATION-thirdperson.md — wiring `ThirdPersonRig` into main.ts

**Owner of `src/player/third-person.ts`:** human-realism Wave-1D agent.
**Applied by:** orchestrator (this doc is the exact diff; the builder did NOT edit main.ts).

The rig is a **pure cosmetic local-only render layer**. It reads player eye-pos / yaw /
pitch / speed and writes ONLY the shared camera transform + a local body group. It never
touches PlayerControls state, eye height, collision, the net layer, the session, or any
host-authoritative sim. Toggling it leaves gameplay byte-identical (guests still render
their own RemoteAvatar for this player — they never see this body).

---

## Public API of `ThirdPersonRig`

```ts
new ThirdPersonRig(
  camera: THREE.PerspectiveCamera,   // the shared scene camera (same one FP drives)
  scene: THREE.Scene,
  groundHeight: (x, z) => number,    // terrain.height — feet pinned to this
  appearance?: Partial<CavemanAppearance>,  // local player's species/gender/skin
)

rig.enabled: boolean                 // true while TP is the active view
rig.body: RealisticAvatar | null     // local body (lazily built on first enter())
rig.ready: Promise<void> | null      // resolves once the body GLB is loaded

rig.setColliders(objects: THREE.Object3D[]): void   // spring-arm raycast targets
rig.enter(playerPos, yaw): void      // show body, snap cam behind (no whip)
rig.exit(): void                     // hide body, restore head mesh
rig.toggle(playerPos, yaw): boolean  // flip enter/exit, returns new enabled state
rig.update(dt, playerPos, yaw, pitch, speed, grounded?): void  // per-frame
```

`enter()` / `exit()` only manage the **body + camera**. The caller owns the FP-arms swap.

---

## EXACT main.ts changes

### 1. Import (top of file, with the other `src/player` imports)

```ts
import { ThirdPersonRig } from './player/third-person';
```

### 2. Construct — right AFTER `const fpRig = new FPRig(...)` (currently line 181)

```ts
const thirdPerson = new ThirdPersonRig(
  engine.camera, engine.scene, (x, z) => terrain.height(x, z), self.appearance,
);
thirdPerson.setColliders([terrain.mesh]); // terrain is the reliable blocker; add trees/rocks if exposed
```

> `self.appearance` is the same object already used at line 430 for `fpRig.setSkinTone`.
> `terrain.mesh` is the ground mesh added at line 64. Trees/rocks live inside
> `buildVegetation` (added straight to the scene, not returned) — if a colliders group is
> ever exported, append it to the array; terrain-only is fine for v1.

### 3. Toggle key (V) — add ONCE in the setup block, e.g. just after the construct above

```ts
let prevKeyV = false;
const pollViewToggle = (): void => {
  const down = input.down('KeyV');
  if (down && !prevKeyV && input.locked) {
    const nowTP = thirdPerson.toggle(player.position, player.viewYaw);
    fpRig.group.visible = !nowTP;          // hide FP arms in TP, restore in FP
    if (!nowTP) thirdPerson.exit();        // (toggle already called exit; safe no-op)
  }
  prevKeyV = down;
};
```

> `input.down('KeyV')` matches the existing key-poll pattern (`input.down('KeyF')`, line 336).
> `fpRig.group` is `readonly` but public — `.visible` is writable.
> If a dedicated key handler is preferred over polling, bind `KeyV` the same way `KeyC`
> crouch-toggle is edge-detected inside controls.ts — but polling in the loop is simplest
> and keeps controls.ts untouched (see "controls.ts" note below: NO change required).

### 4. Per-frame — inside the `world(dt, time)` loop, REPLACE the fpRig line

Current (line 542-543):

```ts
    rigBob = player.groundSpeed > 0.5 ? rigBob + dt * (2.8 + player.groundSpeed) : 0;
    fpRig.update(dt, weapons.rigState, rigBob, weapons.currentWeapon, weapons.spinPhase);
```

becomes:

```ts
    pollViewToggle();
    rigBob = player.groundSpeed > 0.5 ? rigBob + dt * (2.8 + player.groundSpeed) : 0;
    if (thirdPerson.enabled) {
      // player.update(dt) already ran and wrote the FP camera transform; TP
      // overwrites camera.position + orientation AFTER, so there's no fight and
      // controls.ts needs no change. FP arms are hidden (step 3), so skip them.
      thirdPerson.update(
        dt, player.position, player.viewYaw, player.viewPitch, player.groundSpeed,
      );
    } else {
      fpRig.update(dt, weapons.rigState, rigBob, weapons.currentWeapon, weapons.spinPhase);
    }
```

> ORDER MATTERS: `player.update(dt)` (line 493) runs earlier in the loop and writes the
> first-person camera each frame. `thirdPerson.update` runs LATER (here, line 542 region)
> and overwrites `camera.position` + `camera.lookAt(...)`. Last-writer-wins → the chase cam
> takes the frame. No other code between the two reads the camera transform for sim
> (weapons raycast from camera at line 541 BEFORE this block — that still uses the FP eye
> ray; see caveat below).

### 5. (Optional, recommended) keep weapon aim using the FP eye ray

`weapons.update(dt)` (line 541) runs **before** the rig block, so it still raycasts from
the FP eye/forward — i.e. throwing in TP aims along the player's look vector, NOT the
chase-cam lens. That is the correct, expected TPS behavior (aim = reticle/look, not lens).
**No change needed** — just be aware the crosshair semantics stay look-based. If you later
want over-shoulder lens-aim, that's a Wave-3 polish item, not part of this wiring.

---

## controls.ts — NO CHANGES REQUIRED

`PlayerControls.applyCamera` writes the FP camera every `update(dt)`. We let it run and
then overwrite the transform from `ThirdPersonRig.update` (last-writer-wins). This keeps
controls.ts a single-purpose FP controller and the TP rig a clean overlay. The public
getters the rig consumes already exist: `player.position`, `player.viewYaw`,
`player.viewPitch`, `player.groundSpeed`.

---

## Multiplayer / sim invariant (must stay true after wiring)

- The body the rig spawns is **local-render-only**; it is never serialized and guests
  render their own `RemoteAvatar` for this player.
- The rig writes ONLY `camera.{position,quaternion}` and its own body group. It does not
  call any `session.*`, `sync.*`, `net.*`, `herd.*`, `fauna.*`, or `player` mutator.
- `weapons.update` / `hitTest` / host sim all run on the **unchanged** FP eye position and
  look vector (`player.position`, camera forward as computed before the overlay) — so the
  authoritative sim is identical whether TP is on or off. Verified divergence-safe by
  construction (no shared mutable state touched).

---

## Verification done by the builder (standalone, pre-integration)

- `bunx tsc --noEmit` — clean for `src/player/third-person.ts` + `src/dev/thirdperson-demo.ts`
  (grep'd; whole-project tsc is known-dirty per FACTS.md 2026-06-11).
- Harness `/thirdperson.html` (`src/dev/thirdperson-demo.ts`): fake player orbits a 5m
  circle over flat ground with a box obstacle; chase cam trails the body from behind.
  - Camera-behind-body dot product = **1.00** (perfectly behind).
  - Body feet pinned to y=0, cam at ~2.05m height, trail dist ~3.0m.
  - Walk clip animates: LeftUpLeg rotated 0.425 rad over 0.5s.
  - Console clean (only the known THREE.Clock deprecation warn + a favicon 404).
  - Screenshots: `verification/realism/wave1-thirdperson/chase-01.png`, `chase-02.png`
    (1280×800) — body framed from behind at two circle phases, walking, shadow cast.

## Post-integration checks the orchestrator should run

- Press **V** in-game → FP arms vanish, full body appears behind the player, camera trails.
- Walk/run → body plays walk/run; idle when stopped.
- Back into a tree/rock/wall → camera pulls in (terrain collision is wired; tree colliders
  optional). Press **V** again → back to FP arms, body hidden, no camera pop.
- `bun tests/e2e.ts` stays GREEN (8/8) — TP is never triggered by the e2e (no V press), so
  the FP path is byte-identical.
