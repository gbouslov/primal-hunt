import * as THREE from 'three';
import type { Engine } from '../core/engine';
import type { Input } from '../core/input';
import type { Terrain } from '../world/terrain';
import type { PlayerControls } from '../player/controls';
import type { BloodVFX } from '../world/blood';
import type {
  CavemanAppearance, HitMsg, LobbyMsg, PlayerProfile, PlayerState, PlayerWire, StandingsWire,
} from '../net/protocol';
import { encodePlayer } from '../net/protocol';
import type { NetRoom } from '../net/room';
import type { GuestSync, HostSync } from '../net/sync';
import { startEvolutionGuest } from './evo-guest';
import type { Session } from '../ui/lobby';
import { GameAudio } from '../core/audio';
import { FPRig } from '../player/fp-rig';
import { WeaponSystem } from '../player/weapons';
import { DEFS, type WeaponKind } from '../player/weapon-meshes';
import { buildProfileFromRung } from '../player/species-profile';
import { EvolveFX } from '../player/evolve-fx';
import { RemoteAvatar } from '../entities/remote-avatar';
import { SpeciesMorph } from '../entities/species-morph';
import { HUD } from '../ui/hud';
import { EvoHUD } from '../ui/evo-hud';
import { SKIN_RAMPS } from '../ui/char-preview';
import { ARENA_RADIUS, EvolutionMode, pvpDamage, SLOT_COUNT } from './evolution';
import { BotManager } from './bots';
import { KILLS_PER_RUNG, maxHpAt, RUNG_COUNT, rungData, type EvoWeaponKind, type Rung } from './species-ladder';
import { PvPHitTest, type PvPTarget } from './pvp-hittest';
import { FeelManager, BreathFog } from '../core/feel';
import { Settings } from '../ui/settings';
import { WeatherSystem } from '../world/weather';
import type { EvolutionChallengeTarget } from './challenge';
import { DEFAULT_WORLD_ID, type WorldPreset } from '../world/worlds';

// EVOLUTION MODE glue. Two entry paths share this file:
//   - HOST / SOLO (net null OR net.isHost): EvolutionMode + bots filling to 12 +
//     EvoHUD + per-rung arsenal + species feel + PvP hit spheres. With net it
//     also mirrors evolve/devolve/evowin/pvpkill/phit + 1Hz standings to guests
//     (INTEGRATION-NETGAPS §3), resolves guest PvP claims (onPvpHit), tracks
//     human peers via pstate, and rides bots in snapshot players[].
//   - GUEST (net.isHost === false): delegates to startEvolutionGuest (evo-guest.ts)
//     which runs NO EvolutionMode and mirrors the host's authoritative state.

/** Ladder weapon ids → WeaponSystem kinds (robust to ladder reshapes). */
const EVO_WEAPON: Record<EvoWeaponKind, WeaponKind> = {
  rock: 'rock', sharpstone: 'sharpStone', club: 'club', sling: 'sling',
  throwstick: 'throwingStick', woodspear: 'woodenSpear', stonespear: 'spear',
  heavyspear: 'heavySpear', atlatl: 'atlatl', bow: 'bow',
};
const ERR_MAX_RAD = 0.02; // keep early-rung character without making aimed shots feel broken.
const SPEED_MUL_MIN = 0.95; // early shoulders are weaker, but throws still reach readable combat range.
const CAMP = { x: 0, z: 8 };
const SNOWLINE_Y = 62;

// ---- evo-specific presentation constants ----
// Exposure: global grade is 1.12 (hunt-tuned). Evo's bright-snow arena
// white-outs when facing the sun at that level — pull it down ~2 stops.
// Combined with the postfx evo-mode tweaks (bloom tighter, god-rays softer),
// the snow should read as textured ice rather than a featureless white sheet.
// Restored on page unload (location.reload() at round-end resets naturally).
const EVO_EXPOSURE = 0.55;
// Arm scale floor: the rung-1 arm scale (0.85) pushes the forearm elbow
// inside the 0.1m near clipping plane → arm clipped/invisible. 1.0 keeps
// the arm at canonical size while furCoverage still signals rung.
const EVO_ARM_SCALE_MIN = 1.0;

export interface EvoBootCtx {
  engine: Engine;
  input: Input;
  terrain: Terrain;
  player: PlayerControls;
  blood: BloodVFX;
  self: Session['self'];
  /** Shared world systems update (grass/sky/clouds/weather/camp/blood). */
  worldFrame: (dt: number, time: number) => void;
  /** Net room (null = solo). Host runs EvolutionMode; guests delegate to evo-guest. */
  net?: NetRoom | null;
  /** HostSync (host only): bot snapshot source + PvP claim routing. */
  host?: HostSync | null;
  /** GuestSync (guest only): delegated to evo-guest.ts. */
  guest?: GuestSync | null;
  /** Accepted share-card duel. Host/solo uses this to seed a named ghost rival. */
  challenge?: EvolutionChallengeTarget | null;
  world?: WorldPreset;
}

export function startEvolution(c: EvoBootCtx): void {
  const { engine, input, terrain, player, blood, self, worldFrame } = c;
  const net = c.net ?? null;
  // Guest path: no EvolutionMode here — the host is authoritative.
  if (net && !net.isHost && c.guest) {
    startEvolutionGuest({ engine, input, terrain, player, blood, self, net, guest: c.guest, worldFrame, world: c.world });
    return;
  }
  const host = c.host ?? null;
  const audio = GameAudio.get();
  audio.attachGestureInit();
  const hud = new HUD();
  hud.showHuntChrome(false); // vitals/compass/killfeed only — no hunger/spears
  const evoHud = new EvoHUD();
  evoHud.setLocalId(self.id);
  const fx = new EvolveFX();
  const fpRig = new FPRig(engine.camera, engine.scene);
  const feel = new FeelManager();
  const breath = new BreathFog(engine.camera, engine.scene);
  const settings = new Settings({
    relock: () => input.lock(),
    setQuality: (q) => engine.setQuality(q),
    setMasterVolume: (v) => audio.setMasterVolume(v),
    setSfxVolume: (v) => audio.setSfxVolume(v),
    setReduceBlood: (on) => blood.setReduceBlood?.(on),
    quitMatch: () => location.reload(),
  });
  settings.attach();
  const skin = new THREE.Color(
    SKIN_RAMPS[self.appearance.species][Math.min(4, Math.max(0, self.appearance.skinTone))]);

  const seed = Date.now() >>> 0;
  const evo = new EvolutionMode({ seed, terrain, camp: CAMP });
  // Human roster = self + connected peers (party play). Bots fill the rest to 12.
  // Peers are fixed at BEGIN (everyone's connected by then); late hellos only
  // refine names. Guests render bots via snapshots, so seed mismatch is harmless.
  const humanIds = net ? [self.id, ...net.peers] : [self.id];
  const bots = new BotManager(terrain, {
    count: Math.max(0, SLOT_COUNT - humanIds.length),
    seed,
    arena: { cx: CAMP.x, cz: CAMP.z, r: ARENA_RADIUS },
    openingCount: 2,
    openingRadius: 36,
    reservedProfiles: c.challenge ? [{ name: c.challenge.ghostName, rung: c.challenge.rung }] : undefined,
  });
  const names = new Map<string, string>([[self.id, self.name]]);
  for (const p of bots.profiles()) names.set(p.id, p.name);
  evo.setRoster([
    { id: self.id, name: self.name, isBot: false },
    ...humanIds.filter((id) => id !== self.id).map((id) => ({ id, name: names.get(id) ?? id, isBot: false })),
    ...bots.profiles().map((p) => ({ id: p.id, name: p.name, isBot: true })),
  ]);
  const nameOf = (id: string): string => names.get(id) ?? id;
  // Remote human peers tracked by pstate (positions for evo boundary + bot
  // targeting + PvP) with a host-side hp ledger (bots own their own hp).
  const peerHp = new Map<string, number>();
  const peerProfiles = new Map<string, PlayerProfile>();
  for (const id of humanIds) if (id !== self.id) peerHp.set(id, maxHpAt(1));

  let myRung: Rung = 1;
  let myHp = maxHpAt(1);
  let selfDead = false;
  let revengeTargetId: string | null = null;
  let firstBloodSeen = false;
  const formant = (r: Rung): number => (r - 1) / (RUNG_COUNT - 1);
  const pvp = new PvPHitTest();
  const dirTmp = new THREE.Vector3();

  // ---- per-rung self feel: camera/locomotion + FP arms + arsenal ----
  const applySelfRung = (rung: Rung): void => {
    const d = rungData(rung);
    player.applySpeciesProfile(buildProfileFromRung(rung)); // 0.8s ease IS the growth
    player.lookInertia = (1 - formant(rung)) * 0.6; // rung 1 heavy/stooped, top rung crisp
    fpRig.setSpeciesLook({
      furCoverage: d.furCoverage,
      // EVO_ARM_SCALE_MIN=1.0: rung-1 scale of 0.85 pushes the forearm elbow
      // inside the 0.1m near plane → arm invisible. Keep at full scale; rung
      // feel is communicated via furCoverage + locomotion, not arm shrinkage.
      armScale: Math.max(EVO_ARM_SCALE_MIN, d.heightScale),
      skinTone: skin,
    });
    const wk = EVO_WEAPON[d.weapon];
    weapons.configure({
      allowed: [wk],
      current: wk,
      ammoOverrides: { [wk]: DEFS[wk].maxCarry },
      accuracyErrorRad: ERR_MAX_RAD * (1 - formant(rung)),
      throwSpeedMul: SPEED_MUL_MIN + (1 - SPEED_MUL_MIN) * formant(rung),
    });
  };

  // ---- unified host-side damage ledger (bots own their hp; humans tracked here).
  // Returns {dead} WITHOUT registering the kill — callers attribute (registerKill
  // vs registerDeath) exactly as the bot path always has. ---------------------
  const isPeer = (id: string): boolean => peerHp.has(id);
  const damagePlayer = (
    victimId: string, dmg: number, dir: { x: number; z: number }, fromId: string,
  ): { dead: boolean } => {
    if (isPeer(victimId)) {
      const hp = Math.max(0, (peerHp.get(victimId) ?? maxHpAt(evo.rungOf(victimId))) - dmg);
      peerHp.set(victimId, hp);
      host?.broadcastEvent({ type: 'phit', targetId: victimId, byPlayer: fromId, dmg, hp });
      return { dead: hp <= 0 };
    }
    return { dead: bots.applyDamage(victimId, dmg, dir, fromId).dead };
  };

  // Register a kill in EvolutionMode AND mirror a pvpkill to guests (kill feed).
  const registerKill = (killerId: string, victimId: string, melee: boolean): void => {
    const beforeRung = evo.rungOf(killerId);
    const revenge = killerId === self.id && victimId === revengeTargetId;
    const firstBlood = !firstBloodSeen && killerId !== victimId;
    host?.broadcastEvent({ type: 'pvpkill', killerId, victimId, melee });
    evo.registerKill(killerId, victimId, melee);
    if (firstBlood) {
      firstBloodSeen = true;
      if (killerId !== self.id) evoHud.showMoment('FIRST BLOOD', nameOf(killerId), 'The ladder wakes.');
    }
    if (revenge) revengeTargetId = null;
    if (killerId === self.id && evo.rungOf(killerId) === beforeRung) {
      const mine = evo.standings().find((st) => st.id === self.id);
      if (revenge) evoHud.showRevenge(nameOf(victimId));
      else if (mine && (mine.rungKills ?? 0) > 0) evoHud.showKillProgress(mine.rungKills ?? 0, KILLS_PER_RUNG);
    } else if (revenge) {
      hud.toast(`REVENGE: ${nameOf(victimId).toUpperCase()}`, 2600);
    }
  };

  // ---- damage out of the local player (projectiles + melee → bots OR humans) ----
  const hitTarget = (
    targetId: string, zone: 'head' | 'body', mul: number, melee: boolean, point: THREE.Vector3,
  ): void => {
    if (evo.frozen || selfDead || evo.isInvulnerable(targetId) || !evo.isAlive(targetId)) return;
    const dmg = Math.max(1, Math.round(pvpDamage(myRung, zone) * mul));
    engine.camera.getWorldDirection(dirTmp);
    const snowy = terrain.height(point.x, point.z) > 52;
    blood.spray(point, dirTmp, dmg / 60, snowy);
    blood.decal(point.x, point.z, 0.3 + (dmg / 60) * 0.8, snowy);
    feel.hit(zone, true); // PvP connect — true = player timing (head longer) + crosshair flare
    const { dead } = damagePlayer(targetId, dmg, { x: dirTmp.x, z: dirTmp.z }, self.id);
    if (dead) {
      feel.kill(); // kill slow-mo savor + kill flare
      hud.addKill(`YOU FELLED ${nameOf(targetId).toUpperCase()}`);
      audio.play('boneCrunch', { x: point.x, z: point.z });
      registerKill(self.id, targetId, melee);
    }
  };

  // ---- damage into the local player ----
  const hurtSelf = (dmg: number, killerId: string | null, melee: boolean): void => {
    if (selfDead || dmg <= 0 || evo.isInvulnerable(self.id)) return;
    myHp -= dmg;
    hud.flashDamage();
    feel.damageTilt(null, player.viewYaw); // straight nod (attacker dir not threaded yet)
    audio.play('hurt');
    audio.grunt(formant(myRung));
    if (myHp > 0) return;
    myHp = 0;
    selfDead = true;
    hud.setDeathVisible(true, 'THE LADDER RECLAIMS YOU — RESPAWNING…');
    audio.play('death');
    if (killerId) {
      revengeTargetId = killerId;
      hud.toast(`${nameOf(killerId).toUpperCase()} IS YOUR NEMESIS`, 2600);
      registerKill(killerId, self.id, melee);
    }
    else evo.registerDeath(self.id);
  };

  // ---- weapons (evolution arsenal; intersects PvP spheres, not animals) ----
  const weapons = new WeaponSystem(
    engine.camera, terrain, engine.scene, engine.renderer.domElement,
    {
      onThrow: (kind) => {
        audio.grunt(formant(myRung));
        if (kind === 'arrow') { audio.play('bowLoose'); audio.play('arrowWhoosh'); }
        else audio.play('whoosh');
      },
      onStick: (point) => audio.play('thunk', { x: point.x, z: point.z }),
      onHitAny: (targetId, zone, point, kind, power) => {
        audio.play('fleshHit', { x: point.x, z: point.z });
        if (zone === 'head') audio.play('boneCrunch', { x: point.x, z: point.z });
        hitTarget(targetId, zone, kind === 'arrow' ? 0.5 + 0.5 * power : 1, false, point);
      },
      onMeleeSwing: () => audio.play('meleeWhoosh'),
      onMeleeHit: (targetId, point, weapon) => {
        audio.play(weapon === 'club' ? 'clubThud' : 'punch', { x: point.x, z: point.z });
        hitTarget(targetId, 'body', 1, rungData(myRung).melee !== 'none', point);
      },
      onSwitch: () => audio.play('uiClick'),
      onPickup: () => audio.play('pickup'),
    },
    {
      isAimKeyDown: () => input.down('KeyF'),
      isActive: () => input.locked && !evo.frozen && !selfDead,
      isKeyDown: (code: string) => input.down(code),
    },
  );
  weapons.setIntersect((from, to) => pvp.intersect(from, to));
  weapons.setMeleeIntersect((o, d, r, a) => pvp.melee(o, d, r, a));
  weapons.setFeel(feel); // melee connect hitstop fires from inside WeaponSystem (onStrike)
  weapons.onLunge = (dir, speed, dur) => player.lunge(dir, speed, dur);
  feel.onHitmarker = (k) => hud.hitmarker(k);
  feel.onHeartbeat = (i) => { hud.pulseVignette(i); audio.play('hurt'); };

  // ---- bots (+ human peers) rendered via the remote-avatar path ----
  const avatars = new Map<string, RemoteAvatar>();
  const rungs = new Map<string, Rung>();
  const addAvatar = (id: string, app: Partial<CavemanAppearance>, name: string): void => {
    const av = new RemoteAvatar(engine.scene, app, name);
    avatars.set(id, av);
    rungs.set(id, 1);
    void av.ready.then(() => { if (av.realistic) SpeciesMorph.apply(av.realistic, rungs.get(id) ?? 1); });
  };
  for (const p of bots.profiles()) addAvatar(p.id, p.appearance ?? { species: p.species }, p.name);
  for (const id of humanIds) if (id !== self.id) addAvatar(id, { species: 'sapiens' }, nameOf(id));
  const morphTo = (id: string, rung: Rung): void => {
    const from = rungs.get(id) ?? 1;
    rungs.set(id, rung);
    const av = avatars.get(id);
    if (av?.realistic) SpeciesMorph.transition(av.realistic, from, rung, 0.8);
  };

  // ---- EvolutionMode events (host mirrors them all to guests; no-op solo) ----
  evo.on('evolve', ({ id, rung }) => {
    if (!isPeer(id)) bots.setTier(id, rung);
    host?.broadcastEvent({ type: 'evolve', id, rung });
    if (id !== self.id) {
      morphTo(id, rung);
      if (rung === RUNG_COUNT) evoHud.showMoment('BOW IN THE SNOW', nameOf(id), 'One kill from ending the line.');
      return;
    }
    myRung = rung;
    myHp = maxHpAt(rung); // a new body, whole again
    applySelfRung(rung);
    fx.evolve();
    audio.evolveSting();
    evoHud.showEvolve(rung);
  });
  evo.on('demote', ({ id, rung }) => {
    if (!isPeer(id)) bots.setTier(id, rung);
    host?.broadcastEvent({ type: 'devolve', id, rung });
    if (id !== self.id) {
      morphTo(id, rung);
      evoHud.showMoment('BONKED BACK', nameOf(id), 'The ladder gives, then takes.');
      return;
    }
    myRung = rung;
    applySelfRung(rung);
    fx.demote();
    audio.demoteSting();
    audio.grunt(0);
    evoHud.showDemote(rung);
  });
  evo.on('respawn', ({ id, x, z, rung }) => {
    if (id === self.id) {
      player.position.set(x, terrain.height(x, z) + 1.7, z);
      myRung = rung;
      myHp = maxHpAt(rung);
      selfDead = false;
      hud.setDeathVisible(false);
      applySelfRung(rung);
    } else if (isPeer(id)) {
      peerHp.set(id, maxHpAt(rung)); // guests teleport themselves; host just restores hp
    } else {
      bots.setTier(id, rung);
      bots.respawnAt(id, x, z);
    }
  });
  evo.on('boundary', ({ id, dmg }) => {
    if (id === self.id) {
      hud.toast('TURN BACK — THE HUNT-HORN SOUNDS', 900);
      hurtSelf(dmg, null, false);
    } else {
      const { dead } = damagePlayer(id, dmg, { x: 0, z: 0 }, '');
      if (dead) evo.registerDeath(id);
    }
  });
  evo.on('update', (s) => evoHud.setStandings(s));
  evo.on('win', ({ id, standings }) => {
    host?.broadcastEvent({ type: 'evowin', id });
    evoHud.showWin(id, standings, () => location.reload());
  });
  evo.on('restart', () => location.reload());
  evo.on('phase', ({ phase }) => {
    if (phase === 'live') hud.toast('EVOLVE — TWO KILLS CLIMB A RUNG', 3000);
  });

  // ---- bot attacks: brain decides WHEN, evolution.ts rolls IF (canon) ----
  const lastStates = new Map<string, PlayerState>();
  bots.onEvent((e) => {
    if (e.type === 'botDeath') {
      if (e.by !== self.id) hud.addKill(`${nameOf(e.botId).toUpperCase()} FELL`);
      return;
    }
    if (e.type !== 'botAttack' || evo.frozen || evo.isInvulnerable(e.targetId)) return;
    const b = lastStates.get(e.botId);
    if (!b) return;
    const onSelf = e.targetId === self.id;
    if (onSelf && selfDead) return;
    const t = onSelf ? null : lastStates.get(e.targetId);
    if (!onSelf && !t) return;
    const tx = onSelf ? player.position.x : t!.x;
    const tz = onSelf ? player.position.z : t!.z;
    const tEyeY = onSelf ? player.position.y : t!.y;
    const tSpeed = onSelf ? player.groundSpeed : 2; // bot speeds not tracked — fair middle
    const rung = evo.rungOf(e.botId);
    const d = Math.hypot(tx - b.x, tz - b.z);
    const crouched = tEyeY - terrain.height(tx, tz) < 1.4;
    const { hit, zone } = evo.botAttackRoll(rung, d, tSpeed, crouched);
    if (!hit) return;
    const melee = rungData(rung).melee === 'only';
    const dmg = pvpDamage(rung, zone);
    if (onSelf) {
      hurtSelf(dmg, e.botId, melee);
    } else {
      const { dead } = damagePlayer(e.targetId, dmg, { x: tx - b.x, z: tz - b.z }, e.botId);
      if (dead) registerKill(e.botId, e.targetId, melee);
    }
  });

  // ---- frame loop ----
  const positions = new Map<string, { x: number; z: number }>();
  const targets: PvPTarget[] = [];
  const humans: PlayerState[] = [];
  let rigBob = 0;
  let stepPhase = 0;
  let prevDraw = 0;
  player.onJump = () => audio.grunt(formant(myRung));
  applySelfRung(1);

  // ---- evo presentation boot ----
  // Bug #3 + residual polish: pull exposure down + tighten bloom/god-rays/grain
  // so the sun-facing snow arena reads as textured snow, not a white sheet.
  // engine.setEvoMode(true) adjusts bloom (threshold 0.85→0.92, radius 0.62→0.40),
  // god-rays weight (0.26→0.12), and film grain (0.035→0.018 — kills the noise band).
  // All values are evo-scoped; hunt gets byte-identical values at setEvoMode(false).
  // The location.reload() at round-end naturally reconstructs PostFX with hunt defaults.
  engine.renderer.toneMappingExposure = EVO_EXPOSURE;
  engine.setEvoMode(true);

  // Snow forward-scatter: reduce uScatterGain 1.4→0.4 so the bright halo toward
  // the sun doesn't create a noisy particle band in the darker evo sky.
  // WeatherSystem.instance is set at construction (main.ts line ~57); if somehow
  // null (unit tests, future refactors) this is a graceful no-op.
  WeatherSystem.instance?.setScatterGain(0.4);

  // Fog density: INTEGRATION-evofix.md candidate fix. The evo arena is a flat
  // snow field — increasing fog density separates the ground-snow from the sky
  // horizon and adds aerial perspective depth at ARENA_RADIUS range.
  // Factor 1.8× is conservative; bot silhouettes at ~60m remain readable.
  // setFogDensityScale updates baseFogDensity so gust pulses compound correctly
  // rather than overwriting the evo boost each frame (see INTEGRATION-evopolish.md).
  WeatherSystem.instance?.setFogDensityScale(1.8);

  // Bug #7: hide the #intro "PRIMAL HUNT / Click to enter" overlay immediately.
  // In hunt mode it hides on pointer-lock; evo starts frozen (10s warmup) so
  // the overlay stays visible until the player clicks — jarring over the live world.
  document.getElementById('intro')?.remove();
  installEvoLockPrompt(input);

  hud.toast(c.challenge ? `HUNT ${c.challenge.ghostName.toUpperCase()}` : '11 RIVALS · LAST SPECIES STANDING', 4000);

  // Debug/e2e handle — mirrors the hunt path's window.__ph so boot is observable.
  // bots.state() returns live positions for first-contact and combat assertions.
  (window as unknown as Record<string, unknown>).__ph = {
    engine, terrain, player, evo, net, mode: 'evolution', world: c.world ?? { id: DEFAULT_WORLD_ID },
    evoChallenge: c.challenge ?? null,
    bots: { state: () => bots.states(), profiles: () => bots.profiles() },
    localStanding: () => evo.standings().find((st) => st.id === self.id),
    evoDebug: {
      localKill: (victimId?: string) => {
        const victim = victimId ?? evo.standings().find((st) => st.id !== self.id && st.alive)?.id;
        if (!victim) return null;
        registerKill(self.id, victim, false);
        return evo.standings().find((st) => st.id === self.id) ?? null;
      },
      localDeathBy: (killerId?: string) => {
        const killer = killerId ?? evo.standings().find((st) => st.id !== self.id && st.alive)?.id;
        if (!killer) return null;
        hurtSelf(999, killer, false);
        return { killer, name: nameOf(killer), revengeTarget: revengeTargetId };
      },
      clearRevenge: () => { revengeTargetId = null; },
    },
    myRung: () => myRung,
    locked: () => input.locked,
  };

  const myState = (): PlayerState => ({
    id: self.id, x: player.position.x, y: player.position.y, z: player.position.z,
    yaw: player.viewYaw, pitch: player.viewPitch,
    anim: player.groundSpeed > 6 ? 'run' : player.groundSpeed > 0.4 ? 'walk' : 'idle',
    species: self.species, name: self.name, hp: myHp,
  });

  // ---- net (host): bots ride snapshots, guest claims resolve here, standings 1Hz ----
  const peerStates = new Map<string, PlayerState>(); // remote human peers from pstate
  if (net && host) {
    // Bots ride snapshot players[] (guests render them like remote humans).
    host.setPlayersSource((): PlayerWire[] =>
      bots.states().map((s) => encodePlayer({ ...s, hp: 100 })));
    // Guest PvP claim: validate (alive/invuln) + clamp to attacker's rung, then resolve.
    host.onPvpHit = (hit: HitMsg, from: string): void => {
      const victimId = hit.targetPlayerId;
      if (!victimId || evo.frozen || evo.isInvulnerable(victimId) || !evo.isAlive(victimId)) return;
      const clamp = pvpDamage(evo.rungOf(from), hit.zone);
      const dmg = Math.max(1, Math.min(hit.dmg ?? clamp, clamp));
      const melee = false; // guests only claim projectiles; melee demote is host-local
      const { dead } = damagePlayer(victimId, dmg, { x: hit.dirX, z: hit.dirZ }, from);
      if (dead) {
        hud.addKill(`${nameOf(from).toUpperCase()} FELLED ${nameOf(victimId).toUpperCase()}`);
        registerKill(from, victimId, melee);
      }
    };
    // Late hellos refine peer names (slots already exist from net.peers at boot).
    net.onLobby((msg: LobbyMsg, fromId: string) => {
      if (msg.kind === 'hello' || msg.kind === 'update') {
        names.set(fromId, msg.member.name);
        peerProfiles.set(fromId, { ...msg.member, id: fromId });
      } else if (msg.kind === 'pstate' && fromId !== self.id) {
        const s = decodePlayerWire(msg.w, fromId);
        peerStates.set(fromId, s);
        if (typeof s.hp === 'number') peerHp.set(fromId, s.hp); // mirror for the wounded-flank read
      }
    });
    net.sendLobby({ kind: 'hello', member: { ...self, ready: true } });
  }
  const decodePlayerWire = (w: PlayerWire, id: string): PlayerState => ({
    id, x: w[1], y: w[2], z: w[3], yaw: w[4], pitch: w[5],
    anim: w[6] === 2 ? 'run' : w[6] === 1 ? 'walk' : 'idle',
    species: peerProfiles.get(id)?.species ?? 'sapiens', name: nameOf(id), hp: w[7] ?? 100,
  });
  let standAccum = 0;
  let pstateAccum = 0;
  const broadcastStandings = (): void => {
    if (!net) return;
    net.sendLobby({
      kind: 'standings', t: 0,
      s: evo.standings().map((st): StandingsWire =>
        [st.id, st.name, st.rung, st.kills, st.alive ? 1 : 0, st.rungKills ?? 0]),
    });
  };

  engine.prewarmGpu();
  engine.start((dt, time) => {
    const realDt = dt;   // wall-clock dt for impulses/breath/heartbeat
    dt = feel.scale(dt); // dilated sim dt (hitstop + kill slow-mo) — feeds everything below
    player.sensMul = settings.sensMul;
    player.invertY = settings.invertY;
    const live = !evo.frozen && !selfDead;
    if (live) {
      player.update(dt);
      weapons.update(dt);
    } else {
      input.consumeMouse(); // discard deltas so unfreezing doesn't snap the view
    }
    if (weapons.drawPhase > 0 && prevDraw === 0) audio.play('bowDraw');
    prevDraw = weapons.drawPhase;
    rigBob = player.groundSpeed > 0.5 ? rigBob + dt * (2.8 + player.groundSpeed) : 0;
    fpRig.update(dt, weapons.rigState, rigBob, weapons.currentWeapon, weapons.spinPhase);

    humans.length = 0;
    if (live) humans.push(myState());
    for (const [id, s] of peerStates) if (evo.isAlive(id)) humans.push(s); // bots target peers too
    if (!evo.frozen) bots.update(dt, time, humans);
    lastStates.clear();
    positions.clear();
    targets.length = 0;
    const addTarget = (s: PlayerState): void => {
      lastStates.set(s.id, s);
      positions.set(s.id, { x: s.x, z: s.z });
      targets.push({ id: s.id, x: s.x, eyeY: s.y, z: s.z, scale: rungData(evo.rungOf(s.id)).hitboxScale });
      const av = avatars.get(s.id);
      if (av) { av.setVisible(true); av.apply(s); }
    };
    for (const s of bots.states()) addTarget(s); // dead bots are omitted until respawn
    for (const [id, s] of peerStates) if (evo.isAlive(id)) addTarget(s); // remote humans
    for (const [id, av] of avatars) {
      if (!lastStates.has(id)) av.setVisible(false);
      av.update(dt, time);
    }
    if (!selfDead) positions.set(self.id, { x: player.position.x, z: player.position.z });
    pvp.refresh(targets);
    evo.update(dt, positions);
    evoHud.setPhase(evo.phase, evo.phaseTimeLeft);

    if (net && host) {
      host.update(dt); // 10Hz snapshot (bots ride players[]) — no-op between ticks
      pstateAccum += dt;
      if (pstateAccum >= 0.1) { pstateAccum = 0; net.sendLobby({ kind: 'pstate', t: time, w: encodePlayer(myState()) }); }
      standAccum += dt;
      if (standAccum >= 1) { standAccum = 0; broadcastStandings(); }
    }

    // FOV stretch + listener + footsteps (hunt-glue equivalent, no session)
    const targetFov = settings.fov + player.targetFovBias + weapons.aimFovPinch;
    if (Math.abs(engine.camera.fov - targetFov) > 0.01) {
      engine.camera.fov += (targetFov - engine.camera.fov) * Math.min(1, 6 * dt);
      engine.camera.updateProjectionMatrix();
    }
    audio.setListener(player.position.x, player.position.z, player.viewYaw);
    audio.startAmbient();
    stepPhase += player.groundSpeed * dt * 2.1;
    if (stepPhase > 1) {
      stepPhase = 0;
      if (live && player.groundSpeed > 0.5) {
        const snow = terrain.height(player.position.x, player.position.z) > SNOWLINE_Y;
        audio.footstep(snow ? 'snow' : 'grass');
      }
    }
    hud.setCompass(player.viewYaw);
    hud.setVitals((myHp / maxHpAt(myRung)) * 100, player.stamina);
    worldFrame(dt, time);
    // Camera impulse + low-hp feel + breath ride REAL dt so slow-mo doesn't freeze them.
    feel.applyTo(engine.camera, realDt);
    feel.lowHpPulse((myHp / maxHpAt(myRung)) * 100, realDt);
    breath.update(realDt, Math.max(0, 1 - player.stamina / 25));
    if (player.groundSpeed > 7) breath.exhale(0.5); // sprint exhale (rate-limited by pool)
    if (input.locked) settings.noteLocked();
  });
}

function installEvoLockPrompt(input: Input): void {
  if (!document.getElementById('ph-evo-lock-style')) {
    const s = document.createElement('style');
    s.id = 'ph-evo-lock-style';
    s.textContent = `
.ph-evo-lock{position:fixed;inset:0;z-index:902;display:grid;place-items:center;pointer-events:auto;border:0;
  padding:0;cursor:pointer;font-family:'Avenir Next Condensed','Arial Narrow','Helvetica Neue',sans-serif;color:#ece4d2;
  background:radial-gradient(circle at 50% 44%,rgba(10,12,15,.16),rgba(5,7,9,.62));transition:opacity .18s}
.ph-evo-lock.is-hidden{opacity:0;pointer-events:none}
.ph-evo-lock-card{display:block;text-align:center;text-shadow:0 2px 14px rgba(0,0,0,.9)}
.ph-evo-lock-k{display:block;font-size:12px;letter-spacing:.42em;color:#e0a35c;margin-bottom:8px}
.ph-evo-lock-t{display:block;font-size:clamp(28px,5vw,52px);letter-spacing:.12em;font-weight:800}
.ph-evo-lock-sub{display:block;margin-top:8px;font-size:13px;letter-spacing:.2em;color:#aeb7bd}`;
    document.head.append(s);
  }
  document.querySelector('.ph-evo-lock')?.remove();
  const root = document.createElement('button');
  root.className = 'ph-evo-lock';
  root.type = 'button';
  root.innerHTML = '<span class="ph-evo-lock-card"><span class="ph-evo-lock-k">THE LADDER IS LIVE</span>'
    + '<span class="ph-evo-lock-t">ENTER EVOLUTION</span>'
    + '<span class="ph-evo-lock-sub">CLICK TO TAKE THE FIRST FORM</span></span>';
  const update = (): void => {
    root.classList.toggle('is-hidden', input.locked);
  };
  root.addEventListener('click', () => { input.lock(); update(); });
  document.addEventListener('pointerlockchange', update);
  document.body.append(root);
  update();
}
