# PROGRESS — read me first every iteration

**Current phase:** quality quadruple-down + evolution mode fan-out + GAME FEEL pass
**Last update:** 2026-06-11 ~22:30

## GAME FEEL pass (2026-06-11 night, feel-engineer) — DONE (uncommitted, NOT wired)
- New: src/core/feel.ts (FeelManager: hitstop 50/70/90ms + kill slow-mo 0.35x/110ms
  via global dt-scale; camera impulse recoil/swing-roll/damage-tilt; hitmarker +
  heartbeat cbs; BreathFog cold-breath sprite puffs) + src/ui/settings.ts (ESC pause
  overlay, MP-safe — UI+pointer-unlock only; sens 0.3-3x default 1, FOV 60-100,
  invert-Y, master/sfx vol, quality, reduce-blood; persists ph-settings-v1).
- Owned-file changes: controls (sensMul/invertY/lookInertia, ACCEL 38→55, FRICTION
  +20%, landing FOV thump, lunge glide), weapons (setFeel/onLunge, input buffering,
  recoil kick, max-hold 1.2s auto-release, aimFovPinch -6°, RECOVER -15%), melee
  (buffer + lunge-assist 3m/±35°), fp-rig (swing-arc additive trail ribbon),
  projectiles (additive tracer streak ≥18 m/s). audio.ts +setMaster/SfxVolume.
- DEFAULT SENSITIVITY = 1.0x unchanged (slider IS the fix, not a new baseline).
- Verified: tests/feel.ts 8/8 (own harness, port 5379, temp profile) — hitstop
  dilation, kill slow-mo, hitmarker kinds, recoil rotation, heartbeat hp-gating,
  settings persist+reload. tests/e2e.ts STILL 8/8 (movement 10.6m, throw, evo). tsc
  + build clean. WIRING NOT APPLIED — see INTEGRATION-FEEL2.md (main.ts/wiring.ts/
  evo-wiring.ts exact lines for evo-party/orchestrator) + HUD hitmarker/pulseVignette
  + blood.setReduceBlood are the open integration asks.

## e2e regression fix (2026-06-11, post pass-3 bbf489d) — ALL 7 GREEN
- Evolution boot "hung": startEvolution() never set window.__ph (hunt path sets it in
  main.ts:180, evo path returned early at :70 without it). Boot was fine — the test just
  had no handle. Fix: evo-wiring.ts now mirrors the hunt __ph ({engine,terrain,player,evo,
  bots:{state:()=>bots.profiles()}}). The evolution e2e also only clicked the mode CARD,
  never "BEGIN EVOLUTION" — fixed to click both.
- CREATE PARTY "no-op": NOT a lobby bug. localStorage (ph-look-v1) is shared across pages
  in one browser; the evolution test persisted mode:evolution, and CREATE/JOIN PARTY
  correctly gate evolution ("ONLINE SOON"). Fixed in the harness: resetLobbyMode() forces
  mode:hunt before the MP test, making it order-independent.
- bun tests/e2e.ts: 7 PASS / 0 FAIL. multiplayer was a TRUE pass (nostr relays connected,
  2-tab playerCount=2/2, herd divergence 0.1m, fps 73/75). build clean (327ms).

## EVOLUTION PARTY MODE DONE (2026-06-11, evo-party agent) — 8/8 e2e GREEN
- Un-gated CREATE/JOIN PARTY for evolution in lobby.ts (removed "ONLINE SOON");
  evolution roster preview shows FFA framing ("EVERY HOMININ FOR THEMSELVES",
  no tribe columns, "BOTS FILL TO 12"); party start button reads BEGIN EVOLUTION.
- evo-wiring.ts host path now net-aware: roster = self + connected peers + bots
  filling to 12; bots ride snapshots via HostSync.setPlayersSource (PlayerWire[]);
  host resolves guest PvP claims (onPvpHit, clamps to attacker rung) + own hits;
  unified damagePlayer() ledger (bots own hp, human peers tracked in peerHp +
  phit broadcast); mirrors evolve/devolve/evowin/pvpkill/phit to guests; 1Hz
  standings over lobby channel; tracks peer pstate for evo boundary + bot
  targeting + avatars. Solo path byte-equivalent (host/net null → all no-ops).
- NEW src/game/evo-guest.ts: guest runs NO EvolutionMode — renders host bots
  (snapshot players[]) + other humans (pstate), applies own rung from evolve
  events (profile/weapons/FX/morph like solo), phit→hp, standings→EvoHUD,
  evowin→win screen, reportPvpHit on own hits. SpeciesMorph per rung on all
  remote bodies. Respawns: host restores hp, guests teleport via evo respawn
  (deterministic spawn ring from seed) — simplest-correct.
- main.ts evolution branch builds an empty MammothHerd(count:0) to satisfy
  HostSync/GuestSync's animal-stream contract (no sync.ts edits needed), then
  passes net/host/guest into startEvolution.
- tests/e2e.ts: NEW evo-party test (test 8, FLAKY-tolerant 3 retries like MP):
  2 tabs, evolution mode, CREATE/JOIN, BEGIN EVOLUTION → host __ph.evo present,
  guest sees ≥11 players (bots+host), .ph-evo-ladder in both DOMs, playerCount 2/2.
- `bun tests/e2e.ts`: 8 PASS / 0 FAIL (two consecutive clean runs, evo-party
  passed on attempt 1 both times). My owned files tsc-clean; neighbor dead-code
  (controls/weapons/garments TS6133) is concurrent-agent WIP, not mine — e2e
  uses vite build (no tsc) so it can't block, by design.

## Scope round 3 (user, 2026-06-11 night) — QUALITY QUADRUPLE-DOWN + EVOLUTION MODE
- Graphics "unacceptable": env-terrain agent (browser-iterating: ground micro-relief,
  frozen river/ice, debris/bones/logs, camp vignette; height() FROZEN) + env-atmosphere
  agent (clouds, god rays, snowfall, PMREM env lighting). After both land: spawn a
  quality-verifier with browser for combined tuning to the "8k" bar.
- Avatars "blocky": avatar-pipeline (RPM realistic humans) is THE fix — in flight.
  caveman procedural DONE (verified, ≤3.5k tris, silhouettes pass) but FALLBACK-ONLY.
- UX: ux-guide agent (objective card, first-time tips, H controls overlay + legend).
- EVOLUTION MODE (canon: EVOLUTION-MODE.md): 11-rung hominin gun-game. Agents in
  flight: bots, evo-weapons (club/melee/bow + configure()), evo-mode (ladder FSM +
  evo HUD). species-morph agent QUEUED — dispatch when avatar-pipeline lands.
- Lobby-v2 DONE (verified, verification/p5/lobby2-*.png, Session now carries
  appearance+loadout — bootGame ripple documented in INTEGRATION-lobby2.md).
- integrator-2 DONE (uncommitted): fauna fully wired — world-loop update, combined
  hit-test (targetId `mammoth-N`/`deer-G`/`wolf-G`), DAMAGE per projectile×animal
  (deer 30/12, wolf 25/10 spear; mammoth unchanged), net sync (fauna wire ids +1000,
  guest fauna.applyWire, deer/wolf HitMsg routing), bite/faunakill/deerkill events,
  fauna butcher yields (deer +3×2, wolf +1×1). tsc + build clean. Gaps (incl. missing
  wolf-growl audio) in INTEGRATION-DONE.md "fauna wiring pass". NOT browser-verified.
- 8 agents running: avatar-pipeline, integrator-2, env-terrain, env-atmosphere,
  ux-guide, bots, evo-weapons, evo-mode.
- integrator-3 DONE (uncommitted, 2026-06-11 night): EVERYTHING wired into the game —
  (1) atmosphere (sky IBL via renderer, clouds, snow/gusts, god-rays quality line) +
  water/debris/camp; (2) RemoteAvatar = RealisticAvatar w/ Caveman fallback,
  appearance/loadout ripple (starting weapon, FP skin tone), setAvatarCtor for prod
  lobby preview; (3) Guide tips + compass animal pips (hud.setMarkers additive);
  (4) blood (onHit spray/decal, wounded trails, butcher gore); (5) NETGAPS sec1/2/4
  (shared hunger/scores/butcher dedup via act channel, hp on PlayerWire[7], session
  handoff on migration); (6) SHELL sec3/4 (lazy ez-tree — eager bundle 3.36MB→~426kB gz,
  loading overlay); (7) audio-polish touchpoints (biteSnap/boneCrunch/melee/bow +
  gallop/idle/growl beds from wires); (8) EVOLUTION MODE: lobby THE HUNT|EVOLUTION
  cards → Session.mode, solo vs 11 bots fully playable (evo-wiring.ts + pvp-hittest.ts:
  per-rung arsenal/feel/morphs, EvoHUD, EvolveFX, bot combat via botAttackRoll).
  Net evolution gated in lobby (NETGAPS sec3 unconsumed) — gaps in INTEGRATION-DONE.md
  "pass 3" + cross-agent asks in INTEGRATION-NEEDS.md. tsc exit 0 + build 325ms.
  NOT browser-verified.

## State
- DONE+committed (86abcc4): P0 world, postfx (N8AO/SMAA/bloom/ACES), PBR terrain
  splatting (4-way, BASE_LIFT=10 fixed barren-floor bug), ez-tree pines (5 variants),
  111k-blade grass system, trystero lobby + 10Hz pstate presence mesh, remote capsule
  avatars, controls yaw/pitch/speed getters. tsc clean, build clean, 120fps.
- Mammoth module DONE (uncommitted): src/entities/mammoth*.ts, preview /mammoth.html.
  NOT visually verified yet (browser was busy with tuner).
- KNOWN ISSUES: (a) untuned visuals — grass too tall/pale, ground too white at spawn,
  trees too dark + floating white specks, mountains lost in fog (visual-tuner agent on it,
  max 10 experiments); (b) bundle 3.3MB gzip vs 1.5MB rubric — ez-tree data-URI textures
  suspected, P7 task; (c) favicon 404.

## Scope additions round 2 (user, 2026-06-11 late evening)
- Character customization: gender, skin tone (5/species), hair, warpaint, weapon-of-choice
  → CavemanAppearance schema; caveman agent messaged mid-flight to add params.
- Lobby v2 "sick as fuck": live 3D character preview on stone dais w/ firelight, party
  lineup of joined members, customization panel, appearance over the wire → lobby-v2 agent.
- FP arms MUST be clearly visible (user: "I just see the spear — lame") → weapons agent
  messaged: meaty arms 15-25% frame height, two-handed poses, setSkinTone API.
- Committed 5488da2: movement physics, net-sync, session+HUD, audio (wiring pending).
- INTEGRATION PASS DONE (uncommitted, 2026-06-11): all 4 wiring stages landed in
  main.ts + new src/game/wiring.ts + herd.charger() accessor — net-sync §1-6
  (guest animals, guest hit reporting, host migration), session+HUD (trample/
  butcher/feed/respawn/round-end), movement hooks (fall damage, FOV), audio
  (footsteps/spear/herd/charge/stingers). tsc + build clean. Gaps + WeaponSystem
  migration notes in INTEGRATION-DONE.md. NOT browser-verified.

## Scope additions (user, 2026-06-11 evening)
- Weapon variety: atlatl+darts, sling+stones, thrown rocks (+ existing spear) — weapons agent
- Movement physics: crouch, coyote-time jump, stamina, slope rules, fall damage — movement agent
- Hunting competition: Megaloceros deer herd + wolf pack that hunts the same prey — fauna agent
- Host-authoritative animal sync + guest hit reporting — net-sync agent
- DONE since last update: herd+spear integrated & committed (2ec6c44); herd-ai agent
  found+fixed an FSM provocation bug, 9/9 headless tests.

## Agents in flight
- visual-tuner (owns: grass*, trees, vegetation, terrain tunables, terrain-material, sky,
  exposure) → verification/p1/tuned-*.png + notes in INTEGRATION-postfx.md
- herd-ai → src/entities/herd.ts (graze/alert/flee/charge/wounded/dead, net wire state)
- spear → src/player/spear.ts + fp-rig.ts (aim/throw/stick/retrieve, FP viewmodel)
- caveman → src/entities/caveman.ts + /caveman.html (sapiens vs neanderthal bodies)

## Next steps (orchestrator, in order)
1. When visual-tuner done: screenshot-check /mammoth.html + tuned world myself.
2. Integrate herd (main.ts: construct + update w/ player threat; wire spear.intersect
   to herd hit-test; trample → player damage TBD), spear+fp-rig, caveman into
   remote-avatar (per INTEGRATION-*.md docs).
3. Commit each integration. Then: 2-tab multiplayer smoke test (P5 rubric).
4. Then P6 game loop (hunger/score/rounds — new builder agent), P3 player damage/death,
   deer+wolf, P7 audio+polish, P8 verifier fleet + Vercel BSLV deploy.

## Evidence log
- 2026-06-11 — evo-weapons DONE (uncommitted) — full evolution arsenal in WeaponSystem:
  sharpStone/club/throwingStick(curving kylie)/woodenSpear+jab/heavySpear+jab/
  BOW(LMB draw 0.3-1.1s → 18-46 m/s, drawPhase, arrows stick)/bareHands. Ballistics
  extracted to src/player/projectiles.ts (gravity/curve/spin/power), melee arc strikes
  src/player/melee.ts (injected meleeIntersect, strike at 45% of swing).
  configure({allowed,current,ammoOverrides,accuracyErrorRad,throwSpeedMul}) +
  FPRig.setSpeciesLook({furCoverage,armScale,skinTone}) (4 receding pelt bands/forearm).
  Playtest fixes: LMB always acts (bash/punch/jab matrix — INTEGRATION-weapons.md
  §evolution), craftsmanship pass (knapped flint via position-hash jitter, sinew
  wraps, worn leather grips, knotted-pine grain maps on wood). Hunt main.ts surface
  byte-identical; rigState adds 'swing'|'jab'; spinPhase doubles as bow draw for the
  existing fpRig.update call. tsc + vite build clean, all player files <300 lines.
  NOT browser-verified (needs verifier: FP poses, bash feel, draw arc, mesh look).
- 2026-06-11 — env-atmosphere DONE (uncommitted) — clouds (src/world/clouds.ts: 8 fbm
  sprites 600-900m + cirrus veil), snow + gust haze (src/world/weather.ts: 4k GPU
  points, 60-120s fog-density pulse), god rays (postfx.ts: HDR sun disc +
  GodRaysEffect in own toggleable pass), sky IBL (sky.ts: PMREM env from Sky dome,
  hemi→0.25, horizon glare shift, setTimeOfDay stub). Est. +0.9-1.7ms of ≤2.5ms
  budget. tsc clean (whole project). main.ts/engine.ts wiring NOT applied
  (integrator-owned) — exact lines + tunables + verifier checklist in
  INTEGRATION-atmosphere.md. NOT browser-verified.
- 2026-06-11 — P0 — verification/p0/spawn-view.png, 120fps, build 139kB gz
- 2026-06-11 — postfx in — verification/p1/postfx-only.png, 120fps
- 2026-06-11 — full stack untuned — verification/p1/full-stack-spawn.png, 120fps,
  defects listed above
- 2026-06-11 — lobby UI — verification/p5/lobby.png (species cards, party buttons render)
- 2026-06-11 — lobby v2 DONE — customization (gender/skin/hair/warpaint/weapon,
  localStorage `ph-look-v1`), live 3D preview (src/ui/char-preview.ts: real Caveman on
  firelit dais, party lineup + HTML name labels, full dispose on start), appearance+
  loadout over the wire (protocol.ts: CavemanAppearance/WeaponKind, optional on
  PlayerProfile). Avatar source swappable: realistic-avatar (dyn probe) → Caveman
  (static) → mannequin. tsc clean; flow browser-verified title→customize→party→begin:
  verification/p5/lobby2-title.png + lobby2-party.png. main.ts ripple (bootGame self,
  hello member, RemoteAvatar appearance) documented in INTEGRATION-lobby2.md.
- 2026-06-11 — animal net-sync built — src/net/sync.ts (HostSync/GuestSync/WireBuffer),
  `hit` channel + HitMsg in room/protocol, herd.applyWire ("guest-mode net apply"),
  exact main.ts wiring in INTEGRATION-SYNC.md. tsc clean. main.ts wiring NOT yet
  applied (integrator-owned) — guests' animals stay frozen until §1–5 of that doc land.

## Human flags
(none)
- 2026-06-11 — species feel DONE — PlayerControls.applySpeciesProfile (0.8s eased
  eye/speed/jump/lope-bob+sway/stoop/FOV — the ease IS the visible evolve growth;
  hunt mode untouched via identity default), buildProfileFromRung (species-profile.ts),
  EvolveFX edge-glow pulses (evolve-fx.ts, z 880), GameAudio.grunt(formant01 ape→human)
  + evolveSting/demoteSting (audio-synth recipes). tsc clean for owned files (remaining
  errors = weapons agent's fp-rig/weapons WIP). Wiring recipe: INTEGRATION-feel.md
  (evo 'evolve'/'demote' → profile+fx+sting; grunt hooks on jump/throw/hurt —
  onJump now fires from controls; throw/hurt grunt call sites are integrator-owned).
- 2026-06-11 — realistic avatars DONE — RealisticAvatar (src/entities/realistic-avatar.ts
  + avatar-loader.ts + garments.ts), API-identical to Caveman (drop-in; extra .ready
  promise). 3 salvaged authentic RPM bodies + 6 anim-library clips (9.6 MB,
  public/assets/avatars/). Caveman-ized: outfits hidden, skin/hair tinted per appearance,
  fur chest band/loin/wraps/necklace, neanderthal breadth+crown, warpaint decal. Throw =
  procedural bone overlay (no clip exists). Demo /avatar.html (4-up firelit dais,
  ?nogarments debug). Browser-verified: idle/walk/run clean, throw overlay quaternion-
  verified, 76 fps @1280x800, zero console errors. tsc clean. Evidence:
  verification/avatar/lineup-idle.png + lineup-run.png. Swap instructions:
  INTEGRATION-avatar.md (char-preview auto-probes in dev; prod needs setAvatarCtor;
  remote-avatar.ts swap is integrator-owned).
- 2026-06-11 — terrain realism pass DONE — height-based splat blending + dual-tint
  macro variation (terrain-material.ts), 2 frozen lakes w/ crack/snow/depth ice shader
  + sky envMap (water.ts), ~790 instanced props: logs/branches/boulders/outcrops/
  bones/ribcages/antlers (debris.ts), home camp at spawn: fire ring + flicker light,
  2 hide tents, meat rack (camp.ts). Preview /world2.html?view=… (src/dev/world2-demo.ts,
  keys 1-4). 120 fps @1280x800, zero console errors, tsc clean (own files). Evidence:
  verification/p1/terrain2-{spawn,river,debris,camp}.png. main.ts wiring NOT applied —
  exact lines in INTEGRATION-terrain.md (integrator-owned).
- 2026-06-11 — quality-verifier COLD-STEPPE PASS DONE — desert read killed across
  world2 views + MAIN GAME (full stack confirmed wired in main.ts, 120 fps). Root
  cause measured: withered_grass/rock_face_03 textures strongly warm (sRGB means
  173/148/122, 131/105/81); old tints cut blue = wrong direction. Fixed via
  hue-corrective per-layer tints, snowline 52-78→40-62m, rock band 0.28-0.65,
  cooler sky (turbidity 4.0)/fog, granite debris tint, frosted grass palette,
  winter spruce LEAF_TINT, visible snowflakes (0.055m). Grades 2-4 → 7-8.
  Evidence + full tunable list + remaining gaps (needle desat = asset-level;
  distant patchwork = structure; vegetation.ts yellow tufts = veg owner; FP arm
  blocky = avatar pipeline): verification/quality/QUALITY-REPORT.md
- 2026-06-11 ~22:15 — quality-verifier LANDING PAGE REALIGNMENT (user directive) —
  lobby had drifted from reality: species cards + WEAPON row + tribe footer showed
  in EVOLUTION mode (canon: ladder dictates everything, FFA). lobby.ts renderTitle/
  buildCustomize now mode-aware (evolution = ladder strip + FFA footer, no species/
  weapon pickers); EVOLUTION tag → "FFA · BOTS FILL TO 12"; index.html meta/og now
  cover both modes; #intro controls line adds C crouch/LMB attack/H help (keys
  verified). Char-preview realistic avatar confirmed working (c47b113 fixed it).
  Hunt mode unchanged; evolution boots clean from edited lobby @ 92 fps. tsc clean.
  INTEGRATOR-3 NOTE: lobby.ts edits localized to MODES tag + renderTitle species
  block/footer + buildCustomize weapon gate. Evidence: verification/quality/
  after-landing-{hunt,evolution}.png + after-evolution-boot.png + QUALITY-REPORT.md

## Fleet round 5 (2026-06-11 ~22:30) — MAX FAN-OUT, no more serializing on gates
7 agents launched simultaneously (ownership partitioned):
- integrator-3: main/wiring/engine/hud-additive/lobby-mode-select/remote-avatar — wires
  atmosphere, water/debris/camp, RealisticAvatar swap, guide+compass markers, blood,
  FULL EVOLUTION MODE (lobby card, bots, evo-hud, species-feel, PvP hit-test).
- net-gaps: protocol/sync/session — shared hunger/meat/scores, butcher dedup, remote hp
  on wire, evolution net surface (evolve/demote/win events, HitMsg targetPlayerId).
- quality-verifier: browser, world tunables — COLD STEPPE color story (kill the tan),
  16-experiment budget, QUALITY-REPORT.md.
- animal-look: mammoth/deer/wolf visual upgrade (fur palettes, EYES, pelage, ruffs).
- audio-polish: wolf/deer/ice/bow/melee/butcher sounds.
- bundle-shell: 3.35MB→≤1.5MB gz chunking, favicon, meta/OG, loading screen.
- e2e-tests: puppeteer harness on :5377 (boot/solo/animals/movement/2-tab party/evolution).
Committed this round: 73ab852 weapons arsenal, a5ba905 species-feel+bots, 4a90c5e blood,
1df1424 species-morph, ec57dfc terrain pass, 7e59972 spawn discoverability.
After fleet lands: orchestrator smoke test in browser → deploy → user replay.

## audio-polish (2026-06-11, fleet round 5)
DONE. 13 new one-shots (wolfGrowl/wolfBark/biteSnap/deerSnort/iceCreak/iceCrack/
bowDraw/bowLoose/arrowWhoosh/meleeWhoosh/clubThud/punch/boneCrunch — all positional
+ per-name minGap rate limits), 3 per-frame loops (gallopLoop 4-beat hooves,
mammothIdleLoop breath bed <30m, iceAmbient random creak scheduler), evolveSting now
layers a choir riser, squelch retuned wetter, win/lose saw→triangle. New files:
src/core/audio-synth2.ts, src/core/audio-loops.ts; demo buttons added to /audio.html.
Wiring map: INTEGRATION-AUDIOPOLISH.md. tsc: 0 errors in audio files (pre-existing
main.ts/net-sync.ts errors are other owners'). Ear-verification still pending (no
audio out for agents). audio.ts 343 / audio-synth.ts 321 lines — over the 300 budget;
next refactor: split SOUNDS table into audio-defs.ts.
