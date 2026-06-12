# INTEGRATION-DONE — main.ts wiring pass (2026-06-11)

Integrator-owned pass. Files touched: `src/main.ts`, `src/game/wiring.ts` (new,
orchestration glue split out to respect the 300-line budget), `src/entities/herd.ts`
(only the permitted `charger()` accessor). `bunx tsc --noEmit` clean after every
stage; final `bun run build` — see "Build status" below.

## Wired

### 1. Animal net-sync (INTEGRATION-SYNC.md §1–6, all applied)
- `createSync(net, herd)` after PlayerControls; solo = `{host:null, guest:null}`.
- Spear `onHit`: guest → `sync.guest.reportHit`; host/solo → `noteLocalHit` +
  `herd.takeDamage(idx, damageFor(zone), dir)`.
- World loop: host/solo simulates herd + `sync.host.update(dt)` (10Hz snapshots);
  guests run `sync.guest.update(dt, time)` → `herd.applyWire`. Guests' animals unfreeze.
- Host migration: `onHostChange` promotes the elected guest via `promoteToHost`;
  `showHostLostOverlay` removed — host loss no longer ends the round. Known
  limitation (by design): modes reset to GRAZE on migration; carcasses persist.
- §6 applied with a fix: remote threat positions persist in a `remoteThreats` map
  (refreshed in the avatar-sampling loop, deleted on peer leave) and are folded into
  the threats array INSIDE the host branch each frame. The doc's literal "push after
  world()" would have been wiped before `herd.update` ever saw them.
- GameEvents (`kill`/`trample`/`alert`) route to `wiring.gameEvent` on host + guests.

### 2. Session + HUD (INTEGRATION-session.md)
- `HuntSession({mode:'coop', tribe: self.species})` + `HUD` + `hud.bind(session)`.
- Boot toast: party code (net) or feed hint (solo).
- Versus flip: `previewTeams` over profiles inside the `hello` handler.
- Spear callbacks → `session.setSpears` (throw/stick/pickup).
- Trample → distance check (<3m) → `session.playerHit(35)` + `flashDamage`.
  Works on guests too (trample events arrive via snapshots, checked vs local player).
- Kill → kill feed + butcher toast.
- Butcher: per-frame nearest dead+harvestable carcass within `BUTCHER_RANGE`,
  E-hold via `session.butcherHold`, prompt + progress bar, +6 MEAT toast.
- KeyQ feed, edge-latched. Death → 4s → respawn teleport to camp {x:0,z:8} at
  terrain height + 1.7 eye. RoundEnd → `hud.showRoundEnd` → `location.reload()`.
- Solo herd events: `herd.onEvent → wiring.animalEvent` (net mode: HostSync owns
  `herd.onEvent`; events flow through `sync.*.onEvent` instead — never both).

### 3. Movement hooks (INTEGRATION-movement.md)
- `onHardLanding` → damage table `severe ? 35+(speed-19)*8 : (speed-12)*3` →
  `session.playerHit` + vignette + hurt sound.
- `onStaminaState` → 'exhausted' → HUD toast (no `setStaminaMode`/breath-audio API
  exists; adapted minimally rather than touching hud.ts).
- Sprint FOV: lerp `engine.camera.fov` → 72 + `player.targetFovBias` at 6/s,
  `updateProjectionMatrix` only while off-target.

### 4. Audio (INTEGRATION-audio.md)
- Boot: `GameAudio.get()` + `attachGestureInit()`; `startAmbient()` self-guarded
  per frame; `setListener(player x/z, viewYaw)` per frame.
- Footsteps: stepPhase from groundSpeed cadence (×2.1), surface heuristic
  `terrain.height > 62 → snow`.
- Spear: whoosh/thunk/fleshHit (positional)/pickup. Herd: trumpet on alert + kill,
  hurt on in-range trample (distant trample → positional stomp), charge rumble via
  the new `herd.charger()` accessor + `audio.chargeLoop` per frame.
- Session: death sting, win/lose stingers, squelch + pickup tick on each harvest.

## Stubbed / known gaps (honest list)
- **Session state is per-peer, not shared.** Each player runs an independent
  HuntSession: hunger, timer, meat, scores, and butcher-harvest counts do NOT sync.
  Versus-mode tribe meat over the wire needs `meat` GameEvents emitted on harvest +
  `session.addTribeMeat`/`setHunger` mirroring (protocol addition — net owner, per
  INTEGRATION-session "P3-snapshot notes"). Same carcass can currently be butchered
  3× by EVERY peer.
- **Charge rumble + trumpet are host/solo-only for charge entry**; guests never see
  CHARGE mode (modes aren't on the wire), so `charger()` returns null for them.
  Guests still hear trample stomps/trumpets via snapshot events.
- **HUD stamina bar shows session stamina, not `player.stamina`.** The two pools
  drift slightly (controls adds jump cost / walk-regen rules). Cosmetic; unifying
  needs either a session setter or HUD API — deferred to game-loop owner.
- No breathing audio / HUD stamina tint (no API); 'exhausted' = toast only.
- `spears.grantSpear()` on kill not wired (optional per session doc).
- Lobby `uiClick` sounds not added (lobby.ts is another agent's file).
- `audio.html`/sounds still not ear-verified by anyone (builder flag stands).

## Pending: WeaponSystem migration
Wired against the CURRENT `SpearSystem` API (weapons agent is mid-rewrite). When
WeaponSystem lands, re-point in main.ts:
- Constructor callbacks: `onThrow(remaining)`, `onStick(point, remaining)`,
  `onHit(targetId, zone, point)`, `onPickup(carried)` — keep session.setSpears +
  audio one-shots; ammo semantics may become per-weapon (pips assume 3 spears).
- `spears.setIntersect(hitTest.intersect)`, `spears.update(dt)`, `spears.rigState`
  → fpRig — replace with WeaponSystem equivalents.
- `damageFor(zone)` lives in net/sync.ts and is spear-tuned (20/10); atlatl/sling/
  rock damage needs a weapon-aware table AND a `weapon` field on `HitMsg` so the
  host can validate guest claims per-weapon.
- FPRig `setSkinTone` / arms-visible work is the weapons agent's; nothing here
  blocks it.

## Verification
- `bunx tsc --noEmit`: clean after each of the 4 stages (whole project).
- `bun run build`: SUCCEEDS (392ms). First attempt hit transient errors in
  `src/ui/char-preview.ts` (lobby-v2 agent mid-edit, not an integrator file);
  clean on retry after 60s. Bundle-size warning = known P7 issue, unchanged.
- Not browser-verified (integrator has no browser) — orchestrator to verify:
  solo loop (hunt→butcher→feed→starve/win), 2-tab guest animal motion + guest hit
  → host hp, host-quit migration, trample damage, audio on first click.

---

# INTEGRATION-DONE — fauna wiring pass (2026-06-11, integrator #2)

Files touched: `src/main.ts`, `src/game/wiring.ts`, `src/entities/herd-hittest.ts`,
`src/net/sync.ts`, `src/net/protocol.ts` (GameEvent ripple) + two narrow,
precedented additions: `src/entities/fauna.ts` `applyWire` ("guest-mode net
apply", mirrors herd.applyWire) and `src/game/session.ts` optional
`butcherHold/canButcher` yield params (marked "fauna yields — narrow addition",
defaults preserve mammoth behavior). `bunx tsc --noEmit` clean; `bun run build`
succeeds (443ms).

## Wired

### 1. Fauna sim + net sync
- `new Fauna(scene, terrain)` after herd; host/solo world loop runs
  `fauna.update(dt, time, threats, herd.state())` (charging mammoth routs pack).
- Threats are now `FaunaThreat[]` with `yaw` (view heading → wolves lunge from
  behind) and `hp` (self only, mirrored from session updates → pack courage).
  Remote threats carry yaw from pstate samples; hp unknown for remotes.
- Self threat id is `net.selfId` in net mode ('self' solo) so wolf `bite`
  events target a stable id across host migration. `wiring.selfId` matches.
- HostSync now takes fauna: adds `fauna.state()` as a second wire source with
  ids **offset by +1000** (`FAUNA_ID_OFFSET`, per INTEGRATION-SYNC consolidation
  note — raw deer ids 0-8 would collide with herd indices in GuestSync buffers).
- GuestSync routes kindIdx 0 → `herd.applyWire`, 1|2 → `fauna.applyWire(id-1000,…)`.
  `applyFinal` + `promoteToHost(net, herd, guest, fauna)` stamp fauna wires on
  host migration too (modes reset to GRAZE/ROAM; DEAD survives via hp<=0).

### 2. Combined hit-test + damage
- `HerdHitTest.refresh(herd, terrain, fauna?)` appends `fauna.getSpheres()`.
  **targetId scheme: `mammoth-N` | `deer-G` | `wolf-G`** — prefix is the
  `AnimalKind`, G is the fauna GLOBAL id (deer 0-8, wolf 100-103).
- main.ts DAMAGE is now `Record<ProjectileKind, Record<AnimalKind, {head;body}>>`:
  mammoth unchanged (spear 20/10, dart 24/12, stone 6/4, rock 3/2);
  spear deer 30/12 (head one-shots, 30hp), wolf 25/10 (head one-shots, 25hp);
  dart deer 30/14, wolf 25/12; stone deer 12/12 (strong vs deer, always 'body'),
  wolf 8/6; rock deer 6/4, wolf 4/3.

### 3. Net hit routing
- `HostSync.onHit` no longer drops non-mammoth: 'deer'/'wolf' HitMsgs validate
  alive via `fauna.isDead`, clamp dmg to 30 (`MAX_HIT_DMG`, covers deer head
  spear), apply `fauna.takeDamage`. HitMsg `animalId` rides UN-offset (global id).
- `reportHit(..., kind)` + `noteLocalHit(id, kind)` — attacker map keys fauna
  entries at 1000+id so kill attribution doesn't collide with mammoth indices.

### 4. Events (protocol ripple: 3 new GameEvent variants)
- `bite {targetId, dmg, x, z}` → if targetId is self: `session.playerHit(12)` +
  HUD flash + 'hurt' + positional 'fleshHit'; else positional 'fleshHit' only.
- `faunakill {animalId, kind, byPlayer, x, z}` (player kill via takeDamage) →
  kill-feed "DEER/WOLF FELLED" + "BUTCHER IT (E)" toast.
- `deerkill {x, z}` (wolves got there first) → kill-feed
  "WOLVES BROUGHT DOWN A DEER". Carcass still butcherable (steal-from-pack loop).
- Solo path: `fauna.onEvent → wiring.faunaEvent` (converts FaunaEvent → the same
  GameEvent handlers); net: HostSync owns `fauna.onEvent`, events ride snapshots.

### 5. Butcher loop
- `wiring.harvestableCarcass()` checks mammoths first, then fauna carcasses.
  Session butcher keys: mammoth = member index, fauna = 1000+global id (the
  shared `butchered` map would otherwise collide deer 0-8 with mammoth 0-6).
- Yields: mammoth +6 ×3 (unchanged), **deer +3 ×2, wolf +1 ×1**; toast shows
  the actual yield.

## New gaps (additive to the existing list)
- **No wolf growl/bite sample in audio.ts** — 'fleshHit' stands in for bite
  impact, 'hurt' for the player. Audio owner: add 'growl'/'snarl' (ambient when
  pack CIRCLEs) + a real bite snap.
- Same per-peer butcher duplication as mammoths: every peer can butcher the
  same deer/wolf carcass independently (session state still not shared).
- Remote players' hp isn't on the pstate wire, so wolf pack courage only reads
  the HOST's health; guests at low hp don't embolden the pack.
- Wolf CIRCLE/LUNGE modes aren't on the wire (same limitation as mammoth
  CHARGE): guests see correct motion but no mode-specific audio cues exist yet
  anyway.
- `deerkill` lacks attacker position context for guests' positional audio —
  event carries x/z but no sound is played for it (silent kill-feed entry).
