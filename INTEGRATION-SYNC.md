# Animal sync integration guide (P3)

Owner: net-sync builder. Files delivered: `src/net/sync.ts` (new),
`src/net/room.ts` (+`sendHit`/`onHit` on a new `hit` action channel),
`src/net/protocol.ts` (+`HitMsg`, +`trample`/`alert` GameEvent variants),
`src/entities/herd.ts` (+`applyWire` — the one permitted narrowly-scoped
addition, marked "guest-mode net apply").
Validated with `bunx tsc --noEmit` (clean, 2026-06-11). No new channels beyond
`hit`; snapshots ride the EXISTING `snap` channel.

## What this fixes

- Guests constructed the herd but never updated it → frozen animals. Now
  GuestSync drives every mammoth from interpolated 10Hz host snapshots.
- Guest spear hits silently did local-only damage. Now guests report hits to
  the host (`hit` channel); the host validates (animal alive), applies
  `herd.takeDamage`, and the result returns via snapshot `hp` + `kill` events.

## main.ts — exact wiring diff

### 1. Imports (top of file)

```ts
import { createSync, damageFor, promoteToHost, type SyncPair } from './net/sync';
import type { GameEvent } from './net/protocol';   // merge into existing type import
```

### 2. After `const player = new PlayerControls(...)` (line ~31), before the SpearSystem block

```ts
const sync: SyncPair = net ? createSync(net, herd) : { host: null, guest: null };
```

(`SyncPair`'s fields are mutable on purpose — host migration swaps them.)

### 3. Replace the `onHit` callback inside the SpearSystem options (lines 43–48)

```ts
onHit: (targetId, zone) => {
  const idx = Number(targetId.split('-')[1]);
  const dir = engine.camera.getWorldDirection(new THREE.Vector3());
  if (sync.guest) {
    // Guest: report only. Authoritative hp/kill comes back in the next snapshot.
    sync.guest.reportHit(idx, zone, { x: dir.x, z: dir.z });
  } else {
    sync.host?.noteLocalHit(idx); // kill attribution for the host's own spears
    herd.takeDamage(idx, damageFor(zone), { x: dir.x, z: dir.z });
  }
},
```

### 4. Replace the herd-update gate inside `world()` (lines 62–65)

```ts
// Host (or solo) simulates; guests interpolate host snapshots instead.
if (!net || net.isHost) {
  herd.update(dt, time, [{ x: player.position.x, z: player.position.z, id: 'self' }]);
  sync.host?.update(dt);          // 10Hz snapshot broadcast (no-op between ticks)
} else {
  sync.guest?.update(dt, time);   // drives herd.applyWire per animal
}
```

`hitTest.refresh(herd, terrain)` stays where it is and now works on guests too:
`herd.state()` reflects the applied wires, so guests get correct local spear
collision against moving animals.

### 5. Net section — event toasts + host migration (after `net.onPeerLeave`, lines ~98–107)

```ts
const onGameEvent = (e: GameEvent) => {
  // HUD toasts: e.type === 'kill' | 'trample' | 'alert' (hit/meat arrive in P6).
};
if (sync.host) sync.host.onEvent = onGameEvent;
if (sync.guest) sync.guest.onEvent = onGameEvent;

net.onHostChange = (newHost: string, _prevHost: string) => {
  if (newHost === net.selfId && sync.guest) {
    // We were elected: stamp last snapshot state into the herd, start simulating.
    sync.host = promoteToHost(net, herd, sync.guest);
    sync.host.onEvent = onGameEvent;
    sync.guest = null;
  }
  // Other guests do nothing: GuestSync detects the new sender automatically
  // (snapshot `from` changed) and resets its clocks/buffers.
};
```

This **replaces** the current `showHostLostOverlay()` branch — with promotion,
host loss no longer ends the round. Keep the overlay import only if you want
it as a fallback for the `net.playerCount === 1` case.

**Documented limitation:** on migration, behavior modes reset to GRAZE.
Positions, yaw and hp carry over via `applyFinal()`; DEAD is reconstructed
from `hp <= 0`, so carcasses persist. A mid-charge mammoth will briefly calm
down — accepted, not worth a mode-on-the-wire field yet.

### 6. Optional (recommended): remote players as threats on the host

The host currently only feeds its own position into `herd.update`. To make
mammoths react to guests, hoist a threats array above `world()`:

```ts
const threats: Threat[] = [];                       // import type { Threat } from './entities/herd'
// inside world(), host branch:
threats.length = 0;
threats.push({ x: player.position.x, z: player.position.z, id: 'self' });
herd.update(dt, time, threats);
```

and in the net loop (where remotes are sampled, lines ~147–151) push each
sampled remote position: `threats.push({ x: s.x, z: s.z, id })`. Guests don't
need this — they don't simulate.

## Consolidation path (note for P4+)

- `Snapshot.players` stays `[]`: the interim 10Hz `pstate` lobby broadcast
  still owns player presence. When host-authoritative player sim lands,
  fill `players` in `HostSync.update` (add a player-state source the same way
  `addSource` works for animals) and delete the pstate branch from main.ts —
  one snapshot stream, no second mesh.
- Fauna: `sync.host.addSource(() => fauna.state())`. Ids are concatenated into
  one `AnimalWire[]`, so **offset fauna ids by 1000** to avoid colliding with
  herd indices 0..N-1. GuestSync already routes by `kindIdx` (0 = mammoth →
  herd); add a fauna applier branch in `GuestSync.update` when fauna exists.

## API quick reference (src/net/sync.ts)

- `createSync(net, herd) → { host, guest }` — exactly one non-null (`net.isHost`).
- `HostSync`: `update(dt)` (10Hz send), `addSource(fn)`, `noteLocalHit(id)`,
  `onEvent` (local mirror of broadcast events). Validates guest hits: mammoth
  kind + animal alive; otherwise trusts (party play, by design).
- `GuestSync`: `update(dt, time)` (interpolate + `herd.applyWire`),
  `reportHit(id, zone, dir)`, `onEvent` (snapshot events for HUD), `applyFinal()`.
- `promoteToHost(net, herd, guest) → HostSync` — host-migration handoff.
- `WireBuffer`: generic AnimalWire interp (push wire+t, sample(renderT);
  lerps x/z/speed01, shortest-arc yaw, snaps hp/kind; 120ms delay).
- `damageFor(zone)`: head 20 / body 10 — single source of truth, used by both
  the host hit handler and main.ts's local-hit path.

`herd.applyWire(i, x, z, yaw, speed01, hp, dt, time)` — guest-mode net apply:
sets sim fields, grounds the group on terrain with slope pitch, runs the gait
via `mammoth.update`, folds the carcass when `hp <= 0`.
