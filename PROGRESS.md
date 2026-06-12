# PROGRESS — read me first every iteration

**Current phase:** quality quadruple-down + evolution mode fan-out + GAME FEEL pass
**Last update:** 2026-06-12

## REALISM Wave-6 CONTACT SHADOWS (2026-06-12, grounding agent) — DONE (uncommitted, NOT wired)
Soft AO contact-shadow blob under avatar feet so hominins read as standing ON the
ground, not floating. NEW src/entities/avatar-grounding.ts (147 lines): `ContactShadow`
= a flat radial-gradient decal quad (procedural canvas: dark centre → transparent edge),
dark MeshBasicMaterial multiply, depthWrite false, polygonOffset(-2,-2) + 0.012m lift
(beats terrain z-fight), toneMapped false. API: `new ContactShadow(scene)` +
`place(x, groundY, z, feetY?, opacity?)` per frame under the feet; fades on jump (feetY
above groundY, FADE_START 0.18m→END 1.6m). ONE gradient texture SHARED across all
instances (refcounted); each instance a cheap 2-tri quad + thin material (opacity
animates per-avatar). COSMETIC + LOCAL: no sim/net/collision touch, MP-safe.
- Harness: grounding.html + src/dev/grounding-demo.ts (LEFT no-shadow floats / RIGHT
  ContactShadow grounded; ?nosun isolates the contact cue; [J] jump-fade). Shoot:
  tests/shot-grounding.ts (:5403, fresh page per URL).
- VERIFY: tsc clean (avatar-grounding.ts + grounding-demo.ts), bun tests/e2e.ts 24/24
  (dev-only files, not imported by main.ts yet), 123 fps @1280x800. Evidence:
  verification/realism/wave6-grounding/ (isolated-floating-vs-grounded = the money A/B,
  feet-closeup, split-grounded-vs-floating, jump-shadow-fade).
- WIRING NOT APPLIED — INTEGRATION-grounding.md has exact main.ts lines for (1) local TP
  body (thirdPerson.enabled block, feet = body.group.position + terrain.height) and (2)
  remotes/bots (per-remote ContactShadow placed under r.avatar.group feet). Bots ride the
  remotes path → covered for free. Left staged, not committed.
- NOTE: demo logs `applyEyes is not defined` on a cold in-page reload — concurrent
  avatar-pipeline WIP in realistic-avatar/garments, NOT this module (avatars render fine
  on fresh page loads; shadow unaffected).

## FAUNA VISUAL-FIDELITY pass (2026-06-12, fauna-fidelity agent) — DONE (uncommitted)
Killed the "primitive-shape toys" read on all 5 procedural quadrupeds (geometry +
materials only; gait/death pivot structure FROZEN — only stations/child-meshes under
the existing body/neck/head/leg groups changed, so the motion agent's poses still drive).
- MEGALOCEROS antlers (the hero icon) rebuilt: were 2 horizontal ping-pong paddles
  facing up/out → beam sweeps OUT+BACK (−z), broad raked-back palmate shovels with
  curved finger-tines fanning off the trailing edge. Majestic from side AND front.
  Body: shoulder HUMP + sloped back + swollen haunch added to torso loft (was an egg),
  soft dark dorsal mantle, two-tone belly/rump, throat ruff.
- WOLF: rewrote shared addRuff (was a speckly cauliflower ball → dense hanging vertical
  strands, tighter shells, gentle alphaTest ramp, per-shell sag) = thick mane + shoulder
  cape; bushier brush tail. deer/bison ruffs benefit from the same fix.
- SNOW HARE: was DARK BROWN (missing vertex-color attr → near-black under the coat's
  vertexColors material). Baked white+grey-undertone, black ear tips, pink nose, bigger
  dark eyes, compact crouch → cute white winter hare.
- SHARED: makeCoat onBeforeCompile value-bands by world-up (under-volumes darker, top
  lifted) + warm fresnel rim + cool snow-dust on up-faces. Per-vertex, no new uniforms,
  shared compiled program (faunaCoat key) → instancing-safe.
- TRIS cut 41-42%: deer 10154→5920, wolf 7702→4558, bison 8226→4810, hare 2484
  (loft/ruff/leg resolutions trimmed; smooth lofted bodies are the floor above 4k).
- VERIFY: tsc clean (owned files), bun tests/e2e.ts 24/24 (animals deer-kind 26/bison 5/
  hares 5/wolves 4, MP m0-divergence 0.1m = WIRE INTACT, 82/83 fps MP, 120 solo). Death
  gallery (fauna-aaa-verify.ts) confirms all 4 still buckle+roll onto flank, deer antler
  palm/fingers fold to rest on ground. Evidence: verification/fauna-look/ (CONTACT-SHEET.md
  + before/ + after/ hero·side·front·lineup per species). New harness: tests/fauna-look-shot.ts
  (:5407) + __fauna.cam()/.tris() hooks in fauna-demo.ts.

## RAVEN VISUAL FIDELITY pass (2026-06-12, raven-polish agent) — DONE (uncommitted)
Killed the "minimal quads/Vs" raven read. `src/entities/scavengers.ts` (582 lines,
only file touched — no new files). New `buildRavenGeo()` (~165 tris):
- Body: flattened hex-prism fuselage (4 rings, nose + tail caps)
- Bill: 4-sided stub extending forward-down (stout heavy-bill silhouette)
- Wings (×2): 3-panel cambered strip + 5 cascading primary-feather triangles at tip
  → fingered wingtip read characteristic of corvids
- Tail: 3-layer fan spread to blunt wedge point (raven diamond tail vs crow)
New `buildRavenMaterial()`: MeshStandardMaterial + `onBeforeCompile` shader patch:
- Base: near-black warm #111318 (never pure black per ART-DIRECTION)
- Dorsal sheen: top-surface N·Up dot → +#2f3f52 cool steel-blue (iridescent)
- Rim: pow(1-|viewNorm·N|, 3.2) × #384060 at grazing angles (not pure-environment)
Glide-flap-flap-glide rhythm: GLIDE_DUR=1.9s (wings ease to +5° dihedral) →
BURST (FLAP_BEATS=2 flaps × 0.22s each, asymmetric down/up-stroke 55/45%)
→ repeat. Bird-to-bird stagger via seed-based `cycleT` offset.
Banking: roll = atan(rate²×ring / g) (centripetal bank formula) clamped ±35°.
Altitude wander: per-bird low-freq sine (freq 0.31 Hz, amp 1.2-3.0m).
Dive-and-rise: when over a carcass, 1.8% chance/s to stoop DIVE_DOWN=4.2m then
rise back (smooth easeInOut transitions, DIVE_SPEED=0.4, RISE_SPEED=0.12).
Ground-hop: birds[0..1] land near carcass when player >20m away; flush off <8m.
VERIFY: tsc clean (scavengers.ts, no project errors introduced), vite build clean
(335ms). e2e 18/18 core + evolution + MP pass (6 one-click-party-url tests fail —
pre-existing, confirmed in previous runs, not from scavengers). Evidence:
verification/raven-look/circling-flock-wide.png + single-raven-close.png +
bank-turn-close.png. Silhouettes read as ravens at distance; banking + stagger
clearly visible; no pure black (material sheen confirmed).


## STAGED MAMMOTH DEATH pass (2026-06-12, creature-death animator) — DONE (uncommitted)
Killed the "barely tips 0.45rad" carcass. New src/entities/mammoth-death.ts (106 lines):
foldDeath() drives a 5-stage AAA collapse DETERMINISTIC from deadT alone —
STAGGER(0-0.7 lurch+head-drop) → BUCKLE(0.7-1.4 front legs fold, body pitches down,
hind give) → TOPPLE(1.4-2.4 roll to ~87° + small drop so barrel rests ON ground —
group origin=feet, roll around pivot does most of the seating) → IMPACT(@2.05 dust
burst + thud) → SETTLE(2.4-3.2 bounce overshoot then still). Mired variant: roll
damped 0.32×, no rest-drop (sinkDead keeps the ice-hole y), but full buckle/flop.
- mammoth.ts: new setDeathStage() poses legs (buckle then limp splay — down-side tucks,
  up-side relaxes out), trunk goes LIMP w/ momentum lag + droop + dying wobble, head
  lolls to the SIDE as it rolls (no face-plant), ears/tail slacken, wound darkens.
  update() early-returns when `dead` (gait frozen, fur time only).
- herd.ts applyDead(m,i,dt) now routes foldDeath; per-member DeathState (lazy on death,
  roll side from member identity → host+guest agree); deathMoving[] captured BEFORE
  speed→0 in takeDamage AND applyWire (guest mirror). NEW herd.onDeathBeat(cb) LOCAL
  channel (like onFootfall/onIce — derived from deadT, NEVER the net GameEvent stream):
  'bellow' on stagger, 'impact' on contact. IMPACT raises 2-3 heavy puffs along the body
  line + ONE heavy footfall event → reuses main.ts's existing onFootfall camera-shake.
- main.ts onDeathBeat → audio.play('death') bellow / 'stomp'+'boneCrunch' thud
  (all existing GameAudio names, NO new synths). WIRE FORMAT UNTOUCHED (7-tuple frozen).
- mammoth-demo.ts: ?pose=death (+ ?t= scrub, ?moving=0). VERIFY: tests/verify-mammoth-death.ts
  (6-frame collapse + beat determinism) PASS; tests/verify-death-ingame.ts (:5405 live kill
  via __ph.herd.takeDamage + deterministic-pose guard: same deadT seed → identical
  rotation/pos byte-for-byte) PASS. bun tests/e2e.ts ALL GREEN on retry (animals 7 mammoths,
  MP m0-divergence 0.1m = WIRE INTACT, evo-party 11/11, 120fps). tsc+build clean (my files).
  Evidence: verification/mammoth-death/{1-stagger..6-still}.png + ingame-*.png. PERF FREEZE
  honored: pose math + pooled puffs only, zero new geometry/materials/lights.

## ⚠️ TWO-CHAT COORDINATION ACTIVE (2026-06-11 ~22:45)
Two /loop sessions run in parallel. **Read COORDINATION.md before any work.**
Chat A (bc8a2623) = builder, owns all src/. Chat B (60101773) = verifier+deploy+
creative director, owns verification/loop2/ + Vercel deploys, touches no src/.

## FAUNA AAA life & death pass (2026-06-12, fauna animator) — DONE (uncommitted)
Killed the "shit animations, animals don't fall when they die" verdict. Root bug: old
quadruped.ts `carcassStep` was a 1.25-rad roll at STANDING height — deer/wolves/hares
never buckled or dropped. Now they collapse and lie on the ground.
- NEW src/entities/quadruped-gait.ts (112 lines): shared DeathPosable interface +
  `carcassFall` (buckle envelope → legs fold, body rolls ~77° onto flank, group y SET
  absolutely to baseY-settle [not decremented → no underground sink], momentum slide +
  forward pitch if killed at speed, 2 diminishing leg-kick throes) + `applyFlinch`/
  `startFlinch` (local hit-reaction). All temps hoisted, zero per-frame alloc.
- Critter gained `flinchT` + `deathMomentum` — LOCAL-ONLY, never serialized (wire 7-tuple
  FROZEN; guests re-derive flinch from hp-drop + momentum from last wire speed in applyWire).
- GAITS upgraded per species (pose math only): DEER walk→trot→GALLOP w/ suspension rise +
  neck/antler counter-sway + graze head-dip; WOLF walk→LOPE w/ spine flex (back arches/
  extends, torso.z stretch) + low stalk head; HARE BOUND (hind pair together, arc hop, ears
  flatten at speed, sit-up scan idle). Bison kept base gait + got flinch/death.
- Deer/Wolf/SnowHare/SteppeBison each implement poseDeath()+poseFlinch(). fauna.ts routes
  all 5 carcass sites through carcassFall via `fall()`/`bodyOf()`/`dropKind()` helpers;
  flinch applied after each species update() (host live, wolf live, guest applyWire).
  takeDamage/wolfBitesDeer latch deathMomentum + startFlinch on non-lethal hits.
- VERIFY: tsc clean, vite build clean. `bun tests/e2e.ts` = 24/24 (animals deer-kind 26/
  bison 5/hares 5/wolves 4, snow-hares 5/≥5, multiplayer m0-divergence 0.0m = WIRE INTACT).
  120 fps solo / 71-75 fps MP. Evidence: verification/fauna-aaa/ (CONTACT-SHEET.md +
  gait walk/trot/gallop, flinch, 4-frame death buckle→drop→kick→still). Harness:
  tests/fauna-aaa-verify.ts (:5406, static-build to dodge concurrent-agent HMR resets) +
  tests/fauna-build.config.ts (throwaway, adds fauna.html as build input).
- NOTE: wolf.ts 403 / bison 376 / deer 350 over the 300 guideline (wolf/bison already over
  pre-pass; gait+death are species-cohesive, shared math already extracted to
  quadruped-gait.ts). fauna-demo.ts rewritten to a 4-up pose/gait/death control harness.

## FULL HUNT ARSENAL pass (2026-06-11 night, arsenal builder) — DONE (uncommitted, LIVE)
- Hunt was 3 weapons in the lobby; WeaponSystem already had 9. Now THE HUNT exposes
  **8 switchable weapons** (Digit1-8 + mousewheel): spear, atlatl, sling, club, rock,
  kylie (throwingStick), woodenSpear, **bow** (builder judgment: bow FP read is the
  strongest of all — shipped). SLOTS in weapon-meshes.ts widened 4→8; switching is
  <0.3s with a centred weapon-name flash + mousewheel cycle (cycleSlot, 40px/notch).
- HUD (playtest #5): persistent faint dot reticle when locked → tighter reticle on aim
  → gold draw-ring on bow draw → red empty-warn. NEW equipped-weapon name + truthful
  ammo (pips / ∞ / MELEE) bottom-right. All additive to .ph-hud-cross — hitmarker
  states untouched. HUD **auto-binds** to WeaponSystem via registerWeaponHud (zero
  main.ts wiring needed); legacy .ph-hud-pip session-spear path UNTOUCHED so the throw
  e2e (3→2) stays green (new ammo is a separate .ph-hud-apip element).
- Lobby weapon row: 5 iconic starting cards (spear/atlatl/sling/CLUB/BOW) same card
  style + two-word flavor; "ALL WEAPONS SWITCHABLE IN-GAME — 1-7 / WHEEL" hint. club/bow
  start rides Session.startWeapon (lobby-local, full WeaponKind); wire `loadout` stays
  protocol-safe (spear/atlatl/sling) via WIRE_LOADOUT map — protocol.ts UNTOUCHED.
- Verified: tests/verify-hunt-arsenal.ts **40/40** (equip + HUD name/ammo truth +
  reticle states + ammo-pip drop, all 8 weapons, real boot), tests/e2e.ts **8/8**
  (throw 3→2 preserved). tsc owned-files + tests CLEAN, vite build CLEAN. Evidence:
  verification/hunt-arsenal/ (CONTACT-SHEET.png 8-up + per-weapon 3 frames + bow draw).
- ASKS in INTEGRATION-arsenal.md: (1) main.ts 1-line `configure({current: self.startWeapon})`
  to honor club/bow start (else they're key-reachable but not spawn-equipped);
  (2) main.ts onHitAny wiring if kylie/woodSpear/bow should DAMAGE animals in hunt
  (today they fire only onHitAny, not legacy onHit → no hunt damage yet — spear/atlatl/
  sling/rock remain the killers); (3) fp-rig atlatl carry-pose tweak (mesh is distinct,
  carry pose overlaps spear); (4) Tier-2 bolas+torch full next-wave spec (deferred,
  needs animal-owner slow()/repel() hooks).


## MAMMOTH PRESENCE pass (2026-06-11 night, creature-designer) — DONE (uncommitted)
- Fixed "invisible at 170m": fur palette = warm dark-umber (near detail) + NEW fragment
  shader silhouette darkening past 45m (far = near-black cool mass on snow). Split jobs:
  palette=close, shader=far. New `fur.setCamera()` (uCam uniform) + `herd.setCamera()`.
- Weight in motion: 4-beat lateral-sequence walk (LH→LF→RH→RF), body roll/pitch per step,
  head sway LEADS + trunk momentum LAGS, idle ear flaps, tail. Slow cadence (0.42-1.04Hz).
- NEW src/entities/mammoth-gait.ts: FootfallPuffs (snow/dust per foot-plant, pooled) +
  BreathVapor (trunk-tip vapor jets, faster when winded, own whiter texture, depthTest off).
- NEW `footfall` herd event on a SEPARATE callback (`herd.onFootfall`) — NEVER touches the
  net GameEvent stream. {memberIndex,x,z,heavy}. Orchestrator wires audio stomp + cam shake;
  local puff already done by me. Range-culled to ~60m of camera.
- States (visual layer, reads existing FSM mode): wounded=right-side limp + dark matted
  flank patch; charge=head low/tusks forward/hunched/dust; alert=ears up + head turn to threat.
- Verified: tests/verify-mammoth-demo.ts (controlled poses) + verify-mammoth-presence.ts
  (in-game, 639 footfall events fired, 163 heavy). `bun tests/e2e.ts` = 8/8 GREEN (animals
  7/≥6, MP m0-divergence 0.1m = WIRE INTACT, evo-party 11). tsc clean for my files. 87-120 fps.
  Evidence: verification/mammoth-presence/*.png. Wiring asks: INTEGRATION-presence.md
  (footfall contract + herd.setCamera one-liner + cam-shake ask). NOT yet wired into main.ts.

## GRASS-WIND pass (2026-06-11 night, grass-ground agent) — DONE (uncommitted)
- Owned files only: grass.ts (WIND_STRENGTH 0.45→1.0, fade 50/65→44/60) +
  grass-shader.ts rewrite (two-speed traveling gust waves, multi-freq sway,
  makeColorPatchTexture 5-20m straw/sage/frost patches, frost tips pow(vT,4)*0.45,
  near-camera 30% shorter <9m, dissolve scales height+width — no spiky horizon).
- VERIFIED on static build :5386 (vite preview — vite dev HMR from concurrent
  agents kills mid-shot, use preview): 100-120 fps, tsc + build clean, wind
  QUANTIFIED via pixel diff: 33.1% of grass-region pixels changed across 2s
  (mean RGB delta 41.4) — static field would be ~0%. Evidence:
  verification/grass-wind/{before,after}/ + QUALITY-REPORT.md "grass-wind pass".
- Known non-mine boot flake: fp-rig.ts buildArm crash (arm.wristWrapPos undefined)
  intermittently kills bootGame; mammoth-fur.ts uCam shader error logs at boot.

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

## WORLD STORIES DONE (2026-06-11, world-stories agent) — uncommitted, additive
Three emergent moments built into the fauna/sky layer (GAME-DESIGN §3). All additive,
tsc clean (0 project errors), build clean, e2e 8/8 (animals green deer=9/wolves=4), 120fps.
- WOLVES STEAL THE KILL (fauna.ts + wolf.ts): pack converges on any carcass within
  120m (player's kill OR their own), rings it, darts in, tears a red meat chunk
  (makeMeatChunk prop in the jaws), drags it to the den. DEFENDED carcass (player <10m
  + facing) → hesitate at 11m bristle ring + retreat-circle. NEW FaunaEvent 'meatSteal'
  {wolfId,carcass,x,z} — carcass = orchestrator butcher key. STEAL/CARRY wolf modes.
- RAVENS (NEW scavengers.ts): 5 instanced low-poly Vs (~1 draw call) wheel over the
  nearest carcass else the densest live herd within 400m. Bank/flap, onCaw hook (60m).
  SELF-REGISTERED from Fauna (fauna.scavengers) — zero main.ts wiring. Guest = host-only.
- AURORA (sky.ts additive): teal-green curtain + magenta fringe, additive-blended low
  intensity (0.58) so it reads at the dim horizon, never fights the day sun. RARE EVENT
  (enableAurora seeded ~5%/round or force=true), quality-gated. Grading agent's
  sun/fog/PMREM untouched.
- INTEGRATION-stories.md: event contracts (meatSteal mis-route fix needed in wiring.ts
  ternary + sync.ts + protocol.ts GameEvent), aurora main.ts 2-line hook, caw audio ask.
- Evidence: verification/world-stories/{wolves-converge,meat-drag,ravens,aurora}.png
  (all read instantly). Harness: bun tests/stories-verify.ts (:5396, stories.html).
- Note: fauna.ts 363 / wolf.ts 369 now over 300-line guideline (were 288/289).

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

## herd-driving (2026-06-11, signature-mechanic) — DONE (uncommitted)
THE SIGNATURE MECHANIC (GAME-DESIGN §2): drive the herd. Two systems.
1. STEERABLE FEAR — fleeing mammoths run a fear-weighted SUM of away-vectors from all
   nearby threats, weighted by per-threat fear01 (torch 1.0 / sprint 0.6 / walk 0.3 /
   crouch 0.1). Two angles = a controllable drive lane. Default-equivalence: no fear01
   present → legacy nearest-only away-vector (byte-identical). FaunaThreat.fear01 added.
2. FROZEN LAKE (NEW src/entities/ice-trap.ts) — drive a MAMMOTH (mass gate) onto thick
   ice → staged crack (creak ~0s + decal, crack ~1.5s, BREAKTHROUGH ~3.5s) → MIRED:
   chest-deep, stationary, thrashing, 2.5× damage, +50% mired-kill meat. Struggles out
   ~20s if not killed. Human never breaks ice. Events on a LOCAL channel (herd.onIce),
   never the net stream — wire stays the frozen 7-tuple; guests re-derive mired from
   speed≈0 on a thick-ice zone in applyWire. Mired meat is host-authoritative (sync.yieldFor).
Files: ice-trap.ts (NEW), animal-state.ts (fearVector + Member.mired), herd.ts (trap +
steering + mired pin + onIce/wasMiredKill + guest derive + dev hooks), quadruped.ts
(FaunaThreat.fear01), sync.ts (yieldFor +50%), main.ts (ICE_ZONES + scariness() + onIce
audio), wiring.ts (+50% butcher), guide.ts (mammothMired tip).
VERIFY: tsc clean, vite build clean, e2e 8/8 (MP m0-divergence 0.1m, 109-120fps).
verify-herd-driving.ts → breakthrough isMired=true, mired dmg 10→25hp (2.5×), steerable
fear WEST-threat 90° vs EAST-threat -91° = Δ179° flip. Screens: verification/herd-driving/.
Asks in INTEGRATION-driving.md: water.ts export ICE_BASINS (Chat B); torch→fear01=1.0
(arsenal); "DRIVE THEM TO THE ICE" proximity hint (guide owner). TRIBE-BOT PINCER = design
only (§7, ~120-line src/game/tribe-bot.ts reusing bot-brain + snapshot players source).

## INTEGRATOR-4 — feast/stories/arsenal/driving wiring landed (2026-06-12)
Applied all documented orchestrator-lane asks into main.ts/wiring.ts/sync.ts/protocol.ts/
hud.ts/ship.ts. FEAST: HUD bar relabel TRIBE FEAST + is-tier amber glow (was is-low red),
WELL-FED pill (hud.setWellFed) + per-frame buff hooks (setSpeedMul/StaminaRegenMul/
ThrowPowerMul via MulSink optional-structural cast — no-op until controls/weapons add the
setters), feastTier celebration (trumpet sting + tier toast; audio owner's feastCheer is the
ideal), saga signals (noteThrow/noteHit/noteKill), SagaCard mounted on roundEnd in main.ts
(replaces wiring's hud.showRoundEnd), toast copy → 'FEED THE FIRE — Q BUILDS THE FEAST'.
MEATSTEAL: wiring faunaEvent ternary + gameEvent case (grantRemoteButcher(key,0,max) burns a
butcher slot, 'WOLVES TOOK MEAT' toast, wolfBark), sync.ts HostSync forwarding branch,
protocol.ts additive GameEvent 'meatSteal' variant (guests tolerate). ARSENAL: onHitAny hunt
damage for stick/woodenSpear/arrow (NEW_DAMAGE table, arrow ×(0.5+0.5*power) draw scaling) via
shared applyAnimalHit helper; startWeapon threaded through bootGame → weapons.configure (true
club/bow start). ICE_BASINS imported from water.ts (replaces mirrored ICE_ZONES const). TORCH
fear01: SKIPPED (no torch weapon shipped — grep weapons.ts/weapon-meshes.ts empty); sprint0.6/
walk0.3/crouch0.1 scariness() already wired. SHIP GAUNTLET regex: perf-bench emits JSON not the
markdown table — old /SPAWN[^\n]*p5/ never matched (gate was fake/silent no-op); now JSON.parse
fpsBySegment.SPAWN.p5 + multiline-safe regex fallback (proved: old=NULL, new=111).
VERIFY: tsc --noEmit clean (whole project), vite build clean, e2e 8/8 (no stale assertions —
none referenced hunger/feed/toast). Screens: verification/integrator-4/ (hud-feast, -top,
-wellfed, -weapon, saga-card → LEGENDARY FEAST + PLAY AGAIN). Harness: tests/shot-integrator4.ts.

---
REALISM Wave-3 HAIR/BEARD overhaul (garments.ts addHairMass+addBeard, garment-geo.ts,
garment-textures.ts). Replaced the smooth lumpy crown DOME + cone curtain (read as a brown
helmet/bowl-cut) with a CLUSTER of ~23 overlapping bent matted LOCKS radiating off the crown
and hanging down the back + sides at varied length/thickness/angle (clumped greasy dreads, not
a shell). New garment-geo helpers: hairLock (curved tapered jagged strand), hairCluster (merges
N locks → 1 draw call), hairLockSpecs (crown ring seeds, front-arc suppressed so eyes stay
clear), beardLockSpecs (jaw chin-strap of clumped strands below the mouth), HAIR_WILD per-species
(afarensis 1 wild/full/coarse … sapiens 0.22 tamer). New garment-textures hairTexture/hairMat:
coarse DIRECTIONAL strand+clump source → hard anisotropic-ish normal (repeat 1×2.2) so locks
catch a sheen down their length. GLASSES-SAFE: kept the raised+back crown anchor (0,0.082,-0.072);
no lock root sits in the front-center arc and front-side locks hang straight DOWN, so the
forehead/eyes stay clear (verified front + 3/4 on 3 species — eyes clear). Per-file tsc clean,
24/24 e2e, 120 fps @1280x800. Before/after: verification/realism/wave3-hair/. Harness:
tests/shoot-hair.ts. Left staged, not committed.
