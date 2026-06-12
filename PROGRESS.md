# PROGRESS — read me first every iteration

**Current phase:** P1 tuning + P2/P3/P4 building in parallel
**Last update:** 2026-06-11 ~19:45 (iteration 3)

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
- 2026-06-11 — P0 — verification/p0/spawn-view.png, 120fps, build 139kB gz
- 2026-06-11 — postfx in — verification/p1/postfx-only.png, 120fps
- 2026-06-11 — full stack untuned — verification/p1/full-stack-spawn.png, 120fps,
  defects listed above
- 2026-06-11 — lobby UI — verification/p5/lobby.png (species cards, party buttons render)
- 2026-06-11 — animal net-sync built — src/net/sync.ts (HostSync/GuestSync/WireBuffer),
  `hit` channel + HitMsg in room/protocol, herd.applyWire ("guest-mode net apply"),
  exact main.ts wiring in INTEGRATION-SYNC.md. tsc clean. main.ts wiring NOT yet
  applied (integrator-owned) — guests' animals stay frozen until §1–5 of that doc land.

## Human flags
(none)
