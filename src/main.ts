import * as THREE from 'three';
import { Engine } from './core/engine';
import { Input } from './core/input';
import { Terrain } from './world/terrain';
import { SkySystem } from './world/sky';
import { buildVegetation } from './world/vegetation';
import { GrassSystem } from './world/grass';
import { GroundVignettes } from './world/ground-vignettes';
import { CloudSystem } from './world/clouds';
import { WeatherSystem } from './world/weather';
import { IceWater, ICE_BASINS } from './world/water';
import { Debris } from './world/debris';
import { Camp } from './world/camp';
import { BloodVFX } from './world/blood';
import { PlayerControls } from './player/controls';
import { Lobby, type Session } from './ui/lobby';
import { setAvatarCtor, SKIN_RAMPS } from './ui/char-preview';
import { RealisticAvatar } from './entities/realistic-avatar';
import { NetRoom, RemotePlayerBuffer } from './net/room';
import { encodePlayer, decodePlayer } from './net/protocol';
import { ANIMAL_KINDS, type AnimalKind, type GameEvent, type GameMode, type PlayerProfile, type PlayerState } from './net/protocol';
import { startEvolution } from './game/evo-wiring';
import { previewTeams } from './net/protocol';
import { buildHuntProfile, huntPerk } from './player/species-profile';
import { SpeciesMorph } from './entities/species-morph';
import { rungOfSpecies } from './game/species-ladder';
import { createSync, GuestSync, HostSync, promoteToHost, type SyncPair } from './net/sync';
import { DAILY_ROUND_SECONDS, HuntSession } from './game/session';
import { isPractice, saveDailyRecord, todayUTC } from './game/daily-state';
import { parseDailyChallenge } from './game/challenge';
import { HUD } from './ui/hud';
import { Guide } from './ui/guide';
import { showLoading, hideLoading } from './ui/loading';
import { GameWiring } from './game/wiring';
import { TribeMates } from './game/tribe';
import { SagaCard } from './ui/saga';
import { GameAudio } from './core/audio';
import { RemoteAvatar } from './entities/remote-avatar';
import { SwaySystem } from './entities/garment-sway';
import { ContactShadow } from './entities/avatar-grounding';
import { MammothHerd } from './entities/herd';
import { Fauna, type FaunaThreat } from './entities/fauna';
import { LakeWaterfowl } from './entities/waterfowl';
import { HerdHitTest } from './entities/herd-hittest';
import { FPRig } from './player/fp-rig';
import { ThirdPersonRig } from './player/third-person';
import { WeaponSystem, type ProjectileKind } from './player/weapons';
import { FeelManager, BreathFog } from './core/feel';
import { Settings } from './ui/settings';
import { dailySeed, WORLD_SEED } from './core/rng';
import { sanitizeWorldId, worldForDailySeed, worldPreset } from './world/worlds';

setAvatarCtor(RealisticAvatar); // prod builds can't dynamic-probe — inject the rigged avatar
new Lobby(({ net, self, mode, startWeapon, world, challenge, evoChallenge }) =>
  void showLoading().then(async () => { await bootGame(net, self, mode, startWeapon, world, challenge, evoChallenge); hideLoading(); }));

async function bootGame(
  net: NetRoom | null, self: Session['self'], mode: GameMode, startWeapon: Session['startWeapon'],
  requestedWorld: Session['world'],
  challenge: Session['challenge'] = null,
  evoChallenge: Session['evoChallenge'] = null,
): Promise<void> {
  const isDaily = mode === 'daily';
  const dailyChallenge = isDaily ? (challenge ?? parseDailyChallenge(location.search)) : null;
  const roundDateStr = isDaily ? (dailyChallenge?.date || todayUTC()) : todayUTC();
  const activeSeed = isDaily ? dailySeed(roundDateStr) : WORLD_SEED;
  const activeWorldId = isDaily
    ? (dailyChallenge?.world ?? worldForDailySeed(activeSeed))
    : sanitizeWorldId(requestedWorld);
  const activeWorld = worldPreset(activeWorldId);
  const practiceRun = isDaily ? isPractice(roundDateStr) : false;
  const engine = new Engine(document.getElementById('app')!);
  const input = new Input(engine.renderer.domElement);
  const terrain = new Terrain({ world: activeWorld });
  engine.scene.add(terrain.mesh);
  // Renderer enables the PMREM sky environment (IBL) — INTEGRATION-atmosphere.
  const sky = new SkySystem(engine.scene, engine.renderer);
  const vegetationReady = buildVegetation(engine.scene, terrain, { world: activeWorld });
  const grass = new GrassSystem(engine.scene, terrain, { world: activeWorld });
  const groundVignettes = new GroundVignettes(engine.scene, terrain, { world: activeWorld });
  const clouds = new CloudSystem(engine.scene, sky.sunDirection, terrain);
  const weather = new WeatherSystem(engine.scene, sky.sunDirection, isDaily ? activeSeed : undefined, { world: activeWorld }); // after sky/fog
  terrain.setSunDirection(sky.sunDirection);
  grass.setSunDirection(sky.sunDirection);
  engine.setSunDirection(sky.sunDirection);
  new IceWater(engine.scene, terrain, engine.renderer); // static, no update()
  new Debris(engine.scene, terrain); // static, no update()
  const camp = new Camp(engine.scene, terrain);
  const blood = new BloodVFX(engine.scene, terrain);
  const player = new PlayerControls(engine.camera, input, terrain);
  await vegetationReady;
  // Shared per-frame world systems — both modes call this from their loops.
  const worldFrame = (dt: number, time: number): void => {
    grass.update(dt, time, player.position);
    sky.update(player.position);
    clouds.update(dt, player.position);
    weather.update(dt, player.position);
    camp.update(dt); // ember flicker, ~free
    blood.update(dt, engine.camera.position);
  };
  if (mode === 'evolution') {
    // FFA gun-game: solo vs 11 bots, OR party (humans + bots fill to 12), host-
    // authoritative. EvolutionMode only runs on the host; guests mirror its state.
    // Bots ride snapshots via HostSync.setPlayersSource (no herd/fauna in this mode).
    // Empty herd (count:0) satisfies HostSync/GuestSync's animal-stream contract
    // without spawning mammoths — evolution carries no fauna, only bots/players.
    const evoHerd = new MammothHerd(engine.scene, terrain, { count: 0 });
    const evoSync: SyncPair = net
      ? (net.isHost
          ? { host: new HostSync(net, evoHerd), guest: null }
          : { host: null, guest: new GuestSync(net, evoHerd) })
      : { host: null, guest: null };
    startEvolution({
      engine, input, terrain, player, blood, self, worldFrame,
      net, host: evoSync.host, guest: evoSync.guest,
      challenge: evoChallenge,
      world: activeWorld,
    });
    return;
  }

  // Frozen-lake trap zones (GAME-DESIGN §2) = the visible lakes (water.ts ICE_BASINS),
  // so the breakthrough mechanic can never drift from the rendered ice. Basin shape is
  // structurally identical to ice-trap.ts IceZone — no adapter (INTEGRATION-driving §3).
  const ICE_ZONES = [...ICE_BASINS];
  const HERD_SPAWN = { x: -36, z: 300 }; // basin #1 edge: mammoth-on-ice hero frame + trap arena.
  // Herd starts at the frozen-lake arena so the signature drive/cracked-ice mechanic
  // is visible from the opening vista instead of hidden hundreds of metres later.
  const herd = new MammothHerd(engine.scene, terrain, {
    seed: isDaily ? activeSeed + 4242 : WORLD_SEED, spawnCenter: HERD_SPAWN, iceZones: ICE_ZONES,
  });
  const BLUE_HOUR_S = 14;
  let blueHourT = BLUE_HOUR_S;
  sky.setBlueHour(true);
  clouds.setBlueHour(true);
  camp.setBlueHour(true);
  terrain.setSunDirection(sky.sunDirection);
  terrain.setBlueHour(true);
  grass.setSunDirection(sky.sunDirection);
  grass.setBlueHour(true);
  weather.setSunDirection(sky.sunDirection);
  weather.setBlueHour(true);
  engine.setSunDirection(sky.sunDirection);
  engine.setBlueHour(true);
  engine.renderer.toneMappingExposure = 0.98;
  // First-10-seconds hook: spawn facing the herd; one distant trumpet places it (loop below).
  player.setFacing(Math.atan2(-(HERD_SPAWN.x - player.position.x), -(HERD_SPAWN.z - player.position.z)));
  let introTrumpet = -1; // <0 waits for first pointer lock, then counts down on wall-clock dt
  const fauna = new Fauna(engine.scene, terrain, isDaily ? activeSeed + 6100 : undefined, { world: activeWorld });
  const waterfowl = new LakeWaterfowl(engine.scene, ICE_BASINS, activeSeed + 14233);
  const sync: SyncPair = net ? createSync(net, herd, fauna) : { host: null, guest: null };

  const session = new HuntSession({
    mode: isDaily ? 'daily' : 'coop',
    tribe: self.species,
    roundSeconds: isDaily ? DAILY_ROUND_SECONDS : undefined,
    challenge: dailyChallenge,
    date: roundDateStr,
    world: activeWorldId,
  });
  // Solo-hunt companions: with real peers, friends fill this role. Daily stays
  // solo-pure so leaderboard runs remain identical for everyone.
  const tribe = !net && !isDaily
    ? new TribeMates(engine.scene, terrain, self.species, {
        seed: activeSeed,
        start: { x: player.position.x, z: player.position.z, yaw: player.viewYaw },
      })
    : null;
  // Per-species hunt perk (afarensis stalker … sapiens marksman). Declared here so
  // the throw-damage scale (heidelbergensis) is in scope inside the weapon onHit
  // callbacks below; the feel profile + remaining perks are applied once weapons
  // exists (INTEGRATION-species5 ASK 1).
  const perk = huntPerk(self.species);
  // Shared hunt state: host session is authoritative; guests mirror via applyRemote.
  if (sync.host) sync.host.attachSession(session);
  if (sync.guest) session.setNetRole('guest');
  const hud = new HUD();
  hud.bind(session); // vitals/hunger/timer/pips/meat/death overlay auto-update
  const guide = new Guide({ mode: isDaily ? 'daily' : 'coop' }); // objective card + one-shot tips
  const bootToast = net ? `PARTY CODE: ${net.code}` : isDaily
    ? dailyChallenge ? `DAILY CHALLENGE — BEAT ${dailyChallenge.targetMeat} MEAT` : 'DAILY HUNT — FIRST RUN COUNTS'
    : 'FEED THE FIRE — Q BUILDS THE FEAST';
  const showBootToast = (): void => { hud.toast(bootToast, 4000); };
  if (net) showBootToast(); // party code is actionable immediately
  else {
    const onFirstLock = (): void => {
      if (!document.pointerLockElement) return;
      document.removeEventListener('pointerlockchange', onFirstLock);
      window.setTimeout(showBootToast, 7200);
    };
    document.addEventListener('pointerlockchange', onFirstLock);
  }
  const audio = GameAudio.get();
  audio.attachGestureInit(); // pointer-lock click triggers AudioContext init
  waterfowl.onFlush = (x, z) => {
    audio.play('whoosh', { x, z });
    hud.toast('WINGBURST ON THE ICE', 1400);
    hud.sagaMoment('WINGBURST', 'The lake explodes with wings. The world is alive before the first spear lands.');
  };
  fauna.scavengers.onCaw = (x, z) => audio.play('corvidCaw', { x, z });
  const feel = new FeelManager();
  const breath = new BreathFog(engine.camera, engine.scene);
  const settings = new Settings({
    relock: () => input.lock(),
    setQuality: (q) => engine.setQuality(q),
    setMasterVolume: (v) => audio.setMasterVolume(v),
    setSfxVolume: (v) => audio.setSfxVolume(v),
    setReduceBlood: (on) => blood.setReduceBlood?.(on),
    setFov: () => {}, // base FOV applied in the loop via wiring (§1f/§3)
    quitMatch: () => location.reload(),
  });
  settings.attach();
  // Hitmarker flare + heartbeat pulse → HUD (additive HUD methods).
  feel.onHitmarker = (k) => hud.hitmarker(k);
  feel.onHeartbeat = (i) => { hud.pulseVignette(i); audio.play('hurt'); };
  // Threat-id of the local player: 'self' solo, peer id with net (stable across
  // host migration — wolf 'bite' events target this id).
  const selfThreatId = net ? net.selfId : 'self';
  let selfHp = 100; // mirrored from session — wolves get bolder vs hurt players
  session.on('update', (s) => { selfHp = s.hp; });

  const hitTest = new HerdHitTest();
  const fpRig = new FPRig(engine.camera, engine.scene);
  // 3rd-person POV (press V): pure local render layer — chase cam + local body.
  // Never serialized; sim/aim stay on the FP eye ray (see INTEGRATION-thirdperson.md).
  const thirdPerson = new ThirdPersonRig(
    engine.camera, engine.scene, (x, z) => terrain.height(x, z), self.appearance,
  );
  thirdPerson.setColliders([terrain.mesh]);
  const _swayPos = new THREE.Vector3();
  let tpSway: SwaySystem | null = null;
  let tpShadow: ContactShadow | null = null;
  // Mouse-wheel zooms the chase cam in TP. Capture phase on window so it preempts
  // the weapon-cycle wheel handler (canvas, bubble) — only while TP is enabled.
  window.addEventListener('wheel', (e) => {
    if (!thirdPerson.enabled) return; // FP: let the weapon-cycle handler run
    thirdPerson.zoom(e.deltaY);
    e.stopPropagation();
  }, { capture: true, passive: false });
  let prevKeyV = false;
  const pollViewToggle = (): void => {
    const down = input.down('KeyV');
    if (down && !prevKeyV && input.locked) {
      const nowTP = thirdPerson.toggle(player.position, player.viewYaw);
      fpRig.group.visible = !nowTP; // hide FP arms in TP, restore in FP
    }
    prevKeyV = down;
  };
  // Damage by projectile kind × animal class × zone; sling stones always report
  // 'body' (blunt) — they're strong vs smaller fauna. Mammoth numbers unchanged.
  const DAMAGE: Record<ProjectileKind, Record<AnimalKind, { head: number; body: number }>> = {
    spear: { mammoth: { head: 20, body: 10 }, deer: { head: 30, body: 12 }, wolf: { head: 25, body: 10 }, hare: { head: 2, body: 1 }, bison: { head: 32, body: 14 }, reindeer: { head: 30, body: 12 } },
    dart: { mammoth: { head: 24, body: 12 }, deer: { head: 30, body: 14 }, wolf: { head: 25, body: 12 }, hare: { head: 2, body: 1 }, bison: { head: 36, body: 16 }, reindeer: { head: 30, body: 14 } },
    stone: { mammoth: { head: 6, body: 4 }, deer: { head: 12, body: 12 }, wolf: { head: 8, body: 6 }, hare: { head: 1, body: 1 }, bison: { head: 8, body: 5 }, reindeer: { head: 12, body: 12 } },
    rock: { mammoth: { head: 3, body: 2 }, deer: { head: 6, body: 4 }, wolf: { head: 4, body: 3 }, hare: { head: 1, body: 1 }, bison: { head: 4, body: 3 }, reindeer: { head: 6, body: 4 } },
  };
  // New-arsenal projectiles (kylie/wood-spear/bow) damage table for the hunt path —
  // fired via onHitAny ONLY (the legacy four ride onHit). arrow scales ×power (draw).
  // INTEGRATION-arsenal "DAMAGE table asks".
  type NewProjKind = 'stick' | 'woodenSpear' | 'arrow';
  const NEW_DAMAGE: Record<NewProjKind, Record<AnimalKind, { head: number; body: number }>> = {
    woodenSpear: { mammoth: { head: 16, body: 8 }, deer: { head: 26, body: 11 }, wolf: { head: 22, body: 9 }, hare: { head: 2, body: 1 }, bison: { head: 28, body: 12 }, reindeer: { head: 26, body: 11 } },
    arrow: { mammoth: { head: 18, body: 9 }, deer: { head: 30, body: 12 }, wolf: { head: 25, body: 10 }, hare: { head: 2, body: 1 }, bison: { head: 34, body: 15 }, reindeer: { head: 30, body: 12 } },
    stick: { mammoth: { head: 5, body: 4 }, deer: { head: 10, body: 8 }, wolf: { head: 8, body: 6 }, hare: { head: 1, body: 1 }, bison: { head: 12, body: 8 }, reindeer: { head: 10, body: 8 } },
  };
  let longThrowCelebrated = false;
  let kylieCelebrated = false;
  let lastThrowWallT = -999;
  // MISS COACHING (first-minute beat 1): wiring is built after weapons, so the
  // landed-without-hit hook is a forward-declared sink assigned once wiring exists.
  let onProjectileMiss: ((p: { x: number; z: number }) => void) | null = null;
  const noteLandedThrow = (point: THREE.Vector3, kind: ProjectileKind | NewProjKind | 'bolas'): void => {
    const distM = Math.hypot(point.x - player.position.x, point.z - player.position.z);
    session.noteHit(distM);
    const rounded = Math.round(distM);
    if (!longThrowCelebrated && distM >= 25) {
      longThrowCelebrated = true;
      hud.addKill(`WHAT A THROW — ${rounded}M`);
      hud.toast(`${rounded}M THROW`, 1800);
    } else if (!kylieCelebrated && kind === 'stick' && distM >= 15) {
      kylieCelebrated = true;
      session.noteKylie();
      hud.addKill(`KYLIE ARC — ${rounded}M`);
      hud.toast('KYLIE ARC', 1800);
    }
  };
  type NoiseThreat = { x: number; z: number; id: string; t: number; life: number; strength: number };
  const noiseThreats: NoiseThreat[] = [];
  let noiseSeq = 0;
  const addNoiseDrive = (
    point: { x: number; z: number }, strength = 0.82, life = 4.5, quiet = false,
  ): void => {
    noiseThreats.push({ x: point.x, z: point.z, id: `noise-${noiseSeq++}`, t: life, life, strength });
    if (!quiet) {
      hud.toast('ROCK CLATTER — HERD SPOOKED', 1500);
      guide.notify('noiseDrive');
    }
  };
  const wireHostNoise = (): void => {
    if (sync.host) sync.host.onNoise = (x, z) => addNoiseDrive({ x, z }, 0.82, 4.5, true);
  };
  wireHostNoise();
  // Shared animal-hit application (blood + host damage / guest report). Used by both
  // onHit (legacy kinds) and onHitAny (new kinds) so the kill/attribution path is one.
  const applyAnimalHit = (
    animal: AnimalKind, idx: number, zone: 'head' | 'body', point: THREE.Vector3, dmg: number,
  ): void => {
    const dir = engine.camera.getWorldDirection(new THREE.Vector3());
    const snowy = terrain.height(point.x, point.z) > 52;
    blood.spray(point, dir, dmg / 30, snowy);
    blood.decal(point.x, point.z, 0.35 + (dmg / 30) * 0.9, snowy);
    if (sync.guest) {
      sync.guest.reportHit(idx, zone, { x: dir.x, z: dir.z }, dmg, animal);
    } else {
      sync.host?.noteLocalHit(idx, animal);
      if (animal === 'mammoth') herd.takeDamage(idx, dmg, { x: dir.x, z: dir.z });
      else fauna.takeDamage(idx, dmg, { x: dir.x, z: dir.z }, animal);
    }
  };
  const applyBolasHit = (animal: AnimalKind, idx: number, point: THREE.Vector3): void => {
    const dir = engine.camera.getWorldDirection(new THREE.Vector3());
    if (sync.guest) {
      if (animal === 'mammoth') herd.entangle(idx, 3, { x: dir.x, z: dir.z });
      else fauna.entangle(idx, 3, { x: dir.x, z: dir.z });
      sync.guest.reportHit(idx, 'body', { x: dir.x, z: dir.z }, 0, animal, 'bolas');
    } else if (animal === 'mammoth') {
      herd.entangle(idx, 3, { x: dir.x, z: dir.z });
    } else {
      fauna.entangle(idx, 3, { x: dir.x, z: dir.z });
    }
    audio.play('thunk', { x: point.x, z: point.z });
    feel.hit('body', false);
    noteLandedThrow(point, 'bolas');
    session.noteBolas();
    hud.addKill('BOLAS ENTANGLE');
    hud.toast('ENTANGLED — DRIVE OR SPEAR', 1600);
  };
  const weapons = new WeaponSystem(
    engine.camera,
    terrain,
    engine.scene,
    engine.renderer.domElement,
    {
      onThrow: (kind, remaining) => {
        lastThrowWallT = performance.now() / 1000;
        if (kind === 'spear' || kind === 'dart') session.setSpears(remaining);
        session.noteThrow(); // saga: throws tally (spears-lost derives from recoveries)
        audio.play('whoosh');
      },
      onStick: (point, kind, remaining) => {
        if (kind === 'spear' || kind === 'dart') session.setSpears(remaining);
        audio.play('thunk', { x: point.x, z: point.z });
        guide.notify('nearSpear'); // teach walk-over recovery
        onProjectileMiss?.({ x: point.x, z: point.z }); // landed without a hit → coach
      },
      onHit: (targetId, zone, point, kind) => {
        audio.play('fleshHit', { x: point.x, z: point.z });
        if (zone === 'head') audio.play('boneCrunch', { x: point.x, z: point.z });
        feel.hit(zone, false); // animal connect — hitstop + crosshair flare (false = animal timing)
        // Saga: throw distance (player → impact). bestThrowM auto-tracks inside the session.
        noteLandedThrow(point, kind);
        // targetId scheme: 'mammoth-N' (member index) | `${animalKind}-G` (fauna global id).
        const [animal, idxStr] = targetId.split('-');
        if (animal === 'reindeer') hitTest.disarmReindeerAssist();
        // HEIDELBERGENSIS perk: +20% thrown damage (others ×1.0). INTEGRATION-species5 ASK 1d.
        applyAnimalHit(animal as AnimalKind, Number(idxStr), zone, point,
          DAMAGE[kind][animal as AnimalKind][zone] * perk.throwDamageMul);
      },
      // New-arsenal kinds (kylie 'stick' / 'woodenSpear' / bow 'arrow') only fire
      // onHitAny, never onHit — wire their hunt damage here (legacy kinds are skipped
      // to avoid double-applying). arrow scales with draw power. INTEGRATION-arsenal.
      onHitAny: (targetId, zone, point, kind, power) => {
        if (kind === 'bolas') {
          const [animal, idxStr] = targetId.split('-');
          applyBolasHit(animal as AnimalKind, Number(idxStr), point);
          return;
        }
        if (kind !== 'stick' && kind !== 'woodenSpear' && kind !== 'arrow') return;
        audio.play('fleshHit', { x: point.x, z: point.z });
        if (zone === 'head') audio.play('boneCrunch', { x: point.x, z: point.z });
        feel.hit(zone, false);
        noteLandedThrow(point, kind);
        const [animal, idxStr] = targetId.split('-');
        if (animal === 'reindeer') hitTest.disarmReindeerAssist();
        const base = NEW_DAMAGE[kind][animal as AnimalKind][zone];
        const dmg = kind === 'arrow' ? base * (0.5 + 0.5 * power) : base; // draw-scaled bow
        // HEIDELBERGENSIS perk: +20% thrown damage (others ×1.0). INTEGRATION-species5 ASK 1d.
        applyAnimalHit(animal as AnimalKind, Number(idxStr), zone, point, dmg * perk.throwDamageMul);
      },
      onPickup: (kind, carried) => {
        if (kind === 'spear' || kind === 'dart') session.setSpears(carried);
        audio.play('pickup');
      },
      onSwitch: () => audio.play('uiClick'),
      onMeleeSwing: () => audio.play('meleeWhoosh'),
      onDust: (point) => { onProjectileMiss?.({ x: point.x, z: point.z }); }, // blunt miss → coach
      onDistract: (point) => {
        audio.play('thunk', { x: point.x, z: point.z });
        if (sync.guest && net) net.sendAct({ act: 'noise', x: point.x, z: point.z });
        else addNoiseDrive(point);
      },
    },
    {
      isAimKeyDown: () => input.down('KeyF'),
      isActive: () => input.locked,
      isKeyDown: (code: string) => input.down(code),
    },
  );
  weapons.setIntersect((from, to) => hitTest.intersect(from, to));
  // true hunt start (full arsenal incl. club/bow) + SAPIENS marksman perk folded in:
  // faster (throwSpeedMul) + perfectly accurate (accuracyErrorRad 0) throws; other
  // species ride their neutral 1.0 / 0.01 (afarensis 0.92 / 0.03). ASK 1c.
  weapons.configure({
    current: startWeapon,
    throwSpeedMul: perk.throwSpeedMul,
    accuracyErrorRad: perk.accuracyErrorRad,
  });
  weapons.setFeel(feel); // melee connect hitstop fires from inside WeaponSystem (onStrike)
  weapons.onLunge = (dir, speed, dur) => player.lunge(dir, speed, dur);

  // ---- Per-species hunt FEEL + perks (INTEGRATION-species5 ASK 1) -------------
  // (a) FEEL — stature/speed/stoop/fov compressed to 60% of the Evolution spread.
  //     applySpeciesProfile eases from the current (fresh) body; sapiens (default)
  //     resolves to the identity profile so the e2e movement boot stays ~10m/2s.
  player.applySpeciesProfile(buildHuntProfile(self.species));
  // (b) ERECTUS perk — persistence hunter: stamina regen ×1.35 (others ×1.0).
  player.setStaminaRegenMul(perk.staminaRegenMul);
  // (e) NEANDERTHAL perk — +25% effective HP via 0.8× incoming damage (others ×1.0).
  //     session.hp is a hard 0..100 cap, so scaling damage-taken keeps HUD vitals
  //     math untouched. Wrap once before wiring/wolves can deal damage; every hunt
  //     damage path (hard landing, trample, bite) funnels through playerHit.
  //     Knockback-resist half lives in wiring.ts (the feel agent's file) — HP-only
  //     here still reads "tanky"; knockback is a wiring follow-up per the doc.
  const dmgTakenMul = 1 / perk.maxHpMul; // neanderthal 0.8, others 1.0
  if (dmgTakenMul !== 1) {
    const rawPlayerHit = session.playerHit.bind(session);
    session.playerHit = (dmg: number) => rawPlayerHit(dmg * dmgTakenMul);
  }

  // Wiring needs the fully-built weapons (aim FOV pinch) + feel (damage tilt) + settings (FOV).
  const wiring = new GameWiring({
    camera: engine.camera, audio, input, terrain, player, herd, fauna, session, hud, guide, blood,
    feel, settings, weapons,
    onReindeerCrossingCue: () => hitTest.armReindeerAssist(12500),
  });
  wiring.sendAct = net ? (a) => net.sendAct(a) : null;
  wiring.isGuest = !!sync.guest;
  wiring.selfId = selfThreatId;
  onProjectileMiss = (p) => wiring.noteMiss(p); // beat 1: coach a missed throw
  wiring.onFirstKill = () => tribe?.cheer('FIRST BLOOD!'); // beat 3: tribe cheer on first kill
  // Solo: herd/fauna events flow straight to the wiring. With net, HostSync owns
  // herd.onEvent + fauna.onEvent and forwards GameEvents via sync.*.onEvent (set below).
  if (!net) {
    herd.onEvent((e) => {
      wiring.animalEvent(e.type, e.memberIndex, e.x, e.z);
      if (e.type === 'trample' && tribe) {
        const states = tribe.playerStates();
        for (let i = 0; i < states.length; i++) {
          const dx = states[i].x - e.x, dz = states[i].z - e.z;
          if (dx * dx + dz * dz < 9) tribe.trample(i);
        }
      }
    });
    fauna.onEvent((e) => wiring.faunaEvent(e));
  }
  // Footfall presence (INTEGRATION-presence §1): pre-culled to ~60m by setCamera.
  herd.onFootfall((e) => {
    audio.play('stomp', { x: e.x, z: e.z });
    const dx = e.x - player.position.x, dz = e.z - player.position.z;
    if (e.heavy && dx * dx + dz * dz < 625) feel.recoilKick(0.7); // ground-shake <25m
  });
  // STAGED DEATH (mammoth-death.ts): pained bellow on the stagger, deep crushing thud
  // on impact. LOCAL channel like onFootfall/onIce — derived from deadT so host and
  // guests fire identically (never the net GameEvent stream). The impact's heavy
  // footfall event (raised inside the herd) reuses the onFootfall camera-shake wiring.
  herd.onDeathBeat((e) => {
    if (e.kind === 'bellow') audio.play('death', { x: e.x, z: e.z }); // low pained groan
    else { // IMPACT: deep body thud — stomp at the body line + a bone-crush layer
      audio.play('stomp', { x: e.x, z: e.z });
      audio.play('boneCrunch', { x: e.x, z: e.z });
    }
  });
  // FROZEN LAKE (GAME-DESIGN §2): creak → crack → BREAKTHROUGH audio cues, LOCAL
  // channel only (never the net GameEvent stream). On every client that renders
  // the mammoth (host raises from sim; guests re-derive). Drive-them-to-the-ice tip.
  herd.onIce((e) => {
    if (e.type === 'icecreak') audio.play('iceCreak', { x: e.x, z: e.z });
    else if (e.type === 'icecrack') audio.play('iceCrack', { x: e.x, z: e.z });
    else if (e.type === 'breakthrough') {
      audio.play('iceCrack', { x: e.x, z: e.z });
      const dx = e.x - player.position.x, dz = e.z - player.position.z;
      if (dx * dx + dz * dz < 6400) feel.recoilKick(1.4); // big crack felt within 80m
      guide.notify('mammothMired'); // "DRIVE THEM TO THE ICE" / "spear it while it's stuck"
    }
  });
  guide.notify('weaponReady'); // queued until first pointer lock; chains the aim tip
  // FP arms match the customized hunter (INTEGRATION-lobby2 ripple).
  const skin = new THREE.Color(
    SKIN_RAMPS[self.appearance.species][Math.min(4, Math.max(0, self.appearance.skinTone))]);
  fpRig.setSkinTone(skin);
  fpRig.setSpeciesLook({ furCoverage: 0, armScale: 1, skinTone: skin }); // hunt look: bare arms
  let rigBob = 0;
  const threats: FaunaThreat[] = []; // herd reads x/z/id; fauna also reads yaw/hp
  const remoteThreats = new Map<string, FaunaThreat>(); // sampled remote players (host-only use)

  // Cave-painting SAGA CARD crowns the round (INTEGRATION-feast ASK 3). Self-injecting
  // overlay (z 950, above HUD) with the PLAY AGAIN hook; supersedes hud.showRoundEnd.
  session.on('roundEnd', (r) => {
    if (isDaily && !practiceRun) saveDailyRecord(Math.round(r.saga.feast), r.saga, roundDateStr, activeWorldId);
    audio.play(r.feastTier.tier >= 2 ? 'win' : 'lose');
    new SagaCard({ result: r, practice: practiceRun, onPlayAgain: () => location.reload() });
  });
  session.on('feastTier', () => tribe?.cheer('FEAST!'));
  tribe?.onEvent((e) => {
    if (e.type === 'shout') hud.toast(`${e.name}: ${e.line}`, 1800);
    else if (e.type === 'down') session.noteTribeDown();
  });

  (window as unknown as Record<string, unknown>).__ph =
    { engine, input, terrain, sky, player, grass, groundVignettes, herd, fauna, waterfowl, hitTest, weapons, net, session, tribe, wiring, guide,
      world: activeWorld,
      thirdPerson, // debug/test handle: enabled, enter()/exit()/zoom(), body
      blueHour: {
        active: (): boolean => blueHourT > 0,
        remaining: (): number => Math.max(0, blueHourT),
        end: (): void => {
          blueHourT = 0;
          sky.setBlueHour(false);
          clouds.setBlueHour(false);
          camp.setBlueHour(false);
          terrain.setSunDirection(sky.sunDirection);
          terrain.setBlueHour(false);
          grass.setSunDirection(sky.sunDirection);
          grass.setBlueHour(false);
          weather.setSunDirection(sky.sunDirection);
          weather.setBlueHour(false);
          engine.setSunDirection(sky.sunDirection);
          engine.setBlueHour(false);
          engine.renderer.toneMappingExposure = 1.12;
        },
      },
      noiseDrive: {
        add: (x: number, z: number): void => addNoiseDrive({ x, z }, 0.82, 4.5, true),
        clear: (): void => { noiseThreats.length = 0; },
        active: (): number => noiseThreats.length,
      },
      daily: isDaily ? { date: roundDateStr, seed: activeSeed, world: activeWorldId, practice: practiceRun, challenge: dailyChallenge } : null,
      animalKinds: ANIMAL_KINDS,
      // Verification signals: the applied per-species hunt feel + perk (species5).
      species: self.species, perk, huntProfile: buildHuntProfile(self.species),
      stealth01: 1 - perk.detectionMul, dmgTakenMul };

  // AFARENSIS perk (INTEGRATION-species5 ASK 1f): stealth — animals notice you
  // later. stealth01 = 1 - detectionMul (afarensis 0.2, others 0.0). The herd /
  // fauna update signatures take no per-player stealth arg and stepMode/sense read
  // none, so the main.ts-owned lever is the local threat's fear01: a stealthy
  // hunter projects an attenuated presence, so the fear-steered flee response (and
  // the contagion that follows it) kicks in later and softer. The deeper
  // detection-RADIUS cut (animal-state.ts stepMode's stealth01 param) lives in
  // another integrator's file — that's the documented MP/host follow-up half.
  const stealth01 = 1 - perk.detectionMul; // afarensis 0.2, others 0.0
  const stealthFear = 1 - stealth01; // afarensis ×0.8 presence, others ×1.0

  // STEERABLE FEAR scariness (GAME-DESIGN §2): posture/tool → 0..1 fear weight the
  // herd steers away from. Crouched creep barely registers; a lit torch shoves.
  // Afarensis stealth attenuates the projected fear (animals notice it later).
  const scariness = (): number => {
    const postureFear = player.isCrouched ? 0.06 : player.groundSpeed > 7 ? 0.6 : player.groundSpeed > 0.5 ? 0.3 : 0.2;
    return (weapons.currentWeapon === 'torch' ? 1 : postureFear) * stealthFear;
  };
  // DETECTION stealth (PLAYTEST-VERDICT #1/#9 — the crouch-creep that closes to throw
  // range): stance drives stepMode's alert-radius cut; afarensis adds its species bonus.
  // Crouched-slow ≈ 11m mammoth detection; walking ~23m; sprinting = full 30m.
  const stanceStealth = (): number => Math.min(1,
    (player.isCrouched && player.groundSpeed < 2.6 ? 0.9
      : player.groundSpeed > 7 ? 0 : player.groundSpeed > 0.5 ? 0.35 : 0.5) + stealth01);

  const world = (dt: number, time: number) => {
    const realDt = dt;        // wall-clock dt for impulses/breath/heartbeat/HUD
    dt = feel.scale(dt);      // dilated sim dt (hitstop + kill slow-mo) — feeds everything below
    player.sensMul = settings.sensMul;
    player.invertY = settings.invertY;
    herd.setCamera(engine.camera.position); // distance-silhouette + footfall/VFX culling
    player.update(dt);
    for (let i = noiseThreats.length - 1; i >= 0; i--) {
      noiseThreats[i].t -= realDt;
      if (noiseThreats[i].t <= 0) noiseThreats.splice(i, 1);
    }
    // Host (or solo) simulates; guests interpolate host snapshots instead.
    if (!net || net.isHost) {
      threats.length = 0;
      threats.push({
        x: player.position.x, z: player.position.z, id: selfThreatId,
        yaw: player.viewYaw, hp: selfHp, // wolves lunge from behind / vs the wounded
        fear01: scariness(), // STEERABLE FEAR — drives the herd's flee lane (§2)
        stealth01: stanceStealth(), // DETECTION cut — crouch-creep closes to spear range
      });
      for (const n of noiseThreats) {
        const fade = THREE.MathUtils.clamp(n.t / n.life, 0, 1);
        threats.push({ x: n.x, z: n.z, id: n.id, fear01: n.strength * fade, stealth01: 0 });
      }
      for (const t of remoteThreats.values()) threats.push(t);
      if (tribe) for (const tt of tribe.herdThreats()) threats.push(tt);
      herd.update(dt, time, threats);
      fauna.update(dt, time, threats, herd.state()); // a charging mammoth routs the pack
      if (tribe) {
        const recentlyThrew = performance.now() / 1000 - lastThrowWallT < 3;
        tribe.update(dt, time, {
          px: player.position.x,
          pz: player.position.z,
          pyaw: player.viewYaw,
          playerCrouched: player.isCrouched,
          herd: {
            memberCount: () => herd.state().length,
            memberPos: (i) => {
              const w = herd.state()[i];
              return w ? { x: w[2], z: w[3] } : null;
            },
            isDead: (i) => herd.isDead(i),
            charger: (px, pz) => herd.charger(px, pz),
            takeDamage: (i, amount, dir) => herd.takeDamage(i, amount, dir),
          },
          celebrating: false,
          playerEngaged: input.down('KeyF') || recentlyThrew,
        });
      }
      sync.host?.update(dt); // 10Hz snapshot broadcast (no-op between ticks)
    } else {
      sync.guest?.update(dt, time); // drives herd/fauna applyWire per animal
    }
    hitTest.refresh(herd, terrain, fauna);
    waterfowl.update(dt, time, player.position, herd.state());
    weapons.update(dt);
    pollViewToggle();
    rigBob = player.groundSpeed > 0.5 ? rigBob + dt * (2.8 + player.groundSpeed) : 0;
    if (thirdPerson.enabled) {
      // player.update(dt) already wrote the FP camera; TP overwrites it AFTER
      // (last-writer-wins) so controls.ts needs no change. FP arms are hidden.
      thirdPerson.update(dt, player.position, player.viewYaw, player.viewPitch, player.groundSpeed);
      const body = thirdPerson.body;
      if (body) {
        if (!tpSway) {
          tpSway = new SwaySystem();
          tpSway.attach(body.group);
        }
        body.group.getWorldPosition(_swayPos);
        tpSway.update(dt, _swayPos, body.group.rotation.y);
        if (!tpShadow) tpShadow = new ContactShadow(engine.scene);
        const fp = body.group.position; // TP body origin = feet (third-person.ts)
        tpShadow.place(fp.x, terrain.height(fp.x, fp.z), fp.z, fp.y);
        tpShadow.setVisible(true);
      }
    } else {
      tpShadow?.setVisible(false);
      fpRig.update(dt, weapons.rigState, rigBob, weapons.currentWeapon, weapons.spinPhase);
    }
    worldFrame(dt, time);
    if (blueHourT > 0) {
      blueHourT = Math.max(0, blueHourT - realDt);
      if (blueHourT === 0) {
        sky.setBlueHour(false);
        clouds.setBlueHour(false);
        camp.setBlueHour(false);
        terrain.setSunDirection(sky.sunDirection);
        terrain.setBlueHour(false);
        grass.setSunDirection(sky.sunDirection);
        grass.setBlueHour(false);
        weather.setSunDirection(sky.sunDirection);
        weather.setBlueHour(false);
        engine.setSunDirection(sky.sunDirection);
        engine.setBlueHour(false);
        engine.renderer.toneMappingExposure = 1.12;
        hud.toast('SUNRISE OVER THE ICE', 2200);
      }
    }
    wiring.frame(dt); // session tick, HUD, butcher/feed loops
    // Camera impulse + low-hp feel + breath ride REAL dt so slow-mo doesn't freeze them.
    feel.applyTo(engine.camera, realDt);
    feel.lowHpPulse(selfHp, realDt);
    const winded = Math.max(0, 1 - player.stamina / 25);
    breath.update(realDt, winded);
    if (player.groundSpeed > 7) breath.exhale(0.5); // sprint exhale (rate-limited by pool)
    if (input.locked) settings.noteLocked();
    if (introTrumpet < 0 && input.locked) introTrumpet = 1.2;
    else if (introTrumpet > 0) {
      introTrumpet -= realDt;
      if (introTrumpet <= 0) { introTrumpet = 0; audio.play('trumpet', HERD_SPAWN); }
    }
  };

  engine.prewarmGpu();
  if (!net) {
    engine.start(world);
    return;
  }

  // --- Interim presence mesh (until P3 host-authoritative combat):
  // every peer broadcasts its own PlayerWire at 10Hz over the lobby channel.
  const profiles = new Map<string, PlayerProfile>([[self.id, self]]);
  const remotes = new Map<string, {
    buf: RemotePlayerBuffer; avatar: RemoteAvatar; lastT: number; since: number;
    sway: SwaySystem | null;
  }>();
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
    hp: selfHp, // rides PlayerWire[7] — wolf courage + future PvP read real health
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
      sync.host = promoteToHost(net, herd, sync.guest, fauna, session); // inherits shared state
      sync.host.onEvent = onGameEvent;
      wireHostNoise();
      sync.guest = null;
      wiring.isGuest = false;
    }
    // Other guests do nothing: GuestSync detects the new sender automatically.
  };
  net.onLobby((msg, from) => {
    if (msg.kind === 'hello') {
      // Full member: name/species + appearance/loadout for the rigged avatar.
      profiles.set(from, { ...msg.member, id: from });
      // Rival species in the roster flips the round to versus (safe pre-roundEnd).
      const teams = previewTeams([...profiles.values()].map((p) => ({ ...p, ready: true })));
      session.setMode(teams.coop ? 'coop' : 'versus');
      guide.setMode(teams.coop ? 'coop' : 'versus');
    } else if (msg.kind === 'pstate') {
      let r = remotes.get(from);
      if (!r) {
        const p = profiles.get(from);
        const species = p?.species ?? 'sapiens';
        const avatar = new RemoteAvatar(
          engine.scene,
          p?.appearance ?? { species },
          p?.name ?? 'Hunter');
        // INTEGRATION-species5 ASK 2: morph the remote body per species once its
        // rigged avatar resolves (tiny afarensis → tall barrel-chested neanderthal),
        // mirroring the lobby dais preview. No-op when .realistic is null (the GLB
        // fell back to the procedural Caveman, whose geometry already encodes species).
        void avatar.ready.then(() => {
          if (avatar.realistic) SpeciesMorph.apply(avatar.realistic, rungOfSpecies(species));
        });
        r = { buf: new RemotePlayerBuffer(), avatar, lastT: 0, since: 0, sway: null };
        remotes.set(from, r);
      }
      if (msg.t > r.lastT) {
        r.buf.push(decodePlayer(msg.w, profiles), msg.t);
        r.lastT = msg.t;
        r.since = 0;
      }
    }
  });
  const helloMsg = { kind: 'hello' as const, member: { ...self, ready: true } };
  net.sendLobby(helloMsg);

  engine.prewarmGpu();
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
        // Mammoths react to guests too; yaw + hp let wolves flank and pick on the wounded.
        remoteThreats.set(id, { x: s.x, z: s.z, id, yaw: s.yaw, hp: s.hp });
      }
      r.avatar.update(dt, time); // clips/look need every frame, not just samples
      const realistic = r.avatar.realistic;
      if (realistic) {
        if (!r.sway) {
          r.sway = new SwaySystem();
          r.sway.attach(realistic.group);
        }
        r.avatar.group.getWorldPosition(_swayPos);
        r.sway.update(dt, _swayPos, r.avatar.group.rotation.y);
      }
    }
  });
}
