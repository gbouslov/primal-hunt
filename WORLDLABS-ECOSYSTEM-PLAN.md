# World Labs + Ecosystem Plan

Status: direction brief, 2026-06-12. This is the plan for turning Primal Hunt from
"one mammoth arena" into a believable prehistoric world without breaking the current
gameplay, multiplayer, or perf gates.

## Current Reality

The game is not mammoths-only, but the first read is still mammoth-centric.

Already present:
- Mammoth herd: main drive/combat/butcher loop.
- Red deer: normal prey plus a rare stampede beat.
- Snow hares: first-minute small prey.
- Wolves: pack predators, player harassers, carcass thieves, rout behavior.
- Ravens/scavengers: carcass/world-information ambience.
- Tribe-mates, five hominin forms, Evolution rivals/bots.
- One deterministic glacial steppe: camp, ice basins, mountains, grass, trees,
  mist/clouds/weather, aurora, debris, mammoth graveyard/lone tusk.

The issue is presentation and ecological breadth: players should immediately feel
like they are in a living Ice Age biome, not a single arena with a mammoth herd.

## Product North Star

Make every hunt feel like a BBC prehistoric survival sequence that became a party
game:

1. You spawn into a readable ecological scene.
2. Different animals are doing different things before you touch anything.
3. Predators, scavengers, prey, herd giants, and weather create pressure.
4. The best moments become saga/share/party invitations.
5. The world looks far more realistic, but gameplay remains deterministic and fast.

## World Labs Verdict

World Labs is viable for realism, but not as the authoritative game simulation.
Use it as an offline/generated realism layer.

Useful facts from official docs:
- The World API can generate explorable 3D worlds from text, images, panoramas,
  multi-view inputs, and video.
- Generation starts with `POST /marble/v1/worlds:generate` and returns a long-running
  operation; poll `/marble/v1/operations/{operation_id}` until `done=true`.
- Completed worlds expose `assets.splats.spz_urls` at 100k, 500k, and full resolution,
  `assets.mesh.collider_mesh_url`, and `assets.imagery.pano_url`.
- Generation typically takes about five minutes.
- World outputs use arbitrary units; `semantics_metadata.metric_scale_factor` and
  `ground_plane_offset` convert into metric, ground-aligned space.
- Models: `marble-1.1` fixed-cost standard, `marble-1.1-plus` larger/better outdoor
  worlds with variable extra credits, and draft for cheap prompt exploration.
- Pricing is credit-based: API credits are separate from Marble app credits; $1 buys
  1,250 credits, `marble-1.1` is 1,500 credits, and `marble-1.1-plus` is 1,500 base
  plus 0-1,500 variable world-generation credits.

Sources:
- https://www.worldlabs.ai/blog/announcing-the-world-api
- https://docs.worldlabs.ai/api
- https://docs.worldlabs.ai/api/reference/worlds/generate
- https://docs.worldlabs.ai/api/reference/operations/get
- https://docs.worldlabs.ai/api/pricing
- https://docs.worldlabs.ai/api/faq
- https://docs.worldlabs.ai/marble/models

X research note: the configured xAI account currently returns 403 permission-denied
because the team has hit credits/monthly spend. Use official docs + web fallback until
xAI credits are restored.

## Architecture

Keep two layers:

1. Authoritative gameplay layer
   - Current `Terrain.height/slope`, `MammothHerd`, `Fauna`, `HuntSession`, `NetRoom`,
     hit tests, and AI stay deterministic.
   - Multiplayer continues to sync compact gameplay state, not splat/world state.
   - Animal spawn logic remains authored and testable.

2. Generated realism layer
   - World Labs assets become visual/landmark/biome shells.
   - Render splats as background/near-landmark environments, never as the only source
     of collision or gameplay truth in V1.
   - Collider meshes can inform authoring/nav masks later, but do not replace the
     analytic terrain until verified.
   - Use the World Labs pano URL for share cards/loading backgrounds/biome previews
     even before real-time splat rendering ships.

## First Technical Prototype

Build a separate dev route, not the main hunt:

Route:
- `src/dev/worldlabs-demo.ts`
- served from a Vite HTML entry or dev-only query similar to existing demo files.

Assets:
- `public/assets/worldlabs/<slug>/world.json`
- `public/assets/worldlabs/<slug>/scene-100k.spz`
- `public/assets/worldlabs/<slug>/scene-500k.spz`
- `public/assets/worldlabs/<slug>/collider.glb`
- `public/assets/worldlabs/<slug>/pano.jpg`
- `public/assets/worldlabs/<slug>/README.md` with prompt, world id, model, cost,
  license/terms note, metric scale, and source URLs.

Prototype gates:
- 100k splat loads at 1280x800 and mobile viewport with no blank canvas.
- Camera can walk a 40m loop.
- Collider mesh can be displayed/debugged or hidden.
- FPS stays above the current movement floor.
- Screenshot proof: spawn view, 20m forward, side view, mobile view.

Only after that:
- Try one generated "hunt ground" as an optional background shell in the real game.
- Keep current terrain hidden or blended only after visual alignment is proven.

## World Labs Prompt Batch

Official prompting guidance:
- Text prompts are capped at 2,000 characters and should describe a location, not a
  gameplay system.
- Inputs work best when the model can infer clear spatial structure: ground planes,
  depth, foreground/midground/background, readable lighting, and multiple physical
  elements.
- Avoid making humans or animals the main generated subject. Marble's docs say
  characters, humans, and animals are not well supported yet for image-world
  generation. Use tracks, bones, trampled grass, carcass remains, perches, distant
  silhouettes, and habitat evidence instead; keep actual animals as deterministic
  Three.js gameplay entities.
- Chisel is the best fit for our use case: block the hunt ground first, place the
  panorama camera at first-person height, then prompt Marble to conform to that
  coarse 3D layout.

Start with four hunt grounds, each designed around a viral mechanic:

1. Mammoth River Crossing
   Prompt: late Pleistocene river crossing at blue winter dusk, trampled mud bank,
   broken ice shelves, mammoth tracks, low mist over water, sparse steppe grass,
   distant pine line, no modern objects, cinematic amber firelight from a small
   human camp beyond the ridge.
   Gameplay use: drive mammoths through ice/mud bottleneck.

2. Reindeer/Red Deer Migration Flats
   Prompt: vast glacial steppe migration corridor, hundreds of hoof tracks, red
   deer and reindeer silhouettes implied in distance, snow patches, wind-bent grass,
   low sun, ravens, predator tracks, no modern objects.
   Gameplay use: stampede and fast-prey spectacle.

3. Cave Lion Kill Site
   Prompt: prehistoric bone-strewn ravine at the edge of a frozen steppe, cave mouth,
   scratched stone, carcass remains, circling ravens, wolf tracks, torch glow at
   ground level, cinematic but naturalistic.
   Gameplay use: predator/scavenger risk zone.

4. Birch Taiga Edge
   Prompt: late Ice Age birch and pine forest edge opening into mammoth steppe,
   snow-dusted trunks, animal paths, low fog hollows, golden-hour rim light, distant
   mountains, no fantasy, no modern objects.
   Gameplay use: cover, ambush, first-minute realism.

Use draft/cheap generations for prompt exploration, then `marble-1.1` or
`marble-1.1-plus` only for candidates that look shippable.

## Ecosystem Additions

Ranked by impact vs risk:

1. Steppe bison / wild horse herds
   - Reuse quadruped/deer movement at larger scale.
   - Behavior: graze, spook, join stampedes, draw predators.
   - Viral beat: "BISON PANIC SPLIT THE HERD".

2. Reindeer/caribou migration
   - Variant of deer with bigger herd count and line migration.
   - Behavior: wide crossing event, audible hoof thunder, obstacle for mammoth drive.

3. Cave lion / cave bear threat zone
   - Do not start with full predator AI. Start as den/ambush landmark with warning
     audio, tracks, and one scripted lunge if player gets greedy.
   - Viral beat: "YOU STOLE FROM THE LION".

4. Woolly rhino singleton
   - Heavy territorial animal, smaller than mammoth system but high drama.
   - Behavior: bluff charge, dangerous if player tunnels on mammoth.

5. Fish/river life + birds
   - Low gameplay risk; sells realism in water/sky.
   - Mostly VFX/ambience; can power small feast/side objective later.

6. More scavenger ecology
   - Ravens already exist; add trackable flock density and carcass indicator. Make
     hyena/fox silhouettes a later visual-only pass.

## Parallel Agent Lanes

Lane A: Ecosystem gameplay
- Own: `src/entities/fauna.ts`, new animal variants under `src/entities/`, tests
  around `tests/e2e.ts` or new focused fauna verifier.
- Do not touch World Labs demo or share UI.
- First deliverable: bison/horse/reindeer as a herd variant or migration event.

Lane B: World Labs prototype
- Own: `src/dev/worldlabs-demo.ts`, `public/assets/worldlabs/`, optional package deps,
  and a focused visual verifier.
- Do not touch main hunt boot until demo gate passes.
- First deliverable: static local sample loader scaffold that can render a placeholder
  if real World Labs assets are not yet available.

Lane C: Biome selector/product glue
- Own: lobby/daily copy only after current share-link work lands.
- First deliverable: design for "Hunt Grounds" cards that do not imply unbuilt worlds.

Lane D: Verification/perf
- Own: tests and verification artifacts.
- Gate every world/animal addition with p5 movement floors and no blank canvas checks.

## Non-Negotiables

- No expensive world additions without perf proof.
- No random generated map changing gameplay paths in multiplayer.
- No "AI slop" screenshots: every generated world must be curated, named, and tied
  to a specific mechanic.
- No broad rewrite of terrain until a dev route proves splat + collider + camera +
  mobile viability.
- Daily Hunt remains deterministic.

## Immediate Next Steps

1. Finish and commit the current viral party-share lane.
2. Dispatch Lane A to add one additional ecosystem family/event.
3. Dispatch Lane B to build a World Labs demo scaffold.
4. If World Labs API key/credits are available, generate two draft worlds and one
   `marble-1.1` candidate for Mammoth River Crossing.
5. If no API key is available, still build the loader/scaffold and use a placeholder
   world manifest so integration can proceed.
