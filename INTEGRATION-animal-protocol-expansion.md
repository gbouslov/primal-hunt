# INTEGRATION — Animal Protocol Expansion

## Current Shipped Roster

Hunt, Daily, Daily Challenge, and Party Hunt now have first-class protocol
identity for:

- `mammoth` — herd, ice-drive centerpiece.
- `deer` — giant/red deer prey plus the red-deer stampede crossing.
- `wolf` — predator, pack routs, meat theft.
- `hare` — snow-hare first-minute target.
- `bison` — steppe-bison heavy grazer.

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

Do not reorder `mammoth`, `deer`, or `wolf`; party snapshots and older saved
test fixtures assume those indexes.

## What Changed

- `AnimalKind` includes `hare` and `bison`.
- `Fauna.state()` encodes hares and bison with their own kind indexes.
- `Fauna.getSpheres()` returns `AnimalKind`, so hit target ids become
  `hare-<id>` or `bison-<id>` naturally.
- Damage tables are exhaustive for mammoth/deer/wolf/hare/bison.
- Butcher yields come from `CARCASS_YIELD`:
  - hare: `1 meat x 1`
  - bison: `5 meat x 2`
- Saga/share/daily links include `bison=...`.
- Share style `bisonDown` renders as the bison thunder beat.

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
wolf, not only aggregate `deer-kind`.

## Next Animal Beat

Build **reindeer/caribou migration** next.

Why this one:

- Highest visual/world-believability gain for lowest AI risk.
- Reuses deer/quadruped/stampede infrastructure.
- Adds a readable viral moment: `THE REINDEER RIVER CUT THE HUNT IN TWO`.
- Avoids the predator fairness/design burden of cave lion or cave bear.
- Distinct from bison; it sells migration/ecology instead of another panic grazer.

Smallest shippable slice:

1. Append `reindeer` to `AnimalKind` after `bison`.
2. Add a deer-like reindeer render variant or a lightweight `Reindeer` class.
3. Preallocate a migration band like the red-deer stampede, with 10-14 animals
   crossing the camp-to-herd route once per hunt.
4. Emit `migration` event + saga counters:
   - `reindeer`
   - `migrations`
5. Add static/dynamic share support:
   - `reindeer=...`
   - `migrations=...`
   - `style=migration`
6. Verify with `e2e` plus a focused migration smoke that checks visible moving
   reindeer, HUD copy, and share URL preservation.

## Do Not Mix In This Slice

- Do not add cave lion or cave bear AI in the same PR.
- Do not add World Labs runtime worlds in the same PR.
- Do not reorder protocol indexes.
- Do not make Evolution spawn wildlife unless a separate mode-design doc says so.

