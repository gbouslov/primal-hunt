import * as THREE from 'three';
import { Engine } from './core/engine';
import { Input } from './core/input';
import { Terrain } from './world/terrain';
import { SkySystem } from './world/sky';
import { buildVegetation } from './world/vegetation';
import { GrassSystem } from './world/grass';
import { PlayerControls } from './player/controls';
import { Lobby, showHostLostOverlay } from './ui/lobby';
import { NetRoom, RemotePlayerBuffer } from './net/room';
import { encodePlayer, decodePlayer } from './net/protocol';
import type { PlayerProfile, PlayerState } from './net/protocol';
import { RemoteAvatar } from './entities/remote-avatar';
import { MammothHerd } from './entities/herd';
import { HerdHitTest } from './entities/herd-hittest';
import { FPRig } from './player/fp-rig';
import { SpearSystem } from './player/spear';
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
  const herd = new MammothHerd(engine.scene, terrain, { seed: WORLD_SEED });
  const player = new PlayerControls(engine.camera, input, terrain);

  const hitTest = new HerdHitTest();
  const fpRig = new FPRig(engine.camera, engine.scene);
  const spears = new SpearSystem(
    engine.camera,
    terrain,
    engine.scene,
    engine.renderer.domElement,
    {
      onThrow: () => {},
      onStick: () => {},
      onHit: (targetId, zone) => {
        const idx = Number(targetId.split('-')[1]);
        const dir = engine.camera.getWorldDirection(new THREE.Vector3());
        herd.takeDamage(idx, zone === 'head' ? 20 : 10, { x: dir.x, z: dir.z });
      },
      onPickup: () => {},
    },
    {
      isAimKeyDown: () => input.down('KeyF'),
      isActive: () => input.locked,
    },
  );
  spears.setIntersect((from, to) => hitTest.intersect(from, to));
  let rigBob = 0;

  (window as unknown as Record<string, unknown>).__ph = { engine, terrain, player, grass, herd, net };

  const world = (dt: number, time: number) => {
    player.update(dt);
    // Host (or solo) is animal-authoritative; guests will consume snapshots in P3.
    if (!net || net.isHost) {
      herd.update(dt, time, [{ x: player.position.x, z: player.position.z, id: 'self' }]);
    }
    hitTest.refresh(herd, terrain);
    spears.update(dt);
    rigBob = player.groundSpeed > 0.5 ? rigBob + dt * (2.8 + player.groundSpeed) : 0;
    fpRig.update(dt, spears.rigState, rigBob);
    grass.update(dt, time, player.position);
    sky.update(player.position);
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
  };
  net.onHostChange = (_newHost: string, prevHost: string) => {
    if (prevHost && prevHost !== net.selfId) showHostLostOverlay();
  };
  net.onLobby((msg, from) => {
    if (msg.kind === 'hello') {
      profiles.set(from, { id: from, name: msg.member.name, species: msg.member.species });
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

    for (const r of remotes.values()) {
      r.since += dt;
      const s = r.buf.sample(r.lastT + r.since);
      if (s) r.avatar.apply(s);
    }
  });
}
