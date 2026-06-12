# PLAYTEST VERDICT — Primal Hunt

*Playtester: "David" (harsh, experienced gamer). Method: drove the real game on a static
`vite preview` build at :5388 with CDP input (puppeteer), both modes, real keyboard/mouse,
screenshots + telemetry probes at every beat. Read-only on `src/`. 0 console errors observed.*

Drivers: `tests/playtest-driver.ts` (full sweep) + `tests/playtest-hunt.ts` (focused
kill-loop + latency). Evidence: `verification/playtest/*.png` + `notes.txt` + `hunt-notes.txt`.

---

## Verdict in one line

**Yes — David still calls it clunky, and he's right, but the headline isn't "feel," it's
"the core hunt is mathematically uncompletable":** the whole herd panics and flees as one
contagious 25-second stampede the instant you cross 35 m, you go EXHAUSTED chasing it, and
your spear out-ranges nothing — across two full automated playthroughs the player never once
landed a spear, never butchered, never fed. The juice (snappy stops, instant throw, hitstop
hooks) is wired and decent; it's bolted to a loop you can't finish and a world that looks
like grey stubble under a blown-out sky.

---

## TOP 10 — ranked by impact

### 1. The hunt loop is uncompletable: the herd out-runs you and panics as one
**What happened:** I sprinted straight at the herd for 30+ seconds. Distance went 156→99→
**88 m** … then back **91→101→113→130 m**. I never got inside ~88 m, then went EXHAUSTED
(stamina bar empty, red) and the herd vanished to the treeline. Every one of 6 throws from
130 m missed; 0 mammoths damaged; 0 carcasses; nothing to butcher or feed. This is the
*entire game's* core loop and it does not close.
**Why:** `animal-state.ts` — a grazer goes ALERT at `dist < 35`, then `enterFlee` (FLEE
lasts `fleeT = 25` s). `herd.ts:126` makes flee **contagious** — one runner panics all 7.
Mammoth flee `SPEED_MS = 4.5`; player SPRINT `8.6` but SPRINT_DRAIN `12`/s empties stamina
in ~4 s, after which you're forced to WALK `5.2` — *slower-than-decisively* over a 4.5 m/s
herd that has a 25 s head start and scatters. Spear `speed 26` + gravity drops it well short
of 35 m anyway. Net: there is no approach that gets a spear into a mammoth.
**Evidence:** `21-hunt-approach.png` (HUD reads **EXHAUSTED**, herd is specks at treeline),
`22-first-throw.png` (spear in empty snow), `hunt-notes.txt` (the 88→130 m bounce-back).
**Fix (highest leverage):** Make the loop winnable by *design intent*, pick one: (a) drop
ALERT trigger to ~18 m and FLEE duration to ~6 s so a sprint actually catches a straggler;
(b) make CROUCH grant real stealth — gate the `dist` check in `stepMode` on player stance so
crouch-walking closes to throw range (today crouch does nothing for detection); (c) shorten
flee bursts + add a stamina-gassed "blown" straggler that slows to walking pace. Without one
of these the game has no first kill.

### 2. The FP arm is a smooth peach blob and the spear isn't in your hand while aiming
**What happened:** During aim (KeyF held) the right hand holds a thin stick low and off to
the right; on some frames the **hand is empty and raised with no weapon at all**; the throw
shows a spear suddenly appearing flying off the *right edge*, not from the crosshair. The arm
reads as a balloon, zero ice-age craft, totally disconnected from the flint aesthetic.
**Why:** the FP arm/weapon rig — `fp-arm-mesh.ts` / `fp-rig.ts` / `weapon-meshes.ts`. The
aim pose doesn't raise the spear to a ready/throwing stance and the hand-vs-weapon anchoring
is off (weapon launches from a side offset, not the view ray).
**Evidence:** `04-aim-spear-f1.png` (spear low-right, no aim pose), `05-throw-release-f0.png`
(empty raised hand), `05-throw-release-f2.png` (spear off the right edge).
**Fix:** Give aim a distinct raised-cocked pose with the spear lifted alongside the view ray
and the tip visible near the top-center of frame; anchor the throw release to the camera
forward vector so it leaves from the crosshair. Even a crude blocky-but-readable flint arm
beats the current featureless blob.

### 3. Evolution mode is a white-out — no horizon, no terrain, no depth
**What happened:** Facing the sun in evo (which is most directions at spawn), the screen is a
single blown-white sheet — sky and snow merge, you cannot see the ground plane, relief, or
the bots you're supposed to fight. You navigate by floating orange diamond markers because
the actual world is invisible.
**Why:** exposure / tonemap + sun disc bloom — `postfx.ts` / `sky.ts` exposure for the evo
scene. ART-DIRECTION explicitly wants "snow BRIGHT, slightly blown is fine" — this is *fully*
blown, breaking the non-negotiable "three depth bands in every vista."
**Evidence:** `14-evo-locked.png`, `15-evo-melee-f0.png`, `16-evo-melee-swing-f1.png`,
`17-evo-combat-f1.png` (all the same white sheet).
**Fix:** Pull evo exposure down ~1.5–2 stops, add a soft horizon-line fog gradient so snow
reads against sky, and tighten the sun bloom radius. The hunt-mode grade
(`10-in-herd.png`) is far closer to right — match it.

### 4. The grass is a static grey spiky carpet — the #1 "dead world" tell
**What happened:** Every hunt frame's foreground is a uniform field of pale grey-tan spikes
with no visible motion between sprint frames, no color patches, no gust waves. It reads as
dead stubble, not a living steppe. It's the single biggest "student project" hit in the
whole screen.
**Why:** `grass.ts` / `grass-shader.ts` / `vegetation.ts`. ART-DIRECTION calls static grass
"the #1 dead-world tell" and uniform tufts an "instant fail" anti-pattern — both present.
**Evidence:** `06-sprint-grass-f0.png` vs `f2` (near-identical — no traveling wave),
`07-after-sprint.png`, `08-strafe-turn-f1.png` (grey carpet to the horizon).
**Fix:** Turn on the noise-scrolled gust wave + per-clump hue/value variation (straw/sage/
frost) the art doc specifies; shorten+densify near-camera blades and dissolve far grass into
terrain tint so the horizon isn't a spiky grey band.

### 5. Aiming (RMB/KeyF) has zero feedback — you can't tell you're aimed
**What happened:** Holding aim produced no crosshair change, no FOV pinch I could perceive in
the captures, no reticle, no zoom — the only difference is the (mis-anchored) arm shifting.
A harsh player has no idea whether they're aimed, charged, or in range.
**Why:** `weapons.ts` advertises `aimFovPinch` (−6°) and the FEEL2 wiring reads it, but the
on-screen read is too subtle and there's no aim reticle/range indicator. The HUD crosshair
(`hud.ts .ph-hud-cross`) only flares on a *confirmed hit*, never on aim.
**Evidence:** `04-aim-spear-f1.png` (mid-aim, no reticle/zoom read), `03-locked-firstview.png`
(no persistent crosshair at all).
**Fix:** Show a faint persistent reticle on lock; on aim, snap a tighter reticle + a visible
FOV pinch + an optional thrown-arc preview dot. Range feedback (reticle turns warm when a
target is in killable range) would also directly soften issue #1.

### 6. Spawn points you at a herd 170 m away through fog — the objective feels far and vague
**What happened:** Spawn telemetry: player at camp (0, 8), herd centroid **172 m** away. The
"spawn facing the herd" commit works (they're ahead) but they're distant brown specks behind
fog, and the objective is a dense top-of-screen paragraph. First impression is "I'm alone in
an empty grey field, where do I go?"
**Why:** `camp.ts` spawn + herd spawn distance; the FEED-THE-TRIBE banner (`hud.ts` /
`guide.ts`) is a wall of small text.
**Evidence:** `03-locked-firstview.png` (banner + distant haze), `notes.txt` (`herd centroid
172m away`).
**Fix:** Spawn the herd at ~70–90 m so they're a readable silhouette on first lock, add a
diegetic compass marker/▲ pointing at the nearest herd, and cut the banner to one verb line
("HUNT → BUTCHER (E) → FEED (Q)") with the detail behind H.

### 7. Evolution boot leaves the "PRIMAL HUNT" title overlay on top of the live world
**What happened:** First seconds of evo show the game world *with the lobby title card and
species ladder text still painted over it* before it clears — a jarring, unfinished boot.
**Why:** evo lobby→world transition (`lobby.ts` / `evo-wiring.ts`) doesn't tear down the
title layer before the scene renders.
**Evidence:** `13-evo-spawn.png` ("PRIMAL HUNT" + HOMO SAPIENS/NEANDERTHAL list over terrain).
**Fix:** Fully remove/fade the lobby DOM before the first evo frame, or hold a black/loading
veil until the scene is up.

### 8. Melee in evolution is invisible — no arm, no weapon, no swing arc onscreen
**What happened:** I clicked LMB repeatedly across a 4-frame swing capture in evo; nothing
appeared in view — no hand, no club, no trail. You swing into a void. (Combined with #3's
white-out, evo combat is "click and hope.")
**Why:** evo FP rig — the per-rung weapon mesh (`weapon-meshes-evo.ts` / `fp-rig.ts`) isn't
rendering in first-person, or is anchored off-screen. The FEEL2 swing trail (`fp-rig`) also
never showed.
**Evidence:** `15-evo-melee-f0.png` → `16-evo-melee-swing-f1.png` (identical, no arm/weapon),
`17-evo-combat-f1.png`.
**Fix:** Verify the evo FP weapon mesh is parented to the camera and in front of the near
plane; confirm the swing-arc trail fires. Without a visible weapon, hitstop/lunge juice is
invisible too.

### 9. No skill expression on approach — crouch is cosmetic, sprint just gasses you
**What happened:** The only tools to close distance are walk/sprint; crouch (C) lowers your
eye height but does **nothing** to detection, so there's no stealth play. Sprint drains you
to EXHAUSTED in ~4 s. So the "approach" phase — which should be the tense heart of a hunt —
is a button-mash with one outcome: you gas out and they leave.
**Why:** `controls.ts` crouch only changes eye/speed; `animal-state.ts stepMode` keys solely
on raw distance — no stance/noise input. Stamina economy (`SPRINT_DRAIN 12`, `STAMINA_MAX`)
gives a ~4 s sprint that can't out-pace a 25 s contagious flee.
**Evidence:** `21-hunt-approach.png` (EXHAUSTED + empty field), source grep (no stealth term
in herd detection).
**Fix:** Wire crouch + low groundSpeed into a "noise" value that raises the herd's effective
detection distance; let a slow crouch-creep close to throw range. This turns the approach into
a real risk/skill decision and *is* the fix for #1.

### 10. Bundle is ~3 MB gzipped over budget; respawn/death never reachable to verify in hunt
**What happened:** Two smaller things. (a) The `ez-tree` chunk is **2.99 MB gzipped** alone —
the RUBRIC's ≤1.5 MB gzip budget is blown ~2×, which is load time on a cold visit. (b) I
could not get the player killed in hunt mode to verify the death→respawn→"YOU DIED" read,
*because I could never get near a mammoth* (see #1) — so the trample/death feedback is
effectively unreachable in normal play, which is its own problem: the danger never lands.
**Why:** (a) `ez-tree` dependency shipped un-split (vite build report). (b) downstream of #1.
**Evidence:** build output (`ez-tree-*.js 3,997 kB │ gzip 2,985 kB`), `10-in-herd.png` (mammoths
stay 80 m+ off even when I walk into them — they flee first).
**Fix:** (a) dynamic-import or tree-shake `ez-tree`, or drop it for the procedural pines. (b)
falls out of fixing #1 — once you can reach a mammoth, the charge/trample/death path becomes
real and must be felt (camera kick + bellow + red-out are wired; they just never trigger).

---

## 5 things that already feel GOOD (don't break these)

1. **Grounded stopping — NOT floaty.** After releasing W the player glides only **0.34 m over
   ~240 ms** (`hunt-notes`/`notes.txt`). That's a crisp, weighty stop. The FEEL2 friction bump
   (`controls.ts FRICTION 13.2`) landed; do not loosen it.
2. **Throw fires instantly.** Spear `windupS: 0, cooldownS: 0` — LMB-release-to-throw is
   next-frame; pips dropped 3→2 on the tap. No input lag on the throw itself. Good.
3. **Performance is excellent.** 110–120 fps at 1280×800 in both modes (`notes.txt`), well
   over the 55 fps budget, with snowfall + standings + herd active. Zero console errors across
   the whole session.
4. **The "herd in the misty valley" composition is genuinely the money shot.** `10-in-herd.png`
   — brown mammoth masses grazing among pines with blue layered mountains and drifting fog
   reads like the art target. The depth banding works *here*. The problem is you can only ever
   see it from 80 m, never up close.
5. **The evolution standings ladder + lobby are clean and readable.** The HOMO SAPIENS→
   NEANDERTHAL rung panel, the bone/ochre HUD palette, the lobby card layout, and the honest
   "FFA · BOTS FILL TO 12" copy all look intentional and on-brand (`11-evo-lobby.png`,
   `01-lobby.png`).

---

## The single highest-leverage fix for the next iteration

**Make the first kill reachable.** Everything else — the blob arms, the white sky, the dead
grass — is polish on a game that currently cannot be *played to a single success*. In two full
automated hunts the player never landed a spear because the herd panics as one at 35 m, flees
for 25 s at a speed your 4-second sprint can't sustain, and your spear can't reach that far
anyway. Fix the approach: **drop ALERT to ~18 m + FLEE to ~6 s AND make CROUCH grant real
stealth** (gate the herd's distance check on player stance/speed), so a patient crouch-creep
or a committed sprint actually puts a mammoth in throw range. The moment the loop closes —
spear connects → flinch/trumpet → kill → walk to carcass → butcher (E) → feed (Q) — all the
already-wired juice (hitstop, kill slow-mo, hitmarker, blood, bellow) finally gets to fire,
and the game stops being a chase you always lose.
