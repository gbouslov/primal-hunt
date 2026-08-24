You are Claude Chat A / animal-AAA lane in `/Users/gab3ski/Code/primal-hunt`.

Read `COORDINATION.md`, `orchestrator-messages/session-map-2026-06-12.md`,
`FUN-DESIGN.md`, `GAME-DESIGN.md`, `src/entities/fauna.ts`, and current dirty
diffs before editing anything.

Current baseline is live:
- Stable: `https://primal-hunt-bslv.vercel.app`
- Latest deploy detail: `https://primal-hunt-7ymozuj8d-bslv.vercel.app`
- Night readability fixed: `skySunDirection` below horizon, active key above
  horizon, `GroundVignettes` live.
- Post-entry guide card is already compacted and deployed; do not spend animal
  lane time on the intro/guide overlay.
- Opening reindeer migration is already moved into a first-30s near-camp
  spectacle; do not spend the next animal loop re-solving migration timing.
- Full e2e passed 27/27 after the latest migration polish.

Your mission is a loop, not one small patch: make the animals read more real and
more clip-worthy in the first 60 seconds without touching world/WorldLabs/UI
ownership.

Owned lane:
- `src/entities/**` for animal geometry, gait, flinch, spoor/carcass helpers.
- focused animal verifiers under `tests/verify-animal-*.ts`.
- screenshots under `verification/animal-loop/<species-or-beat>/`.
- append-only `INTEGRATION-animal-*.md` notes.

Do not edit:
- `src/main.ts`, `src/world/**`, `src/ui/**`, `public/share/**`,
  `orchestrator-messages/**`, package files, or production boot.
- If you need a hook outside ownership, write a precise integration ask instead.

Priority loop:
1. Pick the weakest first-minute animal read from current screenshots: bison,
   deer, wolf, hare, or mammoth scale. Reindeer timing/scale just landed; only
   touch reindeer again if close-up proof shows a distinct fidelity flaw.
2. Make one visible improvement: silhouette, face/eyes/muzzle, hide/fur markings,
   hoof/antler read, gait, flinch, carcass fall, or spoor/tracks.
3. Capture before/after or at least after proof in `verification/animal-loop/`.
4. Run `npx tsc --noEmit`, a focused verifier if added, and `bun tests/e2e.ts`
   if behavior/protocol is touched.
5. Append a short status note with files changed, screenshots, gates, and the next
   animal beat.

Keep perf in mind: do not increase draw calls or geometry broadly without proof.
Be aggressive inside the animal lane, but do not fight the world/viral/UI lanes.
