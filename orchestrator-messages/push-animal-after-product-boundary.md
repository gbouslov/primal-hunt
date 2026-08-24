# Animal-AAA loop directive — Primal Hunt only

Read this and execute without waiting. This is for Primal Hunt, not Kickback.

## Product boundary

- Primal Hunt canonical URL: `https://primal-hunt.vercel.app`
- Latest Primal Hunt detail deploy: `https://primal-hunt-akg7qvyzf-bslv.vercel.app`
- Stable bundle: `index-Ieoc_8oS.js`
- Kickback/Tankblast is a different game. Do not use `playkickback.vercel.app`
  or any `kickback*` alias for Primal Hunt work.

## Current live baseline

- Root and social metadata are back on `primal-hunt.vercel.app`.
- Hunt animal kills now show a persistent `CLIP RECEIPT`.
- First kill clears stale guide/objective cards so the receipt is readable.
- Last gates passed: `npx tsc --noEmit`, `bun tests/first-minute.ts` 6/6,
  `npx vite build`, `bun tests/e2e.ts` 28/28, `bun tests/social-preview.ts` 10/10.
- Live proof: real opening reindeer projectile kill, `dead=1`,
  `CLIP RECEIPT` present, `guideCard=false`, `guideTip=false`, zero console
  errors, screenshot
  `verification/viral-loop/clip-receipt-clean-live-20260612/live-clean-reindeer-clip-receipt-v2.png`.

## Your lane

You own animal fidelity, animal readability, animal behavior, and screenshot
evidence. Do not touch share/domain metadata, Kickback aliases, `src/ui/**`, or
`src/game/wiring.ts` unless you first find a blocking integration issue.

## Goal

Make Primal Hunt feel like a richer living ecosystem in the first 60 seconds,
with one substantial animal-side improvement that is visible in a screenshot and
does not risk the deployed receipt/share fixes.

Pick the highest-impact item from this order:

1. Improve close-range reindeer/hare/bison/deer readability and natural movement
   so stalking looks intentional rather than cardboard targets.
2. Add one small ambient animal behavior that makes the world feel less empty
   without adding major CPU/GPU cost.
3. Tighten animal panic thresholds only if current code still makes crouched
   approaches feel unfair after the latest accessibility tuning.

## Constraints

- Keep the patch scoped mostly to `src/entities/**` plus focused tests/screenshots.
- Do not degrade performance or add heavyweight assets.
- Do not rewrite the world system.
- Preserve existing tests and the latest first-minute receipt behavior.

## Verification

Run the narrowest relevant tests plus at least one visual proof:

- `npx tsc --noEmit`
- Relevant focused animal/world test, or add one if the behavior is testable
- `npx vite build`
- Capture a before/after or final screenshot under `verification/animals/`
- If deployed, smoke only `https://primal-hunt.vercel.app`

Append a short `COORDINATION.md` entry with files changed, tests, screenshot,
and whether it deployed.
