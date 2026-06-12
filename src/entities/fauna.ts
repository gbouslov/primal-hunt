import * as THREE from 'three';
import { mulberry32, WORLD_SEED } from '../core/rng';
import type { Terrain } from '../world/terrain';
import { encodeAnimal, type AnimalKind, type AnimalWire } from '../net/protocol';
import { Deer, enterDeerFlee, stepDeer } from './deer';
import { SnowHare } from './hare';
import { SteppeBison, BISON_PROFILE, makeBisonSim, stepBison, enterBisonBolt, type BisonSim } from './bison';
import { Wolf, stepWolfPack, makeMeatChunk, type CarcassInfo, type PackCtx, type WolfSim } from './wolf';
import { Scavengers } from './scavengers';
import {
  applySteer, makeCritter, moveCritter, pushBounds, sense, separate,
  type Critter, type FaunaThreat,
} from './quadruped';
import {
  applyFlinch, carcassFall, LYING_DROP, startFlinch,
  type CritterKind, type DeathPosable,
} from './quadruped-gait';
import { makeSnareVfx } from './snare-vfx';

export type { FaunaThreat } from './quadruped';

export type FaunaEvent =
  | { type: 'bite'; wolfId: number; targetId: string; dmg: number; x: number; z: number }
  | { type: 'kill'; id: number; kind: AnimalKind; x: number; z: number }
  | { type: 'deerkill'; deerId: number; wolfId: number; x: number; z: number }
  | { type: 'stampede'; x: number; z: number; n: number }
  | { type: 'wolfRouted'; wolfId: number; x: number; z: number; n: number }
  /** A wolf tore a chunk off an undefended carcass. carcass = session butcher key
   *  (mammoth member index | FAUNA_ID_OFFSET + fauna id); the orchestrator decrements
   *  that carcass's remaining butcher yield and toasts "WOLVES TOOK MEAT". */
  | { type: 'meatSteal'; wolfId: number; carcass: number; x: number; z: number };

const FAUNA_ID_OFFSET = 1000; // mirror of net/sync.ts — fauna butcher keys are id + this

/** Hit-test sphere, same convention as herd-hittest. */
export interface FaunaSphere {
  id: number; kind: AnimalKind;
  cx: number; cy: number; cz: number; r: number;
  zone: 'head' | 'body';
}

interface DeerMember extends Critter {
  deer: Deer | SnowHare | SteppeBison; snare: THREE.Group; isHare?: boolean; isBison?: boolean;
  isStampede?: boolean; stampedeLane?: number;
}
interface BisonMember extends BisonSim {
  deer: SteppeBison; snare: THREE.Group; isBison: true;
}
interface WolfMember extends WolfSim { wolf: Wolf; meatChunk: THREE.Mesh; snare: THREE.Group }

const WOLF_ID = 100; // global ids: deer 0..n-1, wolves 100..103
const DEER_SPAWN = { x: -160, z: 110 }; // within a short walk of camp (discoverability)
const HARE_SPAWNS = [
  { x: 24, z: -12 }, { x: 36, z: -26 }, { x: 50, z: -42 }, { x: 58, z: -14 }, { x: 72, z: -36 },
] as const;
const BISON_SPAWN = { x: -235, z: 175 };
const DEN = { x: 80, z: 380 };
const DEER_MS = 9; // flee speed, m/s at speed01 = 1
const HARE_MS = 7.4; // fast enough to be funny, slow enough to hit
const BISON_MS = BISON_PROFILE.maxSpeed; // heavy panic grazer: slower than deer, much bulkier
const WOLF_MS = 9.8; // slightly faster — zigzag is the deer's equalizer
const STAMPEDE_COUNT = 7;
const STAMPEDE_MS = 12.5;
const STAMPEDE_X0 = -330;
const STAMPEDE_X1 = 330;
const STAMPEDE_Z = -52; // between camp and the mammoth vista, so it crosses the opening shot
const BITE_DMG = 12;
const STEAL_RANGE = 120; // a carcass within this draws the pack to scavenge
const DEFEND_RADIUS = 10; // player this close (and facing) makes wolves hesitate

/**
 * Host-authoritative deer herd + wolf pack. Deer: GRAZE/ALERT/FLEE/DEAD,
 * 30 hp. Wolves: ROAM/STALK/CHASE/CIRCLE/LUNGE/FEED/FLEE/DEAD, 25 hp; they
 * hunt the same deer the player does (emergent competition) and harass
 * players in a courage-weighted circle. Deterministic spawn via mulberry32;
 * update is RNG-free, so host and a netless solo run stay identical.
 */
export class Fauna {
  private deerM: DeerMember[] = [];
  private wolfM: WolfMember[] = [];
  private terrain: Terrain;
  private hungerT = 0; // drives the pack's roam loop toward the deer grounds
  private cb?: (e: FaunaEvent) => void;
  /** Ravens self-register here — no main.ts wiring needed (see INTEGRATION-stories.md). */
  readonly scavengers: Scavengers;
  private playerEye = new THREE.Vector3();
  private stampedeAt = 55;
  private stampedeStarted = false;
  private stampedeDone = false;

  constructor(scene: THREE.Object3D, terrain: Terrain, seed = WORLD_SEED + 6100) {
    this.terrain = terrain;
    this.scavengers = new Scavengers(scene, terrain);
    const rng = mulberry32(seed);
    for (let i = 0; i < 9; i++) { // looser spread than the mammoth herd
      const a = rng() * Math.PI * 2;
      const r = 6 + rng() * 26;
      const x = DEER_SPAWN.x + Math.cos(a) * r, z = DEER_SPAWN.z + Math.sin(a) * r;
      const yaw = rng() * Math.PI * 2;
      const deer = new Deer(i === 0 || rng() < 0.3); // at least one big-antlered male
      this.place(deer.group, x, z, yaw, scene);
      const snare = makeSnareVfx('deer');
      deer.group.add(snare);
      this.deerM.push({ ...makeCritter(x, z, yaw, 30, rng() * Math.PI * 2, 'GRAZE'), deer, snare });
    }
    for (let i = 0; i < HARE_SPAWNS.length; i++) {
      const p = HARE_SPAWNS[i];
      const x = p.x + (rng() - 0.5) * 7;
      const z = p.z + (rng() - 0.5) * 7;
      const yaw = rng() * Math.PI * 2;
      const deer = new SnowHare();
      this.place(deer.group, x, z, yaw, scene);
      const snare = makeSnareVfx('hare');
      deer.group.add(snare);
      this.deerM.push({ ...makeCritter(x, z, yaw, 1, rng() * Math.PI * 2, 'GRAZE'), deer, snare, isHare: true });
    }
    for (let i = 0; i < 5; i++) {
      const a = rng() * Math.PI * 2;
      const r = 8 + rng() * 24;
      const x = BISON_SPAWN.x + Math.cos(a) * r;
      const z = BISON_SPAWN.z + Math.sin(a) * r;
      const yaw = rng() * Math.PI * 2;
      const deer = new SteppeBison(seed + 340 + i);
      this.place(deer.group, x, z, yaw, scene);
      const snare = makeSnareVfx('deer');
      deer.group.add(snare);
      this.deerM.push({ ...makeBisonSim(x, z, yaw, rng() * Math.PI * 2), deer, snare, isBison: true });
    }
    // Rare red-deer crossing (GAME-DESIGN §3): preallocated so multiplayer guests
    // have matching animal ids; hidden until the host starts the once-per-run beat.
    this.stampedeAt = 48 + rng() * 24;
    for (let i = 0; i < STAMPEDE_COUNT; i++) {
      const lane = (i - (STAMPEDE_COUNT - 1) / 2) * 4.5 + (rng() - 0.5) * 2.5;
      const x = STAMPEDE_X0 - i * 8 - rng() * 18;
      const z = STAMPEDE_Z + lane;
      const deer = new Deer(i === 0); // one antlered lead stag, the rest slimmer hinds
      deer.group.visible = false;
      this.place(deer.group, x, z, Math.PI / 2, scene);
      const snare = makeSnareVfx('deer');
      deer.group.add(snare);
      this.deerM.push({
        ...makeCritter(x, z, Math.PI / 2, 30, rng() * Math.PI * 2, 'STAMPEDE_WAIT'),
        deer, snare, isStampede: true, stampedeLane: lane,
      });
    }
    for (let i = 0; i < 4; i++) {
      const a = rng() * Math.PI * 2;
      const x = DEN.x + Math.cos(a) * 6, z = DEN.z + Math.sin(a) * 6;
      const yaw = rng() * Math.PI * 2;
      const wolf = new Wolf();
      this.place(wolf.group, x, z, yaw, scene);
      const meatChunk = makeMeatChunk();
      meatChunk.position.set(0, 0.62, 0.55); // gripped at the muzzle (+Z forward)
      wolf.group.add(meatChunk);
      const snare = makeSnareVfx('wolf');
      wolf.group.add(snare);
      this.wolfM.push({
        ...makeCritter(x, z, yaw, 25, rng() * Math.PI * 2, 'ROAM'),
        wolf, flank: (i % 2 === 0 ? 1 : -1) * (0.7 + rng() * 0.6), lungeCd: 2 + i, creep01: 0,
        hasMeat: false, meatChunk, snare,
      });
    }
  }

  private place(g: THREE.Object3D, x: number, z: number, yaw: number, scene: THREE.Object3D): void {
    g.rotation.order = 'YXZ'; // yaw, slope pitch, death roll
    g.position.set(x, this.terrain.height(x, z), z);
    g.rotation.y = yaw;
    scene.add(g);
  }

  onEvent(cb: (e: FaunaEvent) => void): void {
    this.cb = cb;
  }

  /** @param herdState mammoth herd wire state — a charging mammoth routs the pack. */
  update(dt: number, time: number, threats: FaunaThreat[] = [], herdState?: AnimalWire[]): void {
    dt = Math.min(dt, 0.1);
    this.maybeStartStampede(time);
    // Deer fear players AND actively hunting wolves.
    const deerThreats = [...threats];
    for (let i = 0; i < this.wolfM.length; i++) {
      const w = this.wolfM[i];
      if (w.mode === 'STALK' || w.mode === 'CHASE' || w.mode === 'CIRCLE' || w.mode === 'LUNGE') {
        deerThreats.push({ x: w.x, z: w.z, id: `wolf-${WOLF_ID + i}` });
      }
    }
    let cx = 0, cz = 0, alive = 0;
    for (const m of this.deerM) {
      if (m.mode === 'DEAD' || m.isStampede) continue;
      cx += m.x; cz += m.z; alive++;
    }
    if (alive > 0) { cx /= alive; cz /= alive; }

    for (const m of this.deerM) {
      if (m.mode === 'DEAD') { this.fall(m, m.deer.group, dt); continue; }
      if (m.isStampede) {
        this.stepStampede(m, dt, time);
        continue;
      }
      sense(m, deerThreats);
      if (m.isHare) stepHare(m, dt, time);
      else if (m.isBison) stepBison(m as BisonMember, { cx, cz }, dt, time);
      else stepDeer(m, dt, time, cx, cz, () => {});
    }
    for (const m of this.deerM) { // panic contagion: deer runners spook nearby deer, not the whole mixed ecosystem
      if (m.isStampede || m.isHare || m.mode !== 'FLEE') continue;
      for (const o of this.deerM) {
        if (o.isStampede || o.isHare) continue;
        if ((o.mode === 'GRAZE' || o.mode === 'ALERT') && Math.hypot(o.x - m.x, o.z - m.z) < 48) {
          enterDeerFlee(o);
          o.fleeX = m.fleeX; o.fleeZ = m.fleeZ; // follow the same escape line
        }
      }
    }
    for (const m of this.deerM) {
      if (m.isStampede) continue; // moved by stepStampede(), not herd separation
      if (m.mode === 'DEAD') continue;
      separate(m, this.deerM, m.isHare ? 2.2 : m.isBison ? BISON_PROFILE.separationRadius : 5, m.isHare ? 1.2 : m.isBison ? 2.2 : 1.8);
      pushBounds(m);
      applySteer(m, dt);
      moveCritter(m, m.deer.group, dt, this.terrain, m.isBison ? BISON_MS : m.isHare ? HARE_MS : DEER_MS, m.isHare ? 5 : m.isBison ? 2.4 : 3);
      this.updateSnare(m, time);
      if (m.isBison) {
        (m.deer as SteppeBison).update(dt, time, m.speed01, m.mode === 'WATCH' || m.mode === 'BOLT' ? 1 : 0, m.mode === 'GRAZE' ? 1 : 0);
      } else m.deer.update(dt, time, m.speed01, m.mode === 'ALERT' ? 1 : 0);
      this.flinch(m, dt); // additive hit-reaction over the gait
    }

    this.stepWolves(dt, time, threats, herdState, cx, cz, alive);
    this.stepScavengers(dt, time, threats, herdState);
  }

  /** Ravens wheel over carcasses (player's + the pack's kills) or the densest herd.
   *  threats[0] is the local player (main.ts pushes self first) — the listener. */
  private stepScavengers(
    dt: number, time: number, threats: FaunaThreat[], herdState?: AnimalWire[],
  ): void {
    const p = threats[0];
    if (!p) return;
    this.playerEye.set(p.x, this.terrain.height(p.x, p.z) + 1.6, p.z);
    const carcasses: THREE.Vector3[] = [];
    for (const w of herdState ?? []) { // dead mammoths
      if (w[1] === 0 && w[6] <= 0) carcasses.push(new THREE.Vector3(w[2], 0, w[3]));
    }
    for (const m of this.deerM) if (m.mode === 'DEAD') carcasses.push(new THREE.Vector3(m.x, 0, m.z));
    this.scavengers.update(dt, time, this.playerEye, herdState ?? [], carcasses);
  }

  private stepWolves(
    dt: number, time: number, threats: FaunaThreat[],
    herdState: AnimalWire[] | undefined, deerCx: number, deerCz: number, deerAlive: number,
  ): void {
    this.hungerT += dt;
    let charge: { x: number; z: number } | null = null;
    let chargeD = Infinity;
    const wc = this.wolfM[0];
    for (const w of herdState ?? []) { // [id, kind, x, z, yaw, speed01, hp]
      if (w[1] !== 0 || w[5] < 0.75 || w[6] <= 0) continue;
      const d = Math.hypot(w[2] - wc.x, w[3] - wc.z);
      if (d < chargeD) { chargeD = d; charge = { x: w[2], z: w[3] }; }
    }
    const k = deerAlive > 0 ? Math.min(0.85, this.hungerT / 180) : 0; // hunger drive
    const home = { x: DEN.x + (deerCx - DEN.x) * k, z: DEN.z + (deerCz - DEN.z) * k };
    const ctx: PackCtx = {
      wolves: this.wolfM,
      home,
      deer: this.deerM.map((m) => ({ x: m.x, z: m.z, hp: m.hp, alive: m.mode !== 'DEAD' })),
      players: threats,
      charge,
      carcass: this.nearestCarcass(wc.x, wc.z, threats, herdState),
      onBiteDeer: (wi, di) => this.wolfBitesDeer(wi, di),
      onBitePlayer: (wi, t) => this.emit({
        type: 'bite', wolfId: WOLF_ID + wi, targetId: t.id, dmg: BITE_DMG,
        x: this.wolfM[wi].x, z: this.wolfM[wi].z,
      }),
      onStealMeat: (wi, carc) => this.emit({
        type: 'meatSteal', wolfId: WOLF_ID + wi, carcass: Number(carc.id),
        x: this.wolfM[wi].x, z: this.wolfM[wi].z,
      }),
    };
    stepWolfPack(ctx, dt, time);
    for (const m of this.wolfM) {
      m.meatChunk.visible = m.hasMeat; // jaw-gripped chunk while dragging a steal home
      if (m.mode === 'DEAD') { this.fall(m, m.wolf.group, dt); continue; }
      separate(m, this.wolfM, 2.5, 1.5);
      pushBounds(m);
      applySteer(m, dt);
      moveCritter(m, m.wolf.group, dt, this.terrain, WOLF_MS, 3.5);
      this.updateSnare(m, time);
      m.wolf.update(dt, time, m.speed01, m.creep01);
      this.flinch(m, dt); // additive hit-reaction over the gait
    }
  }

  /**
   * Nearest scavengeable carcass for the pack (player's downed mammoth/deer or
   * the pack's own past kill), with a 'defended' flag set when a player stands
   * within DEFEND_RADIUS and is roughly facing it. id = the orchestrator butcher
   * key so the meatSteal event can decrement that carcass's remaining yield.
   */
  private nearestCarcass(
    wx: number, wz: number, threats: FaunaThreat[], herdState?: AnimalWire[],
  ): CarcassInfo | null {
    let best: { id: string; x: number; z: number } | null = null;
    let bestD = STEAL_RANGE;
    for (const w of herdState ?? []) { // [id, kind, x, z, yaw, speed01, hp] — dead mammoth = carcass
      if (w[1] !== 0 || w[6] > 0) continue;
      const d = Math.hypot(w[2] - wx, w[3] - wz);
      if (d < bestD) { bestD = d; best = { id: String(w[0]), x: w[2], z: w[3] }; }
    }
    for (const m of this.deerM) { // a downed deer (player's or the pack's prior kill)
      if (m.mode !== 'DEAD') continue;
      const d = Math.hypot(m.x - wx, m.z - wz);
      if (d < bestD) { bestD = d; best = { id: String(FAUNA_ID_OFFSET + this.deerM.indexOf(m)), x: m.x, z: m.z }; }
    }
    if (!best) return null;
    let defended = false;
    for (const t of threats) {
      const dx = best.x - t.x, dz = best.z - t.z;
      const dist = Math.hypot(dx, dz);
      if (dist > DEFEND_RADIUS) continue;
      if (t.yaw === undefined) { defended = true; break; } // no facing info: presence guards
      const fdot = (Math.sin(t.yaw) * dx + Math.cos(t.yaw) * dz) / Math.max(dist, 1e-3);
      if (fdot > 0.26) { defended = true; break; } // within ~75° of the look direction
    }
    return { id: best.id, x: best.x, z: best.z, defended };
  }

  private wolfBitesDeer(wolfIdx: number, deerIdx: number): void {
    const d = this.deerM[deerIdx];
    if (d.mode === 'DEAD') return;
    d.hp = Math.max(0, d.hp - 10);
    if (d.hp > 0) { startFlinch(d); enterDeerFlee(d); return; }
    d.mode = 'DEAD';
    d.deadT = 0;
    d.deathMomentum = d.speed01;
    this.emit({ type: 'deerkill', deerId: deerIdx, wolfId: WOLF_ID + wolfIdx, x: d.x, z: d.z });
    for (let i = 0; i < this.wolfM.length; i++) { // the pack settles in to feed
      const w = this.wolfM[i];
      if (w.mode === 'DEAD' || w.mode === 'FLEE') continue;
      w.mode = 'FEED'; w.modeT = 0; w.cd = 16 + i * 3;
      w.tx = d.x; w.tz = d.z;
    }
    this.hungerT = 0;
  }

  /** Direction the attack travelled (attacker -> animal); survivors flee along it. */
  takeDamage(id: number, amount: number, fromDir?: { x: number; z: number }, _kind?: AnimalKind): number {
    const m = this.byId(id);
    if (!m || m.mode === 'DEAD') return m ? m.hp : 0;
    m.hp = Math.max(0, m.hp - amount);
    if (fromDir) {
      const l = Math.hypot(fromDir.x, fromDir.z);
      if (l > 1e-4) { m.fleeX = fromDir.x / l; m.fleeZ = fromDir.z / l; }
    }
    const isDeer = id < WOLF_ID;
    if (m.hp <= 0) {
      m.mode = 'DEAD';
      m.deadT = 0;
      m.deathMomentum = m.speed01; // latch ground speed for the momentum tumble
      m.speed01 = 0;
      this.emit({ type: 'kill', id, kind: this.kindOf(id), x: m.x, z: m.z });
    } else if (isDeer && this.deerM[id]?.isBison) { startFlinch(m); enterBisonBolt(m as BisonMember); }
    else if (isDeer) { startFlinch(m); enterDeerFlee(m); }
    else {
      startFlinch(m);
      const n = this.routWoundedPack(id - WOLF_ID, fromDir);
      if (n > 0) this.emit({ type: 'wolfRouted', wolfId: id, x: m.x, z: m.z, n });
    }
    return m.hp;
  }

  private routWoundedPack(woundedIdx: number, fromDir?: { x: number; z: number }): number {
    const hit = this.wolfM[woundedIdx];
    if (!hit) return 0;
    let fx = hit.fleeX, fz = hit.fleeZ;
    const l = fromDir ? Math.hypot(fromDir.x, fromDir.z) : 0;
    if (fromDir && l > 1e-4) {
      fx = fromDir.x / l; fz = fromDir.z / l;
    } else {
      const dh = Math.hypot(hit.x - DEN.x, hit.z - DEN.z);
      fx = (hit.x - DEN.x) / Math.max(dh, 1e-3);
      fz = (hit.z - DEN.z) / Math.max(dh, 1e-3);
    }
    let n = 0;
    for (let i = 0; i < this.wolfM.length; i++) {
      const w = this.wolfM[i];
      if (w.mode === 'DEAD') continue;
      if (Math.hypot(w.x - hit.x, w.z - hit.z) > 75) continue;
      const fan = (i % 2 === 0 ? 1 : -1) * (i === woundedIdx ? 0 : 0.22);
      const rx = fx - fz * fan, rz = fz + fx * fan;
      const rl = Math.hypot(rx, rz) || 1;
      w.fleeX = rx / rl; w.fleeZ = rz / rl;
      w.mode = 'FLEE';
      w.modeT = 0;
      w.cd = Math.max(w.cd, i === woundedIdx ? 8 : 4.5);
      n++;
    }
    return n;
  }

  /** Bolas snare: no damage, but forces prey/predators into a short stumbling slow. */
  entangle(id: number, dur = 3, fromDir?: { x: number; z: number }): boolean {
    const m = this.byId(id);
    if (!m || m.mode === 'DEAD') return false;
    m.entangleT = Math.max(m.entangleT, dur);
    if (fromDir) {
      const l = Math.hypot(fromDir.x, fromDir.z);
      if (l > 1e-4) { m.fleeX = fromDir.x / l; m.fleeZ = fromDir.z / l; }
    }
    if (id < WOLF_ID && this.deerM[id]?.isBison) enterBisonBolt(m as BisonMember);
    else if (id < WOLF_ID) enterDeerFlee(m);
    else { m.mode = 'FLEE'; m.modeT = 0; m.cd = Math.max(m.cd, dur); }
    return true;
  }

  isDead(id: number): boolean {
    return this.byId(id)?.mode === 'DEAD';
  }

  isHare(id: number): boolean {
    return !!this.deerM[id]?.isHare;
  }

  isBison(id: number): boolean {
    return !!this.deerM[id]?.isBison;
  }

  kindOf(id: number): AnimalKind {
    if (id >= WOLF_ID) return 'wolf';
    if (this.deerM[id]?.isHare) return 'hare';
    if (this.deerM[id]?.isBison) return 'bison';
    return 'deer';
  }

  carcassPosition(id: number): THREE.Vector3 | null {
    const m = this.byId(id);
    if (!m || m.mode !== 'DEAD') return null;
    return id < WOLF_ID
      ? this.deerM[id].deer.group.position.clone()
      : this.wolfM[id - WOLF_ID].wolf.group.position.clone();
  }

  /**
   * guest-mode net apply — drives one animal's visuals straight from an
   * interpolated network wire. Never called on the host. Modes are not
   * reconstructed except DEAD, inferred from hp<=0 so carcasses fold locally.
   */
  applyWire(id: number, x: number, z: number, yaw: number, speed01: number, hp: number,
    dt: number, time: number): void {
    const m = this.byId(id);
    if (!m) return;
    const isDeer = id < WOLF_ID;
    const g = isDeer ? this.deerM[id].deer.group : this.wolfM[id - WOLF_ID].wolf.group;
    const prevSpeed = m.speed01, prevHp = m.hp;
    m.x = x; m.z = z; m.yaw = yaw; m.speed01 = speed01; m.hp = hp;
    if ((m as DeerMember).isStampede) {
      g.visible = hp > 0 && (speed01 > 0.2 || x > STAMPEDE_X0 + 30);
    }
    // Guest derives flinch/death locally: a live hp drop jerks the body; a fatal
    // one latches the last-known ground speed for the momentum tumble.
    if (hp > 0 && hp < prevHp && m.mode !== 'DEAD') startFlinch(m);
    if (hp <= 0 && m.mode !== 'DEAD') {
      m.mode = 'DEAD'; m.deadT = 0; m.deathMomentum = prevSpeed; m.speed01 = 0;
    }
    m.entangleT = Math.max(0, m.entangleT - dt);
    g.position.set(x, this.terrain.height(x, z), z);
    if (m.mode === 'DEAD') { this.fall(m as DeerMember | WolfMember, g, dt); this.updateSnare(m, time); return; }
    const fx = Math.sin(yaw) * 1.4, fz = Math.cos(yaw) * 1.4;
    const rise = this.terrain.height(x + fx, z + fz) - this.terrain.height(x - fx, z - fz);
    const tp = THREE.MathUtils.clamp(-Math.atan2(rise, 2.8) * 0.6, -0.35, 0.35);
    m.pitch += (tp - m.pitch) * Math.min(1, dt * 4);
    g.rotation.set(m.pitch, yaw, 0);
    if (isDeer && this.deerM[id].isBison) (this.deerM[id].deer as SteppeBison).update(dt, time, m.speed01, 0, 0);
    else if (isDeer) this.deerM[id].deer.update(dt, time, m.speed01, 0);
    else this.wolfM[id - WOLF_ID].wolf.update(dt, time, m.speed01, 0);
    this.flinch(m as DeerMember | WolfMember, dt); // guest-derived hit-reaction
    this.updateSnare(m, time);
  }

  /** AnimalWire tuples — mammoth herd owns kind index 0; fauna uses deer/wolf/hare/bison. */
  state(): AnimalWire[] {
    const out: AnimalWire[] = this.deerM.map((m, i) => encodeAnimal({
      id: i, kind: this.kindOf(i), x: m.x, z: m.z, yaw: m.yaw, speed01: m.speed01, hp: m.hp,
    }));
    for (let i = 0; i < this.wolfM.length; i++) {
      const m = this.wolfM[i];
      out.push(encodeAnimal({
        id: WOLF_ID + i, kind: 'wolf', x: m.x, z: m.z, yaw: m.yaw, speed01: m.speed01, hp: m.hp,
      }));
    }
    return out;
  }

  /** Per-frame hit spheres for spear/projectile tests (pattern: herd-hittest). */
  getSpheres(): FaunaSphere[] {
    const out: FaunaSphere[] = [];
    for (let i = 0; i < this.deerM.length; i++) {
      const m = this.deerM[i];
      if (m.mode === 'DEAD') continue;
      const h = this.terrain.height(m.x, m.z);
      if (m.isHare) {
        out.push({ id: i, kind: 'hare', cx: m.x, cy: h + 0.34, cz: m.z, r: 0.32, zone: 'body' });
        out.push({
          id: i, kind: 'hare', cx: m.x + Math.sin(m.yaw) * 0.32, cy: h + 0.52,
          cz: m.z + Math.cos(m.yaw) * 0.32, r: 0.18, zone: 'head',
        });
        continue;
      }
      if (m.isBison) {
        out.push({ id: i, kind: 'bison', cx: m.x, cy: h + 1.12, cz: m.z, r: 1.05, zone: 'body' });
        out.push({
          id: i, kind: 'bison', cx: m.x + Math.sin(m.yaw) * 1.15, cy: h + 1.45,
          cz: m.z + Math.cos(m.yaw) * 1.15, r: 0.55, zone: 'head',
        });
        continue;
      }
      out.push({ id: i, kind: 'deer', cx: m.x, cy: h + 1.45, cz: m.z, r: 0.85, zone: 'body' });
      out.push({
        id: i, kind: 'deer', cx: m.x + Math.sin(m.yaw) * 1.15, cy: h + 2.2,
        cz: m.z + Math.cos(m.yaw) * 1.15, r: 0.5, zone: 'head',
      });
    }
    for (let i = 0; i < this.wolfM.length; i++) {
      const m = this.wolfM[i];
      if (m.mode === 'DEAD') continue;
      const h = this.terrain.height(m.x, m.z);
      out.push({ id: WOLF_ID + i, kind: 'wolf', cx: m.x, cy: h + 0.6, cz: m.z, r: 0.6, zone: 'body' });
      out.push({
        id: WOLF_ID + i, kind: 'wolf', cx: m.x + Math.sin(m.yaw) * 0.75, cy: h + 0.75,
        cz: m.z + Math.cos(m.yaw) * 0.75, r: 0.32, zone: 'head',
      });
    }
    return out;
  }

  private byId(id: number): Critter | undefined {
    return id < WOLF_ID ? this.deerM[id] : this.wolfM[id - WOLF_ID];
  }

  /** Species death-pose body for a member (Deer/SnowHare/SteppeBison/Wolf all
   *  implement DeathPosable). */
  private bodyOf(m: DeerMember | WolfMember): DeathPosable {
    return (m as WolfMember).wolf ?? (m as DeerMember).deer;
  }

  /** Which LYING_DROP profile this member uses (origin-correct lying height). */
  private dropKind(m: DeerMember | WolfMember): CritterKind {
    if ((m as WolfMember).wolf) return 'wolf';
    if ((m as DeerMember).isHare) return 'hare';
    if ((m as DeerMember).isBison) return 'bison';
    return 'deer';
  }

  /** Advance one carcass: fold the body, drop + roll + momentum-slide the group. */
  private fall(m: DeerMember | WolfMember, group: THREE.Object3D, dt: number): void {
    const baseY = this.terrain.height(m.x, m.z);
    carcassFall(m, group, this.bodyOf(m), dt, baseY, LYING_DROP[this.dropKind(m)], m.deathMomentum);
  }

  /** Layer a live hit-reaction over the gait. Impact came from -flee (the away
   *  vector points threat→animal); we project it into the body's right axis. */
  private flinch(m: DeerMember | WolfMember, dt: number): void {
    if (m.flinchT <= 0) return;
    const localX = Math.cos(m.yaw) * -m.fleeX - Math.sin(m.yaw) * -m.fleeZ; // right-axis dot
    applyFlinch(m, this.bodyOf(m), dt, localX);
  }

  private maybeStartStampede(time: number): void {
    if (this.stampedeStarted || this.stampedeDone || time < this.stampedeAt) return;
    this.startStampede();
  }

  private startStampede(): void {
    if (this.stampedeStarted || this.stampedeDone) return;
    this.stampedeStarted = true;
    let n = 0;
    for (const m of this.deerM) {
      if (!m.isStampede || m.mode === 'DEAD') continue;
      m.mode = 'STAMPEDE';
      m.modeT = 0;
      m.speed01 = 0.35;
      m.yaw = Math.PI / 2;
      m.deer.group.visible = true;
      n++;
    }
    if (n > 0) this.emit({ type: 'stampede', x: 0, z: STAMPEDE_Z, n });
  }

  private stepStampede(m: DeerMember, dt: number, time: number): void {
    if (m.mode === 'DEAD') { this.fall(m, m.deer.group, dt); return; }
    if (!this.stampedeStarted || this.stampedeDone) {
      m.target01 = 0;
      m.speed01 = 0;
      m.deer.group.visible = false;
      return;
    }
    m.modeT += dt;
    m.dirX = 1;
    m.dirZ = 0.08 * Math.sin(time * 3.2 + m.phase * 5);
    m.target01 = 1;
    m.turn = 5;
    applySteer(m, dt);
    moveCritter(m, m.deer.group, dt, this.terrain, STAMPEDE_MS, 5);
    // Keep the crossing band coherent and readable even over uneven terrain.
    m.z += ((STAMPEDE_Z + (m.stampedeLane ?? 0)) - m.z) * Math.min(1, dt * 3);
    m.deer.group.position.z = m.z;
    m.deer.update(dt, time, 1, 1);
    this.updateSnare(m, time);
    if (m.x > STAMPEDE_X1) {
      m.deer.group.visible = false;
      if (this.deerM.every((o) => !o.isStampede || o.mode === 'DEAD' || o.x > STAMPEDE_X1)) {
        this.stampedeDone = true;
        this.stampedeStarted = false;
      }
    }
  }

  // Debug/test hook; intentionally no-op after the one crossing has finished.
  devStartStampede(): void { this.startStampede(); }

  devStampedeState(): { started: boolean; done: boolean; count: number; moving: number; minX: number; maxX: number } {
    const s = this.deerM.filter((m) => m.isStampede);
    return {
      started: this.stampedeStarted, done: this.stampedeDone, count: s.length,
      moving: s.filter((m) => m.speed01 > 0.55 && m.deer.group.visible).length,
      minX: Math.min(...s.map((m) => m.x)),
      maxX: Math.max(...s.map((m) => m.x)),
    };
  }

  devWolfState(): { id: number; mode: string; cd: number; hp: number; hasMeat: boolean; x: number; z: number }[] {
    return this.wolfM.map((m, i) => ({
      id: WOLF_ID + i, mode: m.mode, cd: m.cd, hp: m.hp, hasMeat: m.hasMeat, x: m.x, z: m.z,
    }));
  }

  devEcosystemState(): { bison: number; hares: number; deer: number; wolves: number; modes: string[] } {
    return {
      bison: this.deerM.filter((m) => m.isBison && m.mode !== 'DEAD').length,
      hares: this.deerM.filter((m) => m.isHare && m.mode !== 'DEAD').length,
      deer: this.deerM.filter((m) => !m.isHare && !m.isBison && !m.isStampede && m.mode !== 'DEAD').length,
      wolves: this.wolfM.filter((m) => m.mode !== 'DEAD').length,
      modes: this.deerM.filter((m) => m.isBison).map((m) => m.mode),
    };
  }

  private updateSnare(m: DeerMember | WolfMember | Critter, time: number): void {
    const snare = (m as Partial<DeerMember & WolfMember>).snare;
    if (!snare) return;
    snare.visible = m.mode !== 'DEAD' && m.entangleT > 0;
    if (snare.visible) snare.rotation.y = Math.sin(time * 10 + m.phase) * 0.1;
  }

  private emit(e: FaunaEvent): void {
    this.cb?.(e);
  }
}

function stepHare(c: Critter, dt: number, time: number): void {
  if (c.mode === 'DEAD') return;
  c.modeT += dt;
  c.dirX = 0; c.dirZ = 0; c.target01 = 0.08; c.turn = 5.5;
  if (c.tdist < 58 || c.mode === 'FLEE') {
    c.mode = 'FLEE';
    const zig = 0.85 * Math.sin(time * 5.2 + c.phase * 8);
    const a = Math.atan2(c.fleeX, c.fleeZ) + zig;
    c.dirX = Math.sin(a);
    c.dirZ = Math.cos(a);
    c.target01 = 1;
    c.cd = Math.max(c.cd - dt, c.tdist < 70 ? 2 : 0);
    if (c.tdist > 85 && c.cd <= 0) c.mode = 'GRAZE';
    return;
  }
  const w = c.yaw + 1.3 * Math.sin(time * 0.9 + c.phase);
  c.dirX = Math.sin(w);
  c.dirZ = Math.cos(w);
  c.target01 = 0.12 + 0.08 * Math.sin(time * 0.7 + c.phase);
}
