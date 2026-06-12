# Fauna (Megaloceros deer + wolf pack) — integration notes

Procedural, Group-hierarchy articulation, no skeletons — same conventions as the
mammoth (origin at ground between feet, +Z forward, deterministic via WORLD_SEED).

## Files
- `src/entities/deer.ts` — `Deer` render class + deer FSM (`stepDeer`).
- `src/entities/wolf.ts` — `Wolf` render class + pack FSM (`stepWolfPack`).
- `src/entities/fauna.ts` — `Fauna` manager (spawning, sim, damage, wire state, hit spheres).
- `src/entities/quadruped.ts` — shared sim state (`Critter`), steering/movement, coat material, slim legs.
- `fauna.html` + `src/dev/fauna-demo.ts` — isolated preview at
  `http://localhost:5199/fauna.html` (G auto-cycle gaits, ArrowUp/Down speed01,
  C wolf creep, A deer alert).

## Public API
```ts
import { Fauna, type FaunaThreat, type FaunaEvent, type FaunaSphere } from './entities/fauna';

const fauna = new Fauna(scene, terrain);          // optional 3rd arg: seed
fauna.onEvent((e) => { ... });
fauna.update(dt, time, threats, herd.state());    // every frame, host-side
fauna.takeDamage(id, dmg, fromDir, kind);          // returns remaining hp
fauna.state();          // AnimalWire[] — kind index 1 = deer, 2 = wolf
fauna.getSpheres();     // hit-test spheres, see below
fauna.isDead(id); fauna.carcassPosition(id);
```
- **Global ids:** deer `0..8`, wolves `100..103`. `takeDamage`'s `kind` param is
  optional/informational — the id alone resolves the animal.
- **threats: FaunaThreat[]** = `{ x, z, id, yaw?, hp? }` per player. Pass `yaw`
  (view heading) and `hp` — wolves only lunge from >120° outside the view dir,
  and low player hp (<40) raises pack courage. Without `yaw` lunges fall back to
  a staggered timer.
- **herdState** (4th arg, optional): `herd.state()` from the mammoth herd. Any
  mammoth with speed01 > 0.75 (CHARGE) within 45 m routs the wolf pack.
- `fromDir` in `takeDamage` = direction the attack travelled (attacker → animal);
  survivors flee along it. Same convention as `MammothHerd.takeDamage`.
- Sim is RNG-free after construction → identical on host and netless solo.

## Events
```ts
type FaunaEvent =
  | { type: 'bite'; wolfId; targetId /* player id */; dmg: 12; x; z }   // apply to player hp
  | { type: 'kill'; id; kind: 'deer' | 'wolf'; x; z }                   // died via takeDamage
  | { type: 'deerkill'; deerId; wolfId; x; z };                          // wolves got there first
```
`deerkill` does NOT also fire `kill` — the pack earned it, not a player. The
carcass is still butcherable (wolves FEED on it; chase them off within ~12 m to
steal it — that's the competition loop).

## Hit-test spheres (`getSpheres()`)
`{ id, kind: 1|2, cx, cy, cz, r, zone: 'head'|'body' }[]`, rebuilt per call from
live sim state — same segment-vs-sphere pattern as `herd-hittest.ts` (test head
first on ties). Deer: body r 0.85 @ +1.45, head r 0.5 led 1.15 m along yaw.
Wolf: body r 0.6 @ +0.6, head r 0.32 led 0.75 m.

**Suggested damage table:** deer 30 hp — head spear 30 (one-shot), body 12
(2-3 hits). Wolf 25 hp — head 25, body 12. Wolf bite on player: 12.

## Behavior summary
- **Deer (9, spawn ~{-260, 140}):** GRAZE (loose spread, cohesion at 80 m) →
  ALERT at 50 m (head-up freeze 1 s, faces threat) → FLEE at 40 m or any damage
  (9 m/s zigzag bound, panic spreads to neighbours within 60 m, regroup via
  cohesion when clear). Deer fear players AND actively hunting wolves.
- **Wolves (4, den {80, 380}):** ROAM a 55 m territory loop (loop center drifts
  toward the deer grounds as `hungerT` grows → guaranteed eventual contact);
  STALK (creep + per-wolf flank arcs) anything within 60 m; deer target =
  weakest-then-nearest, CHASE at 9.8 m/s, bite 10/1.1 s; player target only at
  courage ≥ 0.5: CIRCLE at 12-18 m (tighter when bolder), individual LUNGE from
  behind → `bite` event. Rout: 2+ pack deaths (avoids players permanently,
  still hunts deer) or nearby mammoth CHARGE. FEED at a fresh deer kill ~16-25 s.

## Carcass / butchering
DEAD animals roll onto their side over 1.5 s and stay in scene.
`carcassPosition(id)` for the butcher prompt. **Yield should be small vs
mammoth** — suggested: deer 25 meat (vs mammoth 100), wolf 8.

## Budget (measured in /fauna.html)
- Stag **6,054 tris** (palmate antlers ~1k), hind **4,976**, wolf **2,870**.
- Full spawn: 9 deer + 4 wolves ≈ **62k tris**, ~95 draw calls, no shell fur,
  2 shared 256² canvas-texture materials (one per species, module-cached).

## Tunables
| What | Where |
|---|---|
| Spawn points / counts / hp | consts at top of `fauna.ts` |
| Alert/flee radii, zigzag, flee hold | `stepDeer` in `deer.ts` (50/40/58 m) |
| Pack courage, circle radius, lunge cd | `stepWolfPack` in `wolf.ts` |
| Speeds | `DEER_MS` 9, `WOLF_MS` 9.8 in `fauna.ts` |
| Antler size/rake | `BEAM`, palm transform in `deer.ts` `buildAntlers` |
| Coat palettes | `makeCoat(...)` call sites in `deer.ts` / `wolf.ts` |

## Known limits (acceptable for now)
- No slope-avoid steering (unlike mammoths) — deer/wolves are agile; body
  pitches to terrain via the shared `moveCritter` 2-point sample.
- Walk→gallop blend lerps leg phase offsets; a brief mid-blend shuffle is
  visible at speed01 ≈ 0.5-0.6. Not worth a phase-matcher yet.
- Wolves don't path around trees/water; terrain is open steppe so fine.
- One coat per species; per-instance `group.scale` ±5% is the cheap variety win.
