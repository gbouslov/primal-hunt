# INTEGRATION — DAILY SHARE + CHALLENGE URL CONTRACT

Owner: Chat A for runtime/SagaCard wiring. Codex owns only the static share pages under
`public/daily/` and `public/share/`.

The static viral surface is ready and does not require game-runtime code:
- `/daily/` — Daily Hunt invite page. In dev/preview, `vite.config.ts` serves this
  directly from `public/daily/index.html`.
- `/share/daily-card.html` — result recap card.
- `/share/challenge.html` — "BEAT MY FIRE" friend challenge card.

## URL Contract

Both result pages accept the same query params:

```text
/share/daily-card.html?meat=54&mammoths=1&deaths=0&best=42&date=2026-06-12&style=iceTrap
/share/challenge.html?meat=54&mammoths=1&deaths=0&best=42&date=2026-06-12&style=iceTrap
```

Params:
- `meat`: final Daily/Saga meat score.
- `mammoths`: mammoth kill count.
- `deaths`: player death count.
- `best`: best throw distance in metres, integer.
- `date`: UTC date string `YYYY-MM-DD`; defaults to today.
- `style`: optional moment flag:
  - `longThrow`
  - `kylieKill`
  - `multiKill`
  - `iceTrap`

Both pages derive the same Daily code as `/daily/` from `FNV1a32("primal-hunt-" + date)`.
For `2026-06-12`, the visible code is `0CMQ2O`.

## SagaCard Hook

When `src/ui/saga.ts` or the round-end wiring is ready to expose sharing, build the URL
from the round result:

```ts
const date = new Date().toISOString().slice(0, 10);
const qs = new URLSearchParams({
  meat: String(totalMeat),
  mammoths: String(result.saga.mammoths),
  deaths: String(result.saga.deaths ?? 0),
  best: String(Math.round(result.saga.bestThrowM ?? 0)),
  date,
});
if (styleMoment) qs.set('style', styleMoment);

const recapUrl = `/share/daily-card.html?${qs}`;
const challengeUrl = `/share/challenge.html?${qs}`;
```

Recommended UI:
- Keep the existing SagaCard as the end-of-round crown.
- Add two small actions near `PLAY AGAIN`:
  - `COPY SAGA` → copy `recapUrl` with the result text.
  - `CHALLENGE` → open/copy `challengeUrl`.

## Style Moment Mapping

Use the highest-value moment earned in the round:

```ts
const styleMoment =
  droveMammothOntoIce ? 'iceTrap'
  : kylieKill ? 'kylieKill'
  : multiKill ? 'multiKill'
  : bestThrowM >= 25 ? 'longThrow'
  : '';
```

## Verification

Static checks already passed:
- `npm run build`
- `/daily/` serves the Daily HTML directly in Vite dev/preview.
- `/share/daily-card.html?...style=iceTrap` returns 200 and renders mobile-clean.
- `/share/challenge.html?...style=iceTrap` returns 200 and renders mobile-clean.

No perf bench is required for this integration: these are static HTML pages and do not
touch the WebGL runtime path.
