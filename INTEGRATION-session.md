# Game loop + HUD integration contract

Owner: game-loop builder. Files: `src/game/session.ts`, `src/ui/hud.ts`.
Pure logic + DOM only — neither file touches three.js or the scene graph.

## main.ts wiring (inside `bootGame`, after `player` + `herd` + `spears` exist)

```ts
import { HuntSession, TRAMPLE_DAMAGE, BUTCHER_RANGE } from './game/session';
import { HUD } from './ui/hud';
import { previewTeams } from './net/protocol';

const session = new HuntSession({ mode: 'coop', tribe: self.species });
const hud = new HUD();
hud.bind(session); // vitals/hunger/timer/pips/meat/death overlay now auto-update

hud.toast(net ? `PARTY CODE: ${net.code}` : 'FEED THE TRIBE — Q EATS MEAT', 4000);

// Mode flips to versus the moment a rival-species profile appears (safe any
// time before round end). Call this inside the existing `hello` handler:
//   profiles.set(from, …);
//   session.setMode(previewTeams([...profiles.values()].map(p => ({ ...p, ready: true }))).coop ? 'coop' : 'versus');

// Death → 4s later session emits respawn; CALLER moves the player:
session.on('respawn', (camp) => {
  player.position.x = camp.x;
  player.position.z = camp.z;
  player.position.y = terrain.height(camp.x, camp.z) + 1.7; // eye height
});

// Round end → overlay with CTA. Reload is the simplest full-reset path.
session.on('roundEnd', (r) => hud.showRoundEnd(r, () => location.reload()));
```

### Spear callbacks (replace the empty stubs already in main.ts)

```ts
onThrow: (remaining) => session.setSpears(remaining),
onPickup: (carried) => session.setSpears(carried),
// onHit stays as-is (herd.takeDamage). Keep spears.grantSpear() in mind for kills.
```

### Herd events (replace the `herd.onEvent` stub)

```ts
herd.onEvent((e) => {
  if (e.type === 'trample') {
    const dx = player.position.x - e.x, dz = player.position.z - e.z;
    if (dx * dx + dz * dz < 9) { // within 3 m of that mammoth's trample point
      session.playerHit(TRAMPLE_DAMAGE); // 35
      hud.flashDamage();
    }
  } else if (e.type === 'kill') {
    hud.addKill(`MAMMOTH ${e.memberIndex + 1} FELLED`);
    hud.toast('A MAMMOTH FALLS — BUTCHER IT (E)', 3000);
  }
});
```

### Per-frame, in `world(dt, time)` — AFTER `player.update(dt)`

```ts
session.setSprinting(input.down('ShiftLeft') && player.groundSpeed > 0.5);
session.update(dt);                 // also fires hud updates via bind()
hud.setCompass(player.viewYaw);

// --- butcher loop: nearest harvestable carcass within 3 m ---
let near = -1;
const count = herd.state().length;
for (let i = 0; i < count; i++) {
  if (!herd.isDead(i) || !session.canButcher(i)) continue;
  const c = herd.carcassPosition(i);
  if (!c) continue;
  const dx = player.position.x - c.x, dz = player.position.z - c.z;
  if (dx * dx + dz * dz < BUTCHER_RANGE * BUTCHER_RANGE) { near = i; break; }
}
if (near >= 0) {
  hud.prompt('HOLD E — BUTCHER');     // progress bar fills from session snapshot
  if (input.down('KeyE')) {
    if (session.butcherHold(near, dt) >= 1) hud.toast('+6 MEAT', 1400);
  } else session.butcherStop();
} else {
  session.butcherStop();
  hud.prompt(null);
}

// --- KeyQ = feed (edge-triggered; Input has no pressed-once API) ---
if (input.down('KeyQ')) {
  if (!qLatch) {
    qLatch = true;
    hud.toast(session.feed() ? 'THE TRIBE EATS' : 'NO MEAT', 1100);
  }
} else qLatch = false;
// declare `let qLatch = false;` next to `let rigBob = 0;`
```

## Session API (src/game/session.ts)

- `new HuntSession({ mode?, tribe, roundSeconds? })` — mode defaults `'coop'`, round 720 s.
- `update(dt)` — drains hunger 1.4/s, ticks timer, regens hp 2/s after 8 s
  no-damage, drains/regens stamina (12/s sprint, 14/s regen), ticks respawn,
  checks win/lose, emits `update` snapshot every call.
- `feed()` → boolean — 1 meat → +18 hunger (anywhere for now; camp-gating later).
- `playerHit(dmg)` — hp 0 → emits `death`, respawns 4 s later via `respawn` cb
  with `{x:0,z:8}` (CAMP). **Session never moves the player — caller does.**
- `butcherHold(idx, dt)` → 0..1 progress, exactly 1 on harvest (+6 meat +6 tribe
  score, max 3 harvests per carcass). `butcherStop()`, `canButcher(idx)`.
- `setSpears(n)`, `setSprinting(b)`, `setMode(m)`, `setHunger(v)` (guest mirror),
  `addTribeMeat(species, n)` (remote `meat` GameEvents → score only).
- `on('update'|'death'|'respawn'|'roundEnd', cb)` — multi-listener, returns `this`.
- `snapshot()` → `SessionSnapshot` (hp, stamina, spears, meat, hunger, timeLeft,
  scores, dead, respawnIn, butcherProgress, ended).

Win/lose: **coop** — hunger > 0 when timer ends = WIN; hunger hits 0 = LOSE.
**versus** — your hunger hitting 0 = instant loss (other tribe wins); otherwise
highest tribe meat at timer end (`winner: Species | 'tie'`). Hunger math: 100
drains in ~71 s; one meat buys ~13 s — a 12-min coop round needs ~50 meat ≈ 9
butchers ≈ 3 mammoths. That IS the game loop.

## HUD API (src/ui/hud.ts — injects `#ph-hud-style`, z-index 900 < lobby's 1000)

- `bind(session)` — auto-wires vitals, hunger (pulses red < 25), timer, spear
  pips, meat count, butcher progress bar, death overlay (+countdown).
- `setCompass(yaw)` — player.viewYaw, radians; 0 = north (−Z), +yaw turns left.
- `prompt(text | null)`, `toast(text, ms?)`, `addKill(text)` (top-left, max 5),
  `flashDamage()` (red vignette), `showRoundEnd(result, onRestart)`,
  `dispose()`.

## P3-snapshot / multiplayer notes (for when host-authoritative combat lands)

- Host runs the only authoritative session for hunger/scores. Broadcast hunger +
  scores piggybacked on `Snapshot.events` (`meat` GameEvent already exists);
  guests call `session.addTribeMeat(profiles.get(e.byPlayer)!.species, e.amount)`
  and `session.setHunger(hostHunger)`.
- Guests still run their own hp/death/respawn locally (trample is host-detected →
  needs a future `damage` event; fine to defer).
- `feed()` on a guest should ALSO emit a net event so the host applies it —
  protocol addition for the net owner, not this module.
