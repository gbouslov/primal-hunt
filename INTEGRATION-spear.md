# Spear + FP rig integration contract

Owner: hunting-mechanics builder. Files: `src/player/spear.ts`, `src/player/fp-rig.ts`.

## main.ts wiring (inside `bootGame`, after `player` is constructed)

```ts
import { FPRig } from './player/fp-rig';
import { SpearSystem } from './player/spear';

const fpRig = new FPRig(engine.camera, engine.scene);
const spears = new SpearSystem(
  engine.camera,
  terrain,
  engine.scene,
  engine.renderer.domElement,
  {
    onThrow: (remaining) => {/* HUD ammo update */},
    onStick: (point, remaining) => {/* optional thunk SFX / HUD */},
    onHit: (targetId, zone, point) => {/* herd applies damage */},
    onPickup: (carried) => {/* HUD ammo update */},
  },
  {
    isAimKeyDown: () => input.down('KeyF'),
    isActive: () => input.locked, // mouse buttons ignored when pointer isn't locked
  },
);

// Per-frame, in the world(dt, time) callback, AFTER player.update(dt):
let rigBob = 0; // declare outside the callback
// ...
spears.update(dt);
rigBob = player.groundSpeed > 0.5 ? rigBob + dt * (2.8 + player.groundSpeed) : 0;
fpRig.update(dt, spears.rigState, rigBob);
```

Notes:

- `FPRig` adds `engine.camera` to the scene if it has no parent (camera-children
  don't render otherwise). Harmless if something else already added it.
- `SpearSystem` attaches its own `mousedown`/`contextmenu` listeners on the canvas
  and `mouseup` on `window`. It never touches `core/input.ts`.
- Controls: hold **RMB or KeyF** to aim, press **LMB** (windup) and **release** it
  while still aiming to throw. Ammo starts at 3, max 3.
- Walk within **1.6 m** (horizontal) of a terrain-stuck spear to auto-pick it up
  (only when carrying < 3). Max **8** stuck spears; the oldest despawns.

## Intersect callback the herd must satisfy

```ts
spears.setIntersect((from: THREE.Vector3, to: THREE.Vector3) => {
  // Test the world-space segment from->to against all living targets.
  // Segments are <= ~2cm long and this is called per substep, up to
  // ~96 calls/frame per airborne spear (max 3 airborne) — keep it O(targets)
  // sphere/capsule math, no raycaster allocation.
  // Return null on miss, or:
  return {
    hit: true,
    point: impactWorldPos, // THREE.Vector3 (may be a shared temp; SpearSystem doesn't retain it)
    targetId: 'mammoth-3', // stable id the herd understands
    zone: 'head',          // 'head' | 'body' — damage multiplier is the herd's business
  };
});
```

On a target hit the projectile despawns and `onHit` fires — the herd owns any
stuck-in-animal visual and may return ammo later via `spears.grantSpear()`.

## Public surface

- `spears.rigState: RigState` — `'carry' | 'aim' | 'windup' | 'release' | 'empty' | 'recover'`
- `spears.carried: number`, `spears.stuckCount: number`
- `spears.grantSpear(): boolean`, `spears.setIntersect(fn | null)`, `spears.dispose()`
- `buildSpearMesh()` (from `fp-rig.ts`) — shared-geometry spear, tip at local `-SPEAR_TIP_OFFSET` (-1.3m) on -Z

## Tunables (top of `spear.ts` / `fp-rig.ts`)

| Const | Value | Meaning |
| --- | --- | --- |
| `THROW_SPEED` | 26 m/s | initial speed along camera ray |
| `GRAVITY` | 16 m/s² | effective half-ish-scale gravity; 12–20 sane band |
| `SUBSTEP` | 0.02 m | collision resolution per integration step |
| `PICKUP_RANGE` | 1.6 m | horizontal auto-pickup radius |
| `MAX_CARRY` / `MAX_STUCK` | 3 / 8 | ammo cap / world spear cap |
| `RELEASE_S` | 0.18 s | throw snap duration (rig pose mirrors it) |
| `VM_SCALE` (fp-rig) | 0.38 | viewmodel spear scale, keeps parts < ~0.9 m from camera |
| `SWAY_MAX`, `BOB_X/Y` (fp-rig) | 0.045 / 0.012 / 0.014 | look-sway clamp and walk-bob amplitudes |
