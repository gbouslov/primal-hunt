# INTEGRATION-arsenal.md — full hunt arsenal (weapons builder)

Owner: arsenal builder. Files: `src/player/weapons.ts`, `src/player/melee.ts`,
`src/player/projectiles.ts`, `src/player/weapon-meshes*.ts`, `src/ui/lobby.ts`
(weapon row only), `src/ui/hud.ts` (weapon/ammo/reticle only).

Answers the complaint *"HOW do we only have 3 weapons still bro?"* — the WeaponSystem
already implemented a 9-weapon arsenal for evolution; this pass **exposes 8 of them in
THE HUNT**, makes them switchable + readable, and gives the HUD a truthful per-weapon
read with the playtest-#5 reticle.

---

## What shipped (verified)

**Hunt loadout — 8 weapons, Digit1-8 + mousewheel** (`SLOTS` in weapon-meshes.ts):

| Slot | Weapon | Attack | Ammo | HUD read |
| --- | --- | --- | --- | --- |
| 1 | spear | heavy committed throw (26 m/s) | 3, retrievable | pips 3 |
| 2 | atlatl | lever dart, flatter+faster (38 m/s, 0.5s windup) | 4 darts, retrievable | pips 4 |
| 3 | sling | spin-up harassment (30 m/s, 0.8s) | unlimited | ∞ |
| 4 | club | close melee swing (no aim, 70° arc) | unlimited | MELEE |
| 5 | rock | instant weak lob (14 m/s) | unlimited | ∞ |
| 6 | throwingStick (KYLIE) | curving mid-range (22 m/s, curves left) | unlimited | ∞ |
| 7 | woodenSpear | throw + aimed jab (24 m/s / 1.8m jab) | 3, retrievable | pips 3 |
| 8 | bow | LMB-hold draw → 18-46 m/s, arrows stick | 10 arrows | pips 10 |

- **Switching <0.3s + obvious:** `SWITCH_S` = 0.4s lower/raise (swap at midpoint), plus a
  centred **weapon-name flash** on every switch (`HUD.flashWeapon`). Mousewheel cycles the
  slot list (40px/notch) — `WeaponSystem.cycleSlot`.
- **Bow shipped in hunt (builder judgment):** its FP read is the *strongest* of all weapons —
  vertical stave, drawn string, nocked-arrow slide, gold draw-ring reticle that shrinks with
  `drawPhase`. Evidence: `verification/hunt-arsenal/bow-2b-draw.png`. The playtest-#2 "spear
  isn't in your hand" complaint does NOT apply to the bow; it reads cleanly.

**HUD readability (playtest #5)** — all additive to `.ph-hud-cross`, hitmarker states
(`is-mark/is-head/is-kill`) untouched:
- Persistent **faint dot reticle** when locked (`is-ret`, opacity .32).
- On aim: **tighter reticle** (`is-ret-aim`, scale .62, opacity .92).
- Bow draw: **gold reticle + shrinking draw ring** (`is-ret-draw` + `.ph-hud-draw`).
- Empty ammo while aiming: **warn reticle** (`is-ret-empty`, red).
- **Equipped weapon name + truthful ammo** bottom-right (`.ph-hud-weap`): finite pools render
  pips, unlimited render ∞, pure-melee render "MELEE". Pips drop on throw, refill on pickup.

**Lobby** — weapon row now offers the **iconic five** starting cards (spear/atlatl/sling/
**club**/**bow**) in the same card style with two-word flavor (`CLUB — CLOSE · BRUTAL`,
`BOW — DRAWN · DEADLY`). Hint line: *"ALL WEAPONS SWITCHABLE IN-GAME — 1-7 / WHEEL"*. The
rest of the arsenal is on number keys, not crammed into the row (per directive).

**Differentiation** — numbers already tell each weapon's story (DEFS in weapon-meshes.ts):
spear committed (no windup, slow 26), atlatl fast+flat (38, 0.5s windup), sling harass
(0.8s spin + 2.2s reload), club brutal-close (70° arc), rock instant-weak (14 lob), kylie
curving (22 + 5 m/s² lateral), woodSpear thrust-or-throw, bow draw-scaled. No two feel
identical — no DEFS tuning was needed this pass.

---

## Visual identity (addresses *"spear and atlatl look the same"*)

Each weapon has a distinct mesh + a signature element, verified in the contact sheet
(`verification/hunt-arsenal/CONTACT-SHEET.png`, eight tiles):
- **spear** — broad knapped-flint head + sinew lashing, single diagonal shaft.
- **atlatl** — hooked thrower **board** held low/horizontal + spur + thin feathered dart;
  two-handed during aim (off-hand steadies). Lever-device silhouette, NOT a spear.
- **sling** — looped cords + dangling pouch (whirls by `spinPhase` on windup).
- **club** — burl/knotted head, tapered grip, double leather rings.
- **rock** — palm-sized jagged knapped flint, cupped.
- **kylie** — flat shallow-V hardwood blade, spins rotor-flat in flight.
- **woodenSpear** — fire-hardened charred point (no stone head) — differs from spear.
- **bow** — stave arc + drawn string + nocked arrow.

The mesh-level separation is strong. The remaining spear↔atlatl similarity is **pose-level**
(both are shaft-family in the carry frame) and lives in `fp-rig.ts` (NOT my file). See the
fp-rig ask below.

---

## main.ts asks (2 lines — feature is LIVE without them via auto-bind, but these make it ideal)

The HUD **auto-binds** to the WeaponSystem with zero wiring: `HUD` calls
`registerWeaponHud(this)` on construction; the next `new WeaponSystem(...)` picks it up. So
the weapon name/ammo/reticle already render in the shipped boot order (HUD built at main.ts
~:101, WeaponSystem at ~:140). **Verified live** — `verification/hunt-arsenal/*` shows the
real boot, not a mock.

Optional refinements (pure upside, not required for correctness):

1. **Starting weapon = the lobby's true pick (incl. club/bow).** main.ts:190 currently does
   `weapons.configure({ current: self.loadout })`. `loadout` is the wire-safe value
   (club/bow map to `'spear'` for peers — see lobby `WIRE_LOADOUT`). To honor a club/bow
   *start*, read the new `Session.startWeapon` (full WeaponKind, lobby-local, doesn't ride
   the wire):
   ```diff
   -  weapons.configure({ current: self.loadout });
   +  weapons.configure({ current: self.startWeapon }); // true hunt start (full arsenal)
   ```
   Without this, club/bow are still reachable in-game on keys 4/8 — you just don't *spawn*
   holding them. Reversible, low-risk.

2. **(Optional) explicit bind** if you prefer no module-global magic:
   `weapons.bindHud(hud);` right after the WeaponSystem is constructed. The auto-bind makes
   this redundant; an explicit call always overrides the registry.

**No other main.ts change needed.** The existing `onThrow/onPickup` callbacks that drive
`session.setSpears` are UNTOUCHED — the spear-pip e2e contract (3→2) stays green. The new
per-weapon ammo lives in a *separate* HUD element (`.ph-hud-apip`), so it never collides
with the legacy `.ph-hud-pip` the throw test asserts on.

---

## Protocol notes (net/protocol.ts — NOT edited)

- `protocol.WeaponKind` stays `'spear' | 'atlatl' | 'sling'` — **unchanged**, wire-safe.
  Guests decode `loadout` against this union; widening it would break older-peer decode.
- The lobby maps its 5 starting cards onto the wire via `WIRE_LOADOUT` (club/bow → `'spear'`
  for what peers see + the avatar holds). The true start rides in `Session.startWeapon`,
  which is **lobby-local and never serialized**.
- If you later want club/bow to show correctly on *other players'* avatars / rosters, that's
  a protocol-owner decision to widen `WeaponKind` + `WEAPON_KINDS` (and `previewTeams` /
  roster display). Not required for the local hunt arsenal.

---

## fp-rig.ts ask (pose-level spear↔atlatl separation — NOT my file)

Meshes are distinct; the remaining "look the same" risk is the **carry pose**. No new
rigState value is needed — the existing `'carry' | 'aim' | 'windup'` set is enough. Ask:
- **atlatl carry pose**: hold the board more *horizontal* (lever read) and lower than the
  spear's diagonal-up shaft, so the silhouette differs even at idle. The two-handed aim pose
  already separates them well; it's the carry frame that overlaps.
- If the director wants even more, a dedicated atlatl `windup` cock (board snapped back over
  the shoulder) would sell the lever throw — but that's polish, not a blocker.

No `rigState` contract change required; `weapons.currentWeapon` + `weapons.spinPhase` /
`weapons.drawPhase` already feed `fpRig.update(...)` for every weapon (bow nock slides on
`spinPhase`).

---

## DAMAGE table asks (main.ts — NOT my file)

main.ts `DAMAGE` is keyed by `ProjectileKind` = `spear|dart|stone|rock` only. The new hunt
weapons map onto existing projectiles, so **no main.ts DAMAGE change is required**:
- club → melee (no projectile; damage is a `setMeleeIntersect` concern, null in hunt = whiff
  today — the PvP/bot owner wires it).
- kylie → projectile `stick` (blunt, reports zone `body`). woodenSpear → projectile
  `woodenSpear`. bow → projectile `arrow`. These fire `onHitAny` (evolution path) but **NOT**
  the legacy `onHit` — so in hunt they currently deal **no animal damage** (main.ts only
  wires `onHit` for the 4 legacy kinds).
- **If you want kylie/woodSpear/bow to damage mammoths/deer/wolves in hunt**, wire
  `onHitAny` in main.ts (or widen the `DAMAGE` table + `onHit` path) for `stick`,
  `woodenSpear`, `arrow`. Suggested values (deer/wolf one-shot-on-head parity with spear):
  ```ts
  // add to main.ts onHitAny (hunt), keyed like DAMAGE:
  woodenSpear: { mammoth: { head: 16, body: 8 }, deer: { head: 26, body: 11 }, wolf: { head: 22, body: 9 } },
  arrow:       { mammoth: { head: 18, body: 9 }, deer: { head: 30, body: 12 }, wolf: { head: 25, body: 10 } }, // ×power (draw)
  stick:       { mammoth: { head: 5,  body: 4 }, deer: { head: 10, body: 8  }, wolf: { head: 8,  body: 6 } },  // blunt, body always
  ```
  Until then the spear/atlatl/sling/rock four are the killers (as before); the new weapons
  are *usable + readable* (the deliverable) but their hunt-damage wiring is a main.ts task.

---

## Tier-2 NEXT-WAVE SPEC — bolas + torch (not shipped this pass)

Deferred to keep this pass fully verified. Both are NEW implementations in owned files.

### 8. BOLAS — thrown entangle (tactical combo with the new short flee bursts)

**Why:** synergizes with `animal-state.ts`'s shortened flee bursts — bola the straggler →
close → spear. The hunt's first real tactical combo.

- **DEFS entry** (weapon-meshes.ts): `bolas: { projectile: 'bolas', speed: 20, windupS: 0.4,
  cooldownS: 1.4, maxCarry: 4, lobUp: 0.12, spinRad: 16 }` (weighted cords spin in flight).
- **ProjectileKind:** add `'bolas'` to `EvoProjectileKind` (NOT the legacy `ProjectileKind` —
  keeps main.ts DAMAGE exhaustive). `TIP_OFFSET.bolas = 0.05`, `PROJ_STICKS.bolas = false`,
  `BLUNT.bolas = true` (no damage), `AMMO_WEAPON` omit (or add if retrievable).
- **Mesh** (weapon-meshes-evo.ts `buildBolasMesh`): 3 leather-wrapped stone weights on
  short cords from a centre knot; viewmodel `buildBolasVm` = weights dangling, whirled by
  `spinPhase` like the sling.
- **On hit:** no `onHit` damage. NEW callback `onEntangle?(targetId, point, durationS)` fired
  from `projectiles.ts` when `kind === 'bolas'` hits a target. main.ts wires it to
  `herd.slow(idx, 3)` / `fauna.slow(...)` (a `slow(idx, seconds)` ask for the animal owner —
  multiply flee SPEED_MS by ~0.35 for `durationS`). HUD: pips (finite 4).
- **Reticle:** reuse `aim`. **Verify:** bola a fleeing mammoth → confirm its speed drops for
  ~3s (telemetry probe on herd member velocity), screenshot the entangle.

### 9. TORCH — held light + fear push (no damage)

**Why:** wolves keep distance; hazes a mammoth's flee direction; pairs with camp fire fiction.

- **DEFS entry:** `torch: { projectile: null, speed: 0, windupS: 0, cooldownS: 0, maxCarry:
  Infinity, lobUp: 0, melee: { range: 1.4, arcRad: 1.0, swingS: 0.4, pose: 'swing' } }`
  (LMB = a shove/whoosh; the real effect is passive while equipped).
- **Mesh** (`buildTorchVm`): charred shaft + a small additive flame sprite/point-light at the
  tip. The flame is the signature element. A `THREE.PointLight` parented to the viewmodel
  sells "held light" (cheap; one light, quality-toggle-able).
- **Passive fear push:** NEW per-frame hook `onTorchAura?(origin, radius)` (e.g. 12m) fired
  from `WeaponSystem.update` while `weaponK === 'torch'`. main.ts wires it to the animal
  owner: wolves inside radius gain a flee bias *away* from origin; mammoths inside radius
  veer their flee heading. A `repel(origin, radius, strength)` ask for the animal owner.
- **HUD:** show "TORCH" + a small flame glyph (reuse `.ph-hud-amelee` slot, label "LIGHT").
  Equipping torch could also lift ambient near the camera (postfx owner's call — out of
  scope).
- **Verify:** equip near wolves → confirm wolves' approach distance increases (telemetry),
  screenshot the flame in FP + the held light pooling on the ground.

Both need an animal-owner API (`slow`/`repel`) — coordinate before building. Until those
exist, bolas/torch are inert (like club's null `setMeleeIntersect` in hunt), so they can
ship visually first and gain effect when the hooks land.

---

## Tunables added (weapons.ts)

| Const | Value | Meaning |
| --- | --- | --- |
| wheel `NOTCH` | 40 px | mousewheel detent per slot step |
| `SLOTS` | 8 weapons | hunt arsenal (was 4) |
| `WEAPON_HUD` | table | per-weapon name + ammo semantics (HUD truth) |

## Evidence

- `verification/hunt-arsenal/CONTACT-SHEET.png` — 8-up, six+ visibly distinct tools.
- `verification/hunt-arsenal/{kind}-{1-idle,2-aim,3-release}.png` — per-weapon 3 frames.
- `verification/hunt-arsenal/bow-2b-draw.png` — bow draw read (judgment-call proof).
- `verification/hunt-arsenal/spear-empty-warn.png` — empty reticle warn.
- `verification/hunt-arsenal/wheel-switch.png` — mousewheel switch.
- `tests/verify-hunt-arsenal.ts` — **40/40 PASS** (equip + HUD truth + reticle + ammo drop,
  all 8 weapons). `tests/make-contact-sheet.ts` — builds the sheet.
- `bun tests/e2e.ts` — **8/8 PASS** (throw test spear pips 3→2 preserved).
- `bunx tsc --noEmit` on owned files + tests: **CLEAN**. `bunx vite build`: **CLEAN**.
