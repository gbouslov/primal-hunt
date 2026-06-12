// Animal state sync (P3, host-authoritative). HostSync streams herd (+future
// fauna) AnimalWire snapshots at 10Hz over the existing snapshot channel;
// GuestSync buffers + interpolates them into the local herd via
// herd.applyWire. Guests report spear hits over the 'hit' channel; the host
// applies damage and the result flows back via snapshot hp + kill events.
// players[] stays empty for now — the interim 10Hz pstate mesh owns players.

import { lerpYaw, type NetRoom } from './room';
import type { MammothHerd } from '../entities/herd';
import type { AnimalWire, GameEvent } from './protocol';

const SNAP_INTERVAL = 0.1; // 10Hz animal snapshots
const INTERP_DELAY = 0.12; // render this far behind the newest snapshot
const KEEP_SECONDS = 2;

export const damageFor = (zone: 'head' | 'body'): number => (zone === 'head' ? 20 : 10);

/** Decoded interpolation sample of one AnimalWire. */
export type SampledWire = {
  id: number; kindIdx: number;
  x: number; z: number; yaw: number; speed01: number; hp: number;
};

/**
 * Generic per-animal interpolation buffer (RemotePlayerBuffer pattern for
 * AnimalWire tuples). push() with the snapshot's host time; sample() with your
 * estimate of current host time. Lerps x/z/speed01, shortest-arc yaw; hp and
 * kind snap to the newer wire (no fractional health).
 */
export class WireBuffer {
  private readonly buf: { t: number; w: AnimalWire }[] = [];

  push(w: AnimalWire, t: number): void {
    const last = this.buf[this.buf.length - 1];
    if (last && t <= last.t) return; // drop stale / duplicate
    this.buf.push({ t, w });
    while (this.buf.length > 2 && this.buf[0].t < t - KEEP_SECONDS) this.buf.shift();
  }

  sample(renderT: number): SampledWire | null {
    const n = this.buf.length;
    if (n === 0) return null;
    const t = renderT - INTERP_DELAY;
    if (t <= this.buf[0].t) return toSample(this.buf[0].w);
    if (t >= this.buf[n - 1].t) return toSample(this.buf[n - 1].w);
    let i = n - 2;
    while (i > 0 && this.buf[i].t > t) i--;
    const a = this.buf[i].w, b = this.buf[i + 1].w;
    const k = (t - this.buf[i].t) / (this.buf[i + 1].t - this.buf[i].t || 1e-6);
    return {
      id: b[0], kindIdx: b[1], hp: b[6],
      x: a[2] + (b[2] - a[2]) * k,
      z: a[3] + (b[3] - a[3]) * k,
      yaw: lerpYaw(a[4], b[4], k),
      speed01: a[5] + (b[5] - a[5]) * k,
    };
  }
}

const toSample = (w: AnimalWire): SampledWire => ({
  id: w[0], kindIdx: w[1], x: w[2], z: w[3], yaw: w[4], speed01: w[5], hp: w[6],
});

/**
 * Host side: collects AnimalWire streams (herd now, fauna later via
 * addSource — ids across streams must not collide; offset fauna ids by 1000),
 * drains herd events, validates guest hit claims, broadcasts snapshots.
 */
export class HostSync {
  /** Mirrored locally too, so the host HUD sees the same events guests do. */
  onEvent: ((e: GameEvent) => void) | null = null;

  private readonly sources: Array<() => AnimalWire[]>;
  private pending: GameEvent[] = [];
  private readonly lastAttacker = new Map<number, string>();
  private simT = 0;
  private accum = 0;

  constructor(private readonly net: NetRoom, private readonly herd: MammothHerd) {
    this.sources = [() => herd.state()];
    herd.onEvent((e) => {
      const ge: GameEvent = e.type === 'kill'
        ? { type: 'kill', animalId: e.memberIndex, byPlayer: this.lastAttacker.get(e.memberIndex) ?? '' }
        : { type: e.type, memberIndex: e.memberIndex, x: e.x, z: e.z };
      this.pending.push(ge);
      this.onEvent?.(ge);
    });
    net.onHit((hit, from) => {
      if (hit.kind !== 'mammoth') return; // fauna routing comes with fauna
      if (this.herd.isDead(hit.animalId)) return; // loose validation: alive only (party play)
      this.lastAttacker.set(hit.animalId, from);
      const dmg = Math.min(Math.max(hit.dmg ?? damageFor(hit.zone), 0), 30); // cap vs cheaters
      this.herd.takeDamage(hit.animalId, dmg, { x: hit.dirX, z: hit.dirZ });
    });
  }

  /** Extra AnimalWire stream (e.g. fauna.state()), concatenated into snapshots. */
  addSource(fn: () => AnimalWire[]): void { this.sources.push(fn); }

  /** Call before herd.takeDamage on the host's own hits so kills attribute correctly. */
  noteLocalHit(animalId: number): void { this.lastAttacker.set(animalId, this.net.selfId); }

  update(dt: number): void {
    this.simT += dt;
    this.accum += dt;
    if (this.accum < SNAP_INTERVAL) return;
    this.accum %= SNAP_INTERVAL;
    const animals: AnimalWire[] = [];
    for (const s of this.sources) animals.push(...s());
    this.net.sendSnapshot({ t: this.simT, players: [], animals, events: this.pending });
    this.pending = [];
  }
}

/**
 * Guest side: receives snapshots, interpolates each animal 120ms in the past,
 * drives the local herd visuals via herd.applyWire, surfaces events for HUD
 * toasts, and reports local spear hits to the host.
 */
export class GuestSync {
  onEvent: ((e: GameEvent) => void) | null = null;

  private readonly buffers = new Map<number, WireBuffer>();
  private readonly latest = new Map<number, AnimalWire>();
  private lastSnapT = 0;
  private sinceSnap = 0;
  private haveSnap = false;
  private sender = '';

  constructor(private readonly net: NetRoom, private readonly herd: MammothHerd) {
    net.onSnapshot((snap, from) => {
      if (from !== this.sender) { // host migrated: new sim clock starts near 0
        this.sender = from;
        this.buffers.clear();
        this.lastSnapT = 0;
        this.haveSnap = false;
      }
      if (this.haveSnap && snap.t <= this.lastSnapT) return; // out of order
      this.lastSnapT = snap.t;
      this.sinceSnap = 0;
      this.haveSnap = true;
      for (const w of snap.animals) {
        let b = this.buffers.get(w[0]);
        if (!b) this.buffers.set(w[0], (b = new WireBuffer()));
        b.push(w, snap.t);
        this.latest.set(w[0], w);
      }
      for (const e of snap.events) this.onEvent?.(e);
    });
  }

  /** Local spear hit → host. Authoritative damage returns via snapshot hp. */
  reportHit(animalId: number, zone: 'head' | 'body', dir: { x: number; z: number }, dmg?: number): void {
    this.net.sendHit({ animalId, zone, kind: 'mammoth', dirX: dir.x, dirZ: dir.z, dmg });
  }

  update(dt: number, time: number): void {
    if (!this.haveSnap) return;
    this.sinceSnap += dt;
    const renderT = this.lastSnapT + this.sinceSnap;
    for (const buf of this.buffers.values()) {
      const s = buf.sample(renderT);
      if (s && s.kindIdx === 0) { // mammoth — fauna gets its own applier later
        this.herd.applyWire(s.id, s.x, s.z, s.yaw, s.speed01, s.hp, dt, time);
      }
    }
  }

  /** Stamp the newest known wire state into the herd (host-migration handoff). */
  applyFinal(): void {
    for (const w of this.latest.values()) {
      if (w[1] === 0) this.herd.applyWire(w[0], w[2], w[3], w[4], w[5], w[6], 0, 0);
    }
  }
}

export type SyncPair = { host: HostSync | null; guest: GuestSync | null };

/** Exactly one side is non-null, based on net.isHost at call time. */
export const createSync = (net: NetRoom, herd: MammothHerd): SyncPair =>
  net.isHost
    ? { host: new HostSync(net, herd), guest: null }
    : { host: null, guest: new GuestSync(net, herd) };

/**
 * Mid-game host migration: the elected guest stamps the last snapshot state
 * into its herd, then starts simulating + broadcasting. Limitation (by
 * design): behavior modes reset to GRAZE — only DEAD survives, via hp<=0.
 * Positions/yaw/hp carry over, so the handoff is a brief calm, not a reset.
 */
export const promoteToHost = (net: NetRoom, herd: MammothHerd, guest: GuestSync): HostSync => {
  guest.applyFinal();
  return new HostSync(net, herd); // re-binds herd.onEvent + net.onHit to the new host
};
