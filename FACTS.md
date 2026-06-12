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
- 2026-06-11: postprocessing 6.39.1 GodRaysEffect (verified from installed types):
  ctor (camera, lightSource, {density,decay,weight,exposure,samples,clampMax,
  resolutionScale,kernelSize,blur}); light source mesh "must not write depth and has
  to be flagged as transparent". Sky's vertex shader pins depth to the far plane, so
  PMREMGenerator.fromScene bakes a scale-3800 dome fine despite the cube camera's
  far=100 (same as three's official sky example).
- 2026-06-11: USER VERDICT — procedural primitive-built humans are REJECTED ("roblox
  toys"). Human characters must come from real rigged model pipelines (Ready Player Me
  GLBs + readyplayerme/animation-library clips; fallback MakeHuman/Blender-headless).
  Procedural Caveman class survives only as emergency fallback. Animals stay procedural
  (fur shells) until/unless a license-clear realistic source is found.
- 2026-06-11: visual tuning pass done (terrain fix + grass/tree/sky/exposure tunables),
  120 fps @1280x800. Screenshots: verification/p1/tuned-spawn.png, tuned-vista.png.
  Details in INTEGRATION-postfx.md "Visual tuning results".
- 2026-06-11: Ready Player Me is DEAD (Netflix acquisition 2025-12-19, service off
  2026-01-31; all *.readyplayer.me domains NXDOMAIN). Avatar GLBs must be salvaged from
  GitHub; ONLY unprocessed CDN exports animate correctly (authenticity tell: Hips rest
  rotation non-identity). Re-posed GLBs (infosia Tpose, animation-library *_TPose) fold up.
- 2026-06-11: water.ts hardcoded ice-sheet basins verified in-browser against the
  FROZEN Terrain.height(): floor at {-36,322} = -0.35 (< level 0.43), floor at
  {294,46} = 4.26 (< level 4.68). Safe only because height() is deterministic and
  frozen — re-verify if WORLD_SEED or height() ever changes.
- 2026-06-11: RPM animation-library clips (github.com/readyplayerme/animation-library)
  bind to RPM bodies by bone name, no retarget; Hips position track carries root motion —
  strip .position tracks for in-place play. License: free commercial use WITH RPM avatars
  only, no library redistribution (full verdict ASSETS.md §6).
- 2026-06-11: whole-project `bunx tsc --noEmit` is NOT clean mid-fleet-round-5:
  src/main.ts TS6133 (BloodVFX unused) + src/net/sync.ts ×7 (TS2345/TS18048) belong to
  integrator-3/net-gaps. Per-file grep is the only honest builder gate right now.
- 2026-06-11: rolldown-vite chunk split verified post-integration: eager set ~426 kB gz
  (index 89 + three 163.3 + postfx 152.1 + trystero 21.5); ez-tree 2,986 kB gz is a
  LAZY chunk (vegetation.ts dynamic import) — rubric 1.5MB met for the eager set.
- 2026-06-11: TS computed-key object `{ [wk]: n }` with `wk: WeaponKind` IS assignable
  to `Partial<Record<WeaponKind, number>>` (used by weapons.configure ammoOverrides).
- 2026-06-11: species-ladder.ts is FIVE rungs (ladder-v2 rewrite); EVOLUTION_TIERS in
  weapon-meshes.ts is stale 11-entry data — map `rungData(rung).weapon` instead.
- 2026-06-11: FeelManager (src/core/feel.ts) dilates the WHOLE sim via one global
  dt-scale: the loop MUST do `dt = feel.scale(realDt)` before simulating, and pass the
  ORIGINAL realDt to feel.applyTo()/lowHpPulse()/breath.update() so recoil snap-back +
  heartbeat run on wall-clock during slow-mo. Verified tests/feel.ts: hitstop dt=0.0024
  vs normal 0.016, kill-slow 0.0056.
- 2026-06-11: tests/feel.ts imports raw /src ESM via `vite` DEV (not preview) so asserts
  hit shipped code; owns port 5379 + .feel-chrome-profile. three imported in-page from
  node_modules/three/build/three.module.js. 8/8 green; e2e.ts still 8/8 after feel pass.
- 2026-06-11: GameAudio is ONE master bus — setSfxVolume folds into master (no separate
  sfx node): master.gain = MASTER_VOLUME(0.8) × userMaster × userSfx.
