# FACTS — verified technical facts only (with date verified)

- 2026-06-12: REALISM FACE wave — EYES + SKULL-MATERIAL UNIFY. (1) EYES: new
  src/entities/skin-eyes.ts paints ONE shared procedural iris CanvasTexture (veined
  warm sclera → amber/brown radial-fibre iris → dark limbal ring → black pupil) on
  ONE shared MeshPhysicalMaterial with clearcoat=1 / clearcoatRough=0.06 (wet cornea
  catchlight) and emissive=0 (no night-glow). applyEyes(root) swaps EyeLeft/EyeRight;
  applySkin() calls it automatically (eyes upgrade alongside skin — NO garments.ts
  edit; runs AFTER its grey-sclera retint, overwriting it). RPM eyeballs sample the
  iris from the forward sphere cap → centred-eye layout reads correctly. (2) SKULL
  UNIFY: skin-material.ts exports skullFleshMaterial(toneHex) = MeshPhysicalMaterial
  sharing the SSS skin look (pore normal + roughness break-up + injectSSS back-scatter
  lobe), cached per tone. garment-skull.ts has a `skull(mat)` resolver that transparently
  upgrades the plain matte MeshStandardMaterial addHeadCharacter (garment-morph.ts) hands
  in — reads its .color tint, swaps to skullFleshMaterial(hex) — so brow/forehead/muzzle/
  midFace/bun/mandible blend seamlessly with the SSS face (no matte panel seam) WITHOUT
  touching garment-morph.ts. injectSSS customProgramCacheKey 'phskin-sss' is shared (the
  injected code is identical; Three keys by cacheKey+map-defines so skin/skull compile
  distinctly). skin-material.ts 298 / skin-eyes.ts 100 / garment-skull.ts 150 (all <300).
  Per-file tsc clean, e2e 24/24, ~121 fps @1280x800. Before/after: verification/realism/
  wave6-face/ (before flat grey eye blobs → after living amber eyes + catchlights; eye-zoom
  shots show iris detail). Eyes-clear / glasses invariant untouched (eye material only).

- 2026-06-12: AVATAR CONTACT SHADOW (src/entities/avatar-grounding.ts) — the "floating
  avatar" read up close is fixed by a soft radial-gradient DECAL quad under the feet
  (procedural canvas, dark centre→transparent), NOT by the directional shadow map (too
  soft/absent at contact). Decal = MeshBasicMaterial color black + map (white core
  multiplies to black), transparent, depthWrite FALSE, depthTest TRUE, polygonOffset
  (-2,-2) + GROUND_LIFT 0.012m to beat terrain z-fight, toneMapped FALSE (pure darken,
  ignores ACES exposure), renderOrder 1. PlaneGeometry rotateX(-π/2) lies flat. Footprint
  0.62×0.82m (elongated front-back). place(x,groundY,z,feetY?,opacity?): groundY =
  terrain.height; feetY (optional) drives a jump-fade (lift past 0.18m fades to 0 by
  1.6m). ONE gradient CanvasTexture is SHARED across all instances (refcount disposes on
  last release); each instance owns a cheap thin material so opacity animates per-avatar.
  COSMETIC + LOCAL: only adds/moves a decal mesh — no sim/net/collision, MP-safe. The TP
  body group origin = feet (third-person.ts pins to terrain.height) and the RemoteAvatar
  group origin = feet (s.y - eyeHeight), so both place() the shadow at group.position
  directly. Bots render via the remotes/RemoteAvatar path → covered by wiring the remotes
  loop. Verified: 147 lines, tsc clean, 24/24 e2e (dev-only, unwired), 123 fps @1280x800.
  Money A/B verification/realism/wave6-grounding/isolated-floating-vs-grounded.png (cast
  shadow off → LEFT floats, RIGHT grounded). Wiring: INTEGRATION-grounding.md. Staged, not
  committed.

- 2026-06-12: REALISM Wave-3 HAIR — the "brown helmet/bowl-cut" read on hominin heads was
  the single smooth SphereGeometry crown DOME + smooth cone CURTAIN in addHairMass. Fixed by
  burying a SMALL scalp base-cap under a hairCluster: ~23 bent tapered matted LOCKS (garment-geo
  hairLock, merged via hairCluster → 1 draw call) radiating off 3 crown rings and hanging down
  the back+sides at varied len/thickness/angle. GLASSES-SAFE invariant PRESERVED: crown anchor
  stays (0,0.082,-0.072) head-local AND hairLockSpecs suppresses lock roots in the front +Z arc
  (cos>0.62) + forces front-side locks to hang straight DOWN (outZ clamp) — so no lock ever
  drapes past the eye-forward plane. Beard = beardLockSpecs chin-strap of clumped strands rooted
  BELOW the mouth (y −0.105). Per-species HAIR_WILD (afarensis 1 … sapiens 0.22) drives lock
  length/coarseness. hairMat now uses a dedicated coarse DIRECTIONAL hair texture (vertical
  strand+clump source, normal repeat 1×2.2) for anisotropic-ish lock sheen — NOT the fur texture.
  Verified: 3 files <300 lines, per-file tsc clean, 24/24 e2e, 120 fps. Front+3q on 3 species
  confirm eyes clear + matted-not-helmet read. verification/realism/wave3-hair/.

- 2026-06-12: REALISM Wave-2 silhouette — the "modern guy in brown" read was an
  OUTLINE problem, fixed without touching the RPM body or skin. dressAvatar now
  buries the silhouette under (a) a bulky asymmetric pelt MANTLE = fur cowl ring +
  overhanging shoulder cap + bowed back cape (breaks t-shirt collar/sleeve line),
  (b) a belted hide SKIRT of 10 narrow ragged cupped panels over the thighs
  (kills the trouser tube), (c) full bound-hide BOOTS (hideBoot: shin wrap + foot
  cap + 2 lashing rings, buries the RPM sneaker). New geo helpers live in
  garment-geo.ts (hideBoot, hidePanel, boneNecklace). Per-species RAW gradient
  (afarensis 1 … sapiens 0.2) picks pelt-vs-worked-hide mantle + cap bulk.
  Verified: all 4 garment files <300 lines + per-file tsc clean; 24/24 e2e green;
  120 fps @1280x800; before/after in verification/realism/wave2-silhouette/.

- 2026-06-12: RAVEN GEOMETRY — `buildRavenGeo()` in `src/entities/scavengers.ts` builds a
  ~165-tri low-poly raven (body hex-prism + bill stub + 2 cambered wing strips + 5 primary-
  feather triangles per wing + 3-layer wedge tail). All vertex data is NaN-free (validated).
  The single InstancedMesh (5 ravens, frustumCulled=false) costs ~1 draw call. Material uses
  `onBeforeCompile` to patch dorsal sheen (N·Up → #2f3f52) + rim response (pow-3.2 fresnel →
  #384060) onto MeshStandardMaterial — never pure black per ART-DIRECTION.
- 2026-06-12: RAVEN FLIGHT — glide-flap rhythm is per-bird: Bird.inGlide / Bird.cycleT tracks
  phase. GLIDE (1.9s) eases flapAng toward +0.08 rad. BURST (2 × 0.22s) drives flapAng via
  asymmetric down/up stroke (55/45% of period). Banking = atan(rate²×ring/g), clamped ±35°.
  `ravenCount()` in stories-verify.ts returns stale 0 after HMR swap (the closure captures
  the PRE-HMR scavengers instance); visual proof via screenshot is the correct verify method.
- 2026-06-12: RAVEN GROUND-HOP — only active for birds[0..1] when focus is a carcass AND
  playerDist > HOP_PLAYER_FLUSH*2.5 (20m). No new update channels (uses existing per-bird
  `hopping`/`hopT` fields on the Bird struct). Flush on playerDist < 8m. Host/solo only
  (scavengers are cosmetic, not on the wire — per INTEGRATION-stories.md §2 design).


- 2026-06-12: STAGED MAMMOTH DEATH is DETERMINISTIC from deadT alone (src/entities/
  mammoth-death.ts foldDeath). Host & guests both tick herd.applyDead(m,i,dt) — same deadT
  → byte-identical group rotation+position (verify-death-ingame.ts proved A===B from same
  seed). Carcass contract intact: AnimalWire 7-tuple FROZEN, death inferred from hp<=0 in
  applyWire, folds locally, survives host migration. The collapse adds NO wire traffic.
- 2026-06-12: herd.onDeathBeat(cb) is a LOCAL callback (like onFootfall/onIce) — staged
  audio beats ('bellow'@stagger, 'impact'@contact) derived from deadT, NEVER the net
  GameEvent stream. Safe per the same pattern as footfall (e2e MP divergence stayed 0.1m).
  The IMPACT beat ALSO raises one heavy footfall event so the existing main.ts onFootfall
  camera-shake (feel.recoilKick within 25m) fires for free — no new shake wiring.
- 2026-06-12: Mammoth group origin = FEET at ground level (y=0). A death roll of ~87° AROUND
  that pivot already swings the barrel down to near-ground, so REST_DROP is only 0.18m — a
  big drop (tried 1.12m first) BURIES the barrel underground. Mired death skips the drop
  entirely (sinkDead owns the ice-hole y) and damps roll to 0.32× (it's wedged, can't topple).
- 2026-06-12: Mammoth.update() early-returns (fur time only) when the private `dead` flag is
  set by setDeathStage — the living gait must NOT fight the carcass pose. herd.applyDead does
  NOT call mammoth.update on the host path (only foldDeath→setDeathStage), so this guard only
  matters for stray callers (e.g. the demo loop, which calls update for fur time).
- 2026-06-12: death audio reuses existing GameAudio names ONLY — 'death' (deathSting, pained
  groan), 'stomp'+'boneCrunch' (impact thud), 'trumpet' (the kill-event alarm, unchanged in
  wiring.ts animalEvent). NO new synth recipes. The kill event's trumpet + the deathbeat's
  'death' sting are intentionally distinct layers (alarm vs pained groan).

- 2026-06-11: `protocol.WeaponKind` = `spear|atlatl|sling` ONLY (3 values ride the wire;
  guests decode `loadout` against this). The full WeaponSystem WeaponKind (11 weapons) is
  weapon-meshes.ts — DO NOT conflate. Hunt's club/bow starting choice is carried in
  `Session.startWeapon` (lobby-local, never serialized); wire `loadout` maps via lobby
  `WIRE_LOADOUT` (club/bow → 'spear'). Widening protocol.WeaponKind breaks older-peer decode.
- 2026-06-11: HUD auto-binds to WeaponSystem via module-global `registerWeaponHud(this)`
  (called in HUD ctor) → next `new WeaponSystem()` picks it up in its ctor. No main.ts
  wiring needed for the weapon name/ammo/reticle to render. Boot order (HUD before
  WeaponSystem in main.ts) makes this work. Explicit `weapons.bindHud()` overrides.
- 2026-06-11: hunt e2e throw test asserts `.ph-hud-pip.is-on` 3→2 — that's the LEGACY
  session-spear pip row (driven by session.setSpears via main.ts onThrow). The new
  per-weapon ammo is a SEPARATE `.ph-hud-apip` element. Keep both — never merge, or the
  throw test breaks.
- 2026-06-11: weapons with windupS>0 (atlatl 0.5, sling 0.8, kylie 0.2, woodSpear 0.3,
  bow draw 0.3min) require LMB held PAST windupS before release to THROW — releasing early
  is a cancel/jab (correct behavior). e2e/verify harnesses must hold long enough per weapon.
- 2026-06-11: src/world/blood.ts ships a broken terrain-instance shader (`uCam`/`vCamDist`
  undeclared identifier, VERTEX compile fail) — concurrent-agent WIP, intermittently
  prevents solo-world boot in e2e (detached-frame / __ph-not-present flake). NOT an arsenal
  bug; retry e2e 2-3× for a clean run.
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
- 2026-06-11: mammoth "invisible at 170m" root cause = mid-brown coat (#5a3a22 family)
  matched the cool fog-grey VALUE at distance, so it dissolved. Fix is TWO-part: (1) darker
  warm-umber palette for near detail, (2) fur fragment-shader darken+desaturate+cool past
  45m (smoothstep 45→150m, ×0.34) for the far silhouette. Shared fur materials can't be
  tinted per-mammoth, so distance darkening is done PER-VERTEX in the shader via a `uCam`
  uniform (one shared uniform, set by `fur.setCamera()` / `herd.setCamera()`) — works for
  all mammoths at once since they're all ~the same distance from one camera.
- 2026-06-11: herd `footfall` event is on `herd.onFootfall(cb)` — a SEPARATE callback from
  `herd.onEvent`. It does NOT enter the net GameEvent stream (no wire change, no broadcast;
  each client raises footfalls locally from animals it already renders). Verified: e2e
  multiplayer m0-divergence stayed 0.1m after the pass. Safe pattern for future per-frame
  cosmetic herd events: add a new dedicated callback, never extend the GameEvent union.
- 2026-06-11: breath/dust sprites against the BRIGHT snow ground barely read with
  NormalBlending white; they read fine in-game (darker fog field) and against the dark
  mammoth body. The /mammoth.html demo ground was darkened to 0x6e7360 so breath vapor is
  visible in verification screenshots (was 0xb9c2cc — too bright, washed the vapor out).
- 2026-06-11: GameAudio is ONE master bus — setSfxVolume folds into master (no separate
  sfx node): master.gain = MASTER_VOLUME(0.8) × userMaster × userSfx.
- 2026-06-11: STEERABLE FEAR — Threat/FaunaThreat gained optional `fear01` (0..1 scariness).
  herd.update steers the flee vector as a fear-weighted SUM of away-vectors (animal-state.ts
  fearVector, FEAR_RADIUS=55m) ONLY when ≥1 threat carries fear01; absent → legacy nearest-only
  away-vector (byte-identical, e2e MP divergence 0.1m). Adding fear01 to a threat is the ONLY
  way to activate the drive lane.
- 2026-06-11: FROZEN LAKE trap (src/entities/ice-trap.ts) is HOST-ONLY (only the host sims the
  herd). Mired state is NEVER on the wire — guests re-derive it in herd.applyWire from
  speed01<0.05 && onThickIce(x,z). AnimalWire 7-tuple stays frozen. Ice events ride herd.onIce
  (local callback, like onFootfall), NOT the net GameEvent stream — so no HerdEvent/GameEvent
  union widening was needed. Trap zones currently mirrored as a local const in main.ts; pending
  ask = export BASINS from water.ts (INTEGRATION-driving.md §3).
- 2026-06-11: MIRED mammoth = 2.5× takeDamage + 50% more butcher meat (6→9). The meat bonus is
  applied in TWO places: wiring.ts local butcher loop (solo/host) AND sync.ts yieldFor (host
  grant for guest 'act' claims) — both read herd.wasMiredKill(i), which latches through death.
- 2026-06-11: herd.devPlace/devFleeVector are VERIFICATION-ONLY hooks on MammothHerd (e2e drive
  staging). Not used by gameplay. tests/verify-herd-driving.ts is the signature-mechanic verifier.
