# INTEGRATION-FEEL2 — game-feel juice wiring

All juice is **built and self-tested** (`bun tests/feel.ts` 8/8, `bun tests/e2e.ts`
8/8, tsc + build clean). The feel-engineer owns `src/player/{controls,weapons,melee,
fp-rig,projectiles}.ts`, `src/core/feel.ts`, `src/ui/settings.ts`, plus two trivial
additive hooks in `src/core/audio.ts` (`setMasterVolume`/`setSfxVolume`).

The **read-only** files below (`src/main.ts`, `src/game/wiring.ts`,
`src/game/evo-wiring.ts`) need the orchestrator/evo-party agent to apply these exact
lines. Nothing here is auto-applied. Each block says WHERE and WHY.

Optional but recommended: HUD gets two tiny additive methods (§6) for the crosshair
hitmarker flare + low-hp pulse vignette. Without them the rest still works (the cbs
just no-op).

---

## 0. The one non-negotiable: wrap dt with feel.scale()

`FeelManager.scale(realDt)` returns the dilated sim dt (hitstop + kill slow-mo).
Every sim system must receive the dilated dt; HUD/menu timers keep real dt.

Construct ONE FeelManager per boot (both modes), share it. In `bootGame` (main.ts)
and `startEvolution` (evo-wiring.ts):

```ts
import { FeelManager, BreathFog } from '../core/feel'; // (main.ts: './core/feel')
const feel = new FeelManager();
const breath = new BreathFog(engine.camera, engine.scene);
```

In the `engine.start((dt, time) => { ... })` callback, FIRST LINE:

```ts
const realDt = dt;            // keep the wall-clock dt for impulses/breath/heartbeat
dt = feel.scale(dt);          // dilated sim dt — feed everything below
```

(If `dt` is a const param, rename the loop arg to `realDt` and `const dt = feel.scale(realDt)`.)

Then, AFTER the player controller has set the camera quaternion for the frame
(i.e. after `player.update(dt)` / `fpRig.update(...)`), add the camera impulse with
REAL dt so recoil/tilt snap-back is not frozen during slow-mo:

```ts
feel.applyTo(engine.camera, realDt);
feel.lowHpPulse(/* hp 0..100 */, realDt);
breath.update(realDt, /* winded 0..1 */);
```

---

## 1. main.ts (HUNT mode) — exact edits

**a) Imports** (top, with the other player imports):
```ts
import { FeelManager, BreathFog } from './core/feel';
import { Settings } from './ui/settings';
```

**b) Construct after `const player = new PlayerControls(...)` (line ~56):**
```ts
const feel = new FeelManager();
const breath = new BreathFog(engine.camera, engine.scene);
```

**c) Settings + sensitivity (after `input` exists; needs a relock + owner hooks).**
Put after `const audio = GameAudio.get();` (line ~86) so audio hooks resolve:
```ts
const settings = new Settings({
  relock: () => input.lock(),
  setQuality: (q) => engine.setQuality(q),
  setMasterVolume: (v) => audio.setMasterVolume(v),
  setSfxVolume: (v) => audio.setSfxVolume(v),
  setReduceBlood: (on) => blood.setReduceBlood?.(on),   // see §7 — blood owner adds this
  setFov: () => {},                                      // base FOV applied in the loop (§1f)
});
settings.attach();
```
(`input.locked` flips true on pointer-lock; call `settings.noteLocked()` once it does —
simplest: in the loop `if (input.locked) settings.noteLocked();`.)

**d) Feed sensitivity/invertY into controls every frame** — top of `world()` (line ~182),
before `player.update(dt)`:
```ts
player.sensMul = settings.sensMul;
player.invertY = settings.invertY;
```

**e) Wire weapons → feel** (after `weapons.setIntersect(...)`, line ~168):
```ts
weapons.setFeel(feel);
weapons.onLunge = (dir, speed, dur) => player.lunge(dir, speed, dur);
```

**f) Hitstop on projectile/melee connect.** In the `onHit` callback (line ~132),
right after the zone is known, add:
```ts
feel.hit(zone, false);   // animal connect — false = animal hitstop timing
```
The melee connect already fires hitstop from inside WeaponSystem (`onStrike`).

**g) Damage-taken tilt.** Wherever the local player is hurt, call
`feel.damageTilt(srcDir, player.viewYaw)`. The clean spots:
- `player.onHardLanding` (wiring.ts §3 below) — null srcDir (straight nod).
- wolf `bite` in wiring.ts `gameEvent`/`animalEvent` — pass `{x: px - e.x, z: pz - e.z}`.
- mammoth `trample` in wiring.ts — pass `{x: px - x, z: pz - z}`.
(See §3 — these live in wiring.ts, which takes a `feel` dep.)

**g2) Hitmarker + heartbeat → HUD** (after constructing `hud`, line ~82):
```ts
feel.onHitmarker = (k) => hud.hitmarker(k);          // §6 — additive HUD method
feel.onHeartbeat = (i) => { hud.pulseVignette(i); audio.play('hurt'); }; // §6 + temp SFX
```
(`audio.play('hurt')` is a placeholder thump until a dedicated `heartbeat` synth lands —
see §8. Rate-limit is fine; the heartbeat cadence is slower than 'hurt' minGap only near
death, so optionally gate it. Acceptable for ship.)

**h) Base FOV from settings + aim pinch.** wiring.ts already lerps
`BASE_FOV + player.targetFovBias`. Two changes there (§3): read base FOV from settings,
add `weapons.aimFovPinch`. main.ts must pass `settings` + `weapons` into GameWiring (§3).

**i) Loop tail** — inside `world()` after `wiring.frame(dt)` (line ~203). Use REAL dt:
```ts
feel.applyTo(engine.camera, realDt);
feel.lowHpPulse(selfHp, realDt);
const winded = Math.max(0, 1 - player.stamina / 25);
breath.update(realDt, winded);
if (player.groundSpeed > 7) breath.exhale(0.5);       // sprint exhale (rate-limited by pool)
if (input.locked) settings.noteLocked();
```
(`realDt` from §0 wrap. `selfHp` already exists at line ~97.)

---

## 2. evo-wiring.ts (EVOLUTION mode) — exact edits

Mirror of §1, adapted to the evo loop. `feel`, `breath`, `settings` constructed near
the top of `startEvolution` (after `const fpRig = ...`, line ~85):
```ts
import { FeelManager, BreathFog } from '../core/feel';
import { Settings } from '../ui/settings';
const feel = new FeelManager();
const breath = new BreathFog(engine.camera, engine.scene);
const settings = new Settings({
  relock: () => input.lock(),
  setQuality: (q) => engine.setQuality(q),
  setMasterVolume: (v) => audio.setMasterVolume(v),
  setSfxVolume: (v) => audio.setSfxVolume(v),
  setReduceBlood: (on) => blood.setReduceBlood?.(on),
});
settings.attach();
```

**Weapons → feel** (after `weapons.setMeleeIntersect(...)`, line ~218):
```ts
weapons.setFeel(feel);
weapons.onLunge = (dir, speed, dur) => player.lunge(dir, speed, dur);
feel.onHitmarker = (k) => hud.hitmarker(k);
feel.onHeartbeat = (i) => { hud.pulseVignette(i); audio.play('hurt'); };
```

**Hitstop + kill flare** in `hitTarget` (line ~155). After the blood spray, before/at
the damage call:
```ts
feel.hit(zone, true);                 // PvP connect — true = player timing (head=longer)
// ... existing damagePlayer(...) ...
if (dead) { feel.kill(); /* existing addKill/registerKill */ }
```
The `onHitAny`/`onMeleeHit` cbs (line ~198/204) route through `hitTarget`, so this one
spot covers both projectile and melee connects.

**Damage tilt** in `hurtSelf` (line ~173) — pass the attacker direction if known
(bot/peer last state) else null:
```ts
feel.damageTilt(srcDir ?? null, player.viewYaw);   // add a srcDir param to hurtSelf
```
(Cheapest: leave srcDir null for now → straight nod. Still reads as a hit.)

**Loop wrap** (`engine.start((dt, time) => {`, line ~345):
```ts
const realDt = dt; dt = feel.scale(dt);
player.sensMul = settings.sensMul; player.invertY = settings.invertY;
// ... existing body, but ALL existing `dt` usages now get the dilated value ...
```
**Loop tail** (after `worldFrame(dt, time)`, line ~401) — REAL dt:
```ts
feel.applyTo(engine.camera, realDt);
feel.lowHpPulse((myHp / maxHpAt(myRung)) * 100, realDt);
breath.update(realDt, Math.max(0, 1 - player.stamina / 25));
if (input.locked) settings.noteLocked();
```

**Per-rung look inertia (proto-human embodiment).** In `applySelfRung` (line ~122),
after `player.applySpeciesProfile(...)`:
```ts
player.lookInertia = (1 - formant(rung)) * 0.6;   // rung 1 heavy, top rung 0 = crisp
```
(controls.ts already auto-scales inertia from `prof.lope` as a fallback, so this is
additive polish — the heavier early-rung body feel.)

**FOV: base from settings + aim pinch.** The evo loop computes
`BASE_FOV + player.targetFovBias` (line ~384). Change to:
```ts
const targetFov = settings.fov + player.targetFovBias + weapons.aimFovPinch;
```
(`settings.fov` replaces the local `BASE_FOV` const; `weapons.aimFovPinch` is the
aim/draw zoom-in tension — already implemented, 0 when not aiming.)

---

## 3. wiring.ts (HUNT glue) — add a `feel` + `settings` + `weapons` dep

`GameWiring` already owns the hunt FOV lerp + damage events. Add three deps to
`WiringDeps` and pass them from main.ts §1's `new GameWiring({...})`:
```ts
feel: FeelManager;
settings: Settings;
weapons: WeaponSystem;
```

**FOV lerp** in `frame()` (line ~160) — change the target line:
```ts
const targetFov = this.d.settings.fov + player.targetFovBias + this.d.weapons.aimFovPinch;
```

**Damage tilt** at the three hurt sites:
- `player.onHardLanding` (line ~77): `this.d.feel.damageTilt(null, player.viewYaw);`
- trample (`animalEvent` line ~94): `this.d.feel.damageTilt({x: player.position.x - x, z: player.position.z - z}, player.viewYaw);`
- bite (`gameEvent` line ~130): `this.d.feel.damageTilt({x: player.position.x - e.x, z: player.position.z - e.z}, player.viewYaw);`

---

## 4. Default sensitivity decision

**Default = 1.0× (current 0.0022 rad/px), unchanged.** Rationale: the playtester said
"maybe the sensitivity is fucking with me" — that's an it's-not-tunable complaint, not
a too-fast complaint. The fix is the SLIDER (0.3×–3×, persisted), not a new baseline.
Shipping a different default would invalidate the existing e2e movement expectations and
muscle memory. The slider lets the playtester dial their own — that IS the fix.

Look inertia default = 0 in hunt mode (raw, unchanged hunt feel); only evolution rungs
add inertia. Verified: e2e movement test unchanged (10.6m in 2s).

---

## 5. What's already done inside the owned files (no wiring needed)

- **Melee de-clunk**: input buffering (clicks in the 0.35s recovery tail queue the next
  swing), lunge assist (target within 3m/±35° → `onLunge` fires at swing start), swing-arc
  additive trail ribbon (fp-rig, 90ms fade), recovery -15% (RECOVER_S 0.3→0.255).
  Connect hitstop via `feel.hit('body', true)` in `onStrike`.
- **Throw de-clunk**: recoil kick on release (`feel.recoilKick`, bows scale with draw),
  windup max-hold 1.2s auto-release (no infinite hold), aim FOV pinch -6°/0.12s
  (`weapons.aimFovPinch`), release latency already ≤16ms (next-frame wantThrow).
- **Projectile tracer**: slim additive streak behind throws ≥18 m/s (projectiles.ts).
- **Movement snap**: ACCEL 38→55 (~0.1s to walk cap, <0.25s to sprint), friction +20%
  (11→13.2), landing FOV thump (−4° punch, eases back). wishLen normalization verified
  correct (single-key = full input; no dead-feel).
- **Breath fog + heartbeat**: `BreathFog` (feel.ts) + `feel.lowHpPulse`/`onHeartbeat`.

---

## 6. HUD additive methods (recommended — src/ui/hud.ts, NOT feel-owned)

Two small methods make the hitmarker + heartbeat land. Without them the feel cbs no-op
(safe). Suggested implementation (matches the existing `flashDamage` pattern at hud.ts:260):

```ts
/** Crosshair flare on a confirmed hit. 'kill' = bigger/red, 'headshot' = gold. */
hitmarker(kind: 'normal' | 'headshot' | 'kill'): void {
  // flash the existing crosshair element; e.g. add a class for ~120ms.
  // normal=white, headshot=gold, kill=red + slightly larger.
}
/** Low-hp heartbeat pulse vignette. intensity 0..1. Distinct from is-hit. */
pulseVignette(intensity: number): void {
  this.vignette.style.setProperty('--pulse', String(intensity));
  this.vignette.classList.add('is-pulse');
  setTimeout(() => this.vignette.classList.remove('is-pulse'), 180);
}
```
(`.is-pulse` CSS: a soft red radial inset that scales opacity with `--pulse`. The
existing `.is-hit` already styles the vignette — reuse the element.)

---

## 7. Blood reduce toggle (src/world/blood.ts, NOT feel-owned)

Settings calls `blood.setReduceBlood?.(on)` (optional-chained — safe if absent). The
blood owner should add:
```ts
setReduceBlood(on: boolean): void { this.reduced = on; } // gate spray/decal/trailDrip counts
```
When reduced, halve spray particle counts + skip decals (or shrink). Until added, the
toggle persists in settings but has no visual effect (no crash — optional chain).

---

## 8. Audio: heartbeat synth (optional follow-up, NOT feel-owned)

`feel.onHeartbeat` currently triggers `audio.play('hurt')` as a placeholder thump. A
dedicated low `lub-dub` synth in audio-synth2.ts + a `'heartbeat'` SoundName would read
better. Not blocking — the placeholder ships fine. `audio.setMasterVolume/setSfxVolume`
are already added (one master bus; sfx folds into master).
