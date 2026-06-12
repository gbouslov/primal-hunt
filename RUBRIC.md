# Primal Hunt — Acceptance Rubric

Objective, measurable criteria. A phase is DONE only when its checks pass with evidence
(screenshot path or command output pasted into PROGRESS.md). Verifier agents grade
against this file with no knowledge of implementation reasoning.

## Performance (checked every phase)
- [ ] ≥55 fps average over 10s at 1280x800 on this MacBook (measure via in-game stats overlay)
- [ ] `bun run build` succeeds, zero TS errors
- [ ] Bundle ≤ 1.5 MB gzipped (vite report)
- [ ] No console errors during 60s of play

## P0 Foundation
- [ ] Pointer-lock FP movement: WASD + sprint + jump, stays on terrain (no fall-through in 2min walk)
- [ ] Terrain ≥ 1km², visible relief, no visible tiling artifacts at eye level
- [ ] Sun + sky + fog: horizon haze visible; shadows cast by vegetation
- [ ] ≥ 2,000 instanced vegetation objects with no fps drop below target

## P1 World realism
- [ ] 3+ ground materials blended by height/slope (snow, grass, rock) — no hard seams
- [ ] Animated grass/wind visible in screenshot sequence (2 frames differ)
- [ ] Day-night cycle completes in 12 min; night is playable (moon + ambient)
- [ ] Snowfall particle system active above snowline or during weather event

## P2 Animals
- [ ] ≥6 mammoths simultaneously, herd cohesion (avg pairwise distance < 80m while grazing)
- [ ] Mammoth has: fur rendering, tusks, trunk motion, walk gait with leg articulation
- [ ] Flee behavior: herd runs from player within 25m; charge behavior when provoked
- [ ] Deer present and flee at 40m; fps target still met with all animals active

## P3 Hunting
- [ ] Spear: throw arc w/ gravity, sticks into ground and animals, retrievable
- [ ] Mammoth takes ≥5 well-placed spears to kill; head/heart zones deal 2x
- [ ] Charging mammoth damages player; player death + respawn at camp works
- [ ] Kill → carcass → "butcher" interaction yields meat (inventory counter)

## P4 Avatars
- [ ] Two visually distinct species (silhouette test at 30m: tell sapiens from neanderthal)
- [ ] FP arms + spear visible and animated on throw
- [ ] Third-person body animates walk/run/throw (verified via second client)

## P5 Multiplayer
- [ ] Two browser tabs join same room code and see each other move < 250ms perceived lag
- [ ] Animal positions consistent across clients (divergence < 2m visual check)
- [ ] Spear hits register for non-host client; meat counts sync
- [ ] Disconnect of guest doesn't crash host; rejoining works

## P6 Game loop
- [ ] Co-op round: hunger meter drains, feeding via meat, win/lose screens trigger
- [ ] Versus mode: per-tribe score, round timer, end screen with winner
- [ ] HUD: health, stamina, spears, meat, hunger, compass — readable at 1280x800

## P7 Polish
- [ ] ≥6 distinct sounds (wind loop, footsteps x2 surfaces, throw, hit, mammoth trumpet)
- [ ] Title screen → lobby → game flow with no dead ends
- [ ] Post-processing on without dropping below fps target

## P8 Ship
- [ ] Production URL live on Vercel (BSLV), loads < 5s cold
- [ ] Full co-op round playable on production URL (2 tabs)
- [ ] Screenshots committed to verification/

## Stop conditions (per loop research — always bounded)
- Any single optimization sub-loop: max 8 experiments, then record best + move on.
- Any verifier disagreement: 1 re-check round max, then human-flag in PROGRESS.md.
