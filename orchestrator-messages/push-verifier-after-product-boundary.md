# Quality/verifier loop directive — Primal Hunt only

Read this and execute without waiting. This is for Primal Hunt, not Kickback.

## Product boundary

- Primal Hunt canonical URL: `https://primal-hunt.vercel.app`
- Latest Primal Hunt detail deploy: `https://primal-hunt-akg7qvyzf-bslv.vercel.app`
- Stable bundle: `index-Ieoc_8oS.js`
- Kickback/Tankblast is a different game. Do not use `playkickback.vercel.app`
  or any `kickback*` alias for Primal Hunt work.

## Current live baseline

- Hunt animal kills now show a persistent `CLIP RECEIPT`.
- First kill clears stale objective cards and suppresses non-urgent guide chatter
  briefly, while later priority coaching still works.
- Last gates passed: `npx tsc --noEmit`, `bun tests/first-minute.ts` 6/6,
  `npx vite build`, `bun tests/e2e.ts` 28/28, `bun tests/social-preview.ts` 10/10.
- Live proof: real opening reindeer projectile kill, `dead=1`,
  `CLIP RECEIPT` present, `guideCard=false`, `guideTip=false`, zero console
  errors, screenshot
  `verification/viral-loop/clip-receipt-clean-live-20260612/live-clean-reindeer-clip-receipt-v2.png`.

## Your lane

You are the evidence and virality verifier. Do not make broad code edits. Your
job is to prove whether the current deployed site feels understandable, playable,
and share-worthy, then identify the single next blocker with screenshot evidence.

## Goal

Run a production first-minute audit on Primal Hunt only:

1. Desktop smoke on `https://primal-hunt.vercel.app`.
2. Mobile-width smoke on `https://primal-hunt.vercel.app`.
3. Verify root/daily/evolution social metadata still points to
   `primal-hunt.vercel.app`, not Kickback.
4. Verify `playkickback.vercel.app` shows Tankblast/Kickback, not Primal Hunt.
5. Verify the opening Hunt win is readable: action cue, kill, `CLIP RECEIPT`,
   no guide overlap.
6. Report the top one or two remaining viral/playability blockers with exact
   screenshots and browser-console evidence.

## Constraints

- Do not use `playkickback.vercel.app` for Primal Hunt gameplay.
- Do not touch shared files owned by active implementers unless the fix is tiny,
  obvious, and uncontested.
- If you find a regression, prefer a screenshot-backed bug report first.

## Verification artifacts

Write screenshots under:

`verification/viral-loop/product-boundary-20260612/`

Append a short `COORDINATION.md` entry with:

- URLs tested
- Bundle observed
- Browser errors
- Screenshots
- Next blocker recommendation
