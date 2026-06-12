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

---

# INTEGRATION-DONE — pass 3 (2026-06-11, integrator #3)

Files touched: `src/main.ts`, `src/game/wiring.ts`, `src/core/engine.ts` (1 line),
`src/ui/hud.ts` (additive only), `src/ui/lobby.ts` (mode-select only),
`src/entities/remote-avatar.ts` (rewrite), `src/world/vegetation.ts` (SHELL §3
2-line lazy-import diff only). New files: `src/game/evo-wiring.ts`,
`src/game/pvp-hittest.ts`. `bunx tsc --noEmit` exit 0 (whole project);
`bun run build` succeeds in 325ms — eager set ~426 kB gz (index 89 + three 163 +
postfx 152 + trystero 21.5), ez-tree 2,986 kB gz now a LAZY chunk.

## Wired

### 1. Atmosphere + world (INTEGRATION-atmosphere / -terrain)
- `SkySystem(scene, renderer)` → PMREM sky IBL on. `CloudSystem` + `WeatherSystem`
  (after sky, reads fog) constructed + updated per frame. `IceWater`/`Debris`
  static; `Camp` with `camp.update(dt)` ember flicker.
- `engine.setQuality('low')` now also drops god rays (`setGodRaysEnabled`).
- Common per-frame world updates extracted to a `worldFrame(dt,time)` closure
  shared by hunt and evolution loops.

### 2. Avatars (INTEGRATION-avatar / -lobby2 ripple)
- `remote-avatar.ts` rewritten: `RealisticAvatar` from the peer's
  `appearance`, automatic `Caveman` fallback when `.ready` rejects. Gender/species-
  aware eye height; per-frame `update(dt,time)` drives clips; speed01 derived
  from displacement; `setLook(0, pitch)`; exposes `.realistic` for SpeciesMorph
  and `.setVisible()` for dead-bot hiding.
- main.ts: `setAvatarCtor(RealisticAvatar)` at boot (prod lobby preview),
  `profiles` store full member (appearance+loadout), helloMsg sends full self,
  remote avatars get the wire appearance, avatar.update called every frame.
- `weapons.configure({ current: self.loadout })` = lobby weapon-of-choice spawns
  equipped. `fpRig.setSkinTone` + `setSpeciesLook({fur 0, arm 1})` from the
  SKIN_RAMPS swatch — FP arms match the customized hunter.

### 3. Guide + compass markers (INTEGRATION-guide)
- Guide constructed in hunt boot; wiring hooks: lowHunger (<40), lowStamina
  (exhausted), damaged (trample + bite), killAnimal, meatGained, nearSpear
  (onStick), weaponReady (after weapons), setMode on roster flip.
- `hud.setMarkers(bearingsDeg)` additive API — amber diamond pips on the compass
  tape; `wiring.markers()` feeds live herd + deer centroid bearings per frame.

### 4. Blood (INTEGRATION-blood)
- onHit → spray + ground decal (snowy >52m), optimistic on guests; wounded-trail
  sampler `bloodTrail()` in `wiring.frame` (drip per ~2m below WOUND_HP, host,
  solo AND guests via applyWire state); butcher success → growing gore decal +
  0.45 upward spray; `blood.update` in worldFrame.

### 5. NETGAPS §1/§2/§4 (shared hunt state + hp wire)
- §1a-1g applied verbatim: `attachSession`/`setNetRole('guest')`, wiring
  `sendAct`/`isGuest`, meat/feed/hunger GameEvent branches, guest feed + butcher
  act-forwarding ('CLAIMING…' until the host's 'meat' grant), promotion passes
  session + flips isGuest. §1h skipped (FAUNA_YIELD kept — cosmetic cleanup).
- §2: `myState()` carries hp; remote threats carry `s.hp` (wolf courage).

### 6. SHELL §3 + §4
- vegetation.ts: ez-tree behind `import('./trees')`, `buildVegetation` async
  (trees pop in ~a frame after the lazy chunk lands). main.ts `void`s the call.
- `showLoading()/hideLoading()` wrap bootGame.

### 7. Audio polish touchpoints (INTEGRATION-AUDIOPOLISH)
- bite → `biteSnap` at location (+hurt for self); head hits → `boneCrunch`;
  melee swing → `meleeWhoosh`; club/fist connect → `clubThud`/`punch` (evolution);
  bow → `bowDraw` (draw start), `bowLoose` + `arrowWhoosh` (release).
- `wiring.animalBeds()`: gallopLoop (nearest deer wire speed01>0.6),
  mammothIdleLoop (nearest mammoth speed01<0.15 within 35m), wolfGrowl every
  3-6s while a live wolf is within 18m — all derived from animal wires, no new
  entity APIs.

### 8. EVOLUTION MODE (lobby cards → full solo loop)
- Lobby title screen: THE HUNT | EVOLUTION cards (reuses ph-card styling),
  persisted in `ph-look-v1`; `Session.mode`; host start msg sends `mode`; guests
  honor `msg.mode ?? 'hunt'`. CREATE/JOIN gated with "EVOLUTION IS SOLO VS 11
  BOTS — ONLINE SOON" while evolution is picked.
- `src/game/evo-wiring.ts` `startEvolution()`: EvolutionMode (5-rung ladder-v2
  consumed via RUNG_COUNT/rungData — no hardcoded counts) + BotManager (11 bots)
  + EvoHUD (ladder/banners/countdown/win screen) + HUD (vitals/compass/killfeed,
  hunt chrome hidden, death overlay) + EvolveFX + evolve/demote stings + grunt
  formant on jump/throw/hurt.
- Per-rung self feel: `applySpeciesProfile(buildProfileFromRung)` (0.8s growth),
  `fpRig.setSpeciesLook` (pelt recedes, arms rescale, own skin tone),
  `weapons.configure` per rung via `EVO_WEAPON` (ladder EvoWeaponKind →
  WeaponSystem kind), error cone ±5°→0 and throw speed 0.85→1 up the ladder,
  ammo refilled per rung.
- PvP: `src/game/pvp-hittest.ts` — head sphere 0.25r at eye + vertical body
  capsule (0.34r), scaled by ladder hitboxScale; projectiles via setIntersect,
  melee via 3-ray-fan setMeleeIntersect. Bots damaged through
  `bots.applyDamage` → `evo.registerKill` (melee kills demote per canon: ladder
  melee !== 'none' for self, === 'only' for bots).
- Bot attacks: `botAttack` event → `evo.botAttackRoll(rung, dist, speed,
  crouched)` → `pvpDamage` → self hp ledger or bot damage. Boundary ticks hurt
  self/bots; deaths → registerDeath. Respawns teleport + heal to maxHpAt(rung).
- Bots render via the RemoteAvatar path from `bots.states()` (dead = hidden);
  `SpeciesMorph.apply(rung 1)` on load, `.transition(from, to, 0.8s)` on
  evolve/demote — others SEE your rung. Win → EvoHUD walk-off + restart
  (location.reload). Fully offline playable: solo = you + 11 bots.

## Stubbed / gaps (honest list)
- **Net evolution NOT playable.** Lobby gates EVOLUTION to solo, so no desync is
  reachable. The whole NETGAPS §3 surface (broadcastEvent mirrors, onPvpHit host
  resolution, reportPvpHit guest claims, setPlayersSource bot wires, 1Hz
  standings msg, guest mirror boot path) is landed in src/net but UNCONSUMED.
  Lifting = wire §3 in evo-wiring + a guest-lite boot path + remove the 2 lobby
  gates. Noted in INTEGRATION-NEEDS.md.
- Evolution warmup/death freezes mouse look entirely (PlayerControls has no
  look-only update); accumulated deltas are discarded so unfreeze doesn't snap.
- Bot-vs-bot `botAttackRoll` target speed approximated at 2 m/s (bot states
  don't carry speed); self uses real groundSpeed.
- SpeciesMorph only attaches to RealisticAvatar — Caveman-fallback bots show no
  rung morph (ladder HUD still tracks them).
- `projectileThreats` not fed to `bots.update` — bots don't duck incoming fire.
- `iceAmbient` not wired (no `water.onIce(x,z)` API — water owner);
  `deerSnort` not wired (no fauna alert event — fauna owner).
- Audio beds infer modes from wire speed01 (graze <0.15, flee >0.6, growl =
  proximity) — close enough but not mode-exact.
- Evolution demote keeps current hp (heal happens on evolve/respawn only) —
  design choice, revisit in tuning.
- `EVOLUTION_TIERS` in weapon-meshes.ts is stale (11 entries vs 5-rung ladder);
  evo-wiring deliberately uses `rungData().weapon` instead. Weapons owner may
  delete it.
- Line budgets: main.ts 312, wiring.ts 311, evo-wiring.ts 347 — over the 300
  guideline; next refactor split candidates noted in PROGRESS.
- NOT browser-verified (integrator has no browser). Verifier checklist:
  atmosphere (sun disc az 205°, rays behind trees, gone on quality low; snow +
  60-120s gusts; IBL blue shadow fill), rigged remote avatars + lobby preview in
  PROD build, compass pips track herd/deer, blood trails after wounding a deer,
  guide tips fire once each, full evolution match solo (warmup → climb → morphs
  on bots → win walk-off → restart), 2-tab hunt: butcher dedup + Q-feed sync +
  guest avatar appearance.
