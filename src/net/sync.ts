// Animal state sync (P3, host-authoritative). HostSync streams herd + fauna
// AnimalWire snapshots at 10Hz; GuestSync interpolates them into the local
// herd/fauna via applyWire. Guests claim hits on the 'hit' channel; the host
// applies damage and the result returns via snapshot hp + kill events.
// Net-gaps pass (2026-06-11): attachSession() shares hunger/scores/butcher
// counts ('act' channel requests); PvP HitMsgs route to onPvpHit; snapshot
// players[] can carry bot wires via setPlayersSource.

import type { NetRoom } from './room';
import { WireBuffer } from './wire-buffer';
import type { MammothHerd } from '../entities/herd';
import type { Fauna } from '../entities/fauna';
import {
  ANIMAL_KINDS,
  type ActMsg, type AnimalKind, type AnimalWire, type GameEvent, type HitMsg, type PlayerWire,
} from './protocol';
import { CARCASS_YIELD, FEED_HUNGER, type HuntSession } from '../game/session';

export { WireBuffer, type SampledWire } from './wire-buffer';

const SNAP_INTERVAL = 0.1; // 10Hz animal snapshots
const MAX_HIT_DMG = 40; // host cap on guest-claimed animal damage (bison head dart = 36)
const HUNGER_SYNC_S = 1; // authoritative hunger broadcast period

/** Fauna ids ride snapshots offset by +1000 so they never collide with herd indices. */
export const FAUNA_ID_OFFSET = 1000;
export const damageFor = (zone: 'head' | 'body'): number => (zone === 'head' ? 20 : 10);

/**
 * Host side: collects AnimalWire streams (herd + fauna, fauna ids offset by
 * FAUNA_ID_OFFSET), drains herd/fauna events, validates guest hit claims,
 * broadcasts snapshots. attachSession() adds shared hunt-state authority.
 */
export class HostSync {
  /** Mirrored locally too, so the host HUD sees the same events guests do. */
  onEvent: ((e: GameEvent) => void) | null = null;
  /** Guest rock/noise drive request; main.ts owns the actual temporary threat. */
  onNoise: ((x: number, z: number, from: string) => void) | null = null;
  /** PvP hit claims (HitMsg.targetPlayerId set). The evolution wiring owns
   *  validation (alive / range / invuln / pvpDamage clamp) — HostSync only
   *  routes, because it has no player positions or EvolutionMode reference. */
  onPvpHit: ((hit: HitMsg, from: string) => void) | null = null;

  private readonly sources: Array<() => AnimalWire[]>;
  private pending: GameEvent[] = [];
  /** Keys: mammoth = member index; fauna = FAUNA_ID_OFFSET + global id. */
  private readonly lastAttacker = new Map<number, string>();
  private playersSource: (() => PlayerWire[]) | null = null;
  private session: HuntSession | null = null;
  private hungerAccum = 0;
  private simT = 0;
  private accum = 0;

  constructor(
    private readonly net: NetRoom,
    private readonly herd: MammothHerd,
    private readonly fauna: Fauna | null = null,
  ) {
    this.sources = [() => herd.state()];
    herd.onEvent((e) => {
      const ge: GameEvent = e.type === 'kill'
        ? { type: 'kill', animalId: e.memberIndex, byPlayer: this.lastAttacker.get(e.memberIndex) ?? '' }
        : { type: e.type, memberIndex: e.memberIndex, x: e.x, z: e.z };
      this.push(ge);
    });
    if (fauna) {
      this.sources.push(() => fauna.state().map(offsetWire));
      fauna.onEvent((e) => this.push(
        e.type === 'bite'
          ? { type: 'bite', targetId: e.targetId, dmg: e.dmg, x: e.x, z: e.z }
          : e.type === 'meatSteal'
            ? { type: 'meatSteal', carcass: e.carcass, x: e.x, z: e.z }
            : e.type === 'wolfRouted'
              ? { type: 'wolfRouted', x: e.x, z: e.z, n: e.n }
            : e.type === 'kill'
              ? { type: 'faunakill', animalId: e.id, kind: e.kind, x: e.x, z: e.z,
                  byPlayer: this.lastAttacker.get(FAUNA_ID_OFFSET + e.id) ?? '' }
              : e.type === 'stampede'
                ? { type: 'stampede', x: e.x, z: e.z, n: e.n }
                : e.type === 'migration'
                  ? { type: 'migration', x: e.x, z: e.z, n: e.n }
                  : { type: 'deerkill', x: e.x, z: e.z },
      ));
    }
    net.onHit((hit, from) => {
      if (hit.targetPlayerId !== undefined) { this.onPvpHit?.(hit, from); return; }
      if (hit.animalId === undefined) return; // malformed claim
      const id = hit.animalId;
      const dir = { x: hit.dirX, z: hit.dirZ };
      if ((hit.kind ?? 'mammoth') === 'mammoth') {
        if (this.herd.isDead(id)) return; // loose validation: alive only (party play)
        if (hit.effect === 'bolas') { this.herd.entangle(id, 3, dir); return; }
        const dmg = Math.min(Math.max(hit.dmg ?? damageFor(hit.zone), 0), MAX_HIT_DMG);
        this.lastAttacker.set(id, from);
        this.herd.takeDamage(id, dmg, dir);
      } else { // fauna global id rides HitMsg un-offset
        if (!this.fauna || this.fauna.isDead(id)) return;
        if (hit.effect === 'bolas') { this.fauna.entangle(id, 3, dir); return; }
        const dmg = Math.min(Math.max(hit.dmg ?? damageFor(hit.zone), 0), MAX_HIT_DMG);
        this.lastAttacker.set(FAUNA_ID_OFFSET + id, from);
        this.fauna.takeDamage(id, dmg, dir, hit.kind);
      }
    });
  }

  /** Extra AnimalWire stream, concatenated into snapshots (ids must not collide). */
  addSource(fn: () => AnimalWire[]): void { this.sources.push(fn); }

  /** Snapshot players[] provider (evolution bots ride as PlayerWire entries). */
  setPlayersSource(fn: () => PlayerWire[]): void { this.playersSource = fn; }

  /** Queue + broadcast a GameEvent with the next snapshot (mirrored locally). */
  broadcastEvent(e: GameEvent): void { this.push(e); }

  /** Call before takeDamage on the host's own hits so kills attribute correctly. */
  noteLocalHit(animalId: number, kind: AnimalKind = 'mammoth'): void {
    const key = kind === 'mammoth' ? animalId : FAUNA_ID_OFFSET + animalId;
    this.lastAttacker.set(key, this.net.selfId);
  }

  /**
   * HOST: make this session the shared-state authority (hunger / tribe scores /
   * per-carcass butcher counts). Local harvests + feeds broadcast as GameEvents;
   * guest 'act' requests validate against the session. Attach once per HostSync
   * (re-attaching the same session after host migration is fine — the promoted
   * guest's session never had a 'harvest'/'fed' listener while it was a guest).
   */
  attachSession(session: HuntSession): void {
    this.session = session;
    session.setNetRole('local');
    session.on('harvest', (h) => this.push({
      type: 'meat', byPlayer: this.net.selfId, tribe: session.tribe,
      amount: h.amount, carcass: h.carcass, count: h.count,
    }));
    session.on('fed', () => {
      this.push({ type: 'feed', byPlayer: this.net.selfId });
      this.push({ type: 'hunger', v: session.getHunger() });
    });
    this.net.onAct((act, from) => this.applyAct(act, from));
  }

  update(dt: number): void {
    this.simT += dt;
    if (this.session) {
      this.hungerAccum += dt;
      if (this.hungerAccum >= HUNGER_SYNC_S) {
        this.hungerAccum %= HUNGER_SYNC_S;
        this.push({ type: 'hunger', v: this.session.getHunger() });
      }
    }
    this.accum += dt;
    if (this.accum < SNAP_INTERVAL) return;
    this.accum %= SNAP_INTERVAL;
    const animals: AnimalWire[] = [];
    for (const s of this.sources) animals.push(...s());
    this.net.sendSnapshot({
      t: this.simT, players: this.playersSource?.() ?? [], animals, events: this.pending,
    });
    this.pending = [];
  }

  private applyAct(act: ActMsg, from: string): void {
    if (act.act === 'noise') {
      if (Number.isFinite(act.x) && Number.isFinite(act.z)) this.onNoise?.(act.x, act.z, from);
      return;
    }
    const s = this.session;
    if (!s) return;
    if (act.act === 'feed') {
      s.addHunger(FEED_HUNGER); // guest consumed its own meat client-side
      this.push({ type: 'feed', byPlayer: from });
      this.push({ type: 'hunger', v: s.getHunger() });
    } else {
      const y = this.yieldFor(act.carcass);
      if (!y) return; // not dead / unknown carcass — drop the claim
      const count = s.grantRemoteButcher(act.carcass, y.meat, y.max, act.tribe);
      if (count !== null) this.push({
        type: 'meat', byPlayer: from, tribe: act.tribe,
        amount: y.meat, carcass: act.carcass, count,
      });
    }
  }

  /** Authoritative yield for a session butcher key; null = not harvestable.
   *  Mired mammoth kills (driven onto the ice) grant +50% meat — host-authoritative
   *  so guest 'act' butcher claims get the bonus too (GAME-DESIGN §2). */
  private yieldFor(carcass: number): { meat: number; max: number } | null {
    if (carcass < FAUNA_ID_OFFSET) {
      if (!this.herd.isDead(carcass)) return null;
      const base = CARCASS_YIELD.mammoth;
      return this.herd.wasMiredKill(carcass)
        ? { meat: Math.round(base.meat * 1.5), max: base.max }
        : base;
    }
    const id = carcass - FAUNA_ID_OFFSET;
    if (!this.fauna || !this.fauna.isDead(id)) return null;
    const w = this.fauna.state().find((a) => a[0] === id);
    return w ? CARCASS_YIELD[ANIMAL_KINDS[w[1]] ?? 'deer'] : null;
  }

  private push(ge: GameEvent): void {
    this.pending.push(ge);
    this.onEvent?.(ge);
  }
}

/**
 * Guest side: receives snapshots, interpolates each animal 120ms in the past,
 * drives the local herd/fauna visuals via applyWire, surfaces events for HUD
 * toasts, and reports local weapon hits to the host.
 */
export class GuestSync {
  onEvent: ((e: GameEvent) => void) | null = null;
  /** Snapshot players[] (evolution bot wires). Fired only when non-empty. */
  onPlayers: ((players: PlayerWire[], t: number) => void) | null = null;

  private readonly buffers = new Map<number, WireBuffer>();
  private readonly latest = new Map<number, AnimalWire>();
  private lastSnapT = 0;
  private sinceSnap = 0;
  private haveSnap = false;
  private sender = '';

  constructor(
    private readonly net: NetRoom,
    private readonly herd: MammothHerd,
    private readonly fauna: Fauna | null = null,
  ) {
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
      if (snap.players.length > 0) this.onPlayers?.(snap.players, snap.t);
      for (const e of snap.events) this.onEvent?.(e);
    });
  }

  /** Local weapon hit → host. animalId = member index (mammoth) or fauna GLOBAL id. */
  reportHit(
    animalId: number, zone: 'head' | 'body', dir: { x: number; z: number },
    dmg?: number, kind: AnimalKind = 'mammoth', effect?: HitMsg['effect'],
  ): void {
    this.net.sendHit({ animalId, zone, kind, dirX: dir.x, dirZ: dir.z, dmg, effect });
  }

  /** Local PvP hit claim → host (evolution mode). Host validates + clamps. */
  reportPvpHit(
    targetPlayerId: string, zone: 'head' | 'body', dir: { x: number; z: number }, dmg?: number,
  ): void {
    this.net.sendHit({ targetPlayerId, zone, dirX: dir.x, dirZ: dir.z, dmg });
  }

  update(dt: number, time: number): void {
    if (!this.haveSnap) return;
    this.sinceSnap += dt;
    const renderT = this.lastSnapT + this.sinceSnap;
    for (const buf of this.buffers.values()) {
      const s = buf.sample(renderT);
      if (!s) continue;
      if (s.kindIdx === 0) { // mammoth
        this.herd.applyWire(s.id, s.x, s.z, s.yaw, s.speed01, s.hp, dt, time);
      } else { // fauna — un-offset back to the fauna global id
        this.fauna?.applyWire(s.id - FAUNA_ID_OFFSET, s.x, s.z, s.yaw, s.speed01, s.hp, dt, time);
      }
    }
  }

  /** Stamp the newest known wire state into herd + fauna (host-migration handoff). */
  applyFinal(): void {
    for (const w of this.latest.values()) {
      if (w[1] === 0) this.herd.applyWire(w[0], w[2], w[3], w[4], w[5], w[6], 0, 0);
      else this.fauna?.applyWire(w[0] - FAUNA_ID_OFFSET, w[2], w[3], w[4], w[5], w[6], 0, 0);
    }
  }
}

const offsetWire = (w: AnimalWire): AnimalWire =>
  [w[0] + FAUNA_ID_OFFSET, w[1], w[2], w[3], w[4], w[5], w[6]];

export type SyncPair = { host: HostSync | null; guest: GuestSync | null };

/** Exactly one side is non-null, based on net.isHost at call time. */
export const createSync = (net: NetRoom, herd: MammothHerd, fauna: Fauna | null = null): SyncPair =>
  net.isHost
    ? { host: new HostSync(net, herd, fauna), guest: null }
    : { host: null, guest: new GuestSync(net, herd, fauna) };

/**
 * Mid-game host migration: the elected guest stamps the last snapshot state
 * into its herd/fauna, then starts simulating + broadcasting. Pass the local
 * HuntSession to also inherit shared-state authority: the new host's session
 * already mirrors the old host's hunger / scores / butcher counts (applyRemote),
 * so seeding = flipping its role to 'local' + attachSession.
 * Limitations (by design):
 * - Animal behavior modes reset to GRAZE/ROAM — only DEAD survives, via hp<=0.
 * - Shared state is as-of the last received events: hunger ≤1s stale, harvests
 *   granted but not yet broadcast are lost, and a late joiner promoted to host
 *   starts from the scores/counts it saw since joining (no full-state backfill).
 * - Other peers' personal meat is per-peer anyway and survives untouched.
 */
export const promoteToHost = (
  net: NetRoom, herd: MammothHerd, guest: GuestSync,
  fauna: Fauna | null = null, session: HuntSession | null = null,
): HostSync => {
  guest.applyFinal();
  const host = new HostSync(net, herd, fauna); // re-binds herd/fauna events + net.onHit
  if (session) host.attachSession(session); // flips role guest → local, re-binds net.onAct
  return host;
};
