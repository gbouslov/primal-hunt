# INTEGRATION — movement (src/player/controls.ts)

Builder: movement-physics agent. Public surface main.ts already uses is unchanged:
`position`, `update(dt)`, `viewYaw`, `viewPitch`, `groundSpeed`.

## New public members

| Member | Type | What it is |
| --- | --- | --- |
| `isCrouched` | `boolean` | Crouch intent (KeyC toggle OR ControlLeft hold). Eye height eases 1.7→1.05 at 8/s; use this for anim state over the wire. |
| `stamina` | `number` | 0..100 live pool. Read every frame for HUD bar. Sprint drains 12/s, jump costs 8, regen 16/s idle (after 1s rest) / 8/s walking. |
| `onStaminaState` | `(state: 'ok' \| 'low' \| 'exhausted') => void` | Fires only on transitions. `low` = stamina < 25 (breathing sway already applied to camera). `exhausted` = hit 0 → sprint locked (forced walk) until stamina recovers to 20. Wire heavy-breathing audio + HUD pulse here. |
| `onHardLanding` | `(impactSpeed: number, severe: boolean) => void` | Fires on landings with fall speed > 12 m/s; `severe` true above 19 m/s. Damage table is main.ts's business. |
| `targetFovBias` | `number` (getter) | `0` or `+6`. Camera FOV is owned by main.ts — lerp toward `BASE_FOV + player.targetFovBias`. |
| `StaminaState` | exported type | `'ok' \| 'low' \| 'exhausted'`. |

## Suggested main.ts wiring

```ts
// HUD + audio hooks (set once after construction)
player.onStaminaState = (s) => {
  hud.setStaminaMode(s);              // e.g. tint bar red on 'exhausted'
  audio.setBreathing(s === 'exhausted' ? 2 : s === 'low' ? 1 : 0);
};
player.onHardLanding = (speed, severe) => {
  const dmg = severe ? 35 + (speed - 19) * 8 : (speed - 12) * 3; // example table
  health.damage(dmg);
  audio.playLandThud(severe);
};

// per frame, after player.update(dt) — sprint FOV stretch
const targetFov = BASE_FOV + player.targetFovBias;
camera.fov += (targetFov - camera.fov) * Math.min(1, 6 * dt);
camera.updateProjectionMatrix();

// per frame HUD
hud.setStamina(player.stamina / 100);
```

Inputs: `KeyC` (crouch toggle), `ControlLeft` (crouch hold), `Space` (jump),
`ShiftLeft/Right` (sprint) all already flow through `input.down()` — no input.ts
changes needed.

## Behavior notes (all tunables are consts at the top of controls.ts)

- **Crouch**: speed cap 2.2 m/s; no jump while *fully* crouched (eye ≤ 1.15); jumping
  is allowed mid-transition; standing up is always allowed (no ceilings in this world).
- **Jump feel**: 0.12s coyote time, 0.15s jump buffering (press slightly before landing
  still jumps), landing dip −0.06m over 0.18s on landings with fall speed > 6 m/s.
  Horizontal speed is hard-capped airborne too → no bunny-hop gain.
- **Sprint**: needs > 10 stamina to start, drains to 0 once going; blocked while
  crouched or exhausted. `targetFovBias` only reads +6 while actually moving fast.
- **Slopes**: speed ×(1 − 0.55·uphillGrade), slight downhill boost (×(1 + 0.18·grade)).
  `terrain.slope() > 0.85` = unwalkable → forced slide downhill at 6 m/s with input
  accel damped to 15% and jumping disabled (prevents mountain cheesing).
- **Micro-step smoothing**: ground height sampled 0.35m ahead in the move direction and
  eased at 14/s (clamped ±0.45m of true ground) — kills stair-stepping on the 4.7m grid.
- **Air control**: 30% accel airborne, zero friction airborne.
- **Headbob**: stronger + faster when sprinting, fades to none while crouched;
  slow breathing sway appears below 25 stamina (scales as stamina → 0).

## Tradeoffs / known limits

- Ground glue uses a 0.6m snap-down so walking downhill never flickers airborne;
  drops steeper than that per-frame become real falls (coyote time covers the edge).
- Crouching while airborne eases the eye but effectively shifts the feet — harmless on
  a heightfield, revisit if ceilings/overhangs ever exist.
- Stamina regen at 8/s while walking applies immediately (no 1s delay); the 1s rest
  delay gates only the fast 16/s idle regen.
