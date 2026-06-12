# INTEGRATION — Avatar contact shadows (grounding cue)

`src/entities/avatar-grounding.ts` exports `ContactShadow` — a soft radial-gradient
decal dropped on the ground under an avatar's feet so it reads as standing ON the
terrain, not floating. PURE COSMETIC + LOCAL: adds only a ground-decal mesh, touches
no sim/net/collision, MP-safe (each client renders its own). The directional shadow
map is too soft/absent up close; this fills the contact AO.

## API

```ts
import { ContactShadow } from './entities/avatar-grounding';

const s = new ContactShadow(scene);              // adds a flat decal quad to the scene
s.place(x, groundY, z, feetY?, opacity?);        // per frame, under the feet
s.setVisible(true|false);                         // toggle without moving
s.dispose();                                      // remove + release pooled texture
```

- `x, z` — feet world XZ.
- `groundY` — terrain height at (x,z) (`terrain.height(x,z)`). Decal sits here + a tiny lift; polygonOffset beats z-fight.
- `feetY` (optional) — the avatar's ACTUAL feet world Y. When the feet lift above the
  ground (jump) the shadow fades out (FADE_START 0.18m → FADE_END 1.6m). Omit (or pass
  `groundY`) for an always-grounded body.
- `opacity` (optional) — extra 0..1 multiplier (e.g. a distance fade). Default 1.

ONE gradient texture is shared across all instances; each instance is a cheap quad
(2 tris) + its own thin material so opacity animates independently. ~12 avatars ≈ 12
draw calls, holds 55+ fps (verified 123 fps in the harness).

## (1) Local third-person body — main.ts

In the `thirdPerson.enabled` block (main.ts ~584). The TP body origin is at the FEET
(`third-person.ts` `placeBody` sets `body.group.position` = `(x, feetY(x,z), z)` where
`feetY = terrain.height(x,z) + FEET_SINK`). So the contact shadow goes right under
`thirdPerson.body.group.position`.

Add a module-scope handle near `let tpSway: SwaySystem | null = null;`:

```ts
import { ContactShadow } from './entities/avatar-grounding';
let tpShadow: ContactShadow | null = null;
```

Inside `if (thirdPerson.enabled) { ... if (body) { ... } }`, after the sway block:

```ts
if (!tpShadow) tpShadow = new ContactShadow(engine.scene);
const fp = body.group.position;                 // feet world pos (TP body origin = feet)
const gy = terrain.height(fp.x, fp.z);
tpShadow.place(fp.x, gy, fp.z, fp.y);           // fp.y is feet Y → fades on jump
tpShadow.setVisible(true);
```

In the `else { fpRig.update(...) }` branch (first-person view), hide it so it doesn't
linger under an invisible body:

```ts
} else {
  tpShadow?.setVisible(false);
  fpRig.update(dt, weapons.rigState, rigBob, weapons.currentWeapon, weapons.spinPhase);
}
```

(The TP body's feet already pin to `terrain.height` via `third-person.ts`, so `gy`
here always matches the body's foot plane — no double-sampling drift.)

## (2) Remote players + bots — main.ts

In the `for (const [id, r] of remotes)` loop (main.ts ~731). `r.avatar.group.position`
is the remote body's FEET (`remote-avatar.ts` `apply` sets group origin to
`s.y - eyeHeight` = feet world Y). Give each remote record a `shadow` field and place
it from the avatar group position + terrain height under it.

Extend the `remotes` record type (main.ts ~636) with `shadow: ContactShadow`:

```ts
// where the record is built (main.ts ~692, alongside `const avatar = new RemoteAvatar(...)`)
const shadow = new ContactShadow(engine.scene);
// ...store it: remotes.set(id, { buf, avatar, shadow, lastT, since, sway });
```

Inside the loop, after `r.avatar.update(dt, time)`:

```ts
const gp = r.avatar.group.position;             // feet world pos
const gy = terrain.height(gp.x, gp.z);
r.shadow.place(gp.x, gy, gp.z, gp.y);           // fades if a remote is mid-jump
r.shadow.setVisible(r.avatar.group.visible);    // mirror the avatar's own visibility
```

On despawn (main.ts ~658, where `r.avatar.dispose(engine.scene)` is called):

```ts
r.avatar.dispose(engine.scene);
r.shadow.dispose();
```

Bots in evolution mode render through this same `remotes`/`RemoteAvatar` path
(host bots ride the snapshot `players[]`, guests render them as remotes), so wiring
the remotes loop covers bots for free — no separate hook.

## Notes / invariants

- **No sim/net touch.** `place()` only moves a decal mesh from values the caller already
  has (feet pos + `terrain.height`). Disabling the whole feature leaves gameplay
  byte-identical. Safe to ship behind a quality toggle (skip `place()`/`setVisible(false)`).
- **MP-safe.** Each client constructs its own `ContactShadow`s; nothing crosses the wire.
- **Perf.** Shared texture, per-instance thin material. If a future quality toggle wants
  to cap shadow count, gate construction in the remotes loop (e.g. only nearest N).
- **Terrain z-fight** is handled by `polygonOffset(-2,-2)` + a 0.012m lift. If the decal
  ever pokes through on a steep slope, raise `GROUND_LIFT` in avatar-grounding.ts.

## Verification (builder)

- `bunx tsc --noEmit` clean for avatar-grounding.ts + grounding-demo.ts.
- Harness: `grounding.html` + `src/dev/grounding-demo.ts` (LEFT no shadow / RIGHT shadow,
  `?nosun` isolates the contact cue, `[J]` toggles jump-fade). Shoot with
  `bun tests/shot-grounding.ts` (needs vite on :5403).
- `bun tests/e2e.ts` = 24/24 with the local third-person contact shadow imported
  in main.ts.
- Evidence: `verification/realism/wave6-grounding/`
  - `isolated-floating-vs-grounded.png` — LEFT floats / RIGHT grounded (cast shadow off).
  - `feet-closeup.png` — contact pool hugging the boots vs none.
  - `split-grounded-vs-floating.png` — full scene with directional sun.
  - `jump-shadow-fade.png` — RIGHT avatar airborne, contact shadow faded out.
- fps: 123 @1280x800 in the harness (well above the 55 budget).
```

```
