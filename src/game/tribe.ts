// TribeMates — SOLO-hunt companions that make a lone hunter feel like a tribe.
// Spawns two named hominins at camp, renders them through RemoteAvatar (same path
// as real peers / evolution bots), and drives the per-mate FSM in tribe-mate.ts:
// follow → fan out & flank → throw support spears → panic from a charge → get
// trampled (down, no permadeath) → celebrate at the fire. They project fear onto
// the herd so their flanking positions + the player's = a free drive lane (the
// PINCER, INTEGRATION-driving §7). SOLO ONLY — gate construction on net===null;
// with real peers, friends fill this role. Wiring asks: INTEGRATION-tribe.md.
//
// PERF:
//  - MateCtx objects are pre-allocated and reused each frame (no per-frame alloc).
//  - throwAt closures are bound once per mate at construction.
//  - RemoteAvatar.update() is skipped when the mate is >CULL_DIST from the camera
//    (frozen pose, cheap insurance for edge cases).
import * as THREE from 'three';
import type { Terrain } from '../world/terrain';
import type { CavemanAppearance, PlayerState, Species } from '../net/protocol';
import { RemoteAvatar } from '../entities/remote-avatar';
import { FOLLOW_NEAR, FOLLOW_SIDE, TribeMate, type MateCtx } from './tribe-mate';
import { mulberry32 } from '../core/rng';

/** Skip avatar skinning/animation beyond this distance from the player/camera.
 *  Mates follow the player, so this only fires when they are downed/left behind. */
const CULL_DIST = 60;
const CULL_DIST_SQ = CULL_DIST * CULL_DIST;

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
  /** OPENING BANTER (first-minute beat 6): one mate shouts ~8s after the first
   *  update tick (solo only — TribeMates is solo-gated). -1 until armed, then
   *  counts down; fires once. */
  private banterT = -1;

  // PERF: pre-allocated per-mate MateCtx objects (avoids per-frame GC pressure).
  // Populated in update() before passing to each mate's update().
  // throwAt closures live in ctxs[i].throwAt (bound once at construction).
  private ctxs: MateCtx[] = [];

  constructor(
    scene: THREE.Scene, private terrain: Terrain, species: Species,
    opts: { seed?: number; names?: readonly string[]; start?: { x: number; z: number; yaw: number } } = {},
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
      let sx = fx + Math.cos(a) * 3.2, sz = fz + Math.sin(a) * 3.2;
      if (opts.start) {
        const viewX = Math.sin(opts.start.yaw), viewZ = Math.cos(opts.start.yaw);
        const rightX = Math.cos(opts.start.yaw), rightZ = -Math.sin(opts.start.yaw);
        sx = opts.start.x - viewX * FOLLOW_NEAR + rightX * side * FOLLOW_SIDE;
        sz = opts.start.z - viewZ * FOLLOW_NEAR + rightZ * side * FOLLOW_SIDE;
      }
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

      // Pre-allocate a stable MateCtx. Fields updated each frame in update().
      // throwAt bound once per mate — stable closure, no per-frame allocation.
      const throwCb = (idx: number, fx2: number, fz2: number): void => {
        this.onThrow(idx, fx2, fz2, this._lastU!);
      };
      this.ctxs.push({
        terrain: this.terrain,
        px: sx, pz: sz, pyaw: 0, playerCrouched: false,
        target: null, charger: null, celebrating: false,
        rand: this.rand, throwAt: throwCb,
      });
    }
  }

  // Transient storage: the current TribeUpdate so stable throwAt closures can reach it.
  private _lastU: TribeUpdate | null = null;

  onEvent(cb: (e: TribeEvent) => void): void { this.cbs.push(cb); }

  /** External trample: knock the named/indexed mate down (no permadeath). */
  trample(mateIndex: number): void {
    const m = this.mates[mateIndex];
    if (m && !m.isDown) m.trample();
  }

  /** Step every mate's brain, then push their poses into the render avatars. */
  update(dt: number, time: number, u: TribeUpdate): void {
    if (dt <= 0) return;
    this._lastU = u; // stable ref for bound throwAt closures
    // OPENING BANTER: arm an ~8s countdown on the first real tick, then fire once.
    if (this.banterT < 0) this.banterT = 8;
    else if (this.banterT > 0) {
      this.banterT -= dt;
      if (this.banterT <= 0) { this.banterT = 0; this.openingBanter(); }
    }
    const charger = u.herd.charger(u.px, u.pz);
    const target = u.playerEngaged ? this.resolveTarget(u) : null;
    if (!u.playerEngaged) this.targetIndex = -1;

    for (let i = 0; i < this.mates.length; i++) {
      const m = this.mates[i];
      // Update pre-allocated MateCtx in-place — no per-frame allocation.
      const ctx = this.ctxs[i];
      ctx.px = u.px; ctx.pz = u.pz; ctx.pyaw = u.pyaw;
      ctx.playerCrouched = u.playerCrouched;
      ctx.target = target; ctx.charger = charger;
      ctx.celebrating = u.celebrating;
      m.update(dt, ctx);
      // down/up transition toasts
      if (m.isDown && !this.wasDown[i]) { this.emit({ type: 'down', name: m.name }); this.shout(m.name, 'trample'); }
      if (!m.isDown && this.wasDown[i]) { this.emit({ type: 'up', name: m.name }); this.shout(m.name, 'up'); }
      this.wasDown[i] = m.isDown;

      const st = this.states[i];
      st.x = m.x; st.y = m.eyeY; st.z = m.z; st.yaw = m.yaw; st.anim = m.anim;
    }

    // render: feed poses to avatars; skip skinning/animation when >CULL_DIST from camera.
    // Mates follow the player so this only fires for downed/left-behind mates.
    for (let i = 0; i < this.avatars.length; i++) {
      const st = this.states[i];
      const av = this.avatars[i];
      av.apply(st);
      // PERF render-skip: player pos ≈ camera pos for culling. Fires only when
      // a mate is downed or left behind beyond CULL_DIST (normal play: always near).
      const dx = st.x - u.px, dz = st.z - u.pz;
      if (dx * dx + dz * dz <= CULL_DIST_SQ) {
        av.update(dt, time);
      }
      // else: avatar retains its last animated pose (frozen) — invisible at distance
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

  /** OPENING BANTER (beat 6): one mate sets the scene ~8s after spawn (once). */
  private openingBanter(): void {
    const pool = [
      'TODAY WE EAT LIKE KINGS',
      'STAY LOW. THEY REMEMBER ZUMA.',
      'THE HERD IS NEAR — I SMELL THEM',
    ];
    this.emit({ type: 'shout', name: this.pickName(), line: pool[Math.floor(this.rand() * pool.length)] });
  }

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
