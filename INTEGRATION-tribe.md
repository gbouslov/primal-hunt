# INTEGRATION — Solo-Hunt Tribe-Mates (tribe-AI designer)

**Status:** DONE (uncommitted, UNWIRED). tsc-clean (whole project, 0 errors),
`vite build` clean (dev page not in build input), e2e **16/16 green** (my files are
inert until wired). Verifier: `tests/verify-tribe.ts` → `verification/tribe-bots/`.

THE GAP (PLAYTEST-VERDICT / GAME-DESIGN): solo Hunt is a lone player in a big world.
The directive: *"Solo should still feel alive through tribe AI — flank, throw, panic,
get trampled, shout, retreat, celebrate."* This ships two named companions that do
exactly that, reusing the steerable-fear PINCER the herd-driving agent designed
(INTEGRATION-driving §7).

---

## 1. Owned files (mine — all NEW, nothing edited outside)

| File | What |
|---|---|
| **`src/game/tribe.ts`** | `TribeMates` manager. Spawns 2 mates at camp, renders via `RemoteAvatar`, derives the hunt target, routes support-tier damage, emits shout/down/up events. <300 lines. |
| **`src/game/tribe-mate.ts`** | `TribeMate` — one companion's FSM: `follow / flank / press / panic / down / celebrate`. Borrows movement constants from `bot-brain.ts`. <300 lines. |
| **`src/dev/tribe-demo.ts`** + **`tribe.html`** | Dev harness — constructs terrain + player-stub + real `MammothHerd` + `TribeMates`, drives the 4 behaviours. `?scene=follow\|flank\|panic\|campfire`. Dev-only (not in `vite build` input). |
| **`tests/verify-tribe.ts`** | Puppeteer verifier (:5403) — the 4 shots + numeric proof. |

**No existing file touched.** main.ts / wiring.ts / herd / fauna / bots / avatars are
all unchanged. The asks below are the integration glue Chat A must add to main.ts.

---

## 2. Design (what the mates do — adapts INTEGRATION-driving §7)

- **2 named mates** (`ZUMA`, `KETA` by default; pass `names:` for a lobby pool) spawn
  at the camp fire, rendered with the **player's species** via `RemoteAvatar` (same
  path as peers/evolution bots; falls back to procedural `Caveman` on GLB 404 — that
  404 in the verifier console is expected & harmless).
- **FOLLOW**: trail the player at **8–15 m**, sprint to catch up, **crouch + slow when
  the player crouches** (stance mirror). Verified: mate dists **15 m / 15 m**, crouch
  mirrored.
- **HUNT (flank → press)**: when the player is engaged and a herd member is within
  **60 m**, mates **fan out to ±40°** of the player→herd bearing at a 34 m stand-off
  (opposite sides), then lob spears on a ~2.4 s cadence. Each throw projects **fear01
  0.45** onto the herd via `herdThreats()` → **THE PINCER**: their flank + the player's
  pressure = a free drive lane through the existing `fearVector()`. Verified: ZUMA(−12,−7)
  **throwing** + KETA(+32,−7) — fanned to opposite flanks; "DRIVE IT!" toast.
- **PANIC**: a charging mammoth within **26 m** → scatter directly away (sprint + weave),
  fear drops to 0. Verified: KETA running away at full tilt.
- **TRAMPLE**: `tribe.trample(i)` knocks a mate **down for 10 s** (no permadeath), then it
  crawls back up. Shouts "I'M DOWN!" → "BACK UP!". Verified: ZUMA down + idle pose.
- **CELEBRATE**: at a feast tier, idle arms-up facing the player by the fire; `cheer()`
  pops a "FEAST!" toast.
- **STANCE (never babysit-y):** support damage is **`TRIBE_THROW_DMG = 4`** (~40 % of a
  player spear body hit of 10) so they never out-kill you. They flank *around* the
  herd, never between you and it. They take no butcher yields (they never call butcher).

---

## 3. ⇒ main.ts WIRING ASKS (exact snippets)

All of this lives in the **solo branch** — gate on `net === null` (real peers fill the
tribe role in MP). Reuse the existing `if (!net)` blocks.

### ASK A — construct (near the other solo-only constructions, after `herd`/`session`)

```ts
import { TribeMates, TRIBE_THROW_DMG } from './game/tribe';

// Solo-hunt companions — make a lone hunt feel like a tribe (INTEGRATION-tribe).
// SOLO ONLY: with peers, real friends fill this role.
const tribe = !net && !isDaily
  ? new TribeMates(engine.scene, terrain, self.species, { seed: activeSeed })
  : null;
```

*(Skip in daily mode if you want the daily run solo-pure; or drop `&& !isDaily` to
include it — your call. The verifier ran it standalone.)*

### ASK B — wire toasts + the trample-by-proximity hook (solo branch)

```ts
if (tribe) {
  tribe.onEvent((e) => {
    if (e.type === 'shout') hud.toast(`${e.name}: ${e.line}`, 1800);
  });
}
```

The herd's trample event already flows to `wiring.animalEvent('trample', …)` in your
`if (!net) herd.onEvent(...)` block. Add a proximity check there so a mate standing on
the trample point goes down (the herd doesn't know about mates):

```ts
// existing line, extended:
herd.onEvent((e) => {
  wiring.animalEvent(e.type, e.memberIndex, e.x, e.z);
  if (e.type === 'trample' && tribe) {
    const states = tribe.playerStates();
    for (let i = 0; i < states.length; i++) {
      const dx = states[i].x - e.x, dz = states[i].z - e.z;
      if (dx * dx + dz * dz < 9) tribe.trample(i); // within 3 m of the stomp
    }
  }
});
```

### ASK C — feed feast celebration (where `session.on('feastTier', …)` is, or add it)

```ts
session.on('feastTier', () => tribe?.cheer('FEAST!'));
```

*(If no `feastTier` listener exists yet, add one — the event is in session.ts.)*

### ASK D — per-frame update + threats injection (the load-bearing one)

In `world(dt, time)`, **inside the `if (!net || net.isHost)` solo/host block**, AFTER
the player threat is pushed but BEFORE `herd.update(...)`, splice in the mates' fear so
the pincer works, then update the mates after the herd has a fresh state:

```ts
// ... existing: threats.push({ player self threat ... }); noise; remoteThreats ...

if (tribe) {
  // 1) mates project fear onto the herd → the pincer drive lane (§2 driving doc)
  for (const tt of tribe.herdThreats()) threats.push(tt);
}

herd.update(dt, time, threats);          // existing
fauna.update(dt, time, threats, herd.state()); // existing

if (tribe) {
  // 2) drive the mates with a fresh herd state. playerEngaged = aiming or just threw.
  const engaged = input.down('KeyF') || session.recentThrow?.() === true;
  tribe.update(dt, time, {
    px: player.position.x, pz: player.position.z, pyaw: player.viewYaw,
    playerCrouched: player.isCrouched,
    herd: {
      memberCount: () => herd.state().length,
      memberPos: (i) => { const w = herd.state()[i]; return w ? { x: w[2], z: w[3] } : null; },
      isDead: (i) => herd.isDead(i),
      charger: (px, pz) => herd.charger(px, pz),
      takeDamage: (i, amt, dir) => herd.takeDamage(i, amt, dir),
    },
    celebrating: session.feastCelebrating?.() ?? false,
    playerEngaged: engaged,
  });
}
```

**Notes on the two soft signals (`playerEngaged`, `celebrating`):**
- `playerEngaged` — simplest is `input.down('KeyF')` (aim key, already used at line 317).
  Optionally OR a "threw in the last ~3 s" flag. If you don't have one, add a tiny
  `let lastThrowT = -9; ` set in the `onThrow` weapon callback and pass
  `time - lastThrowT < 3`. Without it, mates only flank while you hold aim — still fine.
- `celebrating` — pass `false` if you don't want the arms-up idle; the `cheer()` toast in
  ASK C already covers the fanfare. Or add a 1-line `feastCelebrating()` to session that
  returns true for ~2 s after a `feastTier`.

### ASK E — damage routing (already self-contained — just confirm)

A mate's spear connects through the callback in ASK D: `herd.takeDamage(i, 4, dir)` —
the **same host-side path** the player's solo hit uses (main.ts line 232:
`herd.takeDamage(idx, dmg, {x,z})`). No new damage path; no kill-attribution change
(mate hits don't credit a player kill, by design — they're support pressure, and the
4 dmg rarely lands the killing blow). If you *want* a mate's killing blow to count for
the tribe feast/saga, route it like a player hit via `sync.host?.noteLocalHit` — but the
directive says *never out-kill the player*, so leaving it as raw chip damage is correct.

---

## 4. Guarantees / inertness

- **Zero existing files edited.** Builds clean, **e2e 16/16** unchanged (proof the new
  files are inert until you apply §3). m0-divergence still 0.0 m.
- **MP-safe by gate:** construction is `net === null` only; mates never enter a snapshot,
  never network, never touch the wire. (If you later want them in MP as bot-wires, that's
  the `setPlayersSource` path INTEGRATION-driving §7 sketches — out of scope here.)
- **Reuses the canon:** fear via `herd.update(threats)` `fear01` (no herd change),
  render via `RemoteAvatar` (no avatar change), damage via `herd.takeDamage` (no new
  path). The pincer is the herd-driving agent's `fearVector()`, untouched.
- **No butcher/yield interference:** mates never butcher, never feed, never claim meat.
- **Support-tier cap:** `TRIBE_THROW_DMG = 4` (exported from tribe.ts) — ~40 % of a player
  spear; tune there if it ever feels like they're carrying the hunt.

---

## 5. Evidence (`verification/tribe-bots/`)

Run: `bun tests/verify-tribe.ts` (vite on :5403, puppeteer 1280×800).

| Shot | Proves | Numeric |
|---|---|---|
| `a-follow.png` | two mates trailing the player at camp | mate dists **15 m / 15 m** (in band); one mate **crouch-mirroring** |
| `b-flank.png` (top-down) | fan-out flank geometry during a hunt | ZUMA(−12,−7) **throwing** + KETA(+32,−7) — opposite ±40° flanks; toast "DRIVE IT!" |
| `c-panic-scatter.png` (top-down) | panic scatter + a downed mate from a charge | ZUMA **down** ("I'M DOWN!"), KETA **running** away |
| `d-campfire-idle.png` | idle/celebrate by the fire | both **idle** at camp; "FEAST!" cheer |

The 404 in the verifier console is the optional GLB avatar model — `RemoteAvatar` falls
back to the procedural `Caveman` by design (INTEGRATION-avatar.md). Not an error.
