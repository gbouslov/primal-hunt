# Net + Lobby integration guide (P5)

Owner: netcode builder. Files delivered: `src/net/protocol.ts`, `src/net/room.ts`,
`src/ui/lobby.ts`, `src/ui/lobby.css` (+ `src/ui/lobby.css.d.ts` typing shim).
Validated with `bunx tsc --noEmit` (clean, 2026-06-11). No index.html changes needed —
lobby.ts imports its stylesheet and Vite injects it.

## Trystero v0.25 facts (differ from older docs)

- `import { joinRoom, selfId } from 'trystero'` → **nostr** strategy (the package
  re-exports `@trystero-p2p/nostr`). Torrent is at `trystero/torrent` if ever needed.
- `makeAction(name)` returns an **object** `{ send, onMessage }`, not the classic
  `[send, receive]` tuple. Receivers are assigned: `act.onMessage = (data, {peerId}) => …`.
- `room.onPeerJoin` / `onPeerLeave` are **assignable properties**, not register functions.
- All of this is already wrapped by `NetRoom` — game code never touches trystero directly.

## main.ts — exact wiring

Replace the current boot (which jumps straight into the world) with a lobby gate:

```ts
import { Engine } from './core/engine';
import { Input } from './core/input';
import { Terrain } from './world/terrain';
import { SkySystem } from './world/sky';
import { buildVegetation } from './world/vegetation';
import { PlayerControls } from './player/controls';
import { Lobby, showHostLostOverlay } from './ui/lobby';
import { RemotePlayerBuffer } from './net/room';
import { encodePlayer, decodePlayer } from './net/protocol';
import type { PlayerProfile, Snapshot } from './net/protocol';

new Lobby(({ net, self }) => bootGame(net, self));

function bootGame(net: NetRoom | null, self: PlayerProfile) {
  // …existing engine/terrain/sky/player setup from today's main.ts…

  if (!net) { engine.start((dt) => { player.update(dt); sky.update(player.position); }); return; }

  // ---- shared session state ----
  const profiles = new Map<string, PlayerProfile>([[self.id, self]]);
  // (P4 avatars) populate profiles for peers from the lobby roster — simplest:
  // re-broadcast profiles over net.sendLobby({kind:'update', …}) or pass roster
  // through the Lobby session later; for now decodePlayer falls back gracefully.
  const remoteBuffers = new Map<string, RemotePlayerBuffer>();
  let simT = 0;            // host sim clock (s)
  let snapAccum = 0;       // 15Hz snapshot timer
  let lastSnapT = 0;       // newest received snapshot t (guests)
  let sinceSnap = 0;       // local seconds since that snapshot (guests)

  net.onPeerLeave = (id) => { remoteBuffers.delete(id); /* + remove avatar mesh */ };
  net.onHostChange = (_newHost, prevHost) => {
    // Mid-game host loss ends the round (host migration is out of scope, per PLAN).
    if (prevHost !== net.selfId) showHostLostOverlay();
  };

  if (net.isHost) {
    net.onInput((cmd, from) => { /* (P3+) apply guest InputCmd to their sim body */ });
    engine.start((dt) => {
      simT += dt;
      player.update(dt); sky.update(player.position);
      // …host also steps animals here (P2/P3)…
      snapAccum += dt;
      if (snapAccum >= 1 / 15) {
        snapAccum = 0;
        const snap: Snapshot = {
          t: simT,
          players: [ encodePlayer({ id: self.id, x: player.position.x, y: player.position.y,
            z: player.position.z, yaw: /* player yaw */, pitch: /* player pitch */,
            anim: 'idle', species: self.species, name: self.name }),
            /* …plus one encodePlayer per simulated guest… */ ],
          animals: [], // (P2) animals.map(encodeAnimal)
          events: [],  // (P3) drained hit/kill/meat queue
        };
        net.sendSnapshot(snap);
      }
    });
  } else {
    net.onSnapshot((snap) => {
      lastSnapT = snap.t; sinceSnap = 0;
      for (const pw of snap.players) {
        if (pw[0] === net.selfId) continue; // (P3+) reconcile self if desired
        let buf = remoteBuffers.get(pw[0]);
        if (!buf) remoteBuffers.set(pw[0], (buf = new RemotePlayerBuffer()));
        buf.push(decodePlayer(pw, profiles), snap.t);
      }
      // (P2) snap.animals → decodeAnimal → animal proxies; (P3) snap.events → fx/HUD
    });
    let seq = 0;
    engine.start((dt) => {
      player.update(dt); sky.update(player.position); // local prediction
      sinceSnap += dt;
      net.sendInput({ seq: seq++, moveX: /* wish x */, moveZ: /* wish z */,
        yaw: /* yaw */, pitch: /* pitch */, sprint: false, throwing: false });
      const renderT = lastSnapT + sinceSnap;          // estimated host time
      for (const [id, buf] of remoteBuffers) {
        const s = buf.sample(renderT);                // 120ms interp delay built in
        if (s) { /* (P4) drive remote avatar mesh: s.x/y/z, s.yaw, s.pitch, s.anim */ }
      }
    });
  }
}
```

Notes for the integrator:

- `PlayerControls` currently keeps `yaw`/`pitch` private — expose getters (or a
  `state()` method) so main.ts can fill `encodePlayer` / `sendInput`. That edit is
  outside net ownership, so it is left to you.
- **Solo = identical path**: `net === null` skips all net calls; nothing else differs.
  If you prefer one code path, treat solo exactly like host (the host branch with
  `net?.sendSnapshot(...)` optional-chained works fine).
- Guests still run `player.update(dt)` locally (client-side prediction for self);
  the host's authoritative version of *other* players is what gets interpolated.
  Until P3 adds host-side guest simulation, the pragmatic interim is: host echoes
  each guest's last InputCmd-derived state — or simpler, guests include their own
  state and the host trusts positions until combat lands (documented tradeoff).
- Input capture conflict: the lobby is up before `new Input(...)` ever grabs the
  canvas, and removes itself on start, so no pointer-lock/keyboard conflicts.

## API surface (quick reference)

`NetRoom` (src/net/room.ts):
- `new NetRoom(code)` — joins `'ph-' + CODE` (uppercased), appId `primal-hunt-v1`.
- `isHost` / `host` / `peers` / `playerCount` / `selfId` / `code`.
- Host election: lexicographically smallest known peer id; alone ⇒ you are host.
  `onHostChange(newHost, prevHost)` fires on every re-election (join AND leave).
- Channels: `sendInput/onInput` (guest→host, auto-targeted at host, no-op when host),
  `sendSnapshot/onSnapshot` (host→all or one), `sendLobby/onLobby`, `sendPing/onPing`
  (world-marker ping `{x,z}`), `latency(peerId)` (RTT ms), `leave()`.
- `RemotePlayerBuffer`: `push(state, snapT)` + `sample(renderT)` → lerped
  `PlayerState | null` (linear pos/pitch, shortest-arc yaw, 120ms delay, drops
  out-of-order pushes).

`Lobby` (src/ui/lobby.ts):
- `new Lobby(onStart)` — appends overlay to `<body>`, removes itself on start.
- `onStart({ net, self })` — `net` is `null` for HUNT ALONE, else a joined `NetRoom`
  still carrying its lobby/peer callbacks (reassign `onPeerJoin/onPeerLeave/
  onHostChange/onLobby` in bootGame — the lobby's handlers are stale after start).
- `showHostLostOverlay()` — idempotent full-screen "HUNT LEADER LOST" + reload button.
- Teams: same-species roster ⇒ "ONE TRIBE" co-op; mixed ⇒ "RIVAL TRIBES" split by
  species (`previewTeams` in protocol.ts is the single source of truth — reuse it
  for P6 scoring).
- Start flow: host presses BEGIN HUNT → broadcasts `{kind:'start', seed}` → everyone's
  `begin()` fires. The `seed` is forwarded for future deterministic world-gen; today's
  Terrain is already deterministic so it can be ignored until needed.

## Protocol (src/net/protocol.ts)

- Hot tuples: `PlayerWire [id,x,y,z,yaw,pitch,animIdx]`, `AnimalWire
  [id,kindIdx,x,z,yaw,speed01,hp]`, `InputWire [seq,mx,mz,yaw,pitch,flags]`
  (flags bit1=sprint, bit2=throw). Positions rounded to cm, angles to mrad.
- `Snapshot { t, players[], animals[], events[] }`; events are
  `hit/kill/meat` objects (cold path, readable on purpose).
- `species`/`name` ride wire-free: `decodePlayer(wire, profiles)` looks them up in a
  `Map<peerId, PlayerProfile>` built from the lobby roster (falls back to
  sapiens/"Hunter" for unknown ids, so late profile sync can't crash rendering).
