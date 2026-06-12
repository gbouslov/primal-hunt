# INTEGRATION — RealisticAvatar (rigged GLB hunters)

`src/entities/realistic-avatar.ts` exports `RealisticAvatar` with **exactly** the
procedural `Caveman` public surface — drop-in swap:

```ts
new RealisticAvatar(appearance: Partial<CavemanAppearance>)  // same defaults
.group: THREE.Group            // origin at feet, +Z facing — add/position like Caveman
.update(dt, time, anim, speed01)
.setLook(yaw, pitch)           // additive Neck+Head aim, same clamps
.appearance / .eyeHeight / .height
RealisticAvatar.EYE_HEIGHT / .THROW_DURATION   // same values as Caveman
.ready: Promise<void>          // EXTRA: resolves when GLB+clips are bound
```

Differences that matter to integrators:

1. **Async load.** Constructor returns immediately with an empty `group`;
   meshes appear ~100–600 ms later (GLBs are cached after first load, so the
   2nd+ instance of the same body is instant). `update()`/`setLook()` are safe
   no-ops before then. If a spawn-pop bothers you, `await avatar.ready`.
2. **Anim quality** comes from RPM clips (idle/walk/run, gender-matched);
   `anim==='throw'` plays the same 0.45 s procedural one-shot as Caveman, as a
   bone-space overlay — spear release timing is unchanged.
3. **Appearance mapping:** `gender` → masculine/feminine body + clip set;
   `skinTone 0–4` → body pick (male: tones 0–2 body A, 3–4 body B) + material
   tint matching `char-preview.ts` SKIN_RAMPS; `hairColor` → hair material tint;
   `warpaint` → face decal; `species==='neanderthal'` → 1.12×/1.08× breadth
   scale + fur crown band (uses male body B).

## Swap points

- **Lobby preview (`src/ui/char-preview.ts`)** — already probes for this module
  via dynamic import and prefers it automatically in dev. The probe uses a
  runtime `.ts` specifier that Vite will NOT bundle for production — for prod
  builds call the injection hook somewhere in startup instead:

  ```ts
  import { setAvatarCtor } from './ui/char-preview';
  import { RealisticAvatar } from './entities/realistic-avatar';
  setAvatarCtor(RealisticAvatar);
  ```

- **Remote players (`src/entities/remote-avatar.ts`)** — replace the capsule
  body with a `RealisticAvatar` built from the peer's `PlayerProfile.appearance`
  (falls back to species defaults when absent):

  ```ts
  const av = new RealisticAvatar(profile.appearance ?? { species: profile.species });
  this.group.add(av.group, makeNameTag(name));
  // in apply(s): group.position.set(s.x, s.y - av.eyeHeight, s.z); group.rotation.y = s.yaw;
  //              av.setLook(0, s.pitch); av.update(dt, time, s.anim, speed01FromVelocity);
  ```

  `s.y` is eye height — use the instance's gender-aware `av.eyeHeight`, not 1.7.
  Derive `speed01` like main.ts does for the local Caveman (|vel| / sprintSpeed).

- **First-person hands** — not provided; keep whatever main.ts uses. The
  RealisticAvatar is for 3rd-person/remote/lobby views.

## Fallback policy

`Caveman` (procedural) stays untouched. If a GLB 404s or WebGL memory is tight
on a device, catch on `avatar.ready` and construct a `Caveman` with the same
appearance object — identical API makes the downgrade one line.

## Files owned by this system

- `src/entities/realistic-avatar.ts` — class (mixer, crossfades, overlays)
- `src/entities/avatar-loader.ts` — GLB/clip caching, body pick, tints
- `src/entities/garments.ts` — outfit hiding, skin/hair retint, fur garments
- `public/assets/avatars/**` — 3 bodies + 6 clips (9.6 MB, see ASSETS.md §6)
- `avatar.html` + `src/dev/avatar-demo.ts` — firelit 4-up preview
  (`?nogarments` query strips garments for debugging)
- `verification/avatar/lineup-idle.png`, `lineup-run.png` — builder evidence
  (verifier should re-shoot per RUBRIC)
