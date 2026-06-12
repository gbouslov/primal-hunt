# INTEGRATION — Drive-the-herd + Frozen Lake (signature-mechanic designer)

**Status:** DONE (uncommitted). tsc-clean (whole project), `vite build` clean, e2e 8/8
(MP m0-divergence 0.1m, 109-120fps). Verifier: `tests/verify-herd-driving.ts`,
evidence in `verification/herd-driving/`.

THE MECHANIC (GAME-DESIGN §2): paleolithic hunting was coordinated **DRIVING**, not
DPS. Two systems shipped: **steerable fear** (a controllable flee lane) and the
**frozen lake** (drive a mammoth onto thick ice → breakthrough → mired kill).

---

## 1. Owned files (mine — FSM + new systems)

| File | Change |
|---|---|
| **`src/entities/ice-trap.ts`** | NEW. Host-side frozen-lake simulator: staged crack → breakthrough → mired → struggle-out. Owns its crack-decal pool. Local event callback (`onEvent`), never the net stream. |
| `src/entities/animal-state.ts` | NEW `fearVector()` (fear-weighted flee sum) + `ThreatLike`; `Member.mired` flag (never serialized). |
| `src/entities/herd.ts` | Steerable-fear wiring in `update()`; trap stepping + mired pinning (`thrashMired`/`sinkDead`); `onIce()`/`wasMiredKill()`/`isMired()` accessors; guest-side mired derivation in `applyWire`; mired 2.5× damage in `takeDamage`. `Threat.fear01` field. Dev hooks `devPlace`/`devFleeVector` (verification only). |
| `src/entities/quadruped.ts` | `FaunaThreat.fear01?` field added (fauna ignores it). |
| `src/net/sync.ts` | `yieldFor()` honours `wasMiredKill` (+50% meat) so guest 'act' butcher claims get the host-authoritative bonus too. |

**Touched outside my strict lane (additive, harmless, documented as asks below):**
`src/main.ts` (trap zones + fear01 wiring + onIce audio), `src/game/wiring.ts`
(+50% mired meat in the local butcher loop), `src/ui/guide.ts` (the drive tip).
These are the integration glue — see §4 if Chat A wants to own/relocate them.

---

## 2. STEERABLE FEAR

Fleeing mammoths run along a **fear-weighted sum of away-vectors** from every nearby
threat, weighted by each threat's `fear01` (0..1 scariness). Two pressure sources at
different angles blend into a **controllable drive lane**; one player zig-zagging
behind the herd still herds it. A torch-bearer (1.0) shoves far harder than a
crouched creeper (0.1).

- `FEAR_RADIUS = 55m` (wider than `ALERT_RADIUS=30`) so a torch held just out of
  detection range still bends an already-fleeing herd.
- Weight = `fear01 × (FEAR_RADIUS − d) / (FEAR_RADIUS × d)` — linear falloff × scariness.

### ⇒ ASK (orchestrator-owned struct ripple): `FaunaThreat.fear01`

`FaunaThreat` (defined `src/entities/quadruped.ts`, re-exported from `fauna.ts`,
consumed in `main.ts`) gained one optional field:

```ts
export interface FaunaThreat { x; z; id; yaw?; hp?; fear01?: number }
```

**Default-equivalence guarantee:** if **no** threat in the array carries `fear01`,
`fearVector()` returns false and the herd keeps its legacy **nearest-only**
away-vector — byte-identical to pre-fear behaviour. The new path activates only once
any threat sets `fear01`. (Verified: e2e animal/MP tests unchanged, m0-divergence 0.1m.)

**main.ts wiring (already done by me — relocate if you prefer):** the self-threat now
sets `fear01: scariness()`:

```ts
const scariness = () =>
  player.isCrouched ? 0.1 : player.groundSpeed > 7 ? 0.6 : player.groundSpeed > 0.5 ? 0.3 : 0.2;
```

**Arsenal-agent hook:** when torches ship, a torch-bearing player → `fear01: 1.0`.
Wire it in `scariness()`. Remote players (`remoteThreats`) currently carry no
`fear01` → they flee-steer with the legacy path until you add posture sampling to
the PlayerWire-derived threat (out of scope here; PlayerWire is frozen).

---

## 3. THE FROZEN LAKE (`src/entities/ice-trap.ts`)

Driving a **mammoth** (mass!) onto a thick-ice zone triggers staged cracking:

| t | stage | effect |
|---|---|---|
| ~0s | CREAK | `iceCreak` audio + radial crack decal blooms under it |
| ~1.5s | CRACK | decal grows + sharper `iceCrack` report |
| ~3.5s | **BREAKTHROUGH** | mammoth drops chest-deep (−1.7m), **MIRED**: stationary, thrashing, **2.5× damage**, big crack decal |
| (kill) | mired kill | **+50% butcher meat** (6 → 9; host-authoritative via `sync.yieldFor`) |
| ~20s | STRUGGLE-OUT | if not killed, heaves out; zone re-arms after an 8s cooldown |

- **Mass fiction:** only `heavy` members (mammoths) accumulate crack pressure. A
  human never breaks the ice — the player can stand/slide on the lake. (The trap's
  `step()` is only ever called for mammoth members with `heavy=true`.)
- **Thick-ice rect** = inner 78% of a basin (`THICK01`); shores hold.

### Host-authority / MP

Only the **host** simulates the herd, so only the host runs the trap. Guests see the
result through normal position/state sync — a mired mammoth simply **stops**
(speed01→0) on a thick-ice zone. `herd.applyWire` **re-derives** the mired visual
client-side (`speed01 < 0.05 && onThickIce(x,z)`) → sunk + thrash pose, **zero new
wire traffic**. The frozen `AnimalWire` 7-tuple is untouched — `mired` is NEVER
serialized. (e2e MP m0-divergence stayed 0.1m.)

### Events — LOCAL channel only

`herd.onIce((e) => …)` mirrors `onFootfall`: a separate non-net callback raising
`icecreak | icecrack | breakthrough | unmired`. It **never** touches the net
`GameEvent` stream (which is why no `HerdEvent`/`GameEvent` union widening was needed —
`sync.ts`'s explicit event mapping is byte-identical; additive net events were NOT
required). Each client raises its own from the animal it already renders.

### ⇒ ASK for Chat B (water.ts): export the lake basins

`src/world/water.ts` `BASINS` is **private**. I currently mirror it as a local const
in `main.ts` (kept byte-identical):

```ts
const ICE_ZONES = [
  { cx: -36, cz: 322, sx: 126, sz: 66, level: 0.43 },
  { cx: 294, cz:  46, sx:  74, sz: 138, level: 4.68 },
];
```

**Please export it** so the trap zones can't drift from the visible ice:

```ts
// src/world/water.ts
export interface Basin { cx:number; cz:number; sx:number; sz:number; level:number }
export const ICE_BASINS: readonly Basin[] = BASINS;
```

Then main.ts swaps the local const for `iceZones: [...ICE_BASINS]`. My `IceZone`
interface (`ice-trap.ts`) is structurally identical to your `Basin` — no adapter
needed. **No behaviour change requested in water.ts; visual params are yours.**

---

## 4. UX / guide asks (already wired — Chat A may relocate)

- **`src/ui/guide.ts`:** new `mammothMired` tip — *"IT BROKE THROUGH THE ICE — SPEAR
  IT NOW WHILE IT THRASHES (+50% MEAT)"* — fired on `breakthrough`. Teaches the
  signature kill. (Additive `GuideEvent` member.)
- **`src/game/wiring.ts`:** the local butcher loop reads `herd.wasMiredKill(i)` →
  `meat: 9` instead of 6 for a mired carcass.
- **Future tip (not yet wired):** a "DRIVE THEM TO THE ICE" objective hint when the
  player first nears a lake with a live herd in range — needs a proximity check in
  the guide; left for the guide owner.

---

## 5. Evidence (`verification/herd-driving/`)

Run: `bun tests/verify-herd-driving.ts` → **VERIFY PASS**.

- `a-crack-decal.png` — mammoth standing on the lake, radial crack decal under it.
- `b-breakthrough-thrash.png` — mammoth dropped **chest-deep** into the broken ice.
- `c-drive-from-west.png` / `d-drive-from-east.png` — drive sequence from two threat angles.
- **Numeric proof (load-bearing):**
  - Breakthrough: `isMired(0)=true`.
  - Mired vulnerability: 10 dmg → **25 hp off** (exactly 2.5×).
  - Steerable fear: WEST threat → herd flees **90° (due east, x=+1.00)**; EAST threat
    → **−91° (due west, x=−1.00)**; **Δ=179°** flee-direction flip. Fear-steering
    demonstrably controls flee direction.

---

## 6. Guarantees

- **Wire frozen:** `state()`/`applyWire()`/`AnimalWire`/`encodeAnimal` and
  `HerdEvent` (trample/kill/alert) byte-identical. No `GameEvent` union widening.
  `mired` derives client-side. e2e MP m0-divergence = 0.1m.
- **Default flee unchanged:** no `fear01` present → legacy nearest-only away-vector.
- **Creature agent's gait/footfall work preserved:** I only added FSM + new systems;
  `onFootfall`, `setCamera`, fur/gait/pose hooks untouched (I reuse `setPose` for the
  thrash). Pose blends still flow through `applyPose`.
- **TRIBE-BOT PINCER:** design only (out of scope until 1+2 verified). See §7.

---

## 7. TRIBE-BOT PINCER — design (not implemented)

A second AI pressure source so a **solo** player can pincer-drive (today only the
zig-zag-behind technique works solo). Minimal design:

- **Reuse `bot-brain.ts`/`bots.ts`** (evolution-mode bots already exist). A hunt
  tribe-bot is a `PlayerWire` entry on the host snapshot (the `setPlayersSource`
  path already carries bot wires — no new wire work).
- **Behaviour:** 1-2 tribe bots take a **flanking waypoint** offset ~40° from the
  player→herd vector, advancing as torch-bearers (`fear01: 1.0`). The host adds them
  to the `threats[]` array each tick → they bend the flee lane automatically through
  the existing `fearVector()`. No new herd code needed.
- **Coordination:** a tiny state machine — `POSITION` (move to flank), `PRESS`
  (advance once the player is within drive distance), `CONVERGE` (close on a mired
  mammoth). Drive target = nearest lake centroid when a live herd is within ~120m of it.
- **Scope estimate:** ~120 lines in a new `src/game/tribe-bot.ts`, reusing
  `bot-brain` pathing + the snapshot players source. No protocol changes.
