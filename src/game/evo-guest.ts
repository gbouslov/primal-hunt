import * as THREE from 'three';
import type { Engine } from '../core/engine';
import type { Input } from '../core/input';
import type { Terrain } from '../world/terrain';
import type { PlayerControls } from '../player/controls';
import type { BloodVFX } from '../world/blood';
import type { NetRoom } from '../net/room';
import type { GuestSync } from '../net/sync';
import type {
  CavemanAppearance, GameEvent, LobbyMsg, PlayerProfile, PlayerState, PlayerWire,
} from '../net/protocol';
import { decodePlayer, decodeStanding, encodePlayer } from '../net/protocol';
import { PvPHitTest, type PvPTarget } from './pvp-hittest';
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
import type { Standing } from './evolution';
import { KILLS_PER_RUNG, maxHpAt, RUNG_COUNT, rungData, type EvoWeaponKind, type Rung } from './species-ladder';
import { DEFAULT_WORLD_ID, type WorldPreset } from '../world/worlds';

// EVOLUTION MODE — GUEST path. Runs NO EvolutionMode (host is authoritative).
// Renders host-simulated bots (snapshot players[]) + other human peers (pstate),
// applies own rung from evolve/devolve events, mirrors hp from phit, drives the
// EvoHUD from 1Hz standings, and reports own PvP hits via reportPvpHit. The
// SHARED bits (per-rung self feel, EVO_WEAPON map, weapon callbacks) mirror
// evo-wiring's host path so the two feel identical at the muzzle.

const EVO_WEAPON: Record<EvoWeaponKind, WeaponKind> = {
  rock: 'rock', sharpstone: 'sharpStone', club: 'club', sling: 'sling',
  throwstick: 'throwingStick', woodspear: 'woodenSpear', stonespear: 'spear',
  heavyspear: 'heavySpear', atlatl: 'atlatl', bow: 'bow',
};
const ERR_MAX_RAD = 0.02;
const SPEED_MUL_MIN = 0.95;
const BASE_FOV = 72;
const SNOWLINE_Y = 62;

export interface EvoGuestCtx {
  engine: Engine;
  input: Input;
  terrain: Terrain;
  player: PlayerControls;
  blood: BloodVFX;
  self: Session['self'];
  net: NetRoom;
  guest: GuestSync;
  worldFrame: (dt: number, time: number) => void;
  world?: WorldPreset;
}

export function startEvolutionGuest(c: EvoGuestCtx): void {
  const { engine, input, terrain, player, blood, self, net, guest, worldFrame } = c;
  const audio = GameAudio.get();
  audio.attachGestureInit();
  const hud = new HUD();
  hud.showHuntChrome(false);
  const evoHud = new EvoHUD();
  evoHud.setLocalId(self.id);
  const fx = new EvolveFX();
  const fpRig = new FPRig(engine.camera, engine.scene);
  const skin = new THREE.Color(
    SKIN_RAMPS[self.appearance.species][Math.min(4, Math.max(0, self.appearance.skinTone))]);
  const formant = (r: Rung): number => (r - 1) / (RUNG_COUNT - 1);

  let myRung: Rung = 1;
  let myHp = maxHpAt(1);
  let selfDead = false;
  let revengeTargetId: string | null = null;
  let seenPvpKills = 0;
  const dirTmp = new THREE.Vector3();
  const pvp = new PvPHitTest();

  // ---- per-rung self feel (identical to the host path) ----
  const applySelfRung = (rung: Rung): void => {
    const d = rungData(rung);
    player.applySpeciesProfile(buildProfileFromRung(rung));
    fpRig.setSpeciesLook({
      furCoverage: d.furCoverage, armScale: Math.max(0.85, d.heightScale), skinTone: skin,
    });
    const wk = EVO_WEAPON[d.weapon];
    weapons.configure({
      allowed: [wk], current: wk, ammoOverrides: { [wk]: DEFS[wk].maxCarry },
      accuracyErrorRad: ERR_MAX_RAD * (1 - formant(rung)),
      throwSpeedMul: SPEED_MUL_MIN + (1 - SPEED_MUL_MIN) * formant(rung),
    });
  };

  // ---- bot + remote-human bodies (everyone except self) ----
  const avatars = new Map<string, RemoteAvatar>();
  const rungs = new Map<string, Rung>();
  const profiles = new Map<string, PlayerProfile>([[self.id, self]]);
  const lastStates = new Map<string, PlayerState>();

  const ensureAvatar = (id: string, app: Partial<CavemanAppearance>, name: string): RemoteAvatar => {
    let av = avatars.get(id);
    if (!av) {
      av = new RemoteAvatar(engine.scene, app, name);
      avatars.set(id, av);
      const rung = rungs.get(id) ?? 1;
      void av.ready.then(() => { if (av!.realistic) SpeciesMorph.apply(av!.realistic, rung); });
    }
    return av;
  };
  const morphTo = (id: string, rung: Rung): void => {
    const from = rungs.get(id) ?? 1;
    rungs.set(id, rung);
    const av = avatars.get(id);
    if (av?.realistic) SpeciesMorph.transition(av.realistic, from, rung, 0.8);
  };

  // ---- weapons (report hits to host; host validates + answers via phit) ----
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
        reportHit(targetId, zone, point, kind === 'arrow' ? 0.5 + 0.5 * power : 1);
      },
      onMeleeSwing: () => audio.play('meleeWhoosh'),
      onMeleeHit: (targetId, point, weapon) => {
        audio.play(weapon === 'club' ? 'clubThud' : 'punch', { x: point.x, z: point.z });
        reportHit(targetId, 'body', point, 1);
      },
      onSwitch: () => audio.play('uiClick'),
      onPickup: () => audio.play('pickup'),
    },
    {
      isAimKeyDown: () => input.down('KeyF'),
      isActive: () => input.locked && !selfDead,
      isKeyDown: (code: string) => input.down(code),
    },
  );
  weapons.setIntersect((from, to) => pvp.intersect(from, to));
  weapons.setMeleeIntersect((o, d, r, a) => pvp.melee(o, d, r, a));

  const reportHit = (targetId: string, zone: 'head' | 'body', point: THREE.Vector3, mul: number): void => {
    if (selfDead) return;
    engine.camera.getWorldDirection(dirTmp);
    const dmg = Math.max(1, Math.round(pvpRoughDmg(myRung, zone) * mul));
    const snowy = terrain.height(point.x, point.z) > 52;
    blood.spray(point, dirTmp, dmg / 60, snowy);
    blood.decal(point.x, point.z, 0.3 + (dmg / 60) * 0.8, snowy);
    guest.reportPvpHit(targetId, zone, { x: dirTmp.x, z: dirTmp.z }, dmg); // host clamps + resolves
  };

  // ---- net events from the host (snapshot + standings) ----
  guest.onEvent = (e: GameEvent): void => applyEvent(e);
  guest.onPlayers = (players: PlayerWire[]): void => {
    for (const w of players) {
      const id = w[0];
      const app: Partial<CavemanAppearance> = profiles.get(id)?.appearance ?? { species: 'sapiens' };
      const av = ensureAvatar(id, app, profiles.get(id)?.name ?? id);
      const s = decodePlayer(w, profiles);
      lastStates.set(id, s);
      av.setVisible(true);
      av.apply(s);
    }
  };

  const applyEvent = (e: GameEvent): void => {
    if (e.type === 'evolve') {
      const rung = e.rung as Rung;
      if (e.id === self.id) {
        myRung = rung; myHp = maxHpAt(rung); selfDead = false;
        applySelfRung(rung); fx.evolve(); audio.evolveSting(); evoHud.showEvolve(rung);
      } else {
        morphTo(e.id, rung);
        if (rung === RUNG_COUNT) evoHud.showMoment('BOW IN THE SNOW', nameOf(e.id), 'One kill from ending the line.');
      }
    } else if (e.type === 'devolve') {
      const rung = e.rung as Rung;
      if (e.id === self.id) {
        myRung = rung; applySelfRung(rung); fx.demote(); audio.demoteSting(); evoHud.showDemote(rung);
        audio.grunt(0);
      } else {
        morphTo(e.id, rung);
        evoHud.showMoment('BONKED BACK', nameOf(e.id), 'The ladder gives, then takes.');
      }
    } else if (e.type === 'phit') {
      if (e.targetId === self.id) {
        myHp = e.hp; hud.flashDamage(); audio.play('hurt'); audio.grunt(formant(myRung));
        if (myHp <= 0 && !selfDead) {
          selfDead = true;
          hud.setDeathVisible(true, 'THE LADDER RECLAIMS YOU — RESPAWNING…');
          audio.play('death');
        }
      }
    } else if (e.type === 'pvpkill') {
      const firstBlood = seenPvpKills === 0;
      seenPvpKills++;
      if (e.victimId === self.id) {
        selfDead = true; myHp = 0;
        revengeTargetId = e.killerId;
        hud.setDeathVisible(true, 'THE LADDER RECLAIMS YOU — RESPAWNING…');
      }
      if (e.killerId === self.id) {
        hud.addKill(`YOU FELLED ${nameOf(e.victimId).toUpperCase()}`);
        if (e.victimId === revengeTargetId) {
          revengeTargetId = null;
          evoHud.showRevenge(nameOf(e.victimId));
        }
        audio.play('boneCrunch');
      } else hud.addKill(`${nameOf(e.victimId).toUpperCase()} FELL`);
      if (firstBlood && e.killerId !== self.id) {
        evoHud.showMoment('FIRST BLOOD', nameOf(e.killerId), 'The ladder wakes.');
      }
    } else if (e.type === 'evowin') {
      const won = e.id === self.id;
      hud.toast(won ? 'YOU STAND ALONE' : `${nameOf(e.id).toUpperCase()} STANDS ALONE`, 6000);
      evoHud.showWin(e.id, lastStandings, () => location.reload());
    }
  };

  let lastStandings: Standing[] = [];
  let lastSelfStanding: Standing | null = null;
  const names = new Map<string, string>([[self.id, self.name]]);
  const nameOf = (id: string): string => names.get(id) ?? id;

  net.onLobby((msg: LobbyMsg, from: string) => {
    if (msg.kind === 'hello' || msg.kind === 'update') {
      profiles.set(from, { ...msg.member, id: from });
      names.set(from, msg.member.name);
    } else if (msg.kind === 'standings') {
      lastStandings = msg.s.map(decodeStanding) as Standing[];
      for (const st of lastStandings) {
        names.set(st.id, st.name);
        morphIfChanged(st.id, st.rung as Rung); // late-joiner / packet-loss resync
      }
      const mine = lastStandings.find((st) => st.id === self.id);
      const banked = mine?.rungKills ?? 0;
      if (mine && lastSelfStanding && !selfDead
        && mine.rung === lastSelfStanding.rung
        && banked > (lastSelfStanding.rungKills ?? 0)) {
        evoHud.showKillProgress(banked, KILLS_PER_RUNG);
      }
      lastSelfStanding = mine ? { ...mine } : null;
      evoHud.setStandings(lastStandings);
    } else if (msg.kind === 'pstate') {
      // Another human peer (host-simulated bots ride snapshot players[] instead).
      if (from === self.id) return;
      const s = decodePlayer(msg.w, profiles);
      lastStates.set(from, s);
      const av = ensureAvatar(from, profiles.get(from)?.appearance ?? { species: s.species }, s.name);
      av.setVisible(true); av.apply(s);
    } else if (msg.kind === 'start') {
      location.reload(); // host restarted the match
    }
  });

  const morphIfChanged = (id: string, rung: Rung): void => {
    if (id === self.id) {
      if (rung !== myRung && !selfDead) { myRung = rung; applySelfRung(rung); }
      return;
    }
    if ((rungs.get(id) ?? 1) !== rung && avatars.has(id)) morphTo(id, rung);
  };

  // announce ourselves so the host seeds us into its roster
  net.sendLobby({ kind: 'hello', member: { ...self, ready: true } });

  // ---- frame loop ----
  let rigBob = 0;
  let stepPhase = 0;
  let prevDraw = 0;
  let helloAccum = 0;
  let sendAccum = 0;
  const targets: PvPTarget[] = [];
  player.onJump = () => audio.grunt(formant(myRung));
  applySelfRung(1);
  hud.toast('11 RIVALS · LAST SPECIES STANDING', 4000);

  (window as unknown as Record<string, unknown>).__ph = {
    engine, terrain, player, net, mode: 'evolution', evoGuest: true, world: c.world ?? { id: DEFAULT_WORLD_ID },
    bots: { state: () => [...lastStates.values()] }, // bots+humans the guest can see
    selfId: self.id,
    evoGuestDebug: {
      localStanding: () => lastStandings.find((st) => st.id === self.id) ?? null,
      hit: (targetId: string, zone: 'head' | 'body' = 'head') =>
        guest.reportPvpHit(targetId, zone, { x: 0, z: 1 }, 999),
    },
  };

  const myState = (): PlayerState => ({
    id: self.id, x: player.position.x, y: player.position.y, z: player.position.z,
    yaw: player.viewYaw, pitch: player.viewPitch,
    anim: player.groundSpeed > 6 ? 'run' : player.groundSpeed > 0.4 ? 'walk' : 'idle',
    species: self.species, name: self.name, hp: myHp,
  });

  engine.prewarmGpu();
  engine.start((dt, time) => {
    if (!selfDead) { player.update(dt); weapons.update(dt); } else input.consumeMouse();
    if (weapons.drawPhase > 0 && prevDraw === 0) audio.play('bowDraw');
    prevDraw = weapons.drawPhase;
    rigBob = player.groundSpeed > 0.5 ? rigBob + dt * (2.8 + player.groundSpeed) : 0;
    fpRig.update(dt, weapons.rigState, rigBob, weapons.currentWeapon, weapons.spinPhase);

    guest.update(dt, time); // pumps snapshot interpolation (animals unused here, but cheap)

    // refresh PvP spheres from the latest remote states (bots + humans)
    targets.length = 0;
    for (const [id, s] of lastStates) {
      targets.push({ id, x: s.x, eyeY: s.y, z: s.z, scale: rungData(rungs.get(id) ?? 1).hitboxScale });
    }
    pvp.refresh(targets);

    for (const av of avatars.values()) av.update(dt, time);

    // FOV + listener + footsteps (same as host)
    const targetFov = BASE_FOV + player.targetFovBias;
    if (Math.abs(engine.camera.fov - targetFov) > 0.01) {
      engine.camera.fov += (targetFov - engine.camera.fov) * Math.min(1, 6 * dt);
      engine.camera.updateProjectionMatrix();
    }
    audio.setListener(player.position.x, player.position.z, player.viewYaw);
    audio.startAmbient();
    stepPhase += player.groundSpeed * dt * 2.1;
    if (stepPhase > 1) {
      stepPhase = 0;
      if (!selfDead && player.groundSpeed > 0.5) {
        const snow = terrain.height(player.position.x, player.position.z) > SNOWLINE_Y;
        audio.footstep(snow ? 'snow' : 'grass');
      }
    }
    hud.setCompass(player.viewYaw);
    hud.setVitals((myHp / maxHpAt(myRung)) * 100, player.stamina);

    sendAccum += dt;
    if (sendAccum >= 0.1) { sendAccum = 0; net.sendLobby({ kind: 'pstate', t: time, w: encodePlayer(myState()) }); }
    helloAccum += dt;
    if (helloAccum >= 3) { helloAccum = 0; net.sendLobby({ kind: 'hello', member: { ...self, ready: true } }); }

    worldFrame(dt, time);
  });
}

// Guest-side rough damage estimate (host re-clamps authoritatively via pvpDamage).
const GUEST_PVP_DMG = [34, 44, 50, 60, 56];
const pvpRoughDmg = (rung: Rung, zone: 'head' | 'body'): number =>
  GUEST_PVP_DMG[rung - 1] * (zone === 'head' ? 2 : 1);
