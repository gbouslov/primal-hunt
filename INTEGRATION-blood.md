# INTEGRATION — blood.ts (BloodVFX)

Owner of `src/world/blood.ts`. This doc tells the integrator exactly where to wire it.
Nothing below has been applied — main.ts and wiring.ts are untouched.

## API

```ts
import { BloodVFX } from './world/blood';
const blood = new BloodVFX(engine.scene, terrain);

blood.spray(point: Vector3, dir: Vector3, intensity: number /*0..1*/, snowy?: boolean);
blood.decal(x: number, z: number, sizeM: number, snowy?: boolean);
blood.trailDrip(x: number, z: number);
blood.update(dt: number, camPos: Vector3); // every frame
```

- `snowy` picks the vivid-on-snow tint. If omitted on `decal`, it self-derives from
  `terrain.height > 52` (the splat snow-ramp start; wiring.ts uses 62 for *audio* —
  52 is correct for *visuals* since that's where the splat texture starts blending).
  For `spray` the caller should pass `terrain.height(point.x, point.z) > 52`.
- `spray(..., snowy=true)` automatically stamps a stain decal ~0.7m along `dir`.
- Pools: 6 spray bursts × 200 particles, 40 decals (90s fade), 80 trail drips (45s
  fade) — oldest always recycled, no caller-side throttling needed.

## 1. main.ts — construction + per-frame update

In `bootGame`, after `const fauna = new Fauna(...)` (needs terrain + scene):

```ts
const blood = new BloodVFX(engine.scene, terrain);
```

In `world(dt, time)`, anywhere after `player.update(dt)` (suggested: next to
`grass.update`):

```ts
blood.update(dt, engine.camera.position);
```

## 2. main.ts — onHit → spray + decal

Inside the existing `onHit: (targetId, zone, point, kind)` callback (main.ts ~line 91),
after `dmg` and `dir` are computed (`dir` is already the camera world direction —
exactly the projectile travel direction we want; blood exits the far side):

```ts
const snowy = terrain.height(point.x, point.z) > 52;
blood.spray(point, dir, dmg / 30, snowy);                 // dmg 2..30 → 0.07..1.0
blood.decal(point.x, point.z, 0.35 + (dmg / 30) * 0.9, snowy); // ground splat under the hit
```

Put this right before the `if (sync.guest)` branch so guests get local feedback too
(host snapshot will confirm hp; the splash is cosmetic and fine to fire optimistically).
Headshots (`zone === 'head'`) can optionally add `* 1.2` intensity — taste call.

## 3. Wounded trail — exact wiring spot

`wiring.ts animalEvent` is the WRONG spot: it only fires on trample/kill/alert, not
per-frame, so it can't give a per-2m cadence. Use a **per-frame wounded-position
sampler in `GameWiring.frame()`** — exact spot: `src/game/wiring.ts`, inside
`frame(dt)`, immediately after `hud.setCompass(player.viewYaw)` and before
`this.butcher(dt)`. That placement runs on host, solo, AND guests (guests' herd/fauna
state is hydrated by `applyWire`, so trails render for everyone with zero net traffic).

Add `blood: BloodVFX` to `WiringDeps`, then:

```ts
private lastDrip = new Map<string, { x: number; z: number }>();

private bloodTrail(): void {
  const { herd, fauna, blood } = this.d;
  // AnimalWire = [id, kind, x, z, yaw, speed01, hp]; kind 0 mammoth, 1 deer, 2 wolf
  const MAX_HP = [100, 30, 25]; // wounded thresholds: mammoth uses its WOUNDED gate (30)
  const WOUND = [30, 30, 25];   // hp below this (and > 0) bleeds
  for (const w of [...herd.state(), ...fauna.state()]) {
    const key = `${w[1]}-${w[0]}`;
    if (w[6] <= 0 || w[6] >= WOUND[w[1]]) { this.lastDrip.delete(key); continue; }
    const p = this.lastDrip.get(key);
    const moved = p ? Math.hypot(w[2] - p.x, w[3] - p.z) : Infinity;
    if (moved >= 2) {
      blood.trailDrip(w[2], w[3]);
      this.lastDrip.set(key, { x: w[2], z: w[3] });
    }
  }
}
```

Call `this.bloodTrail()` from the spot named above. Notes:
- Mammoth `hp < 30` exactly matches herd.ts's `enterFlee → WOUNDED` routing (herd.ts
  line ~107), so drips start the moment the limp starts. Deer (30hp max) and wolf
  (25hp) bleed after any non-lethal hit — intended: they're trackable the moment
  they're hurt, which is the hunting fantasy.
- `MAX_HP` is shown for context only; delete it if unused (no-unused-locals).
- Map churn is bounded (≤13 animals); `delete` on heal/death keeps it tidy.
- ~2m at deer flee speed ≈ a drip every ~0.25s while sprinting — under the 80-slot /
  45s budget (≈180 drips max demand; ring recycles oldest, trail stays ~160m long).

## 4. Butcher → decal burst

`src/game/wiring.ts`, inside `butcher(dt)`, in the success branch (the
`session.butcherHold(...) >= 1` block where `squelch` plays). `harvestableCarcass()`
must also return the carcass position — extend its return to
`{ key, meat, max, pos: THREE.Vector3 }` (it already has `c` in scope at both return
sites). Then:

```ts
this.d.blood.decal(c.pos.x, c.pos.z, 1.1 + Math.random() * 0.5);
this.d.blood.spray(c.pos, UP_SCRATCH /* (0,1,0) */, 0.45); // gore puff, auto-snow handled by caller h>52 if desired
```

One decal + a 0.45-intensity upward spray per completed butcher stage = a growing
gore pool over the 3-stage mammoth butcher. Pass
`this.d.terrain.height(c.pos.x, c.pos.z) > 52` as `snowy` for both calls.

## Perf

- Draw calls: +3 total (1 Points, 2 InstancedMesh), 2 materials, 1 canvas texture.
- `update()` is allocation-free: 4 uniform writes, no CPU particle sim (positions are
  closed-form `origin + vel·t − ½gt²` in the vertex shader; dead slots are pushed
  off-screen in the vertex stage, killed before the fragment stage).
- Spawn cost: spray writes one 200-slot slice with `addUpdateRange` (partial GPU
  upload); decal/trail write one instance each.
- Measured budget: 1200 point sprites + ≤120 small quads — well under 0.5ms; no
  quality toggle needed.
- Decals fade out past 150-190m from the camera (kills far overdraw).
- `polygonOffset(-2,-2)` + height+0.02 + `depthWrite:false` → no z-fighting.

## tsc

`bunx tsc --noEmit` exit 0 on the whole project as of this commit (blood.ts adds no
errors; player/* was also clean at check time, 2026-06-11).
