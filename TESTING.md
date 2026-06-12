# TESTING

## Fast Gates

```bash
npx tsc --noEmit
npx vite build
bun tests/social-preview.ts
bun tests/evo-share.ts
```

`tests/evo-share.ts` starts Vite dev on `:5417`, opens headless Chrome, and checks
the Evolution win overlay, static `/share/evolution.html`, mobile overflow, and
`?mode=evolution` lobby deep-link.

It can also smoke an already-deployed URL without starting Vite:

```bash
bun tests/evo-share.ts https://primal-hunt-bslv.vercel.app
```

The deployed-URL mode skips the source-module overlay mount and still checks the
static share card, live `/api/share-evolution` metadata, and lobby deep-link.

`tests/social-preview.ts` is no-browser. It checks crawler-visible static `<head>`
metadata, validates the 1200x630 OG image, and invokes the Vercel share wrapper
functions directly for personalized Daily/Evolution title and description output.

## Full E2E

```bash
bun tests/e2e.ts
```

The e2e harness builds a snapshot (`vite build --outDir dist-e2e`, no tsc), serves
it with `vite preview` on `:5377`, and drives system Chrome at 1280x800. Output
mirrors to `tests/last-run.txt`.

Current core coverage includes lobby boot, solo world boot, animals, movement,
throwing, multiplayer, Evolution boot, Evolution first blood, kill progress,
revenge, and party Evolution relay checks. Multiplayer is flaky-tolerant because
trystero relays can wobble.

## Ship Gauntlet

```bash
bun tests/ship.ts
bun tests/ship.ts --deploy
```

The gauntlet runs `tsc`, production build, `tests/e2e.ts`,
`tests/evo-share.ts`, `tests/social-preview.ts`, then the perf bench if present.
`--deploy` additionally builds a clean worktree at `HEAD`, stages `api/` into
`dist/api`, deploys to Vercel production, and checks
`https://primal-hunt-bslv.vercel.app` returns HTTP 200.
