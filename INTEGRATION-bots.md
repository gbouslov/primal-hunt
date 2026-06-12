# INTEGRATION — Bots (EVOLUTION FFA fill to 12)

Canon: EVOLUTION-MODE.md. Built 2026-06-11. `bunx tsc --noEmit` clean.
Files owned here: `src/game/bots.ts` (BotManager), `src/game/bot-brain.ts` (BotBrain).

## What exists

| Export | Notes |
|---|---|
| `BotManager(terrain, { count, seed, arena: { cx, cz, r } })` | Host-only. Deterministic from seed (names, appearance, traits, spawns). Ids `bot-0`…`bot-N-1` — **matches** `fillRosterWithBots` in evolution.ts. |
| `update(dt, time, players, projectileThreats?)` | Once per host frame BEFORE `states()`. `players` = live HUMANS only (bots auto-target each other internally — it's an FFA). Optional `projectileThreats` (`{x, z, targetId}` per in-flight projectile) makes bots duck/investigate incoming fire. |
| `states(): PlayerState[]` | Live bots as wire-identical `PlayerState` (y = eye height, like humans). Dead bots are omitted until respawn. Returns a REUSED array — consume immediately, don't keep. |
| `profiles(): PlayerProfile[]` | Static identities (name/species/appearance/loadout) for roster + avatar construction. |
| `applyDamage(botId, amount, fromDir, fromId?) → { hp, dead }` | Call from the host PvP hit resolver. `fromDir` = attack travel direction (sets flee vector). On lethal: emits `botDeath`, internal 3s respawn timer starts. |
| `respawnAt(botId, x, z)` | EvolutionMode `'respawn'` override — revive at ITS validated spawn point. Without EvolutionMode the internal timer + own ring spawn is the fallback. |
| `setTier(botId, rung)` / `tierOf(botId)` | Rung sync (weapon class, engagement range, aim cone, max hp). |
| `creditKill(botId, victimId)` | STANDALONE-ONLY tier climb + `botKill` event. **Do not use alongside EvolutionMode** — wire evo events to `setTier` instead (below), or you double-increment. |
| `onEvent(cb)` | `botAttack {botId, targetId, weaponTier}` · `botDeath {botId, by?}` · `botKill {killer, victim}`. |
| bot-brain: `TIERS`, `aimSigma`, `maxHpForTier` | Per-rung weapon class/range/windup/cooldown table if the weapons agent wants to retune. |

## Host wiring (main.ts / integrator)

```ts
const bots = new BotManager(terrain, {
  count: SLOT_COUNT - humans.length,            // fill to 12
  seed,                                         // same start seed all peers got
  arena: { cx: CAMP.x, cz: CAMP.z, r: ARENA_RADIUS },  // from evolution.ts
});
// Roster: prefer profiles() over fillRosterWithBots so scoreboard names match
// the rendered name tags (ids are identical either way: bot-0…):
evo.setRoster([
  ...humans.map((h) => ({ id: h.id, name: h.name, isBot: false })),
  ...bots.profiles().map((p) => ({ id: p.id, name: p.name, isBot: true })),
]);
// Rung is EvolutionMode's truth — mirror it into the bots:
evo.on('evolve',  ({ id, rung }) => bots.setTier(id, rung));   // no-op for human ids
evo.on('demote',  ({ id, rung }) => bots.setTier(id, rung));
evo.on('respawn', ({ id, x, z, rung }) => {
  if (id.startsWith('bot-')) { bots.setTier(id, rung); bots.respawnAt(id, x, z); }
});

// per frame (host only), AFTER player/remotes update, BEFORE building the wire payload:
if (!evo.frozen) bots.update(dt, time, humanStates);  // skipping update during
                                                      // warmup/end freezes bots in place
const botStates = bots.states();
```

## Wire + rendering (bots are fake peers — guests can't tell)

- **Today (interim 10Hz pstate mesh, snapshot players[] empty):** host broadcasts one extra
  pstate per live bot in the same loop that sends its own:
  `net.sendLobby({ kind: 'pstate', t: time, w: encodePlayer(botState) })`.
  Guests already create a `RemoteAvatar` + interp buffer per unknown id (main.ts ~159-216) —
  bots render with zero guest changes once their profiles are known (send a lobby
  `hello`/`update` per bot profile from the host, or ship names via the §2 standings msg of
  INTEGRATION-evolution.md).
- **P3 host-authoritative snapshots:** concat into the snapshot:
  `players: [...humanWires, ...bots.states().map(encodePlayer)]`. Same guest path.
- **Host's own screen:** host runs the same `RemoteAvatar` per bot id, fed from `states()`
  directly (no net hop).
- `states()` y is EYE height; `RemoteAvatar.apply` already subtracts 1.7 — consistent with
  human players. Anim states used: `idle | walk | run | throw` (windup shows as `throw`).

## Damage INTO bots

PvP hit-test (human attacker, hitscan/projectile resolved host-side) → check
`evo.isInvulnerable(botId)` first, then:

```ts
const { dead } = bots.applyDamage(botId, pvpDamage(evo.rungOf(attackerId), zone), dir, attackerId);
if (dead) evo.registerKill(attackerId, botId, weaponWasMelee);
```

Surviving bots turn toward the shot and flee along `fromDir` when hp < 30.
Boundary ticks (`evo.on('boundary')` for a bot id) → `bots.applyDamage(id, dmg, {x:0,z:0})`;
on dead → `evo.registerDeath(id)`.

## Damage OUT OF bots — botAttack ↔ evolution.ts botAttackRoll

BotBrain attacks are EVENTS, not simulated projectiles (v1). The brain owns all
human-likeness (reaction delay, windup, aim error, deliberate 5% misses, range gating);
`evo.botAttackRoll` owns the canonical hit lottery. They compose — the brain decides
WHEN to attack, the roll decides IF it lands:

```ts
bots.onEvent((e) => {
  if (e.type !== 'botAttack' || evo.frozen) return;
  const rung = evo.rungOf(e.botId);                  // truth; e.weaponTier is the mirror
  const t = lookupState(e.targetId);                 // human or bot pose, host-side
  const b = lookupState(e.botId);
  if (!t || evo.isInvulnerable(e.targetId)) return;
  const d = Math.hypot(t.x - b.x, t.z - b.z);
  const crouched = t.y - terrain.height(t.x, t.z) < 1.4;   // eye-height inference
  const { hit, zone } = evo.botAttackRoll(rung, d, targetSpeed(e.targetId), crouched);
  if (!hit) return;                                  // visual-only miss (VFX optional)
  const dmg = pvpDamage(rung, zone);
  // route: bot target → bots.applyDamage; local human → session.playerHit;
  // remote human → damage GameEvent (see INTEGRATION-evolution.md §1/§3).
  // on lethal → evo.registerKill(e.botId, e.targetId, rungData(rung).melee === 'only');
});
```

- `weaponWasMelee` for bot kills: only rung 3 (club, `melee: 'only'`) — bots treat all
  spears as thrown, so only club-bot kills demote victims.
- Denisovan hide (rung 8, `armorHits: 1`): the host damage applier owns the armor ledger
  (per INTEGRATION-evolution.md) — keep `Map<id, armorLeft>`, reset on respawn; BotManager
  knows nothing about armor by design.
- Double miss-shaping is intentional and tuned-in: the brain's aim error/deliberate miss
  mostly affects WHERE the visual shot goes; pHit (0.05–0.9) is the actual outcome.
  Bot hp via `maxHpForTier` matches ladder `maxHpAt` (rung 7 = 120, rung 9 = 80).

## Human-likeness inventory (bot-brain.ts)

140° FOV + 60m sight + 6-step terrain LOS · 250–450ms per-bot reaction before lock-on ·
3s target memory after LOS loss · per-tier engagement ranges (rock 12m / sling 25m /
spear 18m / atlatl+bow 30m / club 2.4m) · strafe-orbit at preferred range with random
direction flips · slope-aware waypoint wander with idle pauses · panic-flee <30hp with
serpentine weave, ~8s regroup, 10s re-flee cooldown · aim σ 4°→1.5° by tier × accuracy
trait · windup pause (anim `throw`) + no shooting mid-turn · 5% deliberate wide miss ·
10% gap-close hop · ducks under long-range incoming fire (needs `projectileThreats`) ·
investigates shot origins when targetless · arena-edge pullback (hunt-horn) ·
mulberry32 traits: aggression, accuracy, reaction, turn rate, strafe period.

## Perf

Zero steady-state allocations in `update()`/`states()` (pooled TargetInfo + reused
output array; one-time pool growth on first frames). Perception scans staggered at
0.12s per bot; per-frame work is closed-form math. Measured budget: ~12 candidates ×
6 `terrain.height` LOS samples × ~9 scans/s/bot — comfortably under 0.3ms for 11 bots.

## Notes for evolution.ts owner (read-only to this agent — no changes required)

- `fillRosterWithBots` BOT_NAMES duplicates naming; prefer `BotManager.profiles()` for the
  roster (ids align regardless). If fillRosterWithBots stays in use, its names win the
  scoreboard while name tags show BotManager names — pick one source.
- `EVO_RESPAWN_S === 3 === BotManager.RESPAWN_S`: if both timers run, whichever fires first
  places the bot; a same-frame `respawnAt` then repositions to evolution's point. Harmless,
  but wiring the `respawn` event (above) is the canonical path.
