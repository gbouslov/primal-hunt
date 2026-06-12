# TESTING — e2e suite

## Run

```bash
bun tests/e2e.ts        # exit 0 = all pass (SKIPPED is ok); output mirrors to tests/last-run.txt
```

Self-contained: builds a snapshot (`vite build --outDir dist-e2e`, no tsc), serves it
with `vite preview` on **:5377** (e2e-owned port — :5199 belongs to other agents), and
drives headless system Chrome (`/Applications/Google Chrome.app/...`) via puppeteer-core
at 1280×800. No package.json scripts, no src/ changes.

## Why preview, not `vite dev`

Concurrent agents editing `src/**` fire HMR full page reloads mid-test (observed:
`page reload src/entities/deer.ts` wiping the lobby click → flaky everything). The
build snapshot never reloads and matches production perf. Side effect: the suite tests
**repo state at suite start** — rerun to pick up later edits. tsc is skipped so a
neighbor's transient type error can't block e2e; a mid-save broken build retries once.

## Coverage (RUBRIC boxes automated)

| test | rubric | asserts |
|---|---|---|
| boot | P0 | page loads, HUNT ALONE / CREATE PARTY / JOIN PARTY present, 0 console errors |
| solo-world | P0 perf | `__ph` ≤8s after HUNT ALONE, fps ≥40 after 5s settle, 0 console errors |
| animals | P2 | ≥6 alive mammoths, ≥8 deer, ≥4 wolves (`herd/fauna.state()` wire tuples, hp index 6), herd centroid ≤400m from camp {0,8} |
| movement | P0 | W held 2s moves ≥5m; Space raises eye-y >0.25m transiently (keyboard works without pointer lock — Input listens on window) |
| throw | P3 | pointer lock via trusted click on `#intro`, then **KeyF aim + LMB press/release** (spear windupS=0; `canThrow` requires aiming). Verified by HUD spear pips 3→2 |
| multiplayer | P5 | 2 pages: CREATE PARTY → code from `.ph-code-letter` → JOIN PARTY; rosters 2/2 ≤20s; BEGIN HUNT clicked on whichever page is host (lexicographic election — not always A); both reach `__ph`; guest herd ≥6 alive, mammoth-0 divergence <30m, playerCount 2/2, fps>0 somewhere (herds spawn deterministically, so divergence alone is vacuous if the loop is dead) |
| evolution | — | SKIPPED until the lobby EVOLUTION card lands (integrator-3); then boots it and expects ≥11 bots on `__ph.bots` |

## Known flakes / quirks

- **multiplayer is FLAKY-tolerant (3 attempts):** trystero nostr relays need internet;
  also both freshly-booted MP pages occasionally read `engine.fps = 0` for the first
  seconds (headless occlusion throttling) — seen failing twice then passing at 63/60 fps.
- **Pointer lock works in headless new Chrome** — the throw test is not skipped in
  practice; the SKIPPED branch stays as a guard for environments where lock fails.
- Console-error allowlist: favicon 404 (FACTS.md, fix in P7), WebSocket/nostr relay
  noise, `net::` fetch errors. THREE deprecation warnings are `warn`, never counted.
- The suite kills any :5377 orphan at startup (a previous `bun x vite` wrapper kill
  left vite alive once; we now spawn `node_modules/.bin/vite` directly).
- Caught live during development: `wiring.ts` called `hud.setMarkers()` before hud.ts
  had it → frame loop died on frame 1 (fps=0, no movement). Suite failed exactly those
  tests; integrator landed `setMarkers` and the suite went green — working as intended.

## Requests to src owners (1-liners, no edits made)

- Add `weapons` and `session` to `window.__ph` in main.ts — lets the throw test assert
  ammo/projectiles directly instead of via HUD pip DOM.
- When evolution mode lands, expose its bot roster on `__ph` (e.g. `__ph.bots`) so the
  11-bot check doesn't have to guess field names.
