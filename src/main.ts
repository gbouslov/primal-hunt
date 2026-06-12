import * as THREE from 'three';
import { Engine } from './core/engine';
import { Input } from './core/input';
import { Terrain } from './world/terrain';
import { SkySystem } from './world/sky';
import { buildVegetation } from './world/vegetation';
import { GrassSystem } from './world/grass';
import { PlayerControls } from './player/controls';
import { Lobby } from './ui/lobby';
import { NetRoom, RemotePlayerBuffer } from './net/room';
import { encodePlayer, decodePlayer } from './net/protocol';
import type { AnimalKind, GameEvent, PlayerProfile, PlayerState } from './net/protocol';
import { previewTeams } from './net/protocol';
import { createSync, promoteToHost, type SyncPair } from './net/sync';
import { HuntSession } from './game/session';
import { HUD } from './ui/hud';
import { GameWiring } from './game/wiring';
import { GameAudio } from './core/audio';
import { RemoteAvatar } from './entities/remote-avatar';
import { MammothHerd } from './entities/herd';
import { Fauna, type FaunaThreat } from './entities/fauna';
import { HerdHitTest } from './entities/herd-hittest';
import { FPRig } from './player/fp-rig';
import { WeaponSystem, type ProjectileKind } from './player/weapons';
import { WORLD_SEED } from './core/rng';

new Lobby(({ net, self }) => bootGame(net, self));

function bootGame(net: NetRoom | null, self: PlayerProfile): void {
  const engine = new Engine(document.getElementById('app')!);
  const input = new Input(engine.renderer.domElement);
  const terrain = new Terrain();
  engine.scene.add(terrain.mesh);
  const sky = new SkySystem(engine.scene);
  buildVegetation(engine.scene, terrain);
  const grass = new GrassSystem(engine.scene, terrain);
  // Herd grazes within sight of camp — players must FIND animals without a map,
  // so the first herd is visible from the spawn rise (user feedback 2026-06-11).
  const herd = new MammothHerd(engine.scene, terrain, { seed: WORLD_SEED, spawnCenter: { x: 130, z: -100 } });
  const fauna = new Fauna(engine.scene, terrain);
  const player = new PlayerControls(engine.camera, input, terrain);
  const sync: SyncPair = net ? createSync(net, herd, fauna) : { host: null, guest: null };

  const session = new HuntSession({ mode: 'coop', tribe: self.species });
  const hud = new HUD();
  hud.bind(session); // vitals/hunger/timer/pips/meat/death overlay auto-update
  hud.toast(net ? `PARTY CODE: ${net.code}` : 'FEED THE TRIBE — Q EATS MEAT', 4000);
  const audio = GameAudio.get();
  audio.attachGestureInit(); // pointer-lock click triggers AudioContext init
  const wiring = new GameWiring({
    camera: engine.camera, audio, input, terrain, player, herd, fauna, session, hud,
  });
  // Threat-id of the local player: 'self' solo, peer id with net (stable across
  // host migration — wolf 'bite' events target this id).
  const selfThreatId = net ? net.selfId : 'self';
  wiring.selfId = selfThreatId;
  let selfHp = 100; // mirrored from session — wolves get bolder vs hurt players
  session.on('update', (s) => { selfHp = s.hp; });
  // Solo: herd/fauna events flow straight to the wiring. With net, HostSync owns
  // herd.onEvent + fauna.onEvent and forwards GameEvents via sync.*.onEvent (set below).
  if (!net) {
    herd.onEvent((e) => wiring.animalEvent(e.type, e.memberIndex, e.x, e.z));
    fauna.onEvent((e) => wiring.faunaEvent(e));
  }

  const hitTest = new HerdHitTest();
  const fpRig = new FPRig(engine.camera, engine.scene);
  // Damage by projectile kind × animal class × zone; sling stones always report
  // 'body' (blunt) — they're strong vs deer. Deer 30hp (head spear one-shots),
  // wolf 25hp (head spear one-shots). Mammoth numbers unchanged.
  const DAMAGE: Record<ProjectileKind, Record<AnimalKind, { head: number; body: number }>> = {
    spear: { mammoth: { head: 20, body: 10 }, deer: { head: 30, body: 12 }, wolf: { head: 25, body: 10 } },
    dart: { mammoth: { head: 24, body: 12 }, deer: { head: 30, body: 14 }, wolf: { head: 25, body: 12 } },
    stone: { mammoth: { head: 6, body: 4 }, deer: { head: 12, body: 12 }, wolf: { head: 8, body: 6 } },
    rock: { mammoth: { head: 3, body: 2 }, deer: { head: 6, body: 4 }, wolf: { head: 4, body: 3 } },
  };
  const weapons = new WeaponSystem(
    engine.camera,
    terrain,
    engine.scene,
    engine.renderer.domElement,
    {
      onThrow: (kind, remaining) => {
        if (kind === 'spear' || kind === 'dart') session.setSpears(remaining);
        audio.play('whoosh');
      },
      onStick: (point, kind, remaining) => {
        if (kind === 'spear' || kind === 'dart') session.setSpears(remaining);
        audio.play('thunk', { x: point.x, z: point.z });
      },
      onHit: (targetId, zone, point, kind) => {
        audio.play('fleshHit', { x: point.x, z: point.z });
        // targetId scheme: 'mammoth-N' (member index) | 'deer-G' | 'wolf-G' (fauna global id).
        const [animal, idxStr] = targetId.split('-');
        const idx = Number(idxStr);
        const dmg = DAMAGE[kind][animal as AnimalKind][zone];
        const dir = engine.camera.getWorldDirection(new THREE.Vector3());
        if (sync.guest) {
          // Guest: report only. Authoritative hp/kill comes back in the next snapshot.
          sync.guest.reportHit(idx, zone, { x: dir.x, z: dir.z }, dmg, animal as AnimalKind);
        } else {
          sync.host?.noteLocalHit(idx, animal as AnimalKind); // kill attribution for own throws
          if (animal === 'mammoth') herd.takeDamage(idx, dmg, { x: dir.x, z: dir.z });
          else fauna.takeDamage(idx, dmg, { x: dir.x, z: dir.z }, animal as AnimalKind);
        }
      },
      onPickup: (kind, carried) => {
        if (kind === 'spear' || kind === 'dart') session.setSpears(carried);
        audio.play('pickup');
      },
      onSwitch: () => audio.play('uiClick'),
      onDust: () => {},
      onDistract: () => {},
    },
    {
      isAimKeyDown: () => input.down('KeyF'),
      isActive: () => input.locked,
      isKeyDown: (code: string) => input.down(code),
    },
  );
  weapons.setIntersect((from, to) => hitTest.intersect(from, to));
  let rigBob = 0;
  const threats: FaunaThreat[] = []; // herd reads x/z/id; fauna also reads yaw/hp
  const remoteThreats = new Map<string, FaunaThreat>(); // sampled remote players (host-only use)

  (window as unknown as Record<string, unknown>).__ph = { engine, terrain, player, grass, herd, fauna, net };

  const world = (dt: number, time: number) => {
    player.update(dt);
    // Host (or solo) simulates; guests interpolate host snapshots instead.
    if (!net || net.isHost) {
      threats.length = 0;
      threats.push({
        x: player.position.x, z: player.position.z, id: selfThreatId,
        yaw: player.viewYaw, hp: selfHp, // wolves lunge from behind / vs the wounded
      });
      for (const t of remoteThreats.values()) threats.push(t);
      herd.update(dt, time, threats);
      fauna.update(dt, time, threats, herd.state()); // a charging mammoth routs the pack
      sync.host?.update(dt); // 10Hz snapshot broadcast (no-op between ticks)
    } else {
      sync.guest?.update(dt, time); // drives herd/fauna applyWire per animal
    }
    hitTest.refresh(herd, terrain, fauna);
    weapons.update(dt);
    rigBob = player.groundSpeed > 0.5 ? rigBob + dt * (2.8 + player.groundSpeed) : 0;
    fpRig.update(dt, weapons.rigState, rigBob, weapons.currentWeapon, weapons.spinPhase);
    grass.update(dt, time, player.position);
    sky.update(player.position);
    wiring.frame(dt); // session tick, HUD, butcher/feed loops
  };

  if (!net) {
    engine.start(world);
    return;
  }

  // --- Interim presence mesh (until P3 host-authoritative combat):
  // every peer broadcasts its own PlayerWire at 10Hz over the lobby channel.
  const profiles = new Map<string, PlayerProfile>([[self.id, self]]);
  const remotes = new Map<string, { buf: RemotePlayerBuffer; avatar: RemoteAvatar; lastT: number; since: number }>();
  let sendAccum = 0;
  let helloAccum = 0;

  const myState = (): PlayerState => ({
    id: net.selfId,
    x: player.position.x,
    y: player.position.y,
    z: player.position.z,
    yaw: player.viewYaw,
    pitch: player.viewPitch,
    anim: player.groundSpeed > 6 ? 'run' : player.groundSpeed > 0.4 ? 'walk' : 'idle',
    species: self.species,
    name: self.name,
  });

  net.onPeerLeave = (id) => {
    const r = remotes.get(id);
    if (r) {
      r.avatar.dispose(engine.scene);
      remotes.delete(id);
    }
    remoteThreats.delete(id);
  };

  const onGameEvent = (e: GameEvent): void => wiring.gameEvent(e);
  if (sync.host) sync.host.onEvent = onGameEvent;
  if (sync.guest) sync.guest.onEvent = onGameEvent;

  net.onHostChange = (newHost: string, _prevHost: string) => {
    if (newHost === net.selfId && sync.guest) {
      // We were elected: stamp last snapshot state into the herd, start simulating.
      sync.host = promoteToHost(net, herd, sync.guest, fauna);
      sync.host.onEvent = onGameEvent;
      sync.guest = null;
    }
    // Other guests do nothing: GuestSync detects the new sender automatically.
  };
  net.onLobby((msg, from) => {
    if (msg.kind === 'hello') {
      profiles.set(from, { id: from, name: msg.member.name, species: msg.member.species });
      // Rival species in the roster flips the round to versus (safe pre-roundEnd).
      const teams = previewTeams([...profiles.values()].map((p) => ({ ...p, ready: true })));
      session.setMode(teams.coop ? 'coop' : 'versus');
    } else if (msg.kind === 'pstate') {
      let r = remotes.get(from);
      if (!r) {
        const p = profiles.get(from);
        r = {
          buf: new RemotePlayerBuffer(),
          avatar: new RemoteAvatar(engine.scene, p?.species ?? 'sapiens', p?.name ?? 'Hunter'),
          lastT: 0,
          since: 0,
        };
        remotes.set(from, r);
      }
      if (msg.t > r.lastT) {
        r.buf.push(decodePlayer(msg.w, profiles), msg.t);
        r.lastT = msg.t;
        r.since = 0;
      }
    }
  });
  const helloMsg = { kind: 'hello' as const, member: { id: self.id, name: self.name, species: self.species, ready: true } };
  net.sendLobby(helloMsg);

  engine.start((dt, time) => {
    world(dt, time);

    sendAccum += dt;
    if (sendAccum >= 0.1) {
      sendAccum = 0;
      net.sendLobby({ kind: 'pstate', t: time, w: encodePlayer(myState()) });
    }
    helloAccum += dt;
    if (helloAccum >= 3 && profiles.size <= net.playerCount) {
      helloAccum = 0;
      net.sendLobby(helloMsg);
    }

    for (const [id, r] of remotes) {
      r.since += dt;
      const s = r.buf.sample(r.lastT + r.since);
      if (s) {
        r.avatar.apply(s);
        // Mammoths react to guests too; yaw lets wolves flank them (hp unknown).
        remoteThreats.set(id, { x: s.x, z: s.z, id, yaw: s.yaw });
      }
    }
  });
}
