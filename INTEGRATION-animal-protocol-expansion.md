# INTEGRATION — Animal Protocol Expansion

## Current Shipped Roster

Hunt, Daily, Daily Challenge, and Party Hunt now have first-class protocol
identity for:

- `mammoth` — herd, ice-drive centerpiece.
- `deer` — giant/red deer prey plus the red-deer stampede crossing.
- `wolf` — predator, pack routs, meat theft.
- `hare` — snow-hare first-minute target.
- `bison` — steppe-bison heavy grazer.
- `reindeer` — caribou/reindeer migration band, a once-per-hunt ecology crossing.

Evolution intentionally has no wildlife; it is the hominin PvP/bot ladder.

## Protocol Contract

Animal kind indexes are append-only:

| Kind | Wire Index |
|---|---:|
| mammoth | 0 |
| deer | 1 |
| wolf | 2 |
| hare | 3 |
| bison | 4 |
| reindeer | 5 |

Do not reorder `mammoth`, `deer`, or `wolf`; party snapshots and older saved
test fixtures assume those indexes.

## What Changed

- `AnimalKind` includes `hare`, `bison`, and `reindeer`.
- `Fauna.state()` encodes hares, bison, and reindeer with their own kind indexes.
- `Fauna.getSpheres()` returns `AnimalKind`, so hit target ids become
  `hare-<id>`, `bison-<id>`, or `reindeer-<id>` naturally.
- Damage tables are exhaustive for mammoth/deer/wolf/hare/bison/reindeer.
- Butcher yields come from `CARCASS_YIELD`:
  - hare: `1 meat x 1`
  - bison: `5 meat x 2`
  - reindeer: `3 meat x 2`
- Saga/share/daily links include `bison=...`, `reindeer=...`, and
  `migrations=...`.
- Share styles:
  - `bisonDown` renders as the bison thunder beat.
  - `migration` renders as the reindeer migration beat.
- Reindeer migration preallocates 12 hidden animals, then crosses the camp-to-herd
  route once per hunt via `migration` game events. Evolution still has no wildlife.

## Verification Contract

Required gates after touching animal protocol:

```bash
npx tsc --noEmit
bun tests/social-preview.ts
bun tests/daily.ts
bun tests/feast.ts
bun tests/e2e.ts
```

The e2e animal gate must prove separate live counts for deer, hare, bison, and
reindeer, and wolf, not only aggregate `deer-kind`.

## Next Animal Beat

Reindeer/caribou migration is now shipped. The next animal beat should be chosen
after a focused design pass; do not add another predator until fairness and
accessibility are clear.

Candidate next beats:

- Musk ox / woolly rhino: heavy grazer variety without predator frustration.
- Saiga / wild horse: migration or panic-herd visual variety.
- Cave lion / cave bear: only after predator readability, stealth fairness, and
  first-minute accessibility are locked.

## Do Not Mix In This Slice

- Do not reorder protocol indexes.
- Do not make Evolution spawn wildlife unless a separate mode-design doc says so.
