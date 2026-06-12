# PROGRESS — read me first every iteration

**Current phase:** P1 World realism (visual overhaul — TOP PRIORITY per user directive)
**Loop iteration:** 1 done (2026-06-11). P0 complete.

## State
- P0 DONE: engine, terrain, sky, FP controls, instanced veg. 120fps, build clean.
  Evidence: verification/p0/spawn-view.png. Commit d307e4f.
- Visual bar raised by user: must look "8k beautiful", prefer tuned off-the-shelf components.
- FIVE parallel agents dispatched 2026-06-11 evening (file-ownership partitioned, deps
  preinstalled by orchestrator so nobody touches package.json):
  - asset-scout → public/assets/, ASSETS.md
  - postfx → src/core/engine.ts (+postfx.ts), INTEGRATION-postfx.md
  - grass → src/world/grass.ts, INTEGRATION-grass.md
  - mammoth → src/entities/mammoth*.ts, mammoth.html, src/dev/, INTEGRATION-mammoth.md
  - netcode → src/net/*, src/ui/lobby.*, INTEGRATION-net.md
- ORCHESTRATOR-RESERVED files (integrate as agents finish): main.ts, terrain.ts
  (splat shader once textures land), vegetation.ts (tree swap), PROGRESS/FACTS.
- Integration order when agents complete: postfx → grass → terrain splat → trees →
  screenshot+verifier → mammoth demo check → netcode wiring (lobby gates world boot).

## Next step (exact) — iteration 2
1. Read ASSETS.md (scout output). If scout still running, start with non-asset work below.
2. Install `postprocessing`; wire EffectComposer in engine.ts: N8AO/SSAO + bloom + SMAA
   + vignette. Verify fps ≥55.
3. Terrain splat shader: 3-4 Poly Haven texture sets (grass/rock/snow/dirt: albedo+normal+rough)
   blended by height/slope (replace vertex-color-only look). Triplanar on steep slopes.
4. Replace cone pines with ez-tree generated trees (or scout's best alternative);
   add dense near-field shader grass with wind + distance fade.
5. Screenshot sequence → verification/p1/. Spawn SEPARATE verifier agent to grade
   against RUBRIC P1 + "would a gamer call this beautiful?" — do not self-grade.
6. Commit, update PROGRESS + FACTS.

## Phase queue after P1
P2 animals (mammoth herd — fur shells, use scout's model if found, else high-detail
procedural), P3 hunting, P4 avatars, P5 trystero multiplayer, P6 game loop, P7 polish,
P8 deploy (Vercel BSLV personal team).

## Evidence log
- 2026-06-11 — P0 build clean — `bun run build` ok, 138.96 kB gzip
- 2026-06-11 — P0 fps — 120 fps @1280x800 (stats overlay via evaluate_script)
- 2026-06-11 — P0 screenshot — verification/p0/spawn-view.png

## Human flags
(none)
