# INTEGRATION — SpeciesMorph (the 11 rungs, visibly distinct)

Makes one `RealisticAvatar` read as any of the 11 hominin rungs so other
players SEE your rung at a glance (EVOLUTION-MODE "Species FEEL" canon). Pure
composition layered on top of the committed avatar pipeline — no fork.

```ts
import { SpeciesMorph } from './entities/species-morph';

await avatar.ready;                       // morph needs the bound rig
SpeciesMorph.apply(avatar, rung);         // 1..11, instant
SpeciesMorph.transition(avatar, from, to, 1.2); // tween stature + stoop (s)
SpeciesMorph.clear(avatar);               // detach hook, free parts, reset scale
```

`avatar.update(dt, time, anim, speed01)` keeps being called as usual — the
morph rides along via the avatar's per-frame hook (see below). Call `apply`
once per rung; call `transition` when a kill bumps you up/down the ladder.

## What each rung changes (all driven by `species-ladder.ts`)

1. **Stature** — `avatar.group.scale` from ladder `heightScale` (0.65 floresiensis
   → 1.0 sapiens) plus an X/Z **breadth** bump for the stocky cold-adapted rungs
   (Neanderthal 1.13×, Denisovan 1.10×). Whole-group scale only — skinning-safe
   per FACTS.md; no bone-level scaling that would explode the rig. Scaling
   `group` (not the rig) is correct because `remote-avatar.ts` keeps the name tag
   a *sibling* of `av.group`, so tags never inherit the stature scale.
2. **Stoop** — additive forward bend on Spine/Spine1/Spine2/Neck (+ arms swung
   forward, gaze lifted) proportional to ladder `stoop` (~0.46 rad total at
   Sahelanthropus stoop=1.0 → 0 by rung 6). Applied EVERY frame *after* the clip
   pose, so walk/run/idle all stay hunched. World-axis rotation (same math as
   `RealisticAvatar.rotateBoneWorld`) so it is robust to joint orientations.
3. **Fur coverage** — bone-parented fur shells (`garments.ts addFurShells`)
   whose extent follows ladder `furCoverage`: full leg/forearm/torso/scalp pelt
   at rung 1, thinning to upper-arm tufts by rung 5, bare from rung 6+. Reuses
   the existing `furMat`/`furTexture` (same approach as the mammoth fur).
4. **Head character** — `garments.ts addHeadCharacter` adds a brow ridge + heavy
   prognathic jaw + receding fur skull-cap scaled by "primitiveness"
   (`(10-rung)/9`, clamped): pronounced at rung 1, subtle by 7–8, gone by 10.

## The one permitted avatar-core addition

`realistic-avatar.ts` gained a single public hook (marked `// species-morph hook`):

```ts
onAfterUpdate: ((dt: number) => void) | null = null;  // field
...
this.onAfterUpdate?.(dt); // last line of update(), after mixer + look + throw
```

This is the only edit to the avatar core. It fires once per frame *after* the
mixer has written the clip pose and after the look/throw overlays, which is
exactly where additive stoop + stature must layer in. `apply()` installs the
hook; `clear()` removes it. Everything else lives in `species-morph.ts` /
`garments.ts`.

## Why fur/head parts are built at neutral scale

`addFurShells`/`addHeadCharacter` read **current world transforms** and use
`Object3D.attach()` (preserves world transform on reparent). If built while the
group were already stature-scaled, the parts would render at a fixed world size
and look oversized on a 0.72× hominin. So `SpeciesMorph` snaps `group.scale` to
1 before building parts, then applies the per-rung scale — every part then
scales uniformly with the body. (No frame renders mid-call, so the snap is
invisible.) Call your builders the same way if you add new ones.

## Files

- `src/entities/species-morph.ts` — `SpeciesMorph` class (apply / transition / clear)
- `src/entities/garments.ts` — `addFurShells`, `addHeadCharacter` (+ private `furShell`)
- `src/entities/realistic-avatar.ts` — `onAfterUpdate` hook (3 lines, marked)
- `morph.html` + `src/dev/morph-demo.ts` — firelit rungs 1/4/7/10 walking lineup
  (keys: 1/2/3 anim, L look-sway, Space evolve +1 rung, R reset)
- `verification/evo/morph-lineup.png` — builder evidence (1280×800)

## Notes for the evolution / weapons / HUD agents

- Morph is purely cosmetic — it never touches HP, hitbox, speed (those read the
  ladder directly). Hitbox scaling for PvP is the game agent's job; the avatar
  visual scale and `hitboxScale` happen to track `heightScale` so they agree.
- `transition()` is safe to call mid-walk; it tweens scale + stoop and swaps
  fur/head for the destination rung at the start of the tween.
- Fallback `Caveman` (procedural) is NOT supported by SpeciesMorph — it targets
  `RealisticAvatar` only. If you downgrade to `Caveman`, skip the morph.
