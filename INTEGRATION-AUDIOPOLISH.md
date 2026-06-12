# INTEGRATION — audio polish pass (additive to INTEGRATION-audio.md)

New files: `src/core/audio-synth2.ts` (recipes), `src/core/audio-loops.ts` (PosLoop
gallop/idle beds). Existing exports untouched; everything still synthesized, zero assets.
Audition every new sound at `/audio.html` (new sections: "Polish one-shots",
"Species feel", three new loop buttons).

## New one-shots (use via `audio.play(name, pos?)`)

All positional, rate-limited internally (`minGap`) — spam-calling from events is safe.

| name | maxDist | minGap | intended event |
|---|---|---|---|
| `wolfGrowl` | 70m | 0.6s | wolf enters CIRCLE mode / pack near player (every few s) |
| `wolfBark` | 90m | 0.2s | wolf LUNGE entry, pack rally |
| `biteSnap` | 40m | 0.12s | `bite` GameEvent — play AT the bite (replaces fleshHit stand-in; keep `hurt` for the player-self layer) |
| `deerSnort` | 120m | 0.4s | deer alert/flee trigger (one per deer alarm, not per frame) |
| `iceCreak` | 90m | 0.7s | fired automatically by `iceAmbient()`; also manual for distant lake pings |
| `iceCrack` | 140m | 0.4s | big ice event (heavy landing / mammoth on lake), also random via `iceAmbient` |
| `bowDraw` | 30m | 0.25s | bow draw start (recipe lasts ~0.5s — matches a draw-hold) |
| `bowLoose` | 50m | 0.1s | arrow release (pair with `arrowWhoosh` same frame) |
| `arrowWhoosh` | 60m | 0.08s | arrow in flight / passes near a remote player |
| `meleeWhoosh` | 40m | 0.12s | any melee swing (club or fist) |
| `clubThud` | 60m | 0.1s | club connects (body hit) |
| `punch` | 50m | 0.1s | unarmed hit connects |
| `boneCrunch` | 60m | 0.25s | BIG hits: head shots, club kills, trample kills — layer on top of `clubThud`/`fleshHit` |

## New per-frame loops (chargeLoop pattern — call EVERY frame)

```ts
audio.gallopLoop(anyDeerFleeing, nearestFleeingDeerPos);   // 4-beat hooves, 120m max
audio.mammothIdleLoop(anyMammothNear, nearestGrazerPos);   // breath/rumble bed, <30m
audio.iceAmbient(playerStandingOnIce);                     // boolean only; self-schedules
```

- `gallopLoop`: fauna owner exposes a `runner()` accessor (mirror `herd.charger()`):
  nearest FLEE/ROUT-mode deer position, or null. One loop voice total (the nearest),
  not per-deer.
- `mammothIdleLoop`: nearest GRAZE-mode mammoth within ~35m; independent of chargeLoop
  (a grazer can breathe while another charges).
- `iceAmbient(on)`: pass `water.onIce(player.x, player.z)` (or the frozen-lake check used
  for movement). While true, creaks (22% cracks) ping at random positions 4–24m around
  the listener every 2–7s. Latches internally — calling per frame is free.

## Changed behavior (existing call sites, no signature changes)

- `audio.evolveSting()` now layers a choir riser (`evolveChoir`) on the existing sweep.
- `squelch` (butcher) retuned: wetter, layered, sinew crackle, cartoon pitch-pop removed.
- `win` / `lose` retuned: saw stacks → triangles (harshness flag), levels compensated.
- Wire-in for combat (weapons owner, when WeaponSystem lands):
  swing start → `meleeWhoosh`; club hit → `clubThud` (+ `boneCrunch` if head/kill);
  fist hit → `punch`; bow: draw → `bowDraw`, release → `bowLoose` + `arrowWhoosh`.

## Tuning knobs

- `ICE_MIN_S/ICE_MAX_S`, `GALLOP_MAX_DIST`, `IDLE_BED_MAX_DIST` — top of audio.ts.
- Gallop cadence: beat offsets + 520ms cycle in `buildGallop` (audio-loops.ts).
- Breath rate: `lfo.frequency.value = 0.18` in `buildMammothIdle` (~5.5s per breath).
- Growl menace: LFO 17→26Hz ramp in `wolfGrowl` (audio-synth2.ts).

## Verification by builder

- `bunx tsc --noEmit`: ZERO errors in audio files (audio.ts, audio-synth.ts,
  audio-synth2.ts, audio-loops.ts, audio-demo.ts). Pre-existing failures elsewhere
  (src/main.ts TS6133 BloodVFX unused; src/net/sync.ts TS2345/TS18048 ×7) are NOT
  mine — they predate this pass and belong to the integrator/net owners.
- `/audio.html` renders all new buttons; still not ear-verified (no audio out in this
  environment) — the standing "verifier with ears" flag now covers 13 more one-shots,
  2 loops, ice ambient, and the 4 retunes.
- Line budget: audio.ts 343, audio-synth.ts 321 (was already 310) — both over the
  300 guideline despite extracting loops to audio-loops.ts (91). Next refactor:
  split the SOUNDS table + SoundName union into audio-defs.ts.
