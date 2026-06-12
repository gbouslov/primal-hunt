# INTEGRATION — Evolution mode (gun-game FFA)

Canon: EVOLUTION-MODE.md. Built 2026-06-11. `bunx tsc --noEmit` clean.

## What exists (this agent's files — wire-ready, zero deps on net/lobby)

| File | Exports | Notes |
|---|---|---|
| `src/game/species-ladder.ts` | `SPECIES_LADDER`, `SpeciesRung`, `Rung`, `EvoWeaponKind`, `clampRung`, `rungData`, `maxHpAt`, `BASE_HP`, `RUNG_COUNT` | 11-rung data table, single source of truth. Per-rung: weapon, melee profile, heightScale, speedScale, hpMod, armorHits (Denisovan hide=1), furCoverage, stoop, hitboxScale, evolve flavor text. |
| `src/game/evolution.ts` | `EvolutionMode`, `Standing`, `RosterEntry`, `EvoPhase`, `pvpDamage`, `PVP_DMG`, `fillRosterWithBots`, tunable consts | Pure logic (no three.js/DOM), host-authoritative, session.ts event pattern. |
| `src/ui/evo-hud.ts` | `EvoHUD` | Right-side ladder scoreboard (chips animate 300ms), evolve/devolve banners, warmup countdown, win screen with silhouette walk-off + restart CTA. Self-injecting styles, hud.ts palette. |

### EvolutionMode driving contract (host AND solo — identical)

```ts
const evo = new EvolutionMode({ seed, terrain, camp: CAMP }); // terrain: { slope(x,z) } — pass the Terrain instance
evo.setRoster(fillRosterWithBots(humans));   // 12 slots, bots 'bot-0'…
evo.on('evolve', ({ id, rung }) => { /* swap weapon+morph; local → evoHud.showEvolve(rung) */ });
evo.on('demote', ({ id, rung }) => { /* downgrade; local → evoHud.showDemote(rung) */ });
evo.on('update', (standings) => evoHud.setStandings(standings));
evo.on('respawn', ({ id, x, z, rung }) => { /* teleport entity, restore maxHpAt(rung) hp */ });
evo.on('boundary', ({ id, dmg }) => { /* host applies hp damage; hp<=0 → evo.registerDeath(id) */ });
evo.on('win', ({ id, standings }) => evoHud.showWin(id, standings, onRestart));
evo.on('restart', () => { /* END 10s elapsed — rebuild match */ });
evo.on('phase', ({ phase }) => { /* gate movement: evo.frozen during warmup/end */ });
// per frame:
evo.update(dt, positionsMap /* id → {x,z}, alive entities only */);
// on a validated lethal PvP hit (host only):
evo.registerKill(killerId, victimId, weaponWasMelee);
```

- Kill at rung 11 = match win (END phase, 10s, then 'restart' fires).
- Melee kill (ladder `melee: 'only' | 'jab'` weapons used in melee) demotes victim −1 rung (min 1).
- Evolve grants 1.5s invuln — gate damage on `evo.isInvulnerable(id)`.
- Spawn ring: r 120–260 around camp, slope < 0.4 (24 attempts, flattest fallback). Deterministic (`mulberry32(seed)`), but only the HOST rolls spawns — guests receive positions via snapshot, so determinism is convenience not requirement.
- Warmup 10s frozen → LIVE → END 10s. `evo.frozen` is the movement/attack gate.

### PvP damage (suggested table — weapons agent may retune)

`pvpDamage(attackerRung, zone)` — body dmg per rung `[34,38,42,36,40,46,52,58,64,70,50]`, head ×2.
Player max hp = `maxHpAt(rung)` (100, +20 Neanderthal, −20 Floresiensis). Denisovan `armorHits: 1` —
the damage applier should consume one armor charge per life before subtracting hp.

### Bot attack resolution (INTEGRATION-bots.md did not exist at design time)

`evo.botAttackRoll(botRung, distance, targetSpeed, crouched)` → `{ hit, zone, pHit }`:

```
accuracy = 0.55 + 0.04·(rung−1)                  // .55 → .95 up the ladder (canon: error cone shrinks)
range    = melee-only rung (club) ? 6m : 38m
pHit     = clamp(accuracy · e^(−distance/range) · (1 − .45·min(speed/8,1)) · (crouched ? .7 : 1), .05, .9)
headChance = .10 + .25·(accuracy − .55)          // .10 → .20
```

Bot brain (separate agent) supplies the 250–450ms reaction, 140° FOV+LOS targeting, strafe jitter,
retreat <30hp; it calls `botAttackRoll` per attack attempt and on `hit` applies
`pvpDamage(botRung, zone)` host-side.

## NET DESIGN — integrator implements (nothing below is coded yet)

### 1. Rung state rides Snapshot via new GameEvent variants

Add to `GameEvent` in `src/net/protocol.ts` (host → guests, reliable enough at 15Hz since
events repeat-free and rung changes are rare):

```ts
| { type: 'evolve'; id: string; rung: number }   // mirror evoHud.showEvolve if id===selfId; always setStandings via §2
| { type: 'devolve'; id: string; rung: number }
| { type: 'evowin'; id: string }                 // guests show win screen with last-known standings
| { type: 'pvpkill'; killerId: string; victimId: string; melee: boolean } // kill feed + death cam hooks
```

Guests do NOT run EvolutionMode; they mirror. Bots ride the existing snapshot `players` array as
extra `PlayerWire` entries with ids `bot-0`…`bot-10` (host-simulated fake peers, per canon).
Guests need profiles for bots to render names/avatars → §2 standings msg carries names.

### 2. Periodic 'standings' lobby msg (cold path, 1Hz, host → all)

```ts
| { kind: 'standings'; t: number; s: [id: string, name: string, rung: number, kills: number, alive: 0|1][] }
```

Late joiners and droppy peers resync the whole ladder from one message; guests feed it straight to
`EvoHUD.setStandings` (map tuples → `Standing`, `isBot: id.startsWith('bot-')`, `deaths: 0` — deaths
aren't displayed). Bot display names ride here, so no separate bot-profile message is needed.

### 3. PvP hits: extend HitMsg (recommended) — not a new channel

Recommendation: **extend `HitMsg`**, don't add a Trystero action. Rationale: the claim path,
rate-limiting, and host validation plumbing already exist for animal hits; a second channel
duplicates all of it for an identical shape.

```ts
export type HitMsg = {
  animalId?: number;          // was required — now optional; exactly one of animalId | targetPlayerId
  targetPlayerId?: string;    // NEW — PvP claim (guest hit a player/bot)
  zone: 'head' | 'body';
  kind?: AnimalKind;          // optional when targetPlayerId set
  dirX: number; dirZ: number; // knockback / death-cam direction for PvP
  dmg?: number;               // host clamps to pvpDamage(claimedRung, zone) cap
};
```

Host validation: target exists+alive, attacker alive+not frozen+not invuln target, range sanity vs
weapon (≤4m melee / ≤80m projectile), clamp dmg to `pvpDamage(rungOf(attacker), zone)`, then apply;
hp ≤ 0 → `evo.registerKill(attacker, victim, weaponWasMelee)`. `weaponWasMelee` = attack used the
melee path of a `melee: 'only'|'jab'` ladder weapon (a THROWN wooden spear is not melee).
Old peers sending `animalId`-only messages remain valid — both fields optional keeps the wire
backward-compatible.

### 4. Lobby mode-select ripple (lobby.ts is read-only for this agent)

- `Session` (src/ui/lobby.ts) gains `mode: 'hunt' | 'evolution'` — title screen adds a two-card
  mode picker (THE HUNT | EVOLUTION) above/beside the species cards; persist in `ph-look-v1`.
- `LobbyMsg` start gains mode: `{ kind: 'start'; seed: number; mode?: 'hunt' | 'evolution' }` —
  host's pick is authoritative; `mode ?? 'hunt'` keeps old peers compatible.
- `main.ts` branches on `session.mode`: 'evolution' → construct `EvolutionMode` (+ `EvoHUD`,
  skip hunger/butcher HuntSession wiring; reuse HUD vitals/compass/killfeed only).
- In evolution mode the lobby's species/weapon pickers are cosmetic-only (everyone starts rung 1
  with a rock); roster = lobby members + `fillRosterWithBots` to 12.
- Restart flow: host's `restart` event → re-send `{ kind: 'start', seed: newSeed, mode }`.

### 5. Still owned elsewhere (dependencies, not blockers)

- Species morph visuals: `src/entities/species-morph.ts` (separate agent) consumes
  `SPECIES_LADDER` heightScale/stoop/furCoverage/hitboxScale.
- New weapons (sharpstone/club/throwstick/woodspear-jab/heavyspear/bow/bare-hands): weapons agent —
  `EvoWeaponKind` in species-ladder.ts is the id contract; melee = short-range arc hit-test.
- BotBrain (virtual PlayerControls-lite): bots agent — uses `botAttackRoll` + `spawnPoint` via
  EvolutionMode events.
