# FAUNA AAA — life & death evidence

Harness: `/fauna.html` (4-up: deer · wolf · hare · bison) on :5406.
Capture: `bun tests/fauna-aaa-verify.ts` → static build + preview (no HMR reset).

## Gaits (alive)
- `gait-walk.png` (speed01 0.14) · `gait-trot-lope.png` (0.35) · `gait-gallop-{0,1,2}.png` (0.90)
- `idle.png` — idle/graze/scan poses
- Deer: walk→trot→GALLOP with a visible suspension rise (body lifts on the drive beat),
  neck stretches flat + antler counter-sway, ears pin back at speed.
- Wolf: walk→LOPE with spine flex (back arches on the gather, extends on the reach; torso.z
  stretch). Low predatory head on creep.
- Hare: BOUND — hind pair fires together, arc hop (nose-up launch → nose-down land), ears
  flatten at speed, periodic sit-up scan at rest.
- Bison: heavy graze-walk → bolt (unchanged base gait; added flinch + death).
- No skating: gait phase advances with `speed01 * move` and world translation uses the same
  `speed01 * maxMs * dt` term (mammoth-gait foot-plant approach) — feet plant, never slide.

## Hit reaction
- `flinch-impact.png` / `flinch-settle.png` — non-lethal hit: head/neck jerks away from the
  impact (snap → damped settle over ~0.34s). Drives off the local `flinchT` timer.

## Deaths (falling)
- `death-0-buckle.png` → `death-1-drop.png` → `death-2-kick.png` → `death-3-still.png`
  Legs BUCKLE at the hips, body DROPS + rolls onto its flank (~77°), 2 diminishing leg-kick
  throes, then still. Killed at speed → forward pitch + ~1m momentum slide along heading.
- `death-static-*.png` — killed standing (no momentum) for comparison.
- Hare keeps the comedic instant POOF flop + a tiny settle-bounce.
- deadT confirmed accumulating to ~3.0s through the sequence (no reset = state persists).

## Perf / regression
- solo-world 120 fps, multiplayer 71–75 fps (≫ 55 budget). Pose-math only, zero new geo/mat.
- `bun tests/e2e.ts` → 24/24 PASS: animals (deer-kind 26 / bison 5 / hares 5 / wolves 4),
  snow-hares (5/≥5), multiplayer m0-divergence 0.0m (WIRE INTACT — flinch/death are local-only).
