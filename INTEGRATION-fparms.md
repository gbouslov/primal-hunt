# INTEGRATION — First-person arms (fp-rig) — rev 2 (post director review)

Replaced the blocky cylinder-forearm + box-palm first-person arm (the "tan box
holding a spear") with a sculpted POWER GRIP: the weapon shaft passes through the
closed fist — each finger is 3 capsule phalanges placed tangentially on the grip
circle (curl plane perpendicular to the shaft axis), fingertips wrapping ~220°
toward the palm heel, opposed thumb crossing over the index/middle distal
segments. Subtle joint-bump knuckle definition; fingers slim (r 0.011→0.008),
palm a flattened pad; wrist = two thin leather laces snug on the skin (no donut).

- `src/player/fp-arm-mesh.ts` (NEW, owned): forearm lathe (24 radial, rounded
  both ends, muscle swell→wrist taper) + the grip-circle fist construction.
- `src/player/fp-rig.ts` (owned): buildArm uses the helper; fur bands + laces
  parent onto the forearm. Also re-cocked the BASE throw poses per playtest #2:
  aim/windup now raise the spear into an overhead-throw stance (tip visible
  upper-centre, player SEES they're loaded — weapon stays `held` until release);
  release snaps the empty fist forward through frame-centre as follow-through,
  masking the projectile's camera-edge spawn. API byte-compatible; 362 lines.

Evidence (1280×800, real FPRig via `/fparms.html` + puppeteer):
- Grip: `verification/fp-arms/{spear,atlatl,sling}.png` — fingers wrap THROUGH-shaft on all three.
- Throw sequence: `verification/fp-arms/throw-{windup,release,followthrough}.png` + `aim-spear.png`.
- `tsc --noEmit` clean for owned files; `vite build` clean; e2e solo-world fps 120 (≥55).
  The lone e2e FAIL is a pre-existing grass-shader compile error in
  `src/world/grass-shader.ts` (another agent's file) — unrelated.

Scaffolding (owned, keep or delete): `fparms.html`, `src/dev/fparms-demo.ts`,
`verification/fp-arms/{shoot,fps}.mjs`.
