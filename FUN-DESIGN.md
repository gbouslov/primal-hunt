# FUN-DESIGN — the canon for why anyone plays twice. Peer of ART-DIRECTION.md.

**Diagnosis (user verdict, 2026-06-11):** the game is stressful, generic, "AI slop."
Root cause: we built a SURVIVAL CHORE — a doom-clock hunger bar, a long walk to the
only content, a 5-spear bullet-sponge, and death copy that shames the player. All
tension, no release, no wit, no wonder. Fixing graphics will not fix this.

**The five pillars. Every gameplay decision gets tested against these:**

## 1. WIN FAST, DIE FUNNY
The first 60 seconds must contain a WIN, not a threat.
- **Snow hares near spawn** (3-5, between camp and herd path): zigzag flee, 1-hit kill,
  +1 meat, comic puff + squeak. They are tutorial, target practice, and dopamine in one.
  The chase itself is funny — that's Valheim-boar energy.
- **Death is a beat, not a verdict.** Kill the "THE STEPPE TAKES ANOTHER / YOU FELL"
  shame card. Death = 1.2s slow-mo tumble, wry one-liner ("Eaten. Respectfully."
  / "The steppe keeps score: 12 meat."), instant respawn at the fire, KEEP your meat
  count. Losing progress is stress; losing time is pacing.

## 2. APEX FANTASY, NOT VICTIM SIMULATOR
Current copy: "Mammoths, wolves and the cold all want you dead." Inverted. The player
is the scariest thing on the steppe — the tribe's named hunter walking out at dawn.
- Hunger: NO drain for the first 3 minutes (grace dawn); after that it drains slow and
  soft-fails (screen desaturates, tribe murmurs — never a death timer). The clock UI
  becomes the ROUND timer (score window), not a starvation countdown.
- A wolf pack should test you and BREAK OFF when you wound one — predators respect.
- Spear connect on big game must feel like thunder (FEEL2 hitstop is in — keep tuning
  toward Mordhau commitment, not tap-tap).

## 3. SPECTACLE BEATS (the "holy shit" schedule)
One engineered awe/comedy moment per minute of play, minimum:
- Mammoth kill = the money beat: existing kill slow-mo + trumpet + tribe ROAR from camp
  + meat counter burst. Make the largest animal falling feel seismic (dust, ground thump).
- Herd stampede if you botch a stalk — terrifying AND funny when you outrun it by a hair.
- The kylie (curving throwing stick) is secretly hilarious — lean in: long curving
  kills deserve a "WHAT A THROW" sting. Skill expression = bragging material.
- Wonder layer (anti-stress): drifting ground mist, god rays, and at dusk a faint
  AURORA ribbon — the steppe should sometimes just be beautiful enough to stop walking.

## 4. ONE MORE RUN (the daily hook)
The novel retention mechanic no 3D browser game does:
- **DAILY HUNT**: WORLD_SEED = f(UTC date) for a "Daily" lobby card. Same world, same
  herd positions, same hare spawns for every player on Earth that day. 10-minute round,
  score = meat fed. End screen: shareable text block (Wordle DNA):
  `PRIMAL HUNT — June 11 / 🥩 34 meat · 🦣 2 mammoths · ☠ 1 death / primal-hunt.app`
- Practice mode stays endless. The Daily is the reason to come back tomorrow and the
  reason to send it to your brother.

## 5. EVOLUTION IS THE HEADLINER
The gun-game hominin ladder (club a player → they DEVOLVE back toward australopithecus)
is the genuinely novel, genuinely funny thing we own. It is currently the second card.
- Lobby order: EVOLUTION first, with copy that sells the joke ("Climb from ape to
  archer. Get clubbed, go back to ape."). Solo-vs-bots works TODAY — it's the
  instantly-fun mode; surface it, don't hide it.
- Devolve moment needs comedy: victim's model shrinks/hunches with a sad-trombone-ish
  grunt (formant slide already exists in GameAudio.grunt).

## Anti-patterns (instant fail, same force as ART-DIRECTION's)
- Any timer whose expiry = death in solo play.
- Any first-minute where the player hasn't smiled or hit something.
- Shame-toned death/fail copy. Wry or warm only.
- Tutorial text longer than 8 words per line. Show, don't write.
- Difficulty via bullet-sponge HP. Difficulty = positioning/timing/stalking.

## P0 build list (owner-tagged, smallest-first)
| # | Item | Owner | Size |
|---|------|-------|------|
| F1 | Hunger grace 3min + soft-fail + round-timer reframe + death copy rewrite | Chat A (session/hud) | S |
| F2 | Kill celebration wiring: slow-mo (exists) + tribe roar + counter burst on mammoth/faunakill | Chat A (wiring/audio) | S |
| F3 | Snow hares: 1-hit small game w/ zigzag flee + squeak-poof, 3-5 near spawn path | Chat A (entities/fauna) | M |
| F4 | Evolution-first lobby order + comedy copy + devolve sad-grunt | Chat A (lobby/evo) | S |
| F5 | Daily Hunt: date-seeded WORLD_SEED for 'daily' card + share-text end screen | Chat A (rng/session/hud); spec by B | M |
| F6 | Wonder layer: aurora ribbon + dusk beauty pass in clouds.ts/mist.ts | Chat B | M |
| F7 | "WHAT A THROW" long-kill recognition (>25m or curved kylie kill) | Chat A (weapons/hud) | S |

F1+F2+F4 are copy/wiring — hours, not days, and they remove most of the stress.
F3+F5 are the fun + retention engines. F6 is B's and rides the current visual swarm's
files (queued behind it). Cut anything else before cutting these.
