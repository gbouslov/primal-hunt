// Hunt session — round rules, vitals, hunger, scoring. Pure logic: no three.js,
// no DOM. Drive with update(dt); consume via on('update'|'death'|'respawn'|'roundEnd').
// Net roles (host-authoritative shared state, net-gaps 2026-06-11):
//   'local' (solo/host) — full authority; butcherHold self-grants + emits 'harvest',
//     feed emits 'fed' (HostSync.attachSession broadcasts both as GameEvents).
//   'guest' — butcherHold/feed are requests; hunger/scores/butcher-counts mirror
//     the host via applyRemote(). hp/stamina/spears/timer stay per-peer.

import type { AnimalKind, GameEvent, Species } from '../net/protocol';

export type SessionMode = 'coop' | 'versus';
export type NetRole = 'local' | 'guest';
export type TribeScores = { sapiens: number; neanderthal: number };

export const CAMP = { x: 0, z: 8 };
export const ROUND_SECONDS = 720; // 12 min
// Retuned 2026-06-11 after playtest: 1.4/s starved the tribe in 71s ("ruins the fun").
// 0.32/s: full bar lasts ~5.2 min; one butchered mammoth (18 meat × +18) feeds the
// tribe through a 12-min round; ~3 timely feeds minimum keeps pressure without panic.
export const HUNGER_DRAIN = 0.32; // per second
export const FEED_HUNGER = 18; // hunger restored per meat eaten
export const TRAMPLE_DAMAGE = 35;
export const HEAL_DELAY_S = 8; // seconds without damage before regen starts
export const HEAL_RATE = 2; // hp per second
export const RESPAWN_S = 4;
export const BUTCHER_RANGE = 3; // metres, horizontal (caller checks)
export const BUTCHER_HOLD_S = 2.5;
export const MEAT_PER_BUTCHER = 6;
export const MAX_BUTCHERS_PER_CARCASS = 3;
const SPRINT_DRAIN = 12; // stamina per second
const STAMINA_REGEN = 14;

/** Authoritative butcher yields per carcass kind — single source of truth for
 *  host-side grant validation (net/sync.ts) and the wiring butcher loop. */
export const CARCASS_YIELD: Record<AnimalKind, { meat: number; max: number }> = {
  mammoth: { meat: MEAT_PER_BUTCHER, max: MAX_BUTCHERS_PER_CARCASS },
  deer: { meat: 3, max: 2 },
  wolf: { meat: 1, max: 1 },
};

export type RoundResult = {
  mode: SessionMode;
  win: boolean; // did the local player's tribe win
  winner: Species | 'tie' | null; // versus only; null in coop
  starved: boolean; // true when hunger hit zero
  scores: TribeScores;
  survivedS: number;
};

export type SessionSnapshot = {
  mode: SessionMode;
  tribe: Species;
  hp: number;
  stamina: number;
  spears: number;
  meat: number;
  hunger: number;
  timeLeft: number;
  scores: TribeScores;
  dead: boolean;
  respawnIn: number;
  butcherProgress: number; // 0..1 while holding E on a carcass
  ended: boolean;
};

type SessionEvents = {
  update: SessionSnapshot;
  death: void;
  respawn: { x: number; z: number };
  roundEnd: RoundResult;
  /** Local-role butcher completed (self-granted). Host bridge → 'meat' GameEvent. */
  harvest: { carcass: number; count: number; amount: number };
  /** Local-role feed applied. Host bridge → 'feed' + 'hunger' GameEvents. */
  fed: void;
};

export type SessionOpts = { mode?: SessionMode; tribe: Species; roundSeconds?: number };

export class HuntSession {
  readonly tribe: Species;
  private mode: SessionMode;
  private hp = 100;
  private stamina = 100;
  private spears = 3;
  private meat = 0;
  private hunger = 100;
  private timeLeft: number;
  private readonly scores: TribeScores = { sapiens: 0, neanderthal: 0 };
  private sinceDamage = 1e9;
  private sprinting = false;
  private dead = false;
  private respawnIn = 0;
  private ended = false;
  private holdIdx = -1;
  private holdS = 0;
  private role: NetRole = 'local';
  private readonly butchered = new Map<number, number>(); // carcassIdx → harvest count
  private readonly listeners: { [K in keyof SessionEvents]: Array<(p: SessionEvents[K]) => void> } =
    { update: [], death: [], respawn: [], roundEnd: [], harvest: [], fed: [] };

  constructor(opts: SessionOpts) {
    this.mode = opts.mode ?? 'coop';
    this.tribe = opts.tribe;
    this.timeLeft = opts.roundSeconds ?? ROUND_SECONDS;
  }

  on<K extends keyof SessionEvents>(ev: K, cb: (p: SessionEvents[K]) => void): this {
    this.listeners[ev].push(cb);
    return this;
  }

  private emit<K extends keyof SessionEvents>(ev: K, p: SessionEvents[K]): void {
    for (const cb of this.listeners[ev]) cb(p);
  }

  /** Roster may finalize after construction (late lobby hellos) — safe pre-roundEnd. */
  setMode(mode: SessionMode): void { this.mode = mode; }
  /** Mirror SpearSystem.carried (onThrow / onPickup / grantSpear). */
  setSpears(n: number): void { this.spears = Math.max(0, Math.round(n)); }
  setSprinting(b: boolean): void { this.sprinting = b; }
  /** Guests mirror the host's authoritative hunger here when P3 snapshots land. */
  setHunger(v: number): void { this.hunger = Math.min(100, Math.max(0, v)); }
  /** Remote 'meat' GameEvents — score only, no personal meat. */
  addTribeMeat(tribe: Species, amount: number): void {
    if (!this.ended) this.scores[tribe] += amount;
  }

  // ---- host-authoritative shared state (net-gaps 2026-06-11) ----

  /** 'guest' = mirror mode: butcher/feed become requests, applyRemote() applies grants. */
  setNetRole(role: NetRole): void { this.role = role; }
  getHunger(): number { return this.hunger; }
  /** HOST: apply a guest's feed request (the guest consumed its own meat). */
  addHunger(v: number): void {
    if (!this.ended) this.hunger = Math.min(100, this.hunger + v);
  }

  /** HOST: grant a validated guest butcher request against the authoritative
   *  per-carcass count. Returns the new count, or null when the cap is reached. */
  grantRemoteButcher(carcass: number, amount: number, max: number, tribe: Species): number | null {
    if (this.ended || !this.canButcher(carcass, max)) return null;
    const count = (this.butchered.get(carcass) ?? 0) + 1;
    this.butchered.set(carcass, count);
    this.scores[tribe] += amount;
    return count;
  }

  /** GUEST: mirror host-authoritative shared state from GameEvents. No-op for
   *  'local' role, so wiring may route every event here unconditionally. */
  applyRemote(e: GameEvent, selfId: string): void {
    if (this.role !== 'guest' || this.ended) return;
    if (e.type === 'hunger') {
      this.setHunger(e.v);
    } else if (e.type === 'meat') {
      this.butchered.set(e.carcass, Math.max(this.butchered.get(e.carcass) ?? 0, e.count));
      this.scores[e.tribe] += e.amount;
      if (e.byPlayer === selfId) this.meat += e.amount; // our granted harvest
    }
  }

  get canSprint(): boolean { return this.stamina > 0 && !this.dead; }

  update(dt: number): void {
    if (this.ended) return;
    this.timeLeft -= dt;
    this.hunger = Math.max(0, this.hunger - HUNGER_DRAIN * dt);

    if (this.sprinting && !this.dead) {
      this.stamina = Math.max(0, this.stamina - SPRINT_DRAIN * dt);
    } else {
      this.stamina = Math.min(100, this.stamina + STAMINA_REGEN * dt);
    }

    this.sinceDamage += dt;
    if (!this.dead && this.hp < 100 && this.sinceDamage >= HEAL_DELAY_S) {
      this.hp = Math.min(100, this.hp + HEAL_RATE * dt);
    }

    if (this.dead) {
      this.respawnIn -= dt;
      if (this.respawnIn <= 0) {
        this.dead = false;
        this.respawnIn = 0;
        this.hp = 100;
        this.stamina = 100;
        this.sinceDamage = 1e9;
        this.emit('respawn', { x: CAMP.x, z: CAMP.z }); // caller teleports the player
      }
    }

    if (this.hunger <= 0) this.end(true);
    else if (this.timeLeft <= 0) this.end(false);
    this.emit('update', this.snapshot());
  }

  /** Eat one meat → tribe hunger. Anywhere for now (camp-only is a later tune).
   *  Guest role: the hunger bump is optimistic — the caller sends {act:'feed'}
   *  and the host's next 'hunger' event snaps to the authoritative value. */
  feed(): boolean {
    if (this.ended || this.dead || this.meat <= 0) return false;
    this.meat -= 1;
    this.hunger = Math.min(100, this.hunger + FEED_HUNGER);
    if (this.role === 'local') this.emit('fed', undefined);
    return true;
  }

  playerHit(dmg: number): void {
    if (this.ended || this.dead) return;
    this.sinceDamage = 0;
    this.hp = Math.max(0, this.hp - dmg);
    if (this.hp <= 0) {
      this.dead = true;
      this.respawnIn = RESPAWN_S;
      this.butcherStop();
      this.emit('death', undefined);
    }
  }

  /** fauna yields — narrow addition: optional per-carcass cap (default mammoth). */
  canButcher(idx: number, maxButchers = MAX_BUTCHERS_PER_CARCASS): boolean {
    return (this.butchered.get(idx) ?? 0) < maxButchers;
  }

  /**
   * Call every frame the player is within BUTCHER_RANGE of carcass `idx` AND
   * holding KeyE. Returns hold progress 0..1; returns exactly 1 on the frame a
   * harvest completes (+meatYield meat + tribe score), then re-arms.
   * fauna yields — narrow addition: optional yield/cap (defaults = mammoth).
   */
  butcherHold(
    idx: number, dt: number,
    meatYield = MEAT_PER_BUTCHER, maxButchers = MAX_BUTCHERS_PER_CARCASS,
  ): number {
    if (this.ended || this.dead || !this.canButcher(idx, maxButchers)) {
      this.butcherStop();
      return 0;
    }
    if (idx !== this.holdIdx) { this.holdIdx = idx; this.holdS = 0; }
    this.holdS += dt;
    if (this.holdS < BUTCHER_HOLD_S) return this.holdS / BUTCHER_HOLD_S;
    this.holdS = 0;
    // Guest role: request-only — caller sends {act:'butcher'}; the host's 'meat'
    // GameEvent grants count/score/personal meat via applyRemote().
    if (this.role === 'guest') return 1;
    const count = (this.butchered.get(idx) ?? 0) + 1;
    this.butchered.set(idx, count);
    this.meat += meatYield;
    this.scores[this.tribe] += meatYield;
    this.emit('harvest', { carcass: idx, count, amount: meatYield });
    return 1;
  }

  /** Call when KeyE releases or the player walks out of range. */
  butcherStop(): void { this.holdIdx = -1; this.holdS = 0; }

  private end(starved: boolean): void {
    if (this.ended) return;
    this.ended = true;
    const other: Species = this.tribe === 'sapiens' ? 'neanderthal' : 'sapiens';
    let result: RoundResult;
    if (this.mode === 'coop') {
      result = { mode: 'coop', win: !starved, winner: null, starved,
        scores: { ...this.scores }, survivedS: ROUND_SECONDS - Math.max(0, this.timeLeft) };
    } else {
      const winner: Species | 'tie' = starved ? other
        : this.scores[this.tribe] > this.scores[other] ? this.tribe
        : this.scores[other] > this.scores[this.tribe] ? other : 'tie';
      result = { mode: 'versus', win: winner === this.tribe, winner, starved,
        scores: { ...this.scores }, survivedS: ROUND_SECONDS - Math.max(0, this.timeLeft) };
    }
    this.emit('roundEnd', result);
  }

  snapshot(): SessionSnapshot {
    return {
      mode: this.mode, tribe: this.tribe,
      hp: this.hp, stamina: this.stamina, spears: this.spears, meat: this.meat,
      hunger: this.hunger, timeLeft: Math.max(0, this.timeLeft),
      scores: { ...this.scores },
      dead: this.dead, respawnIn: Math.max(0, this.respawnIn),
      butcherProgress: this.holdIdx >= 0 ? this.holdS / BUTCHER_HOLD_S : 0,
      ended: this.ended,
    };
  }
}
