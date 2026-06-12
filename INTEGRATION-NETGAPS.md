# INTEGRATION-NETGAPS — wiring lines for integrator-3 (2026-06-11, net-gaps agent)

Closes the INTEGRATION-DONE gaps: shared hunt state, remote hp on the wire,
evolution net surface, host-migration session handoff. All typed APIs already
landed in `src/net/{protocol,room,sync,wire-buffer}.ts` + `src/game/session.ts`
(tsc-clean). Below are the EXACT lines to apply in `src/main.ts` /
`src/game/wiring.ts`, written against their 2026-06-11 evening state
(main.ts with clouds/weather/camp/BloodVFX; wiring.ts with FAUNA_YIELD).

## What changed on the wire (read first)

| Change | Where | Backward story |
|---|---|---|
| `PlayerWire` grew an 8th element: hp | protocol.ts | decodePlayer tolerates 7-element wires (hp→100); type is a required 8-tuple (Trystero JSON constraint forbids optional slots) |
| `PlayerState.hp?: number` | protocol.ts | optional — old literals still compile; decodePlayer always fills it |
| `GameEvent` `'meat'` RESHAPED: now `{ byPlayer, tribe, amount, carcass, count }` | protocol.ts | was never emitted anywhere (verified by grep), so no consumer breaks |
| `GameEvent` new: `'feed' {byPlayer}`, `'hunger' {v}` | protocol.ts | hunt shared state, host → guests |
| `GameEvent` new: `'evolve'/'devolve' {id,rung}`, `'evowin' {id}`, `'pvpkill' {killerId,victimId,melee}`, `'phit' {targetId,byPlayer,dmg,hp}` | protocol.ts | evolution mode, host → guests |
| `HitMsg.animalId`/`kind` now OPTIONAL; new `targetPlayerId?` | protocol.ts | exactly one of animalId \| targetPlayerId; old animal-only senders stay valid |
| `ActMsg` + `'act'` Trystero channel (`net.sendAct/onAct`) | protocol.ts, room.ts | guest → host feed/butcher requests |
| `LobbyMsg` new: `{kind:'standings'; t; s: StandingsWire[]}`; `'start'` gained `mode?: GameMode` | protocol.ts | `mode ?? 'hunt'` keeps old peers compatible; lobby agent consumes `mode` |
| `decodeStanding(s)` helper | protocol.ts | StandingsWire → EvoHUD Standing shape (rung is `number`; cast to `Rung` at the call site) |
| `WireBuffer` moved to `src/net/wire-buffer.ts` | sync.ts re-exports it | no import changes needed anywhere |
| session: `setNetRole/applyRemote/grantRemoteButcher/addHunger/getHunger`, events `'harvest'/'fed'`, `CARCASS_YIELD` export | session.ts | role defaults to `'local'` — solo behavior byte-identical |
| `HostSync.attachSession/broadcastEvent/onPvpHit/setPlayersSource`, `GuestSync.reportPvpHit/onPlayers`, `promoteToHost(..., session)` | sync.ts | all additive |

---

## 1. Hunt-mode shared state (hunger / scores / butcher dedup)

Authority model: the HOST's HuntSession owns hunger, tribe scores, and
per-carcass butcher counts. Guests run their sessions in `'guest'` role:
`feed()`/`butcherHold()` still drive local UX (optimistic hunger bump, hold
progress bar) but grant nothing — the host answers with `'meat'/'feed'/'hunger'`
GameEvents which guests apply via `session.applyRemote(e, selfId)`. Personal
hp/stamina/spears/meat-inventory/timer stay per-peer.

### main.ts

**(1a)** After `const session = new HuntSession(...)` (currently line 56), add:

```ts
  // Shared hunt state: host session is authoritative; guests mirror via applyRemote.
  if (sync.host) sync.host.attachSession(session);
  if (sync.guest) session.setNetRole('guest');
```

**(1b)** After the `const wiring = new GameWiring({...})` block (currently line 64), add:

```ts
  wiring.sendAct = net ? (a) => net.sendAct(a) : null;
  wiring.isGuest = !!sync.guest;
```

**(1c)** In `net.onHostChange` (currently line 205), change the promotion call and
flip the wiring flag — the promoted guest's session already mirrors the dead
host's hunger/scores/butcher counts, so passing it = seeding:

```ts
      sync.host = promoteToHost(net, herd, sync.guest, fauna, session); // inherits shared state
      sync.host.onEvent = onGameEvent;
      sync.guest = null;
      wiring.isGuest = false;
```

### wiring.ts

**(1d)** Import `ActMsg` (type-only) from `'../net/protocol'`, and add two public
fields next to `selfId`:

```ts
  /** Net hookup (main.ts): guest → host act requests; null solo. */
  sendAct: ((act: ActMsg) => void) | null = null;
  /** True while this peer is a guest (main.ts flips false on host promotion). */
  isGuest = false;
```

**(1e)** In `gameEvent(e)`, add three branches before the `'bite'` branch (the
`applyRemote` calls are no-ops on host/solo, so no role check needed):

```ts
    } else if (e.type === 'meat') {
      session.applyRemote(e, this.selfId);
      if (e.byPlayer === this.selfId) {
        if (this.isGuest) hud.toast(`+${e.amount} MEAT`, 1400); // host-granted harvest
      } else hud.addKill(`TRIBE +${e.amount} MEAT`);
    } else if (e.type === 'feed') {
      if (e.byPlayer !== this.selfId) hud.toast('THE TRIBE EATS', 1100);
    } else if (e.type === 'hunger') {
      session.applyRemote(e, this.selfId);
```

**(1f)** In `frame()`, the KeyQ feed handler becomes (guest forwards the request;
its local `feed()` already did the optimistic hunger bump):

```ts
      if (!this.qLatch) {
        this.qLatch = true;
        const ate = session.feed();
        if (ate && this.isGuest) this.sendAct?.({ act: 'feed' });
        hud.toast(ate ? 'THE TRIBE EATS' : 'NO MEAT', 1100);
      }
```

**(1g)** In `butcher()`, the completion branch becomes (guest requests; the +meat
toast for guests moves to the granted `'meat'` event in 1e — on completion show
a pending hint instead):

```ts
        if (session.butcherHold(c.key, dt, c.meat, c.max) >= 1) {
          if (this.isGuest) {
            this.sendAct?.({ act: 'butcher', carcass: c.key, tribe: session.tribe });
            hud.toast('CLAIMING…', 800); // host's 'meat' event confirms (+N MEAT)
          } else hud.toast(`+${c.meat} MEAT`, 1400);
          this.d.audio.play('squelch');
          this.d.audio.play('pickup');
        }
```

**(1h)** Optional cleanup: `FAUNA_YIELD` + the hardcoded `{meat: 6, max: 3}` in
`harvestableCarcass()` can now import `CARCASS_YIELD` from `'./session'` — it is
the single source of truth the host also uses to validate guest claims.

### Dedup semantics (how the 3×-per-peer bug dies)

- Host: own butchers increment its authoritative `butchered` map (unchanged path).
- Guest butchers: `{act:'butcher'}` → host `grantRemoteButcher` checks the SAME
  map → grants ride back as `'meat'` events carrying `{carcass, count}` → every
  peer's `applyRemote` mirrors the count → everyone's `canButcher` gate goes
  dark once the cap (mammoth 3 / deer 2 / wolf 1, `CARCASS_YIELD`) is reached.
- Host computes yields itself from the carcass key (never trusts the guest);
  claims on alive/unknown carcasses are dropped silently.

### Known limits (accepted)

- Guest hold completing while the cap races to full: guest sees 'CLAIMING…' and
  no grant arrives. Rare (counts mirror within ~100ms; holds take 2.5s).
- `'feed'`/`'hunger'` keep versus mode on ONE shared hunger pool (matches the
  existing single-hunger session design; per-tribe hunger is a future tune).
- Round timer stays per-peer (drift = join-time delta; not addressed here).

---

## 2. Remote player hp on the wire

### main.ts

**(2a)** `myState()` (currently line 180) — add hp so every peer broadcasts real
health (wolf courage + future PvP):

```ts
    anim: player.groundSpeed > 6 ? 'run' : player.groundSpeed > 0.4 ? 'walk' : 'idle',
    hp: selfHp,
```

**(2b)** In the remote-avatar sampling loop (currently line 262), the threat now
carries real hp:

```ts
        // Mammoths react to guests too; yaw + hp let wolves flank and pick on the wounded.
        remoteThreats.set(id, { x: s.x, z: s.z, id, yaw: s.yaw, hp: s.hp });
```

No other changes: `encodePlayer` writes the 8th element, `decodePlayer` fills
`hp` (100 for old 7-element wires), pstate messages carry it automatically.

---

## 3. Evolution net surface (apply when the `mode === 'evolution'` branch lands)

Everything below is forward wiring — main.ts has no evolution branch yet. The
net side is DONE: events, standings msg, PvP HitMsg, helpers all exist.

**(3a)** Host mirrors EvolutionMode events to guests via `broadcastEvent`:

```ts
  evo.on('evolve', ({ id, rung }) => sync.host?.broadcastEvent({ type: 'evolve', id, rung }));
  evo.on('demote', ({ id, rung }) => sync.host?.broadcastEvent({ type: 'devolve', id, rung }));
  evo.on('win', ({ id }) => sync.host?.broadcastEvent({ type: 'evowin', id }));
  // inside the host's kill resolution (after evo.registerKill):
  sync.host?.broadcastEvent({ type: 'pvpkill', killerId, victimId, melee });
```

**(3b)** Host resolves ALL PvP damage (its own melee/projectile hits AND guest
claims) and answers with authoritative hp:

```ts
  sync.host.onPvpHit = (hit, from) => {
    const victimId = hit.targetPlayerId!;
    if (evo.frozen || evo.isInvulnerable(victimId) /* || !alive(victimId) || range check */) return;
    const dmg = Math.min(hit.dmg ?? 0, pvpDamage(rungOf(from), hit.zone)); // clamp to attacker's rung
    const hp = applyPlayerDamage(victimId, dmg); // host-side hp ledger (bots + players)
    sync.host?.broadcastEvent({ type: 'phit', targetId: victimId, byPlayer: from, dmg, hp });
    if (hp <= 0) evo.registerKill(from, victimId, /* melee= */ false); // guests claim projectiles only
  };
```

Range sanity per INTEGRATION-evolution §3: ≤4m melee / ≤80m projectile. A
thrown wooden spear is NOT melee.

**(3c)** Guest claims + applies authoritative results:

```ts
  // weapons onHit, when targetId names a player/bot instead of an animal:
  sync.guest?.reportPvpHit(targetPid, zone, { x: dir.x, z: dir.z }, dmg);
  // in wiring.gameEvent (or the evolution event handler):
  } else if (e.type === 'phit') {
    if (e.targetId === selfThreatId) { session.playerHit(e.dmg); /* or evo hp model: snap to e.hp */ }
  } else if (e.type === 'evolve') {
    /* morph entity id→rung; if (e.id === selfThreatId) evoHud.showEvolve(e.rung as Rung) */
  } // 'devolve' / 'evowin' / 'pvpkill' → evoHud banners + kill feed
```

**(3d)** Standings, 1Hz host → all (lobby channel, cold path):

```ts
  // host, on a 1s accumulator:
  net.sendLobby({ kind: 'standings', t: time,
    s: standings.map((st) => [st.id, st.name, st.rung, st.kills, st.alive ? 1 : 0] as StandingsWire) });
  // guests, in net.onLobby:
  } else if (msg.kind === 'standings') {
    evoHud.setStandings(msg.s.map(decodeStanding) as Standing[]); // rung: number → Rung cast
  }
```

**(3e)** Bots ride snapshot `players[]` as host-simulated wires:

```ts
  // host:
  sync.host.setPlayersSource(() => botWires()); // PlayerWire[] with ids 'bot-0'…, hp in slot 7
  // guests (GuestSync fires only when non-empty):
  sync.guest.onPlayers = (players, t) => { /* push into bot RemotePlayerBuffers via decodePlayer
    with synthetic bot profiles; names arrive in the 1Hz standings msg */ };
```

**(3f)** Mode start: `{ kind: 'start', seed, mode: 'evolution' }` — `mode` is on
the wire already (`GameMode`); lobby agent adds the picker, main.ts branches on
`mode ?? 'hunt'`. Restart = host re-sends `'start'` with a fresh seed.

---

## 4. Host-migration session handoff — already wired by 1c

`promoteToHost(net, herd, guest, fauna, session)` now: stamps final animal
wires (unchanged), constructs the new HostSync, then `attachSession(session)` —
which flips the session role `guest → 'local'` and re-binds `net.onAct`. Since
the guest's session mirrored every `'meat'/'hunger'` event, its hunger, tribe
scores, and butcher counts ARE the seed. Documented limits (also in sync.ts):

- Shared state is as-of last received events: hunger ≤1s stale; grants the dead
  host applied but never broadcast are lost.
- A late joiner promoted to host starts from the scores/counts it saw since
  joining (no full-state backfill exists yet — same as animal modes).
- Hunger broadcast resumes on the new host's next 1Hz tick; guests' local drain
  covers the gap.
- Demotion (a LOWER peer id joining mid-game steals hostship) remains unhandled
  in main.ts — pre-existing limitation, unchanged by this pass.

---

## Verification notes for the orchestrator

- 2-tab: guest butchers a mammoth 3× → 4th hold shows no prompt on EITHER tab;
  total tribe score +18, not +36. Guest Q-feed bumps the host's hunger bar.
- Kill host mid-round → survivor keeps hunger/scores within ~1s of pre-kill.
- pstate wires are now 8 elements — confirm old-build cross-joins aren't a
  thing we support mid-sprint (decode tolerates them anyway).
