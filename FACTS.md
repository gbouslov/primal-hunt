# FACTS — verified technical facts only (with date verified)

- 2026-06-11: Grok/xAI API for x-research is out of credits — use WebSearch fallback.
- 2026-06-11: Deploy target is Vercel **BSLV personal team** (same as loopcraft), NEVER
  Chessvia or EmbedmyGPT teams.
- 2026-06-11: Multiplayer = Trystero P2P; Vercel cannot host raw WebSocket servers, so
  no server component exists anywhere in this project.
- 2026-06-11: bun is the package manager. Runtime deps: three, simplex-noise, trystero,
  plus visual-quality deps approved 2026-06-11: `postprocessing` (pmndrs), `@dgreenheck/ez-tree`
  (if verified working), and CC0 asset files under public/assets/.
- 2026-06-11: USER DIRECTIVE — visuals must be "8k beautiful", use tuned off-the-shelf
  components wherever possible (esp. vegetation + textures). Pure-procedural-only policy is DEAD.
  Approved sources: Poly Haven (CC0, direct dl.polyhaven.org URLs), npm shader/effect libs,
  CC0 glTF models. Attribution notes go in ASSETS.md.
- 2026-06-11: P0 verified — build clean, 120fps @1280x800, walkable. Screenshot:
  verification/p0/spawn-view.png. Visual quality NOT acceptable yet (flat ground, cone trees).
- 2026-06-11: three r184: THREE.Clock deprecated (use Timer), PCFSoftShadowMap deprecated
  (PCF used automatically). Dev page has one 404 (favicon) — harmless, fix in P7.
- 2026-06-11: chrome-devtools MCP: if "browser already running" error →
  `pkill -f chrome-devtools-mcp/chrome-profile` then retry.
- 2026-06-11: three r184 declares `varying vec4 vColor` (NOT vec3) — onBeforeCompile
  chunks must use `vColor.rgb`. A vec3/vec4 mix() mismatch made the terrain shader fail
  VALIDATE_STATUS silently (GL_INVALID_OPERATION per draw, mesh invisible, sky dome
  showed through as "white ground"). Check console WITHOUT type filters for shader errors.
- 2026-06-11: USER VERDICT — procedural primitive-built humans are REJECTED ("roblox
  toys"). Human characters must come from real rigged model pipelines (Ready Player Me
  GLBs + readyplayerme/animation-library clips; fallback MakeHuman/Blender-headless).
  Procedural Caveman class survives only as emergency fallback. Animals stay procedural
  (fur shells) until/unless a license-clear realistic source is found.
- 2026-06-11: visual tuning pass done (terrain fix + grass/tree/sky/exposure tunables),
  120 fps @1280x800. Screenshots: verification/p1/tuned-spawn.png, tuned-vista.png.
  Details in INTEGRATION-postfx.md "Visual tuning results".
