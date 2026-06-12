# INTEGRATION — species feel (camera/locomotion + evolve FX + voice)

Owner: species-feel agent. Implements EVOLUTION-MODE.md "Species FEEL canon":
CAMERA, LOCOMOTION, VOICE and the EVOLVE MOMENT screen/audio layers.
(HANDS/THROW = weapons agent; THIRD-PERSON morph = avatar agent.)

## What exists

| File | Exports | Purpose |
|---|---|---|
| `src/player/species-profile.ts` | `SpeciesProfile`, `DEFAULT_PROFILE`, `buildProfileFromRung(rung)`, `profileNums`, `blendNums` | Pure mapping: ladder rung → feel profile |
| `src/player/controls.ts` | `PlayerControls.applySpeciesProfile(p)`, `.onJump`, `.targetFovBias` | Eases eye height, speed caps, jump, lope bob/sway, stoop tilt, FOV bias toward the profile over **0.8s** — the ease IS the visible evolve growth |
| `src/player/evolve-fx.ts` | `EvolveFX { evolve(), demote() }` | CSS-only edge glow: white 1.5s / red 0.5s, z-index 880 (under guide 890 + HUD 900) |
| `src/core/audio.ts` | `GameAudio.grunt(formant01, pos?)`, `.evolveSting()`, `.demoteSting()` | Synthesized voice + rung-change stings (recipes in `audio-synth.ts`) |

## Wiring (whoever owns evo-mode glue — likely `wiring.ts` / a future `evo-wiring.ts`)

```ts
import { buildProfileFromRung } from './player/species-profile';
import { EvolveFX } from './player/evolve-fx';

const fx = new EvolveFX(); // once, at match setup
const audio = GameAudio.get();
const formant = (rung: Rung): number => (rung - 1) / (RUNG_COUNT - 1); // 0 ape → 1 human
let myRung: Rung = 1;

evo.on('evolve', ({ id, rung }) => {
  if (id !== localId) return;
  myRung = rung;
  player.applySpeciesProfile(buildProfileFromRung(rung)); // camera grows over 0.8s
  fx.evolve(); // white edge pulse 1.5s
  audio.evolveSting(); // rising sweep + heartbeat
});

evo.on('demote', ({ id, rung }) => {
  if (id !== localId) return;
  myRung = rung;
  player.applySpeciesProfile(buildProfileFromRung(rung)); // shrink + hunch
  fx.demote(); // red edge pulse 0.5s
  audio.demoteSting(); // descending sag
});

// Match start (everyone spawns at rung 1 — Sahelanthropus lope):
player.applySpeciesProfile(buildProfileFromRung(1));

// Grunt hooks (VOICE canon: jump/throw/hurt):
player.onJump = () => audio.grunt(formant(myRung));
// on throw — call from the weapons agent's fire path:
audio.grunt(formant(myRung));
// on hurt — wherever local damage lands (wiring.ts hurt handler):
audio.grunt(formant(myRung));
// Remote players: pass their world XZ → audio.grunt(formant(rung), { x, z }).
```

## Contracts & gotchas

- **Hunt mode regression-safe**: never call `applySpeciesProfile` in hunt mode.
  `DEFAULT_PROFILE` is the identity; the controller starts settled on it, so
  legacy behavior is bit-identical until the first call.
- **FOV is already wired**: `targetFovBias` (wiring.ts:130) now includes the
  species bias (+4 at full stoop) on top of the sprint kick — no extra work.
- **Returning to hunt/lobby after an evo match**:
  `player.applySpeciesProfile(DEFAULT_PROFILE)` to ease back to baseline.
- `EvolveFX` re-fires cleanly mid-pulse (reflow restart). Construct it once;
  it appends one `<div>` + one `<style>` to the DOM.
- Audio methods are safe no-ops before `GameAudio.init()` (gesture-gated),
  same as every other sound.
- Eye-height blend rides the existing crouch ease (rate 8/s), which tracks the
  0.8s profile ease closely — crouching mid-evolve just works.
- `jumpMul = sqrt(heightScale)` — short rungs hop proportionally shorter; no
  ladder field needed.

## Profile → rung mapping (species-ladder.ts is the source of truth)

- `eyeHeightMul = heightScale` → eye = 1.7 × heightScale (Sahelanthropus ~1.22m,
  floresiensis ~1.11m, sapiens 1.7m).
- `bobStyle`: ladder `stoop ≥ 0.6` → `'lope'` (rungs 1-3: 1.4× bob freq +
  0.04m lateral sway), `≥ 0.2` → `'transitional'` (rungs 4-5: half effect),
  else `'upright'` (rungs 6-11: exactly the hunt-mode feel).
- `stoopRad = stoop × 0.12` forward camera tilt; `fovBias = round(stoop × 4)`.
