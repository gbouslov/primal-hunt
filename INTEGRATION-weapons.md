# Weapons + FP rig integration contract (supersedes INTEGRATION-spear.md)

Owner: weapons builder. Files: `src/player/weapons.ts`, `src/player/weapon-meshes.ts`,
`src/player/fp-rig.ts`, `src/player/spear.ts` (legacy, delete after migration).

Four period-authentic weapons on the proven spear ballistics core (same substep sim,
same gravity, same intersect contract):

| Slot | Weapon | Projectile | Speed | Windup | Cooldown | Ammo | On terrain |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Digit1 | Spear | `spear` | 26 m/s | none | none | 3, retrievable | sticks |
| Digit2 | Atlatl | `dart` | 38 m/s (flatter arc) | 0.5 s hold | none | 4 darts, retrievable | sticks |
| Digit3 | Sling | `stone` | 30 m/s | 0.8 s spin-up | 2.2 s reload (pebble) | unlimited | despawns + dust |
| Digit4 | Rock | `rock` | 14 m/s lob (+0.35 up-bias) | none | 1.0 s | unlimited | despawns + dust + distract |

Controls: hold **RMB/KeyF** to aim, hold **LMB** (windup) and release while still aiming
to throw. Releasing before the windup requirement = cancel, no ammo spent. **Digit1–4**
switch weapons (0.4 s lower/raise; the held mesh swaps at the midpoint). Sling stones
always report zone `'body'` in `onHit` — blunt class, good vs deer/small game, taps mammoths.

## main.ts migration diff (~12 changed lines)

```diff
-import { SpearSystem } from './player/spear';
+import { WeaponSystem } from './player/weapons';

-const spears = new SpearSystem(
+const weapons = new WeaponSystem(
   engine.camera,
   terrain,
   engine.scene,
   engine.renderer.domElement,
   {
-    onThrow: () => {},
-    onStick: () => {},
-    onHit: (targetId, zone) => {
-      const idx = Number(targetId.split('-')[1]);
-      const dir = engine.camera.getWorldDirection(new THREE.Vector3());
-      herd.takeDamage(idx, zone === 'head' ? 20 : 10, { x: dir.x, z: dir.z });
-    },
-    onPickup: () => {},
+    onThrow: (kind, remaining) => {/* HUD: ammo + weapon icon */},
+    onStick: (point, kind, remaining) => {/* optional thunk SFX */},
+    onHit: (targetId, zone, point, kind) => {
+      const idx = Number(targetId.split('-')[1]);
+      const dir = engine.camera.getWorldDirection(new THREE.Vector3());
+      herd.takeDamage(idx, DAMAGE[kind][zone], { x: dir.x, z: dir.z });
+    },
+    onPickup: (kind, carried) => {/* HUD ammo */},
+    onSwitch: (kind) => {/* HUD weapon highlight */},
+    onDust: (point, kind) => {/* small dust puff at point */},
+    onDistract: (point) => {/* rock thud — future aggro/distraction hook */},
   },
   {
     isAimKeyDown: () => input.down('KeyF'),
     isActive: () => input.locked,
+    isKeyDown: (code) => input.down(code), // polled with 'Digit1'..'Digit4'
   },
 );
-spears.setIntersect((from, to) => hitTest.intersect(from, to));
+weapons.setIntersect((from, to) => hitTest.intersect(from, to)); // contract UNCHANGED

-    spears.update(dt);
+    weapons.update(dt);
     rigBob = player.groundSpeed > 0.5 ? rigBob + dt * (2.8 + player.groundSpeed) : 0;
-    fpRig.update(dt, spears.rigState, rigBob);
+    fpRig.update(dt, weapons.rigState, rigBob, weapons.currentWeapon, weapons.spinPhase);
```

Damage table belongs in main.ts (the system only delivers `kind` + `zone`), e.g.:

```ts
const DAMAGE: Record<ProjectileKind, { head: number; body: number }> = {
  spear: { head: 20, body: 10 }, // current wired values
  dart: { head: 24, body: 12 }, // atlatl energy bonus — orchestrator's call
  stone: { head: 4, body: 4 }, // zone arrives as 'body' always (blunt)
  rock: { head: 2, body: 2 }, // distraction tool, not a killer
};
```

After migration compiles, **delete `src/player/spear.ts`** and retire
INTEGRATION-spear.md (kept only so the pre-migration main.ts keeps building).

## Intersect callback — UNCHANGED from SpearSystem

`weapons.setIntersect(fn)` takes the exact same `(from, to) => { hit, point, targetId, zone } | null`
segment test (<= ~2cm segments, up to ~96 calls/frame per airborne projectile — keep it
O(targets) sphere/capsule math). `WeaponHit`/`IntersectFn` are structurally identical to
`SpearHit`/the old `IntersectFn`; `HerdHitTest` needs zero changes.

On a target hit the projectile despawns and `onHit(targetId, zone, point, kind)` fires —
the herd owns any stuck-in-animal visual and may return spear/dart ammo later via
`weapons.grantAmmo('spear' | 'dart')` (`grantSpear()` kept as an alias).

## Public surface

- `weapons.rigState: RigState` — `'carry'|'aim'|'windup'|'release'|'empty'|'recover'|'switch'|'reload'`
- `weapons.currentWeapon: WeaponKind` — `'spear'|'atlatl'|'sling'|'rock'` (feed to `fpRig.update`)
- `weapons.spinPhase: number` — sling whirl phase, radians; 0 when idle. Feed to `fpRig.update`
  and to audio for the whoosh cadence (one whoosh per 2π).
- `weapons.carried: number` — current weapon's ammo (`Infinity` for sling/rock — HUD should
  render the infinity case, e.g. `Number.isFinite(n) ? n : '∞'`)
- `weapons.ammo(weapon)`, `weapons.stuckCount`
- `weapons.grantAmmo(kind)`, `weapons.grantSpear()`, `weapons.setIntersect(fn|null)`, `weapons.dispose()`
- Mesh builders (from `weapon-meshes.ts`): `buildSpearMesh()`, `buildDartMesh()`,
  `buildStoneMesh()`, `buildRockMesh()`, tips at local `-TIP_OFFSET[kind]` on -Z
  (spear 1.3, dart 0.82). `buildSpearMesh`/`SPEAR_TIP_OFFSET` still re-exported from fp-rig.

## FP rig (arms + per-weapon viewmodels)

- `fpRig.update(dt, state, bobPhase, weapon = 'spear', spinPhase = 0)` — old 3-arg calls
  still compile (legacy SpearSystem path renders the spear viewmodel).
- Per-weapon pose sets (carry/aim/windup/release variants) with shared-arm + swapped held
  meshes: atlatl board with dart nocked on top, sling with dangling pouch (whirled by
  `spinPhase` during windup), rock cupped in the palm.
- **Arms are now the focal point** (user directive): thick forearm + fur wrist-wrap + wide
  palm + two bent finger rows, sized for FOV 72 — at 0.38–0.46 m from camera the forearm's
  0.14 m silhouette spans ~20% of frame height; carry poses raised to y ≈ -0.3 so hands sit
  inside the frame (bottom edge at z -0.46 is y -0.33), not below it like the old rig.
- **Two-handed poses**: the left arm slides into frame (bottom-left) for the atlatl
  aim/windup (off-hand steadies the dart) and the sling windup (spin). It parks below the
  frame otherwise.
- **`fpRig.setSkinTone(color: THREE.Color | number)`** — re-tints both arms (one shared
  skin material); the customization system calls this. Default `0xb08a64`.

## §evolution — gun-game arsenal (EVOLUTION-MODE.md ladder)

Seven additional weapons share the same core. All stats in `DEFS` (weapon-meshes.ts);
`EVOLUTION_TIERS` maps rung 1..11 → WeaponKind (rung 11 = rock-only full circle).

| Weapon | Attack | Numbers |
| --- | --- | --- |
| sharpStone | thrown rock variant, tumbles | 16 m/s, lob 0.25, 1s cd, unlimited |
| club | LMB melee swing (no aim needed) | 0.45s swing, 2.2m, 70° arc |
| throwingStick | thrown, curves left (kylie) | 22 m/s, lateral 5 m/s², spins |
| woodenSpear | throw + aimed-LMB-tap jab | 24 m/s / jab 1.8m 0.35s, 3 carried |
| heavySpear | slow heavy throw + jab | 20 m/s, 0.7s windup / jab 2.0m, 2 carried |
| bow | hold LMB to draw (no RMB needed) | 0.3–1.1s draw → 18–46 m/s, arrows stick, 10 carried |
| bareHands | LMB strike | 1.2m, 0.3s — rung-11 finisher |

**Input matrix (LMB always does something — playtest directive):**

| Held weapon | LMB unaimed | aim+LMB hold ≥ windup, release | aim+LMB tap < windup |
| --- | --- | --- | --- |
| club / bareHands | swing | swing | swing |
| woodenSpear / heavySpear (ammo>0) | jab | THROW | jab |
| spear/atlatl/sling/rock/sharpStone/throwingStick (ammo>0) | quick bash (1.5m, 0.3s) | THROW | cancel (unchanged) |
| bow (arrows>0) | draws — release ≥0.3s fires | same (RMB optional) | cancel |
| ANY weapon, ammo 0 | bare-hand punch | — | punch |

Hunt main.ts is untouched: bash/punch animate via rigState `'swing' | 'jab'` and only
deal damage once the mode wiring registers `setMeleeIntersect` (null in hunt = whiff).

**New public surface (additive — hunt surface above is byte-identical):**

- `weapons.configure({ allowed?, current?, ammoOverrides?, accuracyErrorRad?, throwSpeedMul? })`
  — evolution rung swap: `configure({ allowed: ['bow'], current: 'bow', accuracyErrorRad: 0.02, throwSpeedMul: 0.95 })`.
  Error cone + speed mul apply at launch (species feel). `ammoOverrides: { woodenSpear: Infinity }` also
  disables walk-over pickup for that weapon (pool reads as full).
- `weapons.setMeleeIntersect((origin, dir, range, arcRad) => MeleeHit | null)` — PvP/bot owner
  implements an arc test (3-ray fan vs hit spheres recommended, melee.ts doc). Strikes land at
  45% of swing; `onMeleeSwing(weapon)` fires at start, `onMeleeHit(targetId, point, weapon)` on contact.
- `weapons.drawPhase` 0..1 (bow), `weapons.meleePhase` 0..1, `weapons.rigState` may now be `'swing' | 'jab'`.
- `weapons.spinPhase` doubles as bow drawPhase while drawing — the unchanged
  `fpRig.update(dt, rigState, bob, weapon, spinPhase)` call animates the nocked-arrow slide for free.
- `onHitAny(targetId, zone, point, kind, power)` fires for EVERY projectile (evolution damage
  path; `power` = bow draw 0..1, 1 otherwise). Legacy `onHit` still fires only for the 4 hunt kinds.
- `fpRig.setSpeciesLook({ furCoverage, armScale, skinTone })` — 4 pelt bands per forearm recede
  elbow-ward as furCoverage drops 1→0 (hunt default 0 = bare + wrist wrap), arms rescale, skin re-tints.
- Craftsmanship pass (playtest directive): knapped-flint vertex jitter (`knap`), criss-cross sinew
  lashings (`sinewWrap`), worn leather grips, knotted-pine grain diff+rough maps on wood
  (public/assets/textures/knotted_pine_bark, tinted twice for tone variation).

## Tunables

| Const | Where | Value | Meaning |
| --- | --- | --- | --- |
| `DEFS` | weapon-meshes.ts | table above | per-weapon speed/windup/cooldown/ammo |
| `GRAVITY` | weapons.ts | 16 m/s² | shared by all projectiles (atlatl is flatter via speed) |
| `SUBSTEP` / `MAX_STEPS` | weapons.ts | 0.02 m / 96 | collision step (96 covers 38 m/s at 50ms) |
| `PICKUP_RANGE` / `MAX_STUCK` | weapons.ts | 1.6 m / 8 | spear+dart walk-over pickup / world cap |
| `SWITCH_S` | weapons.ts | 0.4 s | weapon lower/raise |
| `SPIN_BASE..SPIN_MAX` | weapons.ts | 4→18 rad/s over 0.8s | sling whirl ramp (audio cadence) |
| `VM_SCALE` | fp-rig.ts | per-weapon | viewmodel scale, parts < ~0.9 m from camera |
| `OFFHAND_IN/OUT` | fp-rig.ts | camera-space | left-arm two-handed targets |
