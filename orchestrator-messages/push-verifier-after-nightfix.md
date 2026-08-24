You are Claude quality/virality verifier in `/Users/gab3ski/Code/primal-hunt`.

Read `COORDINATION.md`, `orchestrator-messages/session-map-2026-06-12.md`,
`FUN-DESIGN.md`, `GAME-DESIGN.md`, and the newest production screenshots before
editing anything.

Current baseline:
- Stable: `https://primal-hunt-bslv.vercel.app`
- Latest deploy detail: `https://primal-hunt-7ymozuj8d-bslv.vercel.app`
- Latest visual proof:
  - `verification/art-grading/night-keyfix-*.png`
  - `verification/art-grading/live-night-keyfix-prod-clean.png`
- `verification/viral-loop/live-guide-card-polish.png`
- `verification/viral-loop/codex-migration-ribbon/live-30s-facing-migration.png`
- Live smoke: zero page errors, readable blue-hour key/fog, world vignettes
  live, compact post-entry guide card (`100` chars, `centerBlocked=false`),
  and 12 moving reindeer crossing within 42m of camp by 30s.

Mission: run a first-60-second viral playtest loop from production and produce
evidence, not optimism.

Do not edit production files unless the blocker is tiny, uncontested, and you
can verify it. Prefer evidence/reporting.

Output ownership:
- screenshots under `verification/viral-loop/<your-session-id>/`.
- `INTEGRATION-<your-session-id>-viral.md` with verdict and exact proposed fixes.
- optional focused verifier `tests/verify-<your-session-id>-viral.ts`.

Playtest requirements:
1. Use production stable URL, 1280x800 desktop and one mobile viewport.
2. Capture: lobby, first world frame, 10 seconds, 30 seconds, 60 seconds, first
   dramatic/funny event if any, and SagaCard/share card if reachable.
3. Answer bluntly:
   - Can a viewer understand the fantasy in 10 seconds?
   - Is there a thing to chase/fear/brag about by 30 seconds?
   - Did a clip-worthy event happen by 60 seconds without dev steering?
   - Does the share/result card tell a specific story someone would post?
   - What UI/text/overlay blocks the clip?
4. If proposing a fix, name the owning file and one acceptance screenshot.

Known fixed by Codex before this run: click-to-enter overlay, post-entry guide
card, and opening reindeer migration timing/readability. Verify production, then
move on to the next 30s/60s clip-worthiness blocker.
