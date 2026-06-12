import * as THREE from 'three';

/**
 * THE FROZEN LAKE — a weapon, not decoration (GAME-DESIGN §2).
 *
 * A driven MAMMOTH (mass!) on a thick-ice zone triggers staged cracking:
 *   1. CREAK   (t≈0)    ice-creak audio + a radial crack decal blooms under it.
 *   2. CRACK   (~1.5s)  the decal grows + a sharper iceCrack report.
 *   3. BREAK   (~3.5s)  BREAKTHROUGH: the mammoth drops chest-deep, becomes
 *                       MIRED — stationary, thrashing, hugely vulnerable.
 *   4. (kill)           a mired-kill yields +50% butcher meat (herd reads wasMired).
 *   5. STRUGGLE (~20s)  if not killed, it heaves out and the zone re-arms after a cooldown.
 *
 * A HUMAN never breaks the ice (mass fiction): only members flagged `heavy`
 * (mammoths) accumulate crack pressure. The player can stand/slide on the lake.
 *
 * Host-authority: only the host simulates the herd, so only the host runs this
 * trap. Guests see the result through normal position/state sync — a mired
 * mammoth simply stops (speed01→0) on a thick-ice zone, which the guest detects
 * locally (see `isMiredAt`) to mirror the thrash pose. No new wire traffic.
 *
 * Events ride a LOCAL footfall-style callback (`onEvent`), never the net
 * GameEvent stream — each client raises its own from the animal it renders.
 */

export type IceTrapEventType = 'icecreak' | 'icecrack' | 'breakthrough' | 'unmired';

export interface IceTrapEvent {
  type: IceTrapEventType;
  memberIndex: number;
  x: number;
  z: number;
}

/** Axis-aligned thick-ice zone. Mirrors a water.ts BASIN (cx,cz,sx,sz,level).
 *  `thick01` shrinks the breakable rect toward the centre — shores hold. */
export interface IceZone {
  cx: number;
  cz: number;
  sx: number;
  sz: number;
  level: number; // ice surface world-Y (the mammoth sinks to chest below this)
}

const CREAK_AT = 0.0;
const CRACK_AT = 1.5;
const BREAK_AT = 3.5;
const MIRED_S = 20; // struggles out after this if not killed
const REARM_S = 8; // zone cooldown after a struggle-out / unmired

// only the inner 78% of a basin is thick enough to drop a mammoth; shores hold.
const THICK01 = 0.78;
const SINK_DEPTH = 1.7; // chest-deep drop (m) once broken through

interface TrapState {
  zone: number; // index into zones, or -1 = not on thick ice
  t: number; // seconds the member has stood on this zone
  stage: 0 | 1 | 2 | 3; // 0 none, 1 creaked, 2 cracked, 3 broken/mired
  miredT: number; // time since breakthrough
  mired: boolean;
  wasMired: boolean; // latched once broken — drives +50% mired-kill meat
  decal: number; // index into the decal pool, or -1
}

const newState = (): TrapState => ({
  zone: -1, t: 0, stage: 0, miredT: 0, mired: false, wasMired: false, decal: -1,
});

/** Procedural radial crack decal — a thin ring-fracture sprite laid on the ice. */
function crackTexture(): THREE.CanvasTexture {
  const s = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const ctx = cv.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);
  ctx.translate(s / 2, s / 2);
  ctx.strokeStyle = 'rgba(235,242,250,0.92)';
  ctx.lineCap = 'round';
  for (let spoke = 0; spoke < 11; spoke++) {
    const a0 = (spoke / 11) * Math.PI * 2 + Math.random() * 0.3;
    let x = 0, y = 0, a = a0;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let seg = 0; seg < 7; seg++) {
      a += (Math.random() - 0.5) * 0.7;
      x += Math.cos(a) * (12 + Math.random() * 10);
      y += Math.sin(a) * (12 + Math.random() * 10);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // concentric stress rings
  for (let r = 22; r < s / 2; r += 26 + Math.random() * 14) {
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = `rgba(210,224,240,${0.5 - r / s})`;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A small pool of crack decals shared by the trap (one per concurrent break). */
class CrackDecals {
  private readonly meshes: THREE.Mesh[] = [];
  private readonly mats: THREE.MeshBasicMaterial[] = [];

  constructor(scene: THREE.Object3D, count: number) {
    const tex = crackTexture();
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: tex, transparent: true, opacity: 0, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      });
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      m.renderOrder = 3;
      scene.add(m);
      this.meshes.push(m);
      this.mats.push(mat);
    }
  }

  acquire(): number {
    for (let i = 0; i < this.meshes.length; i++) if (!this.meshes[i].visible) return i;
    return -1;
  }

  place(i: number, x: number, y: number, z: number): void {
    const m = this.meshes[i];
    m.position.set(x, y + 0.02, z);
    m.visible = true;
    this.mats[i].opacity = 0;
  }

  /** grow01 0→1 ramps scale+opacity (creak→break); fade past it dims the decal. */
  shape(i: number, grow01: number, fade01 = 1): void {
    const s = 2.5 + grow01 * 7.5; // 2.5m creak → 10m full break
    this.meshes[i].scale.set(s, 1, s);
    this.mats[i].opacity = (0.25 + grow01 * 0.65) * fade01;
  }

  release(i: number): void {
    if (i < 0) return;
    this.meshes[i].visible = false;
    this.mats[i].opacity = 0;
  }
}

const inZone = (z: IceZone, x: number, zz: number): boolean =>
  Math.abs(x - z.cx) < z.sx * 0.5 * THICK01 && Math.abs(zz - z.cz) < z.sz * 0.5 * THICK01;

/**
 * Host-side ice-trap simulator. The herd owns one instance and steps it for the
 * mammoth members each frame. The trap mutates nothing on the member except via
 * the queried accessors below (sink offset, mired flag) — the herd applies them.
 */
export class IceTrap {
  private readonly states: TrapState[] = [];
  private readonly decals: CrackDecals;
  private readonly rearm = new Map<number, number>(); // zoneIndex → cooldown remaining
  private cb?: (e: IceTrapEvent) => void;

  constructor(
    scene: THREE.Object3D,
    private readonly zones: IceZone[],
    memberCount: number,
    decalPool = 3,
  ) {
    this.decals = new CrackDecals(scene, decalPool);
    for (let i = 0; i < memberCount; i++) this.states.push(newState());
  }

  onEvent(cb: (e: IceTrapEvent) => void): void { this.cb = cb; }

  /** True once a member has broken through — herd passes this to butcherHold for +50% meat. */
  wasMiredKill(i: number): boolean { return this.states[i]?.wasMired ?? false; }

  /** A mired mammoth is stationary + thrashing. Herd zeroes its speed + drives the thrash pose. */
  isMired(i: number): boolean { return this.states[i]?.mired ?? false; }

  /** Chest-deep sink offset (m, ≤0) applied to the carcass/body Y while mired. */
  sinkOffset(i: number): number { return this.states[i]?.mired ? -SINK_DEPTH : 0; }

  /** Cooldown the rearm timers (call once per update before per-member step). */
  update(dt: number): void {
    for (const [z, t] of this.rearm) {
      const nt = t - dt;
      if (nt <= 0) this.rearm.delete(z); else this.rearm.set(z, nt);
    }
  }

  /**
   * Step the trap for one mammoth member.
   * @param heavy  mass gate — only `true` (mammoths) crack the ice; humans never do.
   * @param dead   a dead/mired-killed mammoth stops accumulating but stays sunk.
   * @returns true while the member is mired (caller pins it in place + thrash pose).
   */
  step(i: number, x: number, z: number, dt: number, heavy: boolean, dead: boolean): boolean {
    const s = this.states[i];
    if (!s) return false;

    if (s.mired) {
      // Stay mired until killed (handled by herd) or struggled out.
      s.miredT += dt;
      if (this.states[i].decal >= 0) this.decals.shape(s.decal, 1, 1);
      if (!dead && s.miredT >= MIRED_S) this.unmire(i, x, z);
      return s.mired;
    }
    if (dead) { this.clear(i); return false; }

    const zi = this.zoneAt(x, z);
    if (zi < 0 || !heavy || this.rearm.has(zi)) { this.clear(i); return false; }

    if (s.zone !== zi) { s.zone = zi; s.t = 0; s.stage = 0; }
    s.t += dt;

    if (s.stage === 0 && s.t >= CREAK_AT) {
      s.stage = 1;
      s.decal = this.decals.acquire();
      if (s.decal >= 0) this.decals.place(s.decal, x, this.zones[zi].level, z);
      this.emit('icecreak', i, x, z);
    }
    if (s.stage === 1 && s.t >= CRACK_AT) { s.stage = 2; this.emit('icecrack', i, x, z); }
    if (s.stage === 2 && s.t >= BREAK_AT) {
      s.stage = 3; s.mired = true; s.wasMired = true; s.miredT = 0;
      this.emit('breakthrough', i, x, z);
    }
    if (s.decal >= 0) this.decals.shape(s.decal, Math.min(1, s.t / BREAK_AT));
    return s.mired;
  }

  /** Dev/verification only: hard staging can teleport a member across zones. */
  devResetMember(i: number): void {
    this.clear(i);
  }

  private zoneAt(x: number, z: number): number {
    for (let i = 0; i < this.zones.length; i++) if (inZone(this.zones[i], x, z)) return i;
    return -1;
  }

  private unmire(i: number, x: number, z: number): void {
    const s = this.states[i];
    if (s.zone >= 0) this.rearm.set(s.zone, REARM_S);
    this.emit('unmired', i, x, z);
    this.clear(i);
  }

  /** Reset a member's trap state + free its decal (left/killed/off-ice). */
  private clear(i: number): void {
    const s = this.states[i];
    this.decals.release(s.decal);
    s.zone = -1; s.t = 0; s.stage = 0; s.mired = false; s.miredT = 0; s.decal = -1;
    // wasMired is intentionally NOT cleared — it latches for the +50% meat reward.
  }

  private emit(type: IceTrapEventType, i: number, x: number, z: number): void {
    this.cb?.({ type, memberIndex: i, x, z });
  }
}
