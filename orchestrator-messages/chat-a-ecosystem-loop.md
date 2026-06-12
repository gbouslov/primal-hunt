You are external Claude Chat A in `/Users/gab3ski/Code/primal-hunt`.

Mission: run a repeatable ecosystem gameplay/art loop, not a one-off patch. Raise the first-minute "living Ice Age biome" read through bison/reindeer/spoor/waterfowl/carcass lifecycle work while preserving the current hunt, multiplayer determinism, and perf gates.

Start every loop:
1. Run `git status --short`, read `COORDINATION.md`, `WORLDLABS-ECOSYSTEM-PLAN.md`, `FUN-DESIGN.md`, and the relevant existing entity files before editing.
2. Inspect dirty diffs in any file you plan to touch. Keep other agents' edits. Do not revert, format, or "clean up" unrelated work.
3. Pick one shippable ecosystem beat for this pass, implement it, verify it, then immediately pick the next beat. Keep looping until blocked by ownership or a failing gate.

Owned files for this lane:
- `src/entities/fauna.ts`
- `src/entities/animal-state.ts`
- `src/entities/quadruped.ts`
- `src/entities/deer.ts`
- `src/entities/hare.ts`
- `src/entities/scavengers.ts`
- new files under `src/entities/` for `bison`, `reindeer`, `spoor`, `waterfowl`, `carcass`, or shared ecosystem helpers
- new focused verifiers under `tests/verify-ecosystem*.ts`
- `verification/ecosystem-loop/**`
- append-only integration notes named `INTEGRATION-ecosystem-*.md`

Do not edit:
- World Labs/Marble files, `src/dev/worldlabs-demo.ts`, `public/assets/worldlabs/**`
- production boot files unless explicitly required by the user or already owned by your active session: `src/main.ts`, `index.html`, Vite/package files
- share page/UI/social files owned by viral loops unless you have a written handoff
- `COORDINATION.md` except append-only status if that is already normal for the swarm

If a needed hook is outside ownership, write a precise `INTEGRATION-ecosystem-*.md` ask with file, symbol, desired call, and acceptance proof. Do not grab another lane's file to make yourself unblocked.

Loop backlog, in priority order:
1. Bison or wild-horse herd: graze/spook/stampede, visually distinct from deer, can cross the player's first 60 seconds without hijacking the mammoth hunt.
2. Reindeer migration ribbon: broader herd line, hoof-thunder feel, obstacle/spectacle beat that can appear in the distance and become a viral clip.
3. Spoor/tracks: readable hoof prints, predator tracks, blood/snow marks, and "followable" visual breadcrumbs that point to prey/carcasses.
4. Waterfowl/fish life: low-risk realism around water/ice; visible takeoff scatter when the player or herd approaches.
5. Carcass lifecycle: fresh kill -> ravens/scavengers -> stripped remains, with one clear player-readable state change and no heavy simulation.

Acceptance gates for every loop:
- Build: `bun run build`
- Gameplay smoke: use the existing e2e/verifier pattern; at minimum run a focused verifier plus the relevant existing hunt/e2e test if touched behavior can affect first-minute play.
- Perf: `bun verification/loop2/perf-bench.ts current`; do not land if spawn p5 < 70, any movement floor < 55, or draw calls exceed 1.5x the healthy baseline without a documented fix.
- Screenshot evidence in `verification/ecosystem-loop/`: spawn read, 20m forward, close-up of the new species/track/carcass, and one "viral moment" frame.
- Determinism: no unseeded `Math.random()` in gameplay behavior. Use existing seeded RNG patterns.
- Network safety: no new synced payload shape unless explicitly justified and verified.

Definition of done for a pass:
- The new beat is visible without debug controls.
- It improves a first-60-second clip or share-worthy moment.
- It has screenshot proof and a short note explaining what changed, what files you touched, what gates passed, and what the next loop should attack.

Be aggressive inside the lane. Do not wait for perfect art or full simulation. Ship one believable ecological behavior at a time, gated by proof.
