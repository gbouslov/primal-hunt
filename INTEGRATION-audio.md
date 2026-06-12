# INTEGRATION — audio (src/core/audio.ts + src/core/audio-synth.ts)

All sounds are WebAudio-synthesized at runtime — zero asset files, ~0 bytes of bundle
beyond the two modules. Audition everything in isolation at `/audio.html` (dev server).

## API surface

```ts
import { GameAudio } from './core/audio';

const audio = GameAudio.get();          // singleton
audio.attachGestureInit();              // one-time: inits AudioContext on first click/key
audio.init();                           // or call directly from any user-gesture handler
audio.setListener(x, z, yaw);           // every frame (player pos + controls.viewYaw)
audio.startAmbient();                   // wind bed + corvid chirps (20-60s apart)
audio.play('trumpet', { x, z });        // positional one-shot (pan + 1/d, 220m max)
audio.play('uiClick');                  // non-positional one-shot
audio.footstep('grass' | 'snow');       // rate-limited internally (0.22s min)
audio.chargeLoop(on, { x, z });         // call EVERY frame while any mammoth charges
```

Every method is a safe no-op before init — wiring can go in unconditionally.

Sound names: `whoosh thunk fleshHit trumpet stomp hurt death squelch pickup uiClick win lose`.
Positional max distances: trumpet 220m, everything else 60m. Beyond max = silently skipped.
Master volume const `MASTER_VOLUME` at top of audio.ts.

## main.ts wiring

**Boot** (once, near engine construction):
```ts
const audio = GameAudio.get();
audio.attachGestureInit();   // pointer-lock click will trigger init
```
Call `audio.startAmbient()` after init — simplest is inside the first frame where
`engine` pointer-lock engages, or just call it each frame (it self-guards when running).

**Per frame** (top of the update loop, after `player.update`):
```ts
audio.setListener(player.position.x, player.position.z, controls.viewYaw);
```
Pan convention: yaw=0 faces -Z (matches controls.ts `Euler(pitch, yaw, 0, 'YXZ')`).
If left/right sounds flipped in-game, negate the pan term in `spatial()` (one sign).

**Footsteps** — drive from groundSpeed + bob cadence:
```ts
// in the frame loop; stepPhase mirrors fp-rig bob if available, else accumulate:
stepPhase += controls.groundSpeed * dt * 2.1;        // ~1 step per 0.48m at walk feel
if (stepPhase > 1 && controls.groundSpeed > 0.5 /* && grounded */) {
  stepPhase = 0;
  audio.footstep(surfaceAt(player.position));
}
```
Internal 0.22s rate limit means over-calling is harmless.

**Surface pick (cheap):** terrain splat weights are private, but snowline is height-driven
(snow ramps in 52-78m, terrain.ts `splatWeights`). Good-enough heuristic, zero new API:
```ts
const surfaceAt = (p: THREE.Vector3) =>
  terrain.height(p.x, p.z) > 62 ? 'snow' as const : 'grass' as const;
```
(If you later want lowland snow patches to crunch too, expose a public
`snowWeight(x,z)` on Terrain returning the `snowW` already computed in `splatWeights` —
~5-line refactor; until then, always-grass below 62m is fine.)

**Spear** — SpearCallbacks in the existing `new SpearSystem(...)` block:
```ts
onThrow: (n)            => { audio.play('whoosh'); /* existing HUD code */ },
onStick: (point, n)     => { audio.play('thunk', { x: point.x, z: point.z }); },
onHit:   (id, zone, pt) => { audio.play('fleshHit', { x: pt.x, z: pt.z }); },
onPickup:(n)            => { audio.play('pickup'); },
```

**Herd** — two hooks:
```ts
herd.onEvent((e) => {
  if (e.type === 'alert') audio.play('trumpet', { x: e.x, z: e.z });  // raise alarm
  if (e.type === 'kill') audio.play('trumpet', { x: e.x, z: e.z });   // death bellow
  if (e.type === 'trample') { audio.play('hurt'); /* + player damage */ }
});
```
Charge rumble-stomps need per-frame mode visibility. Member modes are private to
MammothHerd; the integrator should add a tiny accessor (herd.ts, ~4 lines):
```ts
/** Nearest CHARGE-mode member position, or null. */
charger(px: number, pz: number): { x: number; z: number } | null { ... }
```
then per frame:
```ts
const c = herd.charger(player.position.x, player.position.z);
audio.chargeLoop(!!c, c ?? undefined);
```
Also worth playing `trumpet` once on CHARGE entry (e.g. emit a `'charge'` HerdEvent from
`enterCharge` — or piggyback on `alert` for now).

**Player / game loop** (P3/P6 owners):
- player takes damage → `audio.play('hurt')`
- player death → `audio.play('death')`
- butcher interaction tick → `audio.play('squelch')` (+ `pickup` on meat added)
- round win / lose screens → `audio.play('win')` / `audio.play('lose')`
- lobby + menu buttons → `audio.play('uiClick')` in lobby.ts click handlers

**Multiplayer note:** remote players' throws/footsteps can reuse the same one-shots with
their wire positions, e.g. `audio.play('whoosh', { x: rp.x, z: rp.z })` on a remote
throw event. Whoosh/thunk/fleshHit are already distance-gated at 60m so spam is cheap.

## Tuning knobs

- `MASTER_VOLUME`, `AMBIENT_VOLUME`, `REF_DIST`, `STOMP_PERIOD_MS` — top of audio.ts.
- Per-sound character lives entirely in audio-synth.ts; each recipe is self-contained.
- Trumpet: fundamental 150-175Hz random, formant sweeps in `trumpet()` — the
  0.28s overshoot ramp is what makes it "rear up"; lengthen for bigger animals.

## Verification done by builder

- `bunx tsc --noEmit` — clean (whole project, zero errors).
- `/audio.html` dev page renders all 20+ buttons; not yet ear-checked in a browser
  by this agent (no audio output available) — flag for the verifier with ears.
