# DAILY HUNT — implementation spec

**Owner: Chat A** for all `src/` edits.
**Spec author: Chat B** (this file is read-only; Chat A applies it).
Modelled on INTEGRATION-FEEL2.md: exact file targets, WHERE/WHY per change.

---

## 0. Purpose

Wordle-DNA daily retention hook. One canonical seed per UTC date → same world for
every player on Earth. 10-minute round. End screen = shareable saga card. One
attempt per device per day (localStorage gate). Replays marked PRACTICE.

---

## 1. Seed — the VARIABLE layer only

### 1a. What WORLD_SEED controls today (verified from source)

WORLD_SEED is consumed at module load time in most world systems — the noise
generators are created in field initializers and module-scope constants. These
are FROZEN: terrain shape is committed to the heap before `bootGame` ever runs.
The full terrain exclusion list:

| File | Usage | FROZEN? |
|------|-------|---------|
| `src/world/terrain.ts:14-15` | `createNoise2D(mulberry32(WORLD_SEED))` and `mulberry32(WORLD_SEED+7)` — the height() function itself | **YES — FROZEN at module load** |
| `src/world/grass-shader.ts:16,38,39` | Noise seeds for grass placement patches | **YES — FROZEN at module load** |
| `src/world/grass.ts:169` | Per-chunk grass seed XOR'd with WORLD_SEED | **YES — FROZEN at module load** |
| `src/world/vegetation.ts:13,74,109` | Tree/rock scatter RNGs | **YES — FROZEN at module load** |
| `src/world/clouds.ts:48,164,194` | Cloud layer placement | **YES — FROZEN at module load** |
| `src/world/water.ts:28` | Ice/water tile placement | **YES — FROZEN at module load** |
| `src/world/debris.ts:32,154` | Debris scatter RNG | **YES — FROZEN at module load** |
| `src/world/aurora.ts:218` | Aurora segment seeds | **YES — FROZEN at module load** |
| `src/world/mist.ts:86` | Mist pool placement | **YES — FROZEN at module load** |
| `src/world/camp.ts:20` | Camp fire/prop scatter | **YES — FROZEN at module load** |
| `src/entities/mammoth-fur.ts:40,227` | Fur geometry noise | **YES — FROZEN at module load** |
| `src/entities/mammoth-geo.ts:14` | Skin noise | **YES — FROZEN at module load** |

The following are constructor-injected and therefore **patchable for daily mode**:

| File | Constructor arg / default | VARIABLE? |
|------|--------------------------|-----------|
| `src/entities/herd.ts:45` | `opts.seed ?? WORLD_SEED + 4242` — herd member positions/yaws | **YES — pass dailySeed + 4242** |
| `src/entities/fauna.ts:62` | `seed = WORLD_SEED + 6100` — deer spawn positions/yaws, wolf pack positions | **YES — pass dailySeed + 6100** |
| `src/entities/scavengers.ts:40` | `seed = WORLD_SEED + 9100` — raven placement | **YES — pass dailySeed + 9100** |
| `src/world/weather.ts:105,117` | `mulberry32(WORLD_SEED + 99/98)` — gust timing, snowflake UV seeds | **YES — patch via constructor arg (see §1c)** |

`src/entities/deer.ts:63` hardcodes seed `8044` (deer body mesh shape — visual only,
not spawn position). Leave it; it is geometry, not gameplay position.
`src/entities/wolf.ts:168`, `src/entities/quadruped.ts:144,204` are mesh geometry or
constant seeds — not spawn positions. Leave them.

### 1b. dailySeed hash — new function in `src/core/rng.ts`

**WHERE:** append after the `mulberry32` export, before `WORLD_SEED`.
**WHY:** keeps the hash co-located with the seed constant; zero new files.

```ts
/**
 * FNV-1a 32-bit hash of a string → unsigned 32-bit integer.
 * Used to derive the daily seed from a date string.
 */
export function fnv1a32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Derive the daily seed for 'YYYY-MM-DD'.
 * Always call with the date string captured at round-start (not re-derived mid-round)
 * so UTC rollover during a round does not shift the world under the player.
 */
export function dailySeed(utcDateStr: string): number {
  return fnv1a32('primal-hunt-' + utcDateStr);
}
```

### 1c. Weather daily seed

WeatherSystem initializes its two RNGs in field initializers and the constructor,
both reading `WORLD_SEED` directly. To make them daily-variable without touching
the frozen module-load path, add an optional constructor arg:

**WHERE:** `src/world/weather.ts` — `WeatherSystem` constructor signature.
**WHY:** weather variation (gust timing, snowflake UV distribution) is the most
perceptible per-day variation after herd positions; it costs one constructor arg.

Current constructor: `constructor(scene: THREE.Scene, sunDir?: THREE.Vector3)`
New constructor: `constructor(scene: THREE.Scene, sunDir?: THREE.Vector3, seed?: number)`

Inside the constructor body, the two hardcoded seeds become:
```ts
// was: private rng = mulberry32(WORLD_SEED + 99);   ← field initializer
// Move into constructor:
this.rng = mulberry32((seed ?? WORLD_SEED) + 99);

// was: const rng = mulberry32(WORLD_SEED + 98);     ← constructor body line 117
const rng = mulberry32((seed ?? WORLD_SEED) + 98);
```
Declare `private rng: () => number;` instead of the field initializer to allow
constructor assignment. The `this.gustClock` line that follows already uses
`this.rng()` — that stays.

---

## 2. Mode type — `src/net/protocol.ts`

**WHERE:** the `GameMode` type declaration.
**WHY:** the lobby, session, and wiring all key off GameMode; extending it here
propagates everywhere that already handles 'hunt'|'evolution'.

Current: `export type GameMode = 'hunt' | 'evolution';`
New: `export type GameMode = 'hunt' | 'evolution' | 'daily';`

---

## 3. Session integration — `src/game/session.ts`

Daily mode runs the same `HuntSession` as hunt with two overrides:

**a) Round duration constant** — 10 minutes instead of 12.

**WHERE:** near `ROUND_SECONDS`, add:
```ts
/** Daily Hunt round duration — 10 min, fixed. */
export const DAILY_ROUND_SECONDS = 600;
```

**b) Style bonus scoring** — reuse F7 detection already landing in weapons/wiring.
Add three scoring helpers (pure functions, no state) so the HUD/saga can read them
without coupling wiring into session:

```ts
/** Style bonus meat values (Daily Hunt). F7 detection fires these. */
export const STYLE_BONUS = {
  longThrow: 2,    // throw that lands >25m (F7 criterion)
  kylieKill: 3,    // curving kylie/sling kill (F7 criterion)
  multiKill: 5,    // two kills within 4 seconds of each other
} as const;
```

**c) `SessionMode`** — add `'daily'`:
`export type SessionMode = 'coop' | 'versus' | 'daily';`

Daily is co-op semantics (no opponent tribe, feast fills up, no starvation). The
`end()` path already handles co-op correctly. No logic branch needed inside
HuntSession; the caller just passes `mode: 'daily'` and `roundSeconds: DAILY_ROUND_SECONDS`.

---

## 4. localStorage gate — new file `src/game/daily-state.ts`

**WHERE:** new file alongside `src/game/session.ts`.
**WHY:** localStorage I/O is single-concern; keep it out of session.ts and lobby.ts.
File will be under 60 lines.

```ts
/**
 * Daily Hunt persistence — one attempt per device per UTC day.
 * Key: 'ph-daily-v1'. Value: { date: 'YYYY-MM-DD', score: number, saga: SagaStats }.
 * Replays allowed but callers should mark them PRACTICE via isPractice().
 */

import type { SagaStats } from './session';

const KEY = 'ph-daily-v1';

export type DailyRecord = {
  date: string;   // 'YYYY-MM-DD' UTC
  score: number;  // meat fed to tribe (feast-meter final value, not raw meat)
  saga: SagaStats;
};

/** UTC date string for 'today' in YYYY-MM-DD. */
export function todayUTC(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Load the stored record for today, or null if not played. */
export function loadDailyRecord(): DailyRecord | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as DailyRecord;
    if (r.date !== todayUTC()) return null; // stale (yesterday's run)
    return r;
  } catch { return null; }
}

/** Save a completed round as today's official result (first call wins). */
export function saveDailyRecord(score: number, saga: SagaStats): void {
  if (loadDailyRecord()) return; // already saved — replay, don't overwrite
  const r: DailyRecord = { date: todayUTC(), score, saga };
  try { localStorage.setItem(KEY, JSON.stringify(r)); } catch { /* quota: ignore */ }
}

/** True if today's result is already saved (this round is a practice replay). */
export function isPractice(): boolean {
  return loadDailyRecord() !== null;
}
```

---

## 5. Saga card + share block — `src/ui/hud.ts`

The saga card concept is Chat A's (GAME-DESIGN.md §4 — "cave-painting style recap,
screenshot-shareable"). Daily Hunt folds into it as a shareable text block on the
end-of-round screen. No separate component needed; the existing `roundEnd` result
carries `SagaStats`.

### 5a. Share text format

Exactly 4 lines (fits a tweet, Discord paste, iMessage):

```
PRIMAL HUNT — [Month DD, YYYY]
🥩 [N] meat  🦣 [M] mammoths  ☠ [D] deaths  [STYLE_LINE]
Best: [best moment line]
primal-hunt.app
```

Where:
- `[Month DD, YYYY]` — human-readable, e.g. "June 11, 2026" (derived from `todayUTC()`)
- `[N]` — `result.scores.sapiens + result.scores.neanderthal` (total tribe feast meat)
- `[M]` — `result.saga.mammoths`
- `[D]` — death count (add `deaths: number` to `SagaStats` — see §5b)
- `[STYLE_LINE]` — one of: `✨ kylie kill`, `⚡ multi-kill`, `🎯 long throw`, or omitted if no style bonus was earned that round. Show the highest-value one.
- `[best moment line]` — generated by `bestMomentLine(saga)` (§5c)
- Line 4 is the literal string `primal-hunt.app`

Example (4 lines, as copied):
```
PRIMAL HUNT — June 11, 2026
🥩 34 meat  🦣 2 mammoths  ☠ 1 death  ✨ kylie kill
Best: Felled a bull at 31m
primal-hunt.app
```

Practice replay adds a fifth line: `(practice — first run counts)`

### 5b. Add `deaths` to `SagaStats` in `src/game/session.ts`

**WHERE:** `SagaStats` type + `saga` field initializer + `playerHit` death branch.

```ts
// Add to SagaStats:
deaths: number;

// Add to saga initializer:
deaths: 0,

// In playerHit(), inside `if (this.hp <= 0)`:
this.saga.deaths++;
```

### 5c. `bestMomentLine(saga: SagaStats): string`

Pure function, lives in `src/ui/hud.ts` or a small `src/game/saga-format.ts` helper.

```ts
export function bestMomentLine(saga: SagaStats): string {
  if (saga.mammoths > 0 && saga.bestThrowM >= 20)
    return `Felled a bull at ${Math.round(saga.bestThrowM)}m`;
  if (saga.mammoths > 0)
    return `${saga.mammoths === 1 ? 'Brought down a mammoth' : `Felled ${saga.mammoths} mammoths`}`;
  if (saga.bestThrowM >= 25)
    return `Long throw at ${Math.round(saga.bestThrowM)}m`;
  if (saga.deer > 0)
    return `${saga.deer} deer for the tribe`;
  if (saga.longestChaseS >= 30)
    return `Chased the herd for ${Math.round(saga.longestChaseS)}s`;
  return 'The steppe kept score';
}
```

### 5d. Copy-to-clipboard button

**WHERE:** in the daily end-of-round overlay, alongside the existing saga card.
**WHY:** the share block is useless without a one-tap copy path.

```ts
// Construct the share string from result + todayUTC():
function buildShareText(result: RoundResult, practice: boolean): string {
  const d = new Date(todayUTC() + 'T00:00:00Z');
  const dateLine = d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const meat = result.scores.sapiens + result.scores.neanderthal;
  const styleLine = styleEmoji(result.saga); // highest-value style badge or ''
  const emojiRow = `🥩 ${meat} meat  🦣 ${result.saga.mammoths} mammoths  ☠ ${result.saga.deaths} death${result.saga.deaths !== 1 ? 's' : ''}${styleLine ? '  ' + styleLine : ''}`;
  const best = bestMomentLine(result.saga);
  const lines = [`PRIMAL HUNT — ${dateLine}`, emojiRow, `Best: ${best}`, 'primal-hunt.app'];
  if (practice) lines.push('(practice — first run counts)');
  return lines.join('\n');
}

function styleEmoji(saga: SagaStats): string {
  // Priority: multi-kill > kylie > long-throw
  // Chat A: add boolean flags to SagaStats for kylie kill and multi-kill (§5e)
  if (saga.multiKill) return '⚡ multi-kill';
  if (saga.kylieKill) return '✨ kylie kill';
  if (saga.bestThrowM >= 25) return '🎯 long throw';
  return '';
}
```

Copy button:
```ts
const copyBtn = el('button', 'ph-btn ph-btn-primary', 'SHARE HUNT');
copyBtn.onclick = () => {
  void navigator.clipboard.writeText(buildShareText(result, isPractice())).then(() => {
    copyBtn.textContent = 'COPIED!';
    setTimeout(() => { copyBtn.textContent = 'SHARE HUNT'; }, 2000);
  });
};
```

### 5e. Style bonus flags in `SagaStats`

Two boolean flags to track style events (the numeric counters are too coarse
for the share text):

```ts
// Add to SagaStats:
kylieKill: boolean;   // any kill via curved kylie/sling curve path (F7)
multiKill: boolean;   // any two kills within 4s (F7)
```

Both default `false`. The F7 recognition code (Chat A's weapons/wiring) should call
`session.noteStyleBonus('kylieKill')` / `session.noteStyleBonus('multiKill')`.

Add the setter to `HuntSession`:
```ts
noteStyleBonus(kind: 'kylieKill' | 'multiKill'): void {
  if (!this.ended) this.saga[kind] = true;
}
```

---

## 6. Lobby card — `src/ui/lobby.ts`

### 6a. Extend `MODES` constant

**WHERE:** `MODES` record near line 36 of `src/ui/lobby.ts`.
**WHY:** the mode-card renderer iterates `Object.keys(MODES)` — adding an entry here
auto-generates the card without touching the render loop.

```ts
const MODES: Record<GameMode, { title: string; tag: string; blurb: string }> = {
  hunt: { ... },           // unchanged
  evolution: { ... },      // unchanged
  daily: {
    title: 'DAILY HUNT',
    tag: 'TODAY\'S STEPPE · 10 MIN',
    blurb: 'Everyone hunts the same world today. One shot. Share the saga.',
  },
};
```

### 6b. Played-state card

**WHERE:** in `renderTitle()`, after the mode-cards loop renders each card.
**WHY:** the played-state (score + countdown) should replace the blurb when today's
record exists; it does not change how the button works (practice replay is fine).

After the mode card for 'daily' is constructed, inject the played-state overlay:
```ts
if (gm === 'daily') {
  const rec = loadDailyRecord();
  if (rec) {
    // Replace the blurb with score + countdown
    const blurb = c.querySelector('.ph-card-blurb');
    if (blurb) {
      const nextReset = nextUTCMidnight(); // seconds until next UTC midnight
      blurb.textContent =
        `🥩 ${rec.score} meat — ${feastTierFor(rec.score).label}` +
        `\nNext hunt in ${formatCountdown(nextReset)}`;
    }
    c.classList.add('is-played');
  }
}
```

Helper functions (put near `loadDailyRecord` import or inline in lobby.ts):
```ts
function nextUTCMidnight(): number {
  const now = new Date();
  const midnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return Math.floor((midnight.getTime() - now.getTime()) / 1000);
}

function formatCountdown(s: number): string {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return `${h}h ${m}m`;
}
```

### 6c. Lobby order

Per FUN-DESIGN.md §5: EVOLUTION should be first. Daily and Hunt follow.
Re-order the MODES object so `Object.keys` yields `['evolution', 'daily', 'hunt']`.
(JS objects preserve insertion order for string keys in all modern engines.)

### 6d. Daily starts solo (no party)

In the `begin()` dispatch path, when `this.gameMode === 'daily'`, pass `net: null`
regardless of party state. Daily is inherently solo — shared sessions would allow
seed exploitation. The "HUNT ALONE" button text becomes "HUNT TODAY'S STEPPE" when
daily is selected.

```ts
// In begin():
const dailyNet = this.gameMode === 'daily' ? null : net;
this.onStart({ net: dailyNet, self: this.profile(), startWeapon: this.startWeapon, mode: this.gameMode });
```

---

## 7. Boot wiring — `src/main.ts`

**WHERE:** the `bootGame` function, inside the `if (mode !== 'evolution')` branch.
**WHY:** main.ts owns the herd/fauna/session construction; daily seeding is a
3-line patch at the construction site.

```ts
import { dailySeed, todayUTC } from './core/rng'; // add to existing rng import
import { DAILY_ROUND_SECONDS } from './game/session';
import { isPractice, saveDailyRecord, todayUTC as today } from './game/daily-state';

// ...

// After `if (mode === 'evolution') { ... return; }`:

const isDaily = mode === 'daily';
// Capture the date string at round-start — UTC rollover mid-round keeps this seed.
const roundDateStr = today();
const activeSeed = isDaily ? dailySeed(roundDateStr) : WORLD_SEED;

// Replace the current herd construction line (main.ts:89):
// was: const herd = new MammothHerd(engine.scene, terrain, { seed: WORLD_SEED, spawnCenter: ... });
const herd = new MammothHerd(engine.scene, terrain, {
  seed: activeSeed + 4242,            // matches herd.ts default offset
  spawnCenter: { x: 130, z: -100 },
});

// Replace the current fauna construction line (main.ts:93):
// was: const fauna = new Fauna(engine.scene, terrain);
const fauna = new Fauna(engine.scene, terrain, activeSeed + 6100);

// Weather: add the seed arg to the existing WeatherSystem construction (main.ts:53):
// was: const weather = new WeatherSystem(engine.scene);
const weather = new WeatherSystem(engine.scene, undefined, isDaily ? activeSeed : undefined);

// Session: daily uses 10-min round
const session = new HuntSession({
  mode: isDaily ? 'daily' : 'coop',
  tribe: self.species,
  roundSeconds: isDaily ? DAILY_ROUND_SECONDS : undefined,
});
```

On `roundEnd`, for daily mode: save the record and show the share card.
```ts
session.on('roundEnd', (result) => {
  if (isDaily) {
    saveDailyRecord(result.scores.sapiens + result.scores.neanderthal, result.saga);
    hud.showDailyEndCard(result, isPractice()); // see §8
  }
  // existing round-end logic follows...
});
```

---

## 8. HUD end-card method — `src/ui/hud.ts`

**WHERE:** additive method on the `HUD` class.
**WHY:** keeps DOM construction in the HUD layer, consistent with `flashDamage` etc.

```ts
/**
 * Daily Hunt end card: saga recap + shareable text block + copy button.
 * Called once from main.ts on 'roundEnd' when mode === 'daily'.
 * practice=true when the player has already saved a result today.
 */
showDailyEndCard(result: RoundResult, practice: boolean): void {
  const overlay = el('div', 'ph-daily-end');

  const tier = result.feastTier;
  overlay.append(el('div', 'ph-daily-tier', tier.label));
  overlay.append(el('div', 'ph-daily-score',
    `🥩 ${result.scores.sapiens + result.scores.neanderthal} meat fed to the tribe`));

  if (practice) {
    overlay.append(el('div', 'ph-daily-practice', 'PRACTICE RUN — first run is your score'));
  }

  // Saga line (condensed, cave-painting energy)
  const { saga } = result;
  overlay.append(el('div', 'ph-daily-saga',
    [
      saga.mammoths > 0 ? `${saga.mammoths} mammoth${saga.mammoths > 1 ? 's' : ''}` : '',
      saga.deer > 0 ? `${saga.deer} deer` : '',
      saga.wolves > 0 ? `${saga.wolves} wolf${saga.wolves > 1 ? 'ves' : ''}` : '',
      saga.deaths > 0 ? `${saga.deaths} death${saga.deaths > 1 ? 's' : ''}` : '',
      saga.bestThrowM > 0 ? `${Math.round(saga.bestThrowM)}m best throw` : '',
    ].filter(Boolean).join(' · ')));

  overlay.append(el('div', 'ph-daily-best', `Best: ${bestMomentLine(saga)}`));

  // Share block
  const shareText = buildShareText(result, practice);
  const pre = el('pre', 'ph-daily-share-text');
  pre.textContent = shareText;
  overlay.append(pre);

  const copyBtn = el('button', 'ph-btn ph-btn-primary', 'SHARE HUNT');
  copyBtn.onclick = () => {
    void navigator.clipboard.writeText(shareText).then(() => {
      copyBtn.textContent = 'COPIED!';
      setTimeout(() => { copyBtn.textContent = 'SHARE HUNT'; }, 2000);
    });
  };
  overlay.append(copyBtn);

  const replayBtn = el('button', 'ph-btn ph-btn-quiet', 'HUNT AGAIN (PRACTICE)');
  replayBtn.onclick = () => location.reload();
  overlay.append(replayBtn);

  document.body.append(overlay);
}
```

---

## 9. Edge cases

| Case | V1 handling |
|------|-------------|
| UTC rollover mid-round | `roundDateStr` captured at round-start in `bootGame`; seed is frozen for that run. The round that started at 23:55 completes on the old day's seed — correct. |
| Clock tampering (device clock set backward) | Don't care V1. `todayUTC()` reads `new Date()` — if the player backdates, they get yesterday's world. No server to validate against. |
| localStorage quota exceeded | `saveDailyRecord` wraps in try/catch, silently ignores. Player can replay without saving — acceptable. |
| No clipboard API (HTTP non-secure context) | `navigator.clipboard` is undefined on http://. Wrap in `if (navigator.clipboard)` — button is hidden on insecure contexts. Dev on localhost is fine (clipboard available). |
| Guest in a party switching to daily | `begin()` forces `net: null` for daily (§6d). The existing party code is bypassed. |

---

## 10. MVP cut-list (V1 ships without these)

- **No backend.** No leaderboard, no server-side seed validation, no daily stats.
- **No social graph.** No friend scores, no top-10.
- **V2 path (note for later):** Vercel KV top-100. Key: `daily-{YYYY-MM-DD}`, value:
  sorted set of `{name, score, saga}`. One PUT per completed round from the client
  (no auth needed at this scale — rate-limit by IP). Leaderboard card added to the
  end screen below the share block.

---

## 11. Files touched (Chat A only)

| File | Change type |
|------|-------------|
| `src/core/rng.ts` | ADD `fnv1a32`, `dailySeed` exports |
| `src/net/protocol.ts` | ADD `'daily'` to `GameMode` union |
| `src/game/session.ts` | ADD `DAILY_ROUND_SECONDS`, `STYLE_BONUS`; ADD `'daily'` to `SessionMode`; ADD `deaths`/`kylieKill`/`multiKill` to `SagaStats`; ADD `noteStyleBonus()` method |
| `src/game/daily-state.ts` | NEW FILE (~60 lines) |
| `src/world/weather.ts` | ADD optional `seed?: number` constructor arg; move field-init RNGs into constructor body |
| `src/ui/lobby.ts` | ADD `'daily'` card to `MODES`; ADD played-state overlay; reorder MODES; force `net: null` for daily; change solo button label |
| `src/main.ts` | ADD daily seed branch; patch herd/fauna/weather construction; add `roundEnd` daily handler |
| `src/ui/hud.ts` | ADD `showDailyEndCard()`, `buildShareText()`, `bestMomentLine()`, `styleEmoji()` |

---

## 12. Open questions for Chat A

1. **F7 style recognition readiness.** The STYLE_BONUS flags (kylieKill, multiKill) need
   the F7 long-throw/kylie detection that's already on Chat A's board. Does the F7 agent
   land before or after daily? If after, ship daily V1 with the flags always `false`
   (the share line just omits the emoji) and wire them when F7 lands.

2. **Saga card merge.** GAME-DESIGN §4 says "end-of-round SAGA CARD" for all modes, not
   just daily. Does `showDailyEndCard` become the general saga card (with the share block
   gated behind `isDaily`), or do hunt/evo get a separate simpler screen? Recommend:
   make `showDailyEndCard` the general saga card with `practice` and `showShare: boolean`
   flags. Daily sets both to true; regular hunt shows the saga without the share block.

3. **`scores` in coop.** `result.scores` accumulates per-tribe meat. In coop solo (daily),
   the player is sapiens or neanderthal. The share text uses
   `scores.sapiens + scores.neanderthal` for total — this works for mixed parties but
   for daily solo, only one tribe contributes. Verify this is the intended "total tribe
   feast" number or use `session.getFeast()` directly (0-100 scale, not raw meat).
   The FUN-DESIGN share example shows "34 meat" which is more legible than a 0-100 scale.
   Recommend using raw `meat` from the saga — add `totalMeat: number` to `SagaStats`
   or just use `scores.sapiens + scores.neanderthal`.

4. **`ph-daily-end` CSS.** The overlay uses class `ph-daily-end` and child classes
   consistent with the lobby's `ph-*` namespace. The existing `src/ui/lobby.css` or
   `src/ui/hud.css` (whichever Chat A owns) should receive the styles. Recommend a
   centered, semi-opaque panel with the same `ph-panel` card aesthetic.

---

```json
{
  "specPath": "/Users/gab3ski/Code/primal-hunt/DAILY-HUNT-SPEC.md",
  "integrationPoints": [
    "src/core/rng.ts — ADD fnv1a32 + dailySeed exports",
    "src/net/protocol.ts — ADD 'daily' to GameMode",
    "src/game/session.ts — ADD DAILY_ROUND_SECONDS, STYLE_BONUS, 'daily' SessionMode, deaths/kylieKill/multiKill SagaStats fields, noteStyleBonus()",
    "src/game/daily-state.ts — NEW FILE: localStorage gate + DailyRecord type",
    "src/world/weather.ts — ADD optional seed arg to constructor; move field-init RNGs into constructor",
    "src/ui/lobby.ts — ADD 'daily' MODES entry, played-state overlay, reorder MODES, force net:null for daily",
    "src/main.ts — ADD daily seed branch, patch herd/fauna/weather construction, add roundEnd daily handler",
    "src/ui/hud.ts — ADD showDailyEndCard(), buildShareText(), bestMomentLine(), styleEmoji()"
  ],
  "openQuestions": [
    "F7 readiness: ship daily V1 with style flags always false until F7 lands?",
    "Saga card merge: make showDailyEndCard the general end-round card with showShare flag for all modes?",
    "Share text meat count: use scores.sapiens+scores.neanderthal or a totalMeat saga field?"
  ]
}
```
