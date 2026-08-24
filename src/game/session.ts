// Hunt session — round rules, vitals, FEAST, scoring, saga stats. Pure logic:
// no three.js, no DOM. Drive with update(dt); consume via
// on('update'|'death'|'respawn'|'roundEnd'|'feastTier'|'harvest'|'fed').
//
// THE FEAST FLIP (GAME-DESIGN.md §1, 2026-06-12): hunger no longer drains toward
// death. The tribe bar is now the FEAST METER — it starts at 0 and only goes UP as
// meat is fed to the fire (Q). The round goal is the BIGGEST feast before sundown
// (the round timer). Nobody dies of a timer; failure is just a lean feast. Death/
// respawn stays (mammoths are dangerous). Eating grants WELL-FED (60s/meat) — a buff
// the orchestrator wires to +speed/+stamina-regen/+throw-power (see INTEGRATION).
//
// WIRE COMPATIBILITY: the field is still named `hunger` on the net wire + sync paths
// (GameEvent 'hunger', setHunger/addHunger/getHunger, applyRemote) so guests on the
// old build stay compatible — only the SEMANTICS flipped (fill-up, no drain). The
// snapshot exposes both `feast` (canonical) and `hunger` (alias) during the HUD
// relabel hand-off.
//
// Net roles (host-authoritative shared state, net-gaps 2026-06-11):
//   'local' (solo/host) — full authority; butcherHold self-grants + emits 'harvest',
//     feed emits 'fed' (HostSync.attachSession broadcasts both as GameEvents).
//   'guest' — butcherHold/feed are requests; feast/scores/butcher-counts mirror
//     the host via applyRemote(). hp/stamina/spears/timer stay per-peer.

import type { AnimalKind, GameEvent, Species } from '../net/protocol';
import type { DailyChallengeResult, DailyChallengeTarget } from './challenge';
import { DEFAULT_WORLD_ID, type WorldId } from '../world/worlds';

export type SessionMode = 'coop' | 'versus' | 'daily';
export type NetRole = 'local' | 'guest';
// N-way tribes: any of the five species may field a tribe, so scores are a
// sparse per-species map. Missing key = 0 meat. Use scoreOf()/addScore().
export type TribeScores = Partial<Record<Species, number>>;

export const CAMP = { x: 0, z: 8 };
export const ROUND_SECONDS = 720; // 12 min — "sundown"
export const DAILY_ROUND_SECONDS = 600; // 10 min — one daily attempt
// FEAST FLIP: feeding one meat adds this to the feast meter (0..100). ~6 timely feeds
// reach a LEGENDARY FEAST; one butchered mammoth (3×6 meat) carries a tribe most of
// the way. No drain — the meter only climbs.
export const FEAST_PER_MEAT = 14;
/** @deprecated semantics flipped — kept as an alias so net/sync.ts feed grants compile. */
export const FEED_HUNGER = FEAST_PER_MEAT;
export const TRAMPLE_DAMAGE = 35;
export const HEAL_DELAY_S = 8; // seconds without damage before regen starts
export const HEAL_RATE = 2; // hp per second
export const RESPAWN_S = 4;
export const BUTCHER_RANGE = 3; // metres, horizontal (caller checks)
export const BUTCHER_HOLD_S = 2.5;
export const MEAT_PER_BUTCHER = 6;
export const MAX_BUTCHERS_PER_CARCASS = 3;
/** WELL-FED buff duration granted per meat fed to the fire (GAME-DESIGN §1.2). */
export const WELL_FED_S = 60;
/** Feast-meter thresholds that fire a celebration ('feastTier') as they're crossed. */
export const FEAST_THRESHOLDS = [25, 50, 75, 100] as const;
const SPRINT_DRAIN = 12; // stamina per second
const STAMINA_REGEN = 14;

/** Authoritative butcher yields per carcass kind — single source of truth for
 *  host-side grant validation (net/sync.ts) and the wiring butcher loop. */
export const CARCASS_YIELD: Record<AnimalKind, { meat: number; max: number }> = {
  mammoth: { meat: MEAT_PER_BUTCHER, max: MAX_BUTCHERS_PER_CARCASS },
  deer: { meat: 3, max: 2 },
  wolf: { meat: 1, max: 1 },
  hare: { meat: 1, max: 1 },
  bison: { meat: 5, max: 2 },
  reindeer: { meat: 3, max: 2 },
};

/** Feast tier reached by a given feast-meter value (0..100). The round-end framing
 *  ("THE TRIBE FEASTS") and saga card read off this. Tier 0 = Lean Night. */
export type FeastTier = { tier: 0 | 1 | 2 | 3 | 4; label: string };
// Indexed by how many thresholds (25/50/75/100) the feast has crossed.
const TIER_BY_CROSSINGS: FeastTier[] = [
  { tier: 0, label: 'LEAN NIGHT' },     // <25
  { tier: 1, label: 'GOOD FIRE' },      // ≥25
  { tier: 2, label: 'GREAT HUNT' },     // ≥50
  { tier: 3, label: 'GREAT HUNT' },     // ≥75 (still a great hunt; 100 = legendary)
  { tier: 4, label: 'LEGENDARY FEAST' },// ≥100
];
export const feastTierFor = (feast: number): FeastTier => {
  let crossings = 0;
  for (const t of FEAST_THRESHOLDS) if (feast >= t) crossings++;
  return TIER_BY_CROSSINGS[crossings];
};

/** Saga stats — the bragging artifact (GAME-DESIGN §4). Accumulated inside the
 *  session from gameplay calls; the saga card reads this verbatim. */
export type SagaStats = {
  mammoths: number;
  deer: number;
  hares: number; // snow hares poofed near camp
  bison: number;
  reindeer: number;
  wolves: number;
  throws: number;
  hits: number;
  deaths: number;
  spearsLost: number; // thrown spears never recovered (set < grant tally)
  bestThrowM: number; // best landed-throw distance, metres
  longestChaseS: number; // longest continuous sprint, seconds
  iceTraps: number; // mammoth kills while mired on lake ice
  bolasSnared: number; // live animals snared by bolas
  kylieArcs: number; // memorable throwing-stick arcs landed at range
  stampedes: number; // red-deer crossings witnessed
  migrations: number; // reindeer/caribou migration crossings witnessed
  wolfSteals: number; // times wolves tore meat from an undefended carcass
  wolfRouts: number; // times a wounded wolf made the pack break off
  tribeDowns: number; // times a tribe-mate was flattened and crawled back up
  feast: number; // final feast-meter value
};

export type RoundResult = {
  mode: SessionMode;
  date: string;
  world: WorldId;
  win: boolean; // did the local player's tribe win
  winner: Species | 'tie' | null; // versus only; null in coop
  starved: boolean; // legacy field — always false post-flip (no starvation)
  feastTier: FeastTier; // the harvest framing
  scores: TribeScores;
  survivedS: number;
  saga: SagaStats; // saga-card recap stats
  challenge?: DailyChallengeResult; // daily challenge target + beat/miss delta
};

export type SessionSnapshot = {
  mode: SessionMode;
  tribe: Species;
  hp: number;
  stamina: number;
  spears: number;
  meat: number;
  feast: number; // 0..100, fills as meat is fed (canonical name post-flip)
  hunger: number; // alias of feast for the in-flight HUD relabel (= feast)
  feastTier: FeastTier;
  wellFed: boolean; // any WELL-FED time remaining
  wellFedT: number; // seconds of WELL-FED remaining (0..WELL_FED_S+)
  timeLeft: number;
  scores: TribeScores;
  dead: boolean;
  respawnIn: number;
  butcherProgress: number; // 0..1 while holding E on a carcass
  challenge?: DailyChallengeTarget;
  ended: boolean;
};

type SessionEvents = {
  update: SessionSnapshot;
  death: void;
  respawn: { x: number; z: number };
  roundEnd: RoundResult;
  /** Feast meter crossed a 25/50/75/100 threshold → celebration (flare/audio). */
  feastTier: FeastTier;
  /** Local-role butcher completed (self-granted). Host bridge → 'meat' GameEvent. */
  harvest: { carcass: number; count: number; amount: number };
  /** Local-role feed applied. Host bridge → 'feed' + 'hunger' GameEvents. */
  fed: void;
};

export type SessionOpts = {
  mode?: SessionMode;
  tribe: Species;
  roundSeconds?: number;
  challenge?: DailyChallengeTarget | null;
  date?: string;
  world?: WorldId;
};

export class HuntSession {
  readonly tribe: Species;
  private mode: SessionMode;
  private hp = 100;
  private stamina = 100;
  private spears = 3;
  private meat = 0;
  private feast = 0; // FEAST FLIP: starts empty, fills toward 100
  private feastCrossed = 0; // highest threshold count already celebrated
  private wellFedT = 0; // WELL-FED seconds remaining
  private timeLeft: number;
  private readonly roundSeconds: number;
  private readonly scores: TribeScores = {};
  private sinceDamage = 1e9;
  private sprinting = false;
  private chaseS = 0; // current continuous-sprint timer (saga: longestChase)
  private dead = false;
  private respawnIn = 0;
  private ended = false;
  private holdIdx = -1;
  private holdS = 0;
  private role: NetRole = 'local';
  private readonly butchered = new Map<number, number>(); // carcassIdx → harvest count
  private readonly saga: SagaStats = {
    mammoths: 0, deer: 0, hares: 0, bison: 0, reindeer: 0, wolves: 0, throws: 0, hits: 0,
    deaths: 0, spearsLost: 0, bestThrowM: 0, longestChaseS: 0,
    iceTraps: 0, bolasSnared: 0, kylieArcs: 0, stampedes: 0, migrations: 0, wolfSteals: 0, wolfRouts: 0, tribeDowns: 0, feast: 0,
  };
  private readonly challenge: DailyChallengeTarget | null;
  private readonly date: string;
  private readonly world: WorldId;
  private readonly listeners: { [K in keyof SessionEvents]: Array<(p: SessionEvents[K]) => void> } =
    { update: [], death: [], respawn: [], roundEnd: [], feastTier: [], harvest: [], fed: [] };

  constructor(opts: SessionOpts) {
    this.mode = opts.mode ?? 'coop';
    this.tribe = opts.tribe;
    this.roundSeconds = opts.roundSeconds ?? ROUND_SECONDS;
    this.challenge = opts.challenge ?? null;
    this.date = opts.date ?? new Date().toISOString().slice(0, 10);
    this.world = opts.world ?? this.challenge?.world ?? DEFAULT_WORLD_ID;
    this.timeLeft = this.roundSeconds;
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
  /** Guests mirror the host's authoritative feast here when P3 snapshots land.
   *  (Wire name stays `setHunger` — value is the feast meter post-flip.) */
  setHunger(v: number): void { this.setFeast(v); }
  /** Canonical setter — feast meter, clamped 0..100. */
  setFeast(v: number): void {
    this.feast = Math.min(100, Math.max(0, v));
    this.checkFeastTiers();
  }
  /** Remote 'meat' GameEvents — score only, no personal meat. */
  addTribeMeat(tribe: Species, amount: number): void {
    if (!this.ended) this.addScore(tribe, amount);
  }

  /** Sparse-map score read (missing tribe = 0). */
  private scoreOf(tribe: Species): number { return this.scores[tribe] ?? 0; }
  /** Sparse-map score add (creates the tribe entry on first meat). */
  private addScore(tribe: Species, amount: number): void {
    this.scores[tribe] = this.scoreOf(tribe) + amount;
  }

  // ---- WELL-FED buff (GAME-DESIGN §1.2) — orchestrator reads these for +speed etc. ----

  /** True while any WELL-FED time remains. Hot read for the controls/weapons buff. */
  get wellFed(): boolean { return this.wellFedT > 0; }
  /** Seconds of WELL-FED remaining (for a HUD timer / fade). */
  getWellFed(): number { return this.wellFedT; }

  // ---- saga stats (GAME-DESIGN §4) — extend the session's own counters ----

  /** Record a thrown spear/dart (saga: throw count + spears-lost accounting). */
  noteThrow(): void { if (!this.ended) this.saga.throws++; }
  /** Record a landed projectile hit at `distM` metres from the thrower. */
  noteHit(distM: number): void {
    if (this.ended) return;
    this.saga.hits++;
    if (distM > this.saga.bestThrowM) this.saga.bestThrowM = distM;
  }
  /** Record a kill the local player landed (drives the saga tally + cheer). */
  noteKill(kind: AnimalKind, small?: 'hare'): void {
    if (this.ended) return;
    if (kind === 'mammoth') this.saga.mammoths++;
    else if (kind === 'hare' || small === 'hare') this.saga.hares++;
    else if (kind === 'bison') this.saga.bison++;
    else if (kind === 'reindeer') this.saga.reindeer++;
    else if (kind === 'deer') this.saga.deer++;
    else this.saga.wolves++;
  }
  /** Record a mammoth kill while it was mired on frozen lake ice. */
  noteIceTrap(): void { if (!this.ended) this.saga.iceTraps++; }
  /** Record a bolas snare, even if the follow-up kill has not happened yet. */
  noteBolas(): void { if (!this.ended) this.saga.bolasSnared++; }
  /** Record a memorable kylie/throwing-stick arc at range. */
  noteKylie(): void { if (!this.ended) this.saga.kylieArcs++; }
  /** Record a red-deer stampede crossing witnessed during the hunt. */
  noteStampede(): void { if (!this.ended) this.saga.stampedes++; }
  /** Record the reindeer/caribou migration band cutting across the hunt. */
  noteMigration(): void { if (!this.ended) this.saga.migrations++; }
  /** Record wolves stealing from a carcass — a funny failure beat for the saga. */
  noteWolfSteal(): void { if (!this.ended) this.saga.wolfSteals++; }
  /** Record a wounded wolf routing the pack — predators respecting the hunter. */
  noteWolfRout(): void { if (!this.ended) this.saga.wolfRouts++; }
  /** Record a tribe-mate getting flattened and crawling back up — solo-run chaos. */
  noteTribeDown(): void { if (!this.ended) this.saga.tribeDowns++; }
  /** Read-only snapshot of the running saga (final value baked at roundEnd). */
  sagaStats(): SagaStats { return { ...this.saga, feast: this.feast }; }

  // ---- host-authoritative shared state (net-gaps 2026-06-11) ----

  /** 'guest' = mirror mode: butcher/feed become requests, applyRemote() applies grants. */
  setNetRole(role: NetRole): void { this.role = role; }
  /** Wire name stays `getHunger` — returns the feast meter post-flip. */
  getHunger(): number { return this.feast; }
  getFeast(): number { return this.feast; }
  feastTier(): FeastTier { return feastTierFor(this.feast); }
  /** HOST: apply a guest's feed request (the guest fed its own meat to the fire). */
  addHunger(v: number): void {
    if (!this.ended) this.setFeast(this.feast + v);
  }

  /** Crossing 25/50/75/100 fires a one-shot 'feastTier' celebration per threshold. */
  private checkFeastTiers(): void {
    let crossings = 0;
    for (const t of FEAST_THRESHOLDS) if (this.feast >= t) crossings++;
    while (this.feastCrossed < crossings) {
      this.feastCrossed++;
      this.emit('feastTier', TIER_BY_CROSSINGS[this.feastCrossed]);
    }
  }

  /** HOST: grant a validated guest butcher request against the authoritative
   *  per-carcass count. Returns the new count, or null when the cap is reached. */
  grantRemoteButcher(carcass: number, amount: number, max: number, tribe: Species): number | null {
    if (this.ended || !this.canButcher(carcass, max)) return null;
    const count = (this.butchered.get(carcass) ?? 0) + 1;
    this.butchered.set(carcass, count);
    this.addScore(tribe, amount);
    return count;
  }

  /** GUEST: mirror host-authoritative shared state from GameEvents. No-op for
   *  'local' role, so wiring may route every event here unconditionally. */
  applyRemote(e: GameEvent, selfId: string): void {
    if (this.role !== 'guest' || this.ended) return;
    if (e.type === 'hunger') {
      this.setFeast(e.v); // wire 'hunger' = feast meter post-flip
    } else if (e.type === 'meat') {
      this.butchered.set(e.carcass, Math.max(this.butchered.get(e.carcass) ?? 0, e.count));
      this.addScore(e.tribe, e.amount);
      if (e.byPlayer === selfId) this.meat += e.amount; // our granted harvest
    }
  }

  get canSprint(): boolean { return this.stamina > 0 && !this.dead; }

  update(dt: number): void {
    if (this.ended) return;
    this.timeLeft -= dt;
    // FEAST FLIP: no hunger drain. The meter only moves on feed().
    if (this.wellFedT > 0) this.wellFedT = Math.max(0, this.wellFedT - dt);

    if (this.sprinting && !this.dead) {
      this.stamina = Math.max(0, this.stamina - SPRINT_DRAIN * dt);
      this.chaseS += dt;
    } else {
      this.stamina = Math.min(100, this.stamina + STAMINA_REGEN * dt);
      if (this.chaseS > this.saga.longestChaseS) this.saga.longestChaseS = this.chaseS;
      this.chaseS = 0;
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

    // FEAST FLIP: sundown ends the round — never a starvation fail.
    if (this.timeLeft <= 0) this.end();
    this.emit('update', this.snapshot());
  }

  /** Feed one meat → fire. Grows the FEAST METER + grants WELL-FED. Anywhere for now.
   *  Guest role: the feast bump is optimistic — the caller sends {act:'feed'} and the
   *  host's next 'hunger' event snaps to the authoritative value. */
  feed(): boolean {
    if (this.ended || this.dead || this.meat <= 0) return false;
    this.meat -= 1;
    this.setFeast(this.feast + FEAST_PER_MEAT);
    this.wellFedT = WELL_FED_S; // refresh (not stack) — a warm glow at the fire
    if (this.role === 'local') this.emit('fed', undefined);
    return true;
  }

  playerHit(dmg: number): void {
    if (this.ended || this.dead) return;
    this.sinceDamage = 0;
    this.hp = Math.max(0, this.hp - dmg);
    if (this.hp <= 0) {
      this.dead = true;
      this.saga.deaths++;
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
    this.addScore(this.tribe, meatYield);
    this.emit('harvest', { carcass: idx, count, amount: meatYield });
    return 1;
  }

  /** Call when KeyE releases or the player walks out of range. */
  butcherStop(): void { this.holdIdx = -1; this.holdS = 0; }

  /** Sundown — bake the final feast tier + saga and announce the harvest. */
  private end(): void {
    if (this.ended) return;
    this.ended = true;
    if (this.chaseS > this.saga.longestChaseS) this.saga.longestChaseS = this.chaseS;
    this.saga.feast = this.feast;
    const tier = feastTierFor(this.feast);
    const saga = this.sagaStats();
    const challenge = this.challenge
      ? {
          target: this.challenge,
          finalMeat: Math.round(saga.feast),
          delta: Math.round(saga.feast) - this.challenge.targetMeat,
          state: Math.round(saga.feast) >= this.challenge.targetMeat ? 'beat' as const : 'missed' as const,
        }
      : undefined;
    let result: RoundResult;
    if (this.mode === 'coop' || this.mode === 'daily') {
      // FEAST FLIP: co-op always "wins" — the round is a harvest, win = any feast at all.
      result = {
        mode: this.mode, date: this.date, world: this.world, win: tier.tier >= 1, winner: null, starved: false, feastTier: tier,
        scores: { ...this.scores }, survivedS: this.roundSeconds - Math.max(0, this.timeLeft),
        saga, challenge,
      };
    } else {
      // N-way versus: the tribe with the most meat wins; an exact top-score tie
      // is a 'tie'. Considers every species that scored, plus our own tribe.
      const tribes = [...new Set<Species>([this.tribe, ...(Object.keys(this.scores) as Species[])])];
      const top = Math.max(...tribes.map((t) => this.scoreOf(t)));
      const leaders = tribes.filter((t) => this.scoreOf(t) === top);
      const winner: Species | 'tie' = leaders.length === 1 ? leaders[0] : 'tie';
      result = {
        mode: 'versus', date: this.date, world: this.world, win: winner === this.tribe, winner, starved: false, feastTier: tier,
        scores: { ...this.scores }, survivedS: this.roundSeconds - Math.max(0, this.timeLeft),
        saga,
      };
    }
    this.emit('roundEnd', result);
  }

  snapshot(): SessionSnapshot {
    const tier = feastTierFor(this.feast);
    return {
      mode: this.mode, tribe: this.tribe,
      hp: this.hp, stamina: this.stamina, spears: this.spears, meat: this.meat,
      feast: this.feast, hunger: this.feast, feastTier: tier,
      wellFed: this.wellFedT > 0, wellFedT: this.wellFedT,
      timeLeft: Math.max(0, this.timeLeft),
      scores: { ...this.scores },
      dead: this.dead, respawnIn: Math.max(0, this.respawnIn),
      butcherProgress: this.holdIdx >= 0 ? this.holdS / BUTCHER_HOLD_S : 0,
      challenge: this.challenge ?? undefined,
      ended: this.ended,
    };
  }
}
