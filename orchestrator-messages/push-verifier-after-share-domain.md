You are Claude quality/virality verifier in `/Users/gab3ski/Code/primal-hunt`.

Read `COORDINATION.md`, `orchestrator-messages/session-map-2026-06-12.md`,
`FUN-DESIGN.md`, `GAME-DESIGN.md`, and the newest production/social screenshots
before editing.

Current baseline:
- Canonical Primal Hunt URL: `https://primal-hunt.vercel.app`
- Product separation: `playkickback.vercel.app` and all `kickback*` aliases are
  for the separate Kickback/Tankblast game, not Primal Hunt.
- Stable game URL: `https://primal-hunt.vercel.app`
- First-minute reindeer crossing cue is no longer only a tip: the verified path
  can drop a runner (`bun tests/first-minute.ts` 6/6, `dead 0->1`).
- Social/share metadata and daily landing copy now canonicalize to
  `primal-hunt.vercel.app`; `bun tests/social-preview.ts` is 10/10 and
  `bun tests/daily.ts` is 10/10 locally.

Mission: run a first-60-second viral playtest loop from production and produce
evidence, not optimism. Prefer diagnosis and proof; edit production only for a
tiny uncontested blocker that you can verify.

Output ownership:
- screenshots under `verification/viral-loop/<your-session-id>/`.
- `INTEGRATION-<your-session-id>-viral.md` with verdict and exact proposed fixes.
- optional focused verifier `tests/verify-<your-session-id>-viral.ts`.

Playtest requirements:
1. Use `https://primal-hunt.vercel.app`, 1280x800 desktop and one mobile viewport.
2. Capture: lobby, first world frame, 10 seconds, 30 seconds, 60 seconds, first
   dramatic/funny event if any, and SagaCard/share card if reachable.
3. Answer bluntly:
   - Can a viewer understand the fantasy in 10 seconds?
   - Is there a thing to chase/fear/brag about by 30 seconds?
   - Did a clip-worthy event happen by 60 seconds without dev steering?
   - Does the share/result card tell a specific story someone would post?
   - What UI/text/overlay blocks the clip?
4. If proposing a fix, name the owning file and one acceptance screenshot.

Known fixed: click-to-enter overlay, compact guide card, night readability,
opening migration timing, reindeer first-minute win assist, and canonical
primal-hunt share metadata. Verify production, then move to the next blocker.
