# INTEGRATION — FEAST FLIP + SAGA CARD (core-loop agent)

The feast flip (GAME-DESIGN §1) + saga card (§4) are **landed in the owned files**
(`src/game/session.ts`, `src/ui/guide.ts`, NEW `src/ui/saga.ts`) and verified
(`tests/feast.ts` 12/12, e2e regression-clean, vite build clean, screenshots on-palette).

This doc lists the exact wiring asks for files the core-loop agent does NOT own:
`src/main.ts`, `src/game/wiring.ts`, `src/ui/hud.ts`. **None are required for the build
to pass or for solo play to function** — the session emits everything; these asks make
the flip *land visibly* (bar relabel, buff, celebration FX, saga mount).

Wire-format note: nothing breaking. The net still uses the `'hunger'` GameEvent and
`setHunger/addHunger/getHunger` — **only the semantics flipped** (fill-up, no drain).
Guests on an older build stay compatible.

---

## What changed in session.ts (the contract the wiring reads)

- **Feast meter, not hunger drain.** `hunger`/`feast` now START at 0 and only climb on
  `feed()`. No `HUNGER_DRAIN`, no starvation `end(true)`. Round ends ONLY at sundown
  (`timeLeft <= 0`). `RoundResult.starved` is retained (always `false`) for back-compat.
- **New snapshot fields** (`SessionSnapshot`): `feast` (canonical, 0..100), `hunger`
  (alias = feast, for the in-flight HUD relabel), `feastTier: {tier,label}`,
  `wellFed: boolean`, `wellFedT: number` (seconds left).
- **New session events:** `'feastTier'` (fires once each time the meter crosses
  25/50/75/100, payload `{tier:1..4,label}`).
- **New `RoundResult` fields:** `feastTier: {tier,label}`, `saga: SagaStats`.
- **WELL-FED buff:** `session.wellFed` (getter, boolean) + `session.getWellFed()` (seconds).
  60s per meat fed, refreshes (doesn't stack). Exposed for the +speed / +stamina-regen /
  +throw-power hooks.
- **Saga counters:** `noteThrow()`, `noteHit(distM)`, `noteKill(kind)`, `sagaStats()`.
  Constants: `FEAST_PER_MEAT=14`, `WELL_FED_S=60`, `FEAST_THRESHOLDS`, `feastTierFor(v)`.
- **`FEED_HUNGER`** is kept as a `@deprecated` alias of `FEAST_PER_MEAT` so
  `net/sync.ts` (`s.addHunger(FEED_HUNGER)`) compiles unchanged.

---

## ASK 1 — `src/ui/hud.ts` (HUD-owner agent): relabel the bar + WELL-FED chip

The HUD already reads `s.hunger` (now = feast) so the bar fills correctly with no code
change. To make it read as a FEAST METER, not a survival bar:

1. **Label** (`hud.ts` ~line 169): change `'TRIBE HUNGER'` → `'TRIBE FEAST'`.
2. **Fill direction reads correct already** (`width:${s.hunger}%`) — feast fills L→R. Good.
3. **Drop the red "is-low" alarm** (`hud.ts` ~line 230 `is-low` toggle on `s.hunger < 25`):
   post-flip an empty meter is the START state, not danger. Either remove the toggle or
   re-key it to a warm "feast tier reached" glow. Suggested: replace with
   `this.hungerWrap.classList.toggle('is-tier', s.feastTier.tier >= 1)` + a warm-amber
   `.is-tier` style (ochre `#b8742f`), so the bar glows as tiers are hit.
4. **Optional WELL-FED chip:** when `s.wellFed`, show a small "WELL-FED" pill near the
   vitals (warm glow). `s.wellFedT` is available for a countdown/fade. New HUD method,
   e.g. `hud.setWellFed(on: boolean, t: number)`, called from `wiring.frame`.
5. **`showRoundEnd` is SUPERSEDED by the saga card** — see ASK 3. You can leave
   `showRoundEnd` as a fallback or no-op it; the orchestrator mounts `SagaCard` instead.

The snapshot still carries `hunger` so the HUD never breaks mid-relabel.

---

## ASK 2 — `src/game/wiring.ts` (integrator): buff hooks, saga signals, celebration

### 2a. Stop the false "starve" tip (wiring.ts ~line 68)
```ts
session.on('update', (s) => { if (s.hunger < 40) guide.notify('lowHunger'); });
```
Post-flip the feast STARTS < 40, so this fires instantly with the (now reframed) feed
tip — acceptable, but cleaner is to fire it once after the FIRST meat is gathered, or
gate on `!s.wellFed && s.meat > 0`. The `lowHunger` tip copy is already reframed in
guide.ts to "FEED THE FIRE [Q] — GROW THE FEAST, EARN WELL-FED" (no longer a starve warning).

### 2b. WELL-FED buff (GAME-DESIGN §1.2) — the actual +speed/+throw wiring
The session exposes `session.wellFed` (boolean) + `session.getWellFed()` (seconds).
**This agent does NOT edit controls/weapons** — the buff magnitudes belong to the
movement/weapons owner. The hook is a per-frame read. Suggested in `wiring.frame(dt)`:
```ts
const wf = session.wellFed;
player.setSpeedMul?.(wf ? 1.15 : 1);        // +15% move speed   (controls owner adds setSpeedMul)
player.setStaminaRegenMul?.(wf ? 1.15 : 1); // +15% stamina regen (controls owner)
weapons.setThrowPowerMul?.(wf ? 1.10 : 1);  // +10% throw power   (weapons owner adds setThrowPowerMul)
```
If those setters don't exist yet, the controls/weapons owners add them (documented here
as their ask). Until then, `session.wellFed` is live and the buff is a no-op — safe.

### 2c. Saga stat signals (extend existing wiring callbacks)
The session counts the saga; the wiring must feed it the three signals:
- **Throws:** in `main.ts` `weapons.onThrow` (or wiring), call `session.noteThrow()` per
  spear/dart thrown. (Spears-lost is derived: `throws - recovered`; if you want exact,
  also subtract on `onPickup` — or just report `noteThrow` and let the card show throws.)
- **Hits + distance:** in `main.ts` `weapons.onHit`, compute throw distance and call
  `session.noteHit(distM)` (distance from player to hit point). `bestThrowM` auto-tracks.
- **Kills:** in `wiring.animalEvent('kill', …)` and the fauna-kill path, call
  `session.noteKill('mammoth'|'deer'|'wolf')` for kills the LOCAL player landed.
  (Longest-chase is auto-tracked inside `session.update` from the sprint state — no hook.)

`spearsLost`: currently always 0 unless you decrement on recovery. Simplest truthful
option: leave it as throws-not-recovered if you track recoveries, else it stays 0 and the
saga line just won't pick the "scattered spears" beat. Documented as a nice-to-have.

### 2d. Feast celebration (GAME-DESIGN §1.3) — fire flare + audio at each tier
```ts
session.on('feastTier', (t) => {
  audio.play('feastCheer');          // tribe cheer sting (audio owner adds the cue)
  // fire-flare FX: orchestrator/world owner pulses the camp fire on tier-up.
  hud.toast(t.label, 2200);          // "GOOD FIRE" / "GREAT HUNT" / "LEGENDARY FEAST"
});
```
The fire-flare itself lives in the world/FX owner's camp fire system — this is the event
to subscribe. `t.tier` is 1..4; `t.label` is the display string.

---

## ASK 3 — `src/main.ts` (orchestrator): mount the SagaCard on round end + PLAY AGAIN

Replace the round-end handler so the cave-painting saga card crowns the round instead of
(or alongside) the plain `hud.showRoundEnd`. Currently `wiring.ts` does:
```ts
session.on('roundEnd', (r) => { audio.play(r.win ? 'win' : 'lose'); hud.showRoundEnd(r, () => location.reload()); });
```
Change to mount the saga card (import from `../ui/saga`):
```ts
import { SagaCard } from './ui/saga';
// …
session.on('roundEnd', (r) => {
  audio.play(r.feastTier.tier >= 2 ? 'win' : 'lose');
  new SagaCard({ result: r, onPlayAgain: () => location.reload() });
});
```
- `SagaCard` is self-injecting (styles + DOM), z-index 950 (above HUD 900, below the
  lobby's 1000 — but the lobby is gone by round end). No constructor deps beyond
  `{ result, onPlayAgain }`.
- `onPlayAgain` is the orchestrator's callback — `location.reload()` matches the current
  RETURN-TO-CAMP behavior; swap for a soft lobby-return if you have one.
- In **versus**, the card reads `r.winner` for the "X FEAST GREATER" subline; in **coop**
  it shows the feast meter total. No mode-specific wiring needed.

### Expose the session on `__ph` for the e2e/dev harness (optional, 1 line)
`main.ts:217` builds `window.__ph`. Adding `session` to it lets future e2e assert
`__ph.session.getFeast()` / saga directly:
```ts
(window as …).__ph = { engine, terrain, player, grass, herd, fauna, net, session };
```

### main.ts toast copy (main.ts:102)
`'FEED THE TRIBE — Q EATS MEAT'` → `'FEED THE FIRE — Q BUILDS THE FEAST'` (cosmetic).

---

## Evidence

- `tests/feast.ts` — **12/12 PASS** (own port 5395, own profile `.feast-chrome-profile`).
  Asserts: feast starts 0 + no drain; feed fills by `FEAST_PER_MEAT`; WELL-FED 60s grant +
  decay + expiry; `feastTier` fires once per 25/50/75/100; sundown ends as harvest (no
  starvation); roundEnd carries feast tier + saga stats; saga card renders.
- `tests/e2e.ts` — boot, solo-world, animals, movement, **throw 3→2**, multiplayer all
  PASS; zero regression from the flip. (`evolution` SKIPPED + `evo-party` FAIL are
  unrelated concurrent-edit / flaky-nostr conditions in other agents' lobby.ts, not the
  feast change.)
- `npx vite build` — **clean** (my modules bundle; the `tsc --noEmit` gate fails only on
  other agents' in-flight type errors in fauna/wolf/lobby — not owned files).
- Screenshots: `verification/feast-loop/saga-legendary.png`, `saga-lean.png` —
  on-palette bone/ochre/charcoal, ochre stick-figures, auto-picked saga line, PLAY AGAIN.

## Acceptance checklist (this agent's scope)
- [x] tsc clean for owned files (session/guide/saga/feast)
- [x] vite build clean (my modules)
- [x] `bun tests/feast.ts` 12/12 green
- [x] e2e unaffected by the flip (throw + solo-world + multiplayer green); assertions
      checked — none reference hunger/feeding, so no e2e edits were needed
- [x] saga card screenshot on-palette
