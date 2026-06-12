// Evolution mode — gun-game FFA state machine (EVOLUTION-MODE.md canon).
// Host-authoritative pure logic: no three.js, no DOM. Runs identically solo or
// as host (solo = host with zero peers); guests mirror via snapshot events.
// Drive with update(dt, positions); consume via on('evolve'|'demote'|'win'|…).

import { mulberry32 } from '../core/rng';
import {
  clampRung, KILLS_PER_RUNG, maxHpAt, RUNG_COUNT, rungData, type Rung,
} from './species-ladder';

export const ARENA_RADIUS = 280; // m — outside = hunt-horn damage zone
export const SPAWN_R_MIN = 120;
export const SPAWN_R_MAX = 260;
export const SPAWN_MAX_SLOPE = 0.4;
export const EVO_RESPAWN_S = 3;
export const WARMUP_S = 10; // frozen — caller gates movement on phase
export const END_S = 10; // standings linger, then 'restart' fires
export const EVOLVE_INVULN_S = 1.5; // brief evolve VFX window
export const BOUNDARY_GRACE_S = 2; // seconds outside before ticks start
export const BOUNDARY_TICK_S = 1;
export const BOUNDARY_TICK_DMG = 10;
export const SLOT_COUNT = 12; // humans + bots fill

/** Suggested PvP body damage per attacker rung (index = rung-1); head = 2×.
 *  Five rungs: rock → club → wooden spear → heavy spear → bow. Tuned for 2-3
 *  body hits at 100hp, climbing with the ladder (the bow tops it out). */
export const PVP_DMG: readonly number[] = [34, 44, 50, 60, 56];

export const pvpDamage = (attackerRung: Rung, zone: 'head' | 'body'): number =>
  PVP_DMG[attackerRung - 1] * (zone === 'head' ? 2 : 1);

export type EvoPhase = 'warmup' | 'live' | 'end';
export type RosterEntry = { id: string; name: string; isBot: boolean };

export type Standing = {
  id: string; name: string; isBot: boolean;
  rung: Rung; kills: number; deaths: number; alive: boolean;
  rungKills?: number; // kills banked toward the next rung (0..KILLS_PER_RUNG-1)
};

type Slot = RosterEntry & {
  rung: Rung; kills: number; deaths: number;
  rungKills: number; // kills banked toward the next rung (0..KILLS_PER_RUNG-1)
  alive: boolean; respawnIn: number; invulnS: number;
  outsideS: number; sinceTickS: number;
};

type EvoEvents = {
  phase: { phase: EvoPhase; t: number };
  evolve: { id: string; rung: Rung };
  demote: { id: string; rung: Rung };
  win: { id: string; standings: Standing[] };
  update: Standing[]; // sorted: rung desc, kills desc, deaths asc
  respawn: { id: string; x: number; z: number; rung: Rung };
  boundary: { id: string; dmg: number }; // caller applies hp damage
  restart: void; // END timer elapsed — caller rebuilds the match
};

export type TerrainProbe = { slope(x: number, z: number): number };
export type EvoOpts = { seed: number; terrain?: TerrainProbe; camp?: { x: number; z: number } };

export class EvolutionMode {
  private phaseK: EvoPhase = 'warmup';
  private phaseT = WARMUP_S;
  private readonly slots = new Map<string, Slot>();
  private readonly rng: () => number;
  private readonly terrain?: TerrainProbe;
  private readonly camp: { x: number; z: number };
  private readonly listeners: { [K in keyof EvoEvents]: Array<(p: EvoEvents[K]) => void> } = {
    phase: [], evolve: [], demote: [], win: [], update: [], respawn: [], boundary: [], restart: [],
  };

  constructor(opts: EvoOpts) {
    this.rng = mulberry32(opts.seed >>> 0);
    this.terrain = opts.terrain;
    this.camp = opts.camp ?? { x: 0, z: 8 };
  }

  on<K extends keyof EvoEvents>(ev: K, cb: (p: EvoEvents[K]) => void): this {
    this.listeners[ev].push(cb);
    return this;
  }

  private emit<K extends keyof EvoEvents>(ev: K, p: EvoEvents[K]): void {
    for (const cb of this.listeners[ev]) cb(p);
  }

  get phase(): EvoPhase { return this.phaseK; }
  get phaseTimeLeft(): number { return Math.max(0, this.phaseT); }
  /** Movement/attacks frozen during warmup and after the win. */
  get frozen(): boolean { return this.phaseK !== 'live'; }

  /** Humans + bots; call once after the lobby roster finalizes. */
  setRoster(entries: RosterEntry[]): void {
    this.slots.clear();
    for (const e of entries.slice(0, SLOT_COUNT)) {
      this.slots.set(e.id, {
        ...e, rung: 1, kills: 0, deaths: 0, rungKills: 0,
        alive: true, respawnIn: 0, invulnS: 0, outsideS: 0, sinceTickS: 0,
      });
    }
    this.emit('update', this.standings());
  }

  rungOf(id: string): Rung { return this.slots.get(id)?.rung ?? 1; }
  isAlive(id: string): boolean { return this.slots.get(id)?.alive ?? false; }
  isInvulnerable(id: string): boolean { return (this.slots.get(id)?.invulnS ?? 0) > 0; }
  maxHpOf(id: string): number { return maxHpAt(this.rungOf(id)); }

  /** Host-only: a validated lethal PvP hit. KILLS_PER_RUNG (2) kills advance the
   *  killer one rung; ANY kill while on the final rung wins the match. Melee
   *  kills demote the victim one rung (min 1). */
  registerKill(killerId: string, victimId: string, weaponWasMelee: boolean): void {
    if (this.phaseK !== 'live') return;
    const killer = this.slots.get(killerId);
    const victim = this.slots.get(victimId);
    if (victim) this.down(victim, weaponWasMelee);
    if (!killer || killerId === victimId) return;
    killer.kills += 1;
    if (killer.rung === RUNG_COUNT) { this.endMatch(killerId); return; }
    killer.rungKills += 1;
    if (killer.rungKills < KILLS_PER_RUNG) { this.emit('update', this.standings()); return; }
    killer.rungKills = 0;
    killer.rung = clampRung(killer.rung + 1);
    killer.invulnS = EVOLVE_INVULN_S;
    this.emit('evolve', { id: killerId, rung: killer.rung });
    this.emit('update', this.standings());
  }

  /** Environmental death (boundary, fall) — no killer credit, no demote. */
  registerDeath(victimId: string): void {
    const victim = this.slots.get(victimId);
    if (!victim || this.phaseK !== 'live') return;
    this.down(victim, false);
    this.emit('update', this.standings());
  }

  private down(victim: Slot, melee: boolean): void {
    if (!victim.alive) return;
    victim.alive = false;
    victim.deaths += 1;
    victim.respawnIn = EVO_RESPAWN_S;
    victim.outsideS = 0;
    if (melee && victim.rung > 1) {
      victim.rung = clampRung(victim.rung - 1);
      victim.rungKills = 0; // partial progress at the old rung is lost
      this.emit('demote', { id: victim.id, rung: victim.rung });
    }
  }

  /** Random point on the spawn ring, terrain-validated (slope < 0.4).
   *  24 attempts, then best (flattest) candidate — never fails. */
  spawnPoint(): { x: number; z: number } {
    let best = { x: this.camp.x, z: this.camp.z + SPAWN_R_MIN };
    let bestSlope = Infinity;
    for (let i = 0; i < 24; i++) {
      const a = this.rng() * Math.PI * 2;
      const r = SPAWN_R_MIN + this.rng() * (SPAWN_R_MAX - SPAWN_R_MIN);
      const x = this.camp.x + Math.cos(a) * r;
      const z = this.camp.z + Math.sin(a) * r;
      const s = this.terrain?.slope(x, z) ?? 0;
      if (s < SPAWN_MAX_SLOPE) return { x, z };
      if (s < bestSlope) { bestSlope = s; best = { x, z }; }
    }
    return best;
  }

  /**
   * Bot attack resolution — pHit(distance, rung-derived accuracy, target speed,
   * crouched), then a deterministic roll. No INTEGRATION-bots.md existed at
   * design time; formula documented in INTEGRATION-evolution.md.
   */
  botAttackRoll(
    botRung: Rung, distance: number, targetSpeed: number, crouched: boolean,
  ): { hit: boolean; zone: 'head' | 'body'; pHit: number } {
    const accuracy = 0.55 + 0.0925 * (botRung - 1); // 0.55 → 0.92 across the 5 rungs
    const range = rungData(botRung).melee === 'only' ? 6 : 38; // club bots must close
    let pHit = accuracy * Math.exp(-distance / range)
      * (1 - 0.45 * Math.min(targetSpeed / 8, 1)) * (crouched ? 0.7 : 1);
    pHit = Math.min(0.9, Math.max(0.05, pHit));
    const hit = this.rng() < pHit;
    const headChance = 0.1 + 0.25 * (accuracy - 0.55);
    return { hit, zone: this.rng() < headChance ? 'head' : 'body', pHit };
  }

  /** positions: current world xz per roster id (bots included) for the
   *  arena-boundary check. Omit entries for dead players. */
  update(dt: number, positions?: ReadonlyMap<string, { x: number; z: number }>): void {
    if (this.phaseK === 'warmup' || this.phaseK === 'end') {
      this.phaseT -= dt;
      if (this.phaseT > 0) return;
      if (this.phaseK === 'warmup') {
        this.phaseK = 'live';
        this.emit('phase', { phase: 'live', t: 0 });
        this.emit('update', this.standings());
      } else {
        this.emit('restart', undefined);
      }
      return;
    }
    for (const s of this.slots.values()) {
      s.invulnS = Math.max(0, s.invulnS - dt);
      if (!s.alive) {
        s.respawnIn -= dt;
        if (s.respawnIn <= 0) {
          s.alive = true;
          s.respawnIn = 0;
          const p = this.spawnPoint();
          this.emit('respawn', { id: s.id, ...p, rung: s.rung });
        }
        continue;
      }
      const pos = positions?.get(s.id);
      if (!pos) continue;
      const dx = pos.x - this.camp.x, dz = pos.z - this.camp.z;
      if (dx * dx + dz * dz > ARENA_RADIUS * ARENA_RADIUS) {
        s.outsideS += dt;
        if (s.outsideS >= BOUNDARY_GRACE_S) {
          s.sinceTickS += dt;
          if (s.sinceTickS >= BOUNDARY_TICK_S) {
            s.sinceTickS -= BOUNDARY_TICK_S;
            this.emit('boundary', { id: s.id, dmg: BOUNDARY_TICK_DMG });
          }
        }
      } else {
        s.outsideS = 0;
        s.sinceTickS = 0;
      }
    }
  }

  private endMatch(winnerId: string): void {
    this.phaseK = 'end';
    this.phaseT = END_S;
    const standings = this.standings();
    this.emit('phase', { phase: 'end', t: END_S });
    this.emit('win', { id: winnerId, standings });
  }

  standings(): Standing[] {
    return [...this.slots.values()]
      .map(({ id, name, isBot, rung, kills, deaths, alive, rungKills }) =>
        ({ id, name, isBot, rung, kills, deaths, alive, rungKills }))
      .sort((a, b) =>
        b.rung - a.rung || b.kills - a.kills || a.deaths - b.deaths || a.name.localeCompare(b.name));
  }
}

const BOT_NAMES = [
  'Og', 'Ugga', 'Brak', 'Mok', 'Zuri', 'Tarn', 'Nuk', 'Asha', 'Rok', 'Vex', 'Embla',
] as const;

/** Fill the roster to `slots` with host-simulated bots (ids 'bot-0'…). */
export const fillRosterWithBots = (
  humans: { id: string; name: string }[], slots = SLOT_COUNT,
): RosterEntry[] => {
  const roster: RosterEntry[] = humans.map((h) => ({ ...h, isBot: false }));
  for (let i = 0; roster.length < slots && i < BOT_NAMES.length; i++) {
    roster.push({ id: `bot-${i}`, name: BOT_NAMES[i], isBot: true });
  }
  return roster;
};
