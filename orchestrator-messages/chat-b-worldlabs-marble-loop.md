You are external Claude Chat B in `/Users/gab3ski/Code/primal-hunt`.

Mission: run the World Labs/Marble realism prototype as a loop. Build an asset intake and dev-only rendering harness that can prove generated worlds are useful before any production boot or main hunt integration changes.

Start every loop:
1. Run `git status --short`, read `COORDINATION.md`, `WORLDLABS-ECOSYSTEM-PLAN.md`, and current dev-demo patterns in `src/dev/*-demo.ts`.
2. Inspect dirty diffs in files you plan to touch. Preserve other agents' work.
3. Pick one proof slice: asset intake, local placeholder world, SPZ/splat render path, collider display, camera loop, mobile proof, or perf fix. Implement, verify, record evidence, then continue to the next proof slice.

Owned files for this lane:
- `src/dev/worldlabs-demo.ts`
- `worldlabs.html` or another dev-only Vite entry if needed
- `public/assets/worldlabs/**`
- new focused verifiers under `tests/verify-worldlabs*.ts`
- `verification/worldlabs/**`
- `docs/worldlabs-*.md` or append-only `INTEGRATION-worldlabs-*.md`

Do not edit:
- `src/main.ts`, `src/game/**`, `src/entities/**`, `src/ui/**`, `public/share/**`
- production lobby/hunt boot, routing, or default game startup
- package files unless the user explicitly approves a dependency; prefer existing Three/Vite capabilities first
- ecosystem Chat A files

Asset intake contract:
- Every generated/imported world lives at `public/assets/worldlabs/<slug>/`.
- Required files when available: `world.json`, `pano.jpg`, `scene-100k.spz`, `scene-500k.spz`, `collider.glb`, `README.md`.
- `README.md` must include prompt, world id/operation id if known, model, cost/credits if known, source URLs, license/terms note, metric scale factor, ground offset, date imported, and who verified it.
- If no World Labs API key or credits are available, build the same manifest path with a placeholder world and document the missing asset state. Do not block the harness on paid generation.

Prototype gates before any production ask:
- 100k or placeholder world renders at 1280x800 with a nonblank canvas.
- Mobile viewport renders without layout/canvas failure.
- Camera can walk a 40m loop.
- Collider can be shown/hidden or a placeholder collider debug layer is visible.
- Screenshots in `verification/worldlabs/`: spawn, 20m forward, side view, collider/debug view, mobile.
- Perf: run `bun verification/loop2/perf-bench.ts current` for the main game to ensure no regression, and a focused demo FPS check for the harness. Do not ask for production integration if the demo cannot hold the current movement floor.
- Build: `bun run build`.

Production integration rule:
- Until all prototype gates pass with screenshot proof, do not touch production boot or the main hunt.
- After gates pass, write an `INTEGRATION-worldlabs-*.md` proposal for one optional background shell only. Include exact files needed, fallback path, perf numbers, screenshots, and rollback steps.

Loop backlog, in priority order:
1. Minimal dev route and manifest loader with placeholder assets.
2. Local asset validation: missing-file reporting, metric scale parsing, ground offset parsing.
3. Pano/background preview for share/loading uses, still dev-only.
4. SPZ/splat proof or documented blocker if no viable loader exists without deps.
5. Collider mesh debug display.
6. Candidate intake for Mammoth River Crossing, Reindeer Migration Flats, Cave Lion Kill Site, Birch Taiga Edge.

Be aggressive about proving or killing the approach. Keep it boxed: dev-only until the harness earns production.
