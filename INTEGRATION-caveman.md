# Caveman avatars — integration notes

Procedural hunter bodies for remote players (and the lobby preview). Replaces the
capsule placeholder inside `src/entities/remote-avatar.ts`.

## Files
- `src/entities/caveman.ts` — `Caveman` class: hierarchy assembly + procedural
  idle/walk/run/throw animation + look aiming.
- `src/entities/caveman-parts.ts` — appearance schema, species/gender proportions,
  cached geometries (per species+gender) and materials (per appearance hash).
- `caveman.html` + `src/dev/caveman-demo.ts` — isolated preview at
  `http://localhost:5199/caveman.html` (1/2/3 anim, T throw, A auto-cycle,
  L look-sway, M 30 m silhouette check). Window exposes `__cam`/`__controls`
  for screenshot tooling.

## Public API
```ts
import { Caveman, DEFAULT_APPEARANCE, type CavemanAppearance } from './entities/caveman';

const man = new Caveman({ species: 'neanderthal', gender: 'female', skinTone: 3 });
scene.add(man.group);
man.update(dt, time, anim, moveSpeed01); // every frame ('idle'|'walk'|'run'|'throw')
man.setLook(yawOffset, pitch);           // aim head/torso; pitch clamped ±0.6
man.eyeHeight; man.height;               // gender+species aware, meters
Caveman.EYE_HEIGHT;                      // { sapiens: 1.66, neanderthal: 1.53 } (male)
Caveman.THROW_DURATION;                  // 0.45 s
```
- **Origin / axes:** `group` origin at the feet, **+Z is facing**. All four
  appearance variants are 3.2–3.5k tris; geometries and materials come from
  module caches, so N avatars cost N draw lists but share buffers/programs.
- **Never dispose** the geometries/materials of a Caveman — they are shared
  caches. Disposing the avatar = `scene.remove(man.group)`, nothing else.

## Appearance schema (wire-safe)
`CavemanAppearance` is a plain JSON object — put it on `PlayerProfile` / lobby
messages as-is. All fields beyond `species` are optional; `resolveAppearance`
fills defaults (gender male, skinTone 2, hairColor black / red for neanderthal,
warpaint none).
```ts
type CavemanAppearance = {
  species: 'sapiens' | 'neanderthal';
  gender: 'male' | 'female';      // female: 0.93 scale, narrower shoulders, wider
                                  // hip ratio, no beard, long back hair
  skinTone: number;               // 0 light .. 4 dark; ramp per species
                                  // sapiens #d9a886→#5a3a24, neanderthal #d09a78→#6b4530
  hairColor?: 'black' | 'brown' | 'red' | 'grey';
  warpaint?: 'none' | 'ochre' | 'ash';  // eye band + upper-arm rings
};
```
The lobby customization screen should construct one `Caveman` per option change —
construction is cheap (cache hits) — or keep one instance per species/gender and
swap; simplest is rebuild on change.

## Swapping into RemoteAvatar
```ts
export class RemoteAvatar {
  readonly group: THREE.Group;
  private man: Caveman;
  private anim: Anim = 'idle';
  constructor(scene: THREE.Scene, species: string, name: string) {
    this.man = new Caveman({ species: species === 'neanderthal' ? 'neanderthal' : 'sapiens' });
    this.group = this.man.group;
    const tag = makeNameTag(name);
    tag.position.y = this.man.height + 0.35;   // was hardcoded 2.15
    this.group.add(tag);
    scene.add(this.group);
  }
  apply(s: PlayerState): void {
    this.group.position.set(s.x, s.y - 1.7, s.z); // see eye-height note below
    this.group.rotation.y = s.yaw + Math.PI;      // model faces +Z; yaw 0 looks −Z
    this.man.setLook(0, s.pitch);
    this.anim = s.anim;
  }
  update(dt: number, time: number): void {        // NEW — call from the render loop
    const speed01 = this.anim === 'run' ? 1 : this.anim === 'walk' ? 0.6 : 0;
    this.man.update(dt, time, this.anim, speed01);
  }
  dispose(scene: THREE.Scene): void { scene.remove(this.group); }
}
```
Whoever owns RemoteAvatar instances (net/room or main loop) must call
`avatar.update(dt, time)` once per frame — the old placeholder had no per-frame
hook, this is the one new requirement.

### Eye-height mapping (important)
`PlayerState.y` is the **camera** eye position and `src/player/controls.ts` uses a
fixed `EYE = 1.7` for every species. Therefore the correct grounding transform is
`group.y = s.y - 1.7` — i.e. subtract the *controller's* constant, **not** the
model's per-species eye height. Subtracting `Caveman.EYE_HEIGHT[species]` would
float neanderthals ~17 cm in the air (terrain + 1.7 − 1.53). The rendered head
ends up slightly below the true camera height for neanderthals/females; that is
invisible in practice and feet-on-ground wins. If controls.ts ever becomes
species-aware, switch both sides to `avatar.man.eyeHeight` in one commit.

### Anim / throw semantics
- `anim === 'throw'` triggers the 0.45 s one-shot on its **rising edge**;
  locomotion keeps playing underneath and resumes automatically. Hold `'throw'`
  for at least one snapshot (≥ 66 ms at 15 Hz) so remotes see the edge; it must
  return to idle/walk/run before a second throw can retrigger.
- `moveSpeed01`: pass measured speed (`hyp(vx,vz) / 8.6` clamped 0..1) if you have
  it; the anim-based fallback above looks fine at 15 Hz snapshot rates.
- `setLook(yawOffset, pitch)`: pitch > 0 = up, clamped ±0.6; yaw offset is split
  60% head / 40% torso. With full yaw applied to the group (as above) pass 0 —
  optionally lag the group yaw and feed the residual for a head-leads-body feel.

## Distinguishability (RUBRIC P4)
Verified at 30 m in the demo (M key, screenshot
`verification/p4/caveman-30m-silhouette.jpeg`): neanderthal reads ~7% shorter,
~25% wider (barrel chest + shoulder fur pelt + heavier limbs); sapiens reads tall
and lean with chest strap + bone necklace. Color seconds the silhouette: ruddier
neanderthal skin, redder beard.

## Tunables
| What | Where |
|---|---|
| Proportions per species/gender | `BASE_CFG` + `cavemanCfg` in `caveman-parts.ts` |
| Skin/hair ramps, warpaint colors | `SKIN_RAMP`, `HAIR_RGB`, `warpaintMat` |
| Garment shapes | `TORSO_PTS` / `WRAP_PTS` / `LOIN_PTS` + builders in `cavemanGeo` |
| Gait freq/amplitudes | constants in `Caveman.poseLegs/poseCore/poseArms` (walk 1.9 Hz → run 2.7 Hz) |
| Throw choreography | `Caveman.poseThrow` (windup 0–42%, snap 42–64%, follow-through) |

## Known limits (acceptable for now)
- No foot IK; on steep slopes feet can float/clip (same as mammoth).
- FP arms (P4 second bullet) are NOT part of this module — the first-person rig
  is a separate, camera-attached system.
- Hands are mitts; fine at 5 m+. If a spear gets parented to the right hand later,
  attach to `armR.elbow` at `(0, -foreArm - 0.03, 0)` (currently private — expose
  a `rightHandSocket` getter when needed).
