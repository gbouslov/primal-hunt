# INTEGRATION — World Stories (wolves steal the kill · ravens · aurora)

Owner: world-stories agent. Files touched (all additive):
- `src/entities/fauna.ts` — steal orchestration, raven self-registration
- `src/entities/wolf.ts` — STEAL/CARRY pack behavior + `makeMeatChunk` prop
- `src/entities/scavengers.ts` — NEW, the raven flock
- `src/world/sky.ts` — additive `Aurora` (rare-event curtain, quality-gated)
- `src/dev/stories-demo.ts` + `stories.html` + `tests/stories-verify.ts` — verification harness

tsc clean (whole project, 0 errors). `npx vite build` clean. `bun tests/e2e.ts` 8/8
(animals test green: deer=9/≥8, wolves=4/≥4). Solo 120 fps @1280×800.

---

## 1. Story: WOLVES STEAL THE KILL

### What it does (no wiring needed for solo — it's live in `Fauna.update`)
When a butcherable carcass (a player's downed mammoth/deer OR the pack's own
prior kill) exists within 120 m of the pack and they aren't fighting/fleeing,
the wolves **converge → ring it → dart in → tear a chunk → drag it home** (a red
meat prop appears in the jaws). A **defended** carcass (a player within 10 m and
roughly facing it) makes them hesitate at an 11 m bristle ring and retreat-circle
instead of biting — defend the kill or lose it.

`Fauna` computes the nearest carcass + defended flag itself (`nearestCarcass`),
so this works in solo/host with zero new orchestrator plumbing for the *behavior*.
The only thing the orchestrator must consume is the yield-decrement event.

### Event contract — NEW `FaunaEvent` + `GameEvent` type: `meatSteal`

`fauna.ts` emits (additive 4th `FaunaEvent` variant):

```ts
| { type: 'meatSteal'; wolfId: number; carcass: number; x: number; z: number }
```

- `carcass` is the **session/orchestrator butcher key** — identical scheme used
  everywhere else: `mammoth member index` | `FAUNA_ID_OFFSET (1000) + fauna id`.
- Fires **once per chunk torn** (a 4-wolf pack stripping a kill emits up to 4×).

### ⚠️ ACTION REQUIRED — two ternary chains will MIS-ROUTE `meatSteal` (Chat A files)

Both the solo path and the net path map `FaunaEvent` with a `bite ? … : kill ? … : deerkill`
ternary. An unknown 4th type silently becomes `deerkill`. **Both need a branch added:**

**(a) `src/game/wiring.ts` `faunaEvent()` (~line 156)** — solo path. Add handling:
```ts
e.type === 'meatSteal'
  ? { type: 'meatSteal', carcass: e.carcass, x: e.x, z: e.z }  // see GameEvent ask below
  : e.type === 'bite' ? … (existing chain)
```
and in `gameEvent()` add a case that:
- decrements the carcass's remaining butcher yield (the orchestrator owns the
  per-carcass count — same key `session.canButcher`/`grantRemoteButcher` use), and
- `hud.toast('WOLVES TOOK MEAT', 2200)` + `audio.play('wolfBark', { x, z })`.

**(b) `src/net/sync.ts` `HostSync` ctor `fauna.onEvent` (~line 66)** — net path. Add the
same `meatSteal` branch before the `kill ? … : deerkill` fallback so it forwards as a
`GameEvent` to guests instead of collapsing to `deerkill`. (I did NOT edit sync.ts —
it's net-gaps/Chat-A owned. This is the only forwarding change it needs.)

**(c) `src/net/protocol.ts` `GameEvent` union** — add the wire type so guests get the toast:
```ts
| { type: 'meatSteal'; carcass: number; x: number; z: number }
```

If you'd rather keep the net surface frozen for now: `meatSteal` is solo-cosmetic-safe
to drop on guests (the host still decrements its authoritative yield). Minimum viable
wiring = just (a) + (c) for solo; (b) only matters for party-mode guest toasts.

### Defending the kill (already works)
Existing wolf-vs-player combat is untouched. The new hesitation reuses the same
player-proximity retreat the FEED state already had. The "defended" test uses
`FaunaThreat.yaw` (player view dir) when present; falls back to presence-only.

---

## 2. Story: RAVENS (`src/entities/scavengers.ts`)

5 instanced low-poly ravens (1 InstancedMesh, ~1 draw call) wheel over the
highest-value focus within 400 m of the player: a carcass first, else the densest
live mammoth cluster (≥3). Bank/flap via per-instance roll + orbit tangent heading.
They are the **diegetic minimap** — "birds mean something's there."

### Wiring: NONE required — self-registered
`Fauna` owns a `Scavengers` instance (constructed in its ctor, ticked inside
`Fauna.update` via `stepScavengers`). It reads `threats[0]` as the player listener
(main.ts already pushes self first) and derives carcasses from the herd wire +
its own dead deer. **No main.ts change needed.** Exposed as `fauna.scavengers` if
the orchestrator ever wants direct access.

> Guest limitation (by design): guests don't run `Fauna.update` (they interpolate
> wires), so ravens are host/solo-only. They're cosmetic world-info; acceptable.
> If guest ravens are wanted, call `fauna.scavengers.update(...)` from `GuestSync`
> with the interpolated herd/carcass state — a future ask, not required now.

### ⚠️ AUDIO ASK — no caw synth exists
`GameAudio` has no `caw`. `Scavengers.onCaw: (x, z) => void` is a hook that fires
when the flock is overhead and within 60 m (rate-limited ~1.4 s). It's null by default
(no-op). Two ways to wire:
1. **Add a `caw` one-shot** to `src/core/audio-synth2.ts` (pattern: `wolfBark` — a
   short noisy formant burst, two-syllable "kraa") + register in `audio.ts SOUNDS`
   (`{ make: caw, maxDist: 60, minGap: 0.6 }`), then in main.ts:
   `fauna.scavengers.onCaw = (x, z) => audio.play('caw', { x, z });`
2. **Interim**: point `onCaw` at an existing bed (e.g. nothing) — silent ravens still
   read visually. The hook is ready; only the synth + one main.ts line are missing.

---

## 3. Story: AURORA (`src/world/sky.ts`, additive)

A subtle animated aurora curtain — additive-blended shader band, teal-green core
with magenta lower fringe, low intensity (0.58) so it reads at the dim horizon and
never fights the always-day sun or blows out snow. The grading agent's sun/fog/PMREM
work is untouched (purely additive: new `Aurora` class + 3 SkySystem methods).

### Rare-event design (the always-day sun would drown a constant aurora)
- `SkySystem.enableAurora(roundSeed?, { force?, quality? })` — self-decides via a
  seeded one-shot roll (`AURORA_CHANCE = 0.05`, ~5% of rounds). `force: true` shows
  it unconditionally (debug/scripted moment). `quality: 'low'` skips it entirely.
- `SkySystem.updateAurora(time)` — advances the shimmer (cheap; no-op until enabled).
- `SkySystem.auroraActive` — getter.
- The existing `update(focus)` now also calls `aurora.follow(focus)` (band stays
  centered on the player — it's effectively at infinity). No signature change.

### ⚠️ ACTION REQUIRED — main.ts hook (one-time, ~2 lines)
The aurora needs two calls in main.ts (Chat A / orchestrator owned):
```ts
sky.enableAurora(WORLD_SEED, { quality: engineQuality });  // after sky is built (renderer set)
// …and inside the world loop, alongside the existing sky.update(focus):
sky.updateAurora(time);
```
Tie `enableAurora`'s roll to the per-round seed so "you got an aurora round" is a
real, shareable surprise (fits the saga-card / daily-seed direction). For a scripted
beat (e.g. first kill of a rare round) call `enableAurora(seed, { force: true })`.

Quality toggle: pass `engine`'s quality so 'low' skips it, matching the other postfx.

---

## Evidence

`verification/world-stories/`:
- `wolves-converge.png` — the pack closing on a downed deer carcass
- `meat-drag.png` — a wolf with the red chunk in its jaws fleeing the carcass (hero shot)
- `ravens.png` — 5 ravens wheeling over the kill, a wolf below
- `aurora.png` — the teal-green curtain on the horizon

Harness: `bun tests/stories-verify.ts` (starts its own vite on :5396, drives
`stories.html`, stages the steal via `window.__stories`, captures all four).
FSM proof from the run: `converged=true`, `stole=true`, all 4 wolves reached
`STEAL`/`CARRY` with `hasMeat=true`, ravens `instanced=5`, 0 console errors.

## Known notes
- `fauna.ts` (363) and `wolf.ts` (369) now exceed the 300-line guideline (were
  288/289 before; my additions are the overage). A clean split would move the
  steal-orchestration helpers into a `wolf-steal.ts` — deferred to avoid churning
  the e2e wire contract mid-fleet. sky.ts is 273 (under).
- `FAUNA_ID_OFFSET = 1000` is duplicated as a local const in fauna.ts (mirrors
  net/sync.ts) to keep fauna net-import-free, matching the existing pattern.
