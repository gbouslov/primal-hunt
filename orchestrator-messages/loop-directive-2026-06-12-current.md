# Loop Directive — 2026-06-12 Current State

Use this as the next prompt for any Claude chat that is idle or asking what to do.

## Current Verified State

- `5979b09` committed: avatar wave-6 real eyes, SSS-unified skull forms, local
  third-person contact-shadow grounding.
- `b07bd13` committed and DEPLOYED: blue-hour aurora opening.
- `28a4162` committed: coordination log for the blue-hour deploy.
- Production URL: https://primal-hunt-bslv.vercel.app.
- `bun run build` PASS on the integrated tree.
- `bun tests/e2e.ts` PASS 24/24 on the integrated tree and clean ship worktree.
- `bun tests/feast.ts` PASS 24/24 after the harness clears the lobby before mounting `SagaCard`.
- `bun tests/first-minute.ts` PASS 4/4 after the harness uses the current lobby start flow.
- `bun tests/fauna-aaa-verify.ts` PASS and writes screenshots to `verification/fauna-aaa/`.
- `bun tests/shot-grounding.ts` PASS at 122.8 fps with screenshots in
  `verification/realism/wave6-grounding/`.
- `bun tests/grade-shots.ts blue-hour` PASS at 120 fps with screenshots in
  `verification/art-grading/blue-hour-*.png`.
- `bun tests/ship.ts --deploy` PASS, perf spawn p5 101, live 200.
- Live prod probe PASS: blueHour=true, sunY=-0.061, exposure=0.86, mammoths=7,
  bison=5, hares=5, wolves=4, no page/console errors.

Do not spend another loop re-solving these unless you touch the relevant files.

## Chat A Prompt — Animal Fidelity + First-Minute Fun Loop

Read `COORDINATION.md`, `FUN-DESIGN.md`, `GAME-DESIGN.md`, and the current dirty diffs first.

Your mission is a continuing animal/fun loop, not one small patch. Keep going until blocked:

1. Improve visible fidelity of existing animals one species at a time: mammoth, bison, deer, wolf, hare.
2. Each pass must produce one screenshot-backed gain: silhouette, gait, death/fall, flinch, face/eyes, fur/markings, scale, or close-up readability.
3. Preserve the current verified gates:
   - `npm run build`
   - `bun tests/e2e.ts`
   - `bun tests/feast.ts`
   - `bun tests/first-minute.ts`
   - `bun tests/fauna-aaa-verify.ts` if animal files changed
4. Do not touch Chat B world files unless you append a precise integration ask.
5. If you need a new verifier, place it under `tests/verify-animal-*.ts` and screenshots under `verification/animal-loop/<species>/`.

Current next high-impact beats:

- Deer/wolf/hare/bison close-up faces still need more "real animal" read: eyes, ears, muzzle, pelage patches, shoulder/hip volume.
- Mammoth death is staged and verified; next mammoth pass should be face/tusk/fur readability or first-person scale intimidation.
- First-minute is now green; do not break the priority miss tip: `SHORT — ARC HIGHER OR CREEP CLOSER` must interrupt generic controls.
- Medium-risk but high-leverage future lane: promote hare and bison from deer-side
  variants to first-class protocol/scoring animals before adding horse/reindeer/lion/bear.
  Do not start this without owning `src/net/protocol.ts`, `src/entities/fauna.ts`,
  `src/game/session.ts`, `src/game/wiring.ts`, share URLs, and tests together.

## Chat B Prompt — World Fidelity Loop

Read `COORDINATION.md`, `verification/loop2/PERF-REPORT.md`, and current dirty diffs first.

Your mission is a continuing world-fidelity loop, not one marginal visual tweak:

1. Run an art-director screenshot pass at spawn, 20m forward, vista, water/ice, forest edge, and ground close-up.
2. Pick the worst screenshot and make one visible upgrade in your owned world files.
3. Keep all production gates green:
   - `npm run build`
   - `bun tests/e2e.ts` if boot/world behavior changed
   - `bun verification/loop2/perf-bench.ts current` when visual geometry/shader count changes
4. Respect bench-lock. Do not run multiple Chrome suites in parallel with perf.
5. Append results to `COORDINATION.md` and evidence to `verification/loop2/fidelity/<lane>/`.

Current next high-impact beats:

- First 10 seconds now have blue-hour aurora. Next pass should make the first 30 seconds
  produce one player-caused clip moment, not just a pretty frame.
- The terrain/trees/debris pass is visually stronger but dirty; keep it build-clean and perf-gated.
- If adding assets, include license/attribution and do not block first interaction with GLB parse/upload hitches.
- The WorldLabs direction is still not runtime gameplay. Use generated panoramas/world
  references for art direction and share/background assets only unless there is a
  concrete playable-world import path with collision, nav, and perf proof.

## Idle Verifier / Viral Playtest Prompt

Do not edit production files until you have evidence. Run a playtest loop and write a short report:

1. Launch the current build.
2. Capture five frames: lobby, first world frame, 20 seconds, first dramatic/funny event, SagaCard/share card.
3. Answer:
   - Can a viewer understand the fantasy in 10 seconds?
   - Is there a thing to chase/fear/brag about by 30 seconds?
   - Does a clip-worthy event happen by 60 seconds?
   - Does the share card tell a specific story?
4. Put screenshots under `verification/viral-loop/<your-id>/`.
5. Write `INTEGRATION-<your-id>-viral.md` with the top three blockers and exact owning files.

Known closed issues: feast/share card actions, first-minute range/miss/butcher/banter, evolution first-kill progress, one-click party links.

## New Idle Prompt — Ecosystem/Animal Expansion Architect

Read `COORDINATION.md`, `WORLDLABS-ECOSYSTEM-PLAN.md`, `src/net/protocol.ts`,
`src/entities/fauna.ts`, `src/game/session.ts`, `src/game/wiring.ts`, and `tests/e2e.ts`.
Do not edit first. Produce `INTEGRATION-animal-protocol-expansion.md` with an exact,
testable plan for making bison and hare first-class animals and then adding ONE new
playable ecosystem animal.

Required output:

1. Pick the first new animal from wild horse, reindeer/caribou, cave lion, cave bear.
2. Explain why that animal creates the most clip-worthy 60-second gameplay.
3. List every file that must change and which existing test would fail.
4. Define the smallest shippable implementation that keeps MP/daily/share stable.
5. Define new/updated tests and screenshot evidence.

Do not implement until the plan is reviewed or unless you can keep the patch under one
clear ownership boundary with green `bun run build` + `bun tests/e2e.ts`.
