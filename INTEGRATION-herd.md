# Mammoth herd — integration notes

## Files
- `src/entities/herd.ts` — `MammothHerd`: spawning, flocking, mode steering, damage/death, wire state.
- `src/entities/animal-state.ts` — `Member` sim state + pure mode FSM (`stepMode`), unit-testable headless.

## Wiring into main.ts
```ts
import { MammothHerd } from './entities/herd';

// in bootGame(), right after `const grass = new GrassSystem(...)` (main.ts ~line 23):
const herd = new MammothHerd(engine.scene, terrain, { seed: WORLD_SEED }); // count=7, spawn {x:220,z:-180} default
herd.onEvent((e) => {
  // e = { type: 'trample' | 'kill' | 'alert', memberIndex, x, z }
  // trample → damage the player if close; kill → spawn meat; alert → audio sting
});

// inside the `world` loop (main.ts ~line 28), after player.update(dt):
herd.update(dt, time, [{ x: player.position.x, z: player.position.z, id: 'self' }]);
```
Threats are positional only — pass every hostile hunter (local player on host; on P3 snapshots, all players). Peers should NOT run `herd.update` once snapshots exist; host is authoritative.

## API
```ts
new MammothHerd(scene, terrain, { count?: 7, spawnCenter?: {x:220,z:-180}, seed?: number });
herd.update(dt, time, threats: {x,z,id}[]);   // every frame (host)
herd.takeDamage(i, amount, fromDir?) => hp;   // fromDir = attack travel dir (attacker→mammoth); it flees along it
herd.onEvent(cb);                             // 'trample' (CHARGE reached <2.5m, 1.2s cooldown), 'kill', 'alert'
herd.state() => AnimalWire[];                 // [id, kind=0, x, z, yaw, speed01, hp] — drop into Snapshot.animals
herd.isDead(i); herd.carcassPosition(i);      // Vector3 | null
```

## Behavior summary
- **GRAZE** — wander 0–0.15 speed01, cohesion to centroid >60 m, separation <8 m, slope(>0.6) + world-bound avoidance.
- **ALERT** — threat <35 m: stop, face it 1.5 s, then herd-wide FLEE. Relaxes if threat >45 m.
- **FLEE** — 1.0 speed01 away from threat for 25 s; contagious (one fleer panics all grazers); non-matriarch members blend their away-vector with member 0's flee direction (matriarch-follow).
- **CHARGE** — provoked only: `takeDamage` while threat <20 m, or threat <8 m continuously for 2 s (works from GRAZE/ALERT/FLEE — a cornered fleer turns). Runs AT threat, turn rate 0.6 rad/s, emits `trample` at <2.5 m, gives up after 12 s → FLEE.
- **WOUNDED** — hp <30: flees at 0.6, drops to 0.1 limp when threat >60 m. Overrides CHARGE.
- **DEAD** — hp ≤0: emits `kill`, gait freezes, body rolls 0.45 rad over 2 s (eased), stays as carcass. Member is skipped in flocking/centroid.

Movement: 4.5 m/s at speed01=1 (matches mammoth gait, minimal foot-slide), turn rate 1.2 rad/s (0.6 charging), y = `terrain.height`, body pitched gently to slope (clamped ±0.3 rad, rotation order YXZ).

## Determinism
Spawn layout (positions, yaws, scales) is fully deterministic via `mulberry32(seed)`; default seed `WORLD_SEED + 4242`. `update` is RNG-free (wander uses time-based sin), so same seed + same dt/threat sequence → same result. dt is clamped to 0.1 s. Host-authoritative net only needs loose determinism — host broadcasts `state()`.

## Draw-call note for the orchestrator
All 7 members share **one** `FurMaterialSet(10)` → one shader program / one time uniform, but shells are separate meshes: **~63 draws per mammoth ≈ 441 draws + 7×~18k tris base hulls** for the full herd. If frame budget suffers at P-verification:
1. Cheapest: construct the herd's `FurMaterialSet(6)` and raise `furMesh` strides in `mammoth.ts` — fur cost scales linearly (per INTEGRATION-mammoth.md).
2. Later: shared-material instancing / distance-based shell LOD. Do **not** redesign the mammoth for this.

## Testing
FSM smoke test (9 cases: all transitions incl. cornered-fleer charge, wounded override, terminal DEAD) run headless via bun against `animal-state.ts` — all pass, 2026-06-11. Visual herd behavior needs an in-game pass (verifier agent) since fur textures require DOM canvas.
