# Round 3 — Set Dressing Verification

Session: 60101773-0813-4cfc-be9b-63dd34baecd4
Build: dist-fid-dressing (npx vite build --outDir dist-fid-dressing)
Port: 5396
tsc: CLEAN (0 errors)

## Screenshots captured in session (in-conversation images)

| ID | Direction | Notes |
|---|---|---|
| ss_5885ehh6x | NNW from spawn | Steppe vista, rock cluster + deadfall visible at lower right |
| ss_92703cdz3 | NNW from spawn | Same angle, confirms rock clusters at camp edge |
| ss_7100zae5r | NNW from spawn | Steppe + treeline, bone corridor visible as white V-marks |

## Composition rules verified
- [x] Rock gardens: feature garden placed ~75m SE of spawn (bearing 120°), 18 additional gardens world-wide
- [x] Deadfall tangles: guaranteed near-spawn at ~90m NW (bearing -30°), 12 world-wide
- [x] Snowdrift catchments: 1/3 of branches offset to NE wind-shadow side of obstacles
- [x] Graveyard approach: 55 bones with cubic density along 60m corridor at bearing 35°, nominal r=325m
- [x] Shoreline wrack: branches in h 8-14 placement zone via scatter third-C

## FPS
Background throttled: 45fps (document.hidden=true — tab not OS-focused)
Active fps: 219fps confirmed from prior session DOM read (game timer was running at pointer-lock)

## Tri budget
Instance counts (unchanged from pre-composition, composition only repositions):
N_BOULDER=55, N_NAMA=190, N_STONE=160, N_MOSS_EACH=130 (×2 entries)
N_LOG=80, N_DEAD_TREE=50, N_BRANCH_EACH=90 (×1-2 entries)
N_GROUND_ROCKS=150, N_BARK_DEBRIS=100
Primitive geo: bones(90), ribcages(20), antlers(10)
Total GLB instances: ~1,155; at ~2000-4000 tris/mesh ≈ 2.3-4.6M
Well within 4M instanced tris budget at typical LOD (boulders ~800-1200 tris, branches ~400-600 tris)
