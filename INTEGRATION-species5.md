# INTEGRATION-species5.md — Five playable hominins in THE HUNT

USER-DIRECTIVES.md row 3: *"why can't I play as all five hominid types in the hunt?"*

All FIVE hominins (`afarensis · erectus · heidelbergensis · neanderthal · sapiens`)
are now selectable in THE HUNT lobby (solo + party), each with a distinct 3D
preview morph, distinct skin/body data, and a role-defining hunt perk. This doc
lists the **main.ts / evo-wiring.ts asks** I deliberately did NOT make myself
(those files are owned by another integrator). Everything else is done, tsc-clean,
build-clean, e2e 8/8, screenshots in `verification/species5/`.

---

## What landed (no cross-agent edits)

- **protocol.ts** — `Species` union widened to the five ids. `previewTeams` /
  `TeamPreview` generalized from sapiens-vs-neanderthal to **N-way** (every
  distinct species = one tribe; all-same = one co-op tribe). Wire-compat note in
  the union's doc comment: the three new ids degrade to `'sapiens'` visuals on
  pre-widening peers (see `decodePlayer` fallback) — acceptable pre-launch.
- **species-ladder.ts** — added `SpeciesId`, `SPECIES_IDS`, `rungOfSpecies`,
  `speciesOfRung`, plus `id` + `trait` fields on each ladder row (single source
  of truth for lobby card fiction).
- **lobby.ts / lobby.css** — five compact hunt-only species cards
  (`.ph-card-sp`), each: short title · two-word trait · ladder blurb · perk line
  (`.ph-card-perk`). Evolution keeps its ladder strip untouched. Selected card
  drives the preview morph. Roster renders N tribe columns. Default species =
  `sapiens` (keeps e2e "HUNT ALONE" boot green).
- **char-preview.ts** — `SpeciesMorph.apply(fig, rungOfSpecies(species))` runs
  once a rigged avatar's `.ready` resolves, so each species reads visibly apart
  on the dais (tiny furred afarensis → tall barrel-chested neanderthal). No-op
  for the Caveman/mannequin fallbacks (their geometry already encodes species).
- **Record<Species,…> completions** (the proof of completeness — tsc enumerated
  them all): `char-preview.SKIN_RAMPS`, `avatar-loader.SKIN_RAMPS` + `pickBody`,
  `caveman-parts.BASE_CFG` + `SKIN_RAMP`, `caveman.EYE_HEIGHT`,
  `realistic-avatar.EYE_HEIGHT`, `garments.HIDE_TONE`, `session.TribeScores`
  (now `Partial<Record<Species,number>>` + sparse `scoreOf`/`addScore`), `hud.ts`
  versus/coop score readout (now iterates all scoring tribes).
- **species-profile.ts** — `buildHuntProfile(species)` (Evolution feel at 60%
  spread so nobody's crippled across a 12-min round) + `HUNT_PERKS` /
  `huntPerk(species)` (one role-defining perk each). These are pure data —
  **main.ts must apply them at boot** (below).

---

## ASK 1 (main.ts) — apply the per-species hunt profile + perks at boot

Hunt mode currently applies **no** species feel (only evolution does, via
`applySelfRung`). Wire it once, right after `const player = new PlayerControls(...)`
and after `weapons` + `session` exist. `self.species` is one of the five ids.

```ts
import { buildHuntProfile, huntPerk } from './player/species-profile';
// ...
const perk = huntPerk(self.species);

// (a) FEEL — stature/speed/stoop/fov (compressed 60% spread). The 0.8s ease is fine
//     to skip at boot (it's a fresh body), applySpeciesProfile snaps from current.
player.applySpeciesProfile(buildHuntProfile(self.species));

// (b) ERECTUS perk — persistence hunter: stamina lasts longer.
player.setStaminaRegenMul(perk.staminaRegenMul); // erectus 1.35, others 1.0
//     (Optional deeper cut: also scale SPRINT_DRAIN by 1/staminaRegenMul inside
//      controls if regen-only doesn't feel enough — controls is the feel agent's.)

// (c) SAPIENS perk — marksman: faster, perfectly accurate throws. WeaponSystem
//     already supports both (used by evolution). Apply on the hunt arsenal:
weapons.configure({ throwSpeedMul: perk.throwSpeedMul, accuracyErrorRad: perk.accuracyErrorRad });
//     NOTE: weapons.configure({ current: startWeapon }) is already called at
//     main.ts:229 — fold these two fields into that same call, or call again after.
```

### ASK 1d — HEIDELBERGENSIS perk (+20% throw damage)

The hunt damage tables are local consts in main.ts (`DAMAGE`, `NEW_DAMAGE`,
applied in `onHit` / `onHitAny` → `applyAnimalHit`). Scale the `dmg` passed into
`applyAnimalHit` by `perk.throwDamageMul`:

```ts
// inside onHit:
applyAnimalHit(animal, idx, zone, point, DAMAGE[kind][animal][zone] * perk.throwDamageMul);
// inside onHitAny (after the draw-scaled `dmg` is computed):
applyAnimalHit(animal, idx, zone, point, dmg * perk.throwDamageMul);
```

### ASK 1e — NEANDERTHAL perk (+25% HP, knockback resist)

`session.hp` is a hard 0..100 (cap + heal both literal `100` in session.ts).
Rather than re-cap, scale **incoming** damage so +25% HP = take 1/1.25 = 0.8×
damage (HUD vitals math stays untouched). The hunt damage-to-player paths are in
`src/game/wiring.ts` (`player.onHardLanding`, trample, `bite` events) and they
all funnel through `session.playerHit(dmg)`. Cleanest: add an optional
damage-taken multiplier to the session or wrap `playerHit`:

```ts
// main.ts, once: stash the multiplier the wiring should use
const dmgTakenMul = 1 / perk.maxHpMul; // neanderthal 0.8, others 1.0
// Pass dmgTakenMul into HuntWiring (wiring.ts owner) OR, simplest, monkey-wrap:
const rawPlayerHit = session.playerHit.bind(session);
session.playerHit = (dmg: number) => rawPlayerHit(dmg * dmgTakenMul);
```

For **knockback resist** (`perk.knockbackResist`, 0..1): the bite/charge knockback
is applied via `player.lunge` / feel impulse in wiring.ts. Scale the knockback
impulse magnitude by `(1 - perk.knockbackResist)` where it's applied (wiring/feel
agent's call). If wiring isn't ready for it, ship HP-only first — the perk still
reads "tanky" without the knockback half.

### ASK 1f — AFARENSIS perk (stealth, animals notice you later)

`animal-state.ts` already supports `stealth01` (0 = normal radius, 1 = ×0.35).
The alert check is `senseHerd(member, dt, dist, onAlert, stealth01)`. The herd /
fauna update calls live in the sync/host path. Pass a constant stealth value
derived from the perk for the **local player's** detection:

```ts
const stealth01 = 1 - perk.detectionMul; // afarensis 0.2, others 0.0
```

Thread `stealth01` into the herd/fauna sense calls for the local hunter. If the
host update doesn't currently take a per-player stealth arg, the smallest change
is to apply it host-side only for solo (host == self); MP per-player stealth is a
follow-up (host would need each peer's species → stealth, which it already has via
`profiles.get(id).species`).

---

## ASK 2 (main.ts) — remote hunt avatars: morph per species

The preview already morphs. For **remote players in the hunt world**, apply the
same morph when a remote avatar is created. main.ts builds remote avatars from
`profiles.get(from)` (see the `RealisticAvatar` add path ~main.ts:384-405). After
the avatar's `.ready` resolves:

```ts
import { SpeciesMorph } from './entities/species-morph';
import { rungOfSpecies } from './game/species-ladder';
// when adding a remote avatar `av` for profile `p`:
void av.ready.then(() => SpeciesMorph.apply(av, rungOfSpecies(p.species)));
```

This is exactly the pattern char-preview uses (`src/ui/char-preview.ts`
`applySpeciesMorph`). The local player is first-person (no body), so only remote
avatars need it in-hunt.

---

## ASK 3 (evo-wiring.ts) — none required

Evolution mode is unaffected: it still starts everyone at rung 1 (afarensis) and
climbs. `buildProfileFromRung` is unchanged; the new `buildHuntProfile` /
`HUNT_PERKS` are hunt-only and not referenced from evo-wiring. The `meatSteal`
GameEvent committed by the other integrator is untouched.

---

## Verify

- `npx tsc --noEmit` — clean (whole project; Record completeness is the proof).
- `npx vite build` — clean.
- `bun tests/e2e.ts` — 8/8 (sapiens is the default, HUNT ALONE boots green).
- `bun tests/shot-species5.ts` — five lobby screenshots, each species selected →
  preview morph changes. `verification/species5/lobby-{species}.png` +
  `lobby-5cards.png`. afarensis renders tiny + furred; neanderthal tall + barrel
  + hide-wrapped; all five cards read instantly distinct (name/trait/blurb/perk).
