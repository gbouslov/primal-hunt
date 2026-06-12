# EVOLUTION MODE — design canon (locked 2026-06-11; 5-species rewrite 2026-06-11)

Gun-game-style FFA: everyone spawns as *Australopithecus afarensis* with a rock.
TWO PLAYER/BOT kills evolve you one rung up a FIVE-species hominin ladder + swap
your weapon. A kill on the final rung (sapiens, bow) wins. 10-kill match.
Separate mode from THE HUNT (co-op/versus mammoth hunting).

## The ladder (FIVE species — current canon)

Five hyper-distinct species, each hand-tuned to read INSTANTLY apart at 20m and
FEEL apart in first-person. Source of truth: `src/game/species-ladder.ts`.

| Rung | Species | Weapon | Stature | heightScale | speed | hp | fur | stoop | feel |
|---|---|---|---|---|---|---|---|---|---|
| 1 | *Australopithecus afarensis* | rock | 1.05 m | 0.62 | 1.18 | 100 | full (1.0) | deep (1.0) | tiny hitbox, lope bob, +FOV, fastest — "small, quick, alive against all odds" |
| 2 | *Homo erectus* | club (MELEE) | 1.65 m | 0.97 | 1.08 | 100 | sparse chest/shoulders (0.5) | slight (0.15) | the FIRST runner — best stamina; must close to club |
| 3 | *Homo heidelbergensis* | wooden spear (jab+throw) | 1.75 m | 1.03 | 1.0 | 115 | trace (0.35) | upright (0) | tall, broad, +15 hp |
| 4 | *Homo neanderthalensis* | heavy spear (jab+throw) | 1.66 m | 0.976 | 0.92 | 130 | none (hide garments) | upright (0) | barrel chest (1.18× breadth), STRONGEST brow/jaw, +30 hp |
| 5 | *Homo sapiens* | bow | 1.78 m | 1.047 | 1.0 | 100 | none | upright (0) | lean, modern skull, ZERO throw error, full throw speed |

Per-species craft notes (lobby/HUD reuse the one-line blurbs from the ladder data):
- **afarensis** — throw error ±0.10 rad, 0.8× projectile speed (weak shoulders), +FOV
  bias, deepest lope; you FEEL clumsy and low to the ground but blisteringly quick.
- **erectus** — endurance hunter: the first true runner. Note for the feel/stamina
  agent: erectus should hold the best stamina pool if PlayerControls exposes a stamina
  hook (no ladder field for it yet).
- **heidelbergensis** — the durable mid-game bruiser; broad shoulders, +15 hp, the
  first reliable spear (jab to demote, throw to range).
- **neanderthal** — slowest but toughest (+30 hp), barrel-chested 1.18× breadth, no fur
  (heavy hide wraps instead), the heaviest brow ridge + jaw of any rung.
- **sapiens** — the finisher: zero throw error, full projectile speed, the bow. One
  true shot on rung 5 ends the match.

> **Throw error / throw-speed** are applied in WeaponSystem (weapons agent); fur tone,
> breadth and skull character are applied by `species-morph.ts` from a hand-tuned
> per-rung PRESET table (NOT formula interpolation). FOV +6 was requested for
> afarensis; species-profile.ts caps FOV bias at +4 (owned by the feel agent) — at
> stoop 1.0 afarensis already gets the +4 max + full lope. Bump FOV_BIAS_MAX there if
> +6 is wanted.

## Rules
- **Two kills = +1 rung** (`KILLS_PER_RUNG = 2`), instant weapon swap (brief 1.5s
  evolve VFX/invuln). Kill pips (0/2) show banked progress on each player's HUD chip.
- A kill while on rung 5 (sapiens) **wins the match** — no extra rung above it.
- Death to a MELEE weapon (club / spear-jab) = victim drops 1 rung (min 1) AND loses
  any banked kill-progress at the old rung.
- Respawn 3s, random spawn ring around camp valley; arena bounded r=280m,
  boundary = "hunt horn" damage zone outside.
- 12 slots: humans + bots fill. Bots: aim error cone shrinking with rung
  (accuracy 0.55 → 0.92 across the 5 rungs), 250-450ms reaction, strafe jitter,
  retreat <30hp, target nearest visible w/ 140° FOV + LOS.
- Scoreboard: 5-rung ladder UI right side (species names + everyone's chip climbing,
  kill pips under each chip).
- Match ~8-12 min typical (10 kills to win from rung 1).

## SUPERSEDED — the original 11-rung ladder (kept for history only, DO NOT BUILD)

The 2026-06-11 user directive replaced the 11-rung table below with the five species
above. This block is archival; `species-ladder.ts` no longer encodes it.

> 1. Sahelanthropus — rock — 0.72, 1.15, fur full, deep stoop
> 2. Australopithecus afarensis — sharpened stone — 0.78, 1.12
> 3. Homo habilis — club (MELEE) — 0.82, 1.08
> 4. Homo erectus — sling — 0.95, 1.05
> 5. Homo antecessor — throwing stick — 0.96, 1.02
> 6. Homo heidelbergensis — wooden spear — 1.0, 1.0
> 7. Homo neanderthalensis — stone-tipped spear — 1.0, 0.95, +20 hp
> 8. Denisovan — heavy spear + hide armor (1 hit) — 1.0, 0.95
> 9. Homo floresiensis — atlatl — 0.65 (tiny!), 1.1, -20 hp
> 10. Homo sapiens — bow — 1.0, 1.0
> 11. Modern sapiens — ROCK ONLY, full circle: one rock kill wins
>
> Old rule was ONE kill per rung; final-rung kill (rock) won. Replaced by 2-kills-per-rung,
> bow-finisher. `EvoWeaponKind` still carries the full superset (sharpstone/sling/
> throwstick/stonespear/heavyspear/atlatl) for wire/back-compat, but only
> rock/club/woodspear/heavyspear/bow are used.

## Tech mapping
- Mode select in lobby (THE HUNT | EVOLUTION) → Session payload {mode}.
- Bots are host-simulated fake peers: PlayerWire entries with id 'bot-N' riding the
  existing snapshot/pstate path; BotBrain drives a virtual PlayerControls-lite.
- Species morph layer over RealisticAvatar (RPM): per-rung bone scale map + posture
  pose offsets + fur-shell coverage 1.0→0 + brow/jaw attachments. One module:
  src/entities/species-morph.ts, data-driven from this ladder.
- Weapons (5-species set): rock (afarensis), club MELEE (erectus), wooden spear
  jab+throw (heidelbergensis), heavy spear jab+throw (neanderthal), bow (sapiens —
  the big one). Melee = short-range arc hit-test vs players/bots; a THROWN spear is
  not melee. `EvoWeaponKind` keeps the wider superset for wire/back-compat.
- PvP damage: players get hit-test spheres (head/body) like animals; friendly-fire
  N/A (FFA). HitMsg extended with targetPlayerId path OR new pvp channel.

## Out of scope v1
- Spore-like creature editing (referenced inspiration only), fire, mounts.

## Species FEEL canon (user directive 2026-06-11: "species MUST look and feel and act
## like their species — evolution felt by the player and clearly seen")
- CAMERA: eye height = 1.7 × rung heightScale (Sahelanthropus ~1.15m — the grass towers
  over you; sapiens 1.7m). FOV bias: early rungs +4 (closer to ground = faster-feeling).
- LOCOMOTION: early rungs = quick lope headbob (higher frequency, lateral sway,
  slight forward camera tilt 0.06-0.12 rad stoop), upright smooths out by rung 6.
  speedScale/heightScale from species-ladder.ts applied to PlayerControls caps.
- HANDS: FP arms morph per rung — fur coverage recedes (full pelt → bare), arm
  thickness/length subtle changes, skin tone from appearance.
- THROW: accuracy error cone per rung (early ±5°, modern 0°) applied in WeaponSystem;
  early rungs ALSO throw 15% slower projectiles (weaker shoulders) — you FEEL clumsy.
- VOICE: per-rung exertion grunts (pitch/formant shift ape→human) on jump/throw/hurt;
  evolve moment = rising vocal sweep + heartbeat.
- EVOLVE MOMENT: 1.5s — screen white-edge pulse, camera rises to new eye height over
  0.8s (visible growth!), posture tilt eases out, banner + flavor text, new weapon
  raise animation. Demotion = reverse (shrink + hunch in 0.5s, red edge).
- THIRD-PERSON: species-morph layer (RPM bodies): bone scale + stoop pose offsets +
  fur shells receding by rung + brow/jaw attachments — others SEE your rung at a glance.
