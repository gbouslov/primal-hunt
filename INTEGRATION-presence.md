# INTEGRATION — Mammoth Presence pass (creature designer)

**Status:** DONE (uncommitted), tsc-clean for owned files, full e2e 8/8 green, 87-120 fps.
**Owned files touched:** `src/entities/mammoth.ts`, `src/entities/mammoth-fur.ts`,
`src/entities/herd.ts` (visual/animation only — FSM logic, damage, wire format untouched),
`src/dev/mammoth-demo.ts`. **New:** `src/entities/mammoth-gait.ts`.
**Verifiers:** `tests/verify-mammoth-demo.ts` (controlled poses), `tests/verify-mammoth-presence.ts` (in-game).

---

## 1. NEW `footfall` event — orchestrator wiring ask

A per-foot-plant event for **audio stomp + camera shake**. It rides a **SEPARATE
callback** from `herd.onEvent` — it never touches the net `GameEvent` stream, so
the multiplayer wire format and existing `trample/kill/alert` semantics are
byte-identical (e2e multiplayer m0-divergence stayed 0.1m).

### Contract

```ts
interface FootfallEvent {
  type: 'footfall';
  memberIndex: number;  // which herd member planted a foot
  x: number; z: number; // that mammoth's world position (not the foot — the body)
  heavy: boolean;       // matriarch (member 0) OR charging OR wounded = heavier stomp
}

herd.onFootfall((e: FootfallEvent) => {
  // e is only emitted when that mammoth is within ~60m of the camera (culled by
  // herd.setCamera — see §2). So you can wire unconditionally; range is pre-filtered.
  audio.play('stomp', { x: e.x, z: e.z });          // deep stomp, louder if e.heavy
  if (e.heavy) feel.cameraShake?.(/* small */);     // ground-shake within 25m (ART-DIR)
});
```

**The local part is already done by me** — a snow/dust puff sprite blooms at the
foot on every footfall (my scene objects, `FootfallPuffs` pool in `mammoth-gait.ts`).
You only need to add audio + (optional) camera shake.

**Wiring location:** alongside the existing `herd.onEvent(...)` in `main.ts` (~line 204).
`herd.onFootfall` is overloaded: pass a callback to subscribe. Solo + host both call it;
guests get it too (footfalls fire from `applyWire`). It is NOT broadcast over the net —
each client raises its own footfalls locally from the animal it already renders, so no
new wire traffic and no desync risk.

**Camera-shake ask (ART-DIRECTION "deep stomp audio with ground-shake within 25m"):**
gate a small `feel` impulse on `e.heavy && dist(camera, {e.x,e.z}) < 25`. Magnitude
should be subtle — a 3.5m animal's footfall, not an earthquake. Suggested: a 0.6°
pitch kick decaying over ~120ms. I expose nothing in `feel` myself (not my file);
this is your call.

---

## 2. REQUIRED wiring: `herd.setCamera(camera.position)` once per frame

```ts
// in the world loop, before/after herd.update():
herd.setCamera(engine.camera.position);
```

Drives two things:
1. **Distance-silhouette fur darkening** — the fur shader darkens+cools the coat past
   ~45m so the herd reads as a dark mass at 150m+ instead of dissolving into fog
   (the "invisible at 170m" bug). Without this call it keys off the spawn point
   (camPos defaults to ~(0,1.7,8)) — the herd still reads (palette is dark enough on
   its own) but the silhouette won't track as the player moves.
2. **Footfall/breath culling** — only spends puff/vapor sprites + raises footfall
   events within ~60m / ~90m of the camera.

**Degrades gracefully:** if you forget this, nothing breaks — the base palette is dark
enough that the herd is still visible at distance; you just lose per-player silhouette
tracking and the culling keys off spawn. But please wire it (one line).

Guest path: `applyWire` doesn't have the camera; call `herd.setCamera()` from your
guest loop the same way (it's safe to call every frame in any mode).

---

## 3. What I built (visual layer only — no FSM/damage/wire changes)

| System | Where | Notes |
|---|---|---|
| **Distance silhouette** | `mammoth-fur.ts` | Dark warm-umber palette (near detail) + fragment-shader darken/desaturate/cool past 45m (far silhouette). Split: palette = close, shader = far. New `uCam` uniform via `fur.setCamera()`. |
| **Weight in motion** | `mammoth.ts update()` | Slow cadence (0.42-1.04 Hz), 4-beat **lateral-sequence walk** (LH→LF→RH→RF), body roll/pitch per step, head sway leading + **trunk momentum lag** (lower segments swing later), idle ear flaps, tail. |
| **Per-footfall** | `mammoth.ts` + `mammoth-gait.ts` | Foot-plant edge detection (sin(phase) zero-cross), raises `Footfall` to herd → puff + `footfall` event. No leg-slide (SPEED_MS=4.5 already tuned to gait). |
| **Breath vapor** | `mammoth-gait.ts BreathVapor` | Periodic whitish vapor jet from the trunk tip; faster when winded (charge/flee/wounded). `depthTest:false` so it reads over the trunk. Own texture/pool (feel.ts BreathFog pattern, my own impl). |
| **States readable** | `herd.ts applyPose()` → `mammoth.setPose()` | wounded = right-side limp + dark matted flank patch; charge = head low/tusks forward/hunched/tail up/dust; alert = ears up + head turn toward threat. Visual only — driven from existing FSM `mode`. |
| **Rim-light ready** | `mammoth-fur.ts` | Outer shells roughness 0.86, vertexColors AO preserved; warm guard-tip color catches a warm fresnel. Coordinate further only via materials on my meshes. |

---

## 4. Tunables (one place each)

- **Silhouette darkening:** `mammoth-fur.ts` fragment hook — `smoothstep(45.0, 150.0, vCamDist)`
  start/end; `* 0.34` darken factor; `vec3(0.82,0.88,1.0)` cool tint. Lower the 0.34 for
  a blacker far silhouette.
- **Coat palette:** `mammoth-fur.ts` `PALETTE / BASE_COAT / UNDER_WOOL / MID_COAT / GUARD_TIP`.
- **Footfall range:** `herd.ts FOOTFALL_RANGE = 60` (m). **Heavy rule:** member 0 || CHARGE || WOUNDED.
- **Breath cadence:** `herd.ts breathe()` — 2.5-5.5s idle, 0.6-1.2s winded; `90m` cull radius.
  Visibility: `mammoth-gait.ts BreathVapor.jet/update` opacity+scale.
- **Gait cadence:** `mammoth.ts update()` — `0.42 + 0.62*run` Hz multiplier; `swing/knee` amps.
- **Pose blends:** `herd.ts applyPose()` maps mode→[limp, aggro, alertLook, alertUp].

---

## 5. Evidence (`verification/mammoth-presence/`)

- `a-herd-from-spawn.png` — **the money shot / baseline fix:** spawn (0,8) looking at the
  herd 164m away. Herd reads as dark masses (baseline `verification/loop/live-toward-herd.png`
  had them INVISIBLE).
- `demo-a-far-silhouette.png` — single mammoth at ~175m: dark mammoth w/ trunk+tusks on snow.
- `demo-c-head.png` — head close-up: domed skull, tusks, eyes.
- `demo-c-breath-vapor{,2,3}.png` — breath vapor pluming from the trunk in cold air.
- `demo-d-gait-{0,1,2}.png` — 0.4s-apart walk frames: legs cycle, no slide, footfall puff visible.
- `demo-state-{charge,wounded,alert,graze}.png` — readable states (charge = head-low/tusks-forward/dust).

**Demo:** `/mammoth.html?pose=walk|charge|wounded|alert|graze&cam=side|head|breath|gait|far` (P/arrows/C keys live).

---

## 6. Guarantees

- **Wire format frozen:** `state()`/`applyWire()`/`AnimalWire`/`encodeAnimal` untouched.
  `HerdEvent` (trample/kill/alert) untouched. `footfall` is a separate non-net callback.
  e2e multiplayer m0-divergence = 0.1m, host-authoritative sync intact.
- **FSM untouched:** `animal-state.ts` `stepMode`/`enterCharge`/`enterFlee`, damage numbers,
  trample logic — all unchanged. I only read `m.mode` to pick a visual pose.
- **Perf:** 87 fps in-game with the full herd active near camera, 112-120 fps otherwise.
  All sprites are pooled (no per-frame allocation). Far mammoths skip puffs/vapor/events.
