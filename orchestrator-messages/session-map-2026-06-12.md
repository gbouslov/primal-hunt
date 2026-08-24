# Primal Hunt Claude Session Map — 2026-06-12 16:49 CDT

Use this to identify the current/recent Claude chats before sending work. Do not
resume a JSONL from another terminal unless the original terminal is stopped; two
Claude processes on one session can race.

## Relevant Primal Hunt Sessions

- `bc8a2623-4388-4b07-8842-8dadcae30c59`
  - Lane: Animal-AAA / ecosystem director loop.
  - Last seen: 2026-06-12 12:49 CDT.
  - Use for: animal fidelity, fauna/ecosystem beats, close-up animal realism,
    screenshot-backed species work.

- `60101773-0813-4cfc-be9b-63dd34baecd4`
  - Lane: Quality + virality verifier loop.
  - Last seen: 2026-06-12 10:46 CDT.
  - Use for: first-60-second playtest evidence, share-card criticism, viral
    blocker reports, screenshot and browser verification.

- `58ff2e8a-e933-4fb6-8ca0-516330ee45dd`
  - Lane: Early research / creative-director recovery / x-research context.
  - Last seen: 2026-06-12 15:15 CDT.
  - Use for: research synthesis and historical context only; stale for current
    code ownership.

- `0c3fda34-6524-4a07-9eee-bde726249c9c`
  - Lane: WorldLabs/Marble research and API exploration.
  - Last seen: 2026-06-12 15:26 CDT.
  - Use for: WorldLabs prompt/API context only; stale for production boot.

## Not Primal Hunt

- `3f5ca32d-17e6-48ef-9104-20b2779ab754`
  - Current lane: Kickback.
  - Do not send Primal Hunt work here.

## Live Process Check

- `claude-hub` tmux currently has only `orchestrator`; no `chat-A`/`chat-B`/verifier
  windows are attached.
- As of 16:49 CDT, no process cwd is `/Users/gab3ski/Code/primal-hunt`, and `lsof`
  shows none of the relevant Primal Hunt JSONLs open. Still prefer sending
  directive files into the original visible tabs if they are open; only resume by
  UUID after confirming the original tab is stopped.

## Current Production Baseline

- Canonical Primal Hunt URL: `https://primal-hunt.vercel.app`
- Stable legacy Primal Hunt URL: `https://primal-hunt-bslv.vercel.app`
- Latest Primal Hunt production detail: `https://primal-hunt-akg7qvyzf-bslv.vercel.app`
- Product separation rule: do not use `playkickback.vercel.app` or any
  `kickback*` alias for Primal Hunt. Kickback/Tankblast is a separate game.
  Those aliases now point to the Kickback deployment
  `https://kickback-a84xalogx-bslv.vercel.app`.
- Stable bundle: `index-Ieoc_8oS.js`
- Latest verified deployed slice: first-minute reindeer crossing cue now produces
  a real accessible win (`bun tests/first-minute.ts` 6/6, reindeer `dead 0->1`);
  spear-family throws flattened; e2e passed 27/27.
- Superseded 16:55 note: share/social metadata was briefly canonicalized to
  `playkickback.vercel.app`; that was wrong because Kickback is a separate game.
  The current corrected canonical host is `primal-hunt.vercel.app`.
- Latest verified deployed slice: mobile lobby actions are visible on first phone
  viewport, and solo companions no longer block the opening herd-vista center
  sightline. Gates passed: `npx tsc --noEmit`, `npx vite build`,
  `bun tests/grade-shots.ts tribe-spawn-slot`, and `bun tests/e2e.ts` 27/27.
  Live production probe confirmed `index-ChH2Tprb.js`, 120 fps, zero console
  errors, and companion center blockers `0`.
- Latest verified deployed slice: fourth selectable world `BONEFIELD` now ships
  in Hunt/Daily/party world selection with its own terrain seed, fauna layout,
  and share labels. Gates passed: `bun tests/world-variants.ts`,
  `bun tests/social-preview.ts` 10/10, `npx tsc --noEmit`, `npx vite build`,
  `bun tests/daily.ts` 10/10, and `bun tests/e2e.ts` 27/27. Live production
  probe confirmed `index-8H34PWmT.js`, `world=bonefield-v001`, full wildlife
  roster, 118 fps, and zero browser errors.
- Latest verified deployed slice: lake waterfowl now add non-protocol wildlife
  around frozen basins. Gates passed: `npx tsc --noEmit`,
  `bun tests/world-variants.ts`, `npx vite build`, and `bun tests/e2e.ts` 28/28
  with `waterfowl-flush`. Live production probe confirmed `index-df1MLkvC.js`,
  waterfowl `count=14`, herd/player basin flush `1->2`, 120 fps, and zero
  browser errors.
- Latest verified deployed slice: waterfowl readability cue now makes the lake
  flush player-readable. Gates passed: `npx tsc --noEmit`, `npx vite build`, and
  `bun tests/e2e.ts` 28/28 with `waterfowl-flush` asserting the HUD cue. Live
  production probe confirmed `index-DBe_SUn1.js`, waterfowl `count=14`,
  player flush `flushedBasins=1->2`, `visible=14`, `WINGBURST ON THE ICE`
  present, 88 fps, and zero browser errors. Additional clean Kickback aliases
  were claimed and verified on this same bundle; keep player-facing links off
  the generated `-bslv` deployment URL.
- Latest verified deployed slice: in-run saga ribbons now make big moments readable
  while the player is still moving. `HUD.sagaMoment()` is wired to mammoth kills,
  ice drives, fauna kills, stampedes, actionable reindeer crossings, wolf routs,
  and lake waterfowl wingbursts. Gates passed: `npx tsc --noEmit`,
  `npx vite build`, and `bun tests/e2e.ts` 28/28 with saga assertions in
  `waterfowl-flush` and `reindeer-migration`. Live production probe confirmed
  `index-Dke_dt56.js`, `WINGBURST` saga ribbon present, waterfowl `count=14`,
  flush `flushedBasins=2`, 120 fps, and zero browser errors.
- Latest verified deployed slice: Evolution now has persistent `CLIP MOMENT`
  panels for first blood, rung progress, evolve, demote, revenge, and rival
  final-form moments. Gates passed: `npx tsc --noEmit`, `npx vite build`, and
  `bun tests/e2e.ts` 28/28 with clip assertions in `evolution-first-blood`,
  `evolution-kill-progress`, and `evolution-revenge`. Live production probe
  confirmed `index-wS74oQ4A.js`, forced `EVOLVED -> HOMO ERECTUS`, clip text
  `HOMO ERECTUS unlocked`, standing rung `2`, 98 fps, and zero browser errors.
- Latest verified deployed slice: Evolution share/API copy now matches the
  in-run `CLIP MOMENT` language. Gates passed: `bun tests/social-preview.ts`
  10/10, `npx tsc --noEmit`, and `npx vite build`; bundle unchanged at
  `index-wS74oQ4A.js`.
- Latest verified deployed correction: Primal Hunt metadata/share URLs are back
  on `https://primal-hunt.vercel.app`, and the mistaken `kickback*` aliases were
  moved back to the Kickback/Tankblast deployment. Gates passed:
  `bun tests/social-preview.ts` 10/10, `npx tsc --noEmit`, and `npx vite build`.
  Live smoke confirmed Primal Hunt root/daily/dynamic Evolution heads emit
  `https://primal-hunt.vercel.app/...`, while `playkickback.vercel.app`,
  `kickbackhunt.vercel.app`, and `kickback3d.vercel.app` show Tankblast metadata.
- Latest verified deployed slice: Hunt animal kills now leave a longer-lived
  `CLIP RECEIPT` panel, so first-minute wins remain readable after the short
  toast fades. The follow-up clean-receipt deploy also clears stale objective
  cards and suppresses non-urgent guide tips after a first kill, while preserving
  later priority miss coaching. Gates passed: `npx tsc --noEmit`,
  `bun tests/first-minute.ts` 6/6, `npx vite build`, `bun tests/e2e.ts` 28/28,
  and `bun tests/social-preview.ts` 10/10. Live production smoke on
  `https://primal-hunt.vercel.app` confirmed bundle `index-Ieoc_8oS.js`, a real
  opening reindeer projectile kill (`dead=1`), `CLIP RECEIPT` text present,
  `guideCard=false`, `guideTip=false`, zero browser errors, and screenshot
  `verification/viral-loop/clip-receipt-clean-live-20260612/live-clean-reindeer-clip-receipt-v2.png`.

## Current Coordination Rule

Use written directive files under `orchestrator-messages/`. If the original
Claude tab is alive, paste: `Read <directive-path> and execute. Don't idle.`
Do not spawn another process on the same JSONL unless the original is stopped.

## 2026-06-12 19:14 CDT refresh

- User correction restated: Kickback is a wholly separate game. Keep Primal Hunt
  and Kickback/Tankblast coordination separate.
- Live HTTP/content check:
  - `https://primal-hunt.vercel.app/` returns HTTP 200 for Primal Hunt.
  - `https://playkickback.vercel.app/` returns HTTP 200 with Tankblast/Kickback
    page text, not Primal Hunt.
- Active process map:
  - `claude-hub` still has only the `orchestrator` tmux pane.
  - Live Claude cwd check found no active `claude` process in
    `/Users/gab3ski/Code/primal-hunt`.
  - Current active `claude` processes are in Chessvia, EraGuessr, `/Users/gab3ski/Code`,
    and `/Users/gab3ski/Code/kickback`; the Kickback cwd process must not receive
    Primal Hunt directives.
- Fresh directives:
  - Animal lane: `orchestrator-messages/push-animal-after-product-boundary.md`
  - Verifier lane: `orchestrator-messages/push-verifier-after-product-boundary.md`

Paste one of these into the appropriate original Primal Hunt Claude tab if it is
visible:

`Read /Users/gab3ski/Code/primal-hunt/orchestrator-messages/push-animal-after-product-boundary.md and execute. Don't idle.`

`Read /Users/gab3ski/Code/primal-hunt/orchestrator-messages/push-verifier-after-product-boundary.md and execute. Don't idle.`
