// BotManager — host-simulated fake peers that fill the EVOLUTION FFA lobby to 12.
// Bots never render or network themselves: states() returns PlayerState[] that the
// host merges into the normal snapshot players[], so guests can't tell them apart.
// Wiring guide: INTEGRATION-bots.md.
import { mulberry32 } from '../core/rng';
import type { Terrain } from '../world/terrain';
import type { CavemanAppearance, PlayerProfile, PlayerState, Species } from '../net/protocol';
import { BotBrain, type BrainCtx, type TargetInfo, type Traits } from './bot-brain';
import { clampRung, speciesOfRung } from './species-ladder';

const NAMES = [
  'Korr', 'Zuna', 'Brak', 'Mog', 'Tarn', 'Ula', 'Grosh', 'Ena',
  'Drok', 'Vasha', 'Kel', 'Orm', 'Nuk', 'Sif', 'Ragh', 'Imra',
];
const HAIR = ['black', 'brown', 'red', 'grey'] as const;
const RESPAWN_S = 3; // EVOLUTION-MODE.md respawn rule

export type BotEvent =
  | { type: 'botAttack'; botId: string; targetId: string; weaponTier: number }
  | { type: 'botDeath'; botId: string; by?: string }
  | { type: 'botKill'; killer: string; victim: string };

/** x/z = shooter origin; targetId = which bot the projectile is heading for. */
export type ProjectileThreat = { x: number; z: number; targetId?: string };

export type BotsOpts = {
  count: number;
  seed: number;
  arena: { cx: number; cz: number; r: number };
  openingCount?: number;
  openingRadius?: number;
  reservedProfiles?: Array<{ name: string; rung?: number }>;
};

type BotSlot = { brain: BotBrain; profile: PlayerProfile; state: PlayerState };

export class BotManager {
  private slots: BotSlot[] = [];
  private byId = new Map<string, BotBrain>();
  private rand: () => number;
  private arena: BotsOpts['arena'];
  private cbs: ((e: BotEvent) => void)[] = [];
  private ctx: BrainCtx;
  // pooled per-frame buffers — zero allocations in update()/states()
  private candidates: TargetInfo[] = [];
  private pool: TargetInfo[] = [];
  private out: PlayerState[] = [];
  private prevPos = new Map<string, { x: number; z: number }>();

  constructor(private terrain: Terrain, opts: BotsOpts) {
    this.arena = opts.arena;
    this.rand = mulberry32(opts.seed);
    const names = [...NAMES];
    for (let i = names.length - 1; i > 0; i--) { // Fisher-Yates: roster varies by seed
      const j = Math.floor(this.rand() * (i + 1));
      [names[i], names[j]] = [names[j], names[i]];
    }
    const openingCount = Math.min(opts.openingCount ?? 0, opts.count);
    const openingRadius = Math.max(22, Math.min(opts.openingRadius ?? 36, opts.arena.r * 0.2));
    for (let i = 0; i < opts.count; i++) {
      const reserved = opts.reservedProfiles?.[i];
      const id = `bot-${i}`; // canon ids bot-0…bot-10 — matches evolution.ts fillRosterWithBots
      const name = reserved?.name
        ? reserved.name
        : names[i % names.length] + (i >= names.length ? ` ${1 + Math.floor(i / names.length)}` : '');
      const species: Species = reserved
        ? speciesOfRung(clampRung(reserved.rung ?? 1))
        : this.rand() < 0.5 ? 'sapiens' : 'neanderthal';
      const appearance: CavemanAppearance = {
        species,
        gender: reserved ? 'male' : this.rand() < 0.5 ? 'male' : 'female',
        skinTone: reserved ? 2 : Math.floor(this.rand() * 5),
        hairColor: reserved ? 'grey' : HAIR[Math.floor(this.rand() * HAIR.length)],
        warpaint: reserved ? 'ash' : this.rand() < 0.3 ? (this.rand() < 0.5 ? 'ochre' : 'ash') : 'none',
      };
      const traits: Traits = { // mulberry32-derived — no two bots feel identical
        aggression: reserved ? 0.86 : 0.3 + this.rand() * 0.6,
        accuracy: reserved ? 0.78 : this.rand(),
        reaction: reserved ? 0.28 : 0.25 + this.rand() * 0.2,
        turnRate: reserved ? 8 : 5 + this.rand() * 4,
        strafePeriod: reserved ? 2.4 : 2 + this.rand() * 2,
      };
      const brain = new BotBrain(id, traits, i);
      this.slots.push({
        brain,
        profile: { id, name, species, appearance, loadout: 'spear' },
        state: { id, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, anim: 'idle', species, name },
      });
      this.byId.set(id, brain);
      if (i < openingCount) this.spawnOpening(brain, i, openingRadius);
      else this.spawn(brain);
    }
    this.ctx = {
      terrain,
      arena: opts.arena,
      candidates: this.candidates,
      rand: this.rand,
      attack: (bot, targetId) =>
        this.emit({ type: 'botAttack', botId: bot.id, targetId, weaponTier: bot.tier }),
    };
  }

  /** Call once per host frame BEFORE reading states(). players = live humans only. */
  update(dt: number, _time: number, players: PlayerState[], projectileThreats?: ProjectileThreat[]): void {
    if (dt <= 0) return;
    this.candidates.length = 0;
    let pi = 0;
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      let prev = this.prevPos.get(p.id);
      if (!prev) {
        prev = { x: p.x, z: p.z };
        this.prevPos.set(p.id, prev);
      }
      const t = this.pooled(pi++);
      t.id = p.id; t.x = p.x; t.y = p.y; t.z = p.z;
      t.speed = Math.min(Math.hypot(p.x - prev.x, p.z - prev.z) / dt, 12);
      prev.x = p.x; prev.z = p.z;
      this.candidates.push(t);
    }
    for (const s of this.slots) { // bots hunt each other too — it's an FFA
      const b = s.brain;
      if (!b.alive) continue;
      const t = this.pooled(pi++);
      t.id = b.id; t.x = b.x; t.y = b.eyeY; t.z = b.z; t.speed = b.groundSpeed;
      this.candidates.push(t);
    }
    if (projectileThreats) {
      for (const th of projectileThreats)
        if (th.targetId) this.byId.get(th.targetId)?.noticeShotFrom(th.x, th.z, this.rand);
    }
    for (const s of this.slots) {
      const b = s.brain;
      if (b.alive) {
        b.update(dt, this.ctx);
      } else {
        b.respawnT -= dt;
        if (b.respawnT <= 0) this.spawn(b);
      }
    }
  }

  /** Live bots as PlayerState (y = eye height, like humans). Reused array — read, don't keep. */
  states(): PlayerState[] {
    this.out.length = 0;
    for (const s of this.slots) {
      const b = s.brain;
      if (!b.alive) continue; // dead bots vanish until their 3s respawn
      const st = s.state;
      st.x = b.x; st.y = b.eyeY; st.z = b.z;
      st.yaw = b.yaw; st.pitch = b.pitch; st.anim = b.anim;
      this.out.push(st);
    }
    return this.out;
  }

  /** Static identities (name/species/appearance) — feed the lobby roster + avatars. */
  profiles(): PlayerProfile[] {
    return this.slots.map((s) => s.profile);
  }

  /** PvP hit-test resolved a hit on a bot. fromDir = attack travel direction. */
  applyDamage(
    botId: string, amount: number, fromDir: { x: number; z: number }, fromId?: string,
  ): { hp: number; dead: boolean } {
    const b = this.byId.get(botId);
    if (!b || !b.alive) return { hp: b?.hp ?? 0, dead: false };
    const dead = b.damage(amount, fromDir.x, fromDir.z, this.rand);
    if (dead) {
      b.respawnT = RESPAWN_S;
      this.emit({ type: 'botDeath', botId, by: fromId });
    }
    return { hp: b.hp, dead };
  }

  /** Mode logic resolved a bot's attack as lethal — climbs the rung, emits botKill. */
  creditKill(killerBotId: string, victimId: string): void {
    const b = this.byId.get(killerBotId);
    if (b) b.setTier(b.tier + 1);
    this.emit({ type: 'botKill', killer: killerBotId, victim: victimId });
  }

  /** Gun-game demotion (death to melee) or external rung sync. */
  setTier(botId: string, tier: number): void {
    this.byId.get(botId)?.setTier(tier);
  }

  /** EvolutionMode 'respawn' event override — revive at ITS validated ring point.
   *  Without EvolutionMode, the internal 3s timer + own ring spawn is the fallback. */
  respawnAt(botId: string, x: number, z: number): void {
    const b = this.byId.get(botId);
    if (b) b.spawnAt(x, z, this.terrain.height(x, z));
  }

  tierOf(botId: string): number {
    return this.byId.get(botId)?.tier ?? 1;
  }

  onEvent(cb: (e: BotEvent) => void): void {
    this.cbs.push(cb);
  }

  private emit(e: BotEvent): void {
    for (const cb of this.cbs) cb(e);
  }

  private spawn(b: BotBrain): void {
    const a = this.rand() * Math.PI * 2;
    const r = this.arena.r * (0.35 + this.rand() * 0.45); // ring around the camp valley
    const x = this.arena.cx + Math.sin(a) * r;
    const z = this.arena.cz + Math.cos(a) * r;
    b.spawnAt(x, z, this.terrain.height(x, z));
  }

  private spawnOpening(b: BotBrain, idx: number, radius: number): void {
    const a = -0.75 + idx * 1.35 + this.rand() * 0.25;
    const r = radius * (0.9 + Math.min(idx, 1) * 0.18);
    const x = this.arena.cx + Math.sin(a) * r;
    const z = this.arena.cz + Math.cos(a) * r;
    b.spawnAt(x, z, this.terrain.height(x, z));
  }

  private pooled(i: number): TargetInfo {
    let t = this.pool[i];
    if (!t) {
      t = { id: '', x: 0, y: 0, z: 0, speed: 0 }; // one-time alloc while pool grows
      this.pool[i] = t;
    }
    return t;
  }
}
