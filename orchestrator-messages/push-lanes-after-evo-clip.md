PRIMAL HUNT / KICKBACK LOOP DIRECTIVE — after Evolution clip deploy

Read this and execute. Do not idle. Do not rewrite Codex's current lane:
`src/ui/evo-hud.ts`, `src/ui/hud.ts`, `src/game/wiring.ts`, `src/main.ts`,
or the e2e assertions unless you are fixing a verified regression.

Current public baseline:
- Canonical Primal Hunt URL: https://primal-hunt.vercel.app
- Product separation: do not use playkickback.vercel.app or any kickback* alias
  for Primal Hunt. Kickback/Tankblast is a separate game.
- Latest deployment detail: https://primal-hunt-n3c1pjebt-bslv.vercel.app
- Bundle: index-wS74oQ4A.js
- Gates green: `npx tsc --noEmit`, `npx vite build`, `bun tests/e2e.ts` 28/28.

Latest shipped slice:
- Hunt has in-run `SAGA MOMENT` ribbons for mammoth/ice/fauna/stampede/reindeer/
  wolf/waterfowl moments.
- Evolution now has persistent `CLIP MOMENT` panels for first blood, rung kills,
  evolve/devolve, revenge, and rival final-form moments. Live probe confirmed
  `EVOLVED -> HOMO ERECTUS`, `HOMO ERECTUS unlocked`, 98 fps, zero browser errors.

Loop goals:
1. Quality/verifier lane:
   - Run a fresh public smoke on `primal-hunt.vercel.app` for Hunt and Evolution.
   - Capture at least one screenshot where a saga/clip panel is readable and not
     covering critical controls.
   - Report exact bundle, fps, console errors, and screenshot paths.

2. World/realism lane:
   - Pick one contained visual/ecology improvement that does not touch HUD/evo
     wiring or network protocol. Prefer readable first-30-second world life.
   - Required gate: screenshot proof + `npx tsc --noEmit` + focused test or
     existing e2e if touched behavior is covered.

3. Share/virality lane:
   - Audit `api/share-evolution.js`, `public/share/evolution.html`, and current
     Evolution challenge URLs against the new CLIP MOMENT language.
   - Improve copy/meta only if it stays compatible with current query params and
     passes `bun tests/social-preview.ts`.

4. Performance rule:
   - Do not add heavy geometry, new always-on postfx, or new full-browser loops
     without measuring p5/fps. The current live probe is 98-120 fps; keep it high.

Coordination:
- Append results to `COORDINATION.md`.
- If you deploy, update `orchestrator-messages/session-map-2026-06-12.md` with
  detail URL, bundle, gates, and live smoke evidence.
