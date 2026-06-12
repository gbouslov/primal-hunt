import * as THREE from 'three';
import { Mammoth, type Footfall } from './mammoth';
import { FurMaterialSet } from './mammoth-fur';
import { FootfallPuffs, BreathVapor } from './mammoth-gait';
import { mulberry32, WORLD_SEED } from '../core/rng';
import { WORLD_SIZE, type Terrain } from '../world/terrain';
import { encodeAnimal, type AnimalWire } from '../net/protocol';
import {
  createMember, enterCharge, enterFlee, fearVector, stepMode, type HerdEvent, type Member,
} from './animal-state';
import { IceTrap, type IceTrapEvent, type IceZone } from './ice-trap';
import { makeSnareVfx } from './snare-vfx';
import { foldDeath, makeDeathState, type DeathBeat, type DeathState } from './mammoth-death';

/** A threat the herd flees. `fear01` (0..1) is its scariness — torch-bearer ~1.0,
 *  sprinting player ~0.6, walking ~0.3, crouched ~0.1. ABSENT = legacy behaviour
 *  (nearest-only away-vector, unweighted) so existing callers are unchanged. */
export interface Threat { x: number; z: number; id: string; fear01?: number; stealth01?: number }
export interface HerdOpts {
  count?: number; spawnCenter?: { x: number; z: number }; seed?: number;
  /** Thick-ice zones (water.ts BASINS). Absent = no frozen-lake trap. */
  iceZones?: IceZone[];
}

/** Per-foot-plant event for the orchestrator (audio stomp + camera shake). Lives
 *  on a SEPARATE callback from onEvent so the net GameEvent path is untouched. */
export interface FootfallEvent { type: 'footfall'; memberIndex: number; x: number; z: number; heavy: boolean; }

/** Staged-death audio beat (pained bellow on stagger, deep thud on impact). LOCAL
 *  channel like onFootfall/onIce — derived from deadT so host and guests fire it
 *  identically; never enters the net GameEvent stream. */
export interface DeathBeatEvent { type: 'deathbeat'; kind: DeathBeat; memberIndex: number; x: number; y: number; z: number; }

const FOOTFALL_RANGE = 60; // only emit/puff when a mammoth is within this of the camera

const HALF = WORLD_SIZE / 2;
const BOUND = HALF - 70; // start steering back toward center past this
const SPEED_MS = 4.5; // meters/sec at speed01 = 1 (minimizes foot slide)
const clamp = THREE.MathUtils.clamp;

/**
 * Host-authoritative mammoth herd: GRAZE / ALERT / FLEE (contagious,
 * matriarch-led) / CHARGE (provoked only) / WOUNDED / DEAD. Member 0 is the
 * matriarch. Deterministic spawn via mulberry32; update is RNG-free.
 */
export class MammothHerd {
  private members: Member[] = [];
  private terrain: Terrain;
  private cb?: (e: HerdEvent) => void;
  private footCb?: (e: FootfallEvent) => void;
  private deathCb?: (e: DeathBeatEvent) => void;
  private iceCb?: (e: IceTrapEvent) => void;
  private deaths: (DeathState | null)[] = []; // per-member collapse state (lazy on death)
  private deathMoving: boolean[] = []; // had forward speed at the moment of death
  private trap: IceTrap | null = null;
  private iceZones: IceZone[] = []; // kept for guest-side mired derivation (no trap on guests)
  private readonly _fv = { x: 0, z: 0 };
  private fur: FurMaterialSet;
  private puffs: FootfallPuffs;
  private vapor: BreathVapor;
  private snares: THREE.Group[] = [];
  private camPos = new THREE.Vector3(0, 1.7, 8); // updated each frame via setCamera
  private breathTimers: number[] = [];
  private readonly _v = new THREE.Vector3();

  constructor(scene: THREE.Object3D, terrain: Terrain, opts: HerdOpts = {}) {
    this.terrain = terrain;
    const { count = 7, spawnCenter = { x: 220, z: -180 }, seed = WORLD_SEED + 4242 } = opts;
    const rng = mulberry32(seed);
    const fur = new FurMaterialSet(10); // one shared shader program for the whole herd
    this.fur = fur;
    this.puffs = new FootfallPuffs(scene);
    this.vapor = new BreathVapor(scene);
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const r = i === 0 ? 0 : 8 + rng() * 22;
      const x = clamp(spawnCenter.x + Math.cos(a) * r, -BOUND, BOUND);
      const z = clamp(spawnCenter.z + Math.sin(a) * r, -BOUND, BOUND);
      const yaw = rng() * Math.PI * 2;
      const mammoth = new Mammoth(fur);
      mammoth.setMemberIndex(i);
      const g = mammoth.group;
      g.rotation.order = 'YXZ'; // yaw, then slope pitch, then death roll
      g.position.set(x, terrain.height(x, z), z);
      g.rotation.y = yaw;
      if (i > 0) g.scale.setScalar(0.9 + rng() * 0.12); // matriarch stays full-size
      scene.add(g);
      const snare = makeSnareVfx('mammoth');
      g.add(snare);
      this.snares.push(snare);
      const idx = i;
      mammoth.onFootfall((f) => this.onFootfall(idx, f));
      this.members.push(createMember(mammoth, x, z, yaw, rng() * Math.PI * 2));
      this.breathTimers.push(2 + rng() * 4);
      this.deaths.push(null);
      this.deathMoving.push(false);
    }
    if (opts.iceZones && opts.iceZones.length) {
      this.iceZones = opts.iceZones;
      this.trap = new IceTrap(scene, opts.iceZones, count);
      this.trap.onEvent((e) => this.iceCb?.(e));
    }
  }

  onEvent(cb: (e: HerdEvent) => void): void {
    this.cb = cb;
  }

  /** Frozen-lake events (creak/crack/breakthrough/unmired) — LOCAL channel, like
   *  onFootfall. NEVER touches the net GameEvent stream. Host raises these as it
   *  simulates; guests re-derive mired visuals from sync (see applyWire). */
  onIce(cb: (e: IceTrapEvent) => void): void { this.iceCb = cb; }

  /** Staged-death audio beats (bellow / impact thud) — LOCAL channel, derived from
   *  deadT so host and guests fire identically. NEVER touches the net GameEvent
   *  stream (the wire stays the frozen 7-tuple). */
  onDeathBeat(cb: (e: DeathBeatEvent) => void): void { this.deathCb = cb; }

  /** True if member `i` broke through the ice (mired) before dying → +50% butcher
   *  meat (GAME-DESIGN §2). Latches through death; false once the carcass clears. */
  wasMiredKill(i: number): boolean { return this.trap?.wasMiredKill(i) ?? false; }

  /** Host-side: is this member currently mired (stuck thrashing in broken ice)? */
  isMired(i: number): boolean { return this.members[i]?.mired ?? false; }

  /** Per-footfall callback for the orchestrator (audio stomp + camera shake).
   *  SEPARATE from onEvent — never touches the net GameEvent stream. */
  onFootfall(cb: (e: FootfallEvent) => void): void;
  onFootfall(memberIndex: number, f: Footfall): void;
  onFootfall(a: ((e: FootfallEvent) => void) | number, f?: Footfall): void {
    if (typeof a === 'function') { this.footCb = a; return; }
    // a foot planted on member `a`. Local puff + (if near camera) net event.
    const m = this.members[a];
    if (!m || m.mode === 'DEAD' || !f) return;
    const near = (m.x - this.camPos.x) ** 2 + (m.z - this.camPos.z) ** 2 < FOOTFALL_RANGE * FOOTFALL_RANGE;
    if (!near) return; // only the cheap stuff matters this far out; skip puffs/events
    const heavy = a === 0 || m.mode === 'CHARGE' || m.mode === 'WOUNDED';
    this.puffs.burst(f.x, f.y, f.z, heavy);
    this.footCb?.({ type: 'footfall', memberIndex: a, x: m.x, z: m.z, heavy });
  }

  /** Camera world position — drives footfall culling + distance-silhouette fur. */
  setCamera(p: THREE.Vector3): void {
    this.camPos.copy(p);
    this.fur.setCamera(p);
  }

  update(dt: number, time: number, threats: Threat[] = []): void {
    dt = Math.min(dt, 0.1);
    const ms = this.members;
    let cx = 0, cz = 0, alive = 0;
    for (const m of ms) {
      if (m.mode === 'DEAD') continue;
      cx += m.x; cz += m.z; alive++;
    }
    if (alive > 0) { cx /= alive; cz /= alive; }

    for (let i = 0; i < ms.length; i++) {
      const m = ms[i];
      if (m.mode === 'DEAD') { this.applyDead(m, i, dt); continue; }
      m.entangleT = Math.max(0, m.entangleT - dt);
      let td = Infinity, tx = 0, tz = 0, ts = 0;
      for (const t of threats) {
        const d = Math.hypot(t.x - m.x, t.z - m.z);
        if (d < td) { td = d; tx = t.x; tz = t.z; ts = t.stealth01 ?? 0; }
      }
      m.threatDist = td;
      if (td < Infinity) {
        m.tx = tx; m.tz = tz;
        // STEERABLE FEAR: if any threat carries fear01, run along the fear-weighted
        // sum of away-vectors (a drive lane). Else keep the legacy nearest-only
        // away-vector — byte-identical to pre-fear behaviour.
        if (fearVector(m.x, m.z, threats, this._fv)) {
          m.fleeX = this._fv.x; m.fleeZ = this._fv.z;
        } else {
          const inv = 1 / Math.max(td, 1e-3);
          m.fleeX = (m.x - tx) * inv;
          m.fleeZ = (m.z - tz) * inv;
        }
      }
      stepMode(m, dt, td, () => this.emit('alert', i), ts);
    }

    // Herd-wide flee contagion: one runner panics every grazer/watcher.
    if (ms.some((m) => m.mode === 'FLEE' || m.mode === 'WOUNDED')) {
      for (const m of ms) if (m.mode === 'GRAZE' || m.mode === 'ALERT') enterFlee(m);
    }

    // FROZEN LAKE: step the trap per mammoth (mass gate via heavy=true). A mired
    // member is pinned in steerAndMove (speed→0, sunk + thrash pose).
    this.trap?.update(dt);
    if (this.trap) {
      for (let i = 0; i < ms.length; i++) {
        const m = ms[i];
        const dead = m.mode === 'DEAD';
        m.mired = this.trap.step(i, m.x, m.z, dt, true, dead);
      }
    }

    for (let i = 0; i < ms.length; i++) {
      if (ms[i].mode !== 'DEAD') this.steerAndMove(ms[i], i, dt, time, cx, cz);
      else if (ms[i].mired) this.sinkDead(ms[i], i); // mired-killed carcass stays sunk
      this.updateSnare(ms[i], i, time);
      this.breathe(ms[i], i, dt);
    }
    this.puffs.update(dt);
    this.vapor.update(dt);
  }

  /** Direction the attack travelled (attacker -> mammoth); it flees along it. */
  takeDamage(memberIndex: number, amount: number, fromDir?: { x: number; z: number }): number {
    const m = this.members[memberIndex];
    if (!m || m.mode === 'DEAD') return m ? m.hp : 0;
    // MIRED = stuck thrashing in broken ice → 2.5× damage (GAME-DESIGN §2 "vulnerable").
    if (m.mired) amount *= 2.5;
    m.hp = Math.max(0, m.hp - amount);
    if (fromDir) {
      const l = Math.hypot(fromDir.x, fromDir.z);
      if (l > 1e-4) { m.fleeX = fromDir.x / l; m.fleeZ = fromDir.z / l; }
    }
    if (m.hp <= 0) {
      this.deathMoving[memberIndex] = m.speed01 > 0.25; // capture before zeroing
      m.mode = 'DEAD';
      m.deadT = 0;
      m.speed01 = 0;
      this.emit('kill', memberIndex);
    } else if (m.hp < 30) enterFlee(m); // routes to WOUNDED
    else if (m.threatDist < 20) enterCharge(m); // provoked at close range
    else enterFlee(m);
    return m.hp;
  }

  /** Bolas snare: no damage, but forces a fleeing stumble window for drive → spear combos. */
  entangle(memberIndex: number, dur = 3, fromDir?: { x: number; z: number }): boolean {
    const m = this.members[memberIndex];
    if (!m || m.mode === 'DEAD') return false;
    m.entangleT = Math.max(m.entangleT, dur);
    if (fromDir) {
      const l = Math.hypot(fromDir.x, fromDir.z);
      if (l > 1e-4) { m.fleeX = fromDir.x / l; m.fleeZ = fromDir.z / l; }
    }
    if (!m.mired) enterFlee(m);
    return true;
  }

  isDead(i: number): boolean {
    return this.members[i]?.mode === 'DEAD';
  }

  /** Dev/verification only: mean flee unit-vector across fleeing members — the
   *  steered drive direction. Lets e2e assert fear-steering without private access. */
  devFleeVector(): { x: number; z: number; n: number } {
    let x = 0, z = 0, n = 0;
    for (const m of this.members) {
      if (m.mode === 'FLEE' || m.mode === 'WOUNDED') { x += m.fleeX; z += m.fleeZ; n++; }
    }
    return { x, z, n };
  }

  /** Dev/verification only: hard-place a member (used to stage frozen-lake drives
   *  in e2e). Snaps sim x/z + render position; no effect on FSM mode. */
  devPlace(i: number, x: number, z: number, yaw?: number): void {
    const m = this.members[i];
    if (!m) return;
    m.x = x; m.z = z;
    this.trap?.devResetMember(i);
    m.mired = false;
    if (yaw !== undefined) m.yaw = yaw;
    m.mammoth.group.position.set(x, this.terrain.height(x, z), z);
  }

  /** Nearest CHARGE-mode member position, or null (drives the audio charge loop). */
  charger(px: number, pz: number): { x: number; z: number } | null {
    let best: Member | null = null, bd = Infinity;
    for (const m of this.members) {
      if (m.mode !== 'CHARGE') continue;
      const d = (m.x - px) * (m.x - px) + (m.z - pz) * (m.z - pz);
      if (d < bd) { bd = d; best = m; }
    }
    return best ? { x: best.x, z: best.z } : null;
  }

  carcassPosition(i: number): THREE.Vector3 | null {
    const m = this.members[i];
    return m && m.mode === 'DEAD' ? m.mammoth.group.position.clone() : null;
  }

  /** AnimalWire tuples [id, kind=0 (mammoth), x, z, yaw, speed01, hp]. */
  state(): AnimalWire[] {
    return this.members.map((m, i) => encodeAnimal({
      id: i, kind: 'mammoth', x: m.x, z: m.z, yaw: m.yaw, speed01: m.speed01, hp: m.hp,
    }));
  }

  /**
   * guest-mode net apply — drives one member's visuals straight from an
   * interpolated network wire. Never called on the host. Modes are not
   * reconstructed (everything stays GRAZE) except DEAD, inferred from hp<=0
   * so carcasses fold locally and survive host migration.
   */
  applyWire(i: number, x: number, z: number, yaw: number, speed01: number, hp: number,
    dt: number, time: number): void {
    const m = this.members[i];
    if (!m) return;
    m.x = x; m.z = z; m.yaw = yaw; m.speed01 = speed01; m.hp = hp;
    if (hp <= 0 && m.mode !== 'DEAD') {
      this.deathMoving[i] = speed01 > 0.25; // capture before zeroing (guest mirror)
      m.mode = 'DEAD'; m.deadT = 0; m.speed01 = 0;
    }
    m.entangleT = Math.max(0, m.entangleT - dt);
    const g = m.mammoth.group;
    g.position.set(x, this.terrain.height(x, z), z);
    // Guest-side MIRED derivation: a stopped mammoth sitting on a thick-ice zone is
    // (almost certainly) mired on the host. Re-derive the sunk+thrash visual with
    // zero new wire traffic — the wire stays the frozen 7-tuple.
    m.mired = m.mode !== 'DEAD' && speed01 < 0.05 && this.onThickIce(x, z);
    if (m.mode === 'DEAD') { this.applyDead(m, i, dt); this.updateSnare(m, i, time); return; }
    if (m.mired) { this.thrashMired(m, dt, time); this.updateSnare(m, i, time); this.breathe(m, i, dt); return; }
    const fx = Math.sin(yaw) * 2.5, fz = Math.cos(yaw) * 2.5;
    const rise = this.terrain.height(x + fx, z + fz) - this.terrain.height(x - fx, z - fz);
    const tp = clamp(-Math.atan2(rise, 5) * 0.6, -0.3, 0.3);
    m.pitch += (tp - m.pitch) * Math.min(1, dt * 3);
    g.rotation.set(m.pitch, yaw, 0);
    this.applyPose(m);
    m.mammoth.update(dt, time, m.speed01);
    this.updateSnare(m, i, time);
    this.breathe(m, i, dt);
    if (i === 0) { this.puffs.update(dt); this.vapor.update(dt); } // guest VFX tick (once/frame)
  }

  private updateSnare(m: Member, i: number, time: number): void {
    const s = this.snares[i];
    if (!s) return;
    s.visible = m.mode !== 'DEAD' && m.entangleT > 0;
    if (s.visible) s.rotation.y = Math.sin(time * 9 + m.wanderPhase) * 0.08;
  }

  private emit(type: HerdEvent['type'], i: number): void {
    const m = this.members[i];
    this.cb?.({ type, memberIndex: i, x: m.x, z: m.z });
  }

  /** Guest-side: is (x,z) inside a thick-ice zone? (inner 78% of a basin, matching
   *  ice-trap THICK01.) Used only to re-derive mired visuals without a wire flag. */
  private onThickIce(x: number, z: number): boolean {
    for (const b of this.iceZones) {
      if (Math.abs(x - b.cx) < b.sx * 0.39 && Math.abs(z - b.cz) < b.sz * 0.39) return true;
    }
    return false;
  }

  /** Map FSM mode → mammoth visual pose (limp / charge / alert head-turn). */
  private applyPose(m: Member): void {
    const limp = m.mode === 'WOUNDED' ? 1 : 0;
    const aggro = m.mode === 'CHARGE' ? 1 : 0;
    let look = 0, up = 0;
    if (m.mode === 'ALERT') {
      up = 1;
      if (m.threatDist < Infinity) {
        const want = Math.atan2(m.tx - m.x, m.tz - m.z); // bearing to threat
        look = clamp(Math.atan2(Math.sin(want - m.yaw), Math.cos(want - m.yaw)) / 1.2, -1, 1);
      }
    }
    m.mammoth.setPose(limp, aggro, look, up);
  }

  /** Jet a breath puff from a member's trunk tip when its timer elapses. */
  private breathe(m: Member, i: number, dt: number): void {
    if (m.mode === 'DEAD') return;
    const winded = m.mode === 'CHARGE' || m.mode === 'FLEE' || m.mode === 'WOUNDED';
    this.breathTimers[i] -= dt * (winded ? 2.5 : 1);
    if (this.breathTimers[i] > 0) return;
    this.breathTimers[i] = winded ? 0.6 + Math.random() * 0.6 : 2.5 + Math.random() * 3;
    // only spend the sprite if near enough to read it
    if ((m.x - this.camPos.x) ** 2 + (m.z - this.camPos.z) ** 2 > 90 * 90) return;
    m.mammoth.trunkTip(this._v);
    this.vapor.jet(this._v.x, this._v.y, this._v.z, Math.sin(m.yaw), Math.cos(m.yaw), winded ? 1.3 : 1);
  }

  private steerAndMove(m: Member, i: number, dt: number, time: number, cx: number, cz: number): void {
    if (m.mired) { this.thrashMired(m, dt, time); return; } // pinned in broken ice
    let dx = 0, dz = 0, target = 0, turn = 1.2;
    m.trampleCd = Math.max(0, m.trampleCd - dt);

    if (m.mode === 'GRAZE') {
      const w = m.yaw + 0.8 * Math.sin(time * 0.11 + m.wanderPhase); // lazy wander
      dx = Math.sin(w); dz = Math.cos(w);
      const cd = Math.hypot(cx - m.x, cz - m.z);
      if (cd > 60) { dx += ((cx - m.x) / cd) * 1.4; dz += ((cz - m.z) / cd) * 1.4; } // cohesion
      target = Math.max(0, 0.09 + 0.06 * Math.sin(time * 0.07 + m.wanderPhase * 1.7));
    } else if (m.mode === 'ALERT') {
      if (m.threatDist < Infinity) { dx = m.tx - m.x; dz = m.tz - m.z; } // face the threat
      target = 0;
    } else if (m.mode === 'CHARGE') {
      if (m.threatDist < Infinity) { dx = m.tx - m.x; dz = m.tz - m.z; }
      else { dx = -m.fleeX; dz = -m.fleeZ; } // threat vanished: keep momentum
      target = 1;
      turn = 0.6; // heavy — wide turning arc
      if (m.threatDist < 2.5 && m.trampleCd <= 0) {
        this.emit('trample', i);
        m.trampleCd = 1.2;
      }
    } else { // FLEE | WOUNDED
      dx = m.fleeX; dz = m.fleeZ;
      const mat = this.members[0];
      if (m !== mat && (mat.mode === 'FLEE' || mat.mode === 'WOUNDED')) {
        dx = dx * 0.5 + mat.fleeX * 0.6; // follow the matriarch's escape line
        dz = dz * 0.5 + mat.fleeZ * 0.6;
      }
      target = m.mode === 'WOUNDED' ? 0.6 : 1;
      if (m.mode === 'WOUNDED' && m.threatDist > 60) target = 0.1; // limp, don't sprint
    }

    for (const o of this.members) { // separation, all modes
      if (o === m || o.mode === 'DEAD') continue;
      const sx = m.x - o.x, sz = m.z - o.z;
      const d = Math.hypot(sx, sz);
      if (d < 8 && d > 1e-3) { const w = ((8 - d) / 8) * 2.2 / d; dx += sx * w; dz += sz * w; }
    }
    if (m.mode !== 'ALERT') { // slope + world-bound avoidance while moving
      const look = 6 + 10 * m.speed01;
      if (this.terrain.slope(m.x + Math.sin(m.yaw) * look, m.z + Math.cos(m.yaw) * look) > 0.6) {
        const lY = m.yaw - 0.9, rY = m.yaw + 0.9;
        const ls = this.terrain.slope(m.x + Math.sin(lY) * look, m.z + Math.cos(lY) * look);
        const rs = this.terrain.slope(m.x + Math.sin(rY) * look, m.z + Math.cos(rY) * look);
        const aY = ls < rs ? lY : rY;
        dx += Math.sin(aY) * 2.5; dz += Math.cos(aY) * 2.5;
      }
      if (Math.abs(m.x) > BOUND) dx -= Math.sign(m.x) * 2;
      if (Math.abs(m.z) > BOUND) dz -= Math.sign(m.z) * 2;
    }

    const len = Math.hypot(dx, dz);
    if (len > 1e-4) {
      const want = Math.atan2(dx, dz); // 0 = +Z, matches mammoth forward
      const diff = Math.atan2(Math.sin(want - m.yaw), Math.cos(want - m.yaw));
      m.yaw += clamp(diff, -turn * dt, turn * dt);
    }
    if (m.entangleT > 0) target = Math.min(target, 0.24);
    m.speed01 += (target - m.speed01) * Math.min(1, dt * 2.2);
    const v = m.speed01 * SPEED_MS * dt;
    m.x = clamp(m.x + Math.sin(m.yaw) * v, -HALF + 10, HALF - 10);
    m.z = clamp(m.z + Math.cos(m.yaw) * v, -HALF + 10, HALF - 10);

    const g = m.mammoth.group;
    g.position.set(m.x, this.terrain.height(m.x, m.z), m.z);
    const fx = Math.sin(m.yaw) * 2.5, fz = Math.cos(m.yaw) * 2.5;
    const rise = this.terrain.height(m.x + fx, m.z + fz) - this.terrain.height(m.x - fx, m.z - fz);
    const tp = clamp(-Math.atan2(rise, 5) * 0.6, -0.3, 0.3); // gentle slope pitch
    m.pitch += (tp - m.pitch) * Math.min(1, dt * 3);
    g.rotation.set(m.pitch, m.yaw, 0);
    this.applyPose(m);
    m.mammoth.update(dt, time, m.speed01);
  }

  /** MIRED: chest-deep in broken ice, stationary + thrashing. Speed zeroed so it
   *  rides the wire as a stopped mammoth (guests re-derive the pose). Body sinks
   *  ~1.7m and wobbles; head-low/tusks-up thrash via the charge+alert pose hooks. */
  private thrashMired(m: Member, dt: number, time: number): void {
    m.speed01 = 0;
    const g = m.mammoth.group;
    const sink = this.trap?.sinkOffset(/* idx via member */ this.members.indexOf(m)) ?? -1.7;
    const wob = Math.sin(time * 9 + m.wanderPhase) * 0.10; // frantic body wobble
    g.position.set(m.x, this.terrain.height(m.x, m.z) + sink, m.z);
    g.rotation.set(m.pitch + wob, m.yaw, Math.sin(time * 7) * 0.06);
    m.mammoth.setPose(0.4, 1, Math.sin(time * 6) * 0.8, 1); // head-up thrash, tusks forward
    m.mammoth.update(dt, time, 0.25); // mild leg churn while stuck
  }

  /** Mired-killed carcass: keep it sunk in the hole as it folds. */
  private sinkDead(m: Member, i: number): void {
    const g = m.mammoth.group;
    const sink = this.trap?.sinkOffset(i) ?? -1.7;
    g.position.set(m.x, this.terrain.height(m.x, m.z) + sink, m.z);
  }

  /** Staged AAA collapse — STAGGER → BUCKLE → TOPPLE → IMPACT → SETTLE, fully
   *  deterministic from deadT (host + guests fold identically). Mired carcasses keep
   *  their sunk-in-hole y (sinkDead overrides after) but still buckle/limp/flop. */
  private applyDead(m: Member, i: number, dt: number): void {
    m.deadT += dt;
    m.speed01 = 0;
    let st = this.deaths[i];
    if (!st) {
      // topple side from member identity → deterministic on host AND guests.
      st = this.deaths[i] = makeDeathState(((i * 2 + 1) % 3) - 1);
    }
    const groundY = this.terrain.height(m.x, m.z);
    foldDeath(
      m.mammoth, st, m.deadT, m.yaw, m.pitch, groundY, this.deathMoving[i],
      (kind, x, y, z) => this.onDeathBeatRaise(i, kind, x, y, z), m.mired,
    );
  }

  /** Fire a staged-death beat: local audio callback + pooled IMPACT dust + ONE heavy
   *  footfall event (reuses the orchestrator's existing camera-shake wiring). */
  private onDeathBeatRaise(i: number, kind: DeathBeat, x: number, y: number, z: number): void {
    const near = (x - this.camPos.x) ** 2 + (z - this.camPos.z) ** 2 < FOOTFALL_RANGE * FOOTFALL_RANGE;
    this.deathCb?.({ type: 'deathbeat', kind, memberIndex: i, x, y, z });
    if (kind === 'impact' && near) {
      // heavy dust burst along the body line (2–3 bursts) + camera-shake via footfall.
      const fwd = Math.sin(this.members[i].yaw), fz = Math.cos(this.members[i].yaw);
      for (let b = -1; b <= 1; b++) this.puffs.burst(x + fwd * b * 1.6, y + 0.1, z + fz * b * 1.6, true);
      this.footCb?.({ type: 'footfall', memberIndex: i, x, z, heavy: true });
    }
  }
}
