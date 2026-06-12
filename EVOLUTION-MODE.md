# EVOLUTION MODE — design canon (locked 2026-06-11, user-approved direction)

Gun-game-style FFA: everyone spawns as a proto-human with a rock; each PLAYER/BOT kill
evolves you one rung up the hominin ladder + swaps your weapon. First to a kill on the
final rung wins. Separate mode from THE HUNT (co-op/versus mammoth hunting).

## The ladder (rung → species → weapon → stat flavor)
1. Sahelanthropus — rock — height 0.72, speed 1.15, fur full, deep stoop
2. Australopithecus afarensis — sharpened stone — 0.78, 1.12, fur heavy, stoop
3. Homo habilis — club (MELEE) — 0.82, 1.08, fur heavy
4. Homo erectus — sling — 0.95, 1.05, fur light
5. Homo antecessor — throwing stick — 0.96, 1.02
6. Homo heidelbergensis — wooden spear (jab+throw) — 1.0, 1.0
7. Homo neanderthalensis — stone-tipped spear — 1.0, 0.95, +20 max hp
8. Denisovan — heavy spear + hide armor (absorbs 1 hit) — 1.0, 0.95
9. Homo floresiensis — atlatl — 0.65 (tiny hitbox!), 1.1, -20 max hp
10. Homo sapiens — bow — 1.0, 1.0
11. Modern sapiens — ROCK ONLY, full circle: one rock/bare kill wins the match

## Rules
- Kill = +1 rung, instant weapon swap (brief 1.5s evolve VFX/invuln).
- Death to a MELEE weapon (club/spear-jab) = victim drops 1 rung (min 1).
- Respawn 3s, random spawn ring around camp valley; arena bounded r=280m,
  boundary = "hunt horn" damage zone outside.
- 12 slots: humans + bots fill. Bots: aim error cone shrinking with rung, 250-450ms
  reaction, strafe jitter, retreat <30hp, target nearest visible w/ 140° FOV + LOS.
- Scoreboard: rung ladder UI right side (everyone's species icon climbing).
- Match ~8-12 min typical.

## Tech mapping
- Mode select in lobby (THE HUNT | EVOLUTION) → Session payload {mode}.
- Bots are host-simulated fake peers: PlayerWire entries with id 'bot-N' riding the
  existing snapshot/pstate path; BotBrain drives a virtual PlayerControls-lite.
- Species morph layer over RealisticAvatar (RPM): per-rung bone scale map + posture
  pose offsets + fur-shell coverage 1.0→0 + brow/jaw attachments. One module:
  src/entities/species-morph.ts, data-driven from this ladder.
- Weapons: rock/sling/atlatl/spear exist; NEW needed: sharpened stone (rock variant),
  club melee, throwing stick, spear jab (melee), heavy spear, bow (the big one),
  bare-hands finisher. Melee = short-range arc hit-test vs players/bots.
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
