# Player guide integration contract

Owner: UX-guide builder. File: `src/ui/guide.ts` (pure DOM, self-injected styles,
z-index 890 — under the HUD's 900 so death/round-end overlays cover everything).

The Guide handles its own triggers for: objective card on first pointer lock
(6 s then fade), `H` keydown + `?` button (top-right, under the compass) toggling
the controls overlay, and one-at-a-time tip sequencing. Callers only `notify()`
gameplay milestones; every event fires its tip at most once per session.
Tips raised before the first pointer lock are queued and flush ~1.2 s after lock.

## main.ts wiring (inside `bootGame`)

```ts
import { Guide } from './ui/guide';
```

After `const hud = new HUD();` (mode starts coop, same as the session):

```ts
const guide = new Guide({ mode: 'coop' });
```

Pass it into the wiring deps (see WiringDeps change below):

```ts
const wiring = new GameWiring({
  camera: engine.camera, audio, input, terrain, player, herd, session, hud, guide,
});
```

After the `weapons` construction block (player can act once locked; the Guide
defers the tip until then, and auto-chains the aim tip 4 s after it):

```ts
guide.notify('weaponReady');
```

Inside the existing `onStick` weapon callback (first spear/dart standing in the
ground → teach walk-over recovery):

```ts
onStick: (point, kind, remaining) => {
  if (kind === 'spear' || kind === 'dart') session.setSpears(remaining);
  audio.play('thunk', { x: point.x, z: point.z });
  guide.notify('nearSpear');                                   // ADD
},
```

In `net.onLobby`'s `hello` branch, right after the existing `session.setMode(...)`:

```ts
guide.setMode(teams.coop ? 'coop' : 'versus');
```

## src/game/wiring.ts edits (integrator-owned file)

1. Import + deps — add to the type imports and `WiringDeps` (after `hud: HUD;`):

```ts
import type { Guide } from '../ui/guide';
// …
  hud: HUD;
  guide: Guide;
```

2. Constructor — destructure `guide` alongside `session, hud, …` and add two
hooks at the end of the constructor:

```ts
// Hunger < 40 → one-shot starvation tip (notify() self-deduplicates).
session.on('update', (s) => { if (s.hunger < 40) guide.notify('lowHunger'); });
```

and inside the existing `player.onStaminaState` handler:

```ts
player.onStaminaState = (s) => {
  if (s === 'exhausted') {
    hud.toast('EXHAUSTED', 1500);
    guide.notify('lowStamina');                                // ADD
  }
};
```

3. `animalEvent()` — in the `'trample'` branch, inside the `< 9` (player was hit)
block after `hud.flashDamage()`:

```ts
this.d.guide.notify('damaged');
```

and in the `'kill'` branch after `hud.addKill(…)`:

```ts
this.d.guide.notify('killAnimal');
```

(Covers solo, host, and guest paths — `gameEvent()` funnels net kills/tramples
through `animalEvent()` already.)

4. `butcher()` — inside the `session.butcherHold(near, dt) >= 1` block after
`hud.toast('+6 MEAT', 1400)`:

```ts
this.d.guide.notify('meatGained');
```

## Guide API (src/ui/guide.ts)

- `new Guide({ mode })` — injects `#ph-guide-style`, appends overlay root.
- `notify('killAnimal'|'meatGained'|'lowStamina'|'lowHunger'|'damaged'|'nearSpear'|'weaponReady')`
  — once-per-session crosshair tips (4 s, below crosshair at 54 %, clear of the
  HUD prompt at 58 %). `weaponReady` chains the F/RMB-aim tip automatically.
- `show()` — re-show the mode-aware objective card (center-top at 118 px, under
  the hunger bar + HUD toast lane). Auto-fires on first pointer lock.
- `toggleControls()` — controls overlay: objective recap, MOVE/HUNT key columns,
  MEAT/HUNGER/STAMINA legend. Also bound to `H` and the `?` button internally.
- `setMode('coop'|'versus')`, `dispose()`.

---
Built: `src/ui/guide.ts` (222 lines) — objective card (pointer-lock auto-show,
6 s fade, H/`?` overlay re-entry), 8 one-shot contextual tips with queueing, and
a stone-and-bone controls overlay matching the hud.ts palette.
`bunx tsc --noEmit`: clean (exit 0).
