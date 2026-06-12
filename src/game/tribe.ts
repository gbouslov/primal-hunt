// TribeMates — SOLO-hunt companions that make a lone hunter feel like a tribe.
// Spawns two named hominins at camp, renders them through RemoteAvatar (same path
// as real peers / evolution bots), and drives the per-mate FSM in tribe-mate.ts:
// follow → fan out & flank → throw support spears → panic from a charge → get
// trampled (down, no permadeath) → celebrate at the fire. They project fear onto
// the herd so their flanking positions + the player's = a free drive lane (the
// PINCER, INTEGRATION-driving §7). SOLO ONLY — gate construction on net===null;
// with real peers, friends fill this role. Wiring asks: INTEGRATION-tribe.md.
import * as THREE from 'three';
import type { Terrain } from '../world/terrain';
import type { CavemanAppearance, PlayerState, Species } from '../net/protocol';
import { RemoteAvatar } from '../entities/remote-avatar';
import { TribeMate } from './tribe-mate';
import { mulberry32 } from '../core/rng';

const DEFAULT_NAMES = ['ZUMA', 'KETA'] as const;
const HAIR = ['black', 'brown', 'red', 'grey'] as const;
/** A herd member within this range of the player is a live hunt target. */
const HUNT_RANGE = 60;
/** support-tier spear damage a mate's throw deals (≈40% of a player spear body hit). */
export const TRIBE_THROW_DMG = 4;

/** One scariness source the herd flees from — mirrors herd.ts Threat shape. */
export interface TribeThreat { x: number; z: number; id: string; fear01: number }

export type TribeEvent =
  | { type: 'shout'; name: string; line: string } // toast: "ZUMA: GREAT THROW!"
  | { type: 'down'; name: string } // trampled — knocked down
  | { type: 'up'; name: string }; // crawled back up

/** Everything TribeMates needs from the host each frame (player + hunt context). */
export interface TribeUpdate {
  px: number; pz: number; pyaw: number; // player feet pos + view yaw
  playerCrouched: boolean;
  /** Herd accessors (host-authoritative). */
  herd: {
    memberCount(): number;
    memberPos(i: number): { x: number; z: number } | null;
    isDead(i: number): boolean;
    /** Nearest non-dead mammoth charging the player, or null. */
    charger(px: number, pz: number): { x: number; z: number } | null;
    /** Apply support-tier damage to a member (host path). */
    takeDamage(i: number, amount: number, fromDir: { x: number; z: number }): void;
  };
  /** True while a feast tier is being celebrated (arms up by the fire). */
  celebrating: boolean;
  /** True while the player is actively hunting (aiming or recently threw). */
  playerEngaged: boolean;
}

export class TribeMates {
  private mates: TribeMate[] = [];
  private avatars: RemoteAvatar[] = [];
  private rand: () => number;
  private cbs: ((e: TribeEvent) => void)[] = [];
  private out: PlayerState[] = [];
  private states: PlayerState[] = [];
  private wasDown: boolean[] = [];
  private threats: TribeThreat[] = [];
  /** Cached hunt target so all mates flank the same herd member. */
  private targetIndex = -1;

  constructor(
    scene: THREE.Scene, private terrain: Terrain, species: Species,
    opts: { seed?: number; names?: readonly string[] } = {},
  ) {
    this.rand = mulberry32(opts.seed ?? 1337);
    const names = opts.names && opts.names.length >= 2 ? opts.names : DEFAULT_NAMES;
    const fx = 3, fz = 8; // camp fire (camp.ts) — spawn around it
    for (let i = 0; i < 2; i++) {
      const id = `tribe-${i}`;
      const name = names[i % names.length];
      const side: 1 | -1 = i === 0 ? 1 : -1;
      const mate = new TribeMate(id, name, side, this.rand() * Math.PI * 2);
      const a = (i / 2) * Math.PI * 2 + 0.6;
      const sx = fx + Math.cos(a) * 3.2, sz = fz + Math.sin(a) * 3.2;
      mate.spawnAt(sx, sz, terrain.height(sx, sz));
      this.mates.push(mate);

      const appearance: CavemanAppearance = {
        species,
        gender: this.rand() < 0.5 ? 'male' : 'female',
        skinTone: Math.floor(this.rand() * 5),
        hairColor: HAIR[Math.floor(this.rand() * HAIR.length)],
        warpaint: this.rand() < 0.4 ? (this.rand() < 0.5 ? 'ochre' : 'ash') : 'none',
      };
      this.avatars.push(new RemoteAvatar(scene, appearance, name));
      this.states.push({ id, x: sx, y: terrain.height(sx, sz) + 1.7, z: sz, yaw: 0, pitch: 0, anim: 'idle', species, name });
      this.wasDown.push(false);
    }
  }

  onEvent(cb: (e: TribeEvent) => void): void { this.cbs.push(cb); }

  /** External trample: knock the named/indexed mate down (no permadeath). */
  trample(mateIndex: number): void {
    const m = this.mates[mateIndex];
    if (m && !m.isDown) m.trample();
  }

  /** Step every mate's brain, then push their poses into the render avatars. */
  update(dt: number, time: number, u: TribeUpdate): void {
    if (dt <= 0) return;
    const charger = u.herd.charger(u.px, u.pz);
    const target = u.playerEngaged ? this.resolveTarget(u) : null;
    if (!u.playerEngaged) this.targetIndex = -1;

    for (let i = 0; i < this.mates.length; i++) {
      const m = this.mates[i];
      m.update(dt, {
        terrain: this.terrain,
        px: u.px, pz: u.pz, pyaw: u.pyaw, playerCrouched: u.playerCrouched,
        target, charger, celebrating: u.celebrating, rand: this.rand,
        throwAt: (idx, fx, fz) => this.onThrow(idx, fx, fz, u),
      });
      // down/up transition toasts
      if (m.isDown && !this.wasDown[i]) { this.emit({ type: 'down', name: m.name }); this.shout(m.name, 'trample'); }
      if (!m.isDown && this.wasDown[i]) { this.emit({ type: 'up', name: m.name }); this.shout(m.name, 'up'); }
      this.wasDown[i] = m.isDown;

      const st = this.states[i];
      st.x = m.x; st.y = m.eyeY; st.z = m.z; st.yaw = m.yaw; st.anim = m.anim;
    }

    // render: feed poses to avatars (apply takes a PlayerState; update animates)
    for (let i = 0; i < this.avatars.length; i++) {
      this.avatars[i].apply(this.states[i]);
      this.avatars[i].update(dt, time);
    }
  }

  /** Fear sources the herd should flee from (the pincer). Read, don't keep. */
  herdThreats(): TribeThreat[] {
    this.threats.length = 0;
    for (let i = 0; i < this.mates.length; i++) {
      const m = this.mates[i];
      if (m.fear01 > 0) this.threats.push({ x: m.x, z: m.z, id: m.id, fear01: m.fear01 });
    }
    return this.threats;
  }

  /** Live mate poses as PlayerState (e.g. to merge into a host snapshot). */
  playerStates(): PlayerState[] {
    this.out.length = 0;
    for (const st of this.states) this.out.push(st);
    return this.out;
  }

  /** Celebrate fanfare hook (feast tier reached) — a cheer toast from a mate. */
  cheer(line = 'FEAST!'): void {
    const m = this.mates[Math.floor(this.rand() * this.mates.length)];
    this.emit({ type: 'shout', name: m.name, line });
  }

  dispose(scene: THREE.Scene): void {
    for (const a of this.avatars) a.dispose(scene);
  }

  // --- internals ---

  /** Player kill or great throw → a random mate shouts encouragement. */
  shoutOnKill(): void { this.shout(this.pickName(), 'kill'); }

  private resolveTarget(u: TribeUpdate): { x: number; z: number; index: number } | null {
    // keep the cached target if still alive + in range; else pick nearest live member.
    const valid = (i: number): { x: number; z: number } | null => {
      if (i < 0 || i >= u.herd.memberCount() || u.herd.isDead(i)) return null;
      const p = u.herd.memberPos(i);
      if (!p) return null;
      return Math.hypot(p.x - u.px, p.z - u.pz) <= HUNT_RANGE ? p : null;
    };
    let p = valid(this.targetIndex);
    if (p) return { x: p.x, z: p.z, index: this.targetIndex };
    let best = -1, bd = HUNT_RANGE;
    for (let i = 0; i < u.herd.memberCount(); i++) {
      if (u.herd.isDead(i)) continue;
      const mp = u.herd.memberPos(i);
      if (!mp) continue;
      const d = Math.hypot(mp.x - u.px, mp.z - u.pz);
      if (d < bd) { bd = d; best = i; p = mp; }
    }
    if (best < 0 || !p) return null;
    this.targetIndex = best;
    return { x: p.x, z: p.z, index: best };
  }

  private onThrow(idx: number, fx: number, fz: number, u: TribeUpdate): void {
    const mp = u.herd.memberPos(idx);
    if (!mp || u.herd.isDead(idx)) return;
    const dx = mp.x - fx, dz = mp.z - fz, l = Math.hypot(dx, dz) || 1;
    u.herd.takeDamage(idx, TRIBE_THROW_DMG, { x: dx / l, z: dz / l });
    if (this.rand() < 0.35) this.shout(this.pickName(), 'throw');
  }

  private shout(name: string, kind: 'kill' | 'throw' | 'trample' | 'up'): void {
    const lines: Record<typeof kind, string[]> = {
      kill: ['GREAT THROW!', 'FOR THE TRIBE!', 'IT FALLS!', 'WE EAT TONIGHT!'],
      throw: ['DRIVE IT!', 'AROUND THE FLANK!', 'PUSH THEM!'],
      trample: ['I\'M DOWN!', 'AAGH — TRAMPLED!'],
      up: ['BACK UP!', 'STILL BREATHING!'],
    };
    const pool = lines[kind];
    this.emit({ type: 'shout', name, line: pool[Math.floor(this.rand() * pool.length)] });
  }

  private pickName(): string {
    return this.mates[Math.floor(this.rand() * this.mates.length)].name;
  }

  private emit(e: TribeEvent): void { for (const cb of this.cbs) cb(e); }
}
