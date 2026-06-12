# Primal Hunt — Build Plan

Hyper-realistic browser multiplayer caveman hunting game. Ice-age steppe, tribes of
Homo sapiens and Neanderthals hunt woolly mammoths together (co-op) or as rival tribes.

## Architecture (locked 2026-06-11)

- **Rendering**: Three.js, fully procedural (terrain, vegetation, animals, weather).
  No game engine, no downloaded assets — custom geometry + shaders for realism.
- **Multiplayer**: Trystero (WebRTC P2P, joinRoom via public trackers). Host-authoritative:
  host simulates animals/AI, broadcasts snapshots @ 15Hz; clients send inputs, interpolate.
  Room codes for party play (2-8 players). Solo works offline (player is host).
- **Build/Deploy**: Vite + TypeScript, static output → Vercel (BSLV personal team).
- **Realism levers**: ACES tone mapping, cascaded-feel 4k shadow map, atmospheric sky +
  fog, PBR materials, instanced vegetation w/ wind, particle blood/snow/breath, skeletal
  procedural animal animation, positional audio.

## Phases

- **P0 Foundation** — scaffold, engine loop, terrain heightfield, sky/sun/fog,
  first-person movement, instanced vegetation. Exit: walkable world @60fps, deployed preview.
- **P1 World realism** — texture splatting (generated canvases), grass w/ wind shader,
  rivers/frozen lake, snow drifts, day-night cycle, weather (snowfall), distant mountains.
- **P2 Animals** — procedural woolly mammoth (hierarchical bones, fur shells), herd AI
  (graze/flee/charge), deer + wolf. Exit: living herd of ≥6 mammoths.
- **P3 Hunting** — spear throw (ballistics, sticking), hit zones, mammoth aggro/charge/
  trample, health, kill → butcher → meat. Particles: blood, dust. Player damage/death/respawn.
- **P4 Avatars** — procedural caveman body (sapiens lean / neanderthal stocky), visible
  arms+spear in FP, full body in third person for other players, walk/run/throw anims.
- **P5 Multiplayer** — Trystero rooms, lobby UI (name, species, room code, team select),
  input/state sync, interpolation, host migration not required (host quits = round ends).
- **P6 Game loop** — round structure: tribe hunger meter, hunt objectives, score, win
  conditions (co-op: feed tribe before blizzard; versus: most meat). HUD, kill feed.
- **P7 Polish** — positional audio (synth'd: wind, footsteps, mammoth trumpet, hits),
  post-processing, perf pass to rubric targets, title screen.
- **P8 Verify + Ship** — verifier subagents (screenshots desktop, gameplay e2e), fix
  findings, production deploy to Vercel BSLV, README.

## Subagent strategy (from loop research)

- Parallelize INDEPENDENT subsystems only (e.g. P2 mammoth model ∥ P1 weather).
- Verifier agents are separate from builder agents — builders never grade themselves.
- Each phase exits via RUBRIC.md checks + screenshot evidence in verification/.
- Memory: PROGRESS.md (state + next step), FACTS.md (verified technical facts only).
  Read both at every loop iteration start. Update both before iteration end.
