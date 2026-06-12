# INTEGRATION-SHELL — bundle split, app shell, loading overlay (2026-06-11)

Owner: bundle/shell agent. Files delivered: `vite.config.ts` (new), `index.html`
(meta/OG/favicon), `public/favicon.svg` (new), `src/ui/loading.ts` (new), this doc.

## 1. Diagnosis (before)

`bun run build` produced ONE chunk: `index-*.js` **5,074.94 kB min / 3,354.56 kB gz**.

Top-3 weight sources (measured by grepping dist for `data:` URIs + module split):
1. **`@dgreenheck/ez-tree` — 3.97 MB of base64 `data:image` bark/leaf textures**
   embedded in `node_modules/@dgreenheck/ez-tree/build/ez-tree.es.js` (the whole
   3.8 MB package file is one module; base64 barely gzips → 2.99 MB gz alone).
2. **three core** — ~556 kB min / 141 kB gz.
3. **postprocessing + n8ao** — ~309 kB min / 152 kB gz.
App code + trystero + simplex-noise are noise by comparison (~78 kB gz combined).

## 2. Chunking (after) — `vite.config.ts`

Rolldown `output.codeSplitting.groups` (vite 8 = rolldown-vite; `advancedChunks`
is deprecated, `manualChunks` doesn't exist). **Group order matters**: groups
capture their dependencies recursively, so `three` is listed FIRST — otherwise
the ez-tree group swallows three's core (verified: 4,541 kB ez-tree chunk when
ordered wrong vs 3,997 kB when right).

Verified output (`bunx vite build`):

| chunk        | min        | gzip        |
|--------------|-----------|-------------|
| index (main) | 154.7 kB  | **56.1 kB** |
| three        | 556.0 kB  | 141.3 kB    |
| postfx       | 308.6 kB  | 152.1 kB    |
| trystero     | 58.8 kB   | 21.5 kB     |
| ez-tree      | 3,997.3 kB| 2,985.9 kB  |

Main chunk **3,354.6 kB gz → 56.1 kB gz** (rubric ≤1.5 MB: met; whole eager set
minus ez-tree is ~371 kB gz). ez-tree is still `<link modulepreload>`-ed (eager
download) until §3 lands, because main.ts → vegetation.ts → trees.ts → ez-tree
is a static chain.

**Dev pages choice:** mammoth/caveman/fauna/avatar/morph/audio/world2.html are
**dev-only** — `vite build` input stays index.html alone (default), so they add
zero bytes to prod; the dev server serves them directly (verified 200 on
`/mammoth.html`, `/world2.html` with this config). No multi-input setup needed.

## 3. Make ez-tree truly lazy — diff for `src/world/vegetation.ts` (verifier-owned)

Two edits. Verified in an isolated copy of the repo: build passes, tsc clean,
and **ez-tree disappears from the modulepreload list** — it fetches in the
background from page load and is awaited only inside `buildVegetation` (world
boot, behind the loading overlay). Rocks/tufts wait with it; acceptable, trees
dominate the visual anyway.

```diff
-import { generateTreeVariants, LEAVES_CAST_SHADOW } from './trees';
+const treesReady = import('./trees'); // fetch starts at page load, resolves before world boot

-export function buildVegetation(scene: THREE.Scene, terrain: Terrain): void {
+export async function buildVegetation(scene: THREE.Scene, terrain: Terrain): Promise<void> {
+  const { generateTreeVariants, LEAVES_CAST_SHADOW } = await treesReady;
```

`main.ts` needs NO change for this — it already calls `buildVegetation(...)`
fire-and-forget; the floating promise is fine (trees pop in within a frame or
two once the chunk is cached).

## 4. Loading overlay — integration line for `src/main.ts` (integrator-3-owned)

`src/ui/loading.ts` exports `showLoading(label?): Promise<void>` (resolves after
the overlay has PAINTED — double rAF — so the seconds-long synchronous world
build can't start before the shimmer is visible) and `hideLoading()`. Overlay is
fully self-contained (injects its own DOM + CSS, id `#ph-loading`, z-index 60).

Replace main.ts line 27 with:

```ts
import { showLoading, hideLoading } from './ui/loading';
new Lobby(({ net, self }) => showLoading().then(() => { bootGame(net, self); hideLoading(); }));
```

## 5. Shell changes (`index.html`, `public/favicon.svg`)

- Title → "Primal Hunt — ice-age hunting, together." + meta description,
  `theme-color #0a0e12`, OG title/description/type/image, twitter:card.
- `favicon.svg`: knapped spearhead, charcoal (#1c1a17) + bone (#e8e2d4) palette.
  Also fixes the dev-page favicon 404 noted in FACTS.md (verified 200).
- og:image currently points at the SVG favicon — some crawlers won't render SVG;
  swap to a PNG screenshot at P7 polish if link previews matter.

## 6. What the integrator must apply

1. §3 diff in `src/world/vegetation.ts` (2 edits) — drops eager payload from
   ~3.36 MB gz to ~371 kB gz.
2. §4 one-line change in `src/main.ts` (+1 import).
3. Nothing else: no package.json changes needed; `bun run build` and dev pages
   verified working with everything in this doc.
